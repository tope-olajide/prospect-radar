import { test, expect } from "@playwright/test";

test("overview", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.goto("/workspace/overview");
  await expect(page.getByText(/Overview/i)).toBeVisible();
});
