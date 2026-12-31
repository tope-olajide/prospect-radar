> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Checkpoint decision record — Slice 1 and batch 2A

Status: **Approved by the PM on 2026-12-30; final 2A acceptance remains pending
Neon staging verification.** The PM relayed the explicit approvals through the
user. Neon resource setup still requires a separate setup authorization and
confirmation of applicable costs.

## Required decisions

| ID | Decision for the PM | Proposed choice | Why it is required now | State |
| --- | --- | --- | --- | --- |
| D1 | How new and legacy login identities coexist | New accounts use email and password. Imported legacy usernames remain valid. No account is linked to a legacy record by matching username or email. A legacy user claims and verifies an email only after authenticating. | 2A imports legacy owner credentials without inventing an email, and the stage sign-in must preserve that owner journey. | **Approved** |
| D5 with D1 | Whether the verified-email rule applies to imported legacy owners immediately | The verified-email rule applies to new accounts and email claiming. For this staging-only checkpoint, an imported username-only owner may access its own private workspace after password authentication. Public signup and self-service recovery remain disabled. Operator recovery requires audited out-of-band verification. Before public launch, the owner must claim and verify an email. | 2A's required browser journey is a legacy owner signing in and reviewing an imported profile and tracks. Applying D5 literally to a legacy account with no email would intentionally block that journey. This is a transition exception, not a permanent recovery policy. | **Approved** |
| D2 | Ownership and credentials for the Neon staging branch | The platform owns one Neon project. An operator creates a dedicated staging branch, a migration/owner role and a separate runtime role. The app receives only the runtime URL in a server-side secret. The Neon API key and migration owner are never available to the app. | The PM requires Slice 1 and 2A verification on an authorized Neon branch with separate roles. | **Approved** |
| D10 | Database driver for the always-on service and worker | Use a normal `pg` pool over TLS. Do not use a Neon serverless/HTTP driver unless the hosting model changes. | The staging service, worker and tests use this pool. | **Approved** |
| D12 | Staging data handling | Use synthetic data for routine tests and reviews. Production-derived data may be imported only after written operator authorization, with named access, separate credentials and the short retention in the staging policy. | The 2A import and the later Neon rehearsal require a documented rule before any real customer snapshot is used. | **Approved** |

The PM explicitly approved the legacy identity transition with D1 and D5; it is
not inferred from approval of the main plan.

## Not required for this checkpoint

- **D6:** application scoping and composite tenant foreign keys are implemented;
  RLS and the release-gate attacks remain Slice 4. This checkpoint makes no claim
  that RLS is present.
- **D7:** no production cutover, production backup change or SQLite rollback
  decision is being made. Production remains on SQLite.
- **D11:** no production activation or public feature exposure is approved.

## Approval record

The PM's explicit decision, relayed through the user, is recorded below.

| ID | Decision | Approved by | Date | Notes |
| --- | --- | --- | --- | --- |
| D1 | Approved as proposed | PM, relayed by user | 2026-12-30 | Approved together with the D5 transition. |
| D5 transition | Approved as the documented legacy-username transition | PM, relayed by user | 2026-12-30 | Staging-only transition; email claim/verification is required before public launch. |
| D2 | Approved as proposed | PM, relayed by user | 2026-12-30 | Separate migration and runtime roles; resource setup and costs still need authorization. |
| D10 | Approved as proposed | PM, relayed by user | 2026-12-30 | Normal `pg` pool over TLS. |
| D12 | Approved as proposed | PM, relayed by user | 2026-12-30 | Synthetic data only for this verification, as separately instructed. |

Related policy: [Staging data handling](staging-data-handling.md).

Related main plan: [Section 2 decisions and section 7 data rules](tasks.md).
