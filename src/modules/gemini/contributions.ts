import type { Pool, PoolClient } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";

export type ProviderContributionRefDto = {
  id: string;
  contributionId: string;
  refType: "opportunity" | "observation";
  legacyValue: string;
  resolution: "resolved" | "already_mapped" | "unresolved";
  resolvedOpportunityId: string | null;
  resolvedObservationId: string | null;
  preservedLegacy: unknown;
};

type RefRow = {
  id: string;
  contribution_id: string;
  ref_type: "opportunity" | "observation";
  legacy_value: string;
  resolution: "resolved" | "already_mapped" | "unresolved";
  resolved_opportunity_id: string | null;
  resolved_observation_id: string | null;
  preserved_legacy_json: unknown;
};

type ContributionRow = {
  opportunity_ids_json: unknown;
  observation_ids_json: unknown;
};

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function toDto(row: RefRow): ProviderContributionRefDto {
  return {
    id: row.id,
    contributionId: row.contribution_id,
    refType: row.ref_type,
    legacyValue: row.legacy_value,
    resolution: row.resolution,
    resolvedOpportunityId: row.resolved_opportunity_id,
    resolvedObservationId: row.resolved_observation_id,
    preservedLegacy: row.preserved_legacy_json,
  };
}

async function resolveReference(
  client: PoolClient,
  workspaceId: string,
  refType: "opportunity" | "observation",
  legacyValue: string,
) {
  const table = refType === "opportunity" ? "opportunities" : "source_observations";
  const direct = await client.query<{ id: string }>(
    `SELECT id::text AS id FROM ${table}
      WHERE workspace_id = $1 AND id::text = $2
      LIMIT 1`,
    [workspaceId, legacyValue.toLowerCase()],
  );
  if (direct.rows[0]) {
    return {
      resolution: "already_mapped" as const,
      opportunityId: refType === "opportunity" ? direct.rows[0].id : null,
      observationId: refType === "observation" ? direct.rows[0].id : null,
    };
  }
  const alias = await client.query<{ id: string }>(
    `SELECT resolved.id::text AS id
       FROM legacy_aliases la
       JOIN ${table} resolved
         ON resolved.workspace_id = la.workspace_id
        AND resolved.id = la.entity_id
      WHERE la.workspace_id = $1
        AND la.entity_type = ANY($2::text[])
        AND la.legacy_id = $3
      ORDER BY (la.entity_type = $4) DESC
      LIMIT 1`,
    [
      workspaceId,
      refType === "opportunity"
        ? ["opportunity"]
        : ["source_observation", "observation"],
      legacyValue,
      refType === "opportunity" ? "opportunity" : "source_observation",
    ],
  );
  if (alias.rows[0]) {
    return {
      resolution: "resolved" as const,
      opportunityId: refType === "opportunity" ? alias.rows[0].id : null,
      observationId: refType === "observation" ? alias.rows[0].id : null,
    };
  }
  return {
    resolution: "unresolved" as const,
    opportunityId: null,
    observationId: null,
  };
}

/**
 * Resolve the original provider identifiers to PostgreSQL ids without
 * rewriting the imported provider-contribution arrays. Existing mappings are
 * preserved and updated in place when a previously unresolved alias arrives.
 */
export async function syncProviderContributionRefsWithClient(
  client: PoolClient,
  workspaceId: string,
  contributionId: string,
): Promise<ProviderContributionRefDto[]> {
  const contribution = await client.query<ContributionRow>(
    `SELECT opportunity_ids_json, observation_ids_json
       FROM provider_contributions
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, contributionId],
  );
  if (!contribution.rows[0]) return [];
  const refs: Array<{
    refType: "opportunity" | "observation";
    legacyValue: string;
  }> = [
    ...stringArray(contribution.rows[0].opportunity_ids_json).map(
      (legacyValue) => ({ refType: "opportunity" as const, legacyValue }),
    ),
    ...stringArray(contribution.rows[0].observation_ids_json).map(
      (legacyValue) => ({ refType: "observation" as const, legacyValue }),
    ),
  ];
  for (const ref of refs) {
    const resolved = await resolveReference(
      client,
      workspaceId,
      ref.refType,
      ref.legacyValue,
    );
    await client.query(
      `INSERT INTO provider_contribution_refs
         (workspace_id, contribution_id, ref_type, legacy_value, resolution,
          resolved_opportunity_id, resolved_observation_id, preserved_legacy_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (workspace_id, contribution_id, ref_type, legacy_value)
       DO UPDATE SET
         resolution = EXCLUDED.resolution,
         resolved_opportunity_id = EXCLUDED.resolved_opportunity_id,
         resolved_observation_id = EXCLUDED.resolved_observation_id`,
      [
        workspaceId,
        contributionId,
        ref.refType,
        ref.legacyValue,
        resolved.resolution,
        resolved.opportunityId,
        resolved.observationId,
        JSON.stringify({ legacyValue: ref.legacyValue }),
      ],
    );
  }
  return listProviderContributionRefsWithClient(client, workspaceId, contributionId);
}

export async function syncProviderContributionRefs(
  pool: Pool,
  tenant: PostgresTenantContext,
  contributionId: string,
): Promise<ProviderContributionRefDto[]> {
  return withPostgresTransaction(pool, tenant, async (client) =>
    syncProviderContributionRefsWithClient(client, tenant.workspaceId, contributionId),
  );
}

async function listProviderContributionRefsWithClient(
  client: PoolClient,
  workspaceId: string,
  contributionId: string,
): Promise<ProviderContributionRefDto[]> {
  const result = await client.query<RefRow>(
    `SELECT id, contribution_id, ref_type, legacy_value, resolution,
            resolved_opportunity_id, resolved_observation_id, preserved_legacy_json
       FROM provider_contribution_refs
      WHERE workspace_id = $1 AND contribution_id = $2
      ORDER BY ref_type, legacy_value`,
    [workspaceId, contributionId],
  );
  return result.rows.map(toDto);
}

export async function listProviderContributionRefs(
  pool: Pool,
  tenant: PostgresTenantContext,
  contributionId: string,
): Promise<ProviderContributionRefDto[]> {
  return withPostgresTransaction(pool, tenant, async (client) =>
    listProviderContributionRefsWithClient(client, tenant.workspaceId, contributionId),
  );
}
