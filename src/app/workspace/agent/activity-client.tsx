"use client";

import { useEffect, useState } from "react";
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
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Agent</p>
        <h2 className="mt-2 text-3xl font-semibold text-white">Routing history</h2>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">
          See which connector was selected, why it ran, and how its usage was accounted for.
          Private page content and credentials are not shown in this summary.
        </p>
      </div>
      {error ? <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-slate-400">Loading routing history…</p>
      ) : items.length === 0 ? (
        <EmptyState title="No connector activity yet" description="Run a scan to see routing decisions and connector contributions." />
      ) : (
        runs.map((runId) => (
          <Panel key={runId}>
            <PanelHeader title={runId === "unattached" ? "Unattached operation" : `Run ${runId}`} />
            <PanelBody>
              <div className="space-y-3">
                {items
                  .filter((item) => (item.runId ?? "unattached") === runId)
                  .map((item) => (
                    <div key={item.id} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-white">{item.provider}</span>
                        <StatusBadge tone={item.outcome === "succeeded" ? "cyan" : item.outcome === "failed" ? "rose" : "neutral"}>
                          {item.outcome}
                        </StatusBadge>
                        {item.fixture ? <StatusBadge tone="amber">Test fixture</StatusBadge> : null}
                        {item.cacheHit ? <StatusBadge tone="neutral">Cache</StatusBadge> : null}
                      </div>
                      <p className="mt-2 text-sm text-slate-300">{item.reason}</p>
                      <dl className="mt-3 grid gap-2 text-xs text-slate-400 sm:grid-cols-3">
                        <div><dt className="uppercase tracking-wide">Operation</dt><dd className="text-slate-200">{item.operation} · {item.decision}</dd></div>
                        <div><dt className="uppercase tracking-wide">Usage</dt><dd className="text-slate-200">{item.estimatedUnits} estimated / {item.actualUnits ?? "unknown"} actual {item.usageUnit} ({item.usageProvenance})</dd></div>
                        <div><dt className="uppercase tracking-wide">Outcome</dt><dd className="text-slate-200">{item.errorMessage ?? item.outcome}</dd></div>
                      </dl>
                      {item.opportunityIds.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {item.opportunityIds.map((id) => (
                            <a key={id} href="/workspace/radar" className="rounded border border-cyan-400/30 px-2 py-1 text-xs text-cyan-200 hover:bg-cyan-400/10">
                              Opportunity artifact {id.slice(0, 8)}
                            </a>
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
