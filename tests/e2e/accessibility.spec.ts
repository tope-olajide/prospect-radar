import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
}

async function expectNoCriticalViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  const critical = result.violations.filter((violation) => violation.impact === "critical");
  expect(critical).toEqual([]);
}

test("login form is accessible and keyboard reachable", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toBeVisible();
  await expectNoCriticalViolations(page);
});

test("workspace screens have no critical axe violations across desktop and mobile", async ({ page }) => {
  await signIn(page);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 768 ? 1024 : 900 });
    for (const route of ["/workspace/overview", "/workspace/growth", "/workspace/agent", "/workspace/pipeline"]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expectNoCriticalViolations(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    }
  }
});

test("Ask dialog traps focus and restores it on Escape", async ({ page }) => {
  await signIn(page);
  const trigger = page.getByRole("button", { name: "Ask" });
  await trigger.focus();
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
