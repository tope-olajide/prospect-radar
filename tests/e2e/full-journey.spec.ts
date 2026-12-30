import { test, expect, type Page } from "@playwright/test";
import { resetSliceData, seedSliceData } from "./slice-fixtures";
import {
  resetAgentData,
  ensureActiveTracks,
  resetGrowthData,
  startWorkerProcess,
} from "./agent-growth-fixtures";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
}

test.beforeEach(() => {
  resetAgentData();
  resetGrowthData();
  resetSliceData();
  seedSliceData();
  ensureActiveTracks(["career", "client"]);
});

test("connected journey from indexed evidence to confirmed outcome survives a worker restart", async ({ page }) => {
  test.setTimeout(60_000);
  let worker = startWorkerProcess();
  try {
    await signIn(page);

    await page.goto("/workspace/evidence");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("career-brief.txt", { exact: false })).toBeVisible();

    await page.goto("/workspace/pipeline");
    const card = page.locator("#pipeline-card-slice-confirm-role");
    await expect(card).toContainText("Ready to Apply");
    await card.getByRole("button", { name: /Open activity/ }).click();
    await expect(page.getByRole("heading", { name: "Ready to Apply — Ready for review" })).toBeVisible();
    await page.getByRole("combobox", { name: "Outcome", exact: true }).selectOption("won");
    await page.getByLabel("Income amount (optional)").fill("1500");
    await page.getByLabel("Currency").fill("NGN");
    await page.getByLabel("Confirmation note").fill("Signed fixture statement of work");
    await page.getByRole("button", { name: "Record outcome" }).click();
    await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Confirmed outcome recorded");

    await page.goto("/workspace/growth");
    await expect(page.locator("#outcomes").getByRole("link", { name: "Ready to Apply" })).toBeVisible();
    await expect(page.locator("#outcomes").getByText("NGN 1,500", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Ask" }).click();
    const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
    await dialog.getByRole("button", { name: "Build plan" }).click();
    await dialog.getByRole("button", { name: "Approve plan" }).click();
    await expect(dialog.getByText("completed", { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole("link", { name: "View run details" }).click();
    await expect(page.getByText("Checkpoint step-1", { exact: false })).toBeVisible();

    await worker.close();
    worker = startWorkerProcess();
    await page.reload();
    await expect(page.getByText("Checkpoint step-1", { exact: false })).toBeVisible();
    await expect(page.getByText("completed", { exact: true }).first()).toBeVisible();
  } finally {
    await worker.close();
  }
});
