import { test, expect } from "@playwright/test";

test("onboarding saves profile and track", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/workspace**");
  await page.goto("/workspace/onboarding");
  await page.getByLabel("Summary").fill("Engineer");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
});
