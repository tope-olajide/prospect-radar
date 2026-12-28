import { test, expect } from "@playwright/test";

test("full journey smoke", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.goto("/workspace/radar");
  await expect(page).toHaveURL(/\/workspace/);
});
