import { expect, test, type Page } from "@playwright/test";
import { resetSliceData, seedSliceData } from "./slice-fixtures";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test.beforeEach(() => {
  resetSliceData();
  seedSliceData();
});

test("owner prepares evidence, edits a revision, reviews it, and exports only the approved text", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/preparation");
  await page.getByLabel("Opportunity").selectOption({ label: "Platform Engineer — career" });
  await page.getByRole("button", { name: "Prepare evidence packet" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText(
    "Evidence packet version 1 prepared",
  );
  await expect(page.getByRole("button", { name: /Version 1 · 1 evidence claims/ })).toBeVisible();
  await expect(page.getByText("React experience")).toBeVisible();
  await expect(page.getByText(/Unsupported requirements/)).toBeVisible();

  await page.getByRole("button", { name: "Create editable manual draft" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText(
    "Editable source-based draft created",
  );
  const editor = page.getByLabel("Document text");
  await expect(editor).toContainText("Confirmed source material");
  await editor.fill("Edited, owner-reviewed draft text with no unsupported claims.");
  await page.getByRole("button", { name: "Save as revision 2" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Saved revision 2");
  await page.getByRole("button", { name: "Mark revision 2 reviewed" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("marked reviewed");
  await page.getByRole("button", { name: "Approve revision 2 for export:txt" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Approved");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export approved TXT" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("prospect-radar-resume-r2.txt");
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText(
    "No application or outreach was submitted",
  );
  await expect(page.getByText("No Box folder is authorized")).toBeVisible();

  await page.reload();
  await page.getByLabel("Opportunity").selectOption({ label: "Platform Engineer — career" });
  const openRevision = page.getByRole("button", { name: /Open Resume revision 2/ });
  await expect(openRevision).toBeEnabled();
  await openRevision.click();
  await expect(page.getByLabel("Document text")).toHaveValue(
    "Edited, owner-reviewed draft text with no unsupported claims.",
  );
  await page.getByText("Approval and revision history").click();
  await expect(page.getByText(/Approved revision 2/)).toBeVisible();
});

test("keyboard users can create a packet without a pointer", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/preparation");
  await page.getByLabel("Opportunity").focus();
  await page.getByLabel("Opportunity").selectOption({ label: "Platform Engineer — career" });
  const prepare = page.getByRole("button", { name: "Prepare evidence packet" });
  await expect(prepare).toBeEnabled();
  await prepare.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText(
    "Evidence packet version 1 prepared",
  );
  await expect(page.getByRole("button", { name: "Create editable manual draft" })).toBeVisible();
});
