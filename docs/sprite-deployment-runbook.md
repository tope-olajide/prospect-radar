# Fly Sprite deployment and recovery runbook

This runbook is the operator path for running Prospect Radar on one Fly Sprite. It applies to the approved migration plan in [specs/hackmas-sprites/plan.md](../specs/hackmas-sprites/plan.md). The existing Fly Machine is a fallback until every verification step below passes.

## 1. Host and filesystem layout

| Item | Value |
|---|---|
| Sprite | `prospect-radar` |
| Fly organization | `personal` |
| Application directory | `/home/sprite/prospect-radar/app` |
| Durable data directory | `/home/sprite/prospect-radar/data` |
| Durable root | `/home/sprite` |
| Backups | `/home/sprite/prospect-radar/backups` |
| HTTP service | `http` on port `3000` |
| Startup | `npm start` (Next.js production server) |
| Worker | embedded in the web process unless `PR_DISABLE_EMBEDDED_WORKER=1` |

One Sprite owns one SQLite database and one embedded worker. The `radar-cycle` command is a bounded, lease-protected client of the same durable queue; it is not another polling daemon. Do not run the old Fly Machine as an active writer while the Sprite is active.

## 2. Non-secret environment

Set these as service values. Never commit values that are provider credentials.

```text
NODE_ENV=production
PORT=3000
NEXT_TELEMETRY_DISABLED=1
TRUSTED_PROXY=true
FLY_SPRITE_NAME=prospect-radar
PROSPECT_RADAR_RUNTIME_KIND=sprite
PROSPECT_RADAR_RUNTIME_NAME=prospect-radar
PROSPECT_RADAR_DURABLE_ROOT=/home/sprite
PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data
```

`PROSPECT_RADAR_RUNTIME_KIND` and `PROSPECT_RADAR_RUNTIME_NAME` are explicit; readiness never infers the host from request headers. Box, Tavily, Gemini, and GitHub credentials stay in Fly's connector system. They are not written to this filesystem, `.env`, source, logs, or the conversation.

The durable paths are validated by the application. Do not put `PROSPECT_RADAR_DATA_DIR` outside `PROSPECT_RADAR_DURABLE_ROOT`.

## 3. Provision the runtime

The Sprite already exists in the personal organization. For a replacement, use:

```powershell
fly sprites create prospect-radar -o personal --max-cpus 2 --max-ram-gb 2 --max-disk-gb 10 --label app:prospect-radar --skip-console
```

For an existing Sprite, verify its target and runtime:

```powershell
fly sprites list -o personal
fly sprites info -s prospect-radar -o personal
fly sprites exec -s prospect-radar -o personal -- bash -lc 'node --version && npm --version'
```

Node 22 or newer is required. This deployment was validated on Node v26.10.0 with npm 11.19.1. Prefer the preinstalled runtime; the commands below install the Node 22 minimum only when Node is absent or document dependencies need repair:

```powershell
fly sprites exec -s prospect-radar -o personal -- bash -lc 'sudo apt-get update && sudo apt-get install -y ca-certificates curl gnupg build-essential python3 poppler-utils tesseract-ocr'
fly sprites exec -s prospect-radar -o personal -- bash -lc 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'
fly sprites exec -s prospect-radar -o personal -- bash -lc 'node --version && npm --version && pdftoppm -v && tesseract --version'
```

The native dependency is `better-sqlite3`. Reinstall it on the Sprite instead of copying a Windows `node_modules` directory. The `poppler-utils` and `tesseract-ocr` packages support PDF rendering and OCR.

## 4. Install and build the application

Build a versioned source archive locally, upload it, and build on the Sprite:

```powershell
git archive --format=zip -o "$env:TEMP\prospect-radar-source.zip" HEAD
fly sprites exec -s prospect-radar -o personal -- mkdir -p /home/sprite/prospect-radar/app /home/sprite/prospect-radar/data /home/sprite/prospect-radar/backups
fly sprites file push -s prospect-radar -o personal "$env:TEMP\prospect-radar-source.zip" /home/sprite/prospect-radar/app/
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/app && unzip -o prospect-radar-source.zip && npm ci && npm run build'
```

Record the commit being deployed in the verification log. Re-run `npm ci` whenever the target platform changes; the SQLite binding must match the Sprite's Node ABI. Do not upload local database files or generated files in the source archive.

## 5. Environment and service registration

Register the HTTP service with the non-secret environment values from section 2:

```powershell
fly sprites services register http -s prospect-radar -o personal --port 3000 --cwd /home/sprite/prospect-radar/app --restart always -e NODE_ENV=production -e PORT=3000 -e NEXT_TELEMETRY_DISABLED=1 -e TRUSTED_PROXY=true -e FLY_SPRITE_NAME=prospect-radar -e PROSPECT_RADAR_RUNTIME_KIND=sprite -e PROSPECT_RADAR_RUNTIME_NAME=prospect-radar -e PROSPECT_RADAR_DURABLE_ROOT=/home/sprite -e PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data -- npm start
```

