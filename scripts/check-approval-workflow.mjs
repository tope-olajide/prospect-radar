import { chromium } from "@playwright/test";

const baseUrl = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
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

  await page.goto(`${baseUrl}/workspace/notifications`, { waitUntil: "domcontentloaded" });
  await page.locator(".fd-notifications").waitFor();
  await page.getByRole("tab", { name: /Needs review/ }).click();
  await page.waitForTimeout(250);
  const planNotification = page.getByRole("link", { name: /A plan is waiting for your decision/ }).first();
  if ((await planNotification.count()) === 0) {
    throw new Error("The pending agent plan is missing from the Notification Center.");
  }
  await planNotification.click();
  await page.waitForURL(/\/workspace\/approvals\?run=/);
  await page.locator(".fd-approvals").waitFor();

  await page.getByRole("button", { name: "Approve this action" }).click();
  const dialog = page.getByRole("dialog", { name: "Approve this exact plan?" });
  await dialog.waitFor();
  const decisionResponse = page.waitForResponse(
    (response) => response.url().includes("/api/runs/") && response.url().endsWith("/control"),
  );
  await dialog.getByRole("button", { name: "Approve plan" }).click();
  const response = await decisionResponse;
  if (response.status() !== 200) throw new Error(`Approval endpoint returned ${response.status()}.`);
  const payload = await response.json();
  if (payload?.run?.status === "pending_review") {
    throw new Error("The API did not move the plan out of pending review.");
  }
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("tab", { name: /^Approved/ }).click();
  await page.waitForTimeout(300);

  await page.goto(`${baseUrl}/workspace/notifications`, { waitUntil: "domcontentloaded" });
  await page.locator(".fd-notifications").waitFor();
  const stillPending = await page
    .getByRole("link", { name: /A plan is waiting for your decision/ })
    .count();
  if (stillPending !== 0 && payload?.run?.status !== "pending_review") {
    console.log("INFO: Additional pending plans remain after this approval.");
  }
  console.log(`PASS: notification linked to Approval Center and a real plan moved to ${payload.run.status}.`);
} finally {
  await browser.close();
}
