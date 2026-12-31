/**
 * Staging-only PostgreSQL configuration. The live application remains on the
 * SQLite runtime unless the explicit staging switch is present.
 */
export function isPostgresStagingEnabled(): boolean {
  return process.env.POSTGRES_STAGING_ENABLED === "true";
}

/**
 * Public registration is a separate, staging-only switch. It must stay off in
 * production even when the PostgreSQL staging path is enabled for a private
 * operator verification. There is no production signup route.
 */
export function isPostgresStagingSignupEnabled(): boolean {
  return (
    isPostgresStagingEnabled() &&
    process.env.POSTGRES_STAGING_SIGNUP_ENABLED === "true"
  );
}

/**
 * Platform administration is a separate, default-off staging capability.
 * Production activation requires explicit operator approval outside this slice.
 */
export function isPostgresStagingAdminEnabled(): boolean {
  return (
    isPostgresStagingEnabled() &&
    process.env.POSTGRES_STAGING_ADMIN_ENABLED === "true"
  );
}

function postgresUrl(value: string | undefined, label: string): string {
  if (!value) {
    throw new Error(`${label} is not configured`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} is not a valid PostgreSQL URL`);
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(`${label} must use the postgres or postgresql protocol`);
  }
  if (!url.hostname || !url.pathname || url.pathname === "/") {
    throw new Error(`${label} must name a PostgreSQL host and database`);
  }
  return value;
}

/** Runtime URL for the stage application. Never exposed to the browser. */
export function requirePostgresStagingDatabaseUrl(): string {
  if (!isPostgresStagingEnabled()) {
    throw new Error("PostgreSQL staging mode is not enabled");
  }
  return postgresUrl(
    process.env.POSTGRES_STAGING_DATABASE_URL,
    "POSTGRES_STAGING_DATABASE_URL",
  );
}

/** Background worker execution is a separate, default-off staging switch. */
export function isPostgresStagingWorkerEnabled(): boolean {
  return (
    isPostgresStagingEnabled() &&
    process.env.POSTGRES_STAGING_WORKER_ENABLED === "true"
  );
}

/** Manual discovery jobs are gated independently and default to off. */
export function isPostgresStagingDiscoveryEnabled(): boolean {
  return (
    isPostgresStagingEnabled() &&
    process.env.POSTGRES_STAGING_DISCOVERY_ENABLED === "true"
  );
}

/** Scheduled discovery additionally requires an explicit platform gate. */
export function isPostgresStagingScheduledDiscoveryEnabled(): boolean {
  return (
    isPostgresStagingDiscoveryEnabled() &&
    process.env.POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED === "true"
  );
}

export function postgresStagingWorkerPollMs(): number {
  const raw = Number(process.env.POSTGRES_STAGING_WORKER_POLL_MS);
  if (!Number.isFinite(raw)) return 2000;
  return Math.max(50, Math.min(60_000, Math.trunc(raw)));
}

/**
 * Optional worker URL. It may be a narrower role than the web runtime, but it
 * must never be the migration/owner URL used to apply schema changes.
 */
export function requirePostgresStagingWorkerDatabaseUrl(): string {
  if (!isPostgresStagingWorkerEnabled()) {
    throw new Error("PostgreSQL staging worker is not enabled");
  }
  const workerValue = process.env.POSTGRES_STAGING_WORKER_DATABASE_URL?.trim();
  if (workerValue) {
    const workerUrl = postgresUrl(
      workerValue,
      "POSTGRES_STAGING_WORKER_DATABASE_URL",
    );
    const migrationValue = process.env.POSTGRES_STAGING_MIGRATION_URL?.trim();
    if (migrationValue && workerUrl === migrationValue) {
      throw new Error("The worker must not use the migration database URL");
    }
    return workerUrl;
  }
  return requirePostgresStagingDatabaseUrl();
}

/** A separate role owns migrations and staging operator bootstrap. */
export function requirePostgresStagingMigrationUrl(): string {
  if (!isPostgresStagingEnabled()) {
    throw new Error("PostgreSQL staging mode is not enabled");
  }
  return postgresUrl(
    process.env.POSTGRES_STAGING_MIGRATION_URL,
    "POSTGRES_STAGING_MIGRATION_URL",
  );
}
