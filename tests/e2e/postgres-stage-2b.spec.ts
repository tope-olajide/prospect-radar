import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const username = process.env.POSTGRES_STAGE_2B_E2E_USERNAME;
const password = process.env.POSTGRES_STAGE_2B_E2E_PASSWORD;

async function signIn(page: Page) {
  await page.goto("/stage/login");
  await page.getByLabel("Email or username").fill(username ?? "");
  await page.getByLabel("Password").fill(password ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/stage/workspace");
}

test.describe("PostgreSQL batch 2B imported records journey", () => {
  test.skip(
    !username || !password,
    "Set POSTGRES_STAGE_2B_E2E_USERNAME and POSTGRES_STAGE_2B_E2E_PASSWORD for the batch 2B journey",
  );

  test("shows imported records with providers default-disabled and makes no provider request", async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    page.on("request", (request) => {
      const hostname = new URL(request.url()).hostname;
      if (hostname !== "localhost" && hostname !== "127.0.0.1") {
        externalRequests.push(request.url());
      }
    });

    await signIn(page);
    await expect(page.getByRole("heading", { name: "Workspace settings" })).toBeVisible();
    await page.getByRole("link", { name: "Inspect imported records" }).click();
    await expect(page).toHaveURL(/\/stage\/records$/);
    await expect(page.getByRole("heading", { name: "Imported records" })).toBeVisible();

    await expect(page.getByText("synthetic-2b.pdf")).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Synthetic PostgreSQL engagement", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Synthetic batch 2B evidence item.")).toHaveCount(0);

    const providerPanel = page
      .locator("section.panel")
      .filter({ has: page.getByRole("heading", { name: "Provider policies" }) });
    await expect(providerPanel.getByText("synthetic", { exact: true })).toBeVisible();
    await expect(providerPanel.getByRole("cell", { name: "no", exact: true })).toBeVisible();
    await expect(providerPanel.getByRole("cell", { name: "disabled" })).toBeVisible();

    await expect(page.getByRole("cell", { name: "queued" }).first()).toBeVisible();
    await expect(page.getByText("Synthetic root packet")).toHaveCount(0);

    mkdirSync("screenshots", { recursive: true });
    await page.screenshot({
      path: "screenshots/postgres-2b-imported-records.png",
      fullPage: true,
    });

    expect(externalRequests).toEqual([]);

    await page.getByRole("link", { name: "Workspace settings" }).click();
    await expect(page).toHaveURL(/\/stage\/workspace$/);
    await expect(page.getByRole("link", { name: "Inspect imported records" })).toBeVisible();
  });
});
