import { test, expect } from "@playwright/test";

const viewports = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

for (const vp of viewports) {
  test(`shell renders at ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp);
    await page.goto("/login");
    await page.getByLabel("Username").fill("owner");
    await page.getByLabel("Password").fill("secret");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/workspace**");
    if (vp.width >= 769) {
      await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
    }
  });
}
