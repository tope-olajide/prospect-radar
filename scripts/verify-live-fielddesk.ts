import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

async function main() {
  const baseUrl = process.env.UI_E2E_BASE_URL;
  const email = process.env.UI_E2E_EMAIL;
  const password = process.env.UI_E2E_PASSWORD;
  if (!baseUrl || !email || !password) {
    throw new Error("Set UI_E2E_BASE_URL, UI_E2E_EMAIL and UI_E2E_PASSWORD.");
  }

  const outputDir = "artifacts/prod-ui";
  mkdirSync(outputDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const issues: string[] = [];

  page.on("pageerror", (error) => issues.push(`pageerror at ${page.url()}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(`console at ${page.url()}: ${message.text()}`);
  });

  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("Email or username").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/workspace", { timeout: 20_000 });
  await page.getByText("Your desk, at a glance").waitFor({ timeout: 15_000 });

  const routes: Array<[string, string]> = [
    ["/workspace", "01-overview"],
    ["/workspace/radar", "02-radar"],
    ["/workspace/pipeline", "03-pipeline"],
    ["/workspace/profile", "04-profile"],
    ["/workspace/evidence", "05-evidence"],
    ["/workspace/preparation", "06-preparation"],
    ["/workspace/approvals", "07-approvals"],
    ["/workspace/growth", "08-growth"],
    ["/workspace/jobs", "09-jobs"],
    ["/workspace/records", "10-records"],
    ["/workspace/box", "11-box"],
    ["/workspace/notifications", "12-notifications"],
    ["/workspace/settings", "13-settings"],
  ];

  for (const [route, name] of routes) {
    const response = await page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" });
    if (!response || response.status() >= 400) {
      issues.push(`GET ${route} -> ${response?.status() ?? "no response"}`);
    }
    if (route === "/workspace/settings") {
      await page.getByRole("heading", { name: "Automatically available" }).waitFor();
      await page.getByRole("heading", { name: "Connect your own account" }).waitFor();
      await page.getByText("No customer keys needed").waitFor();
    }
    await page.screenshot({ path: `${outputDir}/${name}.png`, fullPage: true });
  }

  await page.goto(`${baseUrl}/stage/profile?from=live`, { waitUntil: "networkidle" });
  await page.waitForURL("**/workspace/profile?from=live", { timeout: 10_000 });
  await page.screenshot({ path: `${outputDir}/14-legacy-redirect.png`, fullPage: true });

  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").waitFor({ timeout: 10_000 });
  await page.screenshot({ path: `${outputDir}/15-command-palette.png`, fullPage: true });
  await page.keyboard.press("Escape");

  await page.goto(`${baseUrl}/workspace`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /sign out/i }).last().click();
  await page.waitForURL("**/login", { timeout: 15_000 });

  await browser.close();
  console.log(
    JSON.stringify(
      {
        baseUrl,
        screenshots: routes.length + 2,
        authRedirectVerified: true,
        issues,
      },
      null,
      2,
    ),
  );
  if (issues.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
