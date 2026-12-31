"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";

const STAGES = [
  ["new", "New"],
  ["review", "In review"],
  ["qualified", "Qualified"],
  ["saved", "Saved"],
  ["prepared", "Prepared"],
  ["applied", "Applied"],
  ["contacted", "Contacted"],
  ["interview", "Interview"],
  ["proposal", "Proposal"],
  ["negotiation", "Negotiation"],
  ["won", "Won"],
  ["lost", "Lost"],
  ["archived", "Archived"],
] as const;

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

export function OpportunityControls({
  opportunityId,
  stage: initialStage,
  nextAction: initialNextAction,
}: {
  opportunityId: string;
  stage: string;
  nextAction: string;
}) {
  const router = useRouter();
  const [stage, setStage] = useState(initialStage);
  const [nextAction, setNextAction] = useState(initialNextAction);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage("");
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("The form expired. Reload and try again.");
        return;
      }
      const response = await fetch(`/api/opportunities/${opportunityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ stage, nextAction }),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "Unable to save this change.");
        return;
      }
      setMessage("Stage and next step saved.");
      router.refresh();
    } catch {
      setError("Unable to save this change.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="opportunity-controls-heading">
      <div className="panel-header">
        <div>
          <p className="eyebrow">Your move</p>
          <h2 id="opportunity-controls-heading">Stage and next step</h2>
        </div>
      </div>
      <form className="panel-body stack-sm" onSubmit={save}>
        <label className="fd-control">
          <span>Stage</span>
          <select value={stage} onChange={(event) => setStage(event.target.value)}>
            {STAGES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="fd-control">
          <span>Next step</span>
          <textarea
            rows={4}
            maxLength={2000}
            placeholder="What happens next, and who owns it?"
            value={nextAction}
            onChange={(event) => setNextAction(event.target.value)}
          />
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {message ? <p className="form-success" role="status">{message}</p> : null}
        <div className="row">
          <button className="btn btn-primary" type="submit" disabled={pending}>
            <Save size={15} aria-hidden="true" />
            {pending ? "Saving..." : "Save decision"}
          </button>
        </div>
      </form>
    </section>
  );
}
