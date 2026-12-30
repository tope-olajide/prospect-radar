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

test("onboarding saves facts and independent tracks and restores its state", async ({ page }) => {
  resetOnboardingData();
  await signIn(page);
  await page.goto("/workspace/onboarding");
  await expect(page.getByRole("heading", { name: "Describe your work" })).toBeVisible();

  await page.getByLabel("Fact label").fill("Primary focus");
  await page.getByLabel("Fact value").fill("Developer tooling");
  await page.getByRole("button", { name: "Add fact" }).click();
  await expect(page.getByText(/Fact added/)).toBeVisible();

  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Review every fact" })).toBeVisible();
  await expect(page.getByText("Primary focus")).toBeVisible();
  await page.getByRole("button", { name: "Save and continue" }).click();

  await expect(page.getByRole("heading", { name: "Choose your tracks" })).toBeVisible();

  await page.getByLabel("Target roles").fill("Staff Engineer");
  await page.getByLabel("Minimum compensation").fill("-100");
  await page.getByRole("checkbox", { name: /Activate Career discovery/ }).check();
  await page.getByRole("button", { name: "Save Career" }).click();
  await expect(page.getByText("Use a nonnegative number.")).toBeVisible();
  await page.getByLabel("Minimum compensation").fill("100000");
  await page.getByRole("button", { name: "Save Career" }).click();
  await expect(page.getByText("Career is active and saved.")).toBeVisible();

  await page.getByLabel("Target industries").fill("Fintech");
  await page.getByLabel("Customer types").fill("SaaS");
  await page.getByRole("checkbox", { name: /Activate Client Acquisition discovery/ }).check();
  await page.getByRole("button", { name: "Save Client Acquisition" }).click();
  await expect(page.getByText("Client Acquisition is active and saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Choose your tracks" })).toBeVisible();
  await expect(page.getByLabel("Target roles")).toHaveValue("Staff Engineer");
  await expect(page.getByLabel("Target industries")).toHaveValue("Fintech");

  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Review and finish" })).toBeVisible();
  await expect(page.getByText("Career, Client Acquisition")).toBeVisible();

  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByText(/Your onboarding is complete/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Review and finish" })).toBeVisible();
  await expect(page.getByText(/Your onboarding is complete/)).toBeVisible();

  await page.goto("/workspace/overview");
  await expect(page.getByRole("heading", { name: "Find work that fits the evidence." })).toBeVisible();
  await expect(page.getByText("Confirmed facts")).toBeVisible();
});
