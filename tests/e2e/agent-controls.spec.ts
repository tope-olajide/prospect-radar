import { test, expect, type Page } from "@playwright/test";
import {
  ensureActiveCareerTrack,
  resetAgentData,
  seedHeldQueuedAgentRun,
} from "./agent-growth-fixtures";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
}

async function openQueuedRun(page: Page): Promise<string> {
  const runId = seedHeldQueuedAgentRun();
  await page.goto(`/workspace/agent?run=${runId}`);
  await expect(page.getByRole("heading", { name: "Selected run" })).toBeVisible();
  await expect(page.getByText("queued", { exact: true }).first()).toBeVisible();
  return runId;
}

test.beforeEach(() => {
  resetAgentData();
  ensureActiveCareerTrack();
});

test("pauses and cancels a durable run", async ({ page }) => {
  await signIn(page);
  await openQueuedRun(page);
  await page.getByRole("button", { name: "Pause run" }).click();
  await expect(page.getByText("paused", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(page.getByText("cancelled", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("cancelled", { exact: true }).first()).toBeVisible();
});

test("resumes a paused run into execution", async ({ page }) => {
  await signIn(page);
  await openQueuedRun(page);
  await page.getByRole("button", { name: "Pause run" }).click();
  await expect(page.getByText("paused", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Resume run" }).click();
  await expect(page.getByText("paused", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/queued|running|completed/).first()).toBeVisible();
});

test("returns not found for a foreign run id and fits a narrow screen", async ({ page }) => {
  await signIn(page);
  await openQueuedRun(page);
  const foreign = await page.request.get("/api/runs/not-this-run");
  expect(foreign.status()).toBe(404);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Selected run" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
