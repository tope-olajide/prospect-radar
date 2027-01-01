import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { resolveLegacyIdentifier } from "@/db/postgres/legacy-ids";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";

export type StagingFactStatus = "proposed" | "confirmed" | "rejected";
export type PgQueryable = Pool | PoolClient;

export interface StagingProfileDto {
  id: string;
  displayName: string | null;
  headline: string | null;
  location: string | null;
  timezone: string;
  summary: string | null;
  aiProcessingConsent: boolean;
  updatedAt: string;
}

export interface StagingProfileFactDto {
  id: string;
  type: string;
  key: string;
  value: unknown;
  sourceType: string;
  evidenceItemId: string | null;
  legacyEvidenceItemId: string | null;
  confidence: number;
  status: StagingFactStatus;
  confirmedAt: string | null;
  checkedAt: string;
}

type ProfileRow = {
  id: string;
  display_name: string | null;
  headline: string | null;
  location: string | null;
  timezone: string;
  summary: string | null;
  ai_processing_consent: boolean;
  updated_at: Date;
};

type FactRow = {
  id: string;
  type: string;
  key: string;
  value_json: unknown;
  source_type: string;
  evidence_item_id: string | null;
  legacy_evidence_item_id: string | null;
  confidence: string;
  status: StagingFactStatus;
  confirmed_at: Date | null;
  checked_at: Date;
};

const FACT_COLUMNS = `id, type, key, value_json, source_type, evidence_item_id,
  legacy_evidence_item_id, confidence, status, confirmed_at, checked_at`;

function toProfileDto(row: ProfileRow): StagingProfileDto {
  return {
    id: row.id,
    displayName: row.display_name,
    headline: row.headline,
    location: row.location,
    timezone: row.timezone,
    summary: row.summary,
    aiProcessingConsent: row.ai_processing_consent,
    updatedAt: row.updated_at.toISOString(),
  };
}

function toFactDto(row: FactRow): StagingProfileFactDto {
  const confidence = Number(row.confidence);
  return {
    id: row.id,
    type: row.type,
    key: row.key,
    value: row.value_json,
    sourceType: row.source_type,
    evidenceItemId: row.evidence_item_id,
    legacyEvidenceItemId: row.legacy_evidence_item_id,
    confidence: Number.isFinite(confidence) ? confidence : 0,
    status: row.status,
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    checkedAt: row.checked_at.toISOString(),
  };
}

export async function getStagingProfile(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<StagingProfileDto | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<ProfileRow>(
      `SELECT id, display_name, headline, location, timezone, summary,
              ai_processing_consent, updated_at
         FROM profiles WHERE workspace_id = $1`,
      [tenant.workspaceId],
    );
    return result.rows[0] ? toProfileDto(result.rows[0]) : null;
  });
}

export async function listStagingProfileFacts(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<StagingProfileFactDto[]> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<FactRow>(
      `SELECT f.id, f.type, f.key, f.value_json, f.source_type, f.evidence_item_id,
              f.legacy_evidence_item_id, f.confidence, f.status, f.confirmed_at, f.checked_at
         FROM profile_facts f
        WHERE f.workspace_id = $1
        ORDER BY f.checked_at DESC, f.id DESC`,
      [tenant.workspaceId],
    );
    return result.rows.map(toFactDto);
  });
}

export async function createStagingManualFact(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: { type: string; key: string; value: unknown },
): Promise<StagingProfileFactDto | null> {
  const { workspaceId } = tenant;
  return withPostgresTransaction(pool, tenant, async (client) => {
    const profile = await client.query<{ id: string }>(
      "SELECT id FROM profiles WHERE workspace_id = $1",
      [workspaceId],
    );
    if (!profile.rows[0]) return null;

    const duplicate = await client.query(
      `SELECT 1
         FROM profile_facts
        WHERE workspace_id = $1
          AND profile_id = $2
          AND type = $3
          AND status = 'confirmed'
          AND lower(btrim(key)) = lower(btrim($4))
        LIMIT 1`,
      [workspaceId, profile.rows[0].id, input.type, input.key],
    );
    if (duplicate.rows[0]) throw new StagingProfileFactConflictError();

    const now = new Date();
    try {
      const inserted = await client.query<FactRow>(
        `INSERT INTO profile_facts
           (id, workspace_id, profile_id, type, key, value_json, source_type,
            evidence_item_id, legacy_evidence_item_id, confidence, status,
            confirmed_at, checked_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'manual', NULL, NULL, '1', 'confirmed', $7, $7)
         RETURNING ${FACT_COLUMNS}`,
        [
          randomUUID(),
          workspaceId,
          profile.rows[0].id,
          input.type,
          input.key,
          JSON.stringify(input.value),
          now,
        ],
      );
      return toFactDto(inserted.rows[0]);
    } catch (error) {
      if (isUniqueViolation(error)) throw new StagingProfileFactConflictError();
      throw error;
    }
  });
}

export async function createStagingProposedFactsWithClient(
  client: PoolClient,
  tenant: PostgresTenantContext,
  facts: Array<{ type: string; key: string; value: unknown; confidence: number }>,
  options?: { evidenceItemId?: string | null },
): Promise<StagingProfileFactDto[]> {
  if (facts.length === 0) return [];
  const profile = await client.query<{ id: string }>(
    "SELECT id FROM profiles WHERE workspace_id = $1",
    [tenant.workspaceId],
  );
  if (!profile.rows[0]) return [];
  const inserted: StagingProfileFactDto[] = [];
  for (const fact of facts) {
    const now = new Date();
    const result = await client.query<FactRow>(
      `INSERT INTO profile_facts
         (id, workspace_id, profile_id, type, key, value_json, source_type,
          evidence_item_id, legacy_evidence_item_id, confidence, status,
          confirmed_at, checked_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'gemini', $9, NULL, $7, 'proposed', NULL, $8)
       RETURNING ${FACT_COLUMNS}`,
      [
        randomUUID(),
        tenant.workspaceId,
        profile.rows[0].id,
        fact.type,
        fact.key,
        JSON.stringify(fact.value),
        String(fact.confidence),
        now,
        options?.evidenceItemId ?? null,
      ],
    );
    inserted.push(toFactDto(result.rows[0]));
  }
  return inserted;
}

