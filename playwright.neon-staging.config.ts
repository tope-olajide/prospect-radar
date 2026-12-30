import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.POSTGRES_STAGING_E2E_BASE_URL ?? "http://localhost:3100";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  outputDir: ".playwright-neon-artifacts",
  use: {
    baseURL,
    trace: "off",
  },
  expect: { timeout: 15_000 },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
