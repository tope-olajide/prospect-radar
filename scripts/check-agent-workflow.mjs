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

  await page.goto(`${baseUrl}/workspace/agent`, { waitUntil: "networkidle" });
  await page.locator(".fd-agent").waitFor();
  await page.getByRole("heading", { name: "Plans first. Actions after approval." }).waitFor();

  await page.getByRole("button", { name: /Ask Radar/i }).click();
  const dialog = page.getByRole("dialog", { name: "Ask Prospect Radar" });
  await dialog.waitFor();
  await dialog.getByLabel("Optional instruction").fill(
    `Verify real plan persistence ${new Date().toISOString().slice(0, 16)}`,
  );
  await dialog.getByRole("button", { name: "Build plan" }).click();
  await dialog.getByText("pending review", { exact: true }).waitFor({ timeout: 30000 });
  await dialog.getByRole("button", { name: "Approve plan" }).waitFor();

  await page.screenshot({ path: "screenshots/ui-redesign/step10-ask-plan-1440.png", fullPage: false });
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".fd-agent").waitFor();
  await page.getByRole("list", { name: "Agent runs" }).waitFor();
  const runCount = await page.getByRole("list", { name: "Agent runs" }).getByRole("listitem").count();
  if (runCount < 1) throw new Error("No persisted agent run appeared after reload.");

  await page.screenshot({ path: "screenshots/ui-redesign/step10-agent-run-1440.png", fullPage: true });
  console.log(`PASS: Ask Radar created a real pending-review plan and Agent Activity showed ${runCount} persisted run(s).`);
} finally {
  await browser.close();
}