export async function decideStagingProfileFact(
  pool: Pool,
  tenant: PostgresTenantContext,
  identifier: string,
  decision: "confirm" | "edit" | "reject",
  value?: unknown,
): Promise<StagingProfileFactDto | null> {
  if (decision === "edit" && value === undefined) {
    throw new Error("Edited value is required");
  }

  const { workspaceId } = tenant;
  return withPostgresTransaction(pool, tenant, async (client) => {
    const factId = await resolveLegacyIdentifier(
      client,
      workspaceId,
      "profile_fact",
      identifier,
    );
    if (!factId) return null;
    if (decision !== "reject") {
      const target = await client.query<{ type: string; key: string }>(
        `SELECT type, key FROM profile_facts
          WHERE id = $1 AND workspace_id = $2`,
        [factId, workspaceId],
      );
      if (!target.rows[0]) return null;
      const duplicate = await client.query(
        `SELECT 1
           FROM profile_facts
          WHERE workspace_id = $1
            AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = $1)
            AND type = $2
            AND status = 'confirmed'
            AND lower(btrim(key)) = lower(btrim($3))
            AND id <> $4
          LIMIT 1`,
        [workspaceId, target.rows[0].type, target.rows[0].key, factId],
      );
      if (duplicate.rows[0]) throw new StagingProfileFactConflictError();
    }

    const now = new Date();
    try {
      const result =
        decision === "reject"
          ? await client.query<FactRow>(
              `UPDATE profile_facts
                  SET status = 'rejected', confirmed_at = NULL, checked_at = $2
                WHERE id = $1 AND workspace_id = $3
                  AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = $3)
                RETURNING ${FACT_COLUMNS}`,
              [factId, now, workspaceId],
            )
          : decision === "edit"
            ? await client.query<FactRow>(
                `UPDATE profile_facts
                    SET value_json = $2, status = 'confirmed', confirmed_at = $3, checked_at = $3
                  WHERE id = $1 AND workspace_id = $4
                    AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = $4)
                  RETURNING ${FACT_COLUMNS}`,
                [factId, JSON.stringify(value), now, workspaceId],
              )
            : await client.query<FactRow>(
                `UPDATE profile_facts
                    SET status = 'confirmed', confirmed_at = $2, checked_at = $2
                  WHERE id = $1 AND workspace_id = $3
                    AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = $3)
                  RETURNING ${FACT_COLUMNS}`,
                [factId, now, workspaceId],
              );
      return result.rows[0] ? toFactDto(result.rows[0]) : null;
    } catch (error) {
      if (isUniqueViolation(error)) throw new StagingProfileFactConflictError();
      throw error;
    }
  });
}

export class StagingProfileFactConflictError extends Error {
  constructor() {
    super("A confirmed fact with this label already exists.");
    this.name = "StagingProfileFactConflictError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

export type StagingProfileUpdate = {
  displayName?: string | null;
  headline?: string | null;
  location?: string | null;
  timezone?: string;
  summary?: string | null;
  aiProcessingConsent?: boolean;
};

export type StagingProfileUpdateResult =
  | { kind: "not_found" }
  | { kind: "stale" }
  | { kind: "ok"; profile: StagingProfileDto };

export async function updateStagingProfile(
  pool: Pool,
  tenant: PostgresTenantContext,
  expectedVersion: string,
  fields: StagingProfileUpdate,
): Promise<StagingProfileUpdateResult> {
  const { workspaceId } = tenant;
  return withPostgresTransaction(pool, tenant, async (client) => {
    const existing = await client.query<ProfileRow>(
      `SELECT id, display_name, headline, location, timezone, summary,
              ai_processing_consent, updated_at
         FROM profiles WHERE workspace_id = $1 FOR UPDATE`,
      [workspaceId],
    );
    const row = existing.rows[0];
    if (!row) return { kind: "not_found" };
    if (row.updated_at.toISOString() !== expectedVersion) return { kind: "stale" };

    const next = {
      displayName: fields.displayName !== undefined ? fields.displayName : row.display_name,
      headline: fields.headline !== undefined ? fields.headline : row.headline,
      location: fields.location !== undefined ? fields.location : row.location,
      timezone: fields.timezone ?? row.timezone,
      summary: fields.summary !== undefined ? fields.summary : row.summary,
      aiProcessingConsent:
        fields.aiProcessingConsent !== undefined
          ? fields.aiProcessingConsent
          : row.ai_processing_consent,
    };
    const updated = await client.query<ProfileRow>(
      `UPDATE profiles
          SET display_name = $2, headline = $3, location = $4, timezone = $5,
              summary = $6, ai_processing_consent = $7, updated_at = now()
        WHERE id = $1 AND workspace_id = $8
        RETURNING id, display_name, headline, location, timezone, summary,
                  ai_processing_consent, updated_at`,
      [
        row.id,
        next.displayName,
        next.headline,
        next.location,
        next.timezone,
        next.summary,
        next.aiProcessingConsent,
        workspaceId,
      ],
    );
    return { kind: "ok", profile: toProfileDto(updated.rows[0]) };
  });
}
