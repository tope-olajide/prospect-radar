"use client";

import { useState } from "react";

export function UnsubscribeClient({ token }: { token: string }) {
  const [status, setStatus] = useState<"idle" | "pending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function confirm() {
    setStatus("pending");
    setMessage("");
    try {
      const response = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: "unsubscribe" }),
      });
      const payload = (await response.json()) as { message?: string; error?: { message?: string } };
      if (!response.ok) {
        setMessage(payload.error?.message ?? "This unsubscribe link is invalid or has expired.");
        setStatus("error");
        return;
      }
      setMessage(payload.message ?? "Opportunity emails are off.");
      setStatus("done");
    } catch {
      setMessage("The request could not be completed.");
      setStatus("error");
    }
  }

  if (!token) return <p className="notice notice-error">This unsubscribe link is incomplete.</p>;
  if (status === "done") {
    return <p className="notice notice-success">{message}</p>;
  }
  return (
    <div className="stack-sm">
      <p>This will turn off opportunity alert emails for your Prospect Radar account and cancel pending emails.</p>
      <p className="small muted">Your in-app Radar stays available. You can enable email alerts again in Settings.</p>
      <div>
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={status === "pending"}>
          {status === "pending" ? "Turning off…" : "Turn off opportunity emails"}
        </button>
      </div>
      {message ? <p className="notice notice-error" role="alert">{message}</p> : null}
    </div>
  );
}
