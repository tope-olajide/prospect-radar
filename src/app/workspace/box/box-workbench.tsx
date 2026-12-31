"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Connection = {
  id: string;
  providerEmail: string | null;
  status: "connected" | "reauth_required" | "revoked" | "legacy";
  scopes: string[];
  folders: Array<{ id: string; name: string; parentId: string | null }>;
};

type FolderEntry = {
  type: "file" | "folder";
  id: string;
  name: string;
  parentId: string | null;
  size: number | null;
  mime: string | null;
};

type ImportResult = {
  fileId: string;
  name: string;
  status: "indexed" | "failed";
  evidenceFileId: string;
  itemCount: number;
  error?: string;
};

function statusLabel(status: Connection["status"]): string {
  if (status === "reauth_required") return "Reconnect required";
  if (status === "revoked") return "Disconnected";
  if (status === "legacy") return "Imported before per-account authorization";
  return "Connected";
}

export function BoxWorkbench({
  configured,
  accessMode,
  initialConnections,
}: {
  configured: boolean;
  accessMode: "personal_oauth" | "trusted_connector" | "restricted" | "unavailable";
  initialConnections: Connection[];
}) {
  const router = useRouter();
  const [connections, setConnections] = useState(initialConnections);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [browse, setBrowse] = useState<{
    connectionId: string;
    folderId: string;
    entries: FolderEntry[];
  } | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [importResults, setImportResults] = useState<ImportResult[]>([]);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("box");
    if (!result) return;
    if (result === "connected") setMessage("Box connected. Choose a folder to allow.");
    else if (result === "denied") setError("Box authorization was declined.");
    else if (result === "invalid") setError("That Box authorization response was invalid.");
    else if (result === "unavailable") {
      setError("Box authorization is not configured for this deployment.");
    } else if (result === "box_oauth_denied") {
      setError("That Box authorization request was invalid, expired or already used.");
    } else if (result === "restricted") {
      setError(
        "The shared Box connection is limited to the trusted owner workspace until per-workspace Box OAuth is available.",
      );
    } else if (result === "box_restricted") {
      setError("Box did not grant the required least-privilege scopes.");
    } else {
      setError("Box could not be connected. Please try again.");
    }
    window.history.replaceState({}, "", window.location.pathname);
  }, []);

  async function api<T>(path: string, method = "GET", payload?: unknown): Promise<T> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (method !== "GET") {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const csrfData = (await csrfResponse.json().catch(() => null)) as
        | { csrfToken?: unknown }
        | null;
      if (!csrfResponse.ok || typeof csrfData?.csrfToken !== "string") {
        throw new Error("Unable to prepare this change. Reload and try again.");
      }
      headers["X-CSRF-Token"] = csrfData.csrfToken;
    }
    const response = await fetch(path, {
      method,
      headers,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (response.status === 401) {
      router.replace("/login");
      throw new Error("Your session expired. Sign in again.");
    }
    const data = (await response.json().catch(() => null)) as
      | (T & { error?: unknown })
      | null;
    if (!response.ok) {
      throw new Error(
        typeof data?.error === "string" ? data.error : "The Box request could not be completed.",
      );
    }
    return data as T;
  }

  async function act(label: string, work: () => Promise<void>) {
    if (pending) return;
    setPending(label);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The Box request failed.");
    } finally {
      setPending("");
    }
  }

  async function refresh() {
    const data = await api<{ connections: Connection[] }>("/api/box");
    setConnections(data.connections);
  }

  async function connect() {
    await act("connect", async () => {
      const data = await api<{ authorizationUrl: string }>("/api/box/connect", "POST");
      window.location.assign(data.authorizationUrl);
    });
  }

  async function browseFolder(connectionId: string, folderId: string) {
    const query = new URLSearchParams({ connectionId, folderId });
    const data = await api<{ entries: FolderEntry[] }>(
      `/api/box/folders?${query.toString()}`,
    );
    setBrowse({ connectionId, folderId, entries: data.entries });
    setSelectedFiles([]);
  }

  async function startBrowse(connection: Connection) {
    await act("browse", async () => {
      await browseFolder(connection.id, connection.folders[0]?.id ?? "0");
    });
  }

  async function selectFolder(connectionId: string, folderId: string) {
    await act("select-folder", async () => {
      await api("/api/box/folders/select", "POST", { connectionId, folderId });
      await refresh();
      await browseFolder(connectionId, folderId);
      setMessage("Folder approved for this Box connection.");
    });
  }

  function toggleFile(fileId: string) {
    setSelectedFiles((current) =>
      current.includes(fileId)
        ? current.filter((item) => item !== fileId)
        : [...current, fileId],
    );
  }

  async function importFiles(connectionId: string) {
    await act("import", async () => {
      const data = await api<{ results: ImportResult[] }>(
        "/api/box/files/import",
        "POST",
        { connectionId, fileIds: selectedFiles },
      );
      setImportResults(data.results);
      setSelectedFiles([]);
      setMessage("Box import completed.");
    });
  }

  async function disconnect(connectionId: string) {
    await act("disconnect", async () => {
      await api("/api/box/disconnect", "POST", { connectionId });
      await refresh();
      setBrowse(null);
      setMessage("Box disconnected. Future sync is blocked; imported evidence is retained.");
    });
  }

  return (
    <>
      {message ? (
        <p className="alert" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="panel">
        <div className="panel-header">
          <h2 style={{ margin: 0 }}>
            {accessMode === "trusted_connector"
              ? "Connect the trusted Box workspace"
              : "Connect your own Box account"}
          </h2>
        </div>
        <div className="panel-body stack-sm">
          <p className="small muted" style={{ margin: 0 }}>
            {accessMode === "trusted_connector"
              ? "This workspace can use the operator-managed shared Box account. It is reserved for trusted workspaces and is not a personal Box authorization. Only folders this workspace approves can be read."
              : "This connection is optional. You authorize Prospect Radar to read only the Box folders you approve, and it imports only files you select. Access is read-only and can be disconnected at any time."}
          </p>
          <div className="row">
            <button
              type="button"
              className="button button-primary"
              onClick={() => void connect()}
              disabled={!configured || pending !== ""}
            >
              {pending === "connect"
                ? "Connecting…"
                : accessMode === "trusted_connector"
                  ? "Connect trusted Box account"
                  : "Connect Box"}
            </button>
          </div>
          {!configured ? (
            <p className="small muted" role="status" style={{ margin: 0 }}>
              Box is not enabled for this workspace. Manual profile and evidence entry
              remain available.
            </p>
          ) : null}
        </div>
      </section>

      {connections.length === 0 ? (
        <section className="panel">
          <div className="panel-body">
            <p className="small muted" style={{ margin: 0 }}>
              No Box account is connected to this workspace.
            </p>
          </div>
        </section>
      ) : null}

      {connections.map((connection) => {
        const legacy = connection.status === "legacy";
        return (
          <section className="panel" key={connection.id} aria-label="Box connection">
            <div className="panel-header">
              <h2 style={{ margin: 0 }}>
                {legacy
                  ? "Imported Box evidence"
                  : connection.providerEmail ?? "Connected Box account"}
              </h2>
            </div>
            <div className="panel-body stack-sm">
              <p className="small" style={{ margin: 0 }}>
                Status: <strong>{statusLabel(connection.status)}</strong>
                {connection.folders.length > 0
                  ? ` · Approved folder: ${connection.folders.map((folder) => folder.name).join(", ")}`
                  : ""}
              </p>
              {legacy ? (
                <p className="small muted" style={{ margin: 0 }}>
                  These records were imported before per-account authorization. They have
                  no provider token and cannot be synchronized or used for new reads.
                </p>
              ) : (
                <>
                  <div className="row">
                    <button
                      type="button"
                      className="button"
                      onClick={() => void startBrowse(connection)}
                      disabled={pending !== "" || connection.status !== "connected"}
                    >
                      {browse?.connectionId === connection.id
                        ? "Refresh folders"
                        : "Browse allowed folders"}
                    </button>
                    <button
                      type="button"
                      className="button"
                      onClick={() => void disconnect(connection.id)}
                      disabled={pending !== "" || connection.status === "legacy"}
                    >
                      {pending === "disconnect" ? "Disconnecting…" : "Disconnect Box"}
                    </button>
                  </div>

                  {browse?.connectionId === connection.id ? (
                    <div className="panel" style={{ margin: 0 }}>
                      <div className="panel-body stack-sm">
                        <p className="small muted" style={{ margin: 0 }}>
                          {connection.folders.length === 0
                            ? "Open a folder and choose it to approve this connection's scope."
                            : "Only files in the approved folder or its descendants can be imported."}
                        </p>
                        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                          {browse.entries.map((entry) => (
                            <li
                              key={`${entry.type}-${entry.id}`}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "0.6rem",
                                flexWrap: "wrap",
                                padding: "0.35rem 0",
                              }}
                            >
                              <span style={{ flex: "1 1 10rem" }}>
                                {entry.type === "folder" ? "Folder" : "File"}: {entry.name}
                              </span>
                              {entry.type === "folder" ? (
                                <>
                                  <button
                                    type="button"
                                    className="button"
                                    onClick={() => void act("open", () => browseFolder(connection.id, entry.id))}
                                    disabled={pending !== ""}
                                  >
                                    Open {entry.name}
                                  </button>
                                  <button
                                    type="button"
                                    className="button"
                                    aria-label={`Use ${entry.name} as the approved folder`}
                                    onClick={() => void selectFolder(connection.id, entry.id)}
                                    disabled={pending !== ""}
                                  >
                                    Use this folder
                                  </button>
                                </>
                              ) : (
                                <label style={{ display: "flex", gap: "0.4rem" }}>
                                  <input
                                    type="checkbox"
                                    checked={selectedFiles.includes(entry.id)}
                                    onChange={() => toggleFile(entry.id)}
                                    aria-label={`Select ${entry.name}`}
                                  />
                                  Select
                                </label>
                              )}
                            </li>
                          ))}
                        </ul>
                        {connection.folders.length > 0 ? (
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => void importFiles(connection.id)}
                            disabled={selectedFiles.length === 0 || pending !== ""}
                          >
                            {pending === "import" ? "Importing…" : "Import selected files"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </section>
        );
      })}

      {importResults.length > 0 ? (
        <section className="panel">
          <div className="panel-header">
            <h2 style={{ margin: 0 }}>Latest import</h2>
          </div>
          <div className="panel-body">
            <ul role="list" style={{ margin: 0 }}>
              {importResults.map((result) => (
                <li key={result.fileId}>
                  {result.name}: {result.status === "indexed" ? "indexed" : "parse failed"}
                  {result.status === "indexed" ? ` (${result.itemCount} items)` : ""}
                  {result.error ? ` — ${result.error}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-body stack-sm">
          <h2 style={{ margin: 0 }}>Service boundary</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Box is an optional integration. Normal customer workspaces use their own
            Box OAuth authorization. The organization Box connector is restricted
            server-side to explicitly trusted workspaces. This page cannot expose provider
            tokens or start a background sync. Disconnecting stops future access while
            previously imported evidence stays in this workspace&apos;s records.
          </p>
        </div>
      </section>
    </>
  );
}
