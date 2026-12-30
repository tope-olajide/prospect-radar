import { expect, test } from "@playwright/test";
import { resetDiscoveryData, seedDiscoveryResults } from "./discovery-fixtures";

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test("overview reflects persisted results and offers the real scan action", async ({ page }) => {
  resetDiscoveryData();
  seedDiscoveryResults();
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Find work that fits the evidence." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Platform Engineer" })).toBeVisible();
  await expect(page.getByText("High", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Career scan" })).toBeEnabled();
  await page.getByRole("button", { name: "Start Career scan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Verify a free-only discovery provider/ })).toBeVisible();
});

test("overview shows honest setup and empty discovery states", async ({ page }) => {
  resetDiscoveryData();
  await signIn(page);
  await expect(page.getByText("Start with a confirmed professional profile")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Career scan" })).toBeDisabled();
  await expect(page.getByText("No opportunities are stored.")).toBeVisible();
});
