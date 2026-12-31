import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const playwrightDataDir = path.resolve(".playwright-data");
fs.mkdirSync(playwrightDataDir, { recursive: true });

const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: externalBaseUrl ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  expect: { timeout: 15_000 },
  webServer: externalBaseUrl
    ? undefined
    : {
        command: "npx tsx scripts/seed-test-owner.ts && npm run dev",
        url: "http://localhost:3000",
        reuseExistingServer: false,
        timeout: 120_000,
        env: { ...process.env, PROSPECT_RADAR_TEST_SEED: "1", PROSPECT_RADAR_DATA_DIR: playwrightDataDir },
      },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
