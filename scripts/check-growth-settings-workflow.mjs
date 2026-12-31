import { chromium } from "@playwright/test";

const baseUrl = process.argv[2] ?? "http://localhost:3000";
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

  await page.goto(`${baseUrl}/workspace/growth`, { waitUntil: "domcontentloaded" });
  await page.locator(".fd-growth").waitFor();
  await page.locator(".fd-growth-report").waitFor({ timeout: 30000 });
  const reportResponse = page.waitForResponse(
    (response) => response.url().includes("/api/reports?") && response.status() === 200,
  );
  await page.getByLabel("Track").selectOption("career");
  await page.getByRole("button", { name: "Apply range" }).click();
  await reportResponse;
  await page.waitForTimeout(300);
  await page.getByRole("link", { name: "Review agent activity" }).waitFor();

  await page.goto(`${baseUrl}/workspace/settings`, { waitUntil: "domcontentloaded" });
  await page.locator(".fd-settings-page").waitFor();
  await page.locator(".fd-settings-provider").first().waitFor({ timeout: 30000 });
  const disclosure = page.locator(".fd-provider-config > summary").first();
  await disclosure.click();
  await page.getByRole("button", { name: "Save policy" }).first().waitFor();

  const scheduleResponse = page.waitForResponse(
    (response) => response.url().endsWith("/api/schedules") && response.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "Save schedule" }).click();
  const schedule = await scheduleResponse;
  if (schedule.status() >= 400) throw new Error(`Schedule save failed with ${schedule.status()}.`);

  await page.locator(".fd-settings-notifications").waitFor();
  await page.getByRole("button", { name: "Save preferences" }).waitFor();
  console.log("PASS: Growth filter applied, provider policy expanded, schedule saved, notification form loaded.");
} finally {
  await browser.close();
}
