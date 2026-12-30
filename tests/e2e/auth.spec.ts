import { test, expect } from "@playwright/test";

test("I01.1 - valid login session", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
  await expect(page.getByRole("heading", { name: "Find work that fits the evidence." })).toBeVisible();
});

test("I01.2 - anonymous data denied", async ({ page }) => {
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});

test("I01.4 - logout revokes token", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});


test("immediate logout after login", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});

test("logout after profile setup", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/workspace/overview");
  await page.goto("/workspace/onboarding");
  await expect(page.getByRole("heading", { name: "Set up a profile you can stand behind." })).toBeVisible();
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login/);
});

test("workspace routes require a session and return to the requested page", async ({ page, context }) => {
  test.setTimeout(180_000);
  const paths = [
    "/workspace", "/workspace/overview", "/workspace/agent", "/workspace/onboarding",
    "/workspace/evidence", "/workspace/pipeline", "/workspace/radar",
    "/workspace/career", "/workspace/client", "/workspace/projects", "/workspace/preparation",
    "/workspace/settings",
  ];
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL(url => url.pathname === "/login" && url.searchParams.get("next") === path);
  }
  await page.goto("/overview");
  await expect(page).toHaveURL(url => url.pathname === "/login" && url.searchParams.get("next") === "/workspace/overview");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
  await expect(page.getByRole("heading", { name: "Find work that fits the evidence." })).toBeVisible();
  await page.goto("/agent");
  await expect(page).toHaveURL(/\/workspace\/agent$/);
  await expect(page.getByRole("heading", { name: "Agent activity" })).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/workspace\/overview$/);
  const session = (await context.cookies()).find(cookie => cookie.name === "pr_session");
  expect(session).toBeDefined();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL(url => url.pathname === "/login" && url.searchParams.get("next") === path);
  }
  const replay = await page.request.get("/workspace", {
    headers: { cookie: `pr_session=${session!.value}` },
    maxRedirects: 0,
  });
  expect(replay.status()).toBe(307);
  expect(replay.headers().location).toContain("/login");
});

test("login ignores unsafe return destinations", async ({ page }) => {
  await page.goto("/login?next=%2F%2Fevil.example");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace\/overview$/);
});
