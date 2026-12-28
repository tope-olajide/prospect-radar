import { test, expect } from "@playwright/test";

test("evidence search and removal", async ({ request }) => {
  const login = await request.post("/api/auth/login", { data: { username: "owner", password: "secret" } });
  expect(login.ok()).toBeTruthy();
  const res = await request.get("/api/evidence/search?q=hello");
  expect(res.ok()).toBeTruthy();
});
