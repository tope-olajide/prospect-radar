import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const enabled = process.env.POSTGRES_STAGE_BOX_E2E === "1";
const emailSink = process.env.STAGE_AUTH_EMAIL_TEST_DIR;
const PASSWORD = "Slice7-box-browser-password-77";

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

test.describe("PostgreSQL Slice 7 Box connection journey", () => {
  test.skip(
    !enabled || !emailSink,
    "Set POSTGRES_STAGE_BOX_E2E=1 and STAGE_AUTH_EMAIL_TEST_DIR for the Box browser journey",
  );

  test("connects, imports evidence and disconnects with the provider double", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const email = `box-browser-${Date.now()}-${randomUUID().slice(0, 8)}@example.test`;
    await signUpAndVerify(page, email);
    await page.goto("/stage/box");

    await expect(page.getByRole("heading", { name: "Box connections" })).toBeVisible();
    await page.getByRole("button", { name: "Connect Box" }).click();
    await page.waitForURL("**/stage/box?box=connected");
    await expect(page.locator('main [role="status"]')).toContainText(
      "Box connected. Choose a folder to allow.",
    );

    await page.getByRole("button", { name: "Browse allowed folders" }).click();
    await page.getByRole("button", { name: "Open Approved evidence" }).click();
    await page
      .getByRole("button", { name: "Use Approved evidence as the approved folder" })
      .click();
    await expect(page.getByText("staging-evidence.txt")).toBeVisible();
    await page.getByRole("checkbox", { name: "Select staging-evidence.txt" }).check();
    await page.getByRole("button", { name: "Import selected files" }).click();
    await expect(page.getByRole("heading", { name: "Latest import" })).toBeVisible();
    await expect(page.locator("main")).toContainText("indexed");

    await page.getByRole("button", { name: "Disconnect Box" }).click();
    await expect(page.locator('main [role="status"]')).toContainText(
      "Box disconnected. Future sync is blocked; imported evidence is retained.",
    );
    await expect(page.getByText("Status: Disconnected")).toBeVisible();
    await expect(page.getByRole("button", { name: "Browse allowed folders" })).toBeDisabled();

    const pageText = await page.locator("main").innerText();
    expect(pageText).not.toContain("access:");
    expect(pageText).not.toContain("refresh:");
    expect(page.url()).not.toContain("access:");
  });
});
