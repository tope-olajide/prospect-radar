> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Slice 5 — Verified email and relevant alerts

**Goal** — An owner explicitly opts in to selected opportunity tracks, verifies an address and receives only eligible alerts. Delivery and unsubscribe states are backed by real provider events and persisted consent.

**Dependencies** — Slices 1 through 4 provide sessions, durable jobs, qualified opportunities and the Fly gateway. Resend requires an authorized sending route and verified sender configuration. A public HTTPS webhook route is needed for delivery events.

<a id="task-5-1"></a>

### 5.1 Persist email consent and verification

**Edit** — `src/modules/notifications/tokens.ts`, `src/db`, `src/app/api/notifications`. Issue expiring hashed single-use tokens bound to workspace and address. Atomically consume tokens, rate-limit requests and require explicit alert consent.  
**Requirements** — REQ-28, REQ-39.  
**Run** — `npm test -- tests/integration/verification-tokens.test.ts`. The test file is a target path and may need to be created.

1. Add notification_settings and verification_tokens to the typed schema and migrations. Store the address encrypted with a server-only key and use a keyed hash for lookup.
2. POST /api/notifications/verify validates the address and an explicit request. Rate-limit by workspace and address. Create a random token and store only its hash, purpose and expiry.
3. Queue a verification message to the requested address. The link opens a confirmation page. POST /api/notifications/confirm consumes the token atomically after a user action.
4. Reject expired, used and invalid tokens. Replacing the address invalidates the prior verification and prevents alerts to the new address until verified.
5. Store alert consent separately from verification. Test concurrent token use, replay, expiry, rate limits and address changes.

**Pass** — Only one confirmation can consume a token. Verification alone never enables opportunity alerts.

<a id="task-5-2"></a>

### 5.2 Send through the Fly Resend connector

**Edit** — `src/integrations/resend`, `src/modules/resend`, `src/jobs`. Validate sender configuration and permitted gateway operations. Persist transactional verification and alert messages with separate purposes and idempotency keys.  
**Requirements** — REQ-30, REQ-31.  
**Run** — `npm test -- tests/integration/resend-dispatch.test.ts`. The test file is a target path and may need to be created.

1. Replace the fake ID returned by src/integrations/resend. Resolve the approved send operation and validate sender configuration.
2. Persist each outbox intent with purpose, recipient reference, frozen payload hash and a unique idempotency key. Keep sensitive payload data out of logs.
3. Verify that the gateway forwards the idempotency header before enabling automatic retries. Reserve any billable operation under the configured policy.
4. Record provider acceptance only after validating the actual response. Keep accepted separate from delivered.
5. Retry a transient error with bounded backoff and the same payload and key inside the documented 24-hour window. Pause an uncertain outcome after that window for reconciliation.
6. Test timeout before response, repeated dispatch, permanent error and an expired idempotency window.

**Pass** — Retrying an uncertain send cannot create a new payload or new key. Unsupported idempotency leaves automatic retry disabled.

<a id="task-5-3"></a>

### 5.3 Connect email onboarding and settings

