import { test, expect } from "@playwright/test";

test("unsubscribe page", async ({ page }) => {
  await page.goto("/unsubscribe");
  await expect(page.getByRole("heading", { name: "Unsubscribe" })).toBeVisible();
});
