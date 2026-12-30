import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const email = process.env.POSTGRES_STAGE_E2E_EMAIL;
const password = process.env.POSTGRES_STAGE_E2E_PASSWORD;

async function signIn(page: Page) {
  await page.goto("/stage/login");
  await page.getByLabel("Email or username").fill(email ?? "");
  await page.getByLabel("Password").fill(password ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/stage/workspace");
}

test.describe("PostgreSQL staging workspace journey", () => {
  test.skip(
    !email || !password,
    "Set POSTGRES_STAGE_E2E_EMAIL and POSTGRES_STAGE_E2E_PASSWORD for the staging journey",
  );

  test("owner renames a private workspace, reloads, opens a second session and signs out", async ({
    page,
    browser,
  }) => {
    const nextName = `Staging journey ${Date.now()}`;

    await signIn(page);
    await expect(page.getByRole("heading", { name: "Workspace settings" })).toBeVisible();
    await expect(page.getByText("What this staging slice includes")).toBeVisible();

    await page.getByLabel("Display name").fill(nextName);
    await page.getByRole("button", { name: "Save workspace name" }).click();
    await expect(page.locator(".alert-success")).toHaveText("Workspace name saved.");

    await page.reload();
    await expect(page.getByLabel("Display name")).toHaveValue(nextName);

    // A separate browser context represents an independent session for the
    // same owner. A change made in the first session must be visible here.
    const secondContext = await browser.newContext();
    const secondPage = await secondContext.newPage();
    await signIn(secondPage);
    await expect(secondPage.getByLabel("Display name")).toHaveValue(nextName);

    mkdirSync("screenshots", { recursive: true });
    await page.screenshot({
      path: "screenshots/slice1-staging-workspace-settings.png",
      fullPage: true,
    });

    // The page source must not contain the entered password.
    expect(await page.content()).not.toContain(password ?? "");

    await secondPage.getByRole("button", { name: "Sign out" }).click();
    await secondPage.waitForURL("**/stage/login");
    await secondPage.goto("/stage/workspace");
    await expect(secondPage).toHaveURL(/\/stage\/login$/);
    await secondContext.close();
  });

  test("login form never puts credentials in the URL when JavaScript is blocked", async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/stage/login");

    const fakePassword = "synthetic-nojs-password";
    await page.getByLabel("Email or username").fill("synthetic-nojs-user");
    await page.getByLabel("Password").fill(fakePassword);

    const submission = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/stage/login",
    );
    await page.getByRole("button", { name: "Sign in" }).click();

    const request = await submission;
    expect(new URL(request.url()).search).toBe("");
    expect(request.url()).not.toContain(fakePassword);
    await context.close();
  });
});
