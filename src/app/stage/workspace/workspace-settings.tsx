"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Panel, PanelBody, PanelHeader } from "@/components/ui";
import type { StagingWorkspace } from "@/modules/auth/postgres";

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/stage/auth/csrf", { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { csrfToken?: unknown };
    return typeof data.csrfToken === "string" ? data.csrfToken : null;
  } catch {
    return null;
  }
}

export function WorkspaceSettings({
  initialWorkspace,
  accountIdentifier,
}: {
  initialWorkspace: StagingWorkspace;
  accountIdentifier: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialWorkspace.name);
  const [pending, setPending] = useState<"save" | "logout" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const nextName = name.trim();
    if (nextName.length < 2 || nextName.length > 120) {
      setError("Use a workspace name between 2 and 120 characters.");
      return;
    }
    setPending("save");
    setMessage("");
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to start the change. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/workspace", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ name: nextName }),
      });
      if (response.status === 401) {
        router.replace("/stage/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { workspace?: { name?: unknown }; error?: unknown }
        | null;
      if (!response.ok || typeof data?.workspace?.name !== "string") {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "The workspace name could not be saved.",
        );
        return;
      }
      setName(data.workspace.name);
      setMessage("Workspace name saved.");
      router.refresh();
    } catch {
      setError("The workspace name could not be saved.");
    } finally {
      setPending(null);
    }
  }

  async function handleLogout() {
    if (pending) return;
    setPending("logout");
    setMessage("");
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to sign out. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
      });
      if (response.ok) {
        window.location.assign("/stage/login");
        return;
      }
      setError("Unable to sign out. Please try again.");
    } catch {
      setError("Unable to sign out. Please try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <Panel>
      <PanelHeader
        title="Workspace"
        description={`Signed in as ${accountIdentifier}`}
        action={
          <Button type="button" variant="ghost" onClick={handleLogout} disabled={pending !== null}>
            {pending === "logout" ? "Signing out…" : "Sign out"}
          </Button>
        }
      />
      <PanelBody>
        <form className="auth-form" onSubmit={handleSave}>
          <div className="field">
            <label className="field-label" htmlFor="staging-workspace-name">
              Display name
            </label>
            <input
              id="staging-workspace-name"
              className="field-input"
              name="workspaceName"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>
          {error ? (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="alert alert-success" role="status">
              {message}
            </p>
          ) : null}
          <div className="row">
            <Button type="submit" variant="primary" disabled={pending !== null}>
              {pending === "save" ? "Saving…" : "Save workspace name"}
            </Button>
          </div>
        </form>
      </PanelBody>
    </Panel>
  );
}
