import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import {
  createPostgresPool,
  withPostgresContext,
} from "../src/db/postgres/pool";
import { enrollPlatformAdminMfa } from "../src/modules/admin/postgres";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("Set POSTGRES_STAGING_ENABLED=true for this operator-only command");
  }
  const email = requiredEnv("POSTGRES_ADMIN_MFA_EMAIL").trim().toLowerCase();
  const outputPath = path.resolve(
    process.env.POSTGRES_ADMIN_MFA_OUTPUT_FILE?.trim() ||
      ".env.admin-mfa.local.json",
  );
  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  try {
    const found = await withPostgresContext(
      pool,
      { adminLoginIdentifier: email },
      (client) =>
        client.query<{ id: string; email: string; role: string; status: string }>(
          `SELECT id, email, role, status
             FROM platform_admin_users
            WHERE lower(email) = lower($1)
            LIMIT 2`,
          [email],
        ),
    );
    if (found.rows.length !== 1) {
      throw new Error("No single platform admin matches POSTGRES_ADMIN_MFA_EMAIL");
    }
    const admin = found.rows[0];
    if (admin.status !== "active") {
      throw new Error("Target platform admin is not active");
    }
    const enrolled = await enrollPlatformAdminMfa(pool, {
      adminUserId: admin.id,
      issuer: "Prospect Radar",
    });
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(
      outputPath,
      `${JSON.stringify(
        {
          email: enrolled.email,
          adminUserId: enrolled.adminUserId,
          otpauthUri: enrolled.otpauthUri,
          secret: enrolled.secret,
          recoveryCodes: enrolled.recoveryCodes,
          enrolledAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    try {
      await chmod(outputPath, 0o600);
    } catch {
      // Windows may not honour POSIX modes; keep the file outside source control.
    }
    console.log(`Enrolled TOTP MFA for ${enrolled.email} (${enrolled.adminUserId}).`);
    console.log(
      `Enrollment material written to ${outputPath}. Import the otpauth URI into your authenticator, store recovery codes offline, then delete the file.`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Platform admin MFA enrollment failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
