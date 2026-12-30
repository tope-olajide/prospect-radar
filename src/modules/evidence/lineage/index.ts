import crypto from "node:crypto";
import type Database from "better-sqlite3";

export type EvidenceRelationship = "supports" | "conflicts";

export interface FactEvidenceLink {
  id: string;
  profileFactId: string;
  evidenceItemId: string;
  evidenceFileId: string;
  boxVersion: string;
  relationship: EvidenceRelationship;
  sourceLocation: unknown;
  createdAt: string;
}

export interface FactEvidenceView extends FactEvidenceLink {
  text: string;
  itemStatus: string;
  fileName: string;
  boxFileId: string;
  fileStatus: string;
}

export interface ReviewFlag {
  id: string;
  entityType: string;
  entityId: string;
  reason: string;
  detail: unknown;
  status: string;
  createdAt: string;
  resolvedAt: string | null;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function linkFactEvidence(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    profileFactId: string;
    evidenceItemId: string;
    evidenceFileId: string;
    boxVersion: string;
    relationship: EvidenceRelationship;
    sourceLocation: unknown;
  },
): string {
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO fact_evidence
         (id, workspace_id, profile_fact_id, evidence_item_id, evidence_file_id, box_version,
          relationship, source_location_json, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM profile_facts f JOIN profiles p ON p.id = f.profile_id
         WHERE f.id = ? AND p.workspace_id = ?
       ) AND EXISTS (
         SELECT 1 FROM evidence_items ei JOIN evidence_files ef ON ef.id = ei.evidence_file_id
         WHERE ei.id = ? AND ef.id = ? AND ef.workspace_id = ?
       )`,
    )
    .run(
      crypto.randomUUID(),
      input.workspaceId,
      input.profileFactId,
      input.evidenceItemId,
      input.evidenceFileId,
      input.boxVersion,
      input.relationship,
      JSON.stringify(input.sourceLocation ?? null),
      new Date().toISOString(),
      input.profileFactId,
      input.workspaceId,
      input.evidenceItemId,
      input.evidenceFileId,
      input.workspaceId,
    );
  const row = sqlite
    .prepare(
      `SELECT id FROM fact_evidence WHERE profile_fact_id = ? AND evidence_item_id = ? AND relationship = ?`,
    )
    .get(input.profileFactId, input.evidenceItemId, input.relationship) as { id: string } | undefined;
  if (!row) {
    throw new Error("The fact and evidence item must belong to this workspace.");
  }
  return row.id;
}

export function listFactEvidence(
  sqlite: Database.Database,
  workspaceId: string,
  profileFactId: string,
): FactEvidenceView[] {
  const rows = sqlite
    .prepare(
      `SELECT fe.*, ei.text, ei.status AS item_status, ef.name, ef.box_file_id, ef.status AS file_status
       FROM fact_evidence fe
       JOIN evidence_items ei ON ei.id = fe.evidence_item_id
       JOIN evidence_files ef ON ef.id = fe.evidence_file_id
       WHERE fe.workspace_id = ? AND fe.profile_fact_id = ?
       ORDER BY fe.created_at, fe.id`,
    )
    .all(workspaceId, profileFactId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    profileFactId: String(row.profile_fact_id),
    evidenceItemId: String(row.evidence_item_id),
    evidenceFileId: String(row.evidence_file_id),
    boxVersion: String(row.box_version),
    relationship: row.relationship as EvidenceRelationship,
    sourceLocation: parseJson(String(row.source_location_json)),
    createdAt: String(row.created_at),
    text: String(row.text),
    itemStatus: String(row.item_status),
    fileName: String(row.name),
    boxFileId: String(row.box_file_id),
    fileStatus: String(row.file_status),
  }));
}

export function registerDocumentFactRefs(
  sqlite: Database.Database,
  input: {
    documentId: string;
    workspaceId: string;
    profileFactId: string;
    evidenceFileId?: string | null;
    boxVersion?: string | null;
  },
): void {
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO generated_document_facts
         (document_id, profile_fact_id, workspace_id, evidence_file_id, box_version)
       SELECT ?, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM generated_documents d WHERE d.id = ? AND d.workspace_id = ?
       ) AND EXISTS (
         SELECT 1 FROM profile_facts f JOIN profiles p ON p.id = f.profile_id
         WHERE f.id = ? AND p.workspace_id = ?
       )`,
    )
    .run(
      input.documentId,
      input.profileFactId,
      input.workspaceId,
      input.evidenceFileId ?? null,
      input.boxVersion ?? null,
      input.documentId,
      input.workspaceId,
      input.profileFactId,
      input.workspaceId,
    );
}

