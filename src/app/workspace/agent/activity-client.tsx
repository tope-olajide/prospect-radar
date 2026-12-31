"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { EmptyState, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { readJson } from "@/lib/client-api";

type Contribution = {
  id: string;
  runId: string | null;
  stepKey: string | null;
  provider: string;
  operation: string;
  decision: string;
  reason: string;
  outcome: string;
  usageUnit: string;
  estimatedUnits: number;
  actualUnits: number | null;
  usageProvenance: string;
  cacheHit: boolean;
  fixture: boolean;
  opportunityIds: string[];
  errorMessage: string | null;
  createdAt: string;
};

export function ActivityClient() {
  const [items, setItems] = useState<Contribution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    readJson<{ items: Contribution[] }>("/api/contributions")
      .then((data) => setItems(data.items))
      .catch(() => setError("Provider routing history could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  const runs = [...new Set(items.map((item) => item.runId ?? "unattached"))];

  return (
    <div className="page-stack fd-routing-history">
      <section className="fd-card fd-routing-head">
        <p className="eyebrow">Provider routing</p>
        <h2>Routing history</h2>
        <p>
          See which connector was selected, why it ran, and how its usage was accounted for. Private page content and
          credentials are not shown in this summary.
        </p>
      </section>
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {loading ? (
        <p className="fd-muted-note" role="status">Loading routing history…</p>
      ) : items.length === 0 ? (
        <EmptyState title="No connector activity yet" description="Run a scan to see routing decisions and connector contributions." />
      ) : (
        runs.map((runId) => (
          <Panel key={runId} className="fd-routing-run">
            <PanelHeader title={runId === "unattached" ? "Unattached operation" : `Run ${runId}`} />
            <PanelBody>
              <div className="stack-sm">
                {items
                  .filter((item) => (item.runId ?? "unattached") === runId)
                  .map((item) => (
                    <div key={item.id} className="fd-route-item">
                      <div className="fd-route-head">
                        <span>{item.provider}</span>
                        <StatusBadge tone={item.outcome === "succeeded" ? "cyan" : item.outcome === "failed" ? "rose" : "neutral"}>
                          {item.outcome}
                        </StatusBadge>
                        {item.fixture ? <StatusBadge tone="amber">Test fixture</StatusBadge> : null}
                        {item.cacheHit ? <StatusBadge tone="neutral">Cache</StatusBadge> : null}
                      </div>
                      <p className="fd-route-reason">{item.reason}</p>
                      <dl className="fd-route-meta">
                        <div><dt>Operation</dt><dd>{item.operation} · {item.decision}</dd></div>
                        <div><dt>Usage</dt><dd>{item.estimatedUnits} estimated / {item.actualUnits ?? "unknown"} actual {item.usageUnit} ({item.usageProvenance})</dd></div>
                        <div><dt>Outcome</dt><dd>{item.errorMessage ?? item.outcome}</dd></div>
                      </dl>
                      {item.opportunityIds.length > 0 ? (
                        <div className="fd-route-links">
                          {item.opportunityIds.map((id) => (
                            <Link key={id} href={`/workspace/opportunities/${encodeURIComponent(id)}`}>
                              Opportunity artifact {id.slice(0, 8)}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
              </div>
            </PanelBody>
          </Panel>
        ))
      )}
    </div>
  );
}
