import { test, expect } from "@playwright/test";

test("career radar empty and display", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.goto("/workspace/radar");
  await expect(page.getByText(/empty|no opportunities/i)).toBeVisible();
});