export function affectedTargets(
  sqlite: Database.Database,
  workspaceId: string,
  profileFactId: string,
): { documentIds: string[]; assessmentIds: string[] } {
  const rows = sqlite
    .prepare(
      `SELECT DISTINCT document_id FROM generated_document_facts
       WHERE workspace_id = ? AND profile_fact_id = ? ORDER BY document_id`,
    )
    .all(workspaceId, profileFactId) as { document_id: string }[];
  return {
    documentIds: rows.map((row) => row.document_id),
    // Assessments are represented by linked opportunities when they are
    // introduced. No inferred or substring-based matches are used here.
    assessmentIds: [],
  };
}

export function flagTargetsForReview(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    entityType: "document" | "assessment" | "evidence_file";
    entityId: string;
    reason: string;
    detail: unknown;
  },
): string | null {
  const existing = sqlite
    .prepare(
      `SELECT id FROM review_flags WHERE workspace_id = ? AND entity_type = ? AND entity_id = ?
       AND reason = ? AND status = 'open' LIMIT 1`,
    )
    .get(input.workspaceId, input.entityType, input.entityId, input.reason) as
    | { id: string }
    | undefined;
  if (existing) return null;
  const id = crypto.randomUUID();
  const result = sqlite
    .prepare(
      `INSERT INTO review_flags
         (id, workspace_id, entity_type, entity_id, reason, detail_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .run(
      id,
      input.workspaceId,
      input.entityType,
      input.entityId,
      input.reason,
      JSON.stringify(input.detail ?? null),
      new Date().toISOString(),
    );
  return result.changes > 0 ? id : null;
}

export function flagFactDependents(
  sqlite: Database.Database,
  workspaceId: string,
  profileFactId: string,
  reason: string,
  detail: unknown,
): number {
  const targets = affectedTargets(sqlite, workspaceId, profileFactId);
  let count = 0;
  for (const documentId of targets.documentIds) {
    const flagId = flagTargetsForReview(sqlite, {
      workspaceId,
      entityType: "document",
      entityId: documentId,
      reason,
      detail: { ...(typeof detail === "object" && detail ? detail : {}), profileFactId },
    });
    if (flagId) count += 1;
  }
  return count;
}

export function flagDeselectedBoxFiles(
  sqlite: Database.Database,
  workspaceId: string,
  boxFileIds: string[],
): number {
  const uniqueIds = [...new Set(boxFileIds)];
  if (uniqueIds.length === 0) return 0;
  let count = 0;
  for (const boxFileId of uniqueIds) {
    const files = sqlite
      .prepare(
        `SELECT id FROM evidence_files WHERE workspace_id = ? AND box_file_id = ?`,
      )
      .all(workspaceId, boxFileId) as { id: string }[];
    for (const file of files) {
      if (
        flagTargetsForReview(sqlite, {
          workspaceId,
          entityType: "evidence_file",
          entityId: file.id,
          reason: "evidence_deselected",
          detail: { boxFileId },
        })
      ) {
        count += 1;
      }
      const facts = sqlite
        .prepare(
          `SELECT DISTINCT profile_fact_id FROM fact_evidence
           WHERE workspace_id = ? AND evidence_file_id = ?`,
        )
        .all(workspaceId, file.id) as { profile_fact_id: string }[];
      for (const fact of facts) {
        count += flagFactDependents(
          sqlite,
          workspaceId,
          fact.profile_fact_id,
          "evidence_deselected",
          { evidenceFileId: file.id, boxFileId },
        );
      }
    }
  }
  return count;
}

export function listReviewFlags(
  sqlite: Database.Database,
  workspaceId: string,
  status = "open",
): ReviewFlag[] {
  const rows = sqlite
    .prepare(
      `SELECT * FROM review_flags WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC, id DESC`,
    )
    .all(workspaceId, status) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    reason: String(row.reason),
    detail: parseJson(String(row.detail_json)),
    status: String(row.status),
    createdAt: String(row.created_at),
    resolvedAt: typeof row.resolved_at === "string" ? row.resolved_at : null,
  }));
}

/**
 * Called after a new file version is fully indexed. Existing confirmed facts
 * stay intact; only affected records are flagged, using stored IDs.
 */
export function flagEvidenceVersionConflicts(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    boxFileId: string;
    newEvidenceFileId: string;
    newBoxVersion: string;
  },
): number {
  const newItems = sqlite
    .prepare(
      `SELECT id, text FROM evidence_items WHERE evidence_file_id = ? AND status = 'active' ORDER BY rowid`,
    )
    .all(input.newEvidenceFileId) as { id: string; text: string }[];
  const newText = normalize(newItems.map((item) => item.text).join(" "));
  const oldVersions = sqlite
    .prepare(
      `SELECT id, box_version FROM evidence_files WHERE workspace_id = ? AND box_file_id = ?
       AND id != ? AND status = 'indexed'`,
    )
    .all(input.workspaceId, input.boxFileId, input.newEvidenceFileId) as {
    id: string;
    box_version: string;
  }[];
  const facts = new Map<string, { oldFileId: string; oldVersion: string; itemId: string; text: string }>();
  for (const old of oldVersions) {
    const rows = sqlite
      .prepare(
        `SELECT fe.profile_fact_id, fe.evidence_item_id, ei.text
         FROM fact_evidence fe JOIN evidence_items ei ON ei.id = fe.evidence_item_id
         WHERE fe.workspace_id = ? AND fe.evidence_file_id = ? AND fe.relationship = 'supports'`,
      )
      .all(input.workspaceId, old.id) as {
      profile_fact_id: string;
      evidence_item_id: string;
      text: string;
    }[];
    for (const row of rows) {
      if (!facts.has(row.profile_fact_id)) {
        facts.set(row.profile_fact_id, {
          oldFileId: old.id,
          oldVersion: old.box_version,
          itemId: row.evidence_item_id,
          text: row.text,
        });
      }
    }
  }
  let flagged = 0;
  for (const [factId, old] of facts) {
    const excerpt = normalize(old.text).slice(0, 500);
    if (!excerpt || newText.includes(excerpt)) continue;
    if (newItems[0]) {
      try {
        linkFactEvidence(sqlite, {
          workspaceId: input.workspaceId,
          profileFactId: factId,
          evidenceItemId: newItems[0].id,
          evidenceFileId: input.newEvidenceFileId,
          boxVersion: input.newBoxVersion,
          relationship: "conflicts",
          sourceLocation: null,
        });
      } catch {
        // A conflict can still be reviewed even if no source item was retained.
      }
    }
    flagged += flagFactDependents(
      sqlite,
      input.workspaceId,
      factId,
      "evidence_version_changed",
      {
        boxFileId: input.boxFileId,
        previousVersion: old.oldVersion,
        newVersion: input.newBoxVersion,
        previousEvidenceFileId: old.oldFileId,
        newEvidenceFileId: input.newEvidenceFileId,
      },
    );
  }
  return flagged;
}
