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
  const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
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
      const response = await fetch("/api/gemini", { cache: "no-store" });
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
      const { response, payload } = await postJson("/api/gemini/consent", {
        action,
        policyVersion: status.policyVersion,
      });
      if (!response.ok) {
        throw new Error(String(payload.error ?? "Consent could not be updated."));
      }
      setMessage(
        action === "grant"
          ? "AI processing is on for the current policy."
          : "AI processing is off. We will not send your evidence to the model.",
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
        "/api/gemini/profile-extraction",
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
          : "We could not suggest facts this time. You can add them yourself.",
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
        <h2 style={{ margin: 0 }}>AI-assisted evidence review</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Optional. We can suggest facts from text you provide, and you decide which to
          confirm. You can always add facts yourself.
        </p>
        {!status ? (
          <p className="small muted">Loading AI-processing status…</p>
        ) : (
          <>
            <p className="small" style={{ margin: 0 }}>
              <strong>How we process it:</strong> {status.policyText}
            </p>
            <p className="small" style={{ margin: 0 }}>
              Your consent:{" "}
              {consentCurrent
                ? "on"
                : status.consent?.status === "granted"
                  ? "off — the policy changed, so please review and allow it again"
                  : "off"}
            </p>
            {!status.featureEnabled ? (
              <p className="small muted" style={{ margin: 0 }}>
                AI-assisted extraction is not available on this deployment. You can still add facts yourself.
              </p>
            ) : status.blockedReason === "BUDGET_EXHAUSTED" ? (
              <p className="small muted" style={{ margin: 0 }}>
                This workspace has used its AI-processing allowance. You can still add facts yourself.
              </p>
            ) : !budgetsComplete || status.blockedReason === "BUDGET_NOT_CONFIGURED" ? (
              <p className="small muted" style={{ margin: 0 }}>
                AI processing is not set up on this deployment yet. You can still add facts yourself.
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
                  Turn off AI processing
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void changeConsent("grant")}
                >
                  Allow AI processing
                </Button>
              )}
            </div>
            <div>
              <label htmlFor="gemini-profile-description" className="small">
                What should we read to suggest facts?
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
                {busy === "extract" ? "Reading your evidence..." : "Suggest facts with AI"}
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
