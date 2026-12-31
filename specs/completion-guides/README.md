> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Completion implementation guides

These guides expand [completion tasks](../completion-tasks.md) into implementation instructions. Start with the first unchecked task. Read its card, the linked requirements and the current files before editing. Complete one task and its tests at a time. Finish and verify each slice before starting the next.

## Evidence from the supplied analysis

The attached status report is useful as a map of the scaffolding. The current tree contains 83 files under src and 78 under tests. The original checklist has 80 checked subtasks, not 89. A checkbox alone does not verify a feature.

- The Box setup page is a heading. Folder creation currently returns approved names without calling Box.
- The scan queue is a process-local Map. The presence of lease and checkpoint tables does not make the queue durable.
- The URL helper blocks only localhost and 127.0.0.1 in a separate validator. The fetch function does not invoke that validator.
- Session cookies set SameSite=Lax and HttpOnly. The production Secure flag and CSRF enforcement are missing.
- The original design uses the Fly connector authorization mechanism. Add a separate OAuth flow only if the supported connector actually requires one.
- The prior audit recorded a successful typecheck, 157 passing Vitest tests, 12 passing and 3 failing browser tests, and a failed production build during owner seeding. Repeat checks after changes.

## How to use each card

1. Inspect the named files and their callers. Preserve working behavior and existing database contents.
2. Write the listed failing tests first where practical. Use a temporary SQLite file per test and deterministic connector doubles at the HTTP boundary.
3. Implement the numbered steps in order. Add the route and UI wiring where the card specifies it.
4. Run the named checks. Do not mark a task done for an unconditional assertion, an invented provider ID or a page that merely renders a heading.
5. Report changed files, checks, failures and any unverified live integration. Stop at the requested task boundary.

## Shared contracts

Use the exact design contracts in [design section 5](../design.md#5-interfaces-and-validation) and [boundary types](../design.md#boundary-types-and-state-rules). Route paths in the design are relative to /api. Derive workspaceId from the session. Never accept it from the browser. Scope reads and writes through the owning workspace, including joins through parent records.

For JSON mutations validate with Zod before invoking domain logic. Return a redacted error object with code, message and requestId. Use 401 for missing sessions, 404 for inaccessible records, 409 for stale revisions, 422 for invalid input and 429 for rate limits. Use 403 for an authenticated action forbidden by policy. Set no-store on private responses. GET must not change consent, consume tokens or perform external writes.

Use UTC ISO timestamps for stored instants and IANA zones for display and schedules. Use transactions for related local writes. Do not hold a SQLite transaction open during a network call. Persist intent before an external write and reconcile uncertain outcomes before retrying.

## Connector rules

Read the actual Sprite connector discovery result and the provider usage instructions. Map only supported operations to fixed server-side routes. Keep gateway URLs, credentials and signed URLs out of client responses, prompts and logs. The existing environment-variable factory is not proof of a connected account.

Use a test transport for automated error cases. A live probe needs explicit authorization and verified free allowance. Reserve its cost before the call. If free-only terms or gateway capabilities are unknown, leave the operation unverified and disabled for unattended use. Never substitute a direct paid provider key or bypass a source denial.

## UI rules

Follow [UI and motion direction](../ui-ux-direction.md). Use real server state for all counts, scores, progress and success messages. A disabled or unavailable integration must explain how to recover. Include keyboard and reduced-motion checks in the slice that adds the interaction. Keep sample data confined to isolated tests or an explicitly labelled sample workspace.

## Slice guides

- [1 — Secure workspace and onboarding](01-workspace.md)
- [2 — Box evidence](02-box.md)
- [3 — Career discovery and Radar](03-discovery.md)
- [4 — Multi-track discovery](04-multi-track.md)
- [5 — Email and alerts](05-notifications.md)
- [6 — Preparation Studio](06-preparation.md)
- [7 — Pipelines and follow-ups](07-pipelines.md)
- [8 — Agent and scheduling](08-agent.md)
- [9 — Growth and regression](09-growth.md)

- [Visual implementation guide](10-visual-implementation.md)
- [API, persistence and test examples](11-contract-examples.md)
- [High-risk implementation recipes](12-implementation-recipes.md)

## Prompt for the coding agent

Copy the following prompt and replace the task number with the next unchecked task.

~~~text
Implement completion task 1.1 only.
Read AGENTS.md, specs/completion-tasks.md and the task's linked guide.
Read the relevant installed Next.js documentation before editing code.
Inspect the existing implementation and write the specified failing tests.
Follow the numbered steps and preserve existing data and user changes.
Use supported Fly connector operations for external services. Keep live checks
disabled until their authorization and free allowance are verified.
Run the task's listed checks. If a check fails, diagnose and fix the task.
Mark the task complete only after its pass conditions are met.
Report changed files, test results and any unverified live integrations.
Stop after this task and wait for the next instruction.
~~~
