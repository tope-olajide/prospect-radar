> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Implementation recipes for high-risk tasks

These recipes supplement the individual task cards. Names and SQL below are proposed examples. Adapt them to the migrated schema while preserving the behavior. Do not paste a recipe into production without its tests.

## Recipe A — Authenticated evidence removal

**Use with** — Tasks 1.5 and 2.5.

1. In DELETE /api/evidence/:id/local, resolve the session and validate CSRF before reading the body.
2. Parse the ID and confirmation. Reject invalid input with 422.
3. In a transaction, join evidence_items to evidence_files and filter by both item ID and session workspace ID.
4. If no row matches, return 404. Update only that owned row, remove its searchable text and flag linked drafts. Keep minimal historical references.
5. Return a success DTO. Do not call Box delete or change sharing permissions.

~~~sql
SELECT ei.id
FROM evidence_items AS ei
JOIN evidence_files AS ef ON ef.id = ei.evidence_file_id
WHERE ei.id = ? AND ef.workspace_id = ?;
~~~

Test with workspace A's session and workspace B's item ID. Expect 404 and confirm B's row is unchanged. Test a valid removal and search for the removed text.

## Recipe B — Durable job claim

**Use with** — Tasks 2.3, 3.5 and 8.3.

1. Add jobs with id, workspace_id, kind, payload_json, dedupe_key, state, available_at, lease_owner, lease_until, attempts and last_error. Add a unique dedupe key and an index on state and available_at.
2. Start a short write transaction. Select an eligible queued job or an expired lease. Claim it with a conditional update that checks its current state and lease expiry.
3. Check that exactly one row changed. Commit before calling any provider.
4. Renew the lease while working. Persist each step under a unique run ID and step key. Check the lease owner before committing a result.
5. On restart, skip completed steps. Reconcile an external write with unknown outcome before repeating it.

~~~sql
UPDATE jobs
SET state = 'running', lease_owner = ?, lease_until = ?, attempts = attempts + 1
WHERE id = ?
  AND ((state = 'queued' AND available_at <= ?)
    OR (state = 'running' AND lease_until <= ?));
~~~

Use the affected-row count to determine the winner. Store timestamps in a consistent UTC format. Test two connections claiming the same job and a worker losing its lease. A stale worker must not commit results.

## Recipe C — Provider transport and budget

**Use with** — Tasks 1.3, 3.2, 3.4 and 4.1–4.4.

1. Resolve a provider and operation from a fixed server-side map derived from authorized gateway discovery. Do not accept arbitrary URLs.
2. Check current source policy, capability, free eligibility and cache freshness.
3. Reserve the conservative maximum in a SQLite transaction. Include the unit type and account scope.
4. Commit, call the gateway with timeout and size bounds, and validate the response.
5. Reconcile actual usage. Keep an unknown reservation after a timeout until it can be reconciled.
6. Persist source observations and the selection reason. Return a typed failure if any gate fails.

For a 429, respect retry guidance and the remaining budget. For a source access denial, stop attempts on that source across providers. For an unavailable provider, choose an eligible alternative or mark the work deferred.

Test the last available unit with two concurrent requests. Exactly one reservation may succeed. Test that a fresh cache hit causes zero gateway calls.

## Recipe D — Evidence and approval

**Use with** — Tasks 2.6 and 6.1–6.7.

1. Store each selected claim as a fact ID plus immutable Box file ID, version and location. Reject an item outside the owner workspace or without confirmation.
2. Store the packet's opportunity ID, version, selected references, gaps and selection reasons.
3. Generate or edit a document using only the packet's confirmed references. Validate model claims against the supplied references.
4. Store a new revision for each edit. Bind approval to the revision, action, destination and hash of the exact payload.
5. On save, verify the approved revision and destination again. Persist an upload intent before sending bytes.
6. If the upload times out, look for the intended generated file in the approved folder and compare its identity or content. Pause when uncertain.

Test approving revision 1, editing revision 2 and trying to save with the old approval. Expect a conflict. Simulate remote success followed by a timeout and verify that reconciliation prevents a duplicate upload.

## Recipe E — Alert lifecycle

**Use with** — Tasks 5.1–5.7.

1. Verify the address using a hashed, expiring, single-use token. Store alert consent separately.
2. On qualification, evaluate current tracks, thresholds, exclusions and suppression. Insert the unique notification item and outbox intent together.
3. Before dispatch, recheck current consent and eligibility. Freeze the payload and idempotency key.
4. Send through the authorized Resend gateway. Record accepted only after a valid provider response. Retry only within verified idempotency guarantees.
5. Verify webhook signatures over the raw body. Deduplicate event IDs and preserve the most advanced valid status.
6. On permanent bounce or complaint, suppress future alerts. A valid unsubscribe POST cancels pending opportunity messages.

Test two tracks matching one opportunity, opt-out after queueing, duplicate webhooks and a timeout after the retry window. Assert the exact number of sends and database state after each step.

## Recipe F — Honest Radar animation

**Use with** — Tasks 1.7, 3.8, 3.9 and 9.5.

1. Render the diagram from the current run status and persisted result IDs. A static idle diagram is valid when no run exists.
2. On a new completed step, animate one short sweep. On a new persisted result, reveal its marker once.
3. Track the last displayed event ID so polling the same response does not restart animation.
4. Stop animation on completed, partial, failed or cancelled runs. Show the same status as text.
5. With reduced motion enabled, render the final state immediately and skip sweeps, stagger and movement.

Test the same event twice, a terminal event and a reduced-motion browser context. Verify no marker exists without a stored result and no animation remains active after the run ends.
