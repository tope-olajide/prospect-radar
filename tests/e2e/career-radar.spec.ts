import { expect, test } from "@playwright/test";
import { resetDiscoveryData, seedDiscoveryResults, seedFailedScan } from "./discovery-fixtures";

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test("Radar shows persisted evidence, saves a result, and filters stages", async ({ page }) => {
  resetDiscoveryData();
  seedDiscoveryResults();
  await signIn(page);
  await page.goto("/workspace/radar");
  await expect(page.getByRole("heading", { name: "Source-backed Career opportunities" })).toBeVisible();
  const platform = page.getByRole("article").filter({ hasText: "Platform Engineer" });
  await expect(platform.getByText("High")).toBeVisible();
  await platform.getByRole("button", { name: "View evidence" }).click();
  await expect(page.getByText("Published on the company board.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open original source" })).toHaveAttribute(
    "href",
    "https://jobs.example/platform",
  );
  await page.getByRole("button", { name: "Close" }).click();
  await platform.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "marked saved" })).toBeVisible();
  await page.getByLabel("Status").selectOption("saved");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article").getByText("Platform Engineer")).toBeVisible();
});

test("Radar shows a persisted failed scan and fits a phone viewport with reduced motion", async ({ page }) => {
  resetDiscoveryData();
  seedFailedScan();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto("/workspace/radar");
  await expect(page.getByRole("alert").filter({ hasText: "The provider did not respond in time." })).toBeVisible();
  await expect(page.getByRole("img", { name: /Scan failed/ })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});

test("Radar is honest when no scan can start", async ({ page }) => {
  resetDiscoveryData();
  await signIn(page);
  await page.goto("/workspace/radar");
  await expect(page.getByText("No scan has run yet")).toBeVisible();
  await page.getByRole("button", { name: "Start Career scan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Activate a Career track/ })).toBeVisible();
});
