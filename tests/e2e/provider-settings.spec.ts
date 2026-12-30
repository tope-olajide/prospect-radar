import { expect, test } from "@playwright/test";
import { resetDiscoveryData } from "./discovery-fixtures";

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
}

test("provider settings require free-only verification and save budgets", async ({ page }) => {
  resetDiscoveryData();
  await signIn(page);
  await page.goto("/workspace/settings");
  await expect(page.getByRole("heading", { name: "Discovery providers and budgets" })).toBeVisible();
  const exa = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: "Exa", exact: true }),
  });
  await expect(exa.getByText("Not enabled")).toBeVisible();
  const enable = exa.getByRole("checkbox", { name: "Enable for unattended scans" });
  await expect(enable).toBeDisabled();
  await exa.getByRole("checkbox", { name: /I verified this provider/ }).check();
  await expect(enable).toBeEnabled();
  await enable.check();
  await exa.getByLabel(/Free request allowance/).fill("40");
  await exa.getByLabel(/Maximum requests/).fill("2");
  await exa.getByRole("button", { name: "Save policy" }).click();
  await expect(exa.getByText("Ready")).toBeVisible();
  await expect(exa.getByText(/request: 0 \/ 40 used this month/)).toBeVisible();
  await page.reload();
  await expect(exa.getByText("Ready")).toBeVisible();
  await expect(exa.getByLabel(/Free request allowance/)).toHaveValue("40");
});

test("provider policy rejects negative limits", async ({ page }) => {
  resetDiscoveryData();
  await signIn(page);
  await page.goto("/workspace/settings");
  const result = await page.evaluate(async () => {
    const csrf = (await (await fetch("/api/auth/csrf")).json()) as { csrfToken: string };
    const response = await fetch("/api/integrations/exa/policy", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
      body: JSON.stringify({ enabled: false, verified: true, freeOnly: true, limits: { request: { allowance: -1 } } }),
    });
    return { status: response.status, body: await response.json() };
  });
  expect(result.status).toBe(422);
  expect(result.body).toMatchObject({ error: { code: "INVALID_INPUT" } });
});

test("provider policy rejects paid overages for an authenticated owner", async ({ page }) => {
  resetDiscoveryData();
  await signIn(page);
  await page.goto("/workspace/settings");
  const result = await page.evaluate(async () => {
    const csrf = (await (await fetch("/api/auth/csrf")).json()) as { csrfToken: string };
    const response = await fetch("/api/integrations/exa/policy", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
      body: JSON.stringify({ enabled: true, verified: true, freeOnly: false }),
    });
    return { status: response.status, body: await response.json() };
  });
  expect(result.status).toBe(422);
  expect(result.body).toMatchObject({ error: { code: "PAID_NOT_SUPPORTED" } });
});
