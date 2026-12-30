import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  bootstrapStagingOwner,
  loginWithPassword,
  readStagingWorkspace,
  resolveStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import {
  registerWithEmail,
  requestEmailVerification,
  requestPasswordReset,
  resetPasswordWithToken,
  verifyEmailToken,
  VERIFY_EMAIL_TTL_MS,
  type TokenOutcome,
} from "@/modules/auth/registration";
import type {
  AuthEmailAdapter,
  AuthEmailMessage,
} from "@/modules/auth/email-delivery";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice3-private-workspace-password-77";
const NEW_PASSWORD = "Slice3-fresh-password-horse-battery-91";

function captureEmail(): { adapter: AuthEmailAdapter; messages: AuthEmailMessage[] } {
  const messages: AuthEmailMessage[] = [];
  return {
    messages,
    adapter: {
      name: "test",
      async deliver(message) {
        messages.push(message);
      },
    },
  };
}

function tokenFromLink(link: string): string {
  return new URL(link).searchParams.get("token") ?? "";
}

function uniqueEmail(label: string): string {
  return `${label}-${randomUUID()}@example.test`;
}

describePg("PostgreSQL self-service registration and recovery", () => {
  let isolated: IsolatedPostgres;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
  });

  afterAll(async () => {
    await isolated.teardown();
  });

  beforeEach(async () => {
    await isolated.pool.query("DELETE FROM auth_throttle");
  });

  async function createVerifiedCustomer(email: string) {
    const mailbox = captureEmail();
    const registration = await registerWithEmail(isolated.pool, {
      email,
      password: PASSWORD,
      clientIp: `198.51.100.${Math.floor(Math.random() * 200) + 1}`,
      adapter: mailbox.adapter,
    });
    expect(registration.kind).toBe("created");
    if (registration.kind !== "created") throw new Error("registration failed");
    const verification = await verifyEmailToken(isolated.pool, {
      token: tokenFromLink(mailbox.messages[0].link),
    });
    expect(verification.kind).toBe("verified");
    return { ...registration, mailbox };
  }

  it("creates one private workspace atomically and blocks the unverified account", async () => {
    const email = uniqueEmail("atomic");
    const mailbox = captureEmail();
    const created = await registerWithEmail(isolated.pool, {
      email,
      password: PASSWORD,
      clientIp: "198.51.100.40",
      adapter: mailbox.adapter,
    });
    expect(created.kind).toBe("created");
    if (created.kind !== "created") return;

    const account = await isolated.pool.query<{
      email: string;
      emailVerifiedAt: Date | null;
      workspaceId: string;
      role: string;
      profileCount: string;
      onboardingCount: string;
    }>(
      `SELECT u.email, u.email_verified_at AS "emailVerifiedAt",
              wm.workspace_id AS "workspaceId", wm.role,
              (SELECT count(*) FROM profiles p WHERE p.workspace_id = wm.workspace_id) AS "profileCount",
              (SELECT count(*) FROM onboarding_state o WHERE o.workspace_id = wm.workspace_id) AS "onboardingCount"
         FROM users u
         JOIN workspace_memberships wm ON wm.user_id = u.id
        WHERE u.id = $1`,
      [created.userId],
    );
    expect(account.rowCount).toBe(1);
    expect(account.rows[0]).toMatchObject({
      email,
      emailVerifiedAt: null,
      workspaceId: created.workspaceId,
      role: "owner",
      profileCount: "1",
      onboardingCount: "1",
    });

    const token = tokenFromLink(mailbox.messages[0].link);
    expect(mailbox.messages).toHaveLength(1);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    const stored = await isolated.pool.query<{
      tokenHash: string;
      usedAt: Date | null;
      expiresAt: Date;
    }>(
      `SELECT token_hash AS "tokenHash", used_at AS "usedAt", expires_at AS "expiresAt"
         FROM auth_tokens WHERE user_id = $1`,
      [created.userId],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].tokenHash).not.toBe(token);
    expect(stored.rows[0].tokenHash).toBe(
      createHash("sha256").update(token).digest("hex"),
    );
    expect(stored.rows[0].usedAt).toBeNull();
    expect(stored.rows[0].expiresAt.getTime()).toBeGreaterThan(Date.now());

    const beforeVerification = await loginWithPassword(isolated.pool, {
      identifier: email,
      password: PASSWORD,
      clientIp: "198.51.100.41",
    });
    expect(beforeVerification.kind).toBe("invalid");

    const verified = await verifyEmailToken(isolated.pool, { token });
    expect(verified.kind).toBe("verified");
    expect((await verifyEmailToken(isolated.pool, { token })).kind).toBe("invalid");

    const afterVerification = await loginWithPassword(isolated.pool, {
      identifier: email,
      password: PASSWORD,
      clientIp: "198.51.100.41",
    });
    expect(afterVerification.kind).toBe("ok");
    if (afterVerification.kind !== "ok") return;
    const session = (await resolveStagingSession(
      isolated.pool,
      afterVerification.token,
    )) as StagingSession;
    expect((await readStagingWorkspace(isolated.pool, session))?.id).toBe(
      created.workspaceId,
    );
  });

  it("serialises concurrent signup and creates one account and one workspace", async () => {
    const email = uniqueEmail("concurrent");
    const mailbox = captureEmail();
    const countsQuery = `SELECT
        (SELECT count(*) FROM users) AS users,
        (SELECT count(*) FROM workspaces) AS workspaces,
        (SELECT count(*) FROM workspace_memberships) AS memberships,
        (SELECT count(*) FROM profiles) AS profiles,
        (SELECT count(*) FROM onboarding_state) AS onboarding,
        (SELECT count(*) FROM auth_tokens) AS tokens`;
    const before = await isolated.pool.query<{
      users: string;
      workspaces: string;
      memberships: string;
      profiles: string;
      onboarding: string;
      tokens: string;
    }>(countsQuery);
    const attempts = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        registerWithEmail(isolated.pool, {
          email,
          password: PASSWORD,
          clientIp: `198.51.100.${50 + index}`,
          adapter: mailbox.adapter,
        }),
      ),
    );
    const created = attempts.filter((result) => result.kind === "created");
    const existing = attempts.filter((result) => result.kind === "existing");
    expect(created).toHaveLength(1);
    expect(existing).toHaveLength(3);
    expect(mailbox.messages).toHaveLength(1);

    const counts = await isolated.pool.query<{
      users: string;
      workspaces: string;
      memberships: string;
      profiles: string;
      onboarding: string;
      tokens: string;
    }>(countsQuery);
    for (const key of [
      "users",
      "workspaces",
      "memberships",
      "profiles",
      "onboarding",
      "tokens",
    ] as const) {
      expect(Number(counts.rows[0][key]) - Number(before.rows[0][key])).toBe(1);
    }
  });

  it("supersedes a verification token on resend and rejects expiry", async () => {
    const email = uniqueEmail("resend");
    const mailbox = captureEmail();
    const registration = await registerWithEmail(isolated.pool, {
      email,
      password: PASSWORD,
      clientIp: "198.51.100.60",
      adapter: mailbox.adapter,
    });
    expect(registration.kind).toBe("created");

    const firstToken = tokenFromLink(mailbox.messages[0].link);
    const resent = await requestEmailVerification(isolated.pool, {
      email,
      clientIp: "198.51.100.61",
      adapter: mailbox.adapter,
    });
    expect(resent).toMatchObject({ kind: "accepted", emailSent: true });
    expect(mailbox.messages).toHaveLength(2);
    const secondToken = tokenFromLink(mailbox.messages[1].link);
    expect(secondToken).not.toBe(firstToken);

    expect((await verifyEmailToken(isolated.pool, { token: firstToken })).kind).toBe(
      "invalid",
    );
    expect((await verifyEmailToken(isolated.pool, { token: secondToken })).kind).toBe(
      "verified",
    );

    const expiredEmail = uniqueEmail("expired");
    const expiredMailbox = captureEmail();
    const issuedAt = new Date("2030-01-01T00:00:00.000Z");
    const created = await registerWithEmail(isolated.pool, {
      email: expiredEmail,
      password: PASSWORD,
      clientIp: "198.51.100.62",
      adapter: expiredMailbox.adapter,
      now: issuedAt,
    });
    expect(created.kind).toBe("created");
    expect(
      (
        await verifyEmailToken(isolated.pool, {
          token: tokenFromLink(expiredMailbox.messages[0].link),
          now: new Date(issuedAt.getTime() + VERIFY_EMAIL_TTL_MS + 1),
        })
      ).kind,
    ).toBe("invalid");
  });

  it("throttles repeated resend while keeping unknown accounts silent", async () => {
    const email = uniqueEmail("throttle");
    const mailbox = captureEmail();
    await registerWithEmail(isolated.pool, {
      email,
      password: PASSWORD,
      clientIp: "198.51.100.70",
      adapter: mailbox.adapter,
    });

    for (let index = 0; index < 4; index += 1) {
      const result = await requestEmailVerification(isolated.pool, {
        email,
        clientIp: "198.51.100.70",
        adapter: mailbox.adapter,
      });
      if (index < 3) {
        expect(result.kind).toBe("accepted");
      } else {
        expect(result.kind).toBe("throttled");
        if (result.kind === "throttled") {
          expect(result.retryAfterSeconds).toBeGreaterThan(0);
        }
      }
    }

    const unknownMailbox = captureEmail();
    const unknown = await requestEmailVerification(isolated.pool, {
      email: uniqueEmail("unknown"),
      clientIp: "198.51.100.71",
      adapter: unknownMailbox.adapter,
    });
    expect(unknown).toMatchObject({ kind: "accepted", emailSent: false });
    expect(unknownMailbox.messages).toHaveLength(0);
  });

  it("resets a password once, revokes sessions and invalidates the old password", async () => {
    const email = uniqueEmail("reset");
    const customer = await createVerifiedCustomer(email);
    const before = await loginWithPassword(isolated.pool, {
      identifier: email,
      password: PASSWORD,
      clientIp: "198.51.100.80",
    });
    expect(before.kind).toBe("ok");
    if (before.kind !== "ok") return;

    const resetMailbox = captureEmail();
    const requested = await requestPasswordReset(isolated.pool, {
      email,
      clientIp: "198.51.100.81",
      adapter: resetMailbox.adapter,
    });
    expect(requested).toMatchObject({ kind: "accepted", emailSent: true });
    expect(resetMailbox.messages).toHaveLength(1);
    expect(resetMailbox.messages[0].purpose).toBe("reset_password");
    const resetToken = tokenFromLink(resetMailbox.messages[0].link);

    const reset = await resetPasswordWithToken(isolated.pool, {
      token: resetToken,
      password: NEW_PASSWORD,
    });
    expect(reset.kind).toBe("reset");
    expect((await resolveStagingSession(isolated.pool, before.token))).toBeNull();
    expect(
      (
        await resetPasswordWithToken(isolated.pool, {
          token: resetToken,
          password: NEW_PASSWORD,
        })
      ).kind,
    ).toBe("not_reset");

    const oldPassword = await loginWithPassword(isolated.pool, {
      identifier: email,
      password: PASSWORD,
      clientIp: "198.51.100.82",
    });
    expect(oldPassword.kind).toBe("invalid");
    const newPassword = await loginWithPassword(isolated.pool, {
      identifier: email,
      password: NEW_PASSWORD,
      clientIp: "198.51.100.82",
    });
    expect(newPassword.kind).toBe("ok");
    expect(customer.userId).toBeTruthy();
  });

  it("preserves legacy username login and does not link or merge a signup", async () => {
    const legacyEmail = uniqueEmail("legacy");
    const legacy = await bootstrapStagingOwner(isolated.pool, {
      email: legacyEmail,
      username: "legacy-slice3-owner",
      password: PASSWORD,
      workspaceName: "Legacy staging workspace",
    });
    const before = await isolated.pool.query<{ users: string; workspaces: string }>(
      `SELECT (SELECT count(*) FROM users) AS users,
              (SELECT count(*) FROM workspaces) AS workspaces`,
    );

    const duplicate = await registerWithEmail(isolated.pool, {
      email: legacyEmail.toUpperCase(),
      password: PASSWORD,
      clientIp: "198.51.100.90",
      adapter: captureEmail().adapter,
    });
    expect(duplicate.kind).toBe("existing");
    const after = await isolated.pool.query<{ users: string; workspaces: string }>(
      `SELECT (SELECT count(*) FROM users) AS users,
              (SELECT count(*) FROM workspaces) AS workspaces`,
    );
    expect(after.rows[0]).toEqual(before.rows[0]);

    const byUsername = await loginWithPassword(isolated.pool, {
      identifier: "legacy-slice3-owner",
      password: PASSWORD,
      clientIp: "198.51.100.91",
    });
    expect(byUsername.kind).toBe("ok");
    if (byUsername.kind !== "ok") return;
    expect(byUsername.workspaceId).toBe(legacy.workspaceId);
  });

  it("keeps two verified customers private even with a forged cross-workspace session", async () => {
    const a = await createVerifiedCustomer(uniqueEmail("tenant-a"));
    const b = await createVerifiedCustomer(uniqueEmail("tenant-b"));
    expect(a.workspaceId).not.toBe(b.workspaceId);

    const sessionA = await loginWithPassword(isolated.pool, {
      identifier: a.mailbox.messages[0].to,
      password: PASSWORD,
      clientIp: "198.51.100.100",
    });
    expect(sessionA.kind).toBe("ok");
    if (sessionA.kind !== "ok") return;
    const resolvedA = (await resolveStagingSession(
      isolated.pool,
      sessionA.token,
    )) as StagingSession;
    expect((await readStagingWorkspace(isolated.pool, resolvedA))?.id).toBe(
      a.workspaceId,
    );

    const forgedToken = randomBytes(32).toString("hex");
    await isolated.pool.query(
      `INSERT INTO sessions (user_id, workspace_id, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '1 hour')`,
      [
        a.userId,
        b.workspaceId,
        createHash("sha256").update(forgedToken).digest("hex"),
      ],
    );
    expect(await resolveStagingSession(isolated.pool, forgedToken)).toBeNull();

    const sessionB = await loginWithPassword(isolated.pool, {
      identifier: b.mailbox.messages[0].to,
      password: PASSWORD,
      clientIp: "198.51.100.101",
    });
    expect(sessionB.kind).toBe("ok");
    if (sessionB.kind !== "ok") return;
    expect(sessionB.workspaceId).toBe(b.workspaceId);
  });

  it("does not recover an unverified or username-only account", async () => {
    const unverifiedEmail = uniqueEmail("unverified-reset");
    await registerWithEmail(isolated.pool, {
      email: unverifiedEmail,
      password: PASSWORD,
      clientIp: "198.51.100.110",
      adapter: captureEmail().adapter,
    });
    const unverifiedMailbox = captureEmail();
    const unverified = await requestPasswordReset(isolated.pool, {
      email: unverifiedEmail,
      clientIp: "198.51.100.111",
      adapter: unverifiedMailbox.adapter,
    });
    expect(unverified).toMatchObject({ kind: "accepted", emailSent: false });
    expect(unverifiedMailbox.messages).toHaveLength(0);

    const legacyEmail = uniqueEmail("legacy-recovery");
    const legacy = await bootstrapStagingOwner(isolated.pool, {
      email: legacyEmail,
      username: "legacy-recovery-owner",
      password: PASSWORD,
      workspaceName: "Legacy recovery workspace",
    });
    await isolated.pool.query("UPDATE users SET email = NULL WHERE id = $1", [
      legacy.userId,
    ]);
    const legacyMailbox = captureEmail();
    const legacyReset = await requestPasswordReset(isolated.pool, {
      email: legacyEmail,
      clientIp: "198.51.100.112",
      adapter: legacyMailbox.adapter,
    });
    expect(legacyReset).toMatchObject({ kind: "accepted", emailSent: false });
    expect(legacyMailbox.messages).toHaveLength(0);

    const outcome: TokenOutcome = await verifyEmailToken(isolated.pool, {
      token: randomBytes(32).toString("hex"),
    });
    expect(outcome.kind).toBe("invalid");
  });
});
