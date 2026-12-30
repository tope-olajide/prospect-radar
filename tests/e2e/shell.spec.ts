import { test, expect, type Page } from "@playwright/test";
import { resetOnboardingData } from "./reset-workspace";

test.describe.configure({ mode: "serial" });

const HREFS = [
  "/workspace/overview",
  "/workspace/radar",
  "/workspace/pipeline",
  "/workspace/career",
  "/workspace/client",
  "/workspace/projects",
  "/workspace/evidence",
  "/workspace/preparation",
  "/workspace/agent",
  "/workspace/onboarding",
  "/workspace/settings",
];

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test("desktop shell navigation reaches every destination and marks the active route", async ({ page }) => {
  resetOnboardingData();
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page);

  for (const href of HREFS) {
    await page.locator(`nav a[href="${href}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${href.replaceAll("/", "\\/")}$`));
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(`nav a[href="${href}"]`)).toHaveAttribute("aria-current", "page");
  }
});

test("Ask dialog keeps focus inside and restores it to the trigger", async ({ page }) => {
  resetOnboardingData();
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page);

  const ask = page.getByRole("button", { name: /Ask/ });
  await ask.click();
  const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close dialog" })).toBeFocused();

  await page.keyboard.press("Tab");
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(ask).toBeFocused();
});

test("shell fits at 768 and 390 widths and the mobile drawer can be dismissed", async ({ page }) => {
  resetOnboardingData();
  await page.setViewportSize({ width: 768, height: 1024 });
  await signIn(page);
  await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/workspace/overview");
  await page.getByRole("button", { name: "Open navigation" }).click();
  const drawer = page.getByRole("dialog", { name: "Navigation" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: "Radar", exact: true }).click();
  await expect(page).toHaveURL(/\/workspace\/radar$/);
  await expect(drawer).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("mobile drawer closes with Escape", async ({ page }) => {
  resetOnboardingData();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeHidden();
});
