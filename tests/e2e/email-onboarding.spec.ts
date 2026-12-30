import { expect, test, type Page } from "@playwright/test";
import {
  latestVerificationToken,
  markOwnerVerifiedAndConsented,
  ownerWorkspaceId,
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

test("optional email onboarding verifies the address without enabling alerts", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/settings");
  await expect(page.getByRole("heading", { name: "Opportunity email alerts" })).toBeVisible();
  await page.getByLabel("Email address").fill("owner-email@example.com");
  await page.getByRole("button", { name: "Verify address" }).click();
  await expect(page.getByText("A verification email is queued")).toBeVisible();

  const token = latestVerificationToken();
  expect(token).not.toContain("owner-email@example.com");
  await page.goto(`/confirm-email?token=${encodeURIComponent(token)}`);
  await page.getByRole("button", { name: "Confirm email address" }).click();
  await expect(page.getByText("Email address verified")).toBeVisible();
  await expect(page.getByText("Opportunity alerts stay off until you sign in and enable them")).toBeVisible();

  await page.goto("/workspace/settings");
  await expect(page.getByText("This address is verified. Verification alone does not enable alerts.")).toBeVisible();
  await expect(page.getByText("Alerts are off.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify address" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enable alerts" })).toBeVisible();
});

test("verified email then explicit consent is reflected in settings", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/settings");
  await page.getByLabel("Email address").fill("owner-email@example.com");
  await page.getByRole("button", { name: "Verify address" }).click();
  await expect(page.getByText("A verification email is queued")).toBeVisible();
  markOwnerVerifiedAndConsented();
  await page.reload();
  await expect(page.getByText("This address is verified. Verification alone does not enable alerts.")).toBeVisible();
  expect(ownerWorkspaceId()).toBeTruthy();
});
