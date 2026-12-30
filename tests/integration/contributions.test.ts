import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  beginContribution,
  finishContribution,
  listContributions,
} from "@/modules/discovery/contributions";
import { processNextJob } from "@/jobs/worker";
import { queueTrackScan } from "@/modules/discovery/scan";
import { upsertProviderPolicy } from "@/modules/discovery/settings";
import { ProviderError } from "@/integrations/provider-types";

describe("provider contribution evidence", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-contrib-"));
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

  it("persists the routing reason before execution and the outcome, usage and artifacts after it", () => {
    const id = beginContribution(sqlite, {
      workspaceId: "w1",
      runId: "run-1",
      stepKey: "tavily:query",
      provider: "tavily",
      operation: "search",
      decision: "selected",
      reason: "Selected tavily for search: allowed, verified free-only and within allowance",
      usageUnit: "request",
      estimatedUnits: 1,
    });
    expect(listContributions(sqlite, "w1", "run-1")[0]).toMatchObject({
      id,
      runId: "run-1",
      provider: "tavily",
      operation: "search",
      decision: "selected",
      outcome: "started",
      estimatedUnits: 1,
      usageProvenance: "estimated",
    });
    finishContribution(sqlite, id, {
      outcome: "succeeded",
      opportunityIds: ["opp-1"],
      observationIds: ["obs-1"],
      actualUnits: 1,
      usageProvenance: "usage-ledger:request:1",
      cacheHit: false,
    });
    const saved = listContributions(sqlite, "w1", "run-1").find((row) => row.id === id)!;
    expect(saved).toMatchObject({
      outcome: "succeeded",
      actualUnits: 1,
      usageProvenance: "usage-ledger:request:1",
      opportunityIds: ["opp-1"],
      errorMessage: null,
    });
    const raw = sqlite
      .prepare("SELECT observation_ids_json FROM provider_contributions WHERE id = ?")
      .get(id) as { observation_ids_json: string };
    expect(JSON.parse(raw.observation_ids_json)).toEqual(["obs-1"]);
  });

  it("records an allowed fallback after a temporary rate limit", () => {
    const id = beginContribution(sqlite, {
      workspaceId: "w1",
      provider: "firecrawl",
      operation: "search",
      decision: "fallback",
      reason: "Selected firecrawl after tavily returned a temporary rate limit",
      estimatedUnits: 1,
    });
    finishContribution(sqlite, id, {
      outcome: "succeeded",
      actualUnits: 1,
      usageProvenance: "usage-ledger:request:1",
    });
    expect(listContributions(sqlite, "w1")[0].decision).toBe("fallback");
  });

  it("shows an unverified provider as skipped without usage or a result", () => {
    const id = beginContribution(sqlite, {
      workspaceId: "w1",
      provider: "browserbase",
      operation: "search",
      decision: "skipped",
      reason: "Provider is not verified",
      estimatedUnits: 0,
    });
    finishContribution(sqlite, id, {
      outcome: "skipped",
      actualUnits: 0,
      usageProvenance: "none",
    });
    expect(listContributions(sqlite, "w1")[0]).toMatchObject({
      provider: "browserbase",
      decision: "skipped",
      outcome: "skipped",
      actualUnits: 0,
      usageProvenance: "none",
      opportunityIds: [],
    });
  });

  it("labels fixture records as tests and never leaks them to another workspace", () => {
    const id = beginContribution(sqlite, {
      workspaceId: "w1",
      provider: "tavily",
      operation: "search",
      decision: "selected",
      reason: "Fixture run used to verify a routing path",
      fixture: true,
    });
    finishContribution(sqlite, id, {
      outcome: "succeeded",
      actualUnits: 0,
      usageProvenance: "fixture",
      opportunityIds: ["opp-test"],
    });
    expect(listContributions(sqlite, "w1")[0]).toMatchObject({ fixture: true });
    expect(listContributions(sqlite, "w2")).toEqual([]);
  });

  it("records a permitted fallback after a rate-limited source and skips a disabled source", async () => {
    sqlite
      .prepare("INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, 'UTC', ?)")
      .run("p1", "w1", "Owner", new Date().toISOString());
    sqlite
      .prepare(
        `INSERT INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
         VALUES ('p1:career', 'p1', 'career', '1', ?, '{}', '{}', ?)`,
      )
      .run(
        JSON.stringify({ roles: ["Platform Engineer"], locations: ["Remote"], sources: ["tavily", "firecrawl", "browserbase"] }),
        new Date().toISOString(),
      );
    for (const provider of ["tavily", "firecrawl"]) {
      upsertProviderPolicy(sqlite, "w1", provider, {
        enabled: true,
        priority: provider === "tavily" ? 1 : 2,
        freeOnly: true,
        verified: true,
        connectionState: "connected",
        allowedOperations: ["search"],
        limits: { request: { allowance: 10 } },
      });
    }
    upsertProviderPolicy(sqlite, "w1", "browserbase", {
      enabled: false,
      priority: 3,
      freeOnly: true,
      verified: false,
      connectionState: "connected",
      allowedOperations: ["search"],
      limits: { request: { allowance: 10 } },
    });
    const browserbaseSearch = vi.fn(async () => []);
    queueTrackScan(sqlite, "w1", "career");
    const outcome = await processNextJob(sqlite, {
      workerId: "test-worker",
      scanDependencies: {
        adapters: {
          tavily: {
            provider: "tavily",
            async search() {
              throw new ProviderError("RATE_LIMITED", "The source rate limit was reached.");
            },
          },
          firecrawl: {
            provider: "firecrawl",
            async search() {
              return [
                {
                  id: "1",
                  title: "Platform Engineer",
                  url: "https://jobs.example/fallback",
                  excerpt: "A real fallback fixture result.",
                  publishedAt: null,
                  provider: "firecrawl",
                },
              ];
            },
          },
          browserbase: {
            provider: "browserbase",
            search: browserbaseSearch,
          },
        },
      },
    });
    expect(outcome).toBe("completed");
    expect(browserbaseSearch).not.toHaveBeenCalled();
    const contributionList = listContributions(sqlite, "w1");
    expect(contributionList.some((item) => item.provider === "firecrawl" && item.decision === "fallback")).toBe(true);
    expect(contributionList.find((item) => item.provider === "firecrawl")?.usageProvenance).not.toBe("unknown");
    expect(contributionList.some((item) => item.provider === "browserbase")).toBe(false);
  });
});