**Edit** — `src/components/notifications`, `src/app/workspace/onboarding`, `src/app/workspace/settings`. Offer optional email, verification, independent tracks, fit rules, cadence and time zone. Require reverification after an address change.  
**Requirements** — REQ-28, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/email-onboarding.spec.ts`. The test file is a target path and may need to be created.

1. Add PUT and GET /api/notifications. Validate track IDs, fit thresholds, exclusions, cadence and IANA time zone.
2. Show an optional email step with separate Verify address and Enable alerts actions. Display pending, verified, expired and suppressed states.
3. Allow independent Career, Client Acquisition and Project selections. Reverification is required when the address changes.
4. Save consent time only after explicit approval. Keep the user's in-app Radar available when alerts are off.
5. Test declining consent, verifying an address, switching tracks and changing the address after opt-in.

**Pass** — Refreshing settings shows the saved state. A verified but non-consenting owner receives no opportunity alert.

<a id="task-5-4"></a>

### 5.4 Evaluate and queue eligible alerts

**Edit** — `src/modules/notifications/eligibility.ts`, `src/modules/notifications/outbox.ts`, `src/modules/discovery`. Evaluate current preferences and suppression after qualification. Deduplicate multi-track and repeated results, queue immediate alerts or time-zone-aware digests.  
**Requirements** — REQ-29, REQ-39.  
**Run** — `npm test -- tests/integration/outbox.test.ts`. The test file is a target path and may need to be created.

1. Call eligibility after a qualified opportunity is committed. Read current settings from SQLite rather than trusting a client-supplied score.
2. Require a verified address, consent, an active selected track, matching criteria, available opportunity and no suppression.
3. Insert notification items and an outbox intent in one transaction. Use a unique opportunity, recipient and notification-generation key.
4. Combine matching tracks for the same opportunity. Repeated unchanged scans do not create another alert.
5. For digests, compute the next due window in the saved time zone and skip an empty digest.
6. Test a disabled track, low fit, multiple matching tracks, repeated scans and daylight-saving boundaries.

**Pass** — One eligible opportunity yields one alert for the recipient. Excluded opportunities never enter the send queue.

<a id="task-5-5"></a>

### 5.5 Verify delivery events and retries

**Edit** — `src/app/api/webhooks/resend`, `src/modules/resend`, `src/jobs`. Verify signed raw webhook bodies, deduplicate events and preserve advanced status. Suppress bounces and complaints and use bounded backoff for transient failures.  
**Requirements** — REQ-30, REQ-39.  
**Run** — `npm test -- tests/integration/resend-webhook.test.ts`. The test file is a target path and may need to be created.

1. Read the raw webhook body and required signature headers at POST /api/webhooks/resend. Verify with the separate server-only signing secret before parsing or writing.
2. Reject invalid signatures. Deduplicate by provider event ID and match events to a stored provider message ID.
3. Retain event timestamps. An older event cannot regress an advanced valid delivery state.
4. Suppress opportunity alerts on permanent bounce or complaint. Recheck consent, track settings and availability immediately before dispatch.
5. Expose queued, sending, accepted, delivered, failed, suppressed and unknown states. Never infer delivery from a send response.
6. Test signed and invalid events, duplicate events, out-of-order delivery and suppression after a queued message.

**Pass** — Invalid events cannot change state. A provider-accepted message remains accepted until a verified delivery event arrives.

<a id="task-5-6"></a>

### 5.6 Connect unsubscribe and delivery visibility

**Edit** — `src/app/unsubscribe`, `src/components/notifications`, `src/modules/notifications`. Use revocable opaque tokens, cancel pending alerts after opt-out and recheck consent at dispatch. Render reasons, authenticated links and real delivery state.  
**Requirements** — REQ-29, REQ-31, REQ-39.  
**Run** — `npm run test:e2e -- tests/e2e/unsubscribe.spec.ts`. The test file is a target path and may need to be created.

1. Generate an unguessable revocable token scoped to the recipient and alert preferences. Do not put an email address in the URL.
2. GET /api/unsubscribe or the public confirmation page displays a confirmation without changing state. POST consumes the authorized action and cancels affected pending alerts.
3. Include the unsubscribe link, opportunity type, title, match reasons, source, uncertainty and authenticated detail link in each alert.
4. Render delivery history and the reason for each alert in Settings. Keep private Box contents out of email.
5. Test invalid, expired or revoked tokens, repeated unsubscribe, queued messages after opt-out and continued in-app access.

**Pass** — A valid unsubscribe prevents future opportunity messages without requiring sign-in.

<a id="task-5-7"></a>

### 5.7 Add controlled test email

**Edit** — `src/app/api/notifications`, `src/components/notifications`. Require an explicit action, verified owner address and quota. Show success only after a provider response.  
**Requirements** — REQ-31.  
**Run** — `npm test -- tests/integration/notification-controls.test.ts`. The test file is a target path and may need to be created.

1. Add POST /api/notifications/test with an explicit action and a server-side quota.
2. Resolve the verified owner address from storage. Ignore or reject any caller-supplied destination.
3. Use the normal outbox and dispatch path with a distinct test purpose. Report accepted or failed truthfully.
4. Test missing verification, quota exhaustion, provider failure and successful acceptance.

**Pass** — The test button cannot send to an arbitrary address or bypass the quota.

### Slice gate

Run token, outbox, dispatch, webhook and notification control tests plus email onboarding and unsubscribe browser tests. A real send is an explicitly authorized, budgeted check. Record sender and webhook readiness separately.

### Verification record — 2026-12-30

- `npm run typecheck` passed.
- `npm test` passed: 73 files and 338 tests.
- `npm run build` passed.
- `npm run test:e2e` passed: 38 tests.
- Focused notification suites passed: verification tokens, outbox, Resend dispatch, Resend adapter, signed webhooks and notification controls.
- Sender readiness was exercised with an isolated adapter only; no live Resend send was performed. A live send requires configured approved sender/domain, verified gateway idempotency forwarding, and an authorized budgeted request.
- Webhook readiness was exercised with signed local payloads only; no live Resend webhook delivery is claimed. The public route remains unverified until a provider webhook reaches the configured HTTPS endpoint with the server-only signing secret.
