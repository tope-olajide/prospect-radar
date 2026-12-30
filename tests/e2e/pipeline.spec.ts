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

test("confirmed move, cancellation, failed save, due reminder, and reload persistence", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/pipeline");
  await expect(page.getByRole("region", { name: "Career pipeline board" })).toBeVisible();
  const card = page.locator("#pipeline-card-slice-confirm-role");
  await expect(card).toContainText("Ready to Apply");

  await card.getByLabel("Move Ready to Apply to").selectOption("applied");
  await card.getByRole("button", { name: "Review move for Ready to Apply" }).click();
  const dialog = page.getByRole("dialog", { name: "Move Ready to Apply" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("This stage asserts that something happened outside this app");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText("Ready to Apply");
  await expect(page.locator('section[aria-labelledby="stage-ready_for_review"]')).toContainText("Ready to Apply");

  await card.getByRole("button", { name: "Review move for Ready to Apply" }).click();
  await dialog.getByLabel("Confirmation source").fill("Confirmation email from the hiring manager");
  await dialog.getByRole("button", { name: "Confirm stage move" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText(
    "Moved to Applied with confirmation time and source recorded",
  );
  await expect(page.locator('section[aria-labelledby="stage-applied"]')).toContainText("Ready to Apply");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id))
    .toBe("pipeline-card-slice-confirm-role");

  const movedCard = page.locator("#pipeline-card-slice-confirm-role");
  await movedCard.getByLabel("Move Ready to Apply to").selectOption("accepted");
  await movedCard.getByRole("button", { name: "Review move for Ready to Apply" }).click();
  await page
    .getByRole("dialog", { name: "Move Ready to Apply" })
    .getByRole("button", { name: "Confirm stage move" })
    .click();
  await expect(page.locator('p.field-error[role="alert"]')).toContainText("cannot move from applied to accepted");
  await expect(page.locator('section[aria-labelledby="stage-applied"]')).toContainText("Ready to Apply");
  await expect(page.locator('section[aria-labelledby="stage-accepted"]')).not.toContainText("Ready to Apply");

  await page.reload();
  await expect(page.locator('section[aria-labelledby="stage-applied"]')).toContainText("Ready to Apply");
  await page.locator("#pipeline-card-slice-confirm-role").getByRole("button", { name: /Open activity/ }).click();
  await expect(page.getByRole("heading", { name: "Ready to Apply — Applied" })).toBeVisible();
  await page.getByLabel("New contact name").fill("Alex");
  await page.getByLabel("Email (optional)").fill("alex@example.com");
  await page.getByRole("button", { name: "Add contact" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Contact added");
  await page.getByLabel("Contact (optional)").selectOption({ label: "Alex" });
  await page.getByLabel("Follow-up date in your local time").fill("2026-01-01T10:00");
  await page.getByLabel("Reason").fill("Follow up after the confirmed application");
  await page.getByRole("button", { name: "Schedule follow-up" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Follow-up scheduled");
  await expect(page.getByText("Due now · open")).toBeVisible();

  await page.getByLabel("Do not contact Alex").click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("marked do not contact");
  await expect(page.getByLabel("Do not contact Alex")).toBeChecked();
  await expect(page.getByText("Due now · open")).toHaveCount(0);
  await expect(page.getByText(/suppressed/).first()).toBeVisible();
  await page.getByLabel("Do not contact Alex").click();
  await expect(page.getByText("Due now · open")).toHaveCount(0);

  await page.getByLabel("Contact (optional)").selectOption({ label: "General reminder" });
  await page.getByRole("button", { name: "Schedule follow-up" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Follow-up scheduled");
  await page.getByRole("button", { name: "Complete" }).click();
  await expect(page.locator('[aria-live="polite"] [role="status"]')).toContainText("Follow-up completed");

  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Ready to Apply");
  await expect(page.getByRole("table")).toContainText("Applied");
});

test("keyboard-only stage review can cancel without moving the opportunity", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/pipeline");
  const card = page.locator("#pipeline-card-slice-confirm-role");
  await card.getByLabel("Move Ready to Apply to").selectOption("applied");
  const review = card.getByRole("button", { name: "Review move for Ready to Apply" });
  await review.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Move Ready to Apply" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator('section[aria-labelledby="stage-ready_for_review"]')).toContainText("Ready to Apply");
});
