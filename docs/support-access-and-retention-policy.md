# Support Access and Retention Policy

Status: **Approved and in effect** (2026-12-31). Applies to the hosted Prospect Radar deployment on Fly Sprite `prospect-radar` and its Neon PostgreSQL database.

## 1. Support access

- **Aggregate-only by default.** Platform admins see aggregate counts and metadata (workspaces, jobs, usage totals, audit events) through `/admin`. The app has no impersonation feature and no endpoint that exposes a workspace's profile facts, evidence text, parsed documents, Box files or notification content to platform admins.
- **Customer content only with explicit written consent.** If a support case genuinely needs a look at workspace content, the operator must first obtain the customer's explicit written consent (for example by account email) that names:
  1. the workspace,
  2. what may be accessed (reason-scoped: specific pages, files or records),
  3. the support window, which is **at most 24 hours** from the start of access.
- **Every support access is logged.** Before and after any consented access, the operator records an entry in the platform admin audit trail (action, target workspace, reason, consent reference, start and end time) and in the operator notes. Access is read-only; no changes are made to customer data on the customer's behalf without a separate written request.
- **No silent access.** Reading customer content outside a valid consent window is a policy breach and must be reported to the customer.
- **Consent lapses.** When the 24-hour window ends, access stops; no standing access is granted to any workspace.
- **Admin audit retention: 12 months.** The `platform_admin_audit` table is append-only for the runtime roles and is retained for 12 months.

## 2. Data retention

| Data | Retention | How it is enforced |
|---|---|---|
| Admin audit log (`platform_admin_audit`) | 12 months (also stated as minimum; kept unless superseded) | Append-only; operator review |
| Service / application logs | 30 days | Host log rotation on the Sprite; no customer documents are written to logs |
| Sessions, email/reset tokens, platform admin sessions | Deleted after they have been expired for more than 30 days | Embedded worker sweep every 6 hours (`purgeExpiredAuthState`); PostgreSQL RLS policies on the four tables allow the worker role to read and delete only rows already past the window; the web runtime role has no DELETE grant |
| Box OAuth state (PKCE verifier ciphertext, state hash) | Deleted 1 day after expiry or consumption | Same 6-hour worker sweep and RLS policies |
| Box connections | Kept until the workspace disconnects; disconnect revokes the row | Revoked rows hold no usable tokens |
| Workspace data (profiles, facts, evidence, opportunities, records) | Kept until the workspace requests deletion | See section 3 |
| Neon backup history / point-in-time recovery window | **6 hours (actual verified)** | See section 4 |

Notes:
- The retention sweep runs in the embedded worker started by `src/instrumentation.ts`. It only deletes rows already expired beyond the windows above, so a missed sweep never deletes live data.
- Throttle counters (`auth_throttle`) and per-request integration ledgers (Gemini/Tavily usage) are bounded by workspace activity and kept for cap accounting; they hold no customer document text.
- Logs must never contain credentials, connector URLs, tokens or customer content; the app logs event names and IDs only.

## 3. Deletion requests

- **Identity-verified, operator-mediated.** There is no self-service account deletion. A deletion request must come from the verified owner email of the workspace (or be confirmed through a channel that proves control of that email), including the workspace name and a clear request to delete.
- **Processing target: 7 days** from identity verification. The operator confirms receipt, verifies identity, runs the deletion, and confirms completion to the customer.
- **What is deleted:** the workspace and its users/memberships, profiles, profile facts, evidence items and files, opportunities, records, jobs, notification outbox, workspace schedule, Box connection rows, Gemini consent, budgets and usage rows, auth tokens and sessions. Deletion uses the existing foreign-key `ON DELETE CASCADE` chains plus explicit deletes where no cascade exists; the operator verifies with row counts that nothing keyed to the workspace remains.
- **Backups:** deleted data may remain in the Neon history window only until it ages out — with the current 6-hour history retention (section 4) that is at most 6 hours after deletion, well inside the 7-day target. A branch or restore taken for the deletion is dropped.
- **Box files:** deleting a workspace in Prospect Radar never deletes or modifies files in the customer's Box account. Imported evidence is a copy inside Prospect Radar and is deleted with the workspace; the original Box files remain in Box under the customer's control. Disconnecting Box revokes the connection and keeps already-imported evidence until the workspace is deleted.
- **Partial deletion** (one record, one document, one user) is handled the same way: verified request, operator executes, completion confirmed within 7 days.

## 4. Neon backup retention — verified

Verified on 2026-12-31 against the production Neon project (region `aws-eu-west-2`, PostgreSQL 18) through the Neon connector:

- **Actual history / point-in-time recovery retention: 6 hours** (`history_retention_seconds: 21600`). A second, unrelated project on the same account also reports 6 hours.
- **Consequence:** recovery from accidental deletion or bad writes is possible only within the last 6 hours. This is the documented recovery window for the live deployment; the Sprite checkpoint and the stopped Fly Machine cover host-level recovery only and are not a substitute for database PITR.
- **Longer retention requires a Neon plan upgrade** with a larger history window (e.g. 7 or 30 days). If the plan changes, re-verify and update this section.
- **Restore drill:** restoring into a separate Neon branch (never over the production branch) and checking the marker workspace is documented in [postgres-production-runbook.md](postgres-production-runbook.md) (`npm run postgres:restore-drill`).

## 5. Change control

This policy may only be relaxed with explicit operator approval; any change to retention windows, support-access consent or deletion handling must be reflected here, in the README, and in the live deployment checks at the same time.
