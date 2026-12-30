import { expect, test } from "@playwright/test";

const username = process.env.POSTGRES_STAGE_E2E_USERNAME;
const password = process.env.POSTGRES_STAGE_E2E_PASSWORD;
const enabled =
  process.env.POSTGRES_STAGING_ENABLED === "true" &&
  Boolean(username) &&
  Boolean(password);

test.describe("PostgreSQL staging profile journey", () => {
  test.skip(
    !enabled,
    "Seed a staging schema with the batch 2A E2E script and set POSTGRES_STAGE_E2E_USERNAME/PASSWORD",
  );

  test("owner reviews the imported profile and tracks, then completes staged setup", async ({
    page,
  }) => {
    const providerRequests: string[] = [];
    page.on("request", (request) => {
      const requestUrl = request.url();
      if (
        /generativelanguage\.googleapis\.com|api\.box\.com|api\.openai\.com/i.test(
          requestUrl,
        )
      ) {
        providerRequests.push(requestUrl);
      }
    });

    await page.goto("/stage/login");
    await page.getByLabel("Email or username").fill(username ?? "");
    await page.getByLabel("Password").fill(password ?? "");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/stage/workspace");

    await page.getByRole("link", { name: "Open profile and tracks" }).click();
    await page.waitForURL("**/stage/profile");
    await expect(page.getByRole("heading", { name: "Profile and tracks" })).toBeVisible();
    await expect(page.getByLabel("Display name")).toHaveValue("Legacy E2E Owner");
    await expect(page.getByText("Legacy evidence reference: legacy-e2e-evidence")).toBeVisible();

    const career = page.getByRole("form", { name: "Career track settings" });
    await expect(career.getByLabel("Preferences (JSON)")).toHaveValue(/Platform Engineer/);

    await page.getByLabel("Display name").fill("Legacy E2E Owner Updated");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.locator(".alert-success")).toHaveText("Profile saved.");

    await page.getByRole("button", { name: "Confirm Primary skill" }).click();
    await expect(page.locator(".alert-success")).toHaveText("Fact confirmed.");

    await career.getByRole("checkbox", { name: "Active", exact: true }).check();
    await career
      .getByRole("checkbox", { name: "I confirm that this track should be active", exact: true })
      .check();
    await career
      .getByLabel("Preferences (JSON)")
      .fill(
        JSON.stringify(
          {
            targetRoles: ["Staff Platform Engineer"],
            location: "Remote",
            workMode: "remote",
            exclusions: [],
          },
          null,
          2,
        ),
      );
    await career.getByRole("button", { name: "Save career track" }).click();
    await expect(page.locator(".alert-success")).toHaveText("Career track saved.");

    await page.getByRole("button", { name: "Mark step 2 complete" }).click();
    await expect(page.locator(".alert-success")).toHaveText("Step 2 saved.");
    await page.getByRole("button", { name: "Finish onboarding" }).click();
    await expect(page.locator(".alert-success")).toHaveText("Onboarding completed.");

    await page.reload();
    await expect(page.getByLabel("Display name")).toHaveValue("Legacy E2E Owner Updated");
    const reloadedCareer = page.getByRole("form", { name: "Career track settings" });
    await expect(
      reloadedCareer.getByRole("checkbox", { name: "Active", exact: true }),
    ).toBeChecked();
    await expect(reloadedCareer.getByLabel("Preferences (JSON)")).toHaveValue(
      /Staff Platform Engineer/,
    );
    await expect(page.getByText("Current step: 4 of 4")).toBeVisible();
    await expect(page.getByText("Setup complete", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Mark step/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Finish onboarding" })).toHaveCount(0);

    await page.screenshot({
      path: "screenshots/slice2a-staging-profile-tracks.png",
      fullPage: true,
    });
    expect(providerRequests).toEqual([]);
    expect(await page.content()).not.toContain(password ?? "");
  });
});
