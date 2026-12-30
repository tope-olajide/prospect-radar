import Database from "better-sqlite3";
import path from "node:path";

function withDatabase(work: (sqlite: Database.Database) => void): void {
  const sqlite = new Database(path.join(path.resolve(".playwright-data"), "prospect-radar.sqlite"));
  sqlite.pragma("foreign_keys = ON");
  try {
    work(sqlite);
  } finally {
    sqlite.close();
  }
}

function owner(sqlite: Database.Database): { workspaceId: string; profileId: string } | null {
  const row = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
    | { workspace_id: string }
    | undefined;
  if (!row) return null;
  const profile = sqlite
    .prepare("SELECT id FROM profiles WHERE workspace_id = ? LIMIT 1")
    .get(row.workspace_id) as { id: string } | undefined;
  return profile ? { workspaceId: row.workspace_id, profileId: profile.id } : null;
}

export function resetSliceData(): void {
  withDatabase((sqlite) => {
    const current = owner(sqlite);
    if (!current) return;
    const workspaceId = current.workspaceId;
    sqlite.transaction(() => {
      for (const table of [
        "document_box_uploads",
        "document_approvals",
        "document_revisions",
        "generated_documents",
        "packets",
        "followups",
        "activities",
        "pipelines",
        "contacts",
      ]) {
        const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
        if (columns.some((column) => column.name === "workspace_id")) {
          sqlite.prepare(`DELETE FROM ${table} WHERE workspace_id = ?`).run(workspaceId);
        }
      }
      sqlite
        .prepare("DELETE FROM fact_evidence WHERE workspace_id = ?")
        .run(workspaceId);
      sqlite
        .prepare("DELETE FROM profile_facts WHERE profile_id = ?")
        .run(current.profileId);
      sqlite
        .prepare("DELETE FROM evidence_items WHERE evidence_file_id IN (SELECT id FROM evidence_files WHERE workspace_id = ?)")
        .run(workspaceId);
      sqlite.prepare("DELETE FROM evidence_files WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM opportunity_tracks WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM opportunities WHERE workspace_id = ?").run(workspaceId);
    })();
  });
}

function insertOpportunity(
  sqlite: Database.Database,
  workspaceId: string,
  input: {
    id: string;
    title: string;
    type: "career" | "client" | "project";
    deadlineAt: string | null;
    description?: string;
  },
): void {
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO opportunities
        (id, workspace_id, title, url, source, status, created_at, canonical_url, external_id, provider, type,
         organization, description, location, work_mode, compensation_json, published_at, deadline_at,
         first_seen_at, availability, priority, score_json, next_action, stage, updated_at, version,
         eligibility_json, deliverables_json, submission_rules, signal_kind, potential_fit, contact_json)
       VALUES (?, ?, ?, ?, 'source', 'open', ?, ?, ?, 'fixture', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open',
         ?, ?, ?, 'new', ?, 1, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      workspaceId,
      input.title,
      `https://example.com/${input.id}`,
      now,
      `https://example.com/${input.id}`,
      input.id,
      input.type,
      "Example Studio",
      input.description ?? "Build accessible React and TypeScript products.",
      "Remote",
      "remote",
      null,
      now,
      input.deadlineAt,
      now,
      "High",
      JSON.stringify({ score: 85, coverage: 0.9 }),
      "Review the source and prepare.",
      now,
      JSON.stringify({ requirements: ["React", "TypeScript", "Kubernetes"] }),
      JSON.stringify(["Accessible React platform"]),
      null,
      null,
      0,
      null,
    );
}

export function seedSliceData(): void {
  withDatabase((sqlite) => {
    const current = owner(sqlite);
    if (!current) return;
    const workspaceId = current.workspaceId;
    const now = new Date().toISOString();
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    sqlite.transaction(() => {
      insertOpportunity(sqlite, workspaceId, {
        id: "slice-prep-role",
        title: "Platform Engineer",
        type: "career",
        deadlineAt: future,
      });
      insertOpportunity(sqlite, workspaceId, {
        id: "slice-confirm-role",
        title: "Ready to Apply",
        type: "career",
        deadlineAt: future,
      });
      insertOpportunity(sqlite, workspaceId, {
        id: "slice-client-role",
        title: "Design Partner",
        type: "client",
        deadlineAt: future,
        description: "The company is hiring a product design partner.",
      });
      sqlite
        .prepare(
          `INSERT INTO pipelines
            (id, workspace_id, track_type, stage, status, updated_at, opportunity_id, version, created_at)
           VALUES ('slice-confirm-pipeline', ?, 'career', 'ready_for_review', 'active', ?, 'slice-confirm-role', 1, ?)`,
        )
        .run(workspaceId, now, now);
      sqlite
        .prepare(
          `INSERT INTO evidence_files
            (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, checksum, indexed_at, status, last_seen_at)
           VALUES ('slice-file', ?, 'box-file-1', '1', 'allowed-folder', 'career-brief.txt', 'text/plain', 120, 'checksum', ?, 'indexed', ?)`,
        )
        .run(workspaceId, now, now);
      sqlite
        .prepare(
          `INSERT INTO evidence_items
            (id, evidence_file_id, type, text, source_location_json, confidence, status, content_hash)
           VALUES ('slice-item', 'slice-file', 'paragraph', ?, '{"page":1}', 'high', 'active', 'slice-hash')`,
        )
        .run("Built production React and TypeScript applications.");
      sqlite
        .prepare(
          `INSERT INTO profile_facts
            (id, profile_id, type, key, value_json, source_type, evidence_item_id, confidence, status, confirmed_at, checked_at)
           VALUES ('slice-fact', ?, 'skill', 'React experience', 'React and TypeScript', 'evidence', 'slice-item', 'high', 'confirmed', ?, ?)`,
        )
        .run(current.profileId, now, now);
      sqlite
        .prepare(
          `INSERT INTO fact_evidence
            (id, workspace_id, profile_fact_id, evidence_item_id, evidence_file_id, box_version,
             relationship, source_location_json, created_at)
           VALUES ('slice-link', ?, 'slice-fact', 'slice-item', 'slice-file', '1', 'supports', '{"page":1}', ?)`,
        )
        .run(workspaceId, now);
    })();
  });
}
