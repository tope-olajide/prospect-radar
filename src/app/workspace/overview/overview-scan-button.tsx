"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { mutateJson } from "@/lib/client-api";

export function OverviewScanButton({ hasCareerTrack }: { hasCareerTrack: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await mutateJson("/api/scans", "POST", { idempotencyKey: crypto.randomUUID() });
      setMessage("Scan queued. The durable run will continue even if the page closes.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The scan could not be started.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-sm" style={{ alignItems: "flex-end" }}>
      <button type="button" className="btn btn-primary" onClick={start} disabled={busy || !hasCareerTrack}>
        {busy ? "Starting…" : "Start Career scan"}
      </button>
      {!hasCareerTrack ? <p className="small muted" style={{ margin: 0 }}>Activate a Career track first.</p> : null}
      {message ? <p className="small" role="status" style={{ margin: 0 }}>{message}</p> : null}
      {error ? <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
    </div>
  );
}
