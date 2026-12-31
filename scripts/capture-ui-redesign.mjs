import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const [phase = "before", baseUrl = "http://localhost:3000"] = process.argv.slice(2);
const username = process.env.PROSPECT_RADAR_CAPTURE_USERNAME ?? "demo-owner";
const password = process.env.PROSPECT_RADAR_CAPTURE_PASSWORD ?? "demo-password-2026";

const routes = [
  ["overview", "/workspace/overview"],
  ["radar", "/workspace/radar"],
  ["opportunity-detail", "opportunity"],
  ["pipeline", "/workspace/pipeline"],
  ["career", "/workspace/career"],
  ["client-acquisition", "/workspace/client"],
  ["projects", "/workspace/projects"],
  ["evidence-library", "/workspace/evidence"],
  ["profile-preferences", "/workspace/onboarding"],
  ["preparation-studio", "/workspace/preparation"],
  ["approvals", "/workspace/approvals"],
  ["agent-activity", "/workspace/agent"],
  ["notifications", "/workspace/notifications"],
  ["insights", "/workspace/growth"],
  ["settings", "/workspace/settings"],
  ["run-receipt", "run"],
];

const outputDir = path.join("screenshots", "ui-redesign", phase);
fs.mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch();
const desktop = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  colorScheme: "dark",
  reducedMotion: "reduce",
});
const page = await desktop.newPage();

await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.getByLabel("Username").fill(username);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: /^Sign in$/ }).click();
await page.waitForURL(/\/workspace\/overview/);

const routeReady = {
  overview: ".fd-overview-hero-copy",
  radar: ".fd-radar-controls",
  "opportunity-detail": ".fd-record",
  pipeline: ".fd-pipeline-toolbar",
  career: ".fd-radar-controls",
  "client-acquisition": ".fd-radar-controls",
  projects: ".fd-radar-controls",
  "evidence-library": ".fd-evidence-stats",
  "profile-preferences": ".fd-profile-wizard",
  "preparation-studio": ".fd-preparation",
  approvals: ".fd-approvals",
  "agent-activity": ".fd-agent",
  notifications: ".fd-notifications",
  insights: ".fd-growth",
  settings: ".fd-settings-page",
  "run-receipt": ".fd-receipt",
};

async function waitForRoute(targetPage, name) {
  const selector = routeReady[name];
  if (selector) {
    await targetPage.waitForSelector(selector, { timeout: 15000 }).catch(() => {});
  }
  await targetPage
    .waitForFunction(
      () => {
        const text = document.body.innerText;
        return (
          !text.includes("Loading persisted results") &&
          !text.includes("Loading Box settings and evidence") &&
          !text.includes("Checking your saved profile")
        );
      },
      undefined,
      { timeout: 15000 },
    )
    .catch(() => {});
  await targetPage.waitForTimeout(450);
}

async function resolveRoute(targetPage, route) {
  if (route === "opportunity") {
    const id = await targetPage.evaluate(async () => {
      const response = await fetch("/api/opportunities?limit=1", { cache: "no-store" });
      const data = await response.json();
      return data?.items?.[0]?.id ?? null;
    });
    return id ? `/workspace/opportunities/${encodeURIComponent(id)}` : "/workspace/radar";
  }
  if (route === "run") {
    const id = await targetPage.evaluate(async () => {
      const response = await fetch("/api/runs", { cache: "no-store" });
      const data = await response.json();
      return data?.scanRuns?.[0]?.id ?? null;
    });
    return id ? `/workspace/runs/${encodeURIComponent(id)}` : "/workspace/agent";
  }
  return route;
}

for (const [name, route] of routes) {
  const target = await resolveRoute(page, route);
  await page.goto(`${baseUrl}${target}`, { waitUntil: "domcontentloaded" });
  await waitForRoute(page, name);
  await page.screenshot({ path: path.join(outputDir, `${name}-1440.png`), fullPage: true });
  console.log(`captured ${name} 1440`);
}

const storage = await desktop.storageState();
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  colorScheme: "dark",
  reducedMotion: "reduce",
  storageState: storage,
});
const mobilePage = await mobile.newPage();
for (const [name, route] of routes) {
  const target = await resolveRoute(mobilePage, route);
  await mobilePage.goto(`${baseUrl}${target}`, { waitUntil: "domcontentloaded" });
  await waitForRoute(mobilePage, name);
  await mobilePage.screenshot({ path: path.join(outputDir, `${name}-390.png`), fullPage: true });
  console.log(`captured ${name} 390`);
}

await browser.close();
