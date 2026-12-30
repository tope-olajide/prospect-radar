import "./env-setup";
import { beforeAll, describe, expect, it } from "vitest";
import { getDatabase } from "@/lib/db";
import { authenticateOwner, createOwnerCredential, hashPassword } from "@/modules/auth";
import { GET } from "@/app/api/runs/[id]/receipt/route";

let sessionToken = "";
const workspaceId = "ws_receipt_api";

beforeAll(async () => {
  const { sqlite } = getDatabase();
  sqlite
    .prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run(workspaceId, "Receipt API", new Date().toISOString());
  if (
    !sqlite.prepare("SELECT 1 FROM owner_credentials WHERE username = ?").get("receipt-owner")
  ) {
    createOwnerCredential(
      sqlite,
      workspaceId,
      "receipt-owner",
      await hashPassword("receipt-password"),
    );
  }
  const loggedIn = await authenticateOwner(
    sqlite,
    "receipt-owner",
    "receipt-password",
    "receipt-api-test",
  );
  if (!loggedIn) throw new Error("Test login failed");
  sessionToken = loggedIn.token;
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO runs (id, workspace_id, kind, status, created_at, updated_at)
       VALUES ('run_receipt_api', ?, 'career.scan', 'failed', ?, ?)`,
    )
    .run(workspaceId, "2026-12-30T10:00:00.000Z", "2026-12-30T10:01:00.000Z");
});

function request(id: string, authenticated = true) {
  return GET(
    new Request(`http://localhost/api/runs/${id}/receipt`, {
      headers: authenticated ? { cookie: `pr_session=${sessionToken}` } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("run receipt API", () => {
  it("rejects an unauthenticated request", async () => {
    const response = await request("run_receipt_api", false);
    expect(response.status).toBe(401);
  });

  it("returns a scoped receipt and hides another workspace's run", async () => {
    const response = await request("run_receipt_api");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.receipt.run).toMatchObject({ id: "run_receipt_api", status: "failed" });
    expect(body.receipt.contributions).toEqual([]);
    expect(body.receipt.outputs).toEqual([]);

    const missing = await request("missing_run");
    expect(missing.status).toBe(404);
  });
});
