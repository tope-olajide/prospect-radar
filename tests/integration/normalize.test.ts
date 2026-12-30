import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  getOpportunity,
  listOpportunities,
  normalizeUrl,
  recordSourceVerification,
  upsertOpportunity,
  updateOpportunityStage,
} from "@/modules/opportunities";

describe("normalize", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-normalize-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function source(overrides: Record<string, unknown> = {}) {
    return {
      provider: "exa",
      sourceUrl: "https://jobs.example/roles/1?utm_source=test&job=7",
      canonicalUrl: "https://jobs.example/roles/1?job=7",
      externalId: "exa-1",
      title: "Platform Engineer",
      organization: "Example",
      location: "Remote",
      excerpt: "Build reliable systems.",
      description: "Build reliable systems with TypeScript.",
      observedAt: "2026-01-01T00:00:00.000Z",
      availability: "unknown" as const,
      ...overrides,
    };
  }

  it("canonicalizes URLs by removing tracking and fragment noise", () => {
    expect(normalizeUrl("https://Jobs.Example:443/roles/1?utm_source=x&job=7#apply")).toBe(
      "https://jobs.example/roles/1?job=7",
    );
    expect(normalizeUrl("http://127.0.0.1/jobs")).toBeNull();
  });

  it("merges repeat observations and retains both source records", () => {
    const first = upsertOpportunity(sqlite, "w1", source());
    const second = upsertOpportunity(sqlite, "w1", source({ provider: "serpapi", externalId: "serp-1" }));
    expect(second.id).toBe(first.id);
    expect(second.created).toBe(false);
    const opportunity = getOpportunity(sqlite, "w1", first.id)!;
    expect(opportunity.observations).toHaveLength(2);
    expect(opportunity.observations.map((item) => item.provider).sort()).toEqual(["exa", "serpapi"]);
    expect(listOpportunities(sqlite, "w1").total).toBe(1);
  });

  it("preserves existing assessments while merging a new source", () => {
    const first = upsertOpportunity(sqlite, "w1", source());
    sqlite
      .prepare(
        `INSERT INTO opportunity_tracks (opportunity_id, track_id, workspace_id, assessment_json, score, priority, updated_at)
         VALUES (?, 'track', 'w1', '{}', 10, 'Low', ?)`,
      )
      .run(first.id, new Date().toISOString());
    upsertOpportunity(sqlite, "w1", source({ excerpt: "Updated excerpt" }));
    const opportunity = getOpportunity(sqlite, "w1", first.id)!;
    expect(opportunity.assessments).toHaveLength(1);
  });

  it("marks unknown freshness and records verification failures without closing a live listing", () => {
    const result = upsertOpportunity(sqlite, "w1", source({ publishedAt: "not-a-date" }));
    const opportunity = getOpportunity(sqlite, "w1", result.id)!;
    expect(opportunity.publishedAt).toBeNull();
    expect(opportunity.availability).toBe("unknown");
    const observation = opportunity.observations[0];
    expect(recordSourceVerification(sqlite, "w1", result.id, observation.id, false)).toBe(true);
    expect(getOpportunity(sqlite, "w1", result.id)?.availability).toBe("unknown");
    expect(getOpportunity(sqlite, "w1", result.id)?.observations[0].verificationStatus).toBe("failed");
  });

  it("marks a closed listing unavailable and keeps different jobs separate", () => {
    const first = upsertOpportunity(sqlite, "w1", source({ availability: "open" }));
    upsertOpportunity(sqlite, "w1", source({ availability: "closed" }));
    expect(getOpportunity(sqlite, "w1", first.id)?.availability).toBe("closed");
    const second = upsertOpportunity(
      sqlite,
      "w1",
      source({
        sourceUrl: "https://jobs.example/roles/2",
        canonicalUrl: "https://jobs.example/roles/2",
        externalId: "exa-2",
        title: "Data Engineer",
      }),
    );
    expect(second.id).not.toBe(first.id);
    expect(listOpportunities(sqlite, "w1").total).toBe(2);
  });

  it("rejects cross-workspace reads and stale stage updates", () => {
    const result = upsertOpportunity(sqlite, "w1", source());
    expect(getOpportunity(sqlite, "w2", result.id)).toBeNull();
    const current = getOpportunity(sqlite, "w1", result.id)!;
    expect(updateOpportunityStage(sqlite, "w1", result.id, "saved", current.version + 1)).toEqual({
      ok: false,
      reason: "conflict",
    });
    expect(updateOpportunityStage(sqlite, "w1", result.id, "saved", current.version)).toEqual({ ok: true });
    expect(getOpportunity(sqlite, "w1", result.id)?.stage).toBe("saved");
  });

  it("filters and paginates stored opportunities", () => {
    for (let index = 0; index < 3; index += 1) {
      upsertOpportunity(
        sqlite,
        "w1",
        source({
          sourceUrl: `https://jobs.example/roles/${index + 10}`,
          canonicalUrl: `https://jobs.example/roles/${index + 10}`,
          externalId: `id-${index}`,
          title: `Platform Engineer ${index}`,
        }),
      );
    }
    const first = listOpportunities(sqlite, "w1", { limit: 2, query: "platform" });
    expect(first.items).toHaveLength(2);
    expect(first.total).toBe(3);
    expect(first.nextCursor).toBeTruthy();
    const second = listOpportunities(sqlite, "w1", { limit: 2, cursor: first.nextCursor! });
    expect(second.items).toHaveLength(1);
  });
});
