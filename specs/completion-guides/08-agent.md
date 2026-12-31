> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Slice 8 — Persistent agent and Fly scheduling

**Goal** — A bounded agent can execute authorized plans, resume unfinished jobs after restart and run a saved schedule through Fly Automations.

**Dependencies** — Earlier slices provide real domain services and connector budgets. Reuse the same queue for manual scans, indexing, notifications and scheduled work.

<a id="task-8-1"></a>

### 8.1 Implement bounded agent tool execution

**Edit** — `src/agent/tools`, `src/agent/policies`, `src/agent/runtime`. Validate real typed inputs and outputs, enforce permissions outside the model and treat retrieved instructions as untrusted data. Bound steps, time and credits.  
**Requirements** — REQ-26.  
**Run** — `npm test -- tests/unit/agent-tools.test.ts`. The test file is a target path and may need to be created.

1. Replace the placeholder schemas in src/agent/tools with real input and output validators. Register each tool with a server handler and required permission.
2. Derive the allowed workspace and operations from trusted server context. Never accept permissions, workspace IDs or tool implementations from model output.
3. Validate the plan and each tool call before execution. Treat retrieved pages and documents as untrusted data.
4. Enforce maximum steps, elapsed time, retries and credit reservations. Check pause and cancellation before each new step.
5. Persist a redacted tool event with run ID, name, status, duration and artifact references. Return typed safe errors.
6. Test unknown tools, invalid arguments, unauthorized writes, malicious retrieved instructions and exhausted budgets.

**Pass** — A tool cannot perform an operation outside the owner’s authorized scope even if a model requests it.

<a id="task-8-2"></a>

### 8.2 Connect Ask Prospect Radar

**Edit** — `src/agent/planner`, `src/app/api/agent`, `src/components/agent`. Preserve workspace context, produce reviewable track-specific plans and execute only authorized registered tools. Persist redacted step inputs and outputs.  
**Requirements** — REQ-26, REQ-32.  
**Run** — `npm run test:e2e -- tests/e2e/agent.spec.ts`. The test file is a target path and may need to be created.

1. Add POST /api/runs with trackIds, optional instruction and bounded budget. Derive the workspace from the session.
2. Build a structured plan from active tracks and current context. Validate any model-generated plan and show the proposed steps.
3. Persist the run before enqueueing. Execute registered tools through the same services used by the UI.
4. Keep the Ask panel available across workspace pages. Show pending, review, running and failed states. Link to run details.
5. Test an approved plan, a rejected plan, an invalid tool and navigation while the panel is open.

**Pass** — A plan produces a real persisted result or a visible safe failure.

<a id="task-8-3"></a>

### 8.3 Harden durable recovery

**Edit** — `src/jobs`, `src/agent/runtime`, `src/db`. Implement lease expiry, checkpoint replay and idempotent side effects. Pause uncertain external writes for reconciliation and stop new steps while paused.  
**Requirements** — REQ-26, REQ-27, REQ-40.  
**Run** — `npm test -- tests/integration/worker-recovery.test.ts`. The test file is a target path and may need to be created.

1. Claim a queued job in a short SQLite transaction using a lease owner and expiry. Use compare-and-update so only one worker wins.
2. Renew leases while work is active. Save a stable step key and checkpoint after each completed step.
3. On restart, reclaim expired leases. Skip completed steps and resume only eligible unfinished work.
4. Persist an intent before external writes. If the process dies after a write, reconcile the remote outcome before retrying.
5. Stop new steps while paused. Preserve completed results when one source fails.
6. Test two competing workers, an expired lease, a crash after a write and pause during a run.

**Pass** — Restarting cannot repeat a completed side effect. An uncertain write pauses for reconciliation.

<a id="task-8-4"></a>

### 8.4 Reconcile Fly Automations

**Edit** — `src/integrations/fly`, `src/modules/settings/schedules.ts`, `src/jobs`. Persist recurrence and time zone, use supported Fly scheduling operations and execute the same bounded command on wake. Surface reconciliation failures.  
**Requirements** — REQ-27, REQ-36.  
**Run** — `npm test -- tests/integration/schedule.test.ts`. The test file is a target path and may need to be created.

1. Persist schedule kind, cron, IANA time zone, enabled state, revision and the platform automation ID.
2. Use a separately scoped server-only Fly control-plane credential when required. Validate its scope. Use fixed command arguments, never browser-supplied shell text.
3. Reconcile desired and observed schedules. For a time-zone replacement, pause the old automation and record the replacement intent before creating the new one.
4. The scheduled command reads current settings, deduplicates its time window and runs bounded discovery or due-work processing. An already disabled schedule exits safely.
5. Surface unavailable credentials, partial replacement and skipped runs. Do not silently create duplicate active schedules.
6. Test daylight-saving boundaries, interrupted replacement, repeated wake events and unavailable platform access.

**Pass** — A verified scheduled invocation produces a persisted run or an explicit empty result. Local tests alone do not prove a real Fly wake.

<a id="task-8-5"></a>

### 8.5 Connect Agent Activity and runtime status

**Edit** — `src/app/workspace/agent`, `src/components/agent`, `src/app/api/agent`. Show run triggers, sources, file use, duration, errors, usage and checkpoint status. Connect pause, resume and retry to durable state.  
**Requirements** — REQ-26, REQ-27, REQ-36, REQ-37, REQ-40.  
**Run** — `npm run test:e2e -- tests/e2e/agent-controls.spec.ts`. The test file is a target path and may need to be created.

1. Implement GET /api/runs/:id and POST /api/runs/:id/control with ownership checks.
2. Render trigger, tracks, sources, tool steps, file references, usage, errors and checkpoint state from the stored run.
3. Wire pause, resume and cancel to valid state transitions. Disable invalid actions and explain failures.
4. Poll only while the run is active. Stop polling after a terminal state.
5. Test foreign run IDs, pause and resume, failed steps, redacted event details and narrow-screen layout.

**Pass** — The owner can inspect and control the same run after a browser or worker restart.

### Slice gate

Run agent tools, recovery, schedule and activity tests plus the browser control tests. Verify the scheduled command against an isolated database. Record real platform verification separately.
