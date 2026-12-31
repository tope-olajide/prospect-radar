"use client";

import { useEffect, useState } from "react";
import {
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  StatusBadge,
} from "@/components/ui";
import { mutateJson, readJson } from "@/lib/client-api";
import { NotificationSettingsPanel } from "./notification-settings";

type ProviderPolicy = {
  provider: string;
  label: string;
  description: string;
  setupGuidance: string;
  capabilities: Array<{ operation: string; allowed: boolean }>;
  units: string[];
  priority: number;
  enabled: boolean;
  freeOnly: boolean;
  paid: boolean;
  verified: boolean;
  verifiedAt: string | null;
  expiresAt: string | null;
  connectionState: string;
  lastCheckedAt: string | null;
  allowedOperations: string[];
  limits: Record<string, Record<string, number>>;
  policyRevision: number;
  ready: boolean;
  disabledReason: string | null;
  usage: Record<string, { monthUsed: number; maximum: number | null; remaining: number | null; reserved: number }>;
  readiness: Array<{
    operation: string;
    state: string;
    detail: string | null;
    lastProbeAt: string | null;
    resultReference: string | null;
  }>;
};

function ProviderCard({
  provider,
  onChange,
}: {
  provider: ProviderPolicy;
  onChange: (next: ProviderPolicy) => void;
}) {
  const [enabled, setEnabled] = useState(provider.enabled);
  const [verified, setVerified] = useState(provider.verified);
  const [priority, setPriority] = useState(provider.priority);
  const [operations, setOperations] = useState(provider.allowedOperations);
  const [monthly, setMonthly] = useState(provider.limits.request?.allowance ?? provider.limits.request?.monthly ?? 0);
  const [perRun, setPerRun] = useState(provider.limits.request?.perRun ?? 0);
  const [reserve, setReserve] = useState(provider.limits.request?.safetyReserve ?? 0);
  const [expiresAt, setExpiresAt] = useState(provider.expiresAt ?? "");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(provider.enabled || provider.ready);
  const isDirect = provider.provider === "publicboards";

  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await mutateJson<{ provider: ProviderPolicy }>(
        `/api/integrations/${encodeURIComponent(provider.provider)}/policy`,
        "PUT",
        {
          enabled,
          verified,
          priority,
          freeOnly: provider.paid ? false : true,
          allowedOperations: operations,
          limits: {
            request: {
              allowance: Math.max(0, monthly),
              perRun: Math.max(1, perRun),
              safetyReserve: Math.max(0, reserve),
            },
          },
          expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59Z`).toISOString() : null,
        },
      );
      const refreshed = await readJson<{ providers: ProviderPolicy[] }>("/api/integrations");
      const next = refreshed.providers.find((item) => item.provider === result.provider.provider);
      if (next) onChange(next);
      setMessage("Provider policy saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The provider settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function probe() {
    setChecking(true);
    setError("");
    setMessage("");
    try {
      const result = await mutateJson<{ message: string }>(
        `/api/integrations/${encodeURIComponent(provider.provider)}/check`,
        "POST",
        { probe: true },
      );
      setMessage(result.message);
      const refreshed = await readJson<{ providers: ProviderPolicy[] }>("/api/integrations");
      const next = refreshed.providers.find((item) => item.provider === provider.provider);
      if (next) onChange(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The live probe could not run.");
    } finally {
      setChecking(false);
    }
  }

  async function check() {
    setChecking(true);
    setError("");
    setMessage("");
    try {
      const result = await mutateJson<{
        connectionState: string;
        message: string;
        policy?: { policyRevision: number };
      }>(`/api/integrations/${encodeURIComponent(provider.provider)}/check`, "POST", {});
      setMessage(result.message);
      const refreshed = await readJson<{ providers: ProviderPolicy[] }>("/api/integrations");
      const next = refreshed.providers.find((item) => item.provider === provider.provider);
      if (next) onChange(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The provider could not be checked.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <Panel className="fd-settings-provider">
      <PanelHeader
        title={provider.label}
        description={provider.description}
        action={
          <StatusBadge tone={provider.enabled && provider.ready ? "cyan" : provider.connectionState === "connected" ? "amber" : "neutral"}>
            {provider.enabled && provider.ready ? "Ready" : provider.enabled ? "Needs attention" : "Not enabled"}
          </StatusBadge>
        }
      />
      <details
        className="fd-provider-config"
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary>Review connection, operations, and request limits</summary>
        <PanelBody>
          <div className="stack-sm">
          <p className="small muted" style={{ margin: 0 }}>{provider.setupGuidance}</p>
          <p className="small">
            Connection: <strong>{provider.connectionState}</strong>
            {provider.lastCheckedAt ? ` · checked ${new Date(provider.lastCheckedAt).toLocaleString()}` : " · not checked yet"}
          </p>
          {provider.disabledReason ? (
            <p className="notice notice-info" style={{ margin: 0 }}>{provider.disabledReason}</p>
          ) : null}
          <div className="row-between" style={{ alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
            <label className="checkbox-row">
              <input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} />
              {provider.paid
                ? "I verified this sender configuration and set an explicit request budget."
                : "I verified this provider offers the operations I selected at zero cost."}
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
                disabled={!verified && !isDirect}
              />
              {provider.paid ? "Enable for request-budgeted email sending" : "Enable for unattended scans"}
            </label>
          </div>
          <label className="field">
            <span className="field-label">Priority (lower runs first)</span>
            <input
              className="field-input"
              type="number"
              min={0}
              max={100}
              value={priority}
              onChange={(event) => setPriority(Number(event.target.value))}
            />
          </label>
          <fieldset style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.75rem" }}>
            <legend className="small muted">Allowed operations</legend>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {provider.capabilities.map((capability) => (
                <label className="checkbox-row" key={capability.operation}>
                  <input
                    type="checkbox"
                    checked={operations.includes(capability.operation)}
                    onChange={(event) =>
                      setOperations((current) =>
                        event.target.checked
                          ? [...current, capability.operation]
                          : current.filter((item) => item !== capability.operation),
                      )
                    }
                  />
                  {capability.operation}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid-three" style={{ gap: "0.75rem" }}>
            <label className="field">
              <span className="field-label">{provider.paid ? "Paid request allowance / month" : "Free request allowance / month"}</span>
              <input className="field-input" type="number" min={0} value={monthly} onChange={(event) => setMonthly(Number(event.target.value))} />
            </label>
            <label className="field">
              <span className="field-label">Maximum requests / run</span>
              <input className="field-input" type="number" min={1} value={perRun} onChange={(event) => setPerRun(Number(event.target.value))} />
            </label>
            <label className="field">
              <span className="field-label">Safety reserve</span>
              <input className="field-input" type="number" min={0} value={reserve} onChange={(event) => setReserve(Number(event.target.value))} />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Eligibility expires <span className="field-optional">(optional)</span></span>
            <input className="field-input" type="date" value={expiresAt.slice(0, 10)} onChange={(event) => setExpiresAt(event.target.value)} />
          </label>
          <p className="small muted" style={{ margin: 0 }}>
            {Object.entries(provider.usage)
              .map(([unit, usage]) => `${unit}: ${usage.monthUsed}${usage.maximum === null ? "" : ` / ${usage.maximum}`} used this month`)
              .join(" · ")}
            {" · "}Local conservative ledger; live provider balance is not assumed.
          </p>
          {provider.readiness.length > 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              Readiness: {provider.readiness.map((item) => `${item.operation} ${item.state}${item.detail ? ` — ${item.detail}` : ""}`).join(" · ")}
            </p>
          ) : null}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save policy"}
            </button>
            {!isDirect ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={check} disabled={checking}>
                {checking ? "Checking…" : "Check connection"}
              </button>
            ) : null}
            {!isDirect && provider.connectionState === "connected" && provider.capabilities.some((item) => item.operation === "search") ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={probe} disabled={checking}>
                Authorize live search probe
              </button>
            ) : null}
          </div>
          {message ? <p className="notice notice-success" role="status" style={{ margin: 0 }}>{message}</p> : null}
          {error ? <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
          </div>
        </PanelBody>
      </details>
    </Panel>
  );
}

export function SettingsClient() {
  const [providers, setProviders] = useState<ProviderPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    readJson<{ providers: ProviderPolicy[] }>("/api/integrations")
      .then((data) => setProviders(data.providers))
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Providers could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="fd-muted-note" role="status">Loading providers…</p>;
  if (error) return <p className="alert alert-error" role="alert">{error}</p>;
  if (providers.length === 0) {
    return <EmptyState title="No discovery providers" description="No provider catalog is available for this workspace." />;
  }
  return (
    <div className="stack fd-settings-stack" style={{ gap: "1rem" }}>
      <p className="notice notice-info" style={{ margin: 0 }}>
        Unattended calls stay off until readiness is confirmed. Discovery providers remain free-only. Resend email sending
        requires an explicit request budget and only runs after you choose to send.
      </p>
      <NotificationSettingsPanel />
      {providers.map((provider) => (
        <ProviderCard
          key={provider.provider}
          provider={provider}
          onChange={(next) =>
            setProviders((current) => current.map((item) => (item.provider === next.provider ? next : item)))
          }
        />
      ))}
    </div>
  );
}
