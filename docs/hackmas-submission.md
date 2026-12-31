> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Hack-mas 2026 submission — Box partner category

## Submission text

**Prospect Radar** is a personal opportunity agent that runs on one Fly.io Sprite. It keeps an evidence-backed professional profile, turns the tracks you activate into bounded public searches through Tavily, and uses Box, through Fly.io Sprites connectors, as the document and evidence library behind your profile — without ever putting provider credentials in the agent.

## Links

- **Code:** <https://github.com/tope-olajide/prospect-radar>
- **Live application (PostgreSQL build, Fly.io Sprite):** <https://prospect-radar-bkwpp.sprites.app>
- **Demo video (63s):** <https://github.com/tope-olajide/prospect-radar/releases/tag/hackmas-2026>
- **Submission video / social post:** _to be added by the entrant after posting_
- **Product story and status:** [README](../README.md)
- **Deployment and verification runbook:** [sprite-deployment-runbook.md](sprite-deployment-runbook.md)

The app keeps its own sign-in. Demo credentials belong in the Hack-mas submission entry, not in this public repository.

## Two builds, stated plainly

- **Live app today — PostgreSQL build on the Sprite.** Next.js app, embedded worker and connector clients on Sprite `prospect-radar`; Neon PostgreSQL through the Neon connector (RLS forced, least-privilege runtime roles); Box, Tavily, Resend and Gemini through Fly.io Sprites connectors. Public signup with email verification, password recovery, Box folder allowlist and evidence import (shared connector restricted server-side to the trusted owner workspace), manual and scheduled Tavily discovery with caps, Gemini consent and per-workspace budget gates (20/day, 200/month, 1,000 lifetime; live calls disabled because the provider rejects the approved model), and platform admin with TOTP MFA are verified live. See the runbook sections 6, 11 and 12.
- **Demo video — earlier SQLite baseline on the same Sprite.** The video was recorded before the PostgreSQL cutover and shows the earlier single-user demo: live Tavily scan, a manual cover-letter draft, approval, and a reconciled upload to Box. Those draft/approval/upload-back flows are **not** part of the hosted PostgreSQL release yet; the live app's Box features are connect, folder allowlist, list and evidence import.

## Why this is a Box submission

- Box is a real, working part of the product: the workspace connects through the Fly Box connector, approves specific folders, lists files only inside approved folders, and imports documents (PDF/DOCX/text, up to 10 MB) as parsed evidence in the user's profile.
- Box calls run server-side inside the Sprite through the Fly connector gateway; no Box credential enters the Sprite, browser, source or model context. Workspace connection rows store no provider tokens.
- Workspace data is scoped: one workspace cannot use another workspace's Box connection (404), and evidence rows are separate per workspace.
- **Shared-connector restriction (interim isolation):** because the Box connector is authorized once at the platform's Box account level, access to it is restricted server-side to the trusted owner workspace allowlist. Every other workspace sees the Box page as restricted and receives `403 BOX_RESTRICTED` on connect, folder listing/selection, import and evidence — verified by automated tests and a live two-workspace check. Public signup stays open for the rest of the product. Per-workspace Box OAuth so every customer can connect their own Box is the next step and is not yet implemented.
- The design for approval-gated output to Box (workspace folder allowlist plus explicit human approval of an exact draft revision, with reconciliation of uncertain uploads and a receipt linking provider result → saved item → draft revision → approval → Box file) was exercised on the earlier SQLite demo build and remains the product direction in the specification; it is not yet ported to the hosted release.
- Connector delete is not permitted (HTTP 403); the leftover verification file in Box must be removed manually.

## Why this is a Sprite submission

