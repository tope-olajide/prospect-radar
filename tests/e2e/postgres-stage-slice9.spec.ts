import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const enabled = process.env.POSTGRES_STAGE_SLICE9_E2E === "1";
const emailSink = process.env.STAGE_AUTH_EMAIL_TEST_DIR;
const notificationSink =
  process.env.POSTGRES_STAGING_NOTIFICATION_TEST_DIR ?? emailSink;
const PASSWORD = "Slice9-notify-browser-password-99";

type AuthTestEmail = {
  purpose: "verify_email" | "reset_password";
  to: string;
  link: string;
};

type NotificationTestEmail = {
  purpose: "notification";
  deliveryMode: "mocked" | "live";
  kind: "verification" | "alert" | "digest" | "test";
  to: string;
  text: string;
  html: string;
  providerMessageId: string;
  createdAt: string;
};

async function pollSink<T>(
  directory: string,
  predicate: (entry: Record<string, unknown>) => boolean,
  label: string,
): Promise<T> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    let names: string[] = [];
    try {
      names = await readdir(directory);
    } catch {
      names = [];
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(
          await readFile(path.join(directory, name), "utf8"),
        ) as Record<string, unknown>;
        if (predicate(parsed)) return parsed as T;
      } catch {
        // The server may still be writing the file.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No ${label} arrived`);
}

async function findAuthEmail(to: string, purpose: AuthTestEmail["purpose"]) {
  return pollSink<AuthTestEmail>(
    emailSink!,
    (entry) =>
      entry.to === to && entry.purpose === purpose && typeof entry.link === "string",
    `${purpose} email for ${to}`,
  );
}

async function findNotificationEmail(
  to: string,
  kind: NotificationTestEmail["kind"],
  afterCount = 0,
) {
  const directory = notificationSink!;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    let names: string[] = [];
    try {
      names = (await readdir(directory))
        .filter((name) => name.endsWith(".json"))
        .sort();
    } catch {
      names = [];
    }
    const matches: NotificationTestEmail[] = [];
    for (const name of names) {
      try {
        const parsed = JSON.parse(
          await readFile(path.join(directory, name), "utf8"),
        ) as Record<string, unknown>;
        if (
          parsed.to === to &&
          parsed.purpose === "notification" &&
          parsed.kind === kind
        ) {
          matches.push(parsed as unknown as NotificationTestEmail);
        }
      } catch {
        // The server may still be writing the file.
      }
    }
    if (matches.length > afterCount) return matches[afterCount];
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No mocked ${kind} notification arrived for ${to}`);
}

async function signUpAndVerify(page: Page, email: string): Promise<void> {
  await page.goto("/stage/signup");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create workspace" }).click();
  const message = await findAuthEmail(email, "verify_email");
  await page.goto(message.link);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.goto("/stage/login");
  await page.getByLabel("Email or username").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/stage/workspace");
}

test.describe("PostgreSQL Slice 9 jobs and notifications journey", () => {
  test.skip(
    !enabled || !emailSink || !notificationSink,
    "Set POSTGRES_STAGE_SLICE9_E2E=1, STAGE_AUTH_EMAIL_TEST_DIR and the notification test sink",
  );

  test("verifies the owner address, runs manual job ticks, and delivers only mocked notification mail", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const loginEmail = `slice9-browser-${suffix}@example.test`;
    const notifyEmail = `slice9-notify-${suffix}@example.test`;
    await signUpAndVerify(page, loginEmail);

    await page.goto("/stage/notifications");
    await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Status: unset");
    await page.locator("#notification-email").fill(notifyEmail);
    await page.getByRole("button", { name: "Queue verification email" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Notification job queued. Run one job from the Jobs page to process it.",
    );

    await page.getByRole("link", { name: "Jobs and worker trigger" }).click();
    await expect(page.getByRole("heading", { name: "Jobs and schedules" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Worker background loop: disabled.");
    await expect(page.locator("main")).toContainText(
      "Scheduled discovery execution: disabled.",
    );
    await expect(page.locator("main")).toContainText("not configured");

    await page.getByRole("button", { name: "Run one job" }).click();
    await expect(page.getByRole("status")).toContainText("Manual worker tick: completed.");
    await expect(page.locator("main")).toContainText("notification.dispatch");

    const verificationMail = await findNotificationEmail(
      notifyEmail,
      "verification",
    );
    expect(verificationMail.deliveryMode).toBe("mocked");
    expect(verificationMail.providerMessageId).toMatch(/^mocked-/);
    const linkMatch = verificationMail.text.match(
      /https?:\/\/\S+\/stage\/verify-notification\?token=\S+/,
    );
    expect(linkMatch).not.toBeNull();
    const verificationLink = linkMatch![0].replace(/[)\],.;]+$/, "");

    await page.goto(verificationLink);
    await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
    await page.goto("/stage/notifications");
    await expect(page.locator("main")).toContainText("Status: verified");
    await expect(page.locator("main")).toContainText(notifyEmail);

    await page.getByRole("button", { name: "Queue test email" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Notification job queued. Run one job from the Jobs page to process it.",
    );
    await page.getByRole("link", { name: "Jobs and worker trigger" }).click();
    await expect(page.getByRole("heading", { name: "Jobs and schedules" })).toBeVisible();
    await page.getByRole("button", { name: "Run one job" }).click();
    await expect(page.getByRole("status")).toContainText("Manual worker tick: completed.");

    const testMail = await findNotificationEmail(notifyEmail, "test");
    expect(testMail.deliveryMode).toBe("mocked");
    expect(testMail.providerMessageId).toMatch(/^mocked-/);

    await page.goto("/stage/notifications");
    await expect(page.locator("main")).toContainText("test");
    await expect(page.locator("main")).toContainText("Mode: mocked");
    await expect(page.locator("main")).toContainText("Delivery reference: mocked-");
    const pageText = await page.locator("main").innerText();
    expect(pageText).not.toContain(PASSWORD);
    expect(pageText).not.toContain("apiKey");
  });
});