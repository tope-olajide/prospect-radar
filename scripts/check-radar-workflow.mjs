import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const baseUrl = process.env.PROSPECT_RADAR_BASE_URL ?? "http://localhost:3000";
const username = process.env.PROSPECT_RADAR_CAPTURE_USERNAME ?? "demo-owner";
const password = process.env.PROSPECT_RADAR_CAPTURE_PASSWORD ?? "demo-password-2026";

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
const page = await context.newPage();
const browserErrors = [];
page.on("pageerror", (error) => browserErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") browserErrors.push(message.text());
});

await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.getByLabel("Username").fill(username);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: /^Sign in$/ }).click();
await page.waitForURL(/\/workspace\/overview/);

await page.goto(`${baseUrl}/workspace/radar`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("tbody tr");
await page.waitForTimeout(1000);

const rows = page.locator("tbody tr");
assert.ok((await rows.count()) > 0, "Radar should render persisted opportunities");
const allCount = Number(await page.getByRole("tab", { name: /All opportunities/ }).locator(".fd-tab-count").innerText());
assert.equal(allCount, await rows.count(), "All tab count should match the visible page of all results");

await page.getByRole("tab", { name: /High priority/ }).click();
await page.waitForTimeout(700);
const highRows = await page.locator("tbody tr").count();
const highCount = Number(await page.getByRole("tab", { name: /High priority/ }).locator(".fd-tab-count").innerText());
assert.equal(highRows, highCount, "High priority tab should return its counted results");

const search = page.getByLabel("Search opportunity titles and organizations");
await search.fill("Platform");
await page.getByRole("button", { name: /^Apply$/ }).click();
await page.waitForTimeout(900);
assert.equal(await page.locator("tbody tr").count(), 1, "Search should narrow the result list");
assert.match(await page.locator("tbody tr").innerText(), /Platform/i, "Search result should match the query");

await page.getByRole("button", { name: "Clear all" }).click();
await page.waitForTimeout(800);
assert.ok((await page.locator("tbody tr").count()) > 0, "Clearing filters should restore results");

const title = (await page.locator(".fd-opportunity-link").first().innerText()).trim();
await page.locator(".fd-opportunity-link").first().click();
await page.waitForURL(/\/workspace\/opportunities\//);
try {
  await page.waitForSelector("h1", { timeout: 12000 });
} catch (error) {
  console.error("Detail page did not render.", page.url(), browserErrors);
  console.error((await page.locator("body").innerText()).slice(0, 1200));
  await page.screenshot({ path: "screenshots/ui-redesign/radar-detail-debug.png", fullPage: true });
  throw error;
}
assert.equal((await page.locator("h1").innerText()).trim(), title, "Detail page should show the selected opportunity");
assert.ok(await page.getByRole("heading", { name: "Why this ranks here" }).isVisible(), "Assessment section should be visible");
assert.ok(await page.getByRole("heading", { name: "Source observations" }).isVisible(), "Evidence section should be visible");
assert.ok((await page.getByRole("link", { name: /Open original source/ }).count()) > 0, "Evidence should link to its source");

const stageBefore = await page.locator(".fd-record-header").innerText();
if (/Saved/.test(stageBefore)) {
  await page.getByRole("button", { name: /^Dismiss$/ }).click();
  await page.waitForSelector(".alert-success");
  assert.match(await page.locator(".fd-record-header").innerText(), /Dismissed/, "Dismiss should persist");
}
await page.getByRole("button", { name: /^Save$/ }).click();
await page.waitForTimeout(700);
assert.match(await page.locator(".fd-record-header").innerText(), /Saved/, "Save should persist");

await page.getByRole("button", { name: "Open in pipeline" }).click();
await page.waitForURL(/\/workspace\/pipeline/);
assert.match(page.url(), /opportunity=/, "Pipeline navigation should retain the opportunity");
await page.getByRole("button", { name: "Close details" }).waitFor({ timeout: 10000 });

await page.goto(`${baseUrl}/workspace/radar`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("tbody tr");
await page.locator(".fd-opportunity-link").first().click();
await page.waitForURL(/\/workspace\/opportunities\//);
await page.getByRole("link", { name: "Prepare response" }).click();
await page.waitForURL(/\/workspace\/preparation/);
assert.match(page.url(), /opportunity=/, "Preparation navigation should retain the opportunity");
const requestedOpportunity = new URL(page.url()).searchParams.get("opportunity");
await page.waitForFunction(
  (expected) => document.querySelector("select")?.value === expected,
  requestedOpportunity,
);

assert.deepEqual(browserErrors, [], `Browser errors: ${browserErrors.join(" | ")}`);
console.log("Radar workflow passed: tabs, search, detail, stage persistence, pipeline and preparation navigation.");
await browser.close();
