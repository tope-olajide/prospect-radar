import { test, expect } from "@playwright/test";

test("manual scan", async ({ request }) => {
  const login = await request.post("/api/auth/login", { data: { username: "owner", password: "secret" } });
  expect(login.ok()).toBeTruthy();
  const res = await request.post("/api/scans", { data: {} });
  expect(res.status()).toBe(202);
  expect((await res.json()).runId).toBeTruthy();
});
