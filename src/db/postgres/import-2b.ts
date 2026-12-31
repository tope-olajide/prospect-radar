import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { withPostgresTransaction } from "./pool";
import { allocateLegacyId, type LegacyEntityType } from "./legacy-ids";
import { syncProviderContributionRefsWithClient } from "@/modules/gemini/contributions";
import {
  LEGACY_2B_TABLES,
  LegacySnapshot2BError,
  readLegacySnapshot2B,
  type LegacyRow2B,
  type LegacySnapshot2B,
  type LegacyTable2B,
} from "./snapshot-2b";

export type Import2BCounts = Record<LegacyTable2B, number>;
export type Import2BDigests = Record<LegacyTable2B, string>;

export type Import2BReport = {
  batch: "2B";
  dryRun: boolean;
  verified: true;
  counts: { source: Import2BCounts; target: Import2BCounts };
  digests: Import2BDigests;
  identifiers: {
    preserved: number;
    assigned: number;
    aliasesCreated: number;
    collisions: number;
  };
  evidenceLinks: { linked: number; alreadyLinked: number; unresolved: number };
};

export class LegacyImport2BError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyImport2BError";
  }
}

const IMPORT_LOCK_ID = 7302002;

class DryRunRollback extends Error {
  constructor(readonly report: Import2BReport) {
    super("Dry run complete");
  }
}

type IdentifierTotals = Import2BReport["identifiers"];

export async function importLegacy2B(
  pool: Pool,
  options: { sourcePath: string; dryRun?: boolean },
): Promise<Import2BReport> {
  let snapshot: LegacySnapshot2B;
  try {
    snapshot = readLegacySnapshot2B(options.sourcePath);
  } catch (error) {
    if (error instanceof LegacySnapshot2BError) {
      throw new LegacyImport2BError(error.message);
    }
    throw error;
  }

  const dryRun = options.dryRun ?? false;
  try {
    const report = await withPostgresTransaction(pool, null, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock($1)", [IMPORT_LOCK_ID]);
      const verified = await importSnapshot(client, snapshot, dryRun);
      if (dryRun) throw new DryRunRollback(verified);
      return verified;
    });
    return report;
  } catch (error) {
    if (error instanceof DryRunRollback) return error.report;
    throw error;
  }
}

type ImportContext = {
  client: PoolClient;
  snapshot: LegacySnapshot2B;
  identifiers: IdentifierTotals;
};

type ImportEntityType = Exclude<LegacyEntityType, "workspace">;

function fail(message: string): never {
  throw new LegacyImport2BError(message);
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") fail(`${label} must be a non-empty string`);
  return value;
}

function optionalString(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") fail(`${label} must be a string when present`);
  return value;
}

function requiredDate(value: unknown, label: string): string {
  const text = requiredString(value, label);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) fail(`${label} is not a valid date`);
  return date.toISOString();
}

function optionalDate(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  return requiredDate(value, label);
}

function requiredInteger(value: unknown, label: string): number {
  const parsed = typeof value === "number" ? value : Number(requiredString(value, label));
  if (!Number.isInteger(parsed)) fail(`${label} must be an integer`);
  return parsed;
}

function optionalInteger(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  return requiredInteger(value, label);
}

function optionalNumber(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(requiredString(value, label));
  if (!Number.isFinite(parsed)) fail(`${label} must be a finite number`);
  return parsed;
}

function requiredBoolean(value: unknown, label: string): boolean {
  if (value === true || value === 1 || value === "1" || value === "true") return true;
  if (value === false || value === 0 || value === "0" || value === "false") return false;
  fail(`${label} must be boolean-like`);
}

function parseJson(value: unknown, label: string): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      fail(`${label} is not valid JSON`);
    }
  }
  if (value !== null && typeof value === "object") return value;
  fail(`${label} must contain JSON`);
}

function jsonOrNull(value: unknown, label: string): unknown | null {
  if (value === null || value === undefined || value === "") return null;
  return parseJson(value, label);
}