Use the `http` service name: it is the endpoint the Sprite's URL routes to. Keep model and provider credentials out of this command. Inspect without printing secrets:

```powershell
fly sprites services list -s prospect-radar -o personal
fly sprites services status http -s prospect-radar -o personal
fly sprites services logs http -s prospect-radar -o personal
```

The application sign-in remains required. The Sprite URL is made public only for judge access, and only after application authentication is verified. Set that URL policy explicitly when the Sprite's own login wall would otherwise block the app sign-in:

```powershell
fly sprites config update -s prospect-radar -o personal --url-auth public
```

Do not expose the application without its own authentication.

## 6. Consistent backup before migration

1. Stop the old Fly Machine from accepting writes and confirm it is stopped. Keep its volume intact.
2. Take a consistent SQLite backup with the application's backup utility. The utility uses SQLite's backup API, runs `integrity_check`, counts critical tables, and records a SHA-256 checksum. It never prints row contents or credentials.

Run from the old app directory when the utility is present:

```powershell
fly ssh console -a prospect-radar-olajide -C "sh -lc 'cd /app && mkdir -p /data/prospect-radar/backups && npm run backup -- --out /data/prospect-radar/backups/migration-backup.sqlite'"
```

If the source path is not the default, pass `--db <source> --out <destination>`. The destination must not already exist. Use a fresh timestamped path for every backup.

An equivalent non-Docker workflow is to copy the live database into a temporary local directory and run:

```powershell
npm run backup -- --db <source-db> --out <new-backup-file>
```

Record the backup timestamp, checksum, critical counts, source commit, and environment variable **names** (never values). Transfer the backup and generated files to the Sprite:

```powershell
fly sprites file push -s prospect-radar -o personal <backup-file> /home/sprite/prospect-radar/backups/
fly sprites file push -s prospect-radar -o personal --recursive <generated-files-directory> /home/sprite/prospect-radar/data/
```

## 7. Restore checks and cutover

Stop the Sprite service before replacing its active database. Copy the backup to a scratch path and verify it before touching the live file:

```powershell
fly sprites services stop http -s prospect-radar -o personal
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/app && cp /home/sprite/prospect-radar/backups/migration-backup.sqlite /home/sprite/prospect-radar/data/scratch.sqlite && npm run backup -- --db /home/sprite/prospect-radar/data/scratch.sqlite --out /home/sprite/prospect-radar/backups/scratch-verified.sqlite'
```

Check the checksum and critical counts against the baseline. Only then replace the active database, preserving a pre-cutover copy:

```powershell
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/data && test ! -f prospect-radar.sqlite || cp prospect-radar.sqlite pre-migration.sqlite; cp /home/sprite/prospect-radar/backups/migration-backup.sqlite prospect-radar.sqlite'
fly sprites services start http -s prospect-radar -o personal
```

Sign in, open an existing profile, opportunity, and evidence record, and perform a read-only query. Compare counts to the backup. The old Fly Machine must remain stopped from writing. Never merge two divergent databases.

For a quick database backup from a shell inside the Sprite, use the same utility:

```powershell
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/app && npm run backup -- --out /home/sprite/prospect-radar/backups/$(date +%Y%m%d-%H%M%S).sqlite'
```

## 8. Scheduled discovery

`src/jobs/radar-cycle.ts` finds active scannable tracks, queues daily work with an idempotency key containing `automation:<name>:<local-date>`, and drains at most `--max-jobs` through the same lease-protected worker. It does not create a second polling worker. Verify the helper first:

```powershell
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/app && NODE_ENV=production PROSPECT_RADAR_RUNTIME_KIND=sprite PROSPECT_RADAR_RUNTIME_NAME=prospect-radar PROSPECT_RADAR_DURABLE_ROOT=/home/sprite PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data npm run radar-cycle -- --workspace-id c8fda26d-76b9-4fb1-95db-91abcac1dc47 --automation-name radar-daily --max-jobs 5'
```

Create the real platform automation in the workspace's IANA timezone. The example below uses `Africa/Lagos`, the selected demo workspace, and a weekday 06:00 schedule; adjust the cron, timezone, and workspace for a different target. The automation command uses `bash -lc` because Sprites automation args are argv, not shell syntax. `--exec` already wakes the Sprite, so do not add `--wake`; the CLI rejects that combination.

