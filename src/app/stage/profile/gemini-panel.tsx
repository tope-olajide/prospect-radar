"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type GeminiConsent = {
  status: "granted" | "withdrawn";
  policyVersion: string;
  policyText: string;
  current: boolean;
  recordedAt: string;
};

type GeminiBudget = {
  unitType: "request";
  period: "daily" | "monthly" | "total";
  resetPolicy: "calendar_utc";
  limitUnits: number;
  usedUnits: number;
  remainingUnits: number | null;
  enabled: boolean;
};

type GeminiStatus = {
  featureEnabled: boolean;
  liveEnabled: boolean;
  provider: "gemini";
  policyVersion: string;
  policyText: string;
  consent: GeminiConsent | null;
  budget: GeminiBudget | null;
  budgets?: GeminiBudget[];
  blockedReason: string | null;
  manualEntryAvailable: true;
};

async function postJson(path: string, body: Record<string, unknown>) {
  const csrfResponse = await fetch("/api/stage/auth/csrf", { cache: "no-store" });
  const csrfData = (await csrfResponse.json().catch(() => ({}))) as {
    csrfToken?: unknown;
  };
  if (!csrfResponse.ok || typeof csrfData.csrfToken !== "string") {
    throw new Error("Unable to prepare this change. Reload and try again.");
  }
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfData.csrfToken,
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { response, payload };
}

export function GeminiPanel() {
  const [status, setStatus] = useState<GeminiStatus | null>(null);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState<"status" | "consent" | "extract" | null>("status");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadStatus() {
    setBusy("status");
    try {
      const response = await fetch("/api/stage/gemini", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as GeminiStatus & {
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? "Gemini status could not be loaded.");
      setStatus(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Gemini status could not be loaded.");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  async function changeConsent(action: "grant" | "withdraw") {
    if (!status) return;
    setBusy("consent");
    setError("");
    setMessage("");
    try {
      const { response, payload } = await postJson("/api/stage/gemini/consent", {
        action,
        policyVersion: status.policyVersion,
      });
      if (!response.ok) {
        throw new Error(String(payload.error ?? "Consent could not be updated."));
      }
      setMessage(
        action === "grant"
          ? "Gemini consent recorded for the current processing policy."
          : "Gemini consent withdrawn. Further model calls are blocked.",
      );
      await loadStatus();
    } catch (consentError) {
      setError(consentError instanceof Error ? consentError.message : "Consent could not be updated.");
    } finally {
      setBusy(null);
    }
  }

  async function extract() {
    if (!status) return;
    setBusy("extract");
    setError("");
    setMessage("");
    try {
      const { response, payload } = await postJson(
        "/api/stage/gemini/profile-extraction",
        {
          description,
          requestId: crypto.randomUUID(),
        },
      );
      if (!response.ok) {
        throw new Error(String(payload.error ?? "Profile extraction could not be completed."));
      }
      const count = Array.isArray(payload.facts) ? payload.facts.length : 0;
      setMessage(`${count} extracted facts are proposed for review.`);
      setDescription("");
      window.setTimeout(() => window.location.reload(), 250);
    } catch (extractError) {
      setError(
        extractError instanceof Error
          ? extractError.message
          : "Profile extraction could not be completed. Add facts manually.",
      );
      setBusy(null);
      await loadStatus();
    }
  }

  const consentCurrent = status?.consent?.current === true;
  const budgets = status?.budgets ?? (status?.budget ? [status.budget] : []);
  const exhausted = budgets.some(
    (item) => item.remainingUnits !== null && item.remainingUnits <= 0,
  );
  const budgetsComplete =
    budgets.length === 3 &&
    budgets.every((item) => item.enabled) &&
    status?.blockedReason !== "BUDGET_NOT_CONFIGURED";
  const extractionReady =
    Boolean(status?.featureEnabled) &&
    consentCurrent &&
    budgetsComplete &&
    !exhausted;

  return (
    <section className="panel" id="gemini">
      <div className="panel-body stack-sm">
        <h2 style={{ margin: 0 }}>Gemini-assisted profile extraction</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Model processing is optional. Manual profile facts remain available at all times.
        </p>
        {!status ? (
          <p className="small muted">Loading model-processing status…</p>
        ) : (
          <>
            <p className="small" style={{ margin: 0 }}>
              <strong>Processing policy ({status.policyVersion}):</strong> {status.policyText}
            </p>
            <p className="small" style={{ margin: 0 }}>
              Consent:{" "}
              {consentCurrent
                ? `granted (${status.consent?.recordedAt})`
                : status.consent?.status === "granted"
                  ? "policy changed; review and grant again"
                  : "not granted"}
            </p>
            {budgets.length > 0 ? (
              <div className="small" style={{ margin: 0 }}>
                <strong>Budget:</strong>{" "}
                {budgetsComplete
                  ? "all approved limits active"
                  : "not configured completely by the platform operator"}
                <ul role="list" style={{ margin: "0.25rem 0 0", paddingLeft: "1.1rem" }}>
                  {budgets.map((item) => (
                    <li key={item.period}>
                      {item.period}: {item.usedUnits} of {item.limitUnits}{" "}
                      {item.unitType} units used; {item.remainingUnits ?? 0} remaining (
                      {item.period === "total"
                        ? "lifetime"
                        : `${item.resetPolicy} calendar`})
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="small" style={{ margin: 0 }}>
                Budget: not configured by the platform operator
              </p>
            )}
            {!status.featureEnabled ? (
              <p className="small muted" style={{ margin: 0 }}>
                Model-assisted extraction is disabled in this environment. Manual entry is available.
              </p>
            ) : null}
            {status.blockedReason === "BUDGET_EXHAUSTED" ? (
              <p className="small muted" style={{ margin: 0 }}>
                A workspace model budget limit is exhausted. Manual entry is available.
              </p>
            ) : null}
            {status.blockedReason === "BUDGET_NOT_CONFIGURED" ? (
              <p className="small muted" style={{ margin: 0 }}>
                Daily, monthly and lifetime model budgets must all be enabled. Manual entry
                is available.
              </p>
            ) : null}
            <div className="row">
              {consentCurrent ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void changeConsent("withdraw")}
                >
                  Withdraw Gemini consent
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void changeConsent("grant")}
                >
                  Grant Gemini consent
                </Button>
              )}
            </div>
            <div>
              <label htmlFor="gemini-profile-description" className="small">
                Profile description for model extraction
              </label>
              <textarea
                id="gemini-profile-description"
                className="field-input field-textarea"
                rows={4}
                maxLength={8000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div className="row">
              <Button
                type="button"
                variant="primary"
                disabled={busy !== null || !extractionReady || description.trim().length < 10}
                onClick={() => void extract()}
              >
                {busy === "extract" ? "Extracting…" : "Extract facts with Gemini"}
              </Button>
            </div>
            {message ? (
              <p className="alert-success" role="status">
                {message}
              </p>
            ) : null}
            {error ? (
              <p className="alert-error" role="alert">
                {error} Manual fact entry remains available.
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
