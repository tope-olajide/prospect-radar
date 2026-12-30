import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDatabase, openDatabase } from "@/db/client";
import { getRunReceipt } from "@/modules/runs/receipts";

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pr-receipts-"));
  const { sqlite } = openDatabase(path.join(root, "prospect-radar.sqlite"));
  const workspaceId = "ws_receipt";
  const otherWorkspaceId = "ws_other";
  sqlite
    .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run(workspaceId, "Receipts", "2026-12-30T00:00:00.000Z");
  sqlite
    .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run(otherWorkspaceId, "Other", "2026-12-30T00:00:00.000Z");
  return { sqlite, workspaceId, otherWorkspaceId };
}

function addRun(sqlite: ReturnType<typeof openDatabase>["sqlite"], workspaceId: string, runId: string) {
  sqlite
    .prepare(
      `INSERT INTO runs (id, workspace_id, kind, status, created_at, updated_at)
       VALUES (?, ?, 'career.scan', 'completed', ?, ?)`,
    )
    .run(runId, workspaceId, "2026-12-30T10:00:00.000Z", "2026-12-30T10:05:00.000Z");
}

function addOpportunity(
  sqlite: ReturnType<typeof openDatabase>["sqlite"],
  workspaceId: string,
  id: string,
) {
  sqlite
    .prepare(
      `INSERT INTO opportunities (id, workspace_id, title, url, source, status, created_at)
       VALUES (?, ?, 'Senior Platform Engineer', 'https://example.com/jobs/1', 'tavily', 'new', ?)`,
    )
    .run(id, workspaceId, "2026-12-30T10:00:00.000Z");
}

function addContribution(
  sqlite: ReturnType<typeof openDatabase>["sqlite"],
  workspaceId: string,
  runId: string,
  contributionId: string,
  opportunityId: string,
  observationId: string,
) {
  sqlite
    .prepare(
      `INSERT INTO provider_contributions
       (id, workspace_id, run_id, provider, operation, decision, reason, outcome,
        actual_units, fixture, opportunity_ids_json, observation_ids_json,
        error_message, created_at, updated_at)
       VALUES (?, ?, ?, 'tavily', 'search', 'allowed', 'policy', 'completed',
        1, 0, ?, ?, 'secret raw provider error https://private.example/signed', ?, ?)`,
    )
    .run(
      contributionId,
      workspaceId,
      runId,
      JSON.stringify([opportunityId]),
      JSON.stringify([observationId]),
      "2026-12-30T10:01:00.000Z",
      "2026-12-30T10:01:00.000Z",
    );
}

function addObservation(
  sqlite: ReturnType<typeof openDatabase>["sqlite"],
  workspaceId: string,
  id: string,
  opportunityId: string,
) {
  sqlite
    .prepare(
      `INSERT INTO source_observations
       (id, workspace_id, opportunity_id, provider, source_url, canonical_url, excerpt, observed_at)
       VALUES (?, ?, ?, 'tavily', ?, ?, 'Public source excerpt', ?)`,
    )
    .run(
      id,
      workspaceId,
      opportunityId,
      "https://example.com/jobs/1",
      "https://example.com/jobs/1",
      "2026-12-30T10:01:00.000Z",
    );
}