```powershell
fly sprites automations create radar-daily -s prospect-radar -o personal --cron "0 6 * * MON-FRI" --timezone Africa/Lagos --paused --exec --timeout 20m --after sleep_if_woken -- bash -lc 'cd /home/sprite/prospect-radar/app && NODE_ENV=production PROSPECT_RADAR_RUNTIME_KIND=sprite PROSPECT_RADAR_RUNTIME_NAME=prospect-radar PROSPECT_RADAR_DURABLE_ROOT=/home/sprite PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data npm run radar-cycle -- --workspace-id c8fda26d-76b9-4fb1-95db-91abcac1dc47 --automation-name radar-daily --max-jobs 5'
```

Start it paused, trigger it once, inspect the result, then resume:

```powershell
fly sprites automations list -s prospect-radar -o personal --json
fly sprites automations run radar-daily -s prospect-radar -o personal
fly sprites automations get radar-daily -s prospect-radar -o personal --json
fly sprites automations resume radar-daily -s prospect-radar -o personal
```

A successful proof must show one durable run for the local date, the same idempotency key on a repeated trigger, and no duplicate job ownership. The automation uses the operator's Fly login only at creation time; no Fly control token is needed inside the Sprite.

## 9. Readiness and live verification

Sign in to the Sprite and open **Settings** or **Overview**. The readiness card reports explicit runtime identity, durable storage writability, embedded worker state, Box/Tavily required states, optional connectors, and the latest automation-queued discovery. A missing connector must show `setup`, a denied grant `restricted`, and an expired grant `reauthorization`; none is displayed as connected.

Run a manual discovery and then a real automation trigger:

1. Confirm Box evidence read and a generated-document round trip through the connector.
2. Confirm a Tavily search and saved contribution with usage.
3. Confirm the latest scheduled discovery appears in the readiness card.
4. Open the run receipt from readiness, Radar, or Agent Activity and check provider → Box version → draft revision → approval → upload.
5. Compare every claim to the dated redacted record template below.

## 10. Restart, sleep, wake, and rollback

1. Create a checkpoint before risky changes:

```powershell
fly sprites checkpoint create -s prospect-radar -o personal --comment "Prospect Radar verified baseline"
```

2. Restart the HTTP service and confirm durable records and readiness still work:

```powershell
fly sprites services restart http -s prospect-radar -o personal
```

3. Stop the Sprite, trigger the automation to wake it, wait for the automation to finish, then start the Sprite and confirm the data and page remain. A successful trigger on a stopped Sprite records exit 0 and then returns to sleep without discarding data. A direct HTTP request did **not** wake the stopped Sprite in this verification (it returned 503), so disable auto-idle while judges need immediate access:

```powershell
fly sprites stop -s prospect-radar -o personal
fly sprites automations run radar-daily -s prospect-radar -o personal
fly sprites automations get radar-daily -s prospect-radar -o personal --json
fly sprites start -s prospect-radar -o personal
fly sprites services status http -s prospect-radar -o personal
fly sprites config update -s prospect-radar -o personal --no-auto-idle
fly sprites services start http -s prospect-radar -o personal
```

4. If login, record counts, worker ownership, connectors, or restart checks fail, stop Sprite writes and reactivate the untouched Fly Machine. Keep the failed database for diagnosis; do not merge it with the baseline.
5. Restore a checkpoint only after taking a fresh backup of the state that would be lost.

```powershell
fly sprites checkpoint restore <checkpoint-id> -s prospect-radar -o personal
```

The old Fly Machine and volume stay intact until the Sprite passes wake, restart, and connector verification and the retirement decision is recorded.

## 11. Demo workspace seed and reset

Use a dedicated demo owner and workspace, never the owner's personal workspace. The seed creates or reuses a workspace only when it is already labelled `Demo — Sample Data`, then adds one sample profile, three active tracks, three public URLs, and clearly labelled illustrative opportunities. It creates no credentials beyond the operator-supplied demo owner and inserts no Box IDs, uploads, evidence files, or contact addresses.

From the Sprite's application directory, seed a new or existing dedicated demo owner. The script safely prompts for the password when it has to create the owner:

```powershell
fly sprites exec --tty -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/app && read -r -s -p "Demo password: " PROSPECT_RADAR_SEED_PASSWORD && echo && export PROSPECT_RADAR_SEED_PASSWORD && NODE_ENV=production PROSPECT_RADAR_RUNTIME_KIND=sprite PROSPECT_RADAR_RUNTIME_NAME=prospect-radar PROSPECT_RADAR_DURABLE_ROOT=/home/sprite PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data npm run seed-demo -- --username demo-owner'
```

For a new owner, the command reports the selected workspace ID. If an existing username belongs to a workspace not labelled `Demo — Sample Data`, the seed refuses to continue; do not force it. Use a different demo username.

Take the dedicated demo baseline while the database is consistent:

```powershell
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/app && NODE_ENV=production PROSPECT_RADAR_DURABLE_ROOT=/home/sprite PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data npm run backup -- --out /home/sprite/prospect-radar/backups/demo-baseline.sqlite'
```

