import { test, expect } from "@playwright/test";

test("I01.1 - valid login session", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace/);
  await expect(page.getByText("Workspace ID:")).toBeVisible();
});

test("I01.2 - anonymous data denied", async ({ page }) => {
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});

test("I01.4 - logout revokes token", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});


test("immediate logout after login", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});

test("logout after onboarding", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/workspace**");
  await page.goto("/workspace/onboarding");
  await page.getByLabel("Summary").fill("Engineer");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});
