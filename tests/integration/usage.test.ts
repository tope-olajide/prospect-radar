import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  getCachedResult,
  getUsage,
  reconcileUsage,
  reserveUsage,
  setCachedResult,
} from "@/integrations/usage";
import { upsertProviderPolicy } from "@/modules/discovery/settings";

describe("usage budgets", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-usage-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    for (const id of ["w1", "w2"]) {
      sqlite
        .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
        .run(id, id, new Date().toISOString());
    }
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function enable(workspaceId: string, limits: Record<string, unknown>, expiresAt?: string) {
    return upsertProviderPolicy(sqlite, workspaceId, "exa", {
      enabled: true,
      priority: 1,
      freeOnly: true,
      verified: true,
      connectionState: "connected",
      allowedOperations: ["search"],
      limits: { request: limits },
      expiresAt,
    });
  }

  it("allows only one reservation against the last available unit", () => {
    enable("w1", { monthly: 1 });
    const first = reserveUsage(sqlite, {
      workspaceId: "w1",
      provider: "exa",
      operation: "search",
      unitType: "request",
      maxUnits: 1,
      reservationKey: "one",
    });
    const second = reserveUsage(sqlite, {
      workspaceId: "w1",
      provider: "exa",
      operation: "search",
      unitType: "request",
      maxUnits: 1,
      reservationKey: "two",
    });
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, code: "BUDGET_EXHAUSTED" });
  });

  it("shares an account-wide allowance and enforces per-run limits separately", () => {
    enable("w1", { monthly: 5, perRun: 1 });
    enable("w2", { monthly: 5, perRun: 1 });
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "a1",
        runId: "run-1",
      }).ok,
    ).toBe(true);
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "a2",
        runId: "run-1",
      }),
    ).toMatchObject({ ok: false, code: "BUDGET_EXHAUSTED" });
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w2",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "a3",
        runId: "run-2",
      }).ok,
    ).toBe(true);
  });

  it("keeps an uncertain reservation conservative until reconciled", () => {
    enable("w1", { monthly: 1 });
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "unknown",
      }).ok,
    ).toBe(true);
    expect(reconcileUsage(sqlite, "unknown", null)).toBe(true);
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "next",
      }).ok,
    ).toBe(false);
    expect(reconcileUsage(sqlite, "unknown", 0)).toBe(true);
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "after",
      }).ok,
    ).toBe(true);
    expect(getUsage(sqlite, "exa", "request")).toBe(1);
  });

  it("rejects expired trials and uses policy-revisioned cached results", () => {
    const expired = enable("w1", { monthly: 1 }, new Date(Date.now() - 60_000).toISOString());
    expect(
      reserveUsage(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        unitType: "request",
        maxUnits: 1,
        reservationKey: "expired",
      }),
    ).toMatchObject({ ok: false, code: "PROVIDER_NOT_READY" });
    expect(expired.verified).toBe(true);
    setCachedResult(sqlite, {
      workspaceId: "w1",
      provider: "exa",
      operation: "search",
      cacheKey: "q:x",
      policyRevision: 3,
      result: { urls: ["https://example.com/job"] },
      ttlMs: 60_000,
    });
    expect(
      getCachedResult(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        cacheKey: "q:x",
        policyRevision: 3,
      }),
    ).toEqual({ urls: ["https://example.com/job"] });
    expect(
      getCachedResult(sqlite, {
        workspaceId: "w1",
        provider: "exa",
        operation: "search",
        cacheKey: "q:x",
        policyRevision: 4,
      }),
    ).toBeNull();
  });
});
