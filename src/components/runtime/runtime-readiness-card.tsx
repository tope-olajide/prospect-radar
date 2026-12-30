import Link from "next/link";
import { Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import type { RuntimeReadiness } from "@/modules/runtime/readiness";

const REQUIRED = new Set(["box", "tavily"]);
const LABELS: Record<string, string> = {
  box: "Box",
  tavily: "Tavily",
  gemini: "Gemini",
  github: "GitHub",
};

function connectorTone(state: string): "neutral" | "violet" | "cyan" | "amber" | "rose" {
  if (state === "connected") return "cyan";
  if (state === "setup") return "amber";
  if (state === "restricted" || state === "reauthorization" || state === "unavailable") {
    return "rose";
  }
  return "neutral";
}

function dateLabel(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "No activity recorded";
}

export function RuntimeReadinessCard({
  readiness,
  detailed = false,
}: {
  readiness: RuntimeReadiness;
  detailed?: boolean;
}) {
  const required = readiness.connectors.filter((connector) => REQUIRED.has(connector.name));
  const needsAttention = readiness.connectors.some(
    (connector) => connector.state === "restricted" || connector.state === "reauthorization",
  );
  const workerNeedsAttention = readiness.worker.state === "disabled" || readiness.worker.state === "unknown";
  const storageReady = readiness.storage.state === "ready";
  const runtimeKnown = readiness.runtime.kind !== "unknown";

  let label = "Ready";
  let tone: "cyan" | "amber" | "rose" | "neutral" = "cyan";
  if (!runtimeKnown || !storageReady) {
    label = "Unavailable";
    tone = "rose";
  } else if (required.some((connector) => connector.state === "setup")) {
    label = "Setup needed";
    tone = "amber";
  } else if (needsAttention || workerNeedsAttention) {
    label = "Needs attention";
    tone = "amber";
  }

  return (
    <Panel>
      <PanelHeader
        title="System readiness"
        description="Live checks, not environment assumptions. Missing connectors are never shown as connected."
        action={<StatusBadge tone={tone}>{label}</StatusBadge>}
      />
      <PanelBody>
        <div className="grid-two" style={{ gap: "1rem" }}>
          <div className="stack-sm">
            <p className="eyebrow" style={{ margin: 0 }}>Runtime</p>
            <p style={{ margin: 0 }}>
              <strong>{readiness.runtime.kind === "unknown" ? "Not configured" : readiness.runtime.kind}</strong>
              {readiness.runtime.kind !== "unknown" ? ` · ${readiness.runtime.name}` : ""}
            </p>
            <p className="small muted" style={{ margin: 0 }}>Source: explicit environment configuration</p>
            <p className="eyebrow" style={{ margin: "0.5rem 0 0" }}>Durable storage</p>
            <p style={{ margin: 0 }}>
              <strong>{storageReady ? "Ready" : "Unavailable"}</strong>
              {` · ${readiness.storage.writable ? "writable" : "not writable"}`}
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              Root {readiness.storage.durableRootConfigured ? "configured" : "not verified"} · integrity {readiness.storage.integrity}
            </p>
            <p className="eyebrow" style={{ margin: "0.5rem 0 0" }}>Worker</p>
            <p style={{ margin: 0 }}>
              <strong>{readiness.worker.embedded ? "Embedded" : "Disabled"}</strong>
              {` · ${readiness.worker.state}`}
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              Last job activity: {dateLabel(readiness.worker.lastActivityAt)}
            </p>
          </div>

          <div className="stack-sm">
            <p className="eyebrow" style={{ margin: 0 }}>Connectors</p>
            {readiness.connectors.map((connector) => (
              <div key={connector.name} className="row-between" style={{ alignItems: "flex-start", gap: "0.75rem" }}>
                <div>
                  <strong>{LABELS[connector.name] ?? connector.name}</strong>
                  <span className="small muted">
                    {REQUIRED.has(connector.name) ? " · required" : " · optional for this demo"}
                  </span>
                  {detailed && connector.reason ? (
                    <p className="small muted" style={{ margin: "0.15rem 0 0" }}>{connector.reason}</p>
                  ) : null}
                </div>
                <StatusBadge tone={connectorTone(connector.state)}>{connector.state}</StatusBadge>
              </div>
            ))}
            {!detailed ? (
              <p className="small muted" style={{ margin: 0 }}>
                Box and Tavily are required. Gemini and GitHub are optional for this demo.
              </p>
            ) : null}
          </div>
        </div>

        <div className="stack-sm" style={{ marginTop: "1rem" }}>
          <p className="eyebrow" style={{ margin: 0 }}>Latest scheduled discovery</p>
          {readiness.lastScheduledDiscovery ? (
            <div className="row-between" style={{ alignItems: "flex-start", gap: "0.75rem" }}>
              <div>
                <strong>{readiness.lastScheduledDiscovery.status}</strong>
                <p className="small muted" style={{ margin: 0 }}>
                  {readiness.lastScheduledDiscovery.finishedAt
                    ? `Finished ${dateLabel(readiness.lastScheduledDiscovery.finishedAt)}`
                    : "Still in progress or not yet finished"}
                </p>
              </div>
              <Link
                href={`/workspace/runs/${encodeURIComponent(readiness.lastScheduledDiscovery.id)}`}
                className="btn btn-secondary btn-sm"
              >
                View run receipt
              </Link>
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              No automation-queued discovery run has been recorded for this workspace.
            </p>
          )}
          {!detailed ? (
            <p className="small muted" style={{ margin: 0 }}>
              Platform automations are separate from the locally stored due-work schedules.
            </p>
          ) : null}
        </div>
      </PanelBody>
    </Panel>
  );
}
