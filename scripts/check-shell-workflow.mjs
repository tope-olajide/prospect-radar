import { chromium } from "@playwright/test";

const baseUrl = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch();

async function signIn(context) {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await page.getByLabel("Username").fill("demo-owner");
  await page.getByLabel("Password").fill("demo-password-2026");
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await page.waitForURL(/\/workspace\/overview/);
  await page.locator(".fd-overview-hero-copy").waitFor();
  return page;
}

try {
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  const page = await signIn(desktop);

  await page.keyboard.press("Control+K");
  const palette = page.getByRole("dialog", { name: "Search and commands" });
  await palette.waitFor();
  await palette.getByRole("button", { name: /Open Opportunity Radar/ }).click();
  await page.waitForURL(/\/workspace\/radar/);
  await page.locator(".fd-radar-controls").waitFor();

  await page.keyboard.press("Control+K");
  await page.getByRole("dialog", { name: "Search and commands" }).waitFor();
  const searchResponse = page.waitForResponse(
    (response) => response.url().includes("/api/search?q=Demo") && response.status() === 200,
  );
  await page.getByLabel("Search the workspace").fill("Demo");
  await searchResponse;
  await page.locator(".fd-palette-item").first().waitFor();
  const resultCount = await page.locator(".fd-palette-item").count();
  await page.locator(".fd-palette-item").first().click();
  await page.waitForLoadState("networkidle");
  console.log(`PASS: desktop command palette navigated and returned ${resultCount} real search results.`);

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  const mobilePage = await signIn(mobile);
  await mobilePage.getByRole("button", { name: "Open navigation" }).click();
  const drawer = mobilePage.getByRole("dialog", { name: "Navigation" });
  await drawer.waitFor();
  await drawer.getByRole("link", { name: "Evidence Library" }).click();
  await mobilePage.waitForURL(/\/workspace\/evidence/);
  await mobilePage.locator(".fd-evidence-stats").waitFor();
  const overflow = await mobilePage.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  if (overflow) throw new Error("Mobile Evidence page has horizontal overflow.");
  console.log("PASS: mobile drawer navigated to Evidence with no horizontal overflow.");
} finally {
  await browser.close();
}
