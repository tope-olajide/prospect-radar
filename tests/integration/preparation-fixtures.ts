import type Database from "better-sqlite3";
import { upsertOpportunity } from "@/modules/opportunities";

let sequence = 0;

export function seedWorkspace(sqlite: Database.Database, id = "w1"): string {
  const now = new Date().toISOString();
  sqlite
    .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run(id, `Workspace ${id}`, now);
  sqlite
    .prepare(
      "INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, 'UTC', ?)",
    )
    .run(`profile-${id}`, id, "Owner", now);
  return id;
}

export function seedOpportunity(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    type?: "career" | "client" | "project";
    title?: string;
    requirements?: string[];
    deliverables?: string[];
    deadlineAt?: string | null;
  },
): string {
  const type = input.type ?? "career";
  const title = input.title ?? "React Platform Engineer";
  sequence += 1;
  const result = upsertOpportunity(sqlite, input.workspaceId, {
    provider: "test",
    trackType: type,
    title,
    sourceUrl: `https://example.com/${input.workspaceId}/${type}/${sequence}`,
    excerpt: "Confirmed source material.",
    description: "Build accessible React and TypeScript products.",
    organization: "Acme Labs",
    eligibility: { requirements: input.requirements ?? ["React", "TypeScript"] },
    deliverables: input.deliverables ?? ["React platform"],
    deadlineAt: input.deadlineAt ?? null,
  });
  return result.id;
}

export function seedEvidence(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    key: string;
    value: string;
    fileText: string;
    fileName?: string;
    confirmed?: boolean;
  },
): { factId: string; evidenceItemId: string; evidenceFileId: string } {
  sequence += 1;
  const now = new Date().toISOString();
  const factId = `fact-${sequence}`;
  const evidenceFileId = `ef-${sequence}`;
  const evidenceItemId = `ei-${sequence}`;
  sqlite
    .prepare(
      `INSERT INTO evidence_files
        (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, checksum, indexed_at, status, last_seen_at)
       VALUES (?, ?, ?, 'v1', 'folder-1', ?, 'text/plain', ?, 'checksum', ?, 'indexed', ?)`,
    )
    .run(
      evidenceFileId,
      input.workspaceId,
      `box-${sequence}`,
      input.fileName ?? "evidence.txt",
      String(input.fileText.length),
      now,
      now,
    );
  sqlite
    .prepare(
      `INSERT INTO evidence_items
        (id, evidence_file_id, type, text, source_location_json, confidence, status, content_hash)
       VALUES (?, ?, 'paragraph', ?, '{"page":1}', 'high', 'active', ?)`,
    )
    .run(evidenceItemId, evidenceFileId, input.fileText, `hash-${sequence}`);
  sqlite
    .prepare(
      `INSERT INTO profile_facts
        (id, profile_id, type, key, value_json, source_type, evidence_item_id, confidence, status, confirmed_at, checked_at)
       VALUES (?, ?, 'skill', ?, ?, 'evidence', ?, 'high', ?, ?, ?)`,
    )
    .run(
      factId,
      `profile-${input.workspaceId}`,
      input.key,
      JSON.stringify(input.value),
      evidenceItemId,
      input.confirmed === false ? "proposed" : "confirmed",
      now,
      now,
    );
  sqlite
    .prepare(
      `INSERT INTO fact_evidence
        (id, workspace_id, profile_fact_id, evidence_item_id, evidence_file_id, box_version,
         relationship, source_location_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'v1', 'supports', '{"page":1}', ?)`,
    )
    .run(`fe-${sequence}`, input.workspaceId, factId, evidenceItemId, evidenceFileId, now);
  return { factId, evidenceItemId, evidenceFileId };
}

export function seedBaseline(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    type?: "career" | "client" | "project";
    title?: string;
    requirements?: string[];
    deliverables?: string[];
  },
): {
  workspaceId: string;
  opportunityId: string;
  factId: string;
  evidenceItemId: string;
  evidenceFileId: string;
} {
  const workspaceId = seedWorkspace(sqlite, input.workspaceId);
  const opportunityId = seedOpportunity(sqlite, {
    workspaceId,
    type: input.type,
    title: input.title,
    requirements: input.requirements,
    deliverables: input.deliverables,
  });
  const evidence = seedEvidence(sqlite, {
    workspaceId,
    key: "React experience",
    value: "React",
    fileText: "Built production React and TypeScript applications.",
  });
  return { workspaceId, opportunityId, ...evidence };
}

export function seedSecondWorkspace(sqlite: Database.Database): {
  workspaceId: string;
  opportunityId: string;
} {
  const workspaceId = seedWorkspace(sqlite, "w2");
  const opportunityId = seedOpportunity(sqlite, { workspaceId, title: "Other workspace role" });
  return { workspaceId, opportunityId };
}
