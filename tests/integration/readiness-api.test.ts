import "./env-setup";
import { beforeAll, describe, expect, it } from "vitest";
import { getDatabase } from "@/lib/db";
import { authenticateOwner, createOwnerCredential, hashPassword } from "@/modules/auth";
import { GET } from "@/app/api/runtime/readiness/route";

let sessionToken = "";

beforeAll(async () => {
  const { sqlite } = getDatabase();
  sqlite
    .prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run("ws_readiness_api", "Readiness API", new Date().toISOString());
  if (
    !sqlite
      .prepare("SELECT 1 FROM owner_credentials WHERE username = ?")
      .get("readiness-owner")
  ) {
    createOwnerCredential(
      sqlite,
      "ws_readiness_api",
      "readiness-owner",
      await hashPassword("readiness-password"),
    );
  }
  const loggedIn = await authenticateOwner(
    sqlite,
    "readiness-owner",
    "readiness-password",
    "readiness-api-test",
  );
  if (!loggedIn) throw new Error("Test login failed");
  sessionToken = loggedIn.token;
});

describe("readiness API", () => {
  it("rejects an unauthenticated request", async () => {
    const response = await GET(new Request("http://localhost/api/runtime/readiness"));
    expect(response.status).toBe(401);
  });

  it("returns only normalized, non-sensitive readiness fields", async () => {
    process.env.PROSPECT_RADAR_RUNTIME_KIND = "sprite";
    process.env.PROSPECT_RADAR_RUNTIME_NAME = "prospect-radar";
    process.env.PROSPECT_RADAR_DURABLE_ROOT = "/home/sprite";
    process.env.PROSPECT_RADAR_DATA_DIR = "/home/sprite/prospect-radar/data";

    const response = await GET(
      new Request("http://localhost/api/runtime/readiness", {
        headers: { cookie: `pr_session=${sessionToken}` },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual([
      "connectors",
      "lastScheduledDiscovery",
      "runtime",
      "storage",
      "worker",
    ]);
    expect(body.connectors.map((entry: { name: string }) => entry.name)).toEqual([
      "box",
      "tavily",
      "gemini",
      "github",
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("/home/sprite");
    expect(serialized).not.toContain("gateway");
    expect(serialized).not.toContain("token");
    expect(serialized).not.toContain("secret");
  });
});
