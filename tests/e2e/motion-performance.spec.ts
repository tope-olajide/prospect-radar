import { test, expect, type Page } from "@playwright/test";
import { ensureActiveCareerTrack, resetGrowthData, seedGrowthData } from "./agent-growth-fixtures";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
}

test.beforeEach(() => {
  resetGrowthData();
  ensureActiveCareerTrack();
  seedGrowthData();
});

test("keeps layout shift low after populated screens settle", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const tracker = { value: 0 };
    Object.defineProperty(window, "__cls", { value: tracker });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
        if (!entry.hadRecentInput) tracker.value += entry.value ?? 0;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await signIn(page);
  for (const route of ["/workspace/growth", "/workspace/pipeline", "/workspace/agent"]) {
    await page.goto(route);
    await page.waitForTimeout(800);
    const cls = await page.evaluate(() => (window as unknown as { __cls?: { value: number } }).__cls?.value ?? 0);
    expect(cls).toBeLessThanOrEqual(0.1);
  }
});

test("reduced motion leaves no running decorative animations", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await page.goto("/workspace/growth");
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running")
      .map((animation) => (animation as CSSAnimation).animationName ?? ""),
  );
  expect(running).toEqual([]);
});

test("populated screens stay responsive during navigation", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/pipeline");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const start = Date.now();
  await page.getByRole("link", { name: /Growth/ }).first().click();
  await expect(page.getByRole("heading", { name: "Evidence-backed growth" })).toBeVisible();
  expect(Date.now() - start).toBeLessThan(5_000);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
