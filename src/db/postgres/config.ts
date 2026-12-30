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
