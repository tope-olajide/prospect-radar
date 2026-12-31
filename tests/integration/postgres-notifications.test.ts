import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  withPostgresContext,
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import {
  decryptSensitive,
  resetNotificationKeyCacheForTests,
} from "@/modules/notifications/address";
import {
  confirmStagingVerificationToken,
  getStagingNotificationSettings,
  getStagingOutboxRow,
  hashNotificationToken,
  listStagingNotificationDeliveries,
  previewStagingUnsubscribeToken,
  queueEligibleStagingAlert,
  queueStagingTestEmail,
  requestStagingVerificationEmail,
  saveStagingNotificationPreferences,
  suppressStagingNotificationAddress,
  unsubscribeStagingWithToken,
} from "@/modules/notifications/postgres";
import {
  dispatchStagingOutbox,
  StagingNotificationDeliveryError,
  type StagingNotificationAdapter,
} from "@/modules/notifications/postgres-dispatch";
import { runStagingWorkerTick } from "@/modules/jobs/postgres-worker";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  restrictSlice9RuntimePrivileges,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

type TenantFixture = PostgresTenantContext & {
  profileId: string;
  trackId: string;
};

type SpyAdapter = {
  adapter: StagingNotificationAdapter;
  sends: Array<{
    to: string;
    subject: string;
    text: string;
    html: string;
    idempotencyKey: string;
    outboxId: string;
    kind: "verification" | "alert" | "digest" | "test";
  }>;
};

const STAGING_ENV_KEYS = [
  "POSTGRES_STAGING_WORKER_ENABLED",
  "POSTGRES_STAGING_DISCOVERY_ENABLED",
  "POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED",
  "POSTGRES_STAGING_DATABASE_URL",
  "POSTGRES_STAGING_WORKER_DATABASE_URL",
  "POSTGRES_STAGING_MIGRATION_URL",
  "POSTGRES_STAGING_TEST_SCHEMA",
  "POSTGRES_STAGING_WORKER_POLL_MS",
  "POSTGRES_STAGING_NOTIFICATION_TEST_DIR",
  "STAGE_AUTH_EMAIL_TEST_DIR",
] as const;

function spyAdapter(
  onSend?: (
    message: SpyAdapter["sends"][number],
    call: number,
  ) => Promise<{ id: string }> | { id: string },
): SpyAdapter {
  const sends: SpyAdapter["sends"] = [];
  return {
    sends,
    adapter: {
      name: "spy-mocked",
      mode: "mocked",
      async send(message) {
        sends.push(message);
        if (onSend) return onSend(message, sends.length);
        return { id: `spy-${sends.length}` };
      },
    },
  };
}

async function createTenantFixture(
  pool: Pool,
  label: string,
): Promise<TenantFixture> {
  const workspaceId = randomUUID();
  const userId = randomUUID();
  const profileId = randomUUID();
  const trackId = randomUUID();
  await pool.query(
    "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)",
    [userId, `${label}-${userId}@example.test`, "synthetic-test-hash"],
  );
  await pool.query("INSERT INTO workspaces (id, name) VALUES ($1, $2)", [
    workspaceId,
    `Synthetic notifications workspace ${label}`,
  ]);
  await pool.query(
    "INSERT INTO workspace_memberships (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
    [workspaceId, userId],
  );
  await pool.query(
    "INSERT INTO profiles (id, workspace_id, timezone, updated_at) VALUES ($1, $2, 'UTC', now())",
    [profileId, workspaceId],
  );
  await pool.query(
    `INSERT INTO tracks
       (id, workspace_id, profile_id, type, active, preferences_json,
        scoring_weights_json, search_strategy_json, updated_at)
     VALUES ($1, $2, $3, 'project', true, '{}'::jsonb, '{}'::jsonb,
             '{}'::jsonb, now())`,
    [trackId, workspaceId, profileId],
  );
  return { workspaceId, userId, profileId, trackId };
}

async function createOpportunity(
  pool: Pool,
  tenant: TenantFixture,
  title: string,
  score = 90,
): Promise<string> {
  const opportunityId = randomUUID();
  await pool.query(
    `INSERT INTO opportunities
       (id, workspace_id, title, url, canonical_url, provider, source, type,
        description, availability, status, stage, created_at, updated_at,
        legacy_record_json)
     VALUES ($1, $2, $3, $4, $4, 'synthetic', 'fixture', 'project',
             'Synthetic notification opportunity.', 'open', 'open', 'new',
             now(), now(), '{}'::jsonb)`,
    [
      opportunityId,
      tenant.workspaceId,
      title,
      `https://example.test/opportunities/${opportunityId}`,
    ],
  );
  await pool.query(
    `INSERT INTO opportunity_tracks
       (opportunity_id, track_id, workspace_id, assessment_json, score,
        priority, updated_at, legacy_record_json)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'high', now(), '{}'::jsonb)`,
    [
      opportunityId,
      tenant.trackId,
      tenant.workspaceId,
      JSON.stringify({ explanation: `Synthetic match for ${title}` }),
      score,
    ],
  );
  return opportunityId;
}

