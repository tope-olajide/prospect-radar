> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# API, persistence and test examples

**Purpose** — These examples remove ambiguity for the coding model. They are proposed contracts for the tasks, not evidence that the routes already exist. Use [design section 5](../design.md#5-interfaces-and-validation) as the authority for required behavior. Reuse existing types when they match. Add schemas and tests before wiring the UI.

## 1. Common request flow

For a protected mutation, implement this order in the route handler and shared server helpers.

1. Read the session cookie and resolve a non-revoked, unexpired session.
2. Validate the origin and CSRF token. Login uses a pre-authentication nonce. Public signed webhooks and token-authorized confirmation routes use their own checks.
3. Parse the body with a bounded Zod schema. Reject unexpected sensitive fields such as workspaceId.
4. Look up the requested record through the session workspace. Return 404 if it belongs to another workspace.
5. Call the domain service with the trusted workspace ID. Use a transaction for related local writes.
6. Return a safe DTO. Log a request reference and redacted error code on failure. Do not send raw SQL, gateway URLs or secrets to the browser.

A proposed error response is

~~~json
{
  "error": {
    "code": "STALE_REVISION",
    "message": "This draft changed. Reload the latest version before saving.",
    "requestId": "request-reference"
  }
}
~~~

Use 401 for no session, 403 for forbidden actions, 404 for inaccessible records, 409 for stale versions, 422 for invalid input and 429 for rate limits. Do not reveal whether another workspace owns a record. Private responses must not be cached.

## 2. Profile and tracks

POST /api/profile/proposals accepts a description after processing consent has been recorded. Enqueue a bounded extraction and return a run ID. A model failure leaves manual entry available.

~~~json
{
  "description": "I design brand identities for small hospitality businesses."
}
~~~

A proposed fact returned for review has a stable ID, type, value, confidence, source type, status and checked time. Keep it proposed until the owner confirms it. POST /api/profile/facts/:id/decision accepts a decision and optional edited value.

~~~json
{
  "decision": "edit",
  "value": "Brand identity design for hospitality businesses"
}
~~~

PUT /api/tracks/:type accepts active, preferences and weights. Validate the type against career, client and project for the discovery UI. Store each track independently. For a client track, include target industries, geography, customer types and service fit. For a project track, include availability, rate and capacity where supplied. For a career track, include role, work mode, location and compensation preferences.

**Test example** — Save Career with remote work and Client Acquisition with hospitality targets. Pause Career. Reload both tracks. Assert that client settings did not change and the next scan excludes Career.

## 3. Box and evidence

POST /api/box/workspace accepts selectedFolderId, consent and createStructure. Verify the selected folder using the authorized gateway. Persist consent only after validation. Folder creation is an external write and needs an intent and reconciliation path.

POST /api/box/index accepts fileIds and optional expectedVersions. The response contains a runId only after the run and jobs commit. A worker checks current ancestry and selection again before download.

~~~json
{
  "fileIds": ["123456"],
  "expectedVersions": { "123456": "7" }
}
~~~

Store evidence_files by workspace, Box file ID and version. Store evidence_items with the file reference, text and a location object such as page, slide or sheet and row. Link confirmed facts through fact_evidence. Reindexing version 8 must not overwrite version 7 or the owner's confirmation.

**Test example** — Index one valid file and one inaccessible file. Assert that the valid file is searchable, the failed file has an actionable error, and neither original was modified. Remove a local item and assert that search and future matching exclude it.

## 4. Discovery and scoring

POST /api/runs accepts selected active track IDs and optional bounded limits. Resolve IDs against the authenticated workspace. Return 202 with runId after the database commit. GET /api/runs/:id returns status and redacted events. Poll only while the run is active.

~~~json
{
  "trackIds": ["00000000-0000-4000-8000-000000000001"],
  "budget": { "maxSteps": 10, "maxDurationMs": 60000 }
}
~~~

The limits above are test inputs. Clamp them to server policy. Never accept a provider URL or credentials from the browser or model.

Use the scoring rules in design section 5. Each dimension is 0–1 or unknown. Divide the weighted sum of known values by the sum of all configured weights and multiply by 100. Coverage is the known weight divided by total weight.

| Test dimensions | Expected result |
| --- | --- |
| Three equal weights, values 1, 0.5, unknown | Score 50, coverage 2/3, unknown shown |
| Three equal weights, all values 1 | Score 100, coverage 1 |
| Any known mandatory failure | Disqualified regardless of score |
| Unknown mandatory eligibility | Review regardless of high weighted score |
| All weights zero or a negative weight | Reject the update |

Apply the configured priority thresholds after mandatory checks. Persist the dimensions and evidence references so the UI can reproduce the score.

**Test example** — Two providers return the same canonical URL. Assert one opportunity, two source observations and preserved notes. A different role at the same company must remain separate. An access denial must block fallback to the same source.

## 5. Budget reservation

1. Determine the provider, operation, account scope, unit type and conservative maximum cost.
2. In a SQLite transaction, compare the reservation against run and account limits. Insert a unique reservation key if there is room.
3. Commit before making the network call.
4. Reconcile actual usage when known. Retain a conservative reservation after an unknown timeout until the outcome can be checked.
5. Record the routing reason and result references. Never sum unlike units.

**Test example** — With one remaining request, start two reservations concurrently. Exactly one succeeds. A fresh cache hit issues no request. An expired trial and unknown free eligibility both block unattended calls.

## 6. Notifications

POST /api/notifications/verify requires an explicit request and a validated address. Store a token hash with expiry and purpose. The public page shows confirmation. POST /api/notifications/confirm atomically consumes the token. Verification does not enable alerts.

PUT /api/notifications stores consent, selected tracks, criteria, cadence and time zone. Recheck all of these immediately before sending. Insert a unique recipient/opportunity/notification-generation item with the outbox intent in one transaction.

Use a frozen payload and stable idempotency key for Resend. A provider-accepted response is not a delivery event. Verify the webhook signature over the raw body and deduplicate events before changing state. After an uncertain send exceeds the documented idempotency window, pause for reconciliation.

**Test example** — A Career and Client match for the same opportunity produces one alert. Disable alerts before dispatch and assert zero sends. Replay a signed delivery event and assert one state change. A permanent bounce suppresses further alerts.

## 7. Preparation and approvals

POST /api/opportunities/:id/prepare accepts documentTypes and optional selectedEvidenceIds. Check every selected ID against the workspace and confirmed evidence. Return the run reference after enqueueing generation.

PATCH /api/documents/:id accepts content and expectedRevision. A stale revision returns 409 and the UI retains the unsaved text. A successful edit creates a new draft and invalidates approval of the old payload.

Approval binds the action, destination and exact payload hash. POST /api/documents/:id/save-box validates the revision and folder, persists an upload intent and queues the upload. If the response is lost, inspect the approved folder and reconcile the content before retrying.

**Test example** — Approve revision 1, edit to revision 2 and attempt to save using the old approval. Assert rejection. Reapprove revision 2 and simulate an upload timeout after remote success. Assert reconciliation links the existing file rather than creating a duplicate.

## 8. Pipelines and agent recovery

A stage transition uses the opportunity's track graph. The server determines whether confirmation is required. Applied, Contacted and Submitted require a user-confirmed external action and a timestamp. Save the transition and activity together.

A job claim uses a lease owner and expiry. Claim in a short transaction, renew during execution and checkpoint each completed step. On restart, skip completed steps. Pause before repeating an external write whose outcome is unknown.

**Test example** — Two workers claim one job. Only one wins. Crash after an external write but before the checkpoint. On restart, reconcile the write and assert it is not repeated. Pause a run and assert no new step starts.

## 9. UI test fixtures

Use isolated test data with a fictional designer, a confirmed brand-identity fact, a Box file version and two opportunities with different requirements. Add one direct request and one inferred business signal. Include a failed source and an unavailable connector.

Assert that the displayed score, source, track and status match the database. Click Save and reload. Open a detail link directly. Test the same actions at 390 px width and with reduced motion. A scan indicator must stop when the run ends.

Keep fixture construction under tests. A screenshot with fixture data proves layout only. It does not prove a live provider connection.
