"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

type Overview = {
  settings: {
    email: string | null;
    addressState: string;
    consent: boolean;
    trackIds: string[];
  };
  tracks: Array<{ id: string; type: string; active: boolean }>;
};

const STATE_LABEL: Record<string, string> = {
  unset: "No address",
  pending: "Verification pending",
  verified: "Verified",
  expired: "Verification expired",
  suppressed: "Suppressed",
};

const TRACK_LABEL: Record<string, string> = {
  career: "Career",
  client: "Client Acquisition",
  project: "Projects",
};

export function NotificationEmailControls() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [email, setEmail] = useState("");
  const [trackIds, setTrackIds] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function apply(next: Overview) {
    setOverview(next);
    setEmail(next.settings.email ?? "");
    setTrackIds(
      next.settings.trackIds.length > 0
        ? next.settings.trackIds
        : next.tracks.filter((track) => track.active).map((track) => track.id),
    );
  }

  async function refresh() {
    apply(await readJson<Overview>("/api/notifications"));
  }

  useEffect(() => {
    readJson<Overview>("/api/notifications")
      .then(apply)
      .catch(() => setOverview(null));
  }, []);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setMessage("");
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiRequestError || caught instanceof Error ? caught.message : "The request could not be completed.");
    } finally {
      setBusy("");
    }
  }

  if (!overview) return null;
  const state = overview.settings.addressState;
  const verified = state === "verified";

  return (
    <div className="stack-sm">
      <div className="row-between">
        <span>Opportunity email delivery</span>
        <StatusBadge tone={verified ? "cyan" : state === "pending" || state === "expired" || state === "suppressed" ? "amber" : "neutral"}>
          {STATE_LABEL[state] ?? state}
        </StatusBadge>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Optional. In-app Radar stays available with email off. Verify the address, then enable alerts separately.
      </p>
      <label className="field">
        <span className="field-label">Owner email</span>
        <input
          className="field-input"
          type="email"
          value={email}
          autoComplete="email"
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <fieldset style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.75rem" }}>
        <legend className="small muted">Alert me about</legend>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          {overview.tracks.map((track) => (
            <label className="checkbox-row" key={track.id}>
              <input
                type="checkbox"
                checked={trackIds.includes(track.id)}
                onChange={(event) =>
                  setTrackIds((current) =>
                    event.target.checked ? [...current, track.id] : current.filter((id) => id !== track.id),
                  )
                }
              />
              {TRACK_LABEL[track.type] ?? track.type}
              {track.active ? "" : " (inactive)"}
            </label>
          ))}
        </div>
      </fieldset>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy !== "" || email.trim().length === 0}
          onClick={() =>
            run("verify", async () => {
              const result = await mutateJson<{ message: string }>("/api/notifications/verify", "POST", {
                action: "verify",
                email,
              });
              await refresh();
              setMessage(result.message);
            })
          }
        >
          {busy === "verify" ? "Queuing…" : "Verify address"}
        </button>
        {overview.settings.consent ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy !== ""}
            onClick={() =>
              run("disable", async () => {
                await mutateJson("/api/notifications", "PUT", { consent: false });
                await refresh();
                setMessage("Opportunity email alerts are off.");
              })
            }
          >
            Turn off alerts
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy !== "" || !verified || trackIds.length === 0}
            onClick={() =>
              run("enable", async () => {
                await mutateJson("/api/notifications", "PUT", { trackIds, consent: true });
                await refresh();
                setMessage("Opportunity email alerts are on.");
              })
            }
          >
            {busy === "enable" ? "Enabling…" : "Enable alerts"}
          </button>
        )}
      </div>
      {!verified && state !== "suppressed" ? (
        <p className="small muted" style={{ margin: 0 }}>Verification is required before alerts can be enabled.</p>
      ) : null}
      {state === "suppressed" ? (
        <p className="small muted" style={{ margin: 0 }}>This address is suppressed after a delivery problem.</p>
      ) : null}
      {message ? <p className="notice notice-success" role="status" style={{ margin: 0 }}>{message}</p> : null}
      {error ? <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
    </div>
  );
}