- One Fly.io Sprite runs the application, the embedded lease-protected worker and the single public `http` service (port 3000, always-on restart). Durable files live on the Sprite root; primary data lives in Neon PostgreSQL via the Neon connector.
- Five real Sprites connectors are connected for the Sprite: Box, Gemini, Neon, Resend and Tavily. Provider credentials stay in the Fly control plane.
- **Live checks on the current build:** health 200 `runtime=postgres` with app/database/worker/queue ok; public signup, verification and password recovery with real Resend sends (no send-failure log events); Box connect/allowlist/list/import for the trusted owner workspace (other workspaces restricted, `403 BOX_RESTRICTED`); Tavily manual and scheduled discovery with usage-ledger caps (20/day, 200/month, 2 queries/run, 5 results/query); Gemini consent and three-period budget gates (20/day, 200/month, 1,000 lifetime) with live calls disabled and zero completed usage; platform admin password + TOTP; a 49-check end-to-end harness passing plus the hardening follow-up (Box cross-customer isolation live check, controlled Gemini attempt blocked by the provider's model rejection, PG scheduled-discovery run, retention sweep, health 200, local suite 112 files / 544 tests).
- **Per-workspace scheduled discovery** runs through the workspace schedule and the embedded PostgreSQL worker (verified live 2026-12-31: enable with consent → worker claimed and completed a `discovery.scheduled` job → schedule advanced → disable canceled the queued next run). The weekday 06:00 `Africa/Lagos` Sprite automation created for the SQLite baseline is **paused** (no next run; kept only as a paused historical definition).
- **Recovery:** Sprite checkpoint `v1` and a pre-PostgreSQL backup are retained; PostgreSQL recovery uses Neon backups/PITR. The old Fly Machine `prospect-radar-prod` is stopped and kept as a cold fallback under a single-writer rule.

## What is deliberately not claimed

- Gemini live model calls are **disabled**: the approved `gemini-2.5-flash-lite` model is rejected by the provider as no longer available to new users (HTTP 404; provider recommends `gemini-3.5-flash-lite`). The limits (20/day, 200/month, 1,000 lifetime) are implemented and configured, and one controlled attempt returned `503 MODEL_UNAVAILABLE` with zero completed units and no spend. A replacement model needs operator approval. Manual profile entry remains available.
- Notification emails are **mocked**; only account emails (verification, reset) are really sent through Resend. Delivery status cannot be read back through the connector; confirm in the Resend dashboard.
- Growth & Positioning editing/analytics, opportunity assessment, tailored document generation/review/approval, Box upload-back, pipeline/outcomes/follow-ups and live notification emails are **not** in the hosted PostgreSQL release. Legacy SQLite routes return 404 on the live app.
- Support access and data retention follow the approved, published [policy](support-access-and-retention-policy.md); no self-service account deletion exists yet (identity-verified deletion is operator-mediated with a 7-day processing target).

## Live walkthrough (current build)

1. Open <https://prospect-radar-bkwpp.sprites.app> — sign in or create an account at `/stage/signup`; open the verification link sent by email.
2. Complete onboarding: describe yourself, review and confirm facts, choose tracks, finish. Open **Profile and tracks** to refine facts (provenance, confidence, versioning) and activate Career, Client Acquisition or Project Discovery tracks.
3. Open **Box** in the trusted owner workspace: connect, approve a folder, list its files and import a document into evidence; preview the parsed text. In another workspace, confirm the restricted panel and `403 BOX_RESTRICTED` responses.
4. Open **Jobs**: confirm worker/discovery/schedule status, enqueue and run a manual discovery, see provider calls recorded and opportunities persisted within caps; enable a schedule with explicit consent.
5. Open **Imported records** and **Notifications**; note that notification delivery is mocked in this release.
6. Open **/admin/login**, sign in with the operator password + TOTP, review the aggregate overview and audit log, then confirm a customer session cannot open `/admin`.
7. Check `/api/health` → 200 `runtime: "postgres"` and that legacy routes such as `/overview` return 404.

## Demo video outline (earlier SQLite baseline)

1. Sign in to the Sprite-hosted app.
2. See readiness for the Sprite runtime, durable storage, embedded worker, Box and Tavily.
3. Open the receipt for the live Tavily scan: five public results, one saved contribution, a manual cover-letter draft, approval, and a reconciled Box upload.
4. See the latest scheduled discovery and the weekday automation proof.
5. Open persisted opportunities in Radar.

The cover letter in the receipt is explicitly labelled as a manual draft; initial sample opportunities are clearly labelled as sample records. The live scan and the Box upload in the video are separate real records from that build.

## Suggested social post

> I built Prospect Radar for #Hackmas2026: a personal opportunity agent on a Fly Sprite. It keeps an evidence-backed profile, discovers live opportunities with Tavily through Sprites connectors, and uses Box as its document and evidence library through Fly connectors — with no provider credentials on the Sprite. @flydotio

## Final entrant checklist

- [ ] Submit the code link, live link, demo video, and the two-sentence description in the Hack-mas form.
- [ ] Put the demo sign-in in the form's judge-access field; do not commit it.
- [x] Upload the demo video and link it above.
- [ ] Post the social copy tagging `@flydotio` and include the demo link.
- [ ] Delete `prospect-radar-sprite-verification-mybnl7s5.txt` from Box → All Files → Evidence manually.
- [ ] Keep the old Fly Machine stopped until submission is safely recorded.
