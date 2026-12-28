import { test, expect } from "@playwright/test";

test("multi track radar", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.goto("/workspace/radar");
  await expect(page.getByText(/Radar/i)).toBeVisible();
});
