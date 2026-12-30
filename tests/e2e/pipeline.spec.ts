import { test, expect } from "@playwright/test";

test("pipeline page", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/workspace/**");
  await page.goto("/workspace/pipeline");
  await expect(page.getByText(/Pipeline/i).first()).toBeVisible();
});
