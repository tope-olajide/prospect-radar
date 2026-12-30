import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.APP_URL ?? "https://prospect-radar-bkwpp.sprites.app";
const username = process.env.DEMO_USERNAME ?? "demo-owner";
const password = process.env.DEMO_PASSWORD;
const driver = process.env.DEMO_RUN_ID ?? "f252f144-4a3b-47cb-91cc-6ba4fe25cc66";
if (!password) throw new Error("Set DEMO_PASSWORD before recording.");

const root = process.cwd();
const videoDir = path.join(root, "videos", "hackmas-demo");
const target = path.join(root, "videos", "prospect-radar-hackmas-demo.webm");
await mkdir(videoDir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
const pause = (ms) => page.waitForTimeout(ms);

async function caption(title, detail, ms = 4200) {
  await page.evaluate(
    ({ title, detail }) => {
      let node = document.getElementById("__pr_demo_caption");
      if (!node) {
        node = document.createElement("div");
        node.id = "__pr_demo_caption";
        node.style.cssText =
          "position:fixed;left:24px;right:24px;bottom:24px;z-index:2147483647;padding:16px 20px;border:1px solid rgba(255,255,255,.24);border-radius:14px;background:rgba(12,18,27,.93);color:#fff;font:16px/1.35 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35);pointer-events:none";
        document.body.appendChild(node);
      }
      node.replaceChildren();
      const heading = document.createElement("strong");
      heading.textContent = title;
      heading.style.cssText = "display:block;font-size:18px;margin-bottom:4px";
      const body = document.createElement("span");
      body.textContent = detail;
      node.append(heading, body);
    },
    { title, detail },
  );
  await pause(ms);
}

async function clearCaption() {
  await page.evaluate(() => document.getElementById("__pr_demo_caption")?.remove());
}

async function fullCard(kicker, title, detail, ms = 3800) {
  await page.evaluate(
    ({ kicker, title, detail }) => {
      const node = document.createElement("div");
      node.id = "__pr_demo_full";
      node.style.cssText =
        "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:64px;background:radial-gradient(circle at 20% 15%,#123e59,#071622 64%);color:#fff;font-family:system-ui,sans-serif";
      const k = document.createElement("p");
      k.textContent = kicker;
      k.style.cssText = "letter-spacing:.24em;text-transform:uppercase;font-size:16px;opacity:.75;margin:0 0 18px";
      const h = document.createElement("h1");
      h.textContent = title;
      h.style.cssText = "font-size:58px;line-height:1.03;margin:0 0 24px;max-width:880px";
      const p = document.createElement("p");
      p.textContent = detail;
      p.style.cssText = "font-size:23px;line-height:1.45;margin:0;max-width:760px;opacity:.9";
      node.append(k, h, p);
      document.body.appendChild(node);
    },
    { kicker, title, detail },
  );
  await pause(ms);
  await page.evaluate(() => document.getElementById("__pr_demo_full")?.remove());
}

await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
await fullCard(
  "Fly.io Hack-mas 2026 · Box partner",
  "Prospect Radar",
  "An opportunity agent on one Fly Sprite. Live search, Box-backed output, and a trace you can inspect.",
  4200,
);

await caption("One Sprite. One database. One embedded worker.", "Prospect Radar turns approved profile preferences into sourced opportunities and reviewable drafts.", 3600);
await page.getByLabel("Username").fill(username);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL("**/workspace/**");
await page.waitForSelector("text=System readiness");

await caption("Live readiness, not environment guesswork", "The app proves its Sprite runtime, writable durable storage, embedded worker, and connector state from the current deployment.", 5200);
await page.locator("text=System readiness").scrollIntoViewIfNeeded();
await pause(1500);

await caption("Required connectors are connected", "Box and Tavily are live. Gemini and GitHub stay honestly labelled as optional and unconnected.", 5200);
await page.getByText("Connectors", { exact: true }).scrollIntoViewIfNeeded();
await pause(1400);

await page.goto(`${baseUrl}/workspace/runs/${driver}`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Provider contributions");
await caption("Every result has a receipt", "A live Tavily search saved five opportunities. The trace links the provider outcome to public sources and the draft.", 6000);
await page.locator("text=Provider contributions").scrollIntoViewIfNeeded();
await pause(1200);

await caption("Human approval remains explicit", "A manually authored cover letter was revised, approved, then reconciled to a real Box file and version without duplicating the upload.", 6200);
await page.locator("text=Human approvals").scrollIntoViewIfNeeded();
await pause(1000);
await page.evaluate(() => window.scrollBy(0, -150));
await pause(1800);

await page.goto(`${baseUrl}/workspace/overview`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Latest scheduled discovery");
await caption("The latest scheduled discovery is visible", "A weekday 06:00 Africa/Lagos automation wakes the Sprite, drains the same durable queue, and keeps one daily idempotency key.", 5600);
await page.getByText("Latest scheduled discovery", { exact: true }).scrollIntoViewIfNeeded();
await pause(1600);

await page.goto(`${baseUrl}/workspace/radar`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Radar");
await page.waitForSelector("article");
await page.locator("article").first().scrollIntoViewIfNeeded();
await caption("The results are persisted, not fixture theatre", "Real searches leave real rows: title, source, score, stage, and a link back to the receipt.", 4600);
await pause(1000);

await clearCaption();
await fullCard(
  "Prospect Radar",
  "Find work that fits the evidence.",
  "Code: github.com/tope-olajide/prospect-radar · Live: prospect-radar-bkwpp.sprites.app",
  4200,
);

const video = page.video();
await context.close();
await browser.close();
if (!video) throw new Error("Playwright did not create a video.");
const recorded = await video.path();
await copyFile(recorded, target);
console.log(`Demo video saved to ${target}`);
