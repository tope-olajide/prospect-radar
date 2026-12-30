import { defineConfig, devices } from "@playwright/test";

/**
 * Run the env-gated PostgreSQL staging browser journeys against an already
 * running server. Start that server with the matching staging flags and
 * credential variables; this config deliberately does not seed or launch one.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: process.env.PLAYWRIGHT_STAGE_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  expect: { timeout: 15_000 },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
