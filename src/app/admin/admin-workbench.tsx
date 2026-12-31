"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import type { AdminAuditEntry, AdminOverview, PlatformAdminSession } from "@/modules/admin/postgres";

async function fetchCsrf(): Promise<string | null> {
  const response = await fetch("/api/admin/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "—";
}

export function AdminWorkbench({ session }: { session: PlatformAdminSession }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [audit, setAudit] = useState<AdminAuditEntry[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [selectedWorkspace, setSelectedWorkspace] = useState("");
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [quotaPeriod, setQuotaPeriod] = useState<"daily" | "monthly" | "total">("monthly");
  const [quotaLimit, setQuotaLimit] = useState("1000");
  const [quotaEnabled, setQuotaEnabled] = useState(true);

  const load = useCallback(async () => {
    const [overviewResponse, auditResponse] = await Promise.all([
      fetch("/api/admin/overview", { cache: "no-store" }),
      fetch("/api/admin/audit?limit=100", { cache: "no-store" }),
    ]);
    if (overviewResponse.ok) {
      setOverview((await overviewResponse.json()) as AdminOverview);
    }
    if (auditResponse.ok) {
      const data = (await auditResponse.json()) as { entries: AdminAuditEntry[] };
      setAudit(data.entries);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(action: "suspend" | "reactivate" | "adjust_quota") {
    if (pending) return;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const csrfToken = await fetchCsrf();
      if (!csrfToken) {
        setError("Unable to obtain a CSRF token.");
        return;
      }
      const payload: Record<string, unknown> = {
        action,
        workspaceId: selectedWorkspace,
        reason,
        confirmation,
        currentPassword,
      };
      if (action === "adjust_quota") {
        payload.period = quotaPeriod;
        payload.limitUnits = Number(quotaLimit);
        payload.enabled = quotaEnabled;
      }
      const response = await fetch("/api/admin/workspaces/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "The action failed.");
        return;
      }
      setMessage("Action recorded in the audit log.");
      setConfirmation("");
      setReason("");
      setCurrentPassword("");
      await load();
    } catch {
      setError("The action could not be completed.");
    } finally {
      setPending(false);
    }
  }

  async function handleLogout() {
    const csrfToken = await fetchCsrf();
    if (!csrfToken) return;
    await fetch("/api/admin/auth/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken },
    });
    window.location.href = "/admin/login";
  }

  const selected = overview?.workspaces.find((w) => w.workspaceId === selectedWorkspace);

  return (
    <main className="container" style={{ padding: "2rem 1rem", maxWidth: 1100 }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center" }}>
        <div>
          <p className="eyebrow">Platform administration</p>
          <h1>Operations overview</h1>
          <p className="muted">
            Signed in as {session.email} ({session.role}). Aggregate operational data only.
          </p>
        </div>
        <Button onClick={handleLogout}>Sign out</Button>
      </header>

      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {message ? <p className="alert" role="status">{message}</p> : null}

      {overview ? (
        <>
          <section aria-labelledby="service-health-heading" style={{ marginTop: 24 }}>
            <h2 id="service-health-heading">Service health</h2>
            <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
              <div><dt>Database</dt><dd>{overview.service.database}</dd></div>
              <div><dt>Admin boundary</dt><dd>{overview.service.adminBoundary}</dd></div>
              <div><dt>Signup</dt><dd>{overview.service.signup}</dd></div>
              <div><dt>Worker</dt><dd>{overview.service.worker}</dd></div>
              <div><dt>Discovery</dt><dd>{overview.service.discovery}</dd></div>
              <div><dt>Scheduled discovery</dt><dd>{overview.service.scheduledDiscovery}</dd></div>
            </dl>
          </section>

          <section aria-labelledby="totals-heading" style={{ marginTop: 24 }}>
            <h2 id="totals-heading">Aggregate totals</h2>
            <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
              <div><dt>Workspaces</dt><dd>{formatNumber(overview.totals.workspaceCount)}</dd></div>
              <div><dt>Active</dt><dd>{formatNumber(overview.totals.activeWorkspaceCount)}</dd></div>
              <div><dt>Suspended</dt><dd>{formatNumber(overview.totals.suspendedWorkspaceCount)}</dd></div>
              <div><dt>Members</dt><dd>{formatNumber(overview.totals.memberCount)}</dd></div>
              <div><dt>Profiles</dt><dd>{formatNumber(overview.totals.profileCount)}</dd></div>
              <div><dt>Evidence files</dt><dd>{formatNumber(overview.totals.evidenceFileCount)}</dd></div>
              <div><dt>Jobs</dt><dd>{formatNumber(overview.totals.jobCount)}</dd></div>
              <div><dt>Queued jobs</dt><dd>{formatNumber(overview.totals.queuedJobCount)}</dd></div>
              <div><dt>Usage units</dt><dd>{formatNumber(overview.totals.usageUnits)}</dd></div>
            </dl>
          </section>

          <section aria-labelledby="workspaces-heading" style={{ marginTop: 24 }}>
            <h2 id="workspaces-heading">Workspaces</h2>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left" }}>Workspace</th>
                    <th style={{ textAlign: "left" }}>Status</th>
                    <th style={{ textAlign: "right" }}>Members</th>
                    <th style={{ textAlign: "right" }}>Profiles</th>
                    <th style={{ textAlign: "right" }}>Evidence</th>
                    <th style={{ textAlign: "right" }}>Jobs</th>
                    <th style={{ textAlign: "right" }}>Usage</th>
                    <th style={{ textAlign: "left" }}>Quota</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {overview.workspaces.map((workspace) => (
                    <tr key={workspace.workspaceId}>
                      <td>
                        <div>{workspace.workspaceName}</div>
                        <small className="muted">{workspace.workspaceId}</small>
                      </td>
                      <td>{workspace.status}</td>
                      <td style={{ textAlign: "right" }}>{workspace.memberCount}</td>
                      <td style={{ textAlign: "right" }}>{workspace.profileCount}</td>
                      <td style={{ textAlign: "right" }}>{workspace.evidenceFileCount}</td>
                      <td style={{ textAlign: "right" }}>{workspace.jobCount}</td>
                      <td style={{ textAlign: "right" }}>{formatNumber(workspace.usageUnits)}</td>
                      <td>
                        {workspace.quotaLimitUnits === null
                          ? "—"
                          : `${workspace.quotaEnabled ? "" : "off · "}${workspace.quotaPeriod} ${workspace.quotaLimitUnits}`}
                      </td>
                      <td>
                        <Button onClick={() => setSelectedWorkspace(workspace.workspaceId)}>
                          Select
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="actions-heading" style={{ marginTop: 24 }}>
            <h2 id="actions-heading">Operational action</h2>
            <p className="muted">
              Choose a workspace, provide a reason, type the exact confirmation, and
              re-enter your admin password. Every change is audited.
            </p>
            <div className="field">
              <label className="field-label" htmlFor="admin-workspace">Workspace ID</label>
              <input
                id="admin-workspace"
                className="field-input"
                value={selectedWorkspace}
                onChange={(event) => setSelectedWorkspace(event.target.value)}
                placeholder="Select a workspace above"
                required
              />
              {selected ? (
                <small className="muted">
                  Selected: {selected.workspaceName} — current status {selected.status}
                </small>
              ) : null}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="admin-reason">Reason</label>
              <input
                id="admin-reason"
                className="field-input"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
              <div className="field">
                <label className="field-label" htmlFor="admin-period">Quota period</label>
                <select
                  id="admin-period"
                  className="field-input"
                  value={quotaPeriod}
                  onChange={(event) => setQuotaPeriod(event.target.value as "daily" | "monthly" | "total")}
                >
                  <option value="daily">daily</option>
                  <option value="monthly">monthly</option>
                  <option value="total">total</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="admin-limit">Quota limit units</label>
                <input
                  id="admin-limit"
                  className="field-input"
                  type="number"
                  min={0}
                  value={quotaLimit}
                  onChange={(event) => setQuotaLimit(event.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="admin-enabled">Quota enabled</label>
                <input
                  id="admin-enabled"
                  type="checkbox"
                  checked={quotaEnabled}
                  onChange={(event) => setQuotaEnabled(event.target.checked)}
                />
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="admin-confirmation">Confirmation</label>
              <input
                id="admin-confirmation"
                className="field-input"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="SUSPEND, REACTIVATE or ADJUST QUOTA"
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="admin-current-password">Current admin password</label>
              <input
                id="admin-current-password"
                className="field-input"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
              />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button variant="primary" disabled={pending} onClick={() => void runAction("suspend")}>
                Suspend workspace
              </Button>
              <Button disabled={pending} onClick={() => void runAction("reactivate")}>
                Reactivate workspace
              </Button>
              <Button disabled={pending} onClick={() => void runAction("adjust_quota")}>
                Adjust quota
              </Button>
            </div>
          </section>

          <section aria-labelledby="audit-heading" style={{ marginTop: 24 }}>
            <h2 id="audit-heading">Audit log</h2>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left" }}>Time</th>
                    <th style={{ textAlign: "left" }}>Actor</th>
                    <th style={{ textAlign: "left" }}>Action</th>
                    <th style={{ textAlign: "left" }}>Target</th>
                    <th style={{ textAlign: "left" }}>Reason</th>
                    <th style={{ textAlign: "left" }}>Request ID</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((entry) => (
                    <tr key={entry.id}>
                      <td>{formatDate(entry.createdAt)}</td>
                      <td>{entry.actorEmail ?? entry.actorAdminUserId}</td>
                      <td>{entry.action}</td>
                      <td>{entry.targetType}: {entry.targetId}</td>
                      <td>{entry.reason}</td>
                      <td><code>{entry.requestId}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>Loading operational overview…</p>
      )}
    </main>
  );
}
