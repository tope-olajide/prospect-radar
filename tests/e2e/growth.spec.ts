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

test("shows evidence-linked skills and the confirmed outcome on Growth and Overview", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/growth");
  await expect(page.getByRole("heading", { name: "Evidence-backed growth" })).toBeVisible();
  const summary = page.getByRole("list", { name: "Growth summary" });
  const outcomeMetric = summary.getByRole("listitem").filter({ hasText: "Confirmed outcomes" });
  await expect(outcomeMetric).toContainText("1");
  await expect(page.locator("#skills strong", { hasText: /^React$/ })).toBeVisible();
  await expect(page.locator("#outcomes").getByRole("link", { name: "Growth React lead" })).toBeVisible();
  await expect(page.locator("#outcomes").getByText("NGN 2,500", { exact: true })).toBeVisible();

  await page.goto("/workspace/overview");
  const progress = page.getByRole("list", { name: "Workspace progress" });
  await expect(progress.getByRole("listitem").filter({ hasText: "Confirmed outcomes" })).toContainText("1");
  await expect(page.getByRole("heading", { name: "Next schedule" })).toBeVisible();
  await expect(page.getByText("0 9 * * *", { exact: false })).toBeVisible();
});

test("shows an empty date range honestly and stays within a narrow screen", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/growth");
  const filters = page.locator("form.filters-row");
  await filters.getByLabel("To").fill("2000-01-02");
  await filters.getByLabel("From").fill("2000-01-01");
  await expect(filters.getByLabel("From")).toHaveValue("2000-01-01");
  await page.getByRole("button", { name: "Apply range" }).click();
  await expect(page.getByText("No reportable evidence in this range")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
