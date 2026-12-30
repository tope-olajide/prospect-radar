import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const enabled = process.env.POSTGRES_STAGE_5_E2E === "1";
const emailSink = process.env.STAGE_AUTH_EMAIL_TEST_DIR;
const PASSWORD = "Slice5-browser-password-77";

type AuthTestEmail = {
  purpose: "verify_email" | "reset_password";
  to: string;
  link: string;
};

async function findEmail(
  to: string,
  purpose: AuthTestEmail["purpose"],
): Promise<AuthTestEmail> {
  if (!emailSink) throw new Error("Stage email sink is not configured");
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    let names: string[] = [];
    try {
      names = await readdir(emailSink);
    } catch {
      names = [];
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(
          await readFile(path.join(emailSink, name), "utf8"),
        ) as Partial<AuthTestEmail>;
        if (parsed.to === to && parsed.purpose === purpose && parsed.link) {
          return parsed as AuthTestEmail;
        }
      } catch {
        // The server may still be writing a file. Retry on the next pass.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No ${purpose} email arrived for ${to}`);
}

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${randomUUID().slice(0, 8)}@example.test`;
}

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/stage/signup");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(
    page.getByRole("heading", { name: "Check your inbox to activate your workspace" }),
  ).toBeVisible();
}

async function verifyFromEmail(page: Page, email: string): Promise<void> {
  const message = await findEmail(email, "verify_email");
  await page.goto(message.link);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
}

async function signIn(page: Page, identifier: string): Promise<void> {
  await page.goto("/stage/login");
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/stage/workspace");
}

async function openProfile(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Open profile and tracks" }).click();
  await page.waitForURL("**/stage/profile");
  await expect(page.getByRole("heading", { name: "Profile and tracks" })).toBeVisible();
}

async function addFact(page: Page, key: string, value: string): Promise<void> {
  await page.getByLabel("Label", { exact: true }).fill(key);
  await page.getByLabel("Value", { exact: true }).fill(value);
  await page.getByRole("button", { name: "Add manual fact" }).click();
  await expect(page.locator("main .alert-success")).toHaveText("Manual fact added.");
}

test.describe("PostgreSQL Slice 5 manual profile and onboarding journey", () => {
  test.skip(
    !enabled || !emailSink,
    "Set POSTGRES_STAGE_5_E2E=1 and STAGE_AUTH_EMAIL_TEST_DIR for the browser journey",
  );

  test("two customers review, reject and resume without provider calls", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const externalRequests: string[] = [];
    const emailA = uniqueEmail("slice5-a");
    const emailB = uniqueEmail("slice5-b");
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();
      for (const page of [pageA, pageB]) {
        page.on("request", (request) => {
          const hostname = new URL(request.url()).hostname;
          if (hostname !== "localhost" && hostname !== "127.0.0.1") {
            externalRequests.push(request.url());
          }
        });
      }

      await signUp(pageA, emailA);
      await verifyFromEmail(pageA, emailA);
      await signIn(pageA, emailA);
      await openProfile(pageA);

      await expect(
        pageA.getByText(/Model-assisted extraction is disabled/),
      ).toBeVisible();
      const factForm = pageA.locator("#facts form");
      await expect(factForm).toBeVisible();

      // Keyboard-only fact entry: focus the label, tab to the value and submit
      // with Enter. No pointer interaction is used for this step.
      await pageA.getByLabel("Label", { exact: true }).focus();
      await pageA.keyboard.type("Primary stack");
      await pageA.keyboard.press("Tab");
      await pageA.keyboard.type("TypeScript");
      await pageA.keyboard.press("Enter");
      await expect(pageA.locator("main .alert-success")).toHaveText("Manual fact added.");
      await expect(pageA.locator("#confirmed-profile")).toContainText("Primary stack");

      const primaryFact = pageA.locator('li[data-fact-key="Primary stack"]');
      await primaryFact.getByRole("button", { name: "Edit Primary stack" }).click();
      await primaryFact.getByLabel("Edit fact value").fill("TypeScript and PostgreSQL");
      await primaryFact.getByRole("button", { name: "Save edit" }).click();
      await expect(pageA.locator("main .alert-success")).toHaveText("Fact edited.");

      await addFact(pageA, "Temporary fact", "Remove this");
      const temporaryFact = pageA.locator('li[data-fact-key="Temporary fact"]');
      await temporaryFact.getByRole("button", { name: "Reject Temporary fact" }).click();
      await expect(pageA.locator("main .alert-success")).toHaveText("Fact rejected.");
      await expect(temporaryFact).toContainText("Status: rejected");
      await expect(pageA.locator("#confirmed-profile")).toContainText(
        "TypeScript and PostgreSQL",
      );
      await expect(pageA.locator("#confirmed-profile")).not.toContainText("Temporary fact");

      await pageA.getByRole("button", { name: "Mark step 1 complete" }).click();
      await expect(pageA.locator("main .alert-success")).toHaveText("Step 1 saved.");
      await pageA.getByRole("button", { name: "Mark step 2 complete" }).click();
      await expect(pageA.locator("main .alert-success")).toHaveText("Step 2 saved.");
      await pageA.getByRole("link", { name: "Workspace settings" }).click();
      await pageA.getByRole("button", { name: "Sign out" }).click();
      await pageA.waitForURL("**/stage/login");

      await signIn(pageA, emailA);
      await openProfile(pageA);
      await expect(pageA.getByText("Current step: 3 of 4")).toBeVisible();
      await expect(pageA.locator("#confirmed-profile")).toContainText(
        "TypeScript and PostgreSQL",
      );
      await expect(pageA.locator('li[data-fact-key="Temporary fact"]')).toContainText(
        "Status: rejected",
      );

      // The second customer signs up independently, sees only their own empty
      // profile, and cannot resume the first customer's step.
      await signUp(pageB, emailB);
      await verifyFromEmail(pageB, emailB);
      await signIn(pageB, emailB);
      await openProfile(pageB);
      await expect(pageB.getByText("Current step: 1 of 4")).toBeVisible();
      await expect(pageB.locator("#confirmed-profile")).not.toContainText("Primary stack");
      await expect(pageB.locator("#facts")).not.toContainText("Temporary fact");
      await expect(pageB.getByText("No profile facts have been imported or added.")).toBeVisible();

      const career = pageA.getByRole("form", { name: "Career track settings" });
      await career.getByLabel("Preferences (JSON)").fill("{");
      await career.getByRole("button", { name: "Save career track" }).click();
      await expect(pageA.locator('main [role="alert"]')).toContainText(
        "Preferences must be valid JSON.",
      );
      await career.getByRole("checkbox", { name: "Active", exact: true }).check();
      await career
        .getByRole("checkbox", { name: "I confirm that this track should be active", exact: true })
        .check();
      await career.getByLabel("Preferences (JSON)").fill(JSON.stringify({ targetRoles: ["Platform Engineer"] }));
      await career.getByRole("button", { name: "Save career track" }).click();
      await expect(pageA.locator("main .alert-success")).toHaveText("Career track saved.");
      await pageA.goto("/stage/workspace");
      await pageA.getByRole("button", { name: "Sign out" }).click();
      await pageA.waitForURL("**/stage/login");
      await signIn(pageA, emailA);
      await openProfile(pageA);
      const careerAfterSignIn = pageA.getByRole("form", { name: "Career track settings" });
      await expect(careerAfterSignIn).toContainText("Currently active.");
      await expect(careerAfterSignIn.getByLabel("Preferences (JSON)")).toHaveValue(
        /Platform Engineer/,
      );
      await pageA.getByRole("button", { name: "Finish onboarding" }).click();
      await expect(pageA.locator("main .alert-success")).toHaveText("Onboarding completed.");
      await pageA.reload();
      await expect(pageA.getByText("Setup complete", { exact: false })).toBeVisible();

      await pageA.setViewportSize({ width: 390, height: 844 });
      await pageA.reload();
      await expect(pageA.getByRole("heading", { name: "Profile and tracks" })).toBeVisible();
      const overflow = await pageA.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      await pageA.emulateMedia({ reducedMotion: "reduce" });
      await pageA.reload();
      const durations = await pageA
        .getByRole("button", { name: "Save profile" })
        .evaluate((element) => getComputedStyle(element).transitionDuration.replace(/s/g, ""));
      for (const duration of durations.split(",")) {
        expect(Number.parseFloat(duration.trim())).toBeLessThanOrEqual(0.01);
      }

      const accessibility = await new AxeBuilder({ page: pageA })
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(accessibility.violations).toEqual([]);

      expect(externalRequests).toEqual([]);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
