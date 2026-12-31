"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Folder } from "lucide-react";
import { Button, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

interface Consent {
  rootFolderId: string;
  allowedFolderIds: string[];
  selectedFileIds: string[];
  consentAt: string;
  autoSaveEnabled: boolean;
  ocrConsent: boolean;
  connectionState: string;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
}

interface BoxFolder {
  id: string;
  name: string;
  parentId?: string | null;
  type?: string;
}

interface BoxItem {
  id: string;
  type: "file" | "folder";
  name: string;
  size?: number;
  mime?: string;
  versionId?: string;
  parentId?: string | null;
}

interface Listing {
  connected: boolean;
  state: string;
  consent: Consent | null;
  folder: BoxFolder;
  breadcrumbs: BoxFolder[];
  items: BoxItem[];
}

interface RunJob {
  id: string;
  state: string;
  attempts: number;
  lastError: string | null;
  fileId: string | null;
  fileName: string | null;
  version: string | null;
}

interface Run {
  id: string;
  kind: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  total: number;
  completed: number;
  failed: number;
  queued: number;
  jobs: RunJob[];
}

interface ReviewFlag {
  id: string;
  entityType: string;
  entityId: string;
  reason: string;
  createdAt: string;
  resolvedAt?: string | null;
}

interface EvidenceFile {
  id: string;
  boxFileId: string;
  name: string;
  boxVersion: string;
  checksum: string | null;
  size: number;
  indexedAt: string;
  status: string;
  sourceUrl: string;
}

interface SearchResult {
  id: string;
  text: string;
  sourceLocation: Record<string, unknown>;
  evidenceFileId: string;
  file: EvidenceFile;
  sourceUrl: string;
}

interface FactEvidence {
  id: string;
  evidenceItemId: string | null;
  evidenceFileId: string | null;
  boxVersion: string | null;
  relationship: string;
  sourceLocation: Record<string, unknown> | null;
}

interface ProposedFact {
  id: string;
  type: string;
  key: string;
  value: unknown;
  confidence: number;
  checkedAt: string;
  evidence: FactEvidence[];
}

interface EvidencePayload {
  files: EvidenceFile[];
  search: SearchResult[];
  proposedFacts: ProposedFact[];
  reviewFlags: ReviewFlag[];
  query: string;
}

interface ConnectionNotice {
  state: string;
  message: string;
  setupUrl?: string;
  manageUrl?: string;
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "—";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function locationLabel(location: Record<string, unknown> | null): string {
  if (!location) return "Source cited";
  return Object.entries(location)
    .map(([key, value]) => `${key} ${String(value)}`)
    .join(", ");
}

function boxLink(id: string | null): string | null {
  return id ? `https://app.box.com/file/${encodeURIComponent(id)}` : null;
}

function ConnectionPanel({
  notice,
  onDismiss,
}: {
  notice: ConnectionNotice;
  onDismiss: () => void;
}) {
  return (
    <div className="notice notice-info" role="status">
      <div className="row-between">
        <div>
          <strong>Box {notice.state}</strong>
          <p style={{ margin: "4px 0 0" }}>{notice.message}</p>
          {notice.setupUrl || notice.manageUrl ? (
            <div className="row" style={{ marginTop: 8 }}>
              {notice.setupUrl ? (
                <a className="btn btn-secondary btn-sm" href={notice.setupUrl} target="_blank" rel="noreferrer">
                  Open connector setup
                </a>
              ) : null}
              {notice.manageUrl ? (
                <a className="btn btn-secondary btn-sm" href={notice.manageUrl} target="_blank" rel="noreferrer">
                  Reconnect Box
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}

export function EvidenceWorkspace() {
  const [consent, setConsent] = useState<Consent | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [reviewFlags, setReviewFlags] = useState<ReviewFlag[]>([]);
  const [listing, setListing] = useState<Listing | null>(null);
  const [evidence, setEvidence] = useState<EvidencePayload>({
    files: [],
    search: [],
    proposedFacts: [],
    reviewFlags: [],
    query: "",
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectionDirty, setSelectionDirty] = useState(false);
  const [chosenFolder, setChosenFolder] = useState<BoxFolder | null>(null);
  const [grantConsent, setGrantConsent] = useState(false);
  const [createStructure, setCreateStructure] = useState(false);
  const [ocrConsent, setOcrConsent] = useState(false);
  const [autoSave, setAutoSave] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionNotice | null>(null);
  const [query, setQuery] = useState("");
  const [editingFact, setEditingFact] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const handleError = useCallback((cause: unknown) => {
    if (cause instanceof ApiRequestError) {
      setError(cause.message);
      if (cause.code.startsWith("BOX_")) {
        const details = cause.details ?? {};
        setConnection({
          state:
            typeof details.connectionState === "string"
              ? details.connectionState
              : cause.code === "BOX_REAUTH"
                ? "needs reauthorization"
                : "needs attention",
          message: cause.message,
          setupUrl: typeof details.setupUrl === "string" ? details.setupUrl : undefined,
          manageUrl: typeof details.manageUrl === "string" ? details.manageUrl : undefined,
        });
      }
      return;
    }
    setError("The request could not be completed. Check the connection and try again.");
  }, []);

  const loadEvidence = useCallback(async () => {
    try {
      const payload = await readJson<EvidencePayload>("/api/evidence");
      setEvidence(payload);
      setReviewFlags(payload.reviewFlags);
    } catch (cause) {
      handleError(cause);
    }
  }, [handleError]);

  const loadFolders = useCallback(
    async (folderId?: string) => {
      try {
        const payload = await readJson<Listing>(
          `/api/box/folders${folderId ? `?folderId=${encodeURIComponent(folderId)}` : ""}`,
        );
        setListing(payload);
        setConsent(payload.consent);
        setConnection(null);
      } catch (cause) {
        handleError(cause);
      }
    },
    [handleError],
  );

  const refreshWorkspace = useCallback(async () => {
    const payload = await readJson<{
      connected: boolean;
      consent: Consent | null;
      runs: Run[];
      reviewFlags: ReviewFlag[];
    }>("/api/box/workspace");
    setConsent(payload.consent);
    setRuns(payload.runs);
    setReviewFlags(payload.reviewFlags);
    setOcrConsent(payload.consent?.ocrConsent ?? false);
    setAutoSave(payload.consent?.autoSaveEnabled ?? false);
    return payload;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      try {
        const workspace = await refreshWorkspace();
        if (cancelled) return;
        if (workspace.consent) {
          setSelected(new Set(workspace.consent.selectedFileIds));
        }
        await Promise.all([
          loadFolders(workspace.consent?.rootFolderId),
          loadEvidence(),
        ]);
      } catch (cause) {
        if (!cancelled) handleError(cause);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void start();
    return () => {
      cancelled = true;
    };
  }, [handleError, loadEvidence, loadFolders, refreshWorkspace]);

  const pendingJobs = useMemo(
    () => runs.some((run) => run.queued > 0 || run.status === "running"),
    [runs],
  );

  useEffect(() => {
    if (!pendingJobs) return;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const payload = await readJson<{ runs: Run[] }>("/api/box/index");
          setRuns(payload.runs);
          if (!payload.runs.some((run) => run.queued > 0 || run.status === "running")) {
            await Promise.all([loadEvidence(), refreshWorkspace()]);
          }
        } catch (cause) {
          handleError(cause);
        }
      })();
    }, 2_000);
    return () => clearTimeout(timer);
  }, [pendingJobs, runs, handleError, loadEvidence, refreshWorkspace]);

  async function connectFolder() {
    if (!chosenFolder) {
      setError("Choose the Box folder this workspace may use.");
      return;
    }
    setBusy("connect");
    setError(null);
    setNotice(null);
    try {
      await mutateJson("/api/box/workspace", "POST", {
        consent: true,
        selectedFolderId: chosenFolder.id,
        createStructure,
        ocrConsent,
        autoSaveEnabled: autoSave,
      });
      setGrantConsent(false);
      const workspace = await refreshWorkspace();
      if (workspace.consent) setSelected(new Set(workspace.consent.selectedFileIds));
      setSelectionDirty(false);
      setChosenFolder(null);
      await loadFolders(chosenFolder.id);
      setNotice("Box folder connected. Select only the files you want indexed.");
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  async function saveSelection() {
    setBusy("selection");
    setError(null);
    setNotice(null);
    try {
      await mutateJson("/api/box/workspace", "POST", {
        selectedFileIds: [...selected],
      });
      setSelectionDirty(false);
      await refreshWorkspace();
      setNotice("File selection saved. Only these files will be indexed.");
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  async function indexSelected() {
    if (selected.size === 0) {
      setError("Select at least one file to index.");
      return;
    }
    setBusy("index");
    setError(null);
    setNotice(null);
    try {
      if (selectionDirty) {
        await mutateJson("/api/box/workspace", "POST", { selectedFileIds: [...selected] });
        setSelectionDirty(false);
      }
      await mutateJson("/api/box/index", "POST", { fileIds: [...selected] });
      await refreshWorkspace();
      setNotice("Indexing queued. Progress appears below; completed files appear in the library.");
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  async function savePreferences(nextOcr: boolean, nextAutoSave: boolean) {
    setBusy("preferences");
    setError(null);
    setNotice(null);
    try {
      await mutateJson("/api/box/workspace", "POST", {
        ocrConsent: nextOcr,
        autoSaveEnabled: nextAutoSave,
      });
      await refreshWorkspace();
      setNotice("Box preferences saved.");
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy("search");
    setError(null);
    try {
      const payload = await readJson<EvidencePayload>(
        `/api/evidence?q=${encodeURIComponent(query.trim())}`,
      );
      setEvidence(payload);
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  async function removeFile(file: EvidenceFile) {
    if (!window.confirm(`Remove "${file.name}" from Prospect Radar? This cannot be undone.`)) {
      return;
    }
    setBusy(`remove:${file.id}`);
    setError(null);
    setNotice(null);
    try {
      await mutateJson(`/api/evidence/${encodeURIComponent(file.id)}/local`, "DELETE");
      await loadEvidence();
      setNotice("Evidence removed from Prospect Radar. Box itself was not changed.");
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  async function decideFact(
    factId: string,
    decision: "confirm" | "edit" | "reject",
    value?: string,
  ) {
    setBusy(`fact:${factId}`);
    setError(null);
    setNotice(null);
    try {
      await mutateJson(`/api/profile/facts/${encodeURIComponent(factId)}/decision`, "POST", {
        decision,
        value: decision === "edit" ? value : undefined,
      });
      setEditingFact(null);
      setEditValue("");
      await loadEvidence();
      setNotice(
        decision === "confirm"
          ? "Fact confirmed against its cited source version."
          : decision === "edit"
            ? "Fact updated. Linked drafts are marked for review."
            : "Fact rejected. Linked drafts are marked for review.",
      );
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return <p className="muted" role="status">Loading Box settings and evidence…</p>;
  }

  const currentFolder = listing?.folder;
  const selectedCount = selected.size;

  return (
    <div className="page-stack fd-evidence">
      {connection ? <ConnectionPanel notice={connection} onDismiss={() => setConnection(null)} /> : null}
      {error && error !== connection?.message ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      ) : null}

      <section className="fd-evidence-stats" aria-label="Evidence summary">
        <div>
          <span>Source connection</span>
          <strong>{consent ? "Connected" : "Not connected"}</strong>
        </div>
        <div>
          <span>Indexed files</span>
          <strong>{evidence.files.length}</strong>
        </div>
        <div>
          <span>Facts to confirm</span>
          <strong>{evidence.proposedFacts.length}</strong>
        </div>
        <div>
          <span>Drafts to review</span>
          <strong>{reviewFlags.length}</strong>
        </div>
      </section>

      <Panel className="fd-evidence-connect">
        <PanelHeader
          title="Box workspace"
          description="Choose the folder and files Prospect Radar may read."
          action={
            <StatusBadge tone={consent ? "cyan" : "neutral"}>
              {consent ? "Connected" : "Not connected"}
            </StatusBadge>
          }
        />
        <PanelBody>
          <div className="stack-sm">
            <div className="notice notice-info">
              <strong>Review the access scope before consenting.</strong>
              <ul className="small" style={{ margin: "6px 0 0", paddingLeft: "1.2rem" }}>
                <li>
                  The Fly Box connector grant can reach files beyond the folder you choose here.
                  Use a dedicated Box demo account or workspace when practical.
                </li>
                <li>
                  In Fly, grant only the named Sprite or its narrow label scope. The connector&apos;s
                  account-level access is not changed by this page.
                </li>
                <li>
                  Prospect Radar enforces an application-level folder allowlist: it lists only the
                  approved root and its descendants. This allowlist does not change the connector&apos;s
                  broader grant.
                </li>
                <li>
                  Only files you explicitly select are downloaded. Drafts are uploaded only after a
                  human approval, and original files are not deleted, shared, or modified.
                </li>
                <li>
                  If Fly reports that authorization needs renewal, reconnect Box in the connector
                  setup before continuing. Restricted or missing access is never shown as connected.
                </li>
              </ul>
            </div>

            {!consent ? (
              <div className="stack-sm">
                <p className="small muted" style={{ margin: 0 }}>
                  Browse your Box folders, open the folder you want to authorize, then choose it
                  below.
                </p>
                <div className="row">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!currentFolder}
                    onClick={() =>
                      currentFolder
                        ? setChosenFolder(currentFolder)
                        : setError("Open a Box folder first.")
                    }
                  >
                    Use current folder
                  </Button>
                  <span className="small muted">
                    {chosenFolder ? `Chosen: ${chosenFolder.name}` : "No folder chosen yet"}
                  </span>
                </div>
                <label className="row" style={{ alignItems: "flex-start" }}>
                  <input
                    type="checkbox"
                    checked={grantConsent}
                    onChange={(event) => setGrantConsent(event.target.checked)}
                  />
                  <span className="small">
                    I am authorized to connect this Box account. I understand the connector may
                    have account-level access, and Prospect Radar will limit indexing to the
                    folder and files I approve here.
                  </span>
                </label>
                <div className="row">
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={createStructure}
                      onChange={(event) => setCreateStructure(event.target.checked)}
                    />
                    <span className="small">Add Evidence and Drafts folders here</span>
                  </label>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={ocrConsent}
                      onChange={(event) => setOcrConsent(event.target.checked)}
                    />
                    <span className="small">Allow OCR for image-only pages</span>
                  </label>
                </div>
                <div className="row">
                  <Button
                    variant="primary"
                    disabled={busy !== null || !grantConsent || !chosenFolder}
                    onClick={() => void connectFolder()}
                  >
                    {busy === "connect" ? "Connecting…" : "Connect Box folder"}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy !== null || !grantConsent}
                    onClick={async () => {
                      setBusy("decline");
                      setError(null);
                      try {
                        await mutateJson("/api/box/workspace", "POST", { consent: false });
                        setConsent(null);
                        setSelected(new Set());
                        setGrantConsent(false);
                        setChosenFolder(null);
                        setNotice("Box access declined. No Box folders or files were changed.");
                        await loadFolders();
                      } catch (cause) {
                        handleError(cause);
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    Decline
                  </Button>
                </div>
              </div>
            ) : (
              <div className="stack-sm">
                <p className="small muted" style={{ margin: 0 }}>
                  Approved root: <strong>{consent.rootFolderId}</strong>. Consent recorded{" "}
                  {new Date(consent.consentAt).toLocaleString()}. Files selected:{" "}
                  <strong>{consent.selectedFileIds.length}</strong>.
                </p>
                <div className="row">
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={ocrConsent}
                      onChange={(event) => setOcrConsent(event.target.checked)}
                    />
                    <span className="small">Allow OCR for image-only pages</span>
                  </label>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={autoSave}
                      onChange={(event) => setAutoSave(event.target.checked)}
                    />
                    <span className="small">Prefer automatic Box saving for future drafts</span>
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      busy !== null ||
                      (ocrConsent === consent.ocrConsent && autoSave === consent.autoSaveEnabled)
                    }
                    onClick={() => void savePreferences(ocrConsent, autoSave)}
                  >
                    Save preferences
                  </Button>
                </div>
              </div>
            )}
          </div>
        </PanelBody>
      </Panel>

      <div className="grid-two fd-evidence-grid">
        <Panel className="fd-evidence-files">
          <PanelHeader
            title="Choose files"
            description={
              consent
                ? "Open folders and tick only the files to index."
                : "Browse before connecting; selection starts after consent."
            }
          />
          <PanelBody>
            <div className="stack-sm">
              {listing ? (
                <>
                  <nav aria-label="Box breadcrumbs" className="row" style={{ flexWrap: "wrap" }}>
                    {listing.breadcrumbs.map((folder) => (
                      <Button
                        key={folder.id}
                        variant="ghost"
                        size="sm"
                        onClick={() => void loadFolders(folder.id)}
                      >
                        {folder.name}
                      </Button>
                    ))}
                  </nav>
                  <div className="stack-sm" aria-label="Box folder contents">
                    {listing.items.length === 0 ? (
                      <p className="small muted">This folder is empty.</p>
                    ) : (
                      listing.items.map((item) =>
                        item.type === "folder" ? (
                          <div className="row-between" key={item.id}>
                            <span className="fd-evidence-item-name">
                              <Folder size={15} aria-hidden="true" />
                              {item.name}
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void loadFolders(item.id)}
                            >
                              Open
                            </Button>
                          </div>
                        ) : (
                          <label className="row-between" key={item.id} style={{ gap: 12 }}>
                            <span className="row" style={{ alignItems: "flex-start", gap: 8 }}>
                              <input
                                type="checkbox"
                                disabled={!consent}
                                checked={selected.has(item.id)}
                                onChange={(event) => {
                                  const next = new Set(selected);
                                  if (event.target.checked) next.add(item.id);
                                  else next.delete(item.id);
                                  setSelected(next);
                                  setSelectionDirty(true);
                                }}
                              />
                              <span>
                                <span className="fd-evidence-item-name">
                                  <FileText size={15} aria-hidden="true" />
                                  {item.name}
                                </span>
                                <span className="small muted" style={{ display: "block" }}>
                                  {formatBytes(item.size ?? 0)} · v{item.versionId ?? "?"}
                                </span>
                              </span>
                            </span>
                          </label>
                        ),
                      )
                    )}
                  </div>
                </>
              ) : (
                <p className="small muted">No Box folder is available yet.</p>
              )}

              {consent ? (
                <div className="row-between" style={{ gap: 12, flexWrap: "wrap" }}>
                  <span className="small muted">
                    {selectedCount} file{selectedCount === 1 ? "" : "s"} selected
                    {selectionDirty ? " · unsaved changes" : ""}
                  </span>
                  <div className="row">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy !== null || !selectionDirty}
                      onClick={() => void saveSelection()}
                    >
                      {busy === "selection" ? "Saving…" : "Save selection"}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={busy !== null || selectedCount === 0}
                      onClick={() => void indexSelected()}
                    >
                      {busy === "index" ? "Queueing…" : "Index selected files"}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </PanelBody>
        </Panel>

        <Panel className="fd-evidence-progress">
          <PanelHeader
            title="Indexing progress"
            description="Each selected file is verified again before download."
            action={
              <StatusBadge tone={pendingJobs ? "amber" : runs.length > 0 ? "cyan" : "neutral"}>
                {pendingJobs ? "Working" : runs.length > 0 ? "Recent runs" : "Idle"}
              </StatusBadge>
            }
          />
          <PanelBody>
            {runs.length === 0 ? (
              <p className="small muted">No indexing jobs yet.</p>
            ) : (
              <div className="stack-sm" aria-live="polite">
                {runs.slice(0, 5).map((run) => (
                  <div key={run.id} className="stack-sm">
                    <div className="row-between">
                      <strong>{run.status.replaceAll("_", " ")}</strong>
                      <span className="small muted">
                        {run.completed} of {run.total} complete
                      </span>
                    </div>
                    <progress value={run.completed} max={Math.max(run.total, 1)} style={{ width: "100%" }} />
                    {run.jobs
                      .filter((job) => job.state === "failed" && job.lastError)
                      .slice(0, 3)
                      .map((job) => (
                        <p className="field-error small" key={job.id} style={{ margin: 0 }}>
                          {job.fileName ?? job.fileId ?? "File"}: {job.lastError}
                        </p>
                      ))}
                    {run.failed > 0 ? (
                      <p className="small muted" style={{ margin: 0 }}>
                        Retry failed files by selecting them and choosing Index selected files again.
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>
      </div>

      <Panel className="fd-evidence-library">
        <PanelHeader
          title="Evidence library"
          description="Indexed text stays workspace-scoped and source versions are recorded."
          action={
            <form className="row" onSubmit={(event) => void search(event)}>
              <input
                className="field-input"
                aria-label="Search evidence"
                placeholder="Search extracted text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <Button type="submit" variant="secondary" size="sm" disabled={busy !== null}>
                {busy === "search" ? "Searching…" : "Search"}
              </Button>
            </form>
          }
        />
        <PanelBody>
          <div className="stack-sm">
            {evidence.query ? (
              <p className="small muted" style={{ margin: 0 }}>
                {evidence.search.length} result{evidence.search.length === 1 ? "" : "s"} for “
                {evidence.query}”
              </p>
            ) : null}
            {evidence.search.map((result) => (
              <article className="fact-card" key={result.id}>
                <p style={{ marginTop: 0 }}>{result.text}</p>
                <div className="row-between">
                  <span className="small muted">
                    {result.file.name} · v{result.file.boxVersion} ·{" "}
                    {locationLabel(result.sourceLocation)}
                  </span>
                  {boxLink(result.file.boxFileId) ? (
                    <a
                      className="small"
                      href={boxLink(result.file.boxFileId) ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open source in Box
                    </a>
                  ) : null}
                </div>
              </article>
            ))}
            {evidence.files.length === 0 ? (
              <p className="small muted">No indexed evidence yet. Connect Box and index a selected file.</p>
            ) : (
              evidence.files.map((file) => (
                <article className="row-between" key={file.id} style={{ gap: 16 }}>
                  <div>
                    <strong>{file.name}</strong>
                    <p className="small muted" style={{ margin: "4px 0 0" }}>
                      Version {file.boxVersion} · {formatBytes(file.size)} · indexed{" "}
                      {new Date(file.indexedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="row">
                    {boxLink(file.boxFileId) ? (
                      <a
                        className="btn btn-ghost btn-sm"
                        href={boxLink(file.boxFileId) ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Source
                      </a>
                    ) : null}
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void removeFile(file)}
                    >
                      {busy === `remove:${file.id}` ? "Removing…" : "Remove"}
                    </Button>
                  </div>
                </article>
              ))
            )}
          </div>
        </PanelBody>
      </Panel>

      <div className="grid-two fd-evidence-review-grid">
        <Panel className="fd-evidence-facts">
          <PanelHeader
            title="Facts to confirm"
            description="Extracted text proposes facts; only you can confirm them."
          />
          <PanelBody>
            {evidence.proposedFacts.length === 0 ? (
              <p className="small muted">No proposed facts need review.</p>
            ) : (
              <div className="stack">
                {evidence.proposedFacts.map((fact) => (
                  <article className="fact-card" key={fact.id}>
                    <div className="row-between">
                      <div className="row">
                        <StatusBadge tone="violet">{fact.type}</StatusBadge>
                        <strong>{fact.key}</strong>
                      </div>
                      <StatusBadge tone="amber">Needs review</StatusBadge>
                    </div>
                    {editingFact === fact.id ? (
                      <div className="stack-sm">
                        <label className="field-label" htmlFor={`edit-${fact.id}`}>
                          Edit value for {fact.key}
                        </label>
                        <textarea
                          id={`edit-${fact.id}`}
                          className="field-input"
                          value={editValue}
                          onChange={(event) => setEditValue(event.target.value)}
                          rows={2}
                        />
                      </div>
                    ) : (
                      <p style={{ margin: 0 }}>{displayValue(fact.value)}</p>
                    )}
                    <div className="stack-sm">
                      {fact.evidence.map((link) => {
                        const sourceFile = evidence.files.find(
                          (file) => file.id === link.evidenceFileId,
                        );
                        const sourceUrl = boxLink(sourceFile?.boxFileId ?? null);
                        return (
                          <div className="small muted" key={link.id}>
                            {locationLabel(link.sourceLocation)} · version{" "}
                            {link.boxVersion ?? "unknown"}
                            {sourceUrl ? (
                              <>
                                {" "}
                                <a href={sourceUrl} target="_blank" rel="noreferrer">
                                  source
                                </a>
                              </>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    <div className="row-between">
                      <span className="small muted">
                        {Math.round(fact.confidence * 100)}% confidence · {fact.type}
                      </span>
                      <div className="row">
                        {editingFact === fact.id ? (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busy !== null || !editValue.trim()}
                              onClick={() => void decideFact(fact.id, "edit", editValue)}
                            >
                              Save edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingFact(null);
                                setEditValue("");
                              }}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => void decideFact(fact.id, "confirm")}
                            >
                              Confirm
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => {
                                setEditingFact(fact.id);
                                setEditValue(displayValue(fact.value));
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => void decideFact(fact.id, "reject")}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>

        <Panel className="fd-evidence-flags">
          <PanelHeader
            title="Drafts needing review"
            description="Changing or removing cited evidence flags stored drafts by ID."
          />
          <PanelBody>
            {reviewFlags.length === 0 ? (
              <p className="small muted">No drafts are flagged.</p>
            ) : (
              <div className="stack-sm">
                {reviewFlags.map((flag) => (
                  <div key={flag.id} className="fact-card">
                    <StatusBadge tone="amber">{flag.reason.replaceAll("_", " ")}</StatusBadge>
                    <p className="small" style={{ margin: "8px 0 0" }}>
                      {flag.entityType} · {flag.entityId}
                    </p>
                    <p className="small muted" style={{ margin: "4px 0 0" }}>
                      Opened {new Date(flag.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
}
