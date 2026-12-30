import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const target = path.resolve("videos/prospect-radar-hackmas-demo.webm");
readFile(target);
const outDir = path.resolve("videos/demo-frames");
await mkdir(outDir, { recursive: true });
const preview = path.join(outDir, "preview.html");
await writeFile(
  preview,
  `<!doctype html><style>html,body{margin:0;background:#000}video{display:block;width:1280px;height:720px}</style><video id="v" muted src="../prospect-radar-hackmas-demo.webm"></video>`,
);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(pathToFileURL(preview).href);
await page.waitForFunction(() => document.getElementById("v").readyState >= 1, null, { timeout: 60000 });
const duration = await page.evaluate(() => document.getElementById("v").duration);
console.log(`duration=${duration.toFixed(1)}s`);
const times = [2, 50, 52, 54];
for (const [index, time] of times.entries()) {
  await page.evaluate(async (value) => {
    const video = document.getElementById("v");
    await new Promise((resolve) => {
      video.addEventListener("seeked", resolve, { once: true });
      video.currentTime = value;
    });
  }, time);
  await page.waitForTimeout(400);
  const file = path.join(outDir, `frame-${index + 1}-${Math.round(time)}s.png`);
  await page.locator("video").screenshot({ path: file });
  console.log(file);
}
await browser.close();
