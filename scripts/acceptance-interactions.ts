import { chromium, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const BASE = "http://localhost:3000";
const EMAIL = "legacy-slice3-e2e@example.test";
const PASSWORD = "Legacy-Slice3-staging-password-42";

async function waitForMessage(page: Page, text: string) {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout: 15000 });
}

async function main() {
  await mkdir("docs/acceptance-screens", { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (error) => console.log(`PAGE ERROR: ${error.message}`));

  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.fill("#stage-identifier", EMAIL);
  await page.fill("#stage-password", PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL("**/workspace", { timeout: 30000 });

  await page.goto(`${BASE}/workspace/evidence`, { waitUntil: "domcontentloaded" });
  await page.locator("#manual-fact-type").selectOption("certification");
  const factLabel = `Browser acceptance ${Date.now()}`;
  await page.locator("#manual-fact-key").fill(factLabel);
  await page.locator("#manual-fact-value").fill("Cloud architecture certification (browser acceptance run)");
  await page.getByRole("button", { name: "Add to profile" }).click();
  await waitForMessage(page, "Added to your profile");
  console.log("PASS manual fact saved through UI");
  await page.screenshot({ path: "docs/acceptance-screens/evidence-manual-fact.png", fullPage: true });

  await page.goto(`${BASE}/workspace/profile`, { waitUntil: "domcontentloaded" });
  await waitForMessage(page, factLabel);
  console.log("PASS manual fact visible on profile");
  await page.screenshot({ path: "docs/acceptance-screens/profile-with-manual-fact.png", fullPage: true });

  await page.goto(`${BASE}/workspace/approvals`, { waitUntil: "domcontentloaded" });
  const note = page.locator(
    'textarea[placeholder="Explain what you decided, or what needs to change"]',
  );
  await note.fill("Please add a measurable outcome before this can be approved.");
  await page.getByRole("button", { name: "Request changes" }).click();
  await waitForMessage(page, "Changes requested for revision");
  console.log("PASS revision-specific request-changes saved through UI");
  await page.screenshot({ path: "docs/acceptance-screens/approvals-request-changes.png", fullPage: true });

  await page.goto(`${BASE}/workspace/records`, { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/workspace", { timeout: 15000 });
  console.log("PASS records route redirects out of the customer workspace");
  await page.screenshot({ path: "docs/acceptance-screens/records-redirect.png", fullPage: true });

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
