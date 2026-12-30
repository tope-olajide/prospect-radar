import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { getOpportunity } from "@/modules/opportunities";
import { processNextJob } from "@/jobs/worker";
import { queueTrackScan } from "@/modules/discovery/scan";
import { buildSearchPlan } from "@/modules/discovery/planner";
import { extractProjectDetails } from "@/modules/opportunities/project-details";
import { upsertProviderPolicy } from "@/modules/discovery/settings";

describe("published project discovery", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-projects-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    sqlite
      .prepare("INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, 'UTC', ?)")
      .run("p1", "w1", "Owner", new Date().toISOString());
    sqlite
      .prepare(
        `INSERT INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
         VALUES ('p1:project', 'p1', 'project', '1', ?, '{}', '{}', ?)`,
      )
      .run(
        JSON.stringify({
          projectTypes: ["Brand identity"],
          geography: ["Lagos"],
          sources: ["tavily"],
        }),
        new Date().toISOString(),
      );
    upsertProviderPolicy(sqlite, "w1", "tavily", {
      enabled: true,
      priority: 1,
      freeOnly: true,
      verified: true,
      connectionState: "connected",
      allowedOperations: ["search"],
      limits: { request: { allowance: 10 } },
    });
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("builds a project query from saved project capabilities and geography", () => {
    const plan = buildSearchPlan([
      {
        id: "p1:project",
        type: "project",
        preferences: {
          projectTypes: ["Brand identity"],
          services: ["Strategy"],
          locations: ["Lagos"],
          sources: ["tavily"],
        },
      },
    ])[0];
    expect(plan.queries).toContain("published projects Brand identity Lagos");
    expect(plan.sources).toEqual(["tavily"]);
  });

  it("distinguishes a published budget and estimate while leaving an unknown budget unset", () => {
    const published = extractProjectDetails(
      "Deliverables: Brand identity system and launch toolkit.\nBudget: $5,000.\nEligibility: Registered design studios.\nSubmit the proposal to the portal.",
      "https://procurement.example/published",
      "2026-02-01T00:00:00.000Z",
    );
    expect(published.deliverables).toHaveLength(1);
    expect(published.budgetProvenance).toMatchObject({ kind: "published", amount: 5000, currency: "USD" });
    expect(published.eligibility).toMatchObject({
      kind: "published",
      sourceUrl: "https://procurement.example/published",
    });
    expect(published.submissionRules).toMatch(/Submit the proposal/);

    const estimated = extractProjectDetails(
      "The budget is estimated at €3,000.",
      "https://procurement.example/estimated",
      "2026-02-01T00:00:00.000Z",
    );
    expect(estimated.budgetProvenance).toMatchObject({ kind: "estimated", currency: "EUR", amount: 3000 });

    const unknown = extractProjectDetails(
      "Deliverables: A public website.",
      "https://procurement.example/unknown",
      "2026-02-01T00:00:00.000Z",
    );
    expect(unknown.budgetProvenance).toBeNull();
    expect(unknown.eligibility).toEqual({});
    expect(unknown.deadlineAt).toBeNull();
  });

  it("closes an expired bid and stores the published terms and evidence", async () => {
    const queued = queueTrackScan(sqlite, "w1", "project");
    const outcome = await processNextJob(sqlite, {
      workerId: "test-worker",
      scanDependencies: {
        now: () => new Date("2026-02-01T00:00:00.000Z"),
        adapters: {
          tavily: {
            provider: "tavily",
            async search() {
              return [
                {
                  id: "project-1",
                  title: "Brand identity project",
                  url: "https://procurement.example/project",
                  excerpt:
                    "Deliverables: Brand identity system. Eligibility: Registered studios. Budget: $5,000. Deadline: 2020-01-15. Submit through the public portal.",
                  publishedAt: null,
                  provider: "tavily",
                },
              ];
            },
          },
        },
      },
    });
    expect(outcome).toBe("completed");
    const row = sqlite
      .prepare("SELECT id FROM opportunities WHERE workspace_id = ? AND title = ?")
      .get("w1", "Brand identity project") as { id: string };
    expect(queued.summary.status).toBe("queued");
    const detail = getOpportunity(sqlite, "w1", row.id)!;
    expect(detail).toMatchObject({
      type: "project",
      availability: "closed",
    });
    expect(detail.deadlineAt).toBe("2020-01-15T00:00:00.000Z");
    expect(detail.deliverables).toContain("Deliverables: Brand identity system.");
    expect(detail.compensation).toMatchObject({
      kind: "published",
      amount: 5000,
      sourceUrl: "https://procurement.example/project",
    });
    expect(detail.eligibility).toMatchObject({
      text: "Eligibility: Registered studios.",
      sourceUrl: "https://procurement.example/project",
    });
    expect(detail.submissionRules).toMatch(/Submit through the public portal/);
  });
});
