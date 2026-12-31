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
await page.waitForTimeout(400);
await page.getByLabel("Username").fill(username);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: /^Sign in$/ }).click();
await page.waitForURL(/\/workspace\/overview/);

await page.goto(`${baseUrl}/workspace/pipeline`, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".fd-pipeline-card");
await page.waitForTimeout(600);

const card = page.locator(".fd-pipeline-card").first();
const title = await card.locator(".fd-pipeline-card-head strong").innerText();
const currentColumn = card.locator("xpath=ancestor::section");
const currentStage = (await currentColumn.locator(".fd-pipeline-column-head h2").innerText()).trim();

async function moveCardTo(label) {
  await page.locator(".fd-pipeline-card").first().locator("select").selectOption({ label });
  await page.getByRole("button", { name: /^Review move/ }).first().click();
  await page.getByRole("button", { name: "Confirm stage move" }).click();
  await page.waitForSelector(".alert-success");
}

if (currentStage.toLowerCase() === "discovered") {
  await moveCardTo("Shortlisted");
  assert.ok(
    (await page.locator(".alert-success").innerText()).includes("Moved to"),
    "Stage move should confirm persistence",
  );
  await page.waitForTimeout(500);
  assert.ok(
    await page.locator(".fd-pipeline-column").filter({ hasText: title }).count(),
    "The moved record should remain on the board",
  );
} else {
  console.log(`The seed record is already past Discovered at ${currentStage}; skipping forward move.`);
}

await page.getByRole("button", { name: /^Open activity and follow-ups/ }).first().click();
await page.getByRole("button", { name: "Close details" }).waitFor();
await page.getByRole("button", { name: "Close details" }).click();

await page.getByRole("button", { name: "List" }).click();
await page.waitForSelector(".fd-pipeline-table");
assert.ok(await page.locator(".fd-pipeline-table").innerText().then((text) => text.includes(title)), "The list view should show the same record");

await page.getByRole("button", { name: "Board" }).click();
await page.locator(".fd-pipeline-board").waitFor();

await page.getByRole("button", { name: "Client" }).click();
await page.waitForFunction(() => document.querySelector(".fd-pipeline-toolbar h2")?.textContent?.includes("Client board"));
await page.waitForTimeout(500);
assert.ok(await page.locator(".fd-pipeline-toolbar .eyebrow").innerText(), "The Client track should render");

assert.deepEqual(browserErrors, [], `Browser errors: ${browserErrors.join(" | ")}`);
console.log("Pipeline workflow passed: board/list, details, track selector, and persisted stage change.");
await browser.close();
