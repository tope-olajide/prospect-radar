"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

export function UnsubscribePanel({
  token,
  initialConsent,
}: {
  token: string;
  initialConsent: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleUnsubscribe() {
    if (pending || done) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/stage/notifications/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: unknown; unsubscribed?: unknown }
        | null;
      if (!response.ok || data?.unsubscribed !== true) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "The opt-out request could not be completed.",
        );
        return;
      }
      setDone(true);
    } catch {
      setError("The opt-out request could not be completed.");
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <p className="alert alert-success" role="status">
        Opportunity emails are now turned off for this workspace.
      </p>
    );
  }
  return (
    <div className="auth-form">
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}
      {initialConsent ? (
        <Button type="button" variant="primary" onClick={handleUnsubscribe} disabled={pending}>
          {pending ? "Opting out." : "Opt out of opportunity emails"}
        </Button>
      ) : (
        <p className="small muted">No further action is needed.</p>
      )}
    </div>
  );
}
