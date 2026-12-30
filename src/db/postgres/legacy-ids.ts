import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { PgQueryable } from "@/modules/profile/postgres";

export type LegacyEntityType =
  | "workspace"
  | "owner_credential"
  | "profile"
  | "profile_fact"
  | "track"
  | "evidence_file"
  | "evidence_item"
  | "fact_evidence"
  | "review_flag"
  | "opportunity"
  | "source_observation"
  | "business_signal"
  | "provider_contribution"
  | "generated_document"
  | "packet"
  | "document_revision"
  | "usage_ledger"
  | "job"
  | "run"
  | "outbox"
  | "worker_lease";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isCanonicalUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** A fixed, allow-listed target table for allocation. */
const ENTITY_TABLES: Record<LegacyEntityType, string> = {
  workspace: "workspaces",
  owner_credential: "users",
  profile: "profiles",
  profile_fact: "profile_facts",
  track: "tracks",
  evidence_file: "evidence_files",
  evidence_item: "evidence_items",
  fact_evidence: "fact_evidence",
  review_flag: "review_flags",
  opportunity: "opportunities",
  source_observation: "source_observations",
  business_signal: "business_signals",
  provider_contribution: "provider_contributions",
  generated_document: "generated_documents",
  packet: "packets",
  document_revision: "document_revisions",
  usage_ledger: "usage_ledger",
  job: "jobs",
  run: "runs",
  outbox: "outbox",
  worker_lease: "worker_leases",
};

/**
 * Resolve a legacy alias within one authenticated workspace. A valid UUID that
 * is not an alias is returned as-is; every caller must still scope the entity
 * read or write by workspace. A non-UUID is never treated as an identifier
 * without an alias in that workspace.
 */
export async function resolveLegacyIdentifier(
  db: PgQueryable,
  workspaceId: string,
  entityType: LegacyEntityType,
  identifier: string,
): Promise<string | null> {
  const alias = await db.query<{ entity_id: string }>(
    `SELECT entity_id FROM legacy_aliases
      WHERE workspace_id = $1 AND entity_type = $2 AND legacy_id = $3`,
    [workspaceId, entityType, identifier],
  );
  if (alias.rows[0]) return alias.rows[0].entity_id;
  return isCanonicalUuid(identifier) ? identifier : null;
}

export type AllocatedLegacyId = {
  entityId: string;
  preserved: boolean;
  aliasCreated: boolean;
  collision: boolean;
};

/**
 * Allocate or reuse a deterministic mapped UUID. Allocation is persisted in
 * legacy_aliases, so a repeated import resolves the same target row. A
 * canonical UUID is retained only when it does not collide in that target
 * table. No arbitrary text is cast to a UUID.
 *
 * This function is for the trusted import transaction only. Runtime callers
 * use resolveLegacyIdentifier with a workspace scope.
 */
export async function allocateLegacyId(
  client: PoolClient,
  input: {
    workspaceId: string;
    entityType: Exclude<LegacyEntityType, "workspace">;
    legacyId: string;
  },
): Promise<AllocatedLegacyId> {
  const existing = await client.query<{ entity_id: string; preserved: boolean }>(
    `SELECT entity_id, preserved FROM legacy_aliases
      WHERE workspace_id = $1 AND entity_type = $2 AND legacy_id = $3`,
    [input.workspaceId, input.entityType, input.legacyId],
  );
  if (existing.rows[0]) {
    return {
      entityId: existing.rows[0].entity_id,
      preserved: existing.rows[0].preserved,
      aliasCreated: false,
      collision: false,
    };
  }

  const table = ENTITY_TABLES[input.entityType];
  let entityId = isCanonicalUuid(input.legacyId) ? input.legacyId : randomUUID();
  let preserved = entityId === input.legacyId;
  let collision = false;

  if (preserved) {
    const collisionCheck = await client.query(`SELECT 1 FROM ${table} WHERE id = $1`, [entityId]);
    if (collisionCheck.rowCount) {
      entityId = randomUUID();
      preserved = false;
      collision = true;
    }
  }

  const alias = await client.query(
    `INSERT INTO legacy_aliases
       (workspace_id, entity_type, legacy_id, entity_id, preserved)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (workspace_id, entity_type, legacy_id) DO NOTHING
     RETURNING entity_id`,
    [input.workspaceId, input.entityType, input.legacyId, entityId, preserved],
  );
  if (!alias.rowCount) {
    // Another import allocated this key in a concurrent transaction. Re-read
    // the persisted decision so we never create two target rows for one row.
    const raced = await client.query<{ entity_id: string; preserved: boolean }>(
      `SELECT entity_id, preserved FROM legacy_aliases
        WHERE workspace_id = $1 AND entity_type = $2 AND legacy_id = $3`,
      [input.workspaceId, input.entityType, input.legacyId],
    );
    if (!raced.rows[0]) throw new Error("Legacy identifier allocation did not persist");
    return {
      entityId: raced.rows[0].entity_id,
      preserved: raced.rows[0].preserved,
      aliasCreated: false,
      collision,
    };
  }

  return { entityId, preserved, aliasCreated: true, collision };
}
