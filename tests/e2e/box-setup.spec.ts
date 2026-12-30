import { test, expect, type Page } from "@playwright/test";
import { resetEvidenceData, seedBoxConsent } from "./reset-evidence";

test.describe.configure({ mode: "serial" });
test.beforeEach(() => resetEvidenceData());
test.afterAll(() => resetEvidenceData());

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test("declining Box access stays disconnected and performs no Box write", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/evidence");
  await expect(page.getByText("Not connected")).toBeVisible();
  await expect(page.getByText("Review the access scope before consenting.")).toBeVisible();
  await expect(
    page.getByText(/The Fly Box connector grant can reach files beyond the folder you choose here/),
  ).toBeVisible();
  await expect(page.getByText(/application-level folder allowlist/)).toBeVisible();
  await expect(page.getByText(/Only files you explicitly select are downloaded/)).toBeVisible();
  await expect(page.getByText(/reconnect Box in the connector setup/)).toBeVisible();
  await page.getByRole("checkbox", { name: /I am authorized to connect this Box account/ }).check();
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(
    page.getByText("Box access declined. No Box folders or files were changed."),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText("Not connected")).toBeVisible();
});

test("reloading restores the same approved folder", async ({ page }) => {
  seedBoxConsent();
  await signIn(page);
  await page.goto("/workspace/evidence");
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.getByText(/Approved root: root/)).toBeVisible();
  await page.reload();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.getByText(/Approved root: root/)).toBeVisible();
});
