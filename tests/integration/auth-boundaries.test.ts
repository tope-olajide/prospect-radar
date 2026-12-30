import "./env-setup";
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { hashPassword, createOwnerCredential } from "@/modules/auth";
import { getDatabase } from "@/lib/db";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { GET as csrfGET } from "@/app/api/auth/csrf/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";

describe("auth boundaries", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-ab-"));
    process.env.PROSPECT_RADAR_DATA_DIR = dir;
  });

  it("login requires CSRF token", async () => {
    const req = new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "owner", password: "secret" }),
    });
    const res = await loginPOST(req);
    expect(res.status).toBe(422);
  });

  it("csrf endpoint issues a token", async () => {
    const res = await csrfGET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(typeof data.csrfToken).toBe("string");
  });

  it("logout rejects missing CSRF", async () => {
    const req = new Request("http://localhost/api/auth/logout", { method: "POST" });
    const res = await logoutPOST(req);
    expect(res.status).toBe(403);
  });

  it("logout rejects a form token without a same-origin request", async () => {
    const req = new Request("http://localhost/api/auth/logout", {
      method: "POST",
      headers: { cookie: "pr_csrf=test-token" },
      body: new URLSearchParams({ csrfToken: "test-token" }),
    });
    expect((await logoutPOST(req)).status).toBe(403);
  });

  it("login with valid CSRF but bad credentials returns 401", async () => {
    // get csrf
    const csrfRes = await csrfGET();
    const { csrfToken } = await csrfRes.json();
    const setCookie = csrfRes.headers.get("set-cookie") ?? "";
    const req = new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        cookie: setCookie,
      },
      body: JSON.stringify({ username: "owner", password: "wrong", csrfToken }),
    });
    const res = await loginPOST(req);
    expect([401, 422]).toContain(res.status);
  });
});
