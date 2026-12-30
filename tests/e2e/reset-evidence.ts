import Database from "better-sqlite3";
import path from "node:path";

const evidenceFileId = "e2e-event-evidence-file";
const evidenceItemId = "e2e-event-evidence-item";
const factId = "e2e-event-fact";
const documentId = "e2e-event-draft";

function ownerWorkspace(sqlite: Database.Database): string | undefined {
  return (
    sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
      | { workspace_id: string }
      | undefined
  )?.workspace_id;
}

export function resetEvidenceData(): void {
  const sqlite = new Database(path.resolve(".playwright-data/prospect-radar.sqlite"));
  try {
    const workspaceId = ownerWorkspace(sqlite);
    if (!workspaceId) return;
    sqlite.transaction(() => {
      sqlite.prepare("DELETE FROM login_throttle").run();
      for (const table of [
        "generated_document_facts",
        "review_flags",
        "fact_evidence",
        "generated_documents",
        "box_workspaces",
        "runs",
        "jobs",
      ]) {
        sqlite.prepare(`DELETE FROM ${table} WHERE workspace_id = ?`).run(workspaceId);
      }
      sqlite.prepare("DELETE FROM evidence_items WHERE evidence_file_id IN (SELECT id FROM evidence_files WHERE workspace_id = ?)").run(workspaceId);
      sqlite.prepare("DELETE FROM evidence_files WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM profile_facts WHERE id = ?").run(factId);
    })();
  } finally {
    sqlite.close();
  }
}

export function seedBoxConsent(): void {
  const sqlite = new Database(path.resolve(".playwright-data/prospect-radar.sqlite"));
  try {
    const workspaceId = ownerWorkspace(sqlite);
    if (!workspaceId) throw new Error("The test owner workspace is missing.");
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO box_workspaces
          (id, workspace_id, root_folder_id, allowed_folder_ids_json, selected_file_ids_json, consent_at, auto_save_enabled, connection_state, last_checked_at, last_error_code, ocr_consent)
         VALUES (?, ?, 'root', '["root"]', '[]', ?, 0, 'connected', ?, NULL, 0)`,
      )
      .run(workspaceId, workspaceId, now, now);
  } finally {
    sqlite.close();
  }
}

export function seedEvidence(): void {
  const sqlite = new Database(path.resolve(".playwright-data/prospect-radar.sqlite"));
  try {
    const workspaceId = ownerWorkspace(sqlite);
    if (!workspaceId) throw new Error("The test owner workspace is missing.");
    const profile = sqlite
      .prepare("SELECT id FROM profiles WHERE workspace_id = ?")
      .get(workspaceId) as { id: string } | undefined;
    if (!profile) throw new Error("The test owner profile is missing.");
    const now = new Date().toISOString();
    sqlite.transaction(() => {
      sqlite
        .prepare(
          `INSERT INTO evidence_files
            (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, checksum, indexed_at, status, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          evidenceFileId,
          workspaceId,
          "e2e-box-file",
          "v1",
          "root",
          "Company brief.txt",
          "text/plain",
          "38",
          "a".repeat(40),
          now,
          "indexed",
          now,
        );
      sqlite
        .prepare(
          `INSERT INTO evidence_items
            (id, evidence_file_id, type, text, source_location_json, confidence, status, content_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          evidenceItemId,
          evidenceFileId,
          "text_line",
          "The company was founded in 2019 in Lagos.",
          JSON.stringify({ line: 1 }),
          "1",
          "active",
          "b".repeat(64),
        );
      sqlite
        .prepare(
          `INSERT INTO profile_facts
            (id, profile_id, type, key, value_json, source_type, evidence_item_id, confidence, status, confirmed_at, checked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          factId,
          profile.id,
          "summary",
          "Company founded",
          JSON.stringify("2019"),
          "box",
          evidenceItemId,
          "0.9",
          "proposed",
          now,
        );
      sqlite
        .prepare(
          `INSERT INTO fact_evidence
            (id, workspace_id, profile_fact_id, evidence_item_id, evidence_file_id, box_version, relationship, source_location_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "e2e-event-fact-evidence",
          workspaceId,
          factId,
          evidenceItemId,
          evidenceFileId,
          "v1",
          "supports",
          JSON.stringify({ line: 1 }),
          now,
        );
      sqlite
        .prepare(
          `INSERT INTO generated_documents
            (id, workspace_id, type, content, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(documentId, workspaceId, "proposal", "A draft that cites the company fact.", "draft", now, now);
      sqlite
        .prepare(
          `INSERT INTO generated_document_facts
            (document_id, profile_fact_id, workspace_id, evidence_file_id, box_version)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(documentId, factId, workspaceId, evidenceFileId, "v1");
    })();
  } finally {
    sqlite.close();
  }
}
