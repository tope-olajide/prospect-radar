import { test, expect } from "@playwright/test";
import { resetDiscoveryData } from "./discovery-fixtures";

test("manual scan requires a configured Career discovery source", async ({ page }) => {
  resetDiscoveryData();
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/workspace/**");
  const result = await page.evaluate(async () => {
    const csrf = (await (await fetch("/api/auth/csrf")).json()) as { csrfToken: string };
    const response = await fetch("/api/scans", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
      body: JSON.stringify({}),
    });
    return { status: response.status, body: await response.json() };
  });
  expect(result.status).toBe(422);
  expect(result.body).toMatchObject({ error: { code: "SCAN_SETUP_REQUIRED" } });
});