function addDocument(
  sqlite: ReturnType<typeof openDatabase>["sqlite"],
  workspaceId: string,
  id: string,
  opportunityId: string,
) {
  sqlite
    .prepare(
      `INSERT INTO generated_documents
       (id, workspace_id, opportunity_id, type, revision, content, status, created_at, updated_at)
       VALUES (?, ?, ?, 'cover_letter', 2, 'Draft content', 'approved', ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      opportunityId,
      "2026-12-30T10:02:00.000Z",
      "2026-12-30T10:04:00.000Z",
    );
}

describe("run receipts", () => {
  it("aggregates provenance, approvals, and completed Box versions without leaking raw errors", () => {
    const { sqlite, workspaceId, otherWorkspaceId } = setup();
    addRun(sqlite, workspaceId, "run_full");
    addOpportunity(sqlite, workspaceId, "opp_full");
    addObservation(sqlite, workspaceId, "obs_full", "opp_full");
    addContribution(sqlite, workspaceId, "run_full", "contrib_full", "opp_full", "obs_full");
    sqlite
      .prepare(
        `INSERT INTO provider_contributions
         (id, workspace_id, run_id, provider, operation, decision, reason, outcome,
          actual_units, fixture, opportunity_ids_json, observation_ids_json, created_at, updated_at)
         VALUES ('contrib_fixture', ?, 'run_full', 'fixture', 'search', 'allowed', 'policy', 'skipped',
         0, 1, ?, ?, ?, ?)`,
      )
      .run(
        workspaceId,
        JSON.stringify(["opp_full"]),
        JSON.stringify(["obs_full"]),
        "2026-12-30T10:01:30.000Z",
        "2026-12-30T10:01:30.000Z",
      );
    addDocument(sqlite, workspaceId, "doc_full", "opp_full");
    sqlite
      .prepare(
        `INSERT INTO evidence_files
         (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, indexed_at, status, last_seen_at)
         VALUES ('ef_full', ?, 'box_file_1', 'v3', 'folder_1', 'CV.pdf', 'application/pdf', '1024', ?, 'indexed', ?)`,
      )
      .run(workspaceId, "2026-12-30T09:00:00.000Z", "2026-12-30T09:00:00.000Z");
    sqlite
      .prepare(
        `INSERT INTO profiles (id, workspace_id, timezone, updated_at)
         VALUES ('profile_full', ?, 'UTC', ?)`,
      )
      .run(workspaceId, "2026-12-30T09:00:00.000Z");
    sqlite
      .prepare(
        `INSERT INTO profile_facts
         (id, profile_id, type, key, value_json, source_type, confidence, status, checked_at)
         VALUES ('pf_full', 'profile_full', 'skill', 'primary', '{}', 'evidence', 'high', 'confirmed', ?)`,
      )
      .run("2026-12-30T09:00:00.000Z");
    sqlite
      .prepare(
        `INSERT INTO generated_document_facts
         (document_id, profile_fact_id, workspace_id, evidence_file_id, box_version)
         VALUES ('doc_full', 'pf_full', ?, 'ef_full', 'v3')`,
      )
      .run(workspaceId);
    sqlite
      .prepare(
        `INSERT INTO document_approvals
         (id, workspace_id, document_id, revision, payload_hash, destination, action, approved_at, approved_by, source, created_at)
         VALUES ('approval_full', ?, 'doc_full', 2, 'hash', 'box', 'upload', ?, 'owner', 'review', ?)`,
      )
      .run(workspaceId, "2026-12-30T10:03:00.000Z", "2026-12-30T10:03:00.000Z");
    sqlite
      .prepare(
        `INSERT INTO document_box_uploads
         (id, workspace_id, document_id, revision, destination_folder_id, filename, content_hash, status, box_file_id, box_version, created_at, updated_at)
         VALUES ('upload_full', ?, 'doc_full', 2, 'folder_1', 'cover-letter.pdf', 'hash', 'completed', 'box_doc_1', 'v9', ?, ?)`,
      )
      .run(workspaceId, "2026-12-30T10:04:30.000Z", "2026-12-30T10:04:30.000Z");

    const receipt = getRunReceipt(sqlite, workspaceId, "run_full");
    expect(receipt).not.toBeNull();
    expect(receipt?.run).toMatchObject({
      id: "run_full",
      status: "completed",
      startedAt: "2026-12-30T10:00:00.000Z",
      finishedAt: "2026-12-30T10:05:00.000Z",
    });
    expect(receipt?.contributions).toEqual([
      {
        provider: "tavily",
        operation: "search",
        outcome: "completed",
        actualUnits: 1,
        fixture: false,
      },
      {
        provider: "fixture",
        operation: "search",
        outcome: "skipped",
        actualUnits: 0,
        fixture: true,
      },
    ]);
    expect(receipt?.sources).toEqual([
      {
        provider: "tavily",
        title: "Senior Platform Engineer",
        url: "https://example.com/jobs/1",
        observedAt: "2026-12-30T10:01:00.000Z",
      },
    ]);
    expect(receipt?.outputs).toEqual([
      {
        label: "Senior Platform Engineer",
        revision: 2,
        status: "approved",
        boxVersion: "v9",
      },
    ]);
    expect(receipt?.evidence).toEqual([
      { name: "CV.pdf", boxVersion: "v3", kind: "application/pdf" },
    ]);
    expect(receipt?.approvals).toEqual([
      { action: "upload", revision: 2, approvedAt: "2026-12-30T10:03:00.000Z" },
    ]);
    expect(JSON.stringify(receipt)).not.toContain("private.example");
    expect(JSON.stringify(receipt)).not.toContain("secret raw provider");
    expect(getRunReceipt(sqlite, otherWorkspaceId, "run_full")).toBeNull();
    closeDatabase(sqlite);
  });

  it("never treats a failed or uncertain upload as a saved Box version", () => {
    const { sqlite, workspaceId } = setup();
    addRun(sqlite, workspaceId, "run_failed");
    addOpportunity(sqlite, workspaceId, "opp_failed");
    addContribution(sqlite, workspaceId, "run_failed", "contrib_failed", "opp_failed", "obs_missing");
    addDocument(sqlite, workspaceId, "doc_failed", "opp_failed");
    for (const [id, status] of [["upload_failed", "failed"], ["upload_uncertain", "uncertain"]]) {
      sqlite
        .prepare(
          `INSERT INTO document_box_uploads
           (id, workspace_id, document_id, revision, destination_folder_id, filename, content_hash, status, box_version, created_at, updated_at)
           VALUES (?, ?, 'doc_failed', 2, ?, ?, ?, ?, 'stale-version', ?, ?)`,
        )
        .run(
          id,
          workspaceId,
          `folder_${id}`,
          `${id}.pdf`,
          `hash-${id}`,
          status,
          "2026-12-30T10:04:30.000Z",
          "2026-12-30T10:04:30.000Z",
        );
    }
    const receipt = getRunReceipt(sqlite, workspaceId, "run_failed");
    expect(receipt?.outputs[0]?.boxVersion).toBeNull();
    expect(receipt?.evidence).toEqual([]);
    closeDatabase(sqlite);
  });
});
