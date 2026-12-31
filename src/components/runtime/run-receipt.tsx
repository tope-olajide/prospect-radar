import Link from "next/link";
import { EmptyState, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import type { RunReceipt } from "@/modules/runs/receipts";

function dateLabel(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "Not recorded";
}

function stateTone(state: string): "cyan" | "amber" | "rose" | "neutral" {
  if (state === "completed" || state === "connected") return "cyan";
  if (state === "failed" || state === "unavailable") return "rose";
  if (state === "uncertain" || state === "running" || state === "queued") return "amber";
  return "neutral";
}

export function RunReceiptView({ receipt }: { receipt: RunReceipt }) {
  const failed = receipt.run.status === "failed";
  return (
    <div className="page-stack fd-receipt">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Run receipt</p>
          <h1>Trace a result back to its source.</h1>
          <p>
            Provider contribution, Box evidence version, draft revision, approval, and upload state are joined from
            saved workspace records.
          </p>
        </div>
        <Link href="/workspace/agent" className="btn btn-secondary">
          Back to Agent Activity
        </Link>
      </header>

      <Panel>
        <PanelHeader
          title="Run"
          description={receipt.run.kind.replaceAll("_", " ")}
          action={<StatusBadge tone={stateTone(receipt.run.status)}>{receipt.run.status.replaceAll("_", " ")}</StatusBadge>}
        />
        <PanelBody>
          <dl className="detail-grid small">
            <div>
              <dt>Started</dt>
              <dd>{dateLabel(receipt.run.startedAt)}</dd>
            </div>
            <div>
              <dt>Finished</dt>
              <dd>{dateLabel(receipt.run.finishedAt)}</dd>
            </div>
            <div>
              <dt>Run reference</dt>
              <dd className="tabular">{receipt.run.id}</dd>
            </div>
          </dl>
          {failed ? (
            <p className="alert alert-error" role="status" style={{ marginTop: "1rem" }}>
              This run failed. Its recorded contributions and outputs are partial and do not imply success.
            </p>
          ) : null}
        </PanelBody>
      </Panel>

      <div className="grid-two">
        <Panel>
          <PanelHeader
            title="Provider contributions"
            description="Only recorded runtime contributions for this run"
          />
          <PanelBody>
            {receipt.contributions.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>No provider contribution was recorded for this run.</p>
            ) : (
              <div className="stack-sm">
                {receipt.contributions.map((contribution, index) => (
                  <div key={`${contribution.provider}-${contribution.operation}-${index}`} className="row-between">
                    <div>
                      <strong>{contribution.provider}</strong>
                      <p className="small muted" style={{ margin: 0 }}>
                        {contribution.operation} · {contribution.actualUnits ?? "unknown"} actual units
                      </p>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <StatusBadge tone={stateTone(contribution.outcome)}>
                        {contribution.outcome.replaceAll("_", " ")}
                      </StatusBadge>
                      {contribution.fixture ? (
                        <p className="small muted" style={{ margin: "0.2rem 0 0" }}>Fixture</p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader title="Sources" description="Public observations linked through this run" />
          <PanelBody>
            {receipt.sources.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>No source observation was linked to this run.</p>
            ) : (
              <div className="stack-sm">
                {receipt.sources.map((source, index) => (
                  <div key={`${source.url ?? source.title ?? "source"}-${index}`}>
                    <strong>{source.title ?? "Untitled source"}</strong>
                    <p className="small muted" style={{ margin: 0 }}>
                      {source.provider} · observed {dateLabel(source.observedAt)}
                    </p>
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noreferrer">
                        Open public source
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>
      </div>

      <div className="grid-two">
        <Panel>
          <PanelHeader title="Box evidence" description="File name and version only" />
          <PanelBody>
            {receipt.evidence.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>No Box evidence version is linked to this run&apos;s outputs.</p>
            ) : (
              <div className="stack-sm">
                {receipt.evidence.map((item) => (
                  <div key={`${item.name}-${item.boxVersion}-${item.kind}`} className="row-between">
                    <div>
                      <strong>{item.name}</strong>
                      <p className="small muted" style={{ margin: 0 }}>{item.kind}</p>
                    </div>
                    <StatusBadge tone="neutral">Box {item.boxVersion}</StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader title="Outputs" description="Draft revisions linked through this run's opportunities" />
          <PanelBody>
            {receipt.outputs.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>No draft was linked to this run.</p>
            ) : (
              <div className="stack-sm">
                {receipt.outputs.map((output, index) => (
                  <div key={`${output.label}-${output.revision}-${index}`} className="row-between" style={{ alignItems: "flex-start", gap: "0.75rem" }}>
                    <div>
                      <strong>{output.label}</strong>
                      <p className="small muted" style={{ margin: 0 }}>
                        Revision {output.revision} · {output.status.replaceAll("_", " ")}
                      </p>
                    </div>
                    <StatusBadge tone={output.boxVersion ? "cyan" : "neutral"}>
                      {output.boxVersion ? `Box ${output.boxVersion}` : "Not saved to Box"}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>
      </div>

      <Panel>
        <PanelHeader title="Human approvals" description="Explicit review decisions for the linked drafts" />
        <PanelBody>
          {receipt.approvals.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>No human approval is recorded for these drafts.</p>
          ) : (
            <div className="stack-sm">
              {receipt.approvals.map((approval, index) => (
                <div key={`${approval.action}-${approval.revision}-${index}`} className="row-between">
                  <span>{approval.action.replaceAll("_", " ")} · revision {approval.revision}</span>
                  <span className="small muted">Approved {dateLabel(approval.approvedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </PanelBody>
      </Panel>

      {receipt.run.status === "completed" && receipt.outputs.length === 0 ? (
        <EmptyState
          title="This run produced no linked draft"
          description="A completed scan does not imply that a draft was generated. Open Radar to review the persisted opportunities."
          action={<Link href="/workspace/radar" className="btn btn-primary">Open Radar</Link>}
        />
      ) : null}
    </div>
  );
}