async function readOutboxPayload(
  pool: Pool,
  tenant: PostgresTenantContext,
  outboxId: string,
): Promise<Record<string, unknown>> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const row = await getStagingOutboxRow(client, tenant.workspaceId, outboxId);
    if (!row) throw new Error("Outbox fixture row is missing");
    return JSON.parse(decryptSensitive(row.payloadEncrypted)) as Record<
      string,
      unknown
    >;
  });
}

async function verifyTenant(
  pool: Pool,
  tenant: PostgresTenantContext,
  email: string,
  now: Date,
): Promise<string> {
  const request = await requestStagingVerificationEmail(pool, tenant, email, now);
  const payload = await readOutboxPayload(pool, tenant, request.outboxId);
  const token = payload.token;
  if (typeof token !== "string") throw new Error("Verification token is missing");
  const dispatched = await runStagingWorkerTick(pool, {
    tenant,
    workerId: "verify-fixture-worker",
    now: () => now,
    testSink: null,
  });
  if (dispatched.outcome !== "completed") {
    throw new Error(`Verification dispatch failed: ${dispatched.code ?? dispatched.outcome}`);
  }
  const confirmed = await confirmStagingVerificationToken(
    pool,
    token,
    new Date(now.getTime() + 1000),
  );
  if (!confirmed) throw new Error("Verification fixture token was not confirmed");
  return token;
}

function readSink(directory: string): Array<Record<string, unknown>> {
  return fs
    .readdirSync(directory)
    .filter((entry) => entry.endsWith(".json"))
    .map(
      (entry) =>
        JSON.parse(
          fs.readFileSync(path.join(directory, entry), "utf8"),
        ) as Record<string, unknown>,
    );
}

