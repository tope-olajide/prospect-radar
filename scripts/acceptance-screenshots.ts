import { chromium } from "@playwright/test";
import { Client } from "pg";
import { mkdir } from "node:fs/promises";

const BASE = "http://localhost:3000";

async function main() {
  await mkdir("docs/acceptance-screens", { recursive: true });
  const db = new Client({
    connectionString: "postgresql://postgres@127.0.0.1:55432/pr_e2e_acceptance",
  });
  await db.connect();
  const opportunity = await db.query(
    "SELECT id FROM opportunities WHERE workspace_id = (SELECT id FROM workspaces LIMIT 1) ORDER BY created_at LIMIT 1",
  );
  await db.end();
  const opportunityId = String(opportunity.rows[0]?.id ?? "");

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (error) => console.log(`PAGE ERROR: ${error.message}`));
  page.on("response", (response) => {
    if (response.url().includes("/api/auth/login")) {
      console.log(`Login response ${response.status()}`);
    }
  });

  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  console.log("Login page loaded");
  await page.fill("#stage-identifier", "legacy-slice3-e2e@example.test");
  await page.fill("#stage-password", "Legacy-Slice3-staging-password-42");
  await page.click('button[type="submit"]');
  await page.waitForURL("**/workspace", { timeout: 30000 });
  console.log("Logged in");
  await page.waitForTimeout(1000);

  const routes: Array<[string, string]> = [
    ["overview", "/workspace"],
    ["radar", "/workspace/radar"],
    ["pipeline", "/workspace/pipeline"],
    ["preparation", `/workspace/preparation?opportunity=${opportunityId}`],
    ["approvals", "/workspace/approvals"],
    ["evidence", "/workspace/evidence"],
    ["notifications", "/workspace/notifications"],
    ["profile", "/workspace/profile"],
    ["box", "/workspace/box"],
    ["jobs", "/workspace/jobs"],
  ];

  for (const [name, path] of routes) {
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `docs/acceptance-screens/${name}.png`,
      fullPage: true,
    });
    console.log(`Captured ${name}`);
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
