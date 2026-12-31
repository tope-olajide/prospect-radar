# Prospect Radar

Prospect Radar is a personal opportunity agent that finds relevant work, keeps the evidence behind each result, and prepares human-reviewed drafts. This repository is the Fly.io Hack-mas 2026 submission in the Box partner category.

**Live app:** <https://prospect-radar-bkwpp.sprites.app> (application sign-in required)  
**Demo video (63s):** <https://github.com/tope-olajide/prospect-radar/releases/tag/hackmas-2026>  
**Hack-mas notes:** [docs/hackmas-submission.md](docs/hackmas-submission.md)

## Demo access

The app keeps its own sign-in. Demo credentials are provided privately in the Hack-mas submission entry and are deliberately not committed to this repository.

## What it does

- Runs as one personal agent on a **Fly Sprite** with durable storage and an embedded worker.
- Uses **Tavily** for live, budgeted discovery and records every provider contribution.
- Uses **Box** as the approved-output destination, with a per-workspace folder allowlist and an explicit approval step before upload.
- Keeps a traceable receipt from provider request to saved opportunity, draft revision, approval, and Box version.
- Wakes on a weekday **Sprites automation**, queues a bounded daily cycle, and prevents duplicate work with durable idempotency keys.

The default demo account uses clearly labelled sample opportunities. Its live scan, manual draft, approval, and Box upload are separate real records. No provider credential is stored in the app, browser, or Sprite filesystem; Box and Tavily are reached through Fly connectors.

## Architecture

```text
Browser
  -> Next.js app on one Sprite (HTTP port 3000)
       -> SQLite on durable Sprite storage
       -> embedded lease-protected job worker
       -> Fly connector gateway -> Box
       -> Fly connector gateway -> Tavily
Sprites automation (weekday 06:00 Africa/Lagos)
  -> radar-cycle client
       -> same durable queue
       -> same embedded worker
```

The migration design, requirements, and task record live in [`specs/hackmas-sprites`](specs/hackmas-sprites). The operator path, including backup, sleep/wake, automation, and rollback, is in the [Sprite deployment runbook](docs/sprite-deployment-runbook.md).

The PostgreSQL staging design and task record live in [`specs/postgres-saas`](specs/postgres-saas). Slice 10 admin controls and the Slice 11 production PostgreSQL cutover are prepared but not activated in production; see the [production PostgreSQL cutover and recovery runbook](docs/postgres-production-runbook.md), the [Slice 11 operator checklist](docs/slice11-operator-checklist.md) and the [Slice 11 readiness and rehearsal report](docs/slice11-readiness-report.md) for the required decisions, secret names (never values), health checks, ETL/restore/rollback commands and approval gates. Production still runs on SQLite until the approved cutover.

## Local development

Requirements: Node 22 or newer, npm, and the native build tools needed by `better-sqlite3`. The production Sprite was validated on Node v26.10.0.

```powershell
npm install
npm run dev
```

Useful checks:

```powershell
npm run typecheck
npm test
npm run test:e2e
npm run build
```

The local database and provider setup are documented in the runbook. Never commit a database, `.env`, connector URL, or provider credential.

## Safety and limits

- The app keeps its own sign-in even though the Sprite URL is publicly reachable.
- A Box upload requires both a workspace folder allowlist and a separate approved revision.
- An uncertain upload is reconciled against the approved folder; it is not silently retried into a duplicate.
- Required connectors and readiness states are shown honestly. Gemini and GitHub remain optional and unconnected.
- The sleep-to-automation wake path was verified. Direct HTTP requests do not wake a stopped Sprite, so auto-idle is disabled for the judging window; restore it after judging when always-on access is no longer needed.
