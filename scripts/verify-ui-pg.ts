import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

async function main() {
const baseUrl = process.env.UI_E2E_BASE_URL ?? "http://127.0.0.1:3100";
const email = process.env.UI_E2E_EMAIL;
const password = process.env.UI_E2E_PASSWORD;
if (!email || !password) {
  throw new Error("UI_E2E_EMAIL and UI_E2E_PASSWORD are required");
}

const outputDir = path.resolve("artifacts/pg-ui");
await mkdir(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce",
});
const page = await context.newPage();
const issues: string[] = [];

page.on("pageerror", (error) => issues.push(`pageerror: ${error.message}`));
page.on("console", (message) => {
  if (message.type() === "error") issues.push(`console: ${message.text()}`);
});
page.on("response", (response) => {
  if (response.status() >= 400) {
    issues.push(`${response.status()} ${response.request().method()} ${response.url()}`);
  }
});

async function shot(name: string) {
  await page.screenshot({
    path: path.join(outputDir, `${name}.png`),
    fullPage: false,
  });
}

async function visit(pathname: string, name: string) {
  await page.goto(`${baseUrl}${pathname}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  await shot(name);
}

try {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.locator("#stage-identifier").fill(email);
  await page.locator("#stage-password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/workspace", { timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  await shot("01-dashboard");

  await page.goto(`${baseUrl}/workspace/profile`, { waitUntil: "networkidle" });
  await page.locator("#stage-fact-type").selectOption("skill");
  const factKey = `UI smoke skill ${Date.now()}`;
  await page.locator("#stage-fact-key").fill(factKey);
  await page.locator("#stage-fact-value").fill("PostgreSQL analytics and data modeling");
  await page.getByRole("button", { name: "Add manual fact", exact: true }).click();
  await page.getByText("Manual fact added.").waitFor({ timeout: 15_000 });
  await page.getByText(factKey).first().waitFor();
  await page.waitForTimeout(300);
  await shot("02-profile");

  await page.goto(`${baseUrl}/workspace/preparation`, { waitUntil: "networkidle" });
  const opportunity = page.locator(".pg-new-draft-form select").first();
  const opportunityCount = await opportunity.locator("option").count();
  if (opportunityCount === 0) throw new Error("No PostgreSQL opportunity available for preparation");
  await opportunity.selectOption({ index: 0 });
  await page.getByRole("button", { name: "Create draft", exact: true }).click();
  const content = page.locator('[aria-label="Document content"]');
  await content.waitFor({ timeout: 15_000 });
  await content.fill(
    "I help operations teams modernise analytics with a practical warehouse migration plan, clear ownership, and reporting people actually use.",
  );
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved as a new revision.").waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: "Approve document", exact: true }).click();
  await page.getByText("Document approved.").waitFor({ timeout: 15_000 });
  await shot("03-preparation");

  await visit("/workspace/approvals", "04-approvals");
  await visit("/workspace/radar", "05-radar");
  await visit("/workspace/pipeline", "06-pipeline");
  await visit("/workspace/evidence", "07-evidence");
  await visit("/workspace/box", "08-box");
  await visit("/workspace/growth", "09-growth");
  await visit("/workspace/jobs", "10-jobs");
  await visit("/workspace/records", "11-records");
  await visit("/workspace/notifications", "12-notifications");
  await visit("/workspace/settings", "13-settings");

  await page.goto(`${baseUrl}/stage/profile?from=legacy`, {
    waitUntil: "networkidle",
  });
  await page.waitForURL("**/workspace/profile?from=legacy", { timeout: 10_000 });
  await shot("14-legacy-redirect");

  await page.keyboard.press("Control+K");
  await page.waitForTimeout(250);
  await shot("15-command-palette");
  await page.keyboard.press("Escape");

  await page.goto(`${baseUrl}/workspace`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /sign out/i }).last().click();
  await page.waitForURL("**/login", { timeout: 15_000 });

  const report = {
    baseUrl,
    screenshots: 15,
    authRedirectVerified: page.url().endsWith("/login"),
    issues,
  };
  console.log(JSON.stringify(report, null, 2));
  if (issues.length > 0) process.exitCode = 2;
} catch (error) {
  await shot("failure").catch(() => undefined);
  await browser.close();
  throw error;
} finally {
  await context.close();
  await browser.close();
}
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
