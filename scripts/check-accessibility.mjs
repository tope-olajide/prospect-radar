import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";

const baseUrl = process.argv[2] ?? "http://localhost:3000";
const routes = [
  "/workspace/overview",
  "/workspace/radar",
  "/workspace/pipeline",
  "/workspace/evidence",
  "/workspace/onboarding",
  "/workspace/preparation",
  "/workspace/approvals",
  "/workspace/agent",
  "/workspace/notifications",
  "/workspace/growth",
  "/workspace/settings",
];

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  colorScheme: "dark",
  reducedMotion: "reduce",
});
const page = await context.newPage();

try {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await page.getByLabel("Username").fill("demo-owner");
  await page.getByLabel("Password").fill("demo-password-2026");
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await page.waitForURL(/\/workspace\/overview/);

  const report = [];
  for (const route of routes) {
    await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const meaningful = results.violations
      .filter((violation) => ["critical", "serious"].includes(violation.impact ?? ""))
      .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.length,
        targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")),
      }));
    report.push({ route, violations: meaningful });
    console.log(`${route}: ${meaningful.length ? `${meaningful.length} serious/critical issue(s)` : "no serious/critical issues"}`);
  }

  fs.writeFileSync(
    "screenshots/ui-redesign/axe-report.json",
    JSON.stringify(report, null, 2),
  );
} finally {
  await browser.close();
}
