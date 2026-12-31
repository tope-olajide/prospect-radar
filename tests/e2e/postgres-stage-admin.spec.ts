import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";

const enabled = process.env.POSTGRES_STAGE_ADMIN_E2E === "1";
const ADMIN_EMAIL = process.env.POSTGRES_STAGE_ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.POSTGRES_STAGE_ADMIN_PASSWORD ?? "";
const ADMIN_MFA_SECRET = process.env.POSTGRES_STAGE_ADMIN_MFA_SECRET ?? "";

function currentTotp(secret: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of secret.toUpperCase().replace(/[\s=-]/g, "")) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("Invalid TOTP secret");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 0x1_0000_0000) >>> 0, 0);
  buffer.writeUInt32BE(counter >>> 0, 4);
  const digest = createHmac("sha1", Buffer.from(bytes)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

test.describe("PostgreSQL Slice 10 admin-only browser journey", () => {
  test.skip(
    !enabled || !ADMIN_EMAIL || !ADMIN_PASSWORD || !ADMIN_MFA_SECRET,
    "Set POSTGRES_STAGE_ADMIN_E2E=1, POSTGRES_STAGE_ADMIN_EMAIL, POSTGRES_STAGE_ADMIN_PASSWORD and POSTGRES_STAGE_ADMIN_MFA_SECRET",
  );

  test("operator signs in, reviews aggregates and audits a quota adjustment", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    // Unauthenticated access is redirected to the isolated admin login.
    await page.goto("/admin");
    await page.waitForURL("**/admin/login");
    await expect(
      page.getByRole("heading", { name: "Admin sign-in" }),
    ).toBeVisible();

    // Bad credentials stay on the admin boundary and do not create a session.
    await page.getByLabel("Admin email").fill(ADMIN_EMAIL);
    await page.getByLabel("Password").fill("wrong-admin-password");
    await page.getByLabel("Authenticator or recovery code").fill("000000");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("p.alert-error")).toContainText(
      "platform admin credentials were not recognised",
    );
    await expect(page).toHaveURL(/\/admin\/login$/);

    // Valid operator sign-in with CSRF.
    await page.getByLabel("Admin email").fill(ADMIN_EMAIL);
    await page.getByLabel("Password").fill(ADMIN_PASSWORD);
    await page.getByLabel("Authenticator or recovery code").fill(currentTotp(ADMIN_MFA_SECRET));
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/admin");
    await expect(
      page.getByRole("heading", { name: "Operations overview" }),
    ).toBeVisible();
    await expect(page.getByText("Aggregate operational data only")).toBeVisible();

    // Service health and aggregate totals load from the admin APIs.
    await expect(
      page.getByRole("heading", { name: "Service health" }),
    ).toBeVisible();
    await expect(page.getByText("Admin boundary")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Aggregate totals" }),
    ).toBeVisible();
    const workspaceRows = page.locator("table").first().locator("tbody tr");
    await expect(workspaceRows.first()).toBeVisible();
    await expect(workspaceRows.first()).toContainText("active");

    // Select the first workspace and adjust its approved quota.
    await workspaceRows.first().getByRole("button", { name: "Select" }).click();
    const workspaceId = await page.getByLabel("Workspace ID").inputValue();
    expect(workspaceId).toMatch(/^[0-9a-f-]{36}$/);

    // Wrong confirmation is rejected by the server and surfaced.
    await page.getByLabel("Reason").fill("Slice10 browser quota check");
    await page.getByLabel("Quota limit units").fill("321");
    await page.getByLabel("Confirmation").fill("wrong");
    await page.getByLabel("Current admin password").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Adjust quota" }).click();
    await expect(page.locator("p.alert-error")).toBeVisible();

    // Correct confirmation succeeds and the audit log records the change.
    await page.getByLabel("Confirmation").fill("ADJUST QUOTA");
    await page.getByLabel("Current admin password").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Adjust quota" }).click();
    await expect(page.locator("p[role='status']")).toHaveText(
      "Action recorded in the audit log.",
    );
    await expect(
      page.getByRole("cell", { name: "workspace.quota_adjusted" }),
    ).toBeVisible();
    await expect(page.getByRole("cell", { name: "Slice10 browser quota check" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(ADMIN_PASSWORD);

    // Sign out clears the admin session and returns to the login boundary.
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/admin/login");
    await page.goto("/admin");
    await page.waitForURL("**/admin/login");
  });
});
