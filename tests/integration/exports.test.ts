import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { buildExport, redactForShare, separateShareable } from "@/modules/exports";
import { seedOpportunity, seedWorkspace } from "./preparation-fixtures";

describe("safe exports", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-export-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    seedWorkspace(sqlite, "w1");
    seedWorkspace(sqlite, "w2");
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("strips nested secrets, emails, signed URLs, and private Box links", () => {
    const local = {
      total: 3,
      note: "Private document text",
      credentials: { password: "hunter2" },
      nested: {
        apiToken: "tok",
        headers: { authorization: "Bearer x" },
        contact: "owner@example.com",
        signed: "https://storage.example.com/file?signature=abc&expires=1",
        box: "https://app.box.com/file/123?token=secret",
      },
    };
    const { shareable, local: kept } = separateShareable(local);
    const text = JSON.stringify(shareable);
    expect(kept).toEqual(local);
    expect(shareable).not.toEqual(local);
    expect(text).toContain("[redacted]");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("owner@example.com");
    expect(text).not.toContain("signature=abc");
    expect(text).not.toContain("box.com/file");
    expect(redactForShare("hello owner@example.com")).toEqual("hello [email redacted]");
  });

  it("keeps local history owner-scoped and separates fixture from verified contributions", () => {
    const opportunityId = seedOpportunity(sqlite, { workspaceId: "w1", requirements: ["React"] });
    const observationId = "obs-1";
    sqlite
      .prepare(
        `INSERT INTO source_observations
         (id, workspace_id, opportunity_id, provider, source_url, canonical_url, excerpt, observed_at)
         VALUES (?, 'w1', ?, 'test', 'https://example.com/obs', 'https://example.com/obs', 'evidence', ?)`,
      )
      .run(observationId, opportunityId, new Date().toISOString());
    const now = new Date().toISOString();
    const insert = sqlite.prepare(
      `INSERT INTO provider_contributions
       (id, workspace_id, provider, operation, decision, reason, outcome, usage_unit,
        estimated_units, actual_units, usage_provenance, cache_hit, fixture,
        opportunity_ids_json, observation_ids_json, created_at, updated_at)
       VALUES (?, ?, ?, 'search', 'allowed', 'scope ok', 'completed', 'request',
        1, 1, ?, 0, ?, ?, ?, ?, ?)`,
    );
    insert.run(
      "c1", "w1", "live", "live", 0, JSON.stringify([opportunityId]), JSON.stringify([observationId]), now, now,
    );
    insert.run(
      "c2", "w1", "fixture", "fixture", 1, JSON.stringify([opportunityId]), JSON.stringify([observationId]), now, now,
    );
    insert.run(
      "c3", "w2", "other", "live", 0, JSON.stringify(["other"]), JSON.stringify(["other-obs"]), now, now,
    );

    const bundle = buildExport(sqlite, "w1", {});
    expect(bundle.localHistory.contributions).toHaveLength(2);
    expect(bundle.localHistory.contributions.every((row) => row.workspace_id === undefined || row.workspace_id !== "w2")).toBe(true);
    const live = bundle.shareableSummary.contributions.find((row) => row.provider === "live");
    const fixture = bundle.shareableSummary.contributions.find((row) => row.provider === "fixture");
    expect(live?.evidenceStatus).toBe("live-verified");
    expect(live?.verifiedArtifactRefs).toContain(`opportunity:${opportunityId}`);
    expect(fixture?.evidenceStatus).toBe("fixture");
    expect(fixture?.verifiedArtifactRefs).toEqual([]);
    expect(bundle.shareableSummary.contributions.some((row) => row.provider === "live" && row.evidenceStatus === "fixture")).toBe(false);
    expect(JSON.stringify(bundle.shareableSummary)).not.toContain("example.com/obs");
  });
});
