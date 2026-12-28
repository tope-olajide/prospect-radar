import { test, expect } from "@playwright/test";

test("unsubscribe page", async ({ page }) => {
  await page.goto("/unsubscribe");
  await expect(page.getByText("Unsubscribe")).toBeVisible();
});