describePg("PostgreSQL staging notification verification, delivery and isolation", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  const sinkDirectories: string[] = [];

  function createSinkDirectory(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pr-slice9-notify-"));
    sinkDirectories.push(directory);
    return directory;
  }

  beforeAll(async () => {
    process.env.NOTIFICATION_ENCRYPTION_KEY =
      "slice9-postgres-notification-test-key";
    resetNotificationKeyCacheForTests();
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    await restrictSlice9RuntimePrivileges(isolated, runtime);
  });

  afterEach(() => {
    for (const key of STAGING_ENV_KEYS) delete process.env[key];
    while (sinkDirectories.length > 0) {
      const directory = sinkDirectories.pop()!;
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    for (const key of STAGING_ENV_KEYS) delete process.env[key];
    while (sinkDirectories.length > 0) {
      const directory = sinkDirectories.pop()!;
      fs.rmSync(directory, { recursive: true, force: true });
    }
    delete process.env.NOTIFICATION_ENCRYPTION_KEY;
    resetNotificationKeyCacheForTests();
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("verifies an address with a single-use token, encrypts secrets and delivers only labelled mocked mail", async () => {
    const base = new Date("2026-06-01T09:00:00.000Z");
    const tenant = await createTenantFixture(isolated.pool, "verify-flow");
    const email = "Owner-Verify@Example.test";
    const opportunityId = await createOpportunity(
      isolated.pool,
      tenant,
      "Verification-gated engagement",
    );

    const initial = await getStagingNotificationSettings(runtime.pool, tenant);
    expect(initial).toMatchObject({
      email: null,
      addressStatus: "unset",
      consent: false,
      suppressed: false,
    });
    await expect(
      queueStagingTestEmail(runtime.pool, tenant, base),
    ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    await expect(
      saveStagingNotificationPreferences(runtime.pool, tenant, { consent: true }, base),
    ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    expect(
      await queueEligibleStagingAlert(runtime.pool, tenant, {
        opportunityId,
        now: base,
      }),
    ).toMatchObject({ queued: false, reason: "email_unverified" });

    const directory = createSinkDirectory();
    const request = await requestStagingVerificationEmail(
      runtime.pool,
      tenant,
      email,
      base,
    );
    expect(request.addressChanged).toBe(true);
    expect(request.settings).toMatchObject({
      email: "owner-verify@example.test",
      addressStatus: "pending",
      consent: false,
    });
    const payload = await readOutboxPayload(runtime.pool, tenant, request.outboxId);
    expect(payload.kind).toBe("verification");
    const token = payload.token;
    expect(typeof token).toBe("string");
    if (typeof token !== "string") throw new Error("Missing verification token");

    const settingsRow = await isolated.pool.query<{
      address_encrypted: string;
      address_hash: string;
      address_status: string;
    }>(
      "SELECT address_encrypted, address_hash, address_status FROM notification_settings WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    expect(settingsRow.rows[0]?.address_status).toBe("pending");
    expect(settingsRow.rows[0]?.address_encrypted).not.toContain(
      "owner-verify@example.test",
    );
    expect(decryptSensitive(settingsRow.rows[0]!.address_encrypted)).toBe(
      "owner-verify@example.test",
    );
    const tokenRow = await isolated.pool.query<{ token_hash: string }>(
      "SELECT token_hash FROM notification_tokens WHERE workspace_id = $1 AND purpose = 'verification'",
      [tenant.workspaceId],
    );
    expect(tokenRow.rows[0]?.token_hash).toBe(hashNotificationToken(token));
    expect(tokenRow.rows[0]?.token_hash).not.toBe(token);
    const outboxRow = await isolated.pool.query<{
      payload_encrypted: string;
      delivery_mode: string | null;
    }>("SELECT payload_encrypted, delivery_mode FROM notification_outbox WHERE id = $1", [
      request.outboxId,
    ]);
    expect(outboxRow.rows[0]?.payload_encrypted).not.toContain(token);
    expect(outboxRow.rows[0]?.payload_encrypted).not.toContain(
      "owner-verify@example.test",
    );
    expect(outboxRow.rows[0]?.delivery_mode).toBeNull();

    const verificationDispatch = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "verify-worker",
      now: () => base,
      testSink: { directory },
    });
    expect(verificationDispatch).toMatchObject({
      outcome: "completed",
      jobId: expect.any(String),
      kind: "notification.dispatch",
      result: { status: "accepted", deliveryMode: "mocked" },
    });
    const verificationMails = readSink(directory).filter(
      (entry) => entry.kind === "verification",
    );
    expect(verificationMails).toHaveLength(1);
    expect(verificationMails[0]).toMatchObject({
      purpose: "notification",
      deliveryMode: "mocked",
      kind: "verification",
      to: "owner-verify@example.test",
    });
    expect(String(verificationMails[0]?.text)).toContain("verify-notification");
    expect(String(verificationMails[0]?.text)).toContain(token);
    expect(String(verificationMails[0]?.providerMessageId)).toMatch(/^mocked-/);

    expect(await confirmStagingVerificationToken(runtime.pool, "wrong-token", base)).toBeNull();
    const confirmed = await confirmStagingVerificationToken(
      runtime.pool,
      token,
      new Date(base.getTime() + 2000),
    );
    expect(confirmed).toMatchObject({
      workspaceId: tenant.workspaceId,
      addressHash: settingsRow.rows[0]?.address_hash,
    });
    expect(
      await confirmStagingVerificationToken(
        runtime.pool,
        token,
        new Date(base.getTime() + 3000),
      ),
    ).toBeNull();
    const tokenUsed = await isolated.pool.query<{ used_at: Date | null }>(
      "SELECT used_at FROM notification_tokens WHERE id = $1",
      [confirmed?.tokenId],
    );
    expect(tokenUsed.rows[0]?.used_at).not.toBeNull();

    const preferences = await saveStagingNotificationPreferences(
      runtime.pool,
      tenant,
      {
        trackIds: [tenant.trackId],
        minFit: 70,
        exclusions: [],
        cadence: "immediate",
        timezone: "UTC",
        consent: true,
      },
      new Date(base.getTime() + 4000),
    );
    expect(preferences).toMatchObject({
      addressStatus: "verified",
      consent: true,
      trackIds: [tenant.trackId],
      minFit: 70,
    });

    const queued = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId,
      now: new Date(base.getTime() + 5000),
    });
    expect(queued).toMatchObject({ queued: true, reason: "queued" });
    if (!queued.outboxId || !queued.itemId) {
      throw new Error("Eligible alert did not queue an outbox item");
    }
    const alertDispatch = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "alert-worker",
      now: () => new Date(base.getTime() + 6000),
      testSink: { directory },
    });
    expect(alertDispatch).toMatchObject({
      outcome: "completed",
      kind: "notification.dispatch",
      result: { status: "accepted", deliveryMode: "mocked" },
    });
    const alertMails = readSink(directory).filter((entry) => entry.kind === "alert");
    expect(alertMails).toHaveLength(1);
    expect(alertMails[0]).toMatchObject({
      deliveryMode: "mocked",
      to: "owner-verify@example.test",
    });
    expect(String(alertMails[0]?.text)).toContain("/unsubscribe");
    expect(String(alertMails[0]?.text)).toContain("/workspace/radar");

    const deliveries = await listStagingNotificationDeliveries(runtime.pool, tenant);
    const alertDelivery = deliveries.find((entry) => entry.id === queued.outboxId);
    expect(alertDelivery).toMatchObject({
      status: "accepted",
      deliveryMode: "mocked",
      attemptCount: 1,
      consentSnapshot: "granted",
      suppressionSnapshot: "clear",
    });
    expect(alertDelivery?.providerMessageId).toMatch(/^mocked-/);
    const item = await isolated.pool.query<{ status: string }>(
      "SELECT status FROM notification_items WHERE id = $1",
      [queued.itemId],
    );
    expect(item.rows[0]?.status).toBe("sent");
  });

  it("rechecks verification, consent and suppression immediately before dispatch", async () => {
    const base = new Date("2026-06-02T09:00:00.000Z");
    const tenant = await createTenantFixture(isolated.pool, "presend");
    await verifyTenant(runtime.pool, tenant, "presend@example.test", base);
    await saveStagingNotificationPreferences(
      runtime.pool,
      tenant,
      { trackIds: [tenant.trackId], consent: true, cadence: "immediate" },
      new Date(base.getTime() + 2000),
    );
    const oppConsent = await createOpportunity(isolated.pool, tenant, "Consent revoke");
    const oppUnverified = await createOpportunity(isolated.pool, tenant, "Address pending");
    const oppSuppressed = await createOpportunity(isolated.pool, tenant, "Suppressed alert");
    const oppAfterSuppression = await createOpportunity(isolated.pool, tenant, "After suppression");

    const queuedConsent = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: oppConsent,
      now: new Date(base.getTime() + 3000),
    });
    if (!queuedConsent.outboxId) throw new Error("Consent fixture did not queue");
    await isolated.pool.query(
      "UPDATE notification_settings SET consent = false, consent_at = NULL WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    const consentSpy = spyAdapter();
    const consentResult = await dispatchStagingOutbox(
      runtime.pool,
      tenant,
      queuedConsent.outboxId,
      { now: () => new Date(base.getTime() + 4000), adapter: consentSpy.adapter },
    );
    expect(consentResult).toEqual({ status: "canceled" });
    expect(consentSpy.sends).toHaveLength(0);
    const consentRow = await isolated.pool.query<{
      status: string;
      last_error_code: string | null;
      consent_snapshot: string;
    }>(
      "SELECT status, last_error_code, consent_snapshot FROM notification_outbox WHERE id = $1",
      [queuedConsent.outboxId],
    );
    expect(consentRow.rows[0]).toEqual({
      status: "canceled",
      last_error_code: "CONSENT_REVOKED",
      consent_snapshot: "revoked",
    });

    await isolated.pool.query(
      "UPDATE notification_settings SET consent = true, consent_at = now() WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    const queuedUnverified = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: oppUnverified,
      now: new Date(base.getTime() + 5000),
    });
    if (!queuedUnverified.outboxId) throw new Error("Unverified fixture did not queue");
    await isolated.pool.query(
      "UPDATE notification_settings SET address_status = 'pending' WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    const unverifiedSpy = spyAdapter();
    const unverifiedResult = await dispatchStagingOutbox(
      runtime.pool,
      tenant,
      queuedUnverified.outboxId,
      { now: () => new Date(base.getTime() + 6000), adapter: unverifiedSpy.adapter },
    );
    expect(unverifiedResult).toEqual({ status: "canceled" });
    expect(unverifiedSpy.sends).toHaveLength(0);
    const unverifiedRow = await isolated.pool.query<{
      status: string;
      last_error_code: string | null;
    }>(
      "SELECT status, last_error_code FROM notification_outbox WHERE id = $1",
      [queuedUnverified.outboxId],
    );
    expect(unverifiedRow.rows[0]).toEqual({
      status: "canceled",
      last_error_code: "EMAIL_NOT_VERIFIED",
    });

    await isolated.pool.query(
      "UPDATE notification_settings SET address_status = 'verified' WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    const queuedSuppressed = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: oppSuppressed,
      now: new Date(base.getTime() + 7000),
    });
    if (!queuedSuppressed.outboxId) throw new Error("Suppressed fixture did not queue");
    const settings = await getStagingNotificationSettings(runtime.pool, tenant);
    expect(
      await suppressStagingNotificationAddress(
        runtime.pool,
        tenant,
        settings.addressHash!,
        "synthetic bounce",
        new Date(base.getTime() + 8000),
      ),
    ).toBe(true);
    const suppressedSpy = spyAdapter();
    const suppressedResult = await dispatchStagingOutbox(
      runtime.pool,
      tenant,
      queuedSuppressed.outboxId,
      { now: () => new Date(base.getTime() + 9000), adapter: suppressedSpy.adapter },
    );
    expect(suppressedResult).toEqual({ status: "suppressed" });
    expect(suppressedSpy.sends).toHaveLength(0);
    const suppressedRow = await isolated.pool.query<{
      status: string;
      last_error_code: string | null;
      suppression_snapshot: string;
    }>(
      "SELECT status, last_error_code, suppression_snapshot FROM notification_outbox WHERE id = $1",
      [queuedSuppressed.outboxId],
    );
    expect(suppressedRow.rows[0]).toEqual({
      status: "suppressed",
      last_error_code: "EMAIL_SUPPRESSED",
      suppression_snapshot: "suppressed",
    });
    await expect(
      saveStagingNotificationPreferences(
        runtime.pool,
        tenant,
        { consent: true },
        new Date(base.getTime() + 10_000),
      ),
    ).rejects.toMatchObject({ code: "EMAIL_SUPPRESSED" });
    expect(
      await queueEligibleStagingAlert(runtime.pool, tenant, {
        opportunityId: oppAfterSuppression,
        now: new Date(base.getTime() + 11_000),
      }),
    ).toMatchObject({ queued: false, reason: "suppressed" });
  });

  it("supports a generic opt-out token that revokes consent and cancels pending alerts", async () => {
    const base = new Date("2026-06-03T09:00:00.000Z");
    const tenant = await createTenantFixture(isolated.pool, "optout");
    await verifyTenant(runtime.pool, tenant, "optout@example.test", base);
    await saveStagingNotificationPreferences(
      runtime.pool,
      tenant,
      { trackIds: [tenant.trackId], consent: true, cadence: "immediate" },
      new Date(base.getTime() + 2000),
    );
    const firstOpp = await createOpportunity(isolated.pool, tenant, "First alert");
    const pendingOpp = await createOpportunity(isolated.pool, tenant, "Pending alert");
    const laterOpp = await createOpportunity(isolated.pool, tenant, "Later alert");

    const first = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: firstOpp,
      now: new Date(base.getTime() + 3000),
    });
    if (!first.outboxId) throw new Error("First alert did not queue");
    const firstSpy = spyAdapter();
    expect(
      await dispatchStagingOutbox(runtime.pool, tenant, first.outboxId, {
        now: () => new Date(base.getTime() + 4000),
        adapter: firstSpy.adapter,
      }),
    ).toMatchObject({ status: "accepted", deliveryMode: "mocked", attempt: 1 });
    expect(firstSpy.sends).toHaveLength(1);
    const firstPayload = await readOutboxPayload(runtime.pool, tenant, first.outboxId);
    expect(firstPayload.kind).toBe("alert");
    const unsubscribeToken = firstPayload.unsubscribeToken;
    expect(typeof unsubscribeToken).toBe("string");
    if (typeof unsubscribeToken !== "string") {
      throw new Error("Unsubscribe token is missing");
    }

    const pending = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: pendingOpp,
      now: new Date(base.getTime() + 5000),
    });
    if (!pending.outboxId) throw new Error("Pending alert did not queue");

    expect(
      await previewStagingUnsubscribeToken(runtime.pool, "not-a-real-token"),
    ).toEqual({ valid: false, consent: false });
    expect(
      await previewStagingUnsubscribeToken(
        runtime.pool,
        unsubscribeToken,
        new Date(base.getTime() + 5500),
      ),
    ).toEqual({ valid: true, consent: true });

    const tokenScoped = await withPostgresContext(
      runtime.pool,
      { notificationTokenHash: hashNotificationToken(unsubscribeToken) },
      async (client) => {
        const tokens = await client.query<{ workspace_id: string }>(
          "SELECT workspace_id FROM notification_tokens",
        );
        const settings = await client.query<{ workspace_id: string }>(
          "SELECT workspace_id FROM notification_settings",
        );
        return {
          tokenWorkspaces: tokens.rows.map((row) => row.workspace_id),
          settingsWorkspaces: settings.rows.map((row) => row.workspace_id),
        };
      },
    );
    expect(tokenScoped.tokenWorkspaces).toEqual([tenant.workspaceId]);
    expect(tokenScoped.settingsWorkspaces).toEqual([tenant.workspaceId]);
    const wrongTokenScoped = await withPostgresContext(
      runtime.pool,
      { notificationTokenHash: hashNotificationToken("wrong-token") },
      async (client) => {
        const tokens = await client.query("SELECT 1 FROM notification_tokens");
        const settings = await client.query("SELECT 1 FROM notification_settings");
        return { tokens: tokens.rowCount, settings: settings.rowCount };
      },
    );
    expect(wrongTokenScoped).toEqual({ tokens: 0, settings: 0 });

    const optOut = await unsubscribeStagingWithToken(
      runtime.pool,
      unsubscribeToken,
      new Date(base.getTime() + 6000),
    );
    expect(optOut).toMatchObject({
      workspaceId: tenant.workspaceId,
      canceled: 1,
    });
    expect(optOut.settings).toMatchObject({ consent: false, consentAt: null });
    const pendingRow = await isolated.pool.query<{
      status: string;
      last_error_code: string | null;
    }>(
      "SELECT status, last_error_code FROM notification_outbox WHERE id = $1",
      [pending.outboxId],
    );
    expect(pendingRow.rows[0]).toEqual({
      status: "canceled",
      last_error_code: "UNSUBSCRIBED",
    });
    const pendingItem = await isolated.pool.query<{ status: string }>(
      "SELECT status FROM notification_items WHERE id = $1",
      [pending.itemId],
    );
    expect(pendingItem.rows[0]?.status).toBe("canceled");
    const lateSpy = spyAdapter();
    expect(
      await dispatchStagingOutbox(runtime.pool, tenant, pending.outboxId, {
        now: () => new Date(base.getTime() + 7000),
        adapter: lateSpy.adapter,
      }),
    ).toEqual({ status: "canceled" });
    expect(lateSpy.sends).toHaveLength(0);
    expect(
      await previewStagingUnsubscribeToken(
        runtime.pool,
        unsubscribeToken,
        new Date(base.getTime() + 7000),
      ),
    ).toEqual({ valid: true, consent: false });
    expect(
      await queueEligibleStagingAlert(runtime.pool, tenant, {
        opportunityId: laterOpp,
        now: new Date(base.getTime() + 8000),
      }),
    ).toMatchObject({ queued: false, reason: "no_consent" });
    await expect(
      unsubscribeStagingWithToken(
        runtime.pool,
        "not-a-real-token",
        new Date(base.getTime() + 8000),
      ),
    ).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });

  it("bounds provider retries with one idempotency key and records terminal outcomes", async () => {
    const base = new Date("2026-06-04T09:00:00.000Z");
    const tenant = await createTenantFixture(isolated.pool, "retries");
    await verifyTenant(runtime.pool, tenant, "retries@example.test", base);
    await saveStagingNotificationPreferences(
      runtime.pool,
      tenant,
      { trackIds: [tenant.trackId], consent: true, cadence: "immediate" },
      new Date(base.getTime() + 2000),
    );
    const retryOpp = await createOpportunity(isolated.pool, tenant, "Retry alert");
    const permanentOpp = await createOpportunity(isolated.pool, tenant, "Permanent alert");

    const queued = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: retryOpp,
      now: new Date(base.getTime() + 3000),
    });
    if (!queued.outboxId) throw new Error("Retry alert did not queue");
    const initialKeyRow = await isolated.pool.query<{ idempotency_key: string }>(
      "SELECT idempotency_key FROM notification_outbox WHERE id = $1",
      [queued.outboxId],
    );
    const expectedKey = initialKeyRow.rows[0]!.idempotency_key;

    const transientSpy = spyAdapter(() => {
      throw new StagingNotificationDeliveryError(
        "PROVIDER_TRANSIENT",
        "transient",
        "Synthetic provider outage",
      );
    });
    const first = await dispatchStagingOutbox(runtime.pool, tenant, queued.outboxId, {
      now: () => new Date(base.getTime() + 4000),
      adapter: transientSpy.adapter,
    });
    expect(first).toMatchObject({
      status: "unknown",
      retry: true,
      attempt: 1,
      deliveryMode: "mocked",
      delayMs: 60_000,
    });
    const rowAfterFirst = await isolated.pool.query<{
      status: string;
      attempt_count: number;
      last_error_code: string;
      next_attempt_at: Date;
      provider_message_id: string | null;
    }>(
      `SELECT status, attempt_count, last_error_code, next_attempt_at,
              provider_message_id
         FROM notification_outbox WHERE id = $1`,
      [queued.outboxId],
    );
    expect(rowAfterFirst.rows[0]).toMatchObject({
      status: "queued",
      attempt_count: 1,
      last_error_code: "PROVIDER_TRANSIENT",
      provider_message_id: null,
    });
    const notDue = await dispatchStagingOutbox(runtime.pool, tenant, queued.outboxId, {
      now: () => new Date(base.getTime() + 5000),
      adapter: transientSpy.adapter,
    });
    expect(notDue).toMatchObject({ status: "not_due", retry: true });
    expect(transientSpy.sends).toHaveLength(1);

    let nextAttemptAt = rowAfterFirst.rows[0]!.next_attempt_at;
    for (let attempt = 2; attempt <= 5; attempt += 1) {
      const at = new Date(new Date(nextAttemptAt).getTime() + 1000);
      const result = await dispatchStagingOutbox(runtime.pool, tenant, queued.outboxId, {
        now: () => at,
        adapter: transientSpy.adapter,
      });
      expect(result.attempt).toBe(attempt);
      if (attempt < 5) {
        expect(result).toMatchObject({ status: "unknown", retry: true });
        const nextRow = await isolated.pool.query<{ next_attempt_at: Date }>(
          "SELECT next_attempt_at FROM notification_outbox WHERE id = $1",
          [queued.outboxId],
        );
        nextAttemptAt = nextRow.rows[0]!.next_attempt_at;
      } else {
        expect(result).toMatchObject({ status: "unknown" });
        expect(result.retry).toBeUndefined();
      }
    }
    expect(transientSpy.sends).toHaveLength(5);
    expect(new Set(transientSpy.sends.map((send) => send.idempotencyKey))).toEqual(
      new Set([expectedKey]),
    );
    const terminal = await isolated.pool.query<{
      status: string;
      attempt_count: number;
      last_error_code: string;
      next_attempt_at: Date | null;
      provider_message_id: string | null;
    }>(
      `SELECT status, attempt_count, last_error_code, next_attempt_at,
              provider_message_id
         FROM notification_outbox WHERE id = $1`,
      [queued.outboxId],
    );
    expect(terminal.rows[0]).toEqual({
      status: "unknown",
      attempt_count: 5,
      last_error_code: "PROVIDER_TRANSIENT",
      next_attempt_at: null,
      provider_message_id: null,
    });
    const afterTerminal = await dispatchStagingOutbox(
      runtime.pool,
      tenant,
      queued.outboxId,
      {
        now: () => new Date(Date.now() + 10 * 60 * 60 * 1000),
        adapter: transientSpy.adapter,
      },
    );
    expect(afterTerminal).toEqual({ status: "unknown" });
    expect(transientSpy.sends).toHaveLength(5);

    const permanentQueue = await queueEligibleStagingAlert(runtime.pool, tenant, {
      opportunityId: permanentOpp,
      now: new Date(base.getTime() + 10_000),
    });
    if (!permanentQueue.outboxId) throw new Error("Permanent alert did not queue");
    const permanentSpy = spyAdapter(() => {
      throw new StagingNotificationDeliveryError(
        "PROVIDER_REJECTED",
        "permanent",
        "Synthetic permanent rejection",
      );
    });
    expect(
      await dispatchStagingOutbox(runtime.pool, tenant, permanentQueue.outboxId, {
        now: () => new Date(base.getTime() + 11_000),
        adapter: permanentSpy.adapter,
      }),
    ).toEqual({ status: "failed", attempt: 1, deliveryMode: "mocked" });
    const permanentRow = await isolated.pool.query<{
      status: string;
      attempt_count: number;
      last_error_code: string;
      next_attempt_at: Date | null;
    }>(
      `SELECT status, attempt_count, last_error_code, next_attempt_at
         FROM notification_outbox WHERE id = $1`,
      [permanentQueue.outboxId],
    );
    expect(permanentRow.rows[0]).toEqual({
      status: "failed",
      attempt_count: 1,
      last_error_code: "PROVIDER_REJECTED",
      next_attempt_at: null,
    });
    expect(permanentSpy.sends).toHaveLength(1);
  });

  it("isolates tenant outbox and notification rows with RLS, composite constraints and least-privilege grants", async () => {
    const base = new Date("2026-06-05T09:00:00.000Z");
    const tenantA = await createTenantFixture(isolated.pool, "notify-a");
    const tenantB = await createTenantFixture(isolated.pool, "notify-b");
    await verifyTenant(runtime.pool, tenantA, "notify-a@example.test", base);
    await verifyTenant(
      runtime.pool,
      tenantB,
      "notify-b@example.test",
      new Date(base.getTime() + 5000),
    );
    await saveStagingNotificationPreferences(
      runtime.pool,
      tenantA,
      { trackIds: [tenantA.trackId], consent: true, cadence: "immediate" },
      new Date(base.getTime() + 10_000),
    );
    await saveStagingNotificationPreferences(
      runtime.pool,
      tenantB,
      { trackIds: [tenantB.trackId], consent: true, cadence: "immediate" },
      new Date(base.getTime() + 11_000),
    );
    const oppA = await createOpportunity(isolated.pool, tenantA, "Tenant A lead");
    const oppB = await createOpportunity(isolated.pool, tenantB, "Tenant B lead");
    const alertA = await queueEligibleStagingAlert(runtime.pool, tenantA, {
      opportunityId: oppA,
      now: new Date(base.getTime() + 12_000),
    });
    const alertB = await queueEligibleStagingAlert(runtime.pool, tenantB, {
      opportunityId: oppB,
      now: new Date(base.getTime() + 13_000),
    });
    if (!alertA.outboxId || !alertA.itemId || !alertB.outboxId || !alertB.itemId) {
      throw new Error("Isolation alert fixtures did not queue");
    }
    const outboxAId = alertA.outboxId;
    const itemAId = alertA.itemId;
    const outboxBId = alertB.outboxId;

    const deliveriesB = await listStagingNotificationDeliveries(runtime.pool, tenantB);
    expect(deliveriesB.some((entry) => entry.id === outboxBId)).toBe(true);
    expect(deliveriesB.some((entry) => entry.id === outboxAId)).toBe(false);

    const crossRead = await withPostgresTransaction(
      runtime.pool,
      tenantB,
      async (client) => {
        const outboxes = await client.query(
          "SELECT id FROM notification_outbox WHERE id = $1",
          [outboxAId],
        );
        const items = await client.query(
          "SELECT id FROM notification_items WHERE workspace_id = $1",
          [tenantA.workspaceId],
        );
        const settings = await client.query(
          "SELECT workspace_id FROM notification_settings WHERE workspace_id = $1",
          [tenantA.workspaceId],
        );
        const updated = await client.query(
          "UPDATE notification_outbox SET status = 'canceled' WHERE id = $1",
          [outboxAId],
        );
        const outboxRow = await getStagingOutboxRow(
          client,
          tenantB.workspaceId,
          outboxAId,
        );
        return {
          outboxCount: outboxes.rowCount,
          itemCount: items.rowCount,
          settingsCount: settings.rowCount,
          updated: updated.rowCount,
          outboxRow,
        };
      },
    );
    expect(crossRead).toEqual({
      outboxCount: 0,
      itemCount: 0,
      settingsCount: 0,
      updated: 0,
      outboxRow: null,
    });
    const stillQueuedA = await isolated.pool.query<{ status: string }>(
      "SELECT status FROM notification_outbox WHERE id = $1",
      [outboxAId],
    );
    expect(stillQueuedA.rows[0]?.status).toBe("queued");

    const crossSpy = spyAdapter();
    expect(
      await dispatchStagingOutbox(runtime.pool, tenantB, outboxAId, {
        now: () => new Date(base.getTime() + 14_000),
        adapter: crossSpy.adapter,
      }),
    ).toEqual({ status: "missing" });
    expect(crossSpy.sends).toHaveLength(0);
    expect(
      await queueEligibleStagingAlert(runtime.pool, tenantB, {
        opportunityId: oppA,
        now: new Date(base.getTime() + 15_000),
      }),
    ).toMatchObject({ queued: false, reason: "opportunity_unavailable" });
    await expect(
      saveStagingNotificationPreferences(runtime.pool, tenantB, {
        trackIds: [tenantA.trackId],
      }),
    ).rejects.toMatchObject({ code: "INVALID_TRACKS" });

    await expect(
      isolated.pool.query(
        `INSERT INTO notification_outbox_items (workspace_id, outbox_id, item_id)
         VALUES ($1, $2, $3)`,
        [tenantA.workspaceId, outboxBId, itemAId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      isolated.pool.query(
        `INSERT INTO notification_outbox_items (workspace_id, outbox_id, item_id)
         VALUES ($1, $2, $3)`,
        [tenantB.workspaceId, outboxBId, itemAId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      isolated.pool.query(
        `INSERT INTO notification_items
           (id, workspace_id, opportunity_id, generation_key, title)
         VALUES ($1, $2, $3, 'opportunity', 'Cross-tenant item')`,
        [randomUUID(), tenantB.workspaceId, oppA],
      ),
    ).rejects.toMatchObject({ code: "23503" });

    for (const table of [
      "notification_settings",
      "notification_tokens",
      "notification_items",
      "notification_outbox",
      "notification_outbox_items",
    ]) {
      await expect(
        withPostgresTransaction(runtime.pool, tenantB, (client) =>
          client.query(`DELETE FROM ${table} WHERE workspace_id = $1`, [
            tenantB.workspaceId,
          ]),
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }
    await expect(
      withPostgresTransaction(runtime.pool, tenantB, (client) =>
        client.query(
          "UPDATE notification_outbox_items SET item_id = item_id WHERE workspace_id = $1",
          [tenantB.workspaceId],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenantB, (client) =>
        client.query("UPDATE outbox SET status = 'blocked' WHERE workspace_id = $1", [
          tenantB.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenantB, (client) =>
        client.query("DELETE FROM outbox WHERE workspace_id = $1", [
          tenantB.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("sends test mail only to verified addresses with quota and freezes scheduled digests once", async () => {
    const base = new Date("2026-06-06T09:00:00.000Z");
    const tenant = await createTenantFixture(isolated.pool, "test-mail");
    await verifyTenant(runtime.pool, tenant, "test-mail@example.test", base);
    const queued: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const result = await queueStagingTestEmail(
        runtime.pool,
        tenant,
        new Date(base.getTime() + 2000 + index * 1000),
      );
      queued.push(result.outboxId);
    }
    await expect(
      queueStagingTestEmail(
        runtime.pool,
        tenant,
        new Date(base.getTime() + 10_000),
      ),
    ).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
    const testSpy = spyAdapter();
    const tick = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "test-mail-worker",
      now: () => new Date(base.getTime() + 11_000),
      notificationAdapter: testSpy.adapter,
    });
    expect(tick.outcome).toBe("completed");
    expect(testSpy.sends).toHaveLength(1);
    expect(testSpy.sends[0]).toMatchObject({
      to: "test-mail@example.test",
      kind: "test",
    });
    const accepted = await isolated.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notification_outbox
        WHERE workspace_id = $1 AND purpose = 'test' AND status = 'accepted'`,
      [tenant.workspaceId],
    );
    expect(Number(accepted.rows[0]?.count)).toBe(1);

    const digestTenant = await createTenantFixture(isolated.pool, "digest");
    const digestBase = new Date("2026-06-07T09:00:00.000Z");
    await verifyTenant(
      runtime.pool,
      digestTenant,
      "digest@example.test",
      digestBase,
    );
    const digestPrefs = await saveStagingNotificationPreferences(
      runtime.pool,
      digestTenant,
      {
        trackIds: [digestTenant.trackId],
        minFit: 60,
        cadence: "daily",
        timezone: "UTC",
        consent: true,
      },
      new Date(digestBase.getTime() + 2000),
    );
    expect(digestPrefs.nextDigestAt).not.toBeNull();
    const digestOpp = await createOpportunity(
      isolated.pool,
      digestTenant,
      "Digest opportunity",
    );
    const scheduled = await queueEligibleStagingAlert(
      runtime.pool,
      digestTenant,
      {
        opportunityId: digestOpp,
        now: new Date(digestBase.getTime() + 3000),
      },
    );
    expect(scheduled).toMatchObject({
      queued: false,
      reason: "scheduled_digest",
    });
    if (!scheduled.outboxId) throw new Error("Digest outbox was not scheduled");
    const beforeDue = await isolated.pool.query<{
      status: string;
      payload_encrypted: string;
      next_attempt_at: Date;
    }>(
      `SELECT status, payload_encrypted, next_attempt_at
         FROM notification_outbox WHERE id = $1`,
      [scheduled.outboxId],
    );
    expect(beforeDue.rows[0]?.status).toBe("scheduled");
    expect(beforeDue.rows[0]?.payload_encrypted).toBe("");
    const due = new Date(
      new Date(beforeDue.rows[0]!.next_attempt_at).getTime() + 1000,
    );
    const digestSpy = spyAdapter();
    const digestResult = await dispatchStagingOutbox(
      runtime.pool,
      digestTenant,
      scheduled.outboxId,
      { now: () => due, adapter: digestSpy.adapter },
    );
    expect(digestResult).toMatchObject({
      status: "accepted",
      deliveryMode: "mocked",
      attempt: 1,
    });
    expect(digestSpy.sends).toHaveLength(1);
    expect(digestSpy.sends[0]).toMatchObject({
      to: "digest@example.test",
      kind: "digest",
    });
    expect(String(digestSpy.sends[0]?.text)).toContain("Digest opportunity");
    const afterDigest = await isolated.pool.query<{
      status: string;
      payload_encrypted: string;
      delivery_mode: string;
      attempt_count: number;
    }>(
      `SELECT status, payload_encrypted, delivery_mode, attempt_count
         FROM notification_outbox WHERE id = $1`,
      [scheduled.outboxId],
    );
    expect(afterDigest.rows[0]).toMatchObject({
      status: "accepted",
      delivery_mode: "mocked",
      attempt_count: 1,
    });
    expect(afterDigest.rows[0]?.payload_encrypted).not.toBe("");
    expect(afterDigest.rows[0]?.payload_encrypted).not.toContain(
      "Digest opportunity",
    );
  });
});
