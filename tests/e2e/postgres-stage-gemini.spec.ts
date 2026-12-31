import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createPostgresPool } from "../../src/db/postgres/pool";

const enabled = process.env.POSTGRES_STAGE_GEMINI_E2E === "1";
const emailSink = process.env.STAGE_AUTH_EMAIL_TEST_DIR;
const migrationUrl = process.env.POSTGRES_STAGING_MIGRATION_URL;
const PASSWORD = "Slice8-gemini-browser-password-88";

type AuthTestEmail = {
  purpose: "verify_email" | "reset_password";
  to: string;
  link: string;
};

async function findEmail(to: string, purpose: AuthTestEmail["purpose"]) {
  if (!emailSink) throw new Error("Stage email sink is not configured");
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    let names: string[] = [];
    try {
      names = await readdir(emailSink);
    } catch {
      names = [];
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(
          await readFile(path.join(emailSink, name), "utf8"),
        ) as Partial<AuthTestEmail>;
        if (parsed.to === to && parsed.purpose === purpose && parsed.link) {
          return parsed as AuthTestEmail;
        }
      } catch {
        // The server may still be writing the file.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No ${purpose} email arrived for ${to}`);
}

async function signUpAndVerify(page: Page, email: string): Promise<void> {
  await page.goto("/stage/signup");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create workspace" }).click();
  const message = await findEmail(email, "verify_email");
  await page.goto(message.link);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.goto("/stage/login");
  await page.getByLabel("Email or username").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/stage/workspace");
}

async function setBudgetForEmail(email: string, limitUnits: number) {
  if (!migrationUrl) throw new Error("Migration URL is required for this browser test");
  const pool = createPostgresPool({ connectionString: migrationUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL row_security = off");
    const membership = await client.query<{ workspace_id: string }>(
      `SELECT m.workspace_id::text AS workspace_id
         FROM users u
         JOIN workspace_memberships m ON m.user_id = u.id
        WHERE lower(u.email) = lower($1) AND m.role = 'owner'`,
      [email],
    );
    const workspaceId = membership.rows[0]?.workspace_id;
    if (!workspaceId) throw new Error("Could not find the browser test workspace");
    for (const [period, limit] of [
      ["daily", limitUnits],
      ["monthly", limitUnits],
      ["total", limitUnits],
    ] as const) {
      await client.query(
        `INSERT INTO gemini_budgets
           (workspace_id, provider, unit_type, period, reset_policy, limit_units, enabled)
         VALUES ($1, 'gemini', 'request', $2, 'calendar_utc', $3, true)
         ON CONFLICT (workspace_id, provider, period) DO UPDATE
           SET limit_units = EXCLUDED.limit_units, reset_policy = EXCLUDED.reset_policy,
               enabled = true, updated_at = now()`,
        [workspaceId, period, limit],
      );
    }
    await client.query("COMMIT");
    return workspaceId;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

test.describe("PostgreSQL Slice 8 Gemini extraction journey", () => {
  test.skip(
    !enabled || !emailSink || !migrationUrl,
    "Set POSTGRES_STAGE_GEMINI_E2E=1, STAGE_AUTH_EMAIL_TEST_DIR and POSTGRES_STAGING_MIGRATION_URL",
  );

  test("records consent, extracts a proposed fact, blocks exhausted consent, and keeps manual entry", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const email = `gemini-browser-${Date.now()}-${randomUUID().slice(0, 8)}@example.test`;
    await signUpAndVerify(page, email);
    await setBudgetForEmail(email, 1);
    await page.goto("/stage/profile");

    await expect(
      page.getByRole("heading", { name: "Gemini-assisted profile extraction" }),
    ).toBeVisible();
    await expect(page.locator("main")).toContainText("Consent: not granted");
    await expect(
      page.getByRole("button", { name: "Extract facts with Gemini" }),
    ).toBeDisabled();

    await page.getByRole("button", { name: "Grant Gemini consent" }).click();
    await expect(page.locator("main")).toContainText("Consent: granted");
    await page
      .getByLabel("Profile description for model extraction")
      .fill("I build reliable PostgreSQL reporting workflows for small teams.");
    await page.getByRole("button", { name: "Extract facts with Gemini" }).click();

    await expect(page.locator('[data-fact-key="profile_summary"]')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator("main")).toContainText("Model-assisted test-double profile summary.");
    await expect(page.locator("main")).toContainText("1 of 1 request units used");
    await expect(
      page.getByRole("button", { name: "Extract facts with Gemini" }),
    ).toBeDisabled();

    await page.getByRole("button", { name: "Withdraw Gemini consent" }).click();
    await expect(page.locator("main")).toContainText("Consent: not granted");
    await expect(page.locator("main")).toContainText("profile_summary");
    await page.locator("#stage-fact-key").fill("manual_after_withdraw");
    await page.locator("#stage-fact-value").fill("Manual entry remains available.");
    await page.getByRole("button", { name: "Add manual fact" }).click();
    await expect(page.locator('[data-fact-key="manual_after_withdraw"]')).toBeVisible();
    const pageText = await page.locator("main").innerText();
    expect(pageText).not.toContain("apiKey");
    expect(pageText).not.toContain("sk-");
  });
});
