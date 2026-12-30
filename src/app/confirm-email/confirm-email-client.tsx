"use client";

import { useState } from "react";

export function ConfirmEmailClient({ token }: { token: string }) {
  const [status, setStatus] = useState<"idle" | "pending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function confirm() {
    setStatus("pending");
    setMessage("");
    try {
      const response = await fetch("/api/notifications/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json()) as { message?: string; error?: { message?: string } };
      if (!response.ok) {
        setMessage(payload.error?.message ?? "This verification link is invalid or has expired.");
        setStatus("error");
        return;
      }
      setMessage(payload.message ?? "Email address verified.");
      setStatus("done");
    } catch {
      setMessage("The verification request could not be completed.");
      setStatus("error");
    }
  }

  if (!token) {
    return <p className="notice notice-error">This verification link is incomplete.</p>;
  }
  if (status === "done") {
    return (
      <div className="stack-sm">
        <p className="notice notice-success">{message}</p>
        <p className="small muted">Opportunity alerts stay off until you sign in and enable them in Settings.</p>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <p>Confirm that this is your email address for Prospect Radar opportunity alerts.</p>
      <div>
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={status === "pending"}>
          {status === "pending" ? "Verifying…" : "Confirm email address"}
        </button>
      </div>
      {message ? <p className="notice notice-error" role="alert">{message}</p> : null}
    </div>
  );
}
