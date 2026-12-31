import { describe, expect, it } from "vitest";
import { evaluateProductionReadiness } from "@/modules/operations/production-readiness";

const NOW = new Date("2026-12-31T12:00:00.000Z");

function validEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    POSTGRES_STAGING_ENABLED: "true",
    POSTGRES_STAGING_DATABASE_URL: "postgresql://runtime:runtime-secret@db.example.test/app",
    POSTGRES_STAGING_MIGRATION_URL: "postgresql://migrator:migration-secret@db.example.test/app",
    POSTGRES_STAGING_WORKER_DATABASE_URL: "postgresql://worker:worker-secret@db.example.test/app",
    POSTGRES_STAGING_WORKER_ENABLED: "true",
    OPERATIONS_ALERT_RECIPIENT: "operator@example.test",
    ...overrides,
  };
}

function check(env: Record<string, string | undefined>, id: string) {
  const report = evaluateProductionReadiness(env, NOW);
  const found = report.checks.find((entry) => entry.id === id);
  if (!found) throw new Error("missing check " + id);
  return { report, found };
}

describe("production readiness validation", () => {
  it("passes a safe cutover configuration and never echoes secret values", () => {
    const report = evaluateProductionReadiness(validEnv(), NOW);
    expect(report.ready).toBe(true);
    expect(report.checkedAt).toBe(NOW.toISOString());
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("runtime-secret");
    expect(serialized).not.toContain("migration-secret");
    expect(serialized).not.toContain("worker-secret");
    expect(serialized).not.toContain("db.example.test");
  });

  it("blocks missing or identical database URLs", () => {
    const missing = check(validEnv({ POSTGRES_STAGING_MIGRATION_URL: undefined }), "migration_database_url");
    expect(missing.found.status).toBe("blocked");
    expect(missing.report.ready).toBe(false);

    const same = check(
      validEnv({
        POSTGRES_STAGING_WORKER_DATABASE_URL:
          "postgresql://migrator:migration-secret@db.example.test/app",
      }),
      "database_url_separation",
    );
    expect(same.found.status).toBe("blocked");
    expect(same.report.ready).toBe(false);
  });

  it("blocks signup, admin and test flags during cutover", () => {
    const signup = check(validEnv({ POSTGRES_STAGING_SIGNUP_ENABLED: "true" }), "signup_disabled_during_cutover");
    expect(signup.found.status).toBe("blocked");

    const admin = check(validEnv({ POSTGRES_STAGING_ADMIN_ENABLED: "true" }), "admin_disabled");
    expect(admin.found.status).toBe("blocked");

    const testDouble = check(validEnv({ GEMINI_STAGING_TEST_DOUBLE: "true" }), "test_doubles_disabled");
    expect(testDouble.found.status).toBe("blocked");

    const workerOff = check(validEnv({ POSTGRES_STAGING_WORKER_ENABLED: "false" }), "worker_enabled");
    expect(workerOff.found.status).toBe("blocked");
  });

  it("allows admin and public signup activation when recorded approvals are present", () => {
    const approved = validEnv({
      POSTGRES_STAGING_ADMIN_ENABLED: "true",
      PRODUCTION_PLATFORM_ADMIN_APPROVED: "true",
      POSTGRES_STAGING_SIGNUP_ENABLED: "true",
      PRODUCTION_PUBLIC_SIGNUP_APPROVED: "true",
    });
    expect(check(approved, "admin_disabled").found.status).toBe("ready");
    expect(check(approved, "signup_disabled_during_cutover").found.status).toBe("ready");
    expect(check(approved, "public_signup_approval").found.status).toBe("ready");
  });

  it("blocks live providers without approval but allows approved providers", () => {
    const unapproved = check(validEnv({ BOX_STAGING_ENABLED: "true" }), "live_providers");
    expect(unapproved.found.status).toBe("blocked");

    const approved = check(
      validEnv({
        BOX_STAGING_ENABLED: "true",
        PRODUCTION_LIVE_PROVIDERS_APPROVED: "true",
      }),
      "live_providers",
    );
    expect(approved.found.status).toBe("ready");
  });

  it("gates Tavily discovery on key, clean caps and live-provider approval", () => {
    const enabledNoBudget = check(
      validEnv({ POSTGRES_STAGING_DISCOVERY_ENABLED: "true" }),
      "tavily_discovery",
    );
    expect(enabledNoBudget.found.status).toBe("blocked");
    expect(enabledNoBudget.found.blocking).toBe(true);
    expect(enabledNoBudget.report.ready).toBe(false);

    const invalidCap = check(
      validEnv({
        POSTGRES_STAGING_DISCOVERY_ENABLED: "true",
        TAVILY_API_KEY: "synthetic-key",
        TAVILY_DAILY_REQUEST_CAP: "0",
        TAVILY_MONTHLY_REQUEST_CAP: "50",
      }),
      "tavily_discovery",
    );
    expect(invalidCap.found.status).toBe("blocked");

    const unapproved = check(
      validEnv({
        POSTGRES_STAGING_DISCOVERY_ENABLED: "true",
        TAVILY_API_KEY: "synthetic-key",
        TAVILY_DAILY_REQUEST_CAP: "10",
        TAVILY_MONTHLY_REQUEST_CAP: "100",
      }),
      "live_providers",
    );
    expect(unapproved.found.status).toBe("blocked");

    const approvedEnv = validEnv({
      POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED: "true",
      PRODUCTION_LIVE_PROVIDERS_APPROVED: "true",
      TAVILY_API_KEY: "synthetic-key",
      TAVILY_DAILY_REQUEST_CAP: "10",
      TAVILY_MONTHLY_REQUEST_CAP: "100",
    });
    expect(check(approvedEnv, "tavily_discovery").found.status).toBe("ready");
    expect(check(approvedEnv, "live_providers").found.status).toBe("ready");
    expect(check(approvedEnv, "tavily_discovery").report.ready).toBe(true);

    const disabled = check(validEnv(), "tavily_discovery");
    expect(disabled.found.status).toBe("unverified");
    expect(disabled.found.blocking).toBe(false);
  });

  it("requires an alert recipient and reports disabled providers as unverified", () => {
    const missingAlert = check(validEnv({ OPERATIONS_ALERT_RECIPIENT: "" }), "alert_recipient");
    expect(missingAlert.found.status).toBe("blocked");

    const providers = check(validEnv(), "live_providers");
    expect(providers.found.status).toBe("unverified");
    expect(providers.found.blocking).toBe(false);
  });
});
