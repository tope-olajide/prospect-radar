export type ReadinessStatus = "ready" | "blocked" | "unverified";

export type ReadinessCheck = {
  id: string;
  status: ReadinessStatus;
  /** Blocking checks prevent cutover; unverified notes need operator evidence. */
  blocking: boolean;
  detail: string;
};

export type ProductionReadinessReport = {
  ready: boolean;
  checkedAt: string;
  checks: ReadinessCheck[];
};

function validPostgresUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return false;
    return Boolean(url.hostname && url.pathname && url.pathname !== "/");
  } catch {
    return false;
  }
}

function present(value: string | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}

function positiveInteger(value: string | undefined): boolean {
  if (!value || value.trim() === "") return false;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0;
}

/**
 * Validate deployment configuration before a production cutover. This never
 * returns or logs secret values: checks report only environment variable names
 * and safe boolean facts. It does not enable any production feature.
 */
export function evaluateProductionReadiness(
  env: Record<string, string | undefined>,
  now: Date = new Date(),
): ProductionReadinessReport {
  const checks: ReadinessCheck[] = [];
  const add = (
    id: string,
    ok: boolean,
    detail: string,
    options: { unverified?: boolean; blocking?: boolean } = {},
  ) => {
    const status: ReadinessStatus = ok ? "ready" : options.unverified ? "unverified" : "blocked";
    checks.push({
      id,
      status,
      blocking: status === "blocked" && options.blocking !== false,
      detail,
    });
  };

  add(
    "postgres_runtime_gate",
    env.POSTGRES_STAGING_ENABLED === "true",
    "POSTGRES_STAGING_ENABLED must be true so the app uses PostgreSQL rather than SQLite.",
  );

  const runtimeUrl = env.POSTGRES_STAGING_DATABASE_URL?.trim();
  const migrationUrl = env.POSTGRES_STAGING_MIGRATION_URL?.trim();
  const workerUrl = env.POSTGRES_STAGING_WORKER_DATABASE_URL?.trim();
  add(
    "runtime_database_url",
    validPostgresUrl(runtimeUrl),
    "POSTGRES_STAGING_DATABASE_URL must be a valid postgres URL for the least-privilege runtime role.",
  );
  add(
    "migration_database_url",
    validPostgresUrl(migrationUrl),
    "POSTGRES_STAGING_MIGRATION_URL must be a valid postgres URL for the operator-only migration role.",
  );

  const separationProblem =
    runtimeUrl && migrationUrl && runtimeUrl === migrationUrl
      ? "Runtime and migration URLs are identical."
      : workerUrl && migrationUrl && workerUrl === migrationUrl
        ? "Worker and migration URLs are identical."
        : null;
  add(
    "database_url_separation",
    separationProblem === null && validPostgresUrl(runtimeUrl) && validPostgresUrl(migrationUrl),
    separationProblem
      ? separationProblem + " Use distinct least-privilege roles."
      : "Runtime and worker URLs must differ from the operator-only migration URL.",
  );

  add(
    "worker_url",
    !workerUrl || (validPostgresUrl(workerUrl) && workerUrl !== migrationUrl),
    workerUrl
      ? "POSTGRES_STAGING_WORKER_DATABASE_URL must be a valid postgres URL distinct from the migration URL."
      : "POSTGRES_STAGING_WORKER_DATABASE_URL is optional; the worker will reuse the runtime URL.",
  );

  add(
    "worker_enabled",
    env.POSTGRES_STAGING_WORKER_ENABLED === "true",
    "POSTGRES_STAGING_WORKER_ENABLED must be true for queue processing and healthy worker telemetry.",
  );

  const signupApproved = env.PRODUCTION_PUBLIC_SIGNUP_APPROVED === "true";
  const signupEnabled = env.POSTGRES_STAGING_SIGNUP_ENABLED === "true";
  add(
    "signup_disabled_during_cutover",
    !signupEnabled || signupApproved,
    signupEnabled
      ? signupApproved
        ? "POSTGRES_STAGING_SIGNUP_ENABLED is on with recorded PRODUCTION_PUBLIC_SIGNUP_APPROVED."
        : "POSTGRES_STAGING_SIGNUP_ENABLED must remain off until PRODUCTION_PUBLIC_SIGNUP_APPROVED=true is recorded."
      : "Public signup is off.",
  );

  const adminApproved = env.PRODUCTION_PLATFORM_ADMIN_APPROVED === "true";
  const adminEnabled = env.POSTGRES_STAGING_ADMIN_ENABLED === "true";
  add(
    "admin_disabled",
    !adminEnabled || adminApproved,
    adminEnabled
      ? adminApproved
        ? "POSTGRES_STAGING_ADMIN_ENABLED is on with recorded PRODUCTION_PLATFORM_ADMIN_APPROVED."
        : "POSTGRES_STAGING_ADMIN_ENABLED requires PRODUCTION_PLATFORM_ADMIN_APPROVED=true when activation is approved."
      : "Platform admin is off.",
  );

  const testDoubles = [
    "BOX_STAGING_TEST_DOUBLE",
    "GEMINI_STAGING_TEST_DOUBLE",
  ].filter((key) => env[key] === "true");
  const testEmailAdapter = env.STAGE_AUTH_EMAIL_ADAPTER === "test";
  add(
    "test_doubles_disabled",
    testDoubles.length === 0 && !testEmailAdapter,
    testDoubles.length === 0 && !testEmailAdapter
      ? "No test-double or test-email adapter flags are enabled."
      : "Disable test-only flags: " +
        [...testDoubles, ...(testEmailAdapter ? ["STAGE_AUTH_EMAIL_ADAPTER=test"] : [])].join(", "),
  );

  const discoveryEnabled =
    env.POSTGRES_STAGING_DISCOVERY_ENABLED === "true" ||
    env.POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED === "true";
  const liveProviders = [
    env.BOX_STAGING_ENABLED === "true" ? "Box (BOX_STAGING_ENABLED)" : null,
    env.GEMINI_STAGING_LIVE_ENABLED === "true" ? "Gemini live (GEMINI_STAGING_LIVE_ENABLED)" : null,
    discoveryEnabled
      ? "Tavily discovery (POSTGRES_STAGING_DISCOVERY_ENABLED / POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED)"
      : null,
  ].filter((value): value is string => value !== null);
  const providerApproved = env.PRODUCTION_LIVE_PROVIDERS_APPROVED === "true";
  if (liveProviders.length > 0 && !providerApproved) {
    add(
      "live_providers",
      false,
      "Live providers are enabled without PRODUCTION_LIVE_PROVIDERS_APPROVED: " + liveProviders.join(", "),
    );
  } else if (liveProviders.length > 0) {
    add(
      "live_providers",
      true,
      "Approved live providers enabled: " + liveProviders.join(", ") + ".",
    );
  } else {
    add(
      "live_providers",
      false,
      "No live provider is enabled; unapproved providers must remain disabled. Live status is unverified.",
      { unverified: true, blocking: false },
    );
  }

  add(
    "public_signup_approval",
    env.PRODUCTION_PUBLIC_SIGNUP_APPROVED === "true",
    "PRODUCTION_PUBLIC_SIGNUP_APPROVED is required before public signup is enabled after cutover.",
    { unverified: true, blocking: false },
  );

  add(
    "alert_recipient",
    present(env.OPERATIONS_ALERT_RECIPIENT),
    "OPERATIONS_ALERT_RECIPIENT must name the responsible operator or alert route.",
  );

  const resendConfigured =
    present(env.PROSPECT_RADAR_RESEND_FROM) && present(env.PROSPECT_RADAR_RESEND_DOMAIN);
  add(
    "email_sender",
    resendConfigured,
    resendConfigured
      ? "Resend sender address and approved domain are configured (live delivery unverified)."
      : "PROSPECT_RADAR_RESEND_FROM and PROSPECT_RADAR_RESEND_DOMAIN are not configured; keep public signup off and report email delivery unverified.",
    { unverified: true, blocking: false },
  );

  const spriteConnectors = env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED === "true";

  const authAdapterResend =
    env.STAGE_AUTH_EMAIL_ADAPTER === "resend" &&
    resendConfigured &&
    (present(env.RESEND_API_KEY) || spriteConnectors);
  add(
    "auth_email_adapter",
    authAdapterResend,
    authAdapterResend
      ? spriteConnectors && !present(env.RESEND_API_KEY)
        ? "STAGE_AUTH_EMAIL_ADAPTER=resend is configured to use the Sprite Resend connector (live verification still required)."
        : "STAGE_AUTH_EMAIL_ADAPTER=resend is configured with a Resend API key (live verification still required)."
      : "Set STAGE_AUTH_EMAIL_ADAPTER=resend with RESEND_API_KEY or the Sprite Resend connector before enabling public signup or password recovery.",
    { unverified: true, blocking: false },
  );

  const tavilyCredentialPresent = present(env.TAVILY_API_KEY) || spriteConnectors;
  const tavilyCapsPresent =
    positiveInteger(env.TAVILY_DAILY_REQUEST_CAP) &&
    positiveInteger(env.TAVILY_MONTHLY_REQUEST_CAP);
  add(
    "tavily_discovery",
    discoveryEnabled ? tavilyCredentialPresent && tavilyCapsPresent : false,
    discoveryEnabled
      ? tavilyCredentialPresent && tavilyCapsPresent
        ? "Tavily discovery is enabled with a credential and positive per-workspace daily/monthly request caps (live calls still require PRODUCTION_LIVE_PROVIDERS_APPROVED)."
        : "Tavily discovery is enabled but TAVILY_API_KEY (or the Sprite Tavily connector) and positive TAVILY_DAILY_REQUEST_CAP / TAVILY_MONTHLY_REQUEST_CAP values are required."
      : "Tavily discovery is disabled; provider credential and request caps are not required yet.",
    { unverified: !discoveryEnabled, blocking: discoveryEnabled },
  );

  const boxEnabled = env.BOX_STAGING_ENABLED === "true";
  const keyringConfigured =
    present(env.BOX_TOKEN_ENCRYPTION_KEYS) && present(env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID);
  const boxCredentialReady = keyringConfigured || spriteConnectors;
  add(
    "box_token_keyring",
    boxCredentialReady || !boxEnabled,
    keyringConfigured
      ? "BOX_TOKEN_ENCRYPTION_KEYS and BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID are configured (values never printed)."
      : spriteConnectors && boxEnabled
        ? "Box is enabled through the Sprite Box connector; workspace tokens are not stored on the Sprite."
        : boxEnabled
          ? "Box is enabled but the token encryption keyring is not configured."
          : "Box is disabled; token encryption keyring configuration is not required yet.",
    { unverified: !boxCredentialReady && !boxEnabled, blocking: boxEnabled },
  );

  return {
    ready: checks.every((check) => !check.blocking),
    checkedAt: now.toISOString(),
    checks,
  };
}
