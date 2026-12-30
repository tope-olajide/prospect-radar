import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const enabled = process.env.POSTGRES_STAGE_3_E2E === "1";
const emailSink = process.env.STAGE_AUTH_EMAIL_TEST_DIR;
const legacyUsername = process.env.POSTGRES_STAGE_3_E2E_USERNAME;
const legacyPassword = process.env.POSTGRES_STAGE_3_E2E_PASSWORD;
const PASSWORD = "Slice3-browser-password-77";
const NEW_PASSWORD = "Slice3-browser-password-new-91";

type AuthTestEmail = {
  purpose: "verify_email" | "reset_password";
  to: string;
  link: string;
  createdAt: string;
};

async function findEmail(
  to: string,
  purpose: AuthTestEmail["purpose"],
): Promise<AuthTestEmail> {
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
        // The server may still be writing a file. Retry on the next pass.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No ${purpose} email arrived for ${to}`);
}

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${randomUUID().slice(0, 8)}@example.test`;
}

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/stage/signup");
  await expect(
    page.getByRole("heading", { name: "Create your private workspace" }),
  ).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(
    page.getByRole("heading", { name: "Check your inbox to activate your workspace" }),
  ).toBeVisible();
}

async function signIn(page: Page, identifier: string, password: string): Promise<void> {
  await page.goto("/stage/login");
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/stage/workspace");
}

async function verifyFromEmail(
  page: Page,
  email: string,
  expectSecondUseFailure = true,
): Promise<AuthTestEmail> {
  const message = await findEmail(email, "verify_email");
  await page.goto(message.link);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  if (expectSecondUseFailure) {
    await page.goto(message.link);
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.locator("p.alert.alert-error")).toContainText(
      "invalid, expired or already used",
    );
  }
  return message;
}

test.describe("PostgreSQL Slice 3 self-service registration journey", () => {
  test.skip(
    !enabled || !emailSink || !legacyUsername || !legacyPassword,
    "Set POSTGRES_STAGE_3_E2E=1, STAGE_AUTH_EMAIL_TEST_DIR and the Slice 3 legacy credentials",
  );

  test("two customers verify, recover and stay in their own private workspaces", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const externalRequests: string[] = [];
    const contexts: BrowserContext[] = [];
    const observe = (page: Page) => {
      page.on("request", (request) => {
        const hostname = new URL(request.url()).hostname;
        if (hostname !== "localhost" && hostname !== "127.0.0.1") {
          externalRequests.push(request.url());
        }
      });
    };

    const emailA = uniqueEmail("slice3-a");
    const emailB = uniqueEmail("slice3-b");
    try {
      const contextA = await browser.newContext();
      contexts.push(contextA);
      const pageA = await contextA.newPage();
      observe(pageA);
      await signUp(pageA, emailA);

      await pageA.goto("/stage/workspace");
      await expect(pageA).toHaveURL(/\/stage\/login$/);

      await pageA.getByLabel("Email or username").fill(emailA);
      await pageA.getByLabel("Password").fill(PASSWORD);
      await pageA.getByRole("button", { name: "Sign in" }).click();
      await expect(pageA.locator("p.alert.alert-error")).toContainText(
        "email or username and password were not recognised",
      );
      await expect(pageA).toHaveURL(/\/stage\/login$/);

      await verifyFromEmail(pageA, emailA);
      await signIn(pageA, emailA, PASSWORD);
      await expect(pageA.getByText(`Signed in as ${emailA}`)).toBeVisible();

      const contextB = await browser.newContext();
      contexts.push(contextB);
      const pageB = await contextB.newPage();
      observe(pageB);
      await signUp(pageB, emailB);
      await verifyFromEmail(pageB, emailB);
      await signIn(pageB, emailB, PASSWORD);
      await expect(pageB.getByText(`Signed in as ${emailB}`)).toBeVisible();

      const privateName = `Customer A workspace ${Date.now()}`;
      await pageA.getByLabel("Display name").fill(privateName);
      await pageA.getByRole("button", { name: "Save workspace name" }).click();
      await expect(pageA.locator(".alert-success")).toHaveText("Workspace name saved.");
      await pageB.reload();
      await expect(pageB.getByLabel("Display name")).toHaveValue("Personal workspace");
      await expect(pageB.getByText(`Signed in as ${emailB}`)).toBeVisible();

      await pageA.getByRole("button", { name: "Sign out" }).click();
      await pageA.waitForURL("**/stage/login");
      await pageA.goto("/stage/forgot-password");
      await pageA.locator("#auth-email").fill(emailA);
      await pageA.getByRole("button", { name: "Send reset link" }).click();
      await expect(pageA.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

      const resetMessage = await findEmail(emailA, "reset_password");
      await pageA.goto(resetMessage.link);
      await pageA.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
      await pageA.getByLabel("Confirm new password", { exact: true }).fill(NEW_PASSWORD);
      await pageA.getByRole("button", { name: "Update password" }).click();
      await expect(pageA.getByRole("heading", { name: "Password updated" })).toBeVisible();

      await pageA.goto(resetMessage.link);
      await pageA.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
      await pageA.getByLabel("Confirm new password", { exact: true }).fill(NEW_PASSWORD);
      await pageA.getByRole("button", { name: "Update password" }).click();
      await expect(pageA.locator("p.alert.alert-error")).toContainText(
        "invalid, expired or already used",
      );

      await pageA.goto("/stage/login");
      await pageA.getByLabel("Email or username").fill(emailA);
      await pageA.getByLabel("Password").fill(PASSWORD);
      await pageA.getByRole("button", { name: "Sign in" }).click();
      await expect(pageA.locator("p.alert.alert-error")).toContainText(
        "email or username and password were not recognised",
      );
      await pageA.getByLabel("Password").fill(NEW_PASSWORD);
      await pageA.getByRole("button", { name: "Sign in" }).click();
      await pageA.waitForURL("**/stage/workspace");
      await expect(pageA.getByLabel("Display name")).toHaveValue(privateName);
      await expect(pageB.getByText(`Signed in as ${emailB}`)).toBeVisible();

      mkdirSync("screenshots", { recursive: true });
      await pageA.screenshot({
        path: "screenshots/postgres-3-signup-workspace.png",
        fullPage: true,
      });

      const legacyContext = await browser.newContext();
      contexts.push(legacyContext);
      const legacyPage = await legacyContext.newPage();
      observe(legacyPage);
      await signIn(legacyPage, legacyUsername ?? "", legacyPassword ?? "");
      await expect(legacyPage.getByRole("heading", { name: "Workspace settings" })).toBeVisible();

      expect(externalRequests).toEqual([]);
    } finally {
      for (const context of contexts) await context.close();
    }
  });
});
