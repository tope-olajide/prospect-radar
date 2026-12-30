import type Database from "better-sqlite3";

export interface RunReceipt {
  run: {
    id: string;
    kind: string;
    status: string;
    startedAt: string | null;
    finishedAt: string | null;
  };
  contributions: Array<{
    provider: string;
    operation: string;
    outcome: string;
    actualUnits: number | null;
    fixture: boolean;
  }>;
  sources: Array<{
    provider: string;
    title: string | null;
    url: string | null;
    observedAt: string | null;
  }>;
  evidence: Array<{
    name: string;
    boxVersion: string;
    kind: string;
  }>;
  outputs: Array<{
    label: string;
    revision: number;
    status: string;
    boxVersion: string | null;
  }>;
  approvals: Array<{
    action: string;
    revision: number;
    approvedAt: string | null;
  }>;
}

function jsonArray(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function placeholders(values: unknown[]): string {
  return values.map(() => "?").join(", ");
}

export function getRunReceipt(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
): RunReceipt | null {
  const run = sqlite
    .prepare(
      `SELECT id, kind, status, created_at, updated_at FROM runs
       WHERE id = ? AND workspace_id = ?`,
    )
    .get(runId, workspaceId) as
    | { id: string; kind: string; status: string; created_at: string; updated_at: string }
    | undefined;
  if (!run) return null;

  const contributionRows = sqlite
    .prepare(
      `SELECT provider, operation, outcome, actual_units, fixture,
              opportunity_ids_json, observation_ids_json
       FROM provider_contributions
       WHERE workspace_id = ? AND run_id = ?
       ORDER BY created_at, id
       LIMIT 100`,
    )
    .all(workspaceId, runId) as Array<{
    provider: string;
    operation: string;
    outcome: string;
    actual_units: number | null;
    fixture: number;
    opportunity_ids_json: string;
    observation_ids_json: string;
  }>;

  const opportunityIds = Array.from(
    new Set(contributionRows.flatMap((row) => jsonArray(row.opportunity_ids_json))),
  );
  const observationIds = Array.from(
    new Set(contributionRows.flatMap((row) => jsonArray(row.observation_ids_json))),
  );

  const sources =
    observationIds.length === 0
      ? []
      : (sqlite
          .prepare(
            `SELECT so.provider, o.title, so.canonical_url AS url, so.observed_at AS observedAt
             FROM source_observations so
             JOIN opportunities o ON o.id = so.opportunity_id AND o.workspace_id = so.workspace_id
             WHERE so.workspace_id = ? AND so.id IN (${placeholders(observationIds)})
             ORDER BY so.observed_at DESC
             LIMIT 50`,
          )
          .all(workspaceId, ...observationIds) as RunReceipt["sources"]);

  const outputRows =
    opportunityIds.length === 0
      ? []
      : (sqlite
          .prepare(
            `SELECT d.id, d.type, d.revision, d.status, o.title,
                    (SELECT u.box_version FROM document_box_uploads u
                     WHERE u.workspace_id = d.workspace_id AND u.document_id = d.id
                       AND u.revision = d.revision AND u.status = 'completed'
                       AND u.box_version IS NOT NULL
                     ORDER BY u.updated_at DESC, u.created_at DESC LIMIT 1) AS box_version
             FROM generated_documents d
             JOIN opportunities o ON o.id = d.opportunity_id AND o.workspace_id = d.workspace_id
             WHERE d.workspace_id = ? AND d.opportunity_id IN (${placeholders(opportunityIds)})
             ORDER BY d.updated_at DESC, d.id
             LIMIT 50`,
          )
          .all(workspaceId, ...opportunityIds) as Array<{
          id: string;
          type: string;
          revision: number;
          status: string;
          title: string;
          box_version: string | null;
        }>);

  const outputIds = outputRows.map((row) => row.id);
  const evidenceRows =
    outputIds.length === 0
      ? []
      : (sqlite
          .prepare(
            `SELECT ef.name, ef.box_version AS boxVersion, ef.mime AS kind
             FROM generated_document_facts gdf
             JOIN evidence_files ef
               ON ef.workspace_id = gdf.workspace_id
              AND ef.id = gdf.evidence_file_id
             WHERE gdf.workspace_id = ? AND gdf.document_id IN (${placeholders(outputIds)})
             UNION
             SELECT ef.name, ef.box_version AS boxVersion, ef.mime AS kind
             FROM generated_document_facts gdf
             JOIN fact_evidence fe
               ON fe.workspace_id = gdf.workspace_id
              AND fe.profile_fact_id = gdf.profile_fact_id
             JOIN evidence_files ef
               ON ef.workspace_id = fe.workspace_id
              AND ef.id = fe.evidence_file_id
             WHERE gdf.workspace_id = ? AND gdf.document_id IN (${placeholders(outputIds)})
             LIMIT 100`,
          )
          .all(workspaceId, ...outputIds, workspaceId, ...outputIds) as Array<{
          name: string;
          boxVersion: string;
          kind: string;
        }>);
  const uniqueEvidence = new Map<string, RunReceipt["evidence"][number]>();
  for (const row of evidenceRows) {
    uniqueEvidence.set(`${row.name}|${row.boxVersion}|${row.kind}`, {
      name: row.name,
      boxVersion: row.boxVersion,
      kind: row.kind,
    });
  }

  const approvals =
    outputIds.length === 0
      ? []
      : (sqlite
          .prepare(
            `SELECT action, revision, approved_at AS approvedAt
             FROM document_approvals
             WHERE workspace_id = ? AND document_id IN (${placeholders(outputIds)})
             ORDER BY approved_at DESC, id
             LIMIT 50`,
          )
          .all(workspaceId, ...outputIds) as RunReceipt["approvals"]);

  const terminal = ["completed", "completed_with_errors", "failed"].includes(run.status);
  return {
    run: {
      id: run.id,
      kind: run.kind,
      status: run.status,
      startedAt: run.created_at,
      finishedAt: terminal ? run.updated_at : null,
    },
    contributions: contributionRows.map((row) => ({
      provider: row.provider,
      operation: row.operation,
      outcome: row.outcome,
      actualUnits: row.actual_units,
      fixture: row.fixture === 1,
    })),
    sources,
    evidence: Array.from(uniqueEvidence.values()),
    outputs: outputRows.map((row) => ({
      label: row.title?.trim() || row.type,
      revision: row.revision,
      status: row.status,
      boxVersion: row.box_version,
    })),
    approvals,
  };
}
