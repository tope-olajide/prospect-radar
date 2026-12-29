import { test, expect } from "@playwright/test";

test("onboarding saves profile and track", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/workspace**");
  const csrfRes = await page.request.get("/api/auth/csrf");
  const csrfToken = (await csrfRes.json()).csrfToken;
  await page.request.post("/api/onboarding/progress", { data: { step: "profile", data: {}, completed: false }, headers: { "X-CSRF-Token": csrfToken, "Origin": "http://localhost:3000" } });
  await page.goto("/workspace/onboarding");
  await page.getByLabel("Summary").fill("Engineer");
  await page.getByLabel("I consent to model processing").check();
  await page.getByRole("button", { name: "Propose facts" }).click();
  await page.getByRole("button", { name: "Confirm" }).first().click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  // activate a track to complete
  await page.getByRole("button", { name: "Activate" }).first().click();
  await page.getByRole("button", { name: "Complete onboarding" }).click();
  await expect(page.getByText("Onboarding complete.")).toBeVisible();
  // refresh restoration
  await page.reload();
  await expect(page.getByText("Onboarding complete.")).toBeVisible();
});
