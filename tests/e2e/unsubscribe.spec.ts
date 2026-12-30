import { expect, test, type Page } from "@playwright/test";
import {
  createUnsubscribeToken,
  markOwnerVerifiedAndConsented,
  ownerConsent,
  resetNotificationData,
} from "./notification-fixtures";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test.beforeEach(() => {
  resetNotificationData();
});

test("unsubscribe requires an explicit confirmation and turns alerts off", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/settings");
  await page.getByLabel("Email address").fill("owner-email@example.com");
  await page.getByRole("button", { name: "Verify address" }).click();
  await expect(page.getByText("A verification email is queued")).toBeVisible();
  markOwnerVerifiedAndConsented();
  const { token, workspaceId } = createUnsubscribeToken();
  expect(ownerConsent(workspaceId)).toBe(true);

  await page.goto(`/unsubscribe?token=${encodeURIComponent(token)}`);
  await expect(page.getByRole("heading", { name: "Turn off opportunity emails" })).toBeVisible();
  await expect(page.getByText("Opening this page alone does not change any settings.")).toBeVisible();
  expect(ownerConsent(workspaceId)).toBe(true);

  await page.getByRole("button", { name: "Turn off opportunity emails" }).click();
  await expect(page.getByText("Opportunity emails are off. In-app Radar remains available.")).toBeVisible();
  expect(ownerConsent(workspaceId)).toBe(false);
});

test("an invalid unsubscribe token makes no change", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/settings");
  await page.getByLabel("Email address").fill("owner-email@example.com");
  await page.getByRole("button", { name: "Verify address" }).click();
  await expect(page.getByText("A verification email is queued")).toBeVisible();
  markOwnerVerifiedAndConsented();
  const workspaceId = (await import("./notification-fixtures")).ownerWorkspaceId();
  expect(ownerConsent(workspaceId)).toBe(true);

  await page.goto("/unsubscribe?token=not-a-real-token");
  await page.getByRole("button", { name: "Turn off opportunity emails" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(ownerConsent(workspaceId)).toBe(true);
});
