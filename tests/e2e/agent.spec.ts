import { test, expect, type Page } from "@playwright/test";
import { ensureActiveCareerTrack, resetAgentData, startWorkerProcess } from "./agent-growth-fixtures";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
}

test.beforeEach(() => {
  resetAgentData();
  ensureActiveCareerTrack();
});

test("builds, reviews, and runs an approved plan", async ({ page }) => {
  const worker = startWorkerProcess();
  try {
    await signIn(page);
    await page.getByRole("button", { name: "Ask" }).click();
    const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Build plan" }).click();
    await expect(dialog.getByText("get_profile", { exact: false })).toBeVisible();
    await expect(dialog.getByText("list_opportunities", { exact: false })).toBeVisible();
    await dialog.getByRole("button", { name: "Approve plan" }).click();
    await expect(dialog.getByText(/queued|completed/)).toBeVisible();
    await expect(dialog.getByText("completed", { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole("link", { name: "View run details" }).click();
    await expect(page).toHaveURL(/\/workspace\/agent\?run=/);
    await expect(page.getByRole("heading", { name: "Agent activity" })).toBeVisible();
    await expect(page.getByText("Checkpoint step-1", { exact: false })).toBeVisible();
  } finally {
    await worker.close();
  }
});

test("rejects a plan without executing it", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Ask" }).click();
  const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
  await dialog.getByRole("button", { name: "Build plan" }).click();
  await dialog.getByRole("button", { name: "Reject plan" }).click();
  await expect(dialog.getByText("cancelled", { exact: true })).toBeVisible();
  await expect(dialog.getByText("The owner rejected the plan.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "View run details" })).toHaveCount(0);
});

test("keeps the Ask panel available while navigating", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Ask" }).click();
  const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.goto("/workspace/pipeline");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("dialog", { name: "Ask Prospect Radar" })).toBeVisible();
});
