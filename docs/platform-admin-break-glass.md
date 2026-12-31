# Platform admin break-glass recovery

This procedure is separate from the normal admin API and from the production cutover runbook. It is for restoring operator access to the isolated platform-admin boundary when the bootstrap owner identity is locked out, disabled or lost. It is **not** a route to read, search or modify customer profile, evidence, opportunity or message content, and it never bypasses tenant RLS for normal application requests.

## Preconditions

- A recorded incident/change entry exists with the approving operator, reason, timestamp and an independent reviewer where available.
- The operator has approved access to the deployment secret store and to a short-lived owner/migration database connection that is **not** configured on the app or worker runtime.
- No credential, connection URL, session token or password is pasted into chat, tickets, source files or logs.

## Break-glass cases and actions

1. **Lost admin password or authenticator (identity still active and bootstrap record intact).**
   - If a password reset is needed, follow the password steps below.
   - If the authenticator/TOTP secret is lost, use an unused one-time recovery code from the enrollment file for one sign-in, then re-enroll MFA with the operator command below. If no recovery code remains, the operator (using the owner connection) revokes existing admin sessions and re-enrolls TOTP with `postgres:enroll-admin-mfa`; the runtime role cannot delete MFA rows or recovery codes.
   - Enrollment/rotation is operator-only: `POSTGRES_ADMIN_MFA_EMAIL=<admin email> node --env-file=.env.production.local ./node_modules/tsx/dist/cli.mjs scripts/postgres-enroll-admin-mfa.ts`. Enrollment material (otpauth URI, TOTP secret, recovery codes) is written to the git-ignored local file `.env.admin-mfa.local.json` (override with `POSTGRES_ADMIN_MFA_OUTPUT_FILE`), never to logs or chat. Import the otpauth URI into an authenticator, store recovery codes offline, then delete the file. Running the command again rotates the TOTP secret and invalidates all previous recovery codes.
   - Revoke existing admin sessions as the owner connection: `UPDATE platform_admin_sessions SET revoked_at = now() WHERE admin_user_id = '<admin-uuid>' AND revoked_at IS NULL;`
   - Generate a fresh password hash with the application's `hashPassword` helper on a trusted operator workstation (for example through a local `tsx` command that reads the new password from a hidden prompt or process-scoped environment variable and prints only the hash).
   - Update the identity through the owner connection: `UPDATE platform_admin_users SET password_hash = '<hash>', updated_at = now() WHERE id = '<admin-uuid>';` Never put the plaintext password in shell history or SQL files.
   - Store the new password in the deployment secret store, then sign in at `/admin/login` and confirm the session and audit rows.

2. **Bootstrap owner was demoted or disabled and no active platform_owner remains.**
   - Use the owner connection to verify `platform_admin_bootstrap` names the intended singleton identity, then restore `role = 'platform_owner'` and `status = 'active'` on that identity only.
   - Revoke its existing sessions as in case 1 so re-authentication is required.
   - Do not insert a second bootstrap row; `platform_admin_bootstrap` is immutable and append-only audit/identity guards remain in force.

3. **Admin session table issue or suspected token exposure.**
   - Revoke all sessions for the affected admin user (or all admins during a confirmed incident) through the owner connection.
   - Rotate the admin password and deployment secret as in case 1, then review `platform_admin_audit` for unexpected `admin.signed_in`, role, suspension or quota actions.

4. **Database or branch recovery.**
   - Follow the [production PostgreSQL runbook](postgres-production-runbook.md) PITR restore procedure into a separate branch. Never point production or the admin boundary at the restored branch until the recovery point and data-loss window are accepted.
   - Break-glass admin recovery never calls a customer API, impersonates a customer or reads tenant content. If customer-data recovery is required, it is a separate approved restore/incident action.

## Normal operator path (preferred)

When an active `platform_owner` is available, use the audited operator commands instead of direct SQL:

- Create the singleton admin with `npm run postgres:bootstrap-admin` (uses `POSTGRES_STAGING_MIGRATION_URL` and `POSTGRES_ADMIN_BOOTSTRAP_*` values from the secret store; never on the app runtime).
- Assign roles with `npm run postgres:assign-admin-role` and `POSTGRES_ADMIN_ACTOR_ID`, `POSTGRES_ADMIN_TARGET_ID`, `POSTGRES_ADMIN_ROLE` and `POSTGRES_ADMIN_ROLE_REASON`.
- Enroll or rotate TOTP MFA with `npm run postgres:enroll-admin-mfa` and `POSTGRES_ADMIN_MFA_EMAIL`; the command refuses to print secrets and writes the enrollment material to the git-ignored local output file.

## Post-recovery verification

- Sign in at `/admin/login` with the new password and a current TOTP code (or an unused recovery code), confirm the service health, aggregate totals and audit log load, then sign out. Every admin sign-in requires MFA; a TOTP code is accepted once and each recovery code is single-use.
- Confirm no customer password, token, tenant content or admin password appears in responses, UI or logs.
- Record the recovery time and outcome in the change/incident log. Direct owner-connection actions are outside the admin API audit table, so the incident record is the audit for the SQL step; any subsequent in-app action is recorded normally.
- Rotate any credential that may have been exposed and keep production admin disabled unless its separate approval is recorded.