To reset local demo records later, stop writes, remove stale SQLite sidecar files, restore the dedicated baseline, and restart:

```powershell
fly sprites services stop http -s prospect-radar -o personal
fly sprites exec -s prospect-radar -o personal -- bash -lc 'cd /home/sprite/prospect-radar/data && rm -f prospect-radar.sqlite-wal prospect-radar.sqlite-shm && cp /home/sprite/prospect-radar/backups/demo-baseline.sqlite prospect-radar.sqlite'
fly sprites services start http -s prospect-radar -o personal
```

This restores the database only. It does not delete files already uploaded to Box. Remove the demo's generated drafts in Box itself, and leave unrelated Box files untouched. Repopulate the Box demo folder through the real connector; never invent Box file IDs or present illustrative sample records as live uploads or live connector results.

## 12. Redacted verification log template

Never include tokens, cookies, signed Box links, raw provider responses, account IDs, internal connector URLs, or database paths in a shared record.

| Field | Value |
|---|---|
| Date and time | `<UTC timestamp>` |
| Sprite | `prospect-radar` (personal organization) |
| Source commit | `<commit>` |
| Service URL | `https://<sprite-url>` |
| Runtime / worker | sprite / `<state>` |
| Storage | `<state>`; writable `<yes/no>` |
| Box | `<connected/setup/restricted/reauthorization>`; operation `<read/upload/retrieve>`; result `<redacted>` |
| Tavily | `<connected/setup/restricted/reauthorization>`; result count `<number>` |
| Last scheduled run | run `<id>`; status `<status>`; duplicate check `<pass/fail>` |
| Restart / wake | `<pass/fail>`; durable count check `<redacted-counts>` |
| Failure/fallback | `<none or explicit decision>` |

Keep the full underlying screenshots or logs only in the operator's approved private evidence store. Fixtures and mocks must be labelled as such and must not be presented as live connector proof.

## 13. Redacted verification record — 2026-12-30 (UTC)

| Field | Recorded value |
|---|---|
| Date and time | 2026-12-30, final local checks and live verification |
| Sprite | `prospect-radar` (personal organization) |
| Source commit | Recorded in the final submission commit and repository link |
| Service URL | `https://prospect-radar-bkwpp.sprites.app` |
| Runtime / worker | Node v26.10.0, npm 11.19.1; sprite runtime; embedded worker active; 33 built routes |
| Storage | ready and writable under `/home/sprite`; app records persisted across restart |
| Box | connected; live root read, folder creation, approved draft upload, and byte-for-byte retrieval verified; uploaded document was 905 bytes and its SHA-256 matched the approved revision |
| Tavily | connected; authorized live probe returned a public result; career scan `f252f144-4a3b-47cb-91cc-6ba4fe25cc66` completed with one saved contribution, five opportunity results, and one reconciled request |
| Scheduled automation | `radar-daily`, weekday 06:00 `Africa/Lagos`, 20-minute timeout, workspace `c8fda26d-76b9-4fb1-95db-91abcac1dc47`; first trigger created three completed jobs and a second trigger left the count at three; readiness linked run `d70ac6de-8496-4a99-8b0c-7773d08a2c4d` |
| Restart / wake | service restart preserved all counts; after `sprites stop`, the automation woke the Sprite and exited 0; after restart the login page returned HTTP 200; counts at that check were workspaces 2, profiles 2, tracks 3, opportunities 18, generated documents 1, uploads 1, runs 4, jobs 4 |
| Final demo trace | after the restart check, one live-sourced opportunity was given a manually authored cover letter, approved, and reconciled to Box; the run now has one saved contribution, five public sources, one output, and one approval, and the final generated-document and upload counts are 2 each |
| Backup | `verification-20261230-150259.sqlite`; 888,832 bytes; integrity `ok`; SHA-256 `7eb232b7c70b58592cb21e6725331a4e48e27456d4506a9182030da2c6773bca` |
| Fly Machine | old Machine `8592e4a4e5ee38` confirmed `stopped`; retained as rollback only |
| Connector scope | Box grant is broad and named for this Sprite; the app additionally requires a per-workspace folder allowlist. Provider credentials remain in Fly and were not copied into the Sprite |
| Unconnected optional providers | Gemini and GitHub remain `setup`; no claim of a connection |
| Local checks | typecheck passed; 81 unit/integration files and 388 tests passed; all 53 Playwright E2E tests passed; production build passed with 33 routes. A preparation-page race found during the final run was fixed with a latest-request guard and the clean suite was rerun |
| Judge access | Auto-idle is disabled for the judging window because direct HTTP requests returned 503 for a stopped Sprite. The scheduled automation can wake a stopped Sprite; an operator can start the service explicitly. Judge access still requires the app's own sign-in |
| Failure/fallback | No failure requiring rollback. The old Machine remains untouched and stopped |
