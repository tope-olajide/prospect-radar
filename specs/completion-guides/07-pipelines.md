# Slice 7 — Pipelines and follow-ups

**Goal** — The owner can move each opportunity through its valid track stages, record a confirmed action and see due follow-ups. Notes and outcomes remain linked to the opportunity.

**Dependencies** — Slice 6 provides versioned drafts and approvals. Use the shared workspace authorization and durable job services.

<a id="task-7-1"></a>

### 7.1 Implement opportunity-specific stages

**Edit** — `src/modules/pipelines`, `src/db`, `src/app/api/pipelines`. Persist transitions per track and opportunity. Require user confirmation for contact and submission, and write timeline events in the same transaction.  
**Requirements** — REQ-24.  
**Run** — `npm test -- tests/integration/pipelines.test.ts`. The test file is a target path and may need to be created.

1. Read the stage lists in REQ-24.1 through REQ-24.3. Define a separate transition graph for Career, Client Acquisition and Projects.
2. Store the current stage on the opportunity or its track relationship. Replace the generic insert in src/modules/pipelines with an update scoped by workspace and expected version.
3. For Applied, Contacted and Submitted require an explicit owner confirmation with time and source. Do not trust a caller-supplied requiresConfirmation flag.
4. In one transaction validate the transition, update the stage and append a timeline activity. Return 409 for stale state and 404 for an inaccessible record.
5. Test every allowed transition and representative forbidden transitions for each track. Verify a failed update writes no activity.

**Pass** — Moving one opportunity never changes another opportunity. A draft or Box upload cannot move a record to Submitted.

<a id="task-7-2"></a>

### 7.2 Link activities and follow-ups

**Edit** — `src/modules/followups`, `src/modules/pipelines`, `src/jobs`. Store notes, replies, meetings, outcomes and due reminders against opportunities. Respect do-not-contact and distinguish draft, sent and delivered.  
**Requirements** — REQ-25, REQ-40.  
**Run** — `npm test -- tests/integration/followups.test.ts`. The test file is a target path and may need to be created.

1. Add opportunityId and optional contactId relationships to followups and activities. Migrate existing records without guessing their opportunity.
2. Implement POST /api/followups with opportunityId, dueAt and reason. Validate ownership and store UTC plus the original time zone.
3. Implement PATCH /api/followups/:id for reschedule, completion and dismissal. Record the change in the timeline.
4. Suggest timing from the last confirmed interaction and any known deadline. Keep the suggestion editable.
5. When a contact is marked do-not-contact, suppress related outreach reminders. The due-work command rechecks suppression before showing a reminder.
6. Test two contacts with the same name, a past due time, a changed time zone and cross-workspace access.

**Pass** — A due reminder links to the right opportunity and disappears when completed or suppressed.

<a id="task-7-3"></a>

### 7.3 Connect accessible pipeline views

**Edit** — `src/app/workspace/pipeline`, `src/components/pipeline`, `src/app/api/followups`. Build a responsive board and list alternative with stage controls, timeline and reminder actions. Animate confirmed transitions without moving keyboard focus.  
**Requirements** — REQ-24, REQ-25, REQ-35, REQ-40.  
**Run** — `npm run test:e2e -- tests/e2e/pipeline.spec.ts`. The test file is a target path and may need to be created.

1. Build a track selector and stage board from the server's current records. Provide a list view with labelled stage controls for keyboard and mobile users.
2. A stage move that implies contact or submission opens a confirmation dialog showing the action and time. Cancel leaves the stage unchanged.
3. Use optimistic display only with rollback on failure. Refetch after a conflict and preserve focus.
4. Show notes, timeline, follow-up actions and the difference between draft prepared, user-confirmed sent and delivery confirmed.
5. Animate a successful move with a short opacity transition. Disable movement under reduced motion.
6. Test a stage change, cancellation, failed save, due reminder and keyboard-only operation.

**Pass** — A reload preserves stages and notes. Every visible action calls a real authorized endpoint.

### Slice gate

Run pipeline, activity and follow-up integration tests and the pipeline browser test. Check that confirmed outcomes are stored for the reporting slice.

### Verification record — 2026-12-30

- `npm run typecheck` passed.
- `npm test` passed: 73 files and 354 tests.
- `npm run build` passed.
- `npm run test:e2e` passed: 41 tests. The pipeline browser tests cover stage confirmation, cancellation, rejected stale-stage moves, due reminders, do-not-contact suppression, completion, board/list views, reload persistence and keyboard-only operation.
- Focused pipeline, follow-up, activity and worker suites passed. Every allowed transition for each track, confirmation requirements, forbidden transitions, stale versions, cross-workspace denial and timeline logging were exercised.
- Reminder jobs surface due work without sending a message. No outbound message was sent or claimed as delivered.
