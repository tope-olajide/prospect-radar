import { test, expect } from "@playwright/test";

test("agent activity controls", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
  await page.goto("/workspace/agent");
  await expect(page.getByRole("heading", { name: "Agent activity" })).toBeVisible();
});
