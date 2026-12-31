import Link from "next/link";
import { Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";

type ReceiptRun = {
  id: string;
  kind: string;
  status: string;
  createdAt: string;
};

export function RunReceiptLinks({ runs }: { runs: ReceiptRun[] }) {
  if (runs.length === 0) return null;
  return (
    <Panel className="fd-agent-receipts">
      <PanelHeader
        title="Scan run receipts"
        description="Review provider, evidence, draft, approval, and upload provenance without a raw log."
      />
      <PanelBody>
        <div className="stack-sm">
          {runs.slice(0, 5).map((run) => (
            <div key={run.id} className="row-between" style={{ alignItems: "flex-start", gap: "0.75rem" }}>
              <div>
                <strong>{run.kind.replaceAll("_", " ")}</strong>
                <p className="small muted" style={{ margin: 0 }}>
                  Started {new Date(run.createdAt).toLocaleString()}
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <StatusBadge tone={run.status === "completed" ? "cyan" : run.status === "failed" ? "rose" : "neutral"}>
                  {run.status.replaceAll("_", " ")}
                </StatusBadge>
                <Link href={`/workspace/runs/${encodeURIComponent(run.id)}`} className="btn btn-secondary btn-sm">
                  Open receipt
                </Link>
              </div>
            </div>
          ))}
        </div>
      </PanelBody>
    </Panel>
  );
}
