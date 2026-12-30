import { test, expect, type Page } from "@playwright/test";
import { resetOnboardingData } from "./reset-workspace";

test.describe.configure({ mode: "serial" });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

async function ensureWeCanMoveForward(page: Page) {
  const heading = (await page.locator("#step-heading").textContent()) ?? "";
  if (heading.includes("Describe your work")) {
    await page.getByLabel("Fact label").fill("Motion check");
    await page.getByLabel("Fact value").fill("Keyboard navigation");
    await page.getByRole("button", { name: "Add fact" }).click();
    await expect(page.getByText(/Fact added/)).toBeVisible();
  }
}

test("keyboard navigation moves focus to the new step heading", async ({ page }) => {
  resetOnboardingData();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto("/workspace/onboarding");
  await ensureWeCanMoveForward(page);

  const stepFour = page.getByRole("heading", { name: "Review and finish" });
  const back = page.getByRole("button", { name: "Back" });
  if (await stepFour.isVisible()) {
    await back.focus();
    await page.keyboard.press("Enter");
  } else {
    const forward = page.getByRole("button", { name: "Save and continue" });
    await forward.focus();
    await page.keyboard.press("Enter");
  }

  await expect(page.locator("#step-heading")).toBeFocused();
});

test("step entry is short and reduced-motion mode removes movement without overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await page.goto("/workspace/onboarding");
  await expect(page.locator(".wizard-step")).toBeVisible();

  const timing = await page.locator(".wizard-step").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      animationDuration: Number.parseFloat(style.animationDuration),
      transitionDuration: Number.parseFloat(style.transitionDuration),
    };
  });
  expect(timing.animationDuration).toBeLessThan(0.02);
  expect(timing.transitionDuration).toBeLessThan(0.02);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
