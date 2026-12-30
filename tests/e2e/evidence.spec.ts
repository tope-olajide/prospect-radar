import { test, expect, type Page } from "@playwright/test";
import { resetEvidenceData, seedEvidence } from "./reset-evidence";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  resetEvidenceData();
  seedEvidence();
});
test.afterAll(() => {
  resetEvidenceData();
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test("owner reviews a source-linked fact, searches evidence, and removes it without changing Box", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/workspace/evidence");

  await expect(
    page.getByRole("heading", {
      name: "Authorize sources. Confirm facts. Keep the originals untouched.",
    }),
  ).toBeVisible();
  await expect(page.getByText("Review the access scope before consenting.")).toBeVisible();
  await expect(page.getByText("Company brief.txt")).toBeVisible();

  const source = page.getByRole("link", { name: "Source", exact: true });
  await expect(source).toHaveAttribute("href", "https://app.box.com/file/e2e-box-file");

  await expect(page.getByText("Company founded")).toBeVisible();
  await expect(page.getByText("2019", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Fact confirmed against its cited source version.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("Company founded")).toHaveCount(0);

  await page.getByLabel("Search evidence").fill("Lagos");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText(/1 result for/)).toBeVisible();
  await expect(page.getByText(/founded in 2019 in Lagos/)).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(
    page.getByText("Evidence removed from Prospect Radar. Box itself was not changed."),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Company brief.txt")).toHaveCount(0);
  await expect(page.getByText("evidence removed", { exact: true })).toBeVisible();
});
