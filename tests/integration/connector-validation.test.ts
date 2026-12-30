import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { exaAdapterFactory } from "@/integrations/exa";
import { getUsage, reconcileUsage, reserveUsage } from "@/integrations/usage";
import { validateConnectorReadiness } from "@/integrations/validation";
import { listReadiness, probeConnectorSearch } from "@/modules/discovery/readiness";
import { upsertProviderPolicy } from "@/modules/discovery/settings";

describe("connector readiness and live probes", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-readiness-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    upsertProviderPolicy(sqlite, "w1", "exa", {
      enabled: true,
      priority: 1,
      freeOnly: true,
      verified: true,
      connectionState: "connected",
      allowedOperations: ["search"],
      limits: { request: { allowance: 1 } },
    });
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function factory(send = vi.fn(async () => ({
    results: [{ title: "Real search result", url: "https://evidence.example/result", text: "Public evidence." }],
  }))) {
    return {
      send,
      create: (budget: Parameters<Parameters<typeof probeConnectorSearch>[2]["createAdapter"]>[0]) =>
        exaAdapterFactory({ available: true, send, budget })!,
    };
  }

  it("never labels a connector verified merely because validation ran", () => {
    const checks = validateConnectorReadiness([
      { provider: "exa", verified: false },
      { provider: "serp", verified: true },
    ]);
    expect(checks[0].verified).toBe(false);
    expect(checks[0].detail).toMatch(/not live-verified/i);
    expect(checks[1].state).toBe("verified");
  });

  it("requires explicit authorization and records configured without making a call", async () => {
    const createAdapter = vi.fn();
    const result = await probeConnectorSearch(sqlite, "w1", {
      provider: "exa",
      authorized: false,
      permitted: true,
      createAdapter,
    });
    expect(result).toBeNull();
    expect(createAdapter).not.toHaveBeenCalled();
    expect(listReadiness(sqlite, "w1", "exa")[0]).toMatchObject({ state: "configured" });
    expect(getUsage(sqlite, "exa", "request")).toBe(0);
  });

  it("reserves before an authorized probe and records the live result and usage", async () => {
    const { create } = factory();
    const result = await probeConnectorSearch(sqlite, "w1", {
      provider: "exa",
      authorized: true,
      permitted: true,
      createAdapter: create,
    });
    expect(result).toMatchObject({
      state: "verified",
      resultReference: "https://evidence.example/result",
      usageProvenance: "usage-ledger:request:1",
    });
    expect(result?.lastProbeAt).toBeTruthy();
    expect(getUsage(sqlite, "exa", "request")).toBe(1);
  });

  it("leaves the provider unverified when the free allowance is insufficient", async () => {
    const reservation = reserveUsage(sqlite, {
      workspaceId: "w1",
      provider: "exa",
      operation: "search",
      unitType: "request",
      maxUnits: 1,
      reservationKey: "already-used",
    });
    expect(reservation.ok).toBe(true);
    reconcileUsage(sqlite, "already-used", 1);
    const { send, create } = factory();
    const result = await probeConnectorSearch(sqlite, "w1", {
      provider: "exa",
      authorized: true,
      permitted: true,
      createAdapter: create,
    });
    expect(result?.state).toBe("unverified");
    expect(result?.detail).toMatch(/allowance/i);
    expect(send).not.toHaveBeenCalled();
  });

  it("records an unavailable probe without claiming live verification", async () => {
    const send = vi.fn(async () => {
      throw new Error("live environment unavailable");
    });
    const { create } = factory(send as never);
    const result = await probeConnectorSearch(sqlite, "w1", {
      provider: "exa",
      authorized: true,
      permitted: true,
      createAdapter: create,
    });
    expect(result?.state).toBe("unavailable");
    expect(result?.detail).toMatch(/remains unverified/i);
  });

  it("does not allow an unsupported operation probe", async () => {
    const createAdapter = vi.fn();
    const result = await probeConnectorSearch(sqlite, "w1", {
      provider: "exa",
      authorized: true,
      permitted: false,
      createAdapter,
    });
    expect(result).toBeNull();
    expect(listReadiness(sqlite, "w1", "exa")[0].state).toBe("restricted");
    expect(createAdapter).not.toHaveBeenCalled();
  });
});