function jsonOrDefault(value: unknown, label: string, fallback: unknown): unknown {
  if (value === null || value === undefined || value === "") return fallback;
  return parseJson(value, label);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, canonicalize((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

async function targetWorkspace(client: PoolClient, legacyWorkspaceId: string): Promise<string> {
  const result = await client.query<{ entity_id: string }>(
    `SELECT entity_id FROM legacy_aliases
      WHERE entity_type = 'workspace' AND legacy_id = $1`,
    [legacyWorkspaceId],
  );
  if (result.rows.length !== 1) {
    fail(`Workspace ${legacyWorkspaceId} was not imported`);
  }
  return result.rows[0].entity_id;
}

async function resolveAlias(
  client: PoolClient,
  workspaceId: string,
  entityType: LegacyEntityType,
  legacyId: string,
): Promise<string> {
  const result = await client.query<{ entity_id: string }>(
    `SELECT entity_id FROM legacy_aliases
      WHERE workspace_id = $1 AND entity_type = $2 AND legacy_id = $3`,
    [workspaceId, entityType, legacyId],
  );
  if (result.rows.length !== 1) {
    fail(`Cannot resolve ${entityType} ${legacyId} in its workspace`);
  }
  return result.rows[0].entity_id;
}

async function optionalAlias(
  client: PoolClient,
  workspaceId: string,
  entityType: LegacyEntityType,
  legacyId: string | null,
): Promise<string | null> {
  return legacyId === null ? null : resolveAlias(client, workspaceId, entityType, legacyId);
}

async function aliasLocation(
  client: PoolClient,
  entityType: LegacyEntityType,
  legacyId: string,
): Promise<{ entityId: string; workspaceId: string }> {
  const result = await client.query<{ entity_id: string; workspace_id: string }>(
    `SELECT entity_id, workspace_id FROM legacy_aliases
      WHERE entity_type = $1 AND legacy_id = $2`,
    [entityType, legacyId],
  );
  if (result.rows.length !== 1) {
    fail(`Cannot uniquely resolve ${entityType} ${legacyId}`);
  }
  return { entityId: result.rows[0].entity_id, workspaceId: result.rows[0].workspace_id };
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

async function storeRow(input: {
  client: PoolClient;
  identifiers: IdentifierTotals;
  table: LegacyTable2B;
  entityType?: ImportEntityType;
  workspaceId: string;
  sourceRow: LegacyRow2B;
  values: Record<string, unknown>;
  naturalKey?: string[];
}): Promise<string | undefined> {
  const { client, table, workspaceId, sourceRow, values, naturalKey } = input;
  values.workspace_id = workspaceId;
  values.legacy_record_json = sourceRow;

  let targetId: string | undefined;
  let where: string;
  let whereValues: unknown[];

  if (naturalKey) {
    where = naturalKey
      .map((column, index) => `${quoteIdentifier(column)} = $${index + 1}`)
      .join(" AND ");
    whereValues = naturalKey.map((column) => values[column]);
    if (whereValues.some((value) => value === undefined)) {
      fail(`${table} is missing a natural-key value`);
    }
  } else {
    if (!input.entityType) fail(`${table} requires an entity type for alias allocation`);
    const legacyId = requiredString(sourceRow.id, `${table}.id`);
    const allocated = await allocateLegacyId(client, {
      workspaceId,
      entityType: input.entityType,
      legacyId,
    });
    targetId = allocated.entityId;
    values.id = targetId;
    if (allocated.preserved) input.identifiers.preserved += 1;
    else input.identifiers.assigned += 1;
    if (allocated.aliasCreated) input.identifiers.aliasesCreated += 1;
    if (allocated.collision) input.identifiers.collisions += 1;
    where = `"id" = $1 AND "workspace_id" = $2`;
    whereValues = [targetId, workspaceId];
  }

  const existing = await client.query<{ legacy_record_json: unknown }>(
    `SELECT legacy_record_json FROM ${quoteIdentifier(table)} WHERE ${where}`,
    whereValues,
  );
  if (existing.rows.length > 0) {
    if (canonicalJson(existing.rows[0].legacy_record_json) !== canonicalJson(sourceRow)) {
      fail(`A target ${table} row has changed since import; refusing to overwrite it`);
    }
    return targetId;
  }

  const entries = Object.entries(values).filter(([, value]) => value !== undefined);
  const columns = entries.map(([column]) => quoteIdentifier(column)).join(", ");
  const placeholders = entries.map((_, index) => `$${index + 1}`).join(", ");
  const parameters = entries.map(([column, value]) =>
    column.endsWith("_json") || column === "legacy_record_json"
      ? JSON.stringify(value)
      : value,
  );
  try {
    await client.query(
      `INSERT INTO ${quoteIdentifier(table)} (${columns}) VALUES (${placeholders})`,
      parameters,
    );
  } catch (error) {
    const types = entries
      .map(([column, value]) => `${column}=${value === null ? "null" : typeof value}`)
      .join(", ");
    fail(
      `Writing ${table} failed: ${error instanceof Error ? error.message : "unknown error"} (${types})`,
    );
  }
  return targetId;
}

function rowsDigest(rows: unknown[]): string {
  const canonical = rows.map(canonicalJson).sort();
  return createHash("sha256").update(`[${canonical.join(",")}]`).digest("hex");
}

/**
 * Imported evidence files pre-date customer-specific Box authorization. Assign
 * them to an explicitly non-usable per-workspace placeholder connection, the
 * same representation migration 0010 gives pre-existing staging evidence rows.
 */
async function ensureLegacyBoxConnection(
  client: PoolClient,
  workspaceId: string,
): Promise<string> {
  const subject = `legacy:${workspaceId}`;
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM box_connections
      WHERE workspace_id = $1 AND provider_subject = $2`,
    [workspaceId, subject],
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const owner = await client.query<{ user_id: string }>(
    `SELECT user_id FROM workspace_memberships
      WHERE workspace_id = $1
      ORDER BY (role = 'owner') DESC, created_at
      LIMIT 1`,
    [workspaceId],
  );
  const ownerUserId = owner.rows[0]?.user_id;
  if (!ownerUserId) {
    fail(`Workspace ${workspaceId} has no member to own imported legacy evidence`);
  }

  await client.query(
    `INSERT INTO box_connections
       (id, workspace_id, owner_user_id, provider_subject, encrypted_access_token,
        encrypted_refresh_token, token_key_id, scopes_json, status, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, '', NULL, 'legacy', '[]'::jsonb,
             'legacy', now(), now())
     ON CONFLICT (workspace_id, provider_subject) DO NOTHING`,
    [workspaceId, ownerUserId, subject],
  );
  const created = await client.query<{ id: string }>(
    `SELECT id FROM box_connections
      WHERE workspace_id = $1 AND provider_subject = $2`,
    [workspaceId, subject],
  );
  if (!created.rows[0]) {
    fail(`Unable to create legacy Box connection for workspace ${workspaceId}`);
  }
  return created.rows[0].id;
}

async function importEvidence(ctx: ImportContext): Promise<void> {
  for (const [index, row] of ctx.snapshot.evidence_files.entries()) {
    const label = `evidence_files[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "evidence_files",
      entityType: "evidence_file",
      workspaceId,
      sourceRow: row,
      values: {
        box_connection_id: await ensureLegacyBoxConnection(ctx.client, workspaceId),
        box_file_id: requiredString(row.box_file_id, `${label}.box_file_id`),
        box_version: requiredString(row.box_version, `${label}.box_version`),
        folder_id: requiredString(row.folder_id, `${label}.folder_id`),
        name: requiredString(row.name, `${label}.name`),
        mime: requiredString(row.mime, `${label}.mime`),
        size: requiredInteger(row.size, `${label}.size`),
        checksum: optionalString(row.checksum, `${label}.checksum`),
        indexed_at: optionalDate(row.indexed_at, `${label}.indexed_at`),
        status: requiredString(row.status, `${label}.status`),
        last_seen_at: requiredDate(row.last_seen_at, `${label}.last_seen_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.evidence_items.entries()) {
    const label = `evidence_items[${index}]`;
    const fileId = requiredString(row.evidence_file_id, `${label}.evidence_file_id`);
    const file = await aliasLocation(ctx.client, "evidence_file", fileId);
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "evidence_items",
      entityType: "evidence_item",
      workspaceId: file.workspaceId,
      sourceRow: row,
      values: {
        evidence_file_id: file.entityId,
        type: requiredString(row.type, `${label}.type`),
        text: requiredString(row.text, `${label}.text`),
        source_location_json: parseJson(row.source_location_json, `${label}.source_location_json`),
        confidence: requiredString(row.confidence, `${label}.confidence`),
        status: requiredString(row.status, `${label}.status`),
        content_hash: requiredString(row.content_hash, `${label}.content_hash`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.fact_evidence.entries()) {
    const label = `fact_evidence[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "fact_evidence",
      entityType: "fact_evidence",
      workspaceId,
      sourceRow: row,
      values: {
        profile_fact_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "profile_fact",
          requiredString(row.profile_fact_id, `${label}.profile_fact_id`),
        ),
        evidence_item_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "evidence_item",
          requiredString(row.evidence_item_id, `${label}.evidence_item_id`),
        ),
        evidence_file_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "evidence_file",
          requiredString(row.evidence_file_id, `${label}.evidence_file_id`),
        ),
        box_version: requiredString(row.box_version, `${label}.box_version`),
        relationship: requiredString(row.relationship, `${label}.relationship`),
        source_location_json: parseJson(row.source_location_json, `${label}.source_location_json`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.review_flags.entries()) {
    const label = `review_flags[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "review_flags",
      entityType: "review_flag",
      workspaceId,
      sourceRow: row,
      values: {
        entity_type: requiredString(row.entity_type, `${label}.entity_type`),
        entity_id: requiredString(row.entity_id, `${label}.entity_id`),
        reason: requiredString(row.reason, `${label}.reason`),
        detail_json: parseJson(row.detail_json, `${label}.detail_json`),
        status: requiredString(row.status, `${label}.status`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        resolved_at: optionalDate(row.resolved_at, `${label}.resolved_at`),
      },
    });
  }
}

async function importOpportunities(ctx: ImportContext): Promise<void> {
  for (const [index, row] of ctx.snapshot.opportunities.entries()) {
    const label = `opportunities[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "opportunities",
      entityType: "opportunity",
      workspaceId,
      sourceRow: row,
      values: {
        title: requiredString(row.title, `${label}.title`),
        url: requiredString(row.url, `${label}.url`),
        canonical_url: optionalString(row.canonical_url, `${label}.canonical_url`),
        external_id: optionalString(row.external_id, `${label}.external_id`),
        provider: optionalString(row.provider, `${label}.provider`),
        source: requiredString(row.source, `${label}.source`),
        type: requiredString(row.type, `${label}.type`),
        organization: optionalString(row.organization, `${label}.organization`),
        description: optionalString(row.description, `${label}.description`),
        location: optionalString(row.location, `${label}.location`),
        work_mode: optionalString(row.work_mode, `${label}.work_mode`),
        compensation_json: jsonOrNull(row.compensation_json, `${label}.compensation_json`),
        status: requiredString(row.status, `${label}.status`),
        stage: requiredString(row.stage, `${label}.stage`),
        availability: requiredString(row.availability, `${label}.availability`),
        classification: optionalString(row.classification, `${label}.classification`),
        priority: optionalString(row.priority, `${label}.priority`),
        score: optionalNumber(row.score, `${label}.score`),
        score_json: jsonOrNull(row.score_json, `${label}.score_json`),
        explanation: optionalString(row.explanation, `${label}.explanation`),
        requirements_json: jsonOrNull(row.requirements_json, `${label}.requirements_json`),
        project_details_json: jsonOrDefault(row.project_details_json, `${label}.project_details_json`, {}),
        eligibility_json: jsonOrDefault(row.eligibility_json, `${label}.eligibility_json`, {}),
        submission_rules: optionalString(row.submission_rules, `${label}.submission_rules`),
        deliverables_json: jsonOrDefault(row.deliverables_json, `${label}.deliverables_json`, []),
        contact_json: jsonOrNull(row.contact_json, `${label}.contact_json`),
        signal_kind: optionalString(row.signal_kind, `${label}.signal_kind`),
        potential_fit:
          row.potential_fit === null || row.potential_fit === undefined
            ? false
            : requiredBoolean(row.potential_fit, `${label}.potential_fit`),
        next_action: optionalString(row.next_action, `${label}.next_action`),
        published_at: optionalDate(row.published_at, `${label}.published_at`),
        deadline_at: optionalDate(row.deadline_at, `${label}.deadline_at`),
        first_seen_at: optionalDate(row.first_seen_at, `${label}.first_seen_at`),
        verified_at: optionalDate(row.verified_at, `${label}.verified_at`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        updated_at: optionalDate(row.updated_at, `${label}.updated_at`),
        version: requiredInteger(row.version, `${label}.version`),
      },
    });
  }
}

async function importDiscovery(ctx: ImportContext): Promise<void> {
  for (const [index, row] of ctx.snapshot.opportunity_tracks.entries()) {
    const label = `opportunity_tracks[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "opportunity_tracks",
      workspaceId,
      sourceRow: row,
      naturalKey: ["opportunity_id", "track_id"],
      values: {
        opportunity_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "opportunity",
          requiredString(row.opportunity_id, `${label}.opportunity_id`),
        ),
        track_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "track",
          requiredString(row.track_id, `${label}.track_id`),
        ),
        assessment_json: jsonOrDefault(row.assessment_json, `${label}.assessment_json`, {}),
        score: optionalNumber(row.score, `${label}.score`),
        priority: optionalString(row.priority, `${label}.priority`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.source_observations.entries()) {
    const label = `source_observations[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "source_observations",
      entityType: "source_observation",
      workspaceId,
      sourceRow: row,
      values: {
        opportunity_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "opportunity",
          requiredString(row.opportunity_id, `${label}.opportunity_id`),
        ),
        provider: requiredString(row.provider, `${label}.provider`),
        source_url: requiredString(row.source_url, `${label}.source_url`),
        canonical_url: requiredString(row.canonical_url, `${label}.canonical_url`),
        application_url: optionalString(row.application_url, `${label}.application_url`),
        external_id: optionalString(row.external_id, `${label}.external_id`),
        excerpt: requiredString(row.excerpt, `${label}.excerpt`),
        observed_at: requiredDate(row.observed_at, `${label}.observed_at`),
        published_at: optionalDate(row.published_at, `${label}.published_at`),
        verified_at: optionalDate(row.verified_at, `${label}.verified_at`),
        verification_status: requiredString(
          row.verification_status,
          `${label}.verification_status`,
        ),
        primary_source: requiredBoolean(row.primary_source, `${label}.primary_source`),
        signal_type: optionalString(row.signal_type, `${label}.signal_type`),
        direct_request: requiredBoolean(row.direct_request, `${label}.direct_request`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.business_signals.entries()) {
    const label = `business_signals[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "business_signals",
      entityType: "business_signal",
      workspaceId,
      sourceRow: row,
      values: {
        opportunity_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "opportunity",
          requiredString(row.opportunity_id, `${label}.opportunity_id`),
        ),
        kind: requiredString(row.kind, `${label}.kind`),
        title: requiredString(row.title, `${label}.title`),
        excerpt: requiredString(row.excerpt, `${label}.excerpt`),
        source_url: requiredString(row.source_url, `${label}.source_url`),
        observed_at: requiredDate(row.observed_at, `${label}.observed_at`),
        contact_json: jsonOrNull(row.contact_json, `${label}.contact_json`),
        service_fit_json: jsonOrDefault(row.service_fit_json, `${label}.service_fit_json`, []),
        discovery_question: optionalString(row.discovery_question, `${label}.discovery_question`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.provider_contributions.entries()) {
    const label = `provider_contributions[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    const contributionId = await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "provider_contributions",
      entityType: "provider_contribution",
      workspaceId,
      sourceRow: row,
      values: {
        run_id: await optionalAlias(
          ctx.client,
          workspaceId,
          "run",
          optionalString(row.run_id, `${label}.run_id`),
        ),
        step_key: optionalString(row.step_key, `${label}.step_key`),
        provider: requiredString(row.provider, `${label}.provider`),
        operation: requiredString(row.operation, `${label}.operation`),
        decision: requiredString(row.decision, `${label}.decision`),
        reason: requiredString(row.reason, `${label}.reason`),
        outcome: requiredString(row.outcome, `${label}.outcome`),
        usage_unit: requiredString(row.usage_unit, `${label}.usage_unit`),
        estimated_units: requiredInteger(row.estimated_units, `${label}.estimated_units`),
        actual_units: optionalInteger(row.actual_units, `${label}.actual_units`),
        usage_provenance: requiredString(row.usage_provenance, `${label}.usage_provenance`),
        cache_hit: requiredBoolean(row.cache_hit, `${label}.cache_hit`),
        fixture: requiredBoolean(row.fixture, `${label}.fixture`),
        opportunity_ids_json: parseJson(row.opportunity_ids_json, `${label}.opportunity_ids_json`),
        observation_ids_json: parseJson(row.observation_ids_json, `${label}.observation_ids_json`),
        error_message: optionalString(row.error_message, `${label}.error_message`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
    if (contributionId) {
      await syncProviderContributionRefsWithClient(
        ctx.client,
        workspaceId,
        contributionId,
      );
    }
  }
}

async function importJobs(ctx: ImportContext): Promise<void> {
  for (const [index, row] of ctx.snapshot.jobs.entries()) {
    const label = `jobs[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "jobs",
      entityType: "job",
      workspaceId,
      sourceRow: row,
      values: {
        kind: requiredString(row.kind, `${label}.kind`),
        payload_json: parseJson(row.payload_json, `${label}.payload_json`),
        dedupe_key: requiredString(row.dedupe_key, `${label}.dedupe_key`),
        state: requiredString(row.state, `${label}.state`),
        available_at: requiredDate(row.available_at, `${label}.available_at`),
        lease_owner: optionalString(row.lease_owner, `${label}.lease_owner`),
        lease_until: optionalDate(row.lease_until, `${label}.lease_until`),
        attempts: requiredInteger(row.attempts, `${label}.attempts`),
        last_error: optionalString(row.last_error, `${label}.last_error`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
        lease_token: optionalString(row.lease_token, `${label}.lease_token`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.runs.entries()) {
    const label = `runs[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "runs",
      entityType: "run",
      workspaceId,
      sourceRow: row,
      values: {
        kind: requiredString(row.kind, `${label}.kind`),
        status: requiredString(row.status, `${label}.status`),
        instruction: optionalString(row.instruction, `${label}.instruction`),
        track_ids_json: jsonOrDefault(row.track_ids_json, `${label}.track_ids_json`, []),
        budget_json: jsonOrDefault(row.budget_json, `${label}.budget_json`, {}),
        plan_json: jsonOrDefault(row.plan_json, `${label}.plan_json`, []),
        status_detail: optionalString(row.status_detail, `${label}.status_detail`),
        pause_requested:
          row.pause_requested === null || row.pause_requested === undefined
            ? false
            : requiredBoolean(row.pause_requested, `${label}.pause_requested`),
        cancel_requested:
          row.cancel_requested === null || row.cancel_requested === undefined
            ? false
            : requiredBoolean(row.cancel_requested, `${label}.cancel_requested`),
        started_at: optionalDate(row.started_at, `${label}.started_at`),
        finished_at: optionalDate(row.finished_at, `${label}.finished_at`),
        result_json: jsonOrDefault(row.result_json, `${label}.result_json`, {}),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.run_jobs.entries()) {
    const label = `run_jobs[${index}]`;
    const run = await aliasLocation(
      ctx.client,
      "run",
      requiredString(row.run_id, `${label}.run_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "run_jobs",
      workspaceId: run.workspaceId,
      sourceRow: row,
      naturalKey: ["run_id", "job_id"],
      values: {
        run_id: run.entityId,
        job_id: await resolveAlias(
          ctx.client,
          run.workspaceId,
          "job",
          requiredString(row.job_id, `${label}.job_id`),
        ),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.run_steps.entries()) {
    const label = `run_steps[${index}]`;
    const run = await aliasLocation(
      ctx.client,
      "run",
      requiredString(row.run_id, `${label}.run_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "run_steps",
      workspaceId: run.workspaceId,
      sourceRow: row,
      naturalKey: ["run_id", "step_key"],
      values: {
        run_id: run.entityId,
        step_key: requiredString(row.step_key, `${label}.step_key`),
        status: requiredString(row.status, `${label}.status`),
        step_name: optionalString(row.step_name, `${label}.step_name`) ?? "",
        duration_ms: requiredInteger(row.duration_ms, `${label}.duration_ms`),
        checkpoint_json: jsonOrDefault(row.checkpoint_json, `${label}.checkpoint_json`, {}),
        input_json: jsonOrDefault(row.input_json, `${label}.input_json`, {}),
        output_json: jsonOrDefault(row.output_json, `${label}.output_json`, {}),
        artifact_refs_json: jsonOrDefault(
          row.artifact_refs_json,
          `${label}.artifact_refs_json`,
          [],
        ),
        error: optionalString(row.error, `${label}.error`),
        attempt: requiredInteger(row.attempt, `${label}.attempt`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.outbox.entries()) {
    const label = `outbox[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "outbox",
      entityType: "outbox",
      workspaceId,
      sourceRow: row,
      values: {
        type: requiredString(row.type, `${label}.type`),
        payload_json: parseJson(row.payload_json, `${label}.payload_json`),
        status: requiredString(row.status, `${label}.status`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.worker_leases.entries()) {
    const label = `worker_leases[${index}]`;
    const job = await aliasLocation(
      ctx.client,
      "job",
      requiredString(row.job_id, `${label}.job_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "worker_leases",
      entityType: "worker_lease",
      workspaceId: job.workspaceId,
      sourceRow: row,
      values: {
        job_id: job.entityId,
        token: requiredString(row.token, `${label}.token`),
        expires_at: requiredDate(row.expires_at, `${label}.expires_at`),
      },
    });
  }
}

async function importDocuments(ctx: ImportContext): Promise<void> {
  for (const [index, row] of ctx.snapshot.packets.entries()) {
    const label = `packets[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "packets",
      entityType: "packet",
      workspaceId,
      sourceRow: row,
      values: {
        opportunity_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "opportunity",
          requiredString(row.opportunity_id, `${label}.opportunity_id`),
        ),
        version: requiredInteger(row.version, `${label}.version`),
        document_types_json: jsonOrDefault(
          row.document_types_json,
          `${label}.document_types_json`,
          [],
        ),
        selections_json: jsonOrDefault(row.selections_json, `${label}.selections_json`, []),
        requirements_json: jsonOrDefault(row.requirements_json, `${label}.requirements_json`, []),
        reason: optionalString(row.reason, `${label}.reason`) ?? "",
        facts_json: parseJson(row.facts_json, `${label}.facts_json`),
        gaps_json: parseJson(row.gaps_json, `${label}.gaps_json`),
        created_from_packet_id: null,
        created_at: requiredDate(row.created_at, `${label}.created_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.packets.entries()) {
    const label = `packets[${index}].created_from_packet_id`;
    const parentLegacyId = optionalString(row.created_from_packet_id, label);
    if (parentLegacyId === null) continue;
    const packet = await aliasLocation(
      ctx.client,
      "packet",
      requiredString(row.id, `${label}.packet.id`),
    );
    const parent = await resolveAlias(
      ctx.client,
      packet.workspaceId,
      "packet",
      parentLegacyId,
    );
    const current = await ctx.client.query<{ created_from_packet_id: string | null }>(
      `SELECT created_from_packet_id FROM packets WHERE workspace_id = $1 AND id = $2`,
      [packet.workspaceId, packet.entityId],
    );
    const currentParent = current.rows[0]?.created_from_packet_id ?? null;
    if (currentParent !== null && currentParent !== parent) {
      fail("A target packets row has changed since import; refusing to overwrite it");
    }
    if (currentParent === null) {
      await ctx.client.query(
        `UPDATE packets SET created_from_packet_id = $1
          WHERE workspace_id = $2 AND id = $3`,
        [parent, packet.workspaceId, packet.entityId],
      );
    }
  }

  for (const [index, row] of ctx.snapshot.generated_documents.entries()) {
    const label = `generated_documents[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "generated_documents",
      entityType: "generated_document",
      workspaceId,
      sourceRow: row,
      values: {
        opportunity_id: await optionalAlias(
          ctx.client,
          workspaceId,
          "opportunity",
          optionalString(row.opportunity_id, `${label}.opportunity_id`),
        ),
        packet_id: await optionalAlias(
          ctx.client,
          workspaceId,
          "packet",
          optionalString(row.packet_id, `${label}.packet_id`),
        ),
        type: requiredString(row.type, `${label}.type`),
        template_version:
          optionalString(row.template_version, `${label}.template_version`) ?? "manual-v1",
        revision: requiredInteger(row.revision, `${label}.revision`),
        content: requiredString(row.content, `${label}.content`),
        status: requiredString(row.status, `${label}.status`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.generated_document_facts.entries()) {
    const label = `generated_document_facts[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "generated_document_facts",
      workspaceId,
      sourceRow: row,
      naturalKey: ["document_id", "profile_fact_id"],
      values: {
        document_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "generated_document",
          requiredString(row.document_id, `${label}.document_id`),
        ),
        profile_fact_id: await resolveAlias(
          ctx.client,
          workspaceId,
          "profile_fact",
          requiredString(row.profile_fact_id, `${label}.profile_fact_id`),
        ),
        evidence_file_id: await optionalAlias(
          ctx.client,
          workspaceId,
          "evidence_file",
          optionalString(row.evidence_file_id, `${label}.evidence_file_id`),
        ),
        box_version: optionalString(row.box_version, `${label}.box_version`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.document_revisions.entries()) {
    const label = `document_revisions[${index}]`;
    const document = await aliasLocation(
      ctx.client,
      "generated_document",
      requiredString(row.document_id, `${label}.document_id`),
    );
    const declaredWorkspace = optionalString(row.workspace_id, `${label}.workspace_id`);
    if (declaredWorkspace !== null) {
      const declared = await targetWorkspace(ctx.client, declaredWorkspace);
      if (declared !== document.workspaceId) {
        fail(`document_revisions ${index} references a document in another workspace`);
      }
    }
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "document_revisions",
      entityType: "document_revision",
      workspaceId: document.workspaceId,
      sourceRow: row,
      values: {
        document_id: document.entityId,
        version: requiredInteger(row.version, `${label}.version`),
        content: requiredString(row.content, `${label}.content`),
        status: requiredString(row.status, `${label}.status`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        prompt_version: optionalString(row.prompt_version, `${label}.prompt_version`),
        evidence_refs_json: jsonOrDefault(
          row.evidence_refs_json,
          `${label}.evidence_refs_json`,
          [],
        ),
        content_hash: optionalString(row.content_hash, `${label}.content_hash`),
        review_note: optionalString(row.review_note, `${label}.review_note`),
        reviewed_at: optionalDate(row.reviewed_at, `${label}.reviewed_at`),
      },
    });
  }
}

async function importProvidersAndUsage(ctx: ImportContext): Promise<void> {
  for (const [index, row] of ctx.snapshot.provider_policies.entries()) {
    const label = `provider_policies[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "provider_policies",
      workspaceId,
      sourceRow: row,
      naturalKey: ["workspace_id", "provider"],
      values: {
        provider: requiredString(row.provider, `${label}.provider`),
        enabled: requiredBoolean(row.enabled, `${label}.enabled`),
        priority: requiredInteger(row.priority, `${label}.priority`),
        free_only: requiredBoolean(row.free_only, `${label}.free_only`),
        verified_free: requiredBoolean(row.verified_free, `${label}.verified_free`),
        connection_state: requiredString(row.connection_state, `${label}.connection_state`),
        allowed_operations_json: jsonOrDefault(
          row.allowed_operations_json,
          `${label}.allowed_operations_json`,
          [],
        ),
        limits_json: jsonOrDefault(row.limits_json, `${label}.limits_json`, {}),
        verified_at: optionalDate(row.verified_at, `${label}.verified_at`),
        expires_at: optionalDate(row.expires_at, `${label}.expires_at`),
        safety_reserve_json: jsonOrDefault(
          row.safety_reserve_json,
          `${label}.safety_reserve_json`,
          {},
        ),
        policy_revision: requiredInteger(row.policy_revision, `${label}.policy_revision`),
        last_checked_at: optionalDate(row.last_checked_at, `${label}.last_checked_at`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.provider_cache.entries()) {
    const label = `provider_cache[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "provider_cache",
      workspaceId,
      sourceRow: row,
      naturalKey: ["workspace_id", "provider", "operation", "cache_key"],
      values: {
        provider: requiredString(row.provider, `${label}.provider`),
        operation: requiredString(row.operation, `${label}.operation`),
        cache_key: requiredString(row.cache_key, `${label}.cache_key`),
        result_json: parseJson(row.result_json, `${label}.result_json`),
        policy_revision: requiredInteger(row.policy_revision, `${label}.policy_revision`),
        expires_at: requiredDate(row.expires_at, `${label}.expires_at`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.connector_readiness.entries()) {
    const label = `connector_readiness[${index}]`;
    const workspaceId = await targetWorkspace(
      ctx.client,
      requiredString(row.workspace_id, `${label}.workspace_id`),
    );
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "connector_readiness",
      workspaceId,
      sourceRow: row,
      naturalKey: ["workspace_id", "provider", "operation"],
      values: {
        provider: requiredString(row.provider, `${label}.provider`),
        operation: requiredString(row.operation, `${label}.operation`),
        state: requiredString(row.state, `${label}.state`),
        last_probe_at: optionalDate(row.last_probe_at, `${label}.last_probe_at`),
        last_success_at: optionalDate(row.last_success_at, `${label}.last_success_at`),
        result_reference: optionalString(row.result_reference, `${label}.result_reference`),
        usage_provenance: optionalString(row.usage_provenance, `${label}.usage_provenance`),
        detail: optionalString(row.detail, `${label}.detail`),
        updated_at: requiredDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }

  for (const [index, row] of ctx.snapshot.usage_ledger.entries()) {
    const label = `usage_ledger[${index}]`;
    const declaredWorkspace = optionalString(row.workspace_id, `${label}.workspace_id`);
    const runLegacyId = optionalString(row.run_id, `${label}.run_id`);
    let workspaceId: string;
    if (declaredWorkspace === null) {
      if (runLegacyId === null) {
        fail(`usage_ledger ${index} has no workspace and no run reference`);
      }
      workspaceId = (await aliasLocation(ctx.client, "run", runLegacyId)).workspaceId;
    } else {
      workspaceId = await targetWorkspace(ctx.client, declaredWorkspace);
    }
    await storeRow({
      client: ctx.client,
      identifiers: ctx.identifiers,
      table: "usage_ledger",
      entityType: "usage_ledger",
      workspaceId,
      sourceRow: row,
      values: {
        provider: requiredString(row.provider, `${label}.provider`),
        account_scope: optionalString(row.account_scope, `${label}.account_scope`) ?? "local",
        operation: optionalString(row.operation, `${label}.operation`) ?? "unknown",
        unit_type: optionalString(row.unit_type, `${label}.unit_type`) ?? "request",
        units: requiredInteger(row.units, `${label}.units`),
        estimated: requiredInteger(row.estimated, `${label}.estimated`),
        reservation_key: optionalString(row.reservation_key, `${label}.reservation_key`),
        run_id: await optionalAlias(ctx.client, workspaceId, "run", runLegacyId),
        status: optionalString(row.status, `${label}.status`) ?? "reserved",
        estimated_units: optionalInteger(row.estimated_units, `${label}.estimated_units`),
        actual_units: optionalInteger(row.actual_units, `${label}.actual_units`),
        policy_revision: requiredInteger(row.policy_revision, `${label}.policy_revision`),
        created_at: requiredDate(row.created_at, `${label}.created_at`),
        updated_at: optionalDate(row.updated_at, `${label}.updated_at`),
      },
    });
  }
}

async function linkProfileFactEvidence(
  client: PoolClient,
): Promise<Import2BReport["evidenceLinks"]> {
  const before = await client.query<{ count: string }>(
    `SELECT count(*) AS count FROM profile_facts
      WHERE evidence_item_id IS NOT NULL AND legacy_evidence_item_id IS NOT NULL`,
  );
  const linked = await client.query(
    `UPDATE profile_facts pf
        SET evidence_item_id = ei.id
       FROM evidence_items ei
      WHERE pf.evidence_item_id IS NULL
        AND pf.legacy_evidence_item_id IS NOT NULL
        AND pf.workspace_id = ei.workspace_id
        AND ei.legacy_record_json->>'id' = pf.legacy_evidence_item_id`,
  );
  const unresolved = await client.query<{ count: string }>(
    `SELECT count(*) AS count FROM profile_facts
      WHERE evidence_item_id IS NULL AND legacy_evidence_item_id IS NOT NULL`,
  );
  return {
    linked: linked.rowCount ?? 0,
    alreadyLinked: Number(before.rows[0].count),
    unresolved: Number(unresolved.rows[0].count),
  };
}

async function verifySnapshotMatches(
  client: PoolClient,
  snapshot: LegacySnapshot2B,
): Promise<{
  counts: Import2BReport["counts"];
  digests: Import2BDigests;
}> {
  const source = {} as Import2BCounts;
  const target = {} as Import2BCounts;
  const digests = {} as Import2BDigests;

  for (const table of LEGACY_2B_TABLES) {
    const result = await client.query<{ count: string }>(
      `SELECT count(*) AS count FROM ${quoteIdentifier(table)}`,
    );
    const rows = await client.query<{ legacy_record_json: unknown }>(
      `SELECT legacy_record_json FROM ${quoteIdentifier(table)}`,
    );
    const sourceCount = snapshot[table].length;
    const targetCount = Number(result.rows[0].count);
    const sourceDigest = rowsDigest(snapshot[table]);
    const targetDigest = rowsDigest(rows.rows.map((row) => row.legacy_record_json));
    if (sourceCount !== targetCount || sourceDigest !== targetDigest) {
      fail(
        `Batch 2B verification failed for ${table}: ` +
          `source ${sourceCount}/${sourceDigest}, target ${targetCount}/${targetDigest}`,
      );
    }
    source[table] = sourceCount;
    target[table] = targetCount;
    digests[table] = sourceDigest;
  }

  return { counts: { source, target }, digests };
}

async function importSnapshot(
  client: PoolClient,
  snapshot: LegacySnapshot2B,
  dryRun: boolean,
): Promise<Import2BReport> {
  const ctx: ImportContext = {
    client,
    snapshot,
    identifiers: { preserved: 0, assigned: 0, aliasesCreated: 0, collisions: 0 },
  };

  await importEvidence(ctx);
  await importOpportunities(ctx);
  await importJobs(ctx);
  await importDiscovery(ctx);
  await importDocuments(ctx);
  await importProvidersAndUsage(ctx);
  const evidenceLinks = await linkProfileFactEvidence(client);
  const verification = await verifySnapshotMatches(client, snapshot);

  return {
    batch: "2B",
    dryRun,
    verified: true,
    counts: verification.counts,
    digests: verification.digests,
    identifiers: ctx.identifiers,
    evidenceLinks,
  };
}
