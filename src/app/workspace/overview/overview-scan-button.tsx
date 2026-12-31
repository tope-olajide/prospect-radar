"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowUpRight, Play } from "lucide-react";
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
      setMessage("Scan queued. The durable run continues even if this page closes.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The scan could not be started.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fd-scan-action">
      <div className="fd-scan-action-buttons">
        <button
          type="button"
          className="btn btn-primary"
          onClick={start}
          disabled={busy || !hasCareerTrack}
        >
          <Play size={14} aria-hidden="true" />
          {busy ? "Starting…" : "Start Career scan"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => router.push("/workspace/radar?track=career")}
        >
          Open Career Radar
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </div>
      {!hasCareerTrack ? <p className="fd-scan-hint">Activate a Career track first.</p> : null}
      {message ? (
        <p className="fd-scan-hint" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="fd-scan-hint fd-inline-note-warn" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
