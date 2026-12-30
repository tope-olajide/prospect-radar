import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import { getStagingRecordOverview } from "@/modules/stage/postgres-records";

export const dynamic = "force-dynamic";

function shortDate(value: string | null): string {
  return value ? value.slice(0, 10) : "—";
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div
      style={{
        padding: "0.7rem 0.8rem",
        border: "1px solid var(--border)",
        borderRadius: "0.65rem",
      }}
    >
      <div className="small muted">{label}</div>
      <div style={{ fontSize: "1.35rem", fontWeight: 750 }}>{value}</div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="small muted" style={{ margin: 0 }}>{children}</p>;
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <h2 style={{ margin: 0 }}>{title}</h2>
      </div>
      <div className="panel-body stage-table-wrap">{children}</div>
    </section>
  );
}

export default async function StagingRecordsPage() {
  if (!isPostgresStagingEnabled()) notFound();
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/stage/login");
  const records = await getStagingRecordOverview(pool, session.workspaceId);
  const { counts } = records;

  return (
    <main className="auth-page">
      <div className="page-stack" style={{ width: "min(100%, 70rem)" }}>
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar · Staging</p>
            <h1>Imported records</h1>
            <p>
              Read-only inspection of the evidence, opportunities, documents and discovery
              state imported into {workspace.name}. This page never calls a provider or
              starts a worker.
            </p>
          </div>
          <div className="row">
            <a href="/stage/profile">Profile and tracks</a>
            <a href="/stage/workspace">Workspace settings</a>
          </div>
        </header>

        <section className="panel">
          <div className="panel-header">
            <h2 style={{ margin: 0 }}>Record coverage</h2>
          </div>
          <div
            className="panel-body"
            style={{
              display: "grid",
              gap: "0.65rem",
              gridTemplateColumns: "repeat(auto-fit, minmax(8.5rem, 1fr))",
            }}
          >
            <Metric label="Evidence files" value={counts.evidenceFiles} />
            <Metric label="Evidence items" value={counts.evidenceItems} />
            <Metric label="Facts with evidence" value={counts.linkedFacts} />
            <Metric label="Review flags" value={counts.reviewFlags} />
            <Metric label="Opportunities" value={counts.opportunities} />
            <Metric label="Source observations" value={counts.sourceObservations} />
            <Metric label="Business signals" value={counts.businessSignals} />
            <Metric label="Packets" value={counts.packets} />
            <Metric label="Documents" value={counts.documents} />
            <Metric label="Document revisions" value={counts.revisions} />
            <Metric label="Jobs" value={counts.jobs} />
            <Metric label="Runs" value={counts.runs} />
            <Metric label="Outbox items" value={counts.outbox} />
            <Metric label="Worker leases" value={counts.activeLeases} />
            <Metric label="Usage entries" value={counts.usageEntries} />
          </div>
        </section>

        <Panel title="Evidence">
          {records.evidenceFiles.length === 0 ? (
            <Empty>No imported evidence files are in this workspace.</Empty>
          ) : (
            <table className="stage-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>MIME</th>
                  <th>Items</th>
                  <th>Status</th>
                  <th>Indexed</th>
                </tr>
              </thead>
              <tbody>
                {records.evidenceFiles.map((file) => (
                  <tr key={file.id}>
                    <td>{file.name}</td>
                    <td>{file.mime}</td>
                    <td>{file.itemCount}</td>
                    <td>{file.status}</td>
                    <td>{shortDate(file.indexedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Opportunities">
          {records.opportunities.length === 0 ? (
            <Empty>No imported opportunities are in this workspace.</Empty>
          ) : (
            <table className="stage-table">
              <thead>
                <tr>
                  <th>Opportunity</th>
                  <th>Source</th>
                  <th>Stage</th>
                  <th>Fit</th>
                  <th>Sources / signals</th>
                </tr>
              </thead>
              <tbody>
                {records.opportunities.map((opportunity) => (
                  <tr key={opportunity.id}>
                    <td>
                      <div>{opportunity.title}</div>
                      <div className="small muted">
                        {opportunity.organization ?? "No organization"}
                      </div>
                    </td>
                    <td>{opportunity.source}</td>
                    <td>{opportunity.stage}</td>
                    <td>
                      {opportunity.potentialFit ? "Potential" : "Review"}
                      {opportunity.score === null ? "" : ` · ${opportunity.score}`}
                    </td>
                    <td>
                      {opportunity.sourceCount} / {opportunity.signalCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Documents">
          {records.documents.length === 0 ? (
            <Empty>No imported generated documents are in this workspace.</Empty>
          ) : (
            <table className="stage-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Opportunity</th>
                  <th>Revision</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {records.documents.map((document) => (
                  <tr key={document.id}>
                    <td>{document.type}</td>
                    <td>{document.opportunityTitle ?? "No linked opportunity"}</td>
                    <td>{document.revision}</td>
                    <td>{document.status}</td>
                    <td>{shortDate(document.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <div
          style={{
            display: "grid",
            gap: "1rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(18rem, 1fr))",
          }}
        >
          <Panel title="Jobs">
            {records.jobs.length === 0 ? (
              <Empty>No imported jobs are in this workspace.</Empty>
            ) : (
              <table className="stage-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>State</th>
                    <th>Attempts</th>
                    <th>Available</th>
                  </tr>
                </thead>
                <tbody>
                  {records.jobs.map((job) => (
                    <tr key={job.id}>
                      <td>
                        <div>{job.kind}</div>
                        {job.payloadSource ? (
                          <div className="small muted">{job.payloadSource}</div>
                        ) : null}
                      </td>
                      <td>{job.state}</td>
                      <td>{job.attempts}</td>
                      <td>{shortDate(job.availableAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Runs">
            {records.runs.length === 0 ? (
              <Empty>No imported runs are in this workspace.</Empty>
            ) : (
              <table className="stage-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Status</th>
                    <th>Started</th>
                    <th>Finished</th>
                  </tr>
                </thead>
                <tbody>
                  {records.runs.map((run) => (
                    <tr key={run.id}>
                      <td>{run.kind}</td>
                      <td>{run.status}</td>
                      <td>{shortDate(run.startedAt)}</td>
                      <td>{shortDate(run.finishedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>

        <div
          style={{
            display: "grid",
            gap: "1rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(18rem, 1fr))",
          }}
        >
          <Panel title="Provider policies">
            {records.providerPolicies.length === 0 ? (
              <Empty>No provider policies are imported.</Empty>
            ) : (
              <table className="stage-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Enabled</th>
                    <th>Connection</th>
                  </tr>
                </thead>
                <tbody>
                  {records.providerPolicies.map((policy) => (
                    <tr key={policy.provider}>
                      <td>{policy.provider}</td>
                      <td>{policy.enabled ? "yes" : "no"}</td>
                      <td>{policy.connectionState}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Usage ledger">
            {records.usage.length === 0 ? (
              <Empty>No usage has been imported.</Empty>
            ) : (
              <table className="stage-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Unit</th>
                    <th>Units</th>
                  </tr>
                </thead>
                <tbody>
                  {records.usage.map((entry) => (
                    <tr key={`${entry.provider}-${entry.unitType}`}>
                      <td>{entry.provider}</td>
                      <td>{entry.unitType}</td>
                      <td>{entry.units}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>

        <div
          style={{
            display: "grid",
            gap: "1rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(18rem, 1fr))",
          }}
        >
          <Panel title="Outbox">
            {records.outboxStates.length === 0 ? (
              <Empty>No outbox items are imported.</Empty>
            ) : (
              <ul className="small" style={{ margin: 0, paddingLeft: "1.1rem" }}>
                {records.outboxStates.map((state) => (
                  <li key={state.status}>
                    {state.status}: {state.count}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Review flags">
            {records.reviewFlags.length === 0 ? (
              <Empty>No review flags are imported.</Empty>
            ) : (
              <ul className="small" style={{ margin: 0, paddingLeft: "1.1rem" }}>
                {records.reviewFlags.map((flag) => (
                  <li key={flag.id}>
                    {flag.entityType}: {flag.reason} ({flag.status})
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <section className="panel">
          <div className="panel-body stack-sm">
            <h2 style={{ margin: 0 }}>Staging boundary</h2>
            <p className="small muted" style={{ margin: 0 }}>
              This is an operator-only PostgreSQL staging view. Imported jobs, runs,
              provider policies and outbox rows are displayed as state only. No worker is
              started here, no provider call is made, no notification is delivered and no
              scheduling is enabled. The live service still uses its existing SQLite
              path.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
