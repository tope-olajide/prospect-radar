import { expect, test } from "@playwright/test";
import { resetDiscoveryData, seedMultiTrackResults } from "./discovery-fixtures";

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test.beforeEach(() => {
  resetDiscoveryData();
  seedMultiTrackResults();
});

test("shows one opportunity in more than one track with each track's own assessment", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/client");
  await expect(page.getByRole("heading", { name: "Source-backed Client Acquisition opportunities" })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: "Retail brand refresh" })).toContainText("Score 65");
  await page.goto("/workspace/radar");
  await expect(page.getByRole("heading", { name: "Source-backed Career opportunities" })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: "Platform Engineer" })).toContainText("Score 84");
  await page.goto("/workspace/client");
  await expect(page.getByRole("article").filter({ hasText: "Platform Engineer" })).toContainText("Score 58");
  const career = (await (await page.request.get("/api/opportunities?type=career")).json()) as {
    items: Array<{ id: string }>;
  };
  const client = (await (await page.request.get("/api/opportunities?type=client")).json()) as {
    items: Array<{ id: string }>;
  };
  expect(career.items.filter((item) => item.id === "multi-overlap")).toHaveLength(1);
  expect(client.items.filter((item) => item.id === "multi-overlap")).toHaveLength(1);
});

test("shows business evidence and published project terms", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/client");
  const client = page.getByRole("article").filter({ hasText: "Retail brand refresh" });
  await client.getByRole("button", { name: "View evidence" }).click();
  await expect(page.getByText("Direct published request", { exact: true })).toBeVisible();
  await expect(page.getByText("Public contact: Ada Obi Procurement Lead")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open evidence" }).first()).toHaveAttribute(
    "href",
    "https://business.example/signals/refresh",
  );

  await page.goto("/workspace/projects");
  await expect(page.getByRole("heading", { name: "Source-backed Projects opportunities" })).toBeVisible();
  const project = page.getByRole("article").filter({ hasText: "Brand identity for product launch" });
  await project.getByRole("button", { name: "View evidence" }).click();
  await expect(page.getByRole("heading", { name: "Published project details" })).toBeVisible();
  await expect(page.getByText("Logo suite · Brand guidelines · Launch assets")).toBeVisible();
  await expect(page.getByText("Submit a proposal through the published form.")).toBeVisible();
  await expect(page.getByText("Deadline:", { exact: false })).toBeVisible();
});

test("preserves filters in the URL and shows an honest empty result", async ({ page }) => {
  await signIn(page);
  await page.goto("/workspace/radar");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByLabel("Priority").selectOption("High");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/\/workspace\/radar\?priority=High$/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByLabel("Priority").selectOption("");
  await page.getByLabel("Search").fill("no such opportunity");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/q=no\+such\+opportunity/);
  await expect(page.getByText("No matching opportunities")).toBeVisible();
});

test("opens evidence with the keyboard on a phone viewport and honors reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto("/workspace/client");
  const button = page.getByRole("article").filter({ hasText: "Retail brand refresh" }).getByRole("button", { name: "View evidence" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Business signal" })).toBeVisible();
  const panel = page.locator(".selection-reveal");
  await expect(panel).toBeVisible();
  const animationMs = await panel.evaluate((element) => Number.parseFloat(getComputedStyle(element).animationDuration));
  expect(animationMs).toBeLessThanOrEqual(0.001);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});
