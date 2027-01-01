"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";
import { titleCase } from "@/lib/workspace-format";

export type ReviewFact = {
  id: string;
  type: string;
  key: string;
  value: unknown;
  confidence: number;
  status: string;
  sourceName: string | null;
  sourceType: string;
};

function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

export function EvidenceFactsReview({ initialFacts }: { initialFacts: ReviewFact[] }) {
  const router = useRouter();
  const [facts, setFacts] = useState(initialFacts);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => setFacts(initialFacts), [initialFacts]);

  async function decide(fact: ReviewFact, decision: "confirm" | "edit" | "reject") {
    if (busy) return;
    setBusy(`${fact.id}:${decision}`);
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("Your session form expired. Reload the page and try again.");
        return;
      }
      let value: string | string[] | undefined;
      if (decision === "edit") {
        if (!editValue.trim()) {
          setError("Enter a corrected value before saving.");
          setBusy("");
          return;
        }
        value = Array.isArray(fact.value)
          ? editValue.split(",").map((item) => item.trim()).filter(Boolean)
          : editValue.trim();
      }
      const response = await fetch(
        `/api/profile/facts/${encodeURIComponent(fact.id)}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
          body: JSON.stringify(
            decision === "edit" ? { decision, value } : { decision },
          ),
        },
      );
      const data = (await response.json().catch(() => null)) as {
        fact?: { status?: string; value?: unknown };
        error?: unknown;
      } | null;
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok || !data?.fact) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "That decision could not be saved. Your fact was not changed.",
        );
        return;
      }
      setFacts((current) =>
        current.map((item) =>
          item.id === fact.id
            ? {
                ...item,
                status: typeof data.fact?.status === "string" ? data.fact.status : item.status,
                value: data.fact?.value !== undefined ? data.fact.value : item.value,
              }
            : item,
        ),
      );
      if (decision === "edit") setEditingId(null);
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Nothing was changed.");
    } finally {
      setBusy("");
    }
  }

  if (facts.length === 0) {
    return <p className="muted">No facts have been extracted from evidence yet.</p>;
  }

  return (
    <div className="stack" role="list" aria-live="polite">
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {facts.map((fact) => {
        const editing = editingId === fact.id;
        const pending = busy.startsWith(`${fact.id}:`);
        return (
          <article
            className="fact-card"
            data-status={fact.status}
            id={`fact-${fact.id}`}
            key={fact.id}
            role="listitem"
          >
            <div className="row-between">
              <div className="row">
                <span className="badge">{titleCase(fact.type)}</span>
                <strong>{fact.key}</strong>
              </div>
              <span className="badge">
                {fact.status === "confirmed"
                  ? "Confirmed"
                  : fact.status === "rejected"
                    ? "Rejected"
                    : "Needs review"}
              </span>
            </div>

            {editing ? (
              <div className="stack-sm">
                <label className="fd-control">
                  <span>Correct “{fact.key}”</span>
                  <textarea
                    rows={Array.isArray(fact.value) ? 3 : 2}
                    value={editValue}
                    onChange={(event) => setEditValue(event.target.value)}
                    autoFocus
                  />
                </label>
                <div className="row">
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={pending}
                    onClick={() => void decide(fact, "edit")}
                  >
                    {pending ? "Saving..." : "Save correction"}
                  </button>
                  <button className="btn" type="button" onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <p className="fact-value">{displayValue(fact.value)}</p>
            )}

            <div className="row-between">
              <p className="small muted" style={{ margin: 0 }}>
                {fact.sourceName ? `From ${fact.sourceName}` : "No linked source file"}
                {fact.confidence > 0 ? ` · ${Math.round(fact.confidence * 100)}% confidence` : ""}
              </p>
              <div className="row">
                {fact.status !== "confirmed" ? (
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={pending}
                    onClick={() => void decide(fact, "confirm")}
                  >
                    <Check size={14} aria-hidden="true" />
                    Confirm
                  </button>
                ) : null}
                <button
                  className="btn"
                  type="button"
                  disabled={pending || editing}
                  onClick={() => {
                    setEditingId(fact.id);
                    setEditValue(displayValue(fact.value));
                  }}
                >
                  <Pencil size={14} aria-hidden="true" />
                  Correct
                </button>
                {fact.status !== "rejected" ? (
                  <button
                    className="btn"
                    type="button"
                    disabled={pending}
                    onClick={() => void decide(fact, "reject")}
                  >
                    <X size={14} aria-hidden="true" />
                    Reject
                  </button>
                ) : null}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
