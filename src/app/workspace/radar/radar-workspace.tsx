"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookmarkCheck,
  CircleDot,
  LoaderCircle,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
  XCircle,
} from "lucide-react";
import { EmptyState, StatusBadge } from "@/components/ui";
import { mutateJson, readJson } from "@/lib/client-api";
import {
  coveragePercent,
  formatDate,
  inferTrack,
  priorityTone,
  scoreValue,
  sourceHost,
  stageLabel,
  trackLabel,
  trackTone,
  viewFor,
  type Opportunity,
} from "@/lib/opportunity-view";

type Run = {
  id: string;
  kind: string;
  status: string;
  total: number;
  completed: number;
  failed: number;
  queued: number;
  createdAt: string;
  jobs: Array<{ id: string; state: string; attempts: number; lastError: string | null }>;
};

type Step = { key: string; status: string; checkpoint: Record<string, unknown>; updatedAt: string };

type TrackFilter = "all" | "career" | "client" | "project";
type Tab = "all" | "high" | "saved" | "review" | "dismissed";

type Filters = {
  q: string;
  track: TrackFilter;
  priority: string;
  stage: string;
  source: string;
  location: string;
  compensation: string;
  minScore: string;
  maxScore: string;
  publishedFrom: string;
  publishedTo: string;
  deadlineFrom: string;
  deadlineTo: string;
};

const EMPTY_FILTERS: Filters = {
  q: "",
  track: "all",
  priority: "",
  stage: "",
  source: "",
  location: "",
  compensation: "",
  minScore: "",
  maxScore: "",
  publishedFrom: "",
  publishedTo: "",
  deadlineFrom: "",
  deadlineTo: "",
};

const TAB_DEFINITIONS: Array<{ key: Tab; label: string }> = [
  { key: "all", label: "All opportunities" },
  { key: "high", label: "High priority" },
  { key: "saved", label: "Saved" },
  { key: "review", label: "Review" },
  { key: "dismissed", label: "Dismissed" },
];

const TRACK_COPY: Record<
  TrackFilter,
  { description: string; search: string; compensation: string }
> = {
  all: {
    description:
      "Results across every active track. Each record stays tied to its source, evidence, and track-specific fit.",
    search: "Search titles or organizations",
    compensation: "Compensation",
  },
  career: {
    description:
      "Roles discovered against your career preferences. Check the source, score evidence, and decide whether to prepare a response.",
    search: "Search roles or companies",
    compensation: "Compensation",
  },
  client: {
    description:
      "Service opportunities and buyer signals. Review the evidence of need before deciding whether to start a conversation.",
    search: "Search prospects or companies",
    compensation: "Budget or fee",
  },
  project: {
    description:
      "Project briefs and delivery opportunities. Keep deadlines visible and verify the brief before preparing a response.",
    search: "Search briefs or organizations",
    compensation: "Budget or fee",
  },
};

const TRACK_PRESETS: Record<Exclude<TrackFilter, "all">, Array<{ label: string; patch: Partial<Filters> }>> = {
  career: [
    { label: "High fit", patch: { minScore: "75" } },
    { label: "Remote", patch: { location: "remote" } },
    { label: "Saved", patch: { stage: "saved" } },
  ],
  client: [
    { label: "High fit", patch: { minScore: "75" } },
    { label: "Needs review", patch: { priority: "Review" } },
    { label: "Saved", patch: { stage: "saved" } },
  ],
  project: [
    { label: "Due in 30 days", patch: { deadlineFrom: new Date().toISOString().slice(0, 10), deadlineTo: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) } },
    { label: "High fit", patch: { minScore: "70" } },
    { label: "Saved", patch: { stage: "saved" } },
  ],
};

function trackTitle(trackType: TrackFilter): string {
  if (trackType === "career") return "Career opportunities";
  if (trackType === "client") return "Client acquisition";
  if (trackType === "project") return "Project discovery";
  return "Opportunity Radar";
}

function resultParams(filters: Filters, tab: Tab, cursor?: string): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.track !== "all") params.set("type", filters.track);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.source.trim()) params.set("provider", filters.source.trim());
  if (filters.location.trim()) params.set("location", filters.location.trim());
  if (filters.compensation.trim()) params.set("compensation", filters.compensation.trim());
  if (filters.minScore !== "") params.set("minScore", String(Number(filters.minScore) / 100));
  if (filters.maxScore !== "") params.set("maxScore", String(Number(filters.maxScore) / 100));
  if (filters.publishedFrom) params.set("publishedFrom", filters.publishedFrom);
  if (filters.publishedTo) params.set("publishedTo", filters.publishedTo);
  if (filters.deadlineFrom) params.set("deadlineFrom", filters.deadlineFrom);
  if (filters.deadlineTo) params.set("deadlineTo", filters.deadlineTo);
  if (tab === "high") params.set("priority", "High");
  if (tab === "review") params.set("priority", "Review");
  if (tab === "saved") params.set("stage", "saved");
  if (tab === "dismissed") params.set("stage", "dismissed");
  if (cursor) params.set("cursor", cursor);
  return params;
}

function activeFilterCount(filters: Filters, fixedTrack: boolean): number {
  const values = [
    filters.q.trim(),
    fixedTrack || filters.track === "all" ? "" : filters.track,
    filters.priority,
    filters.stage,
    filters.source.trim(),
    filters.location.trim(),
    filters.compensation.trim(),
    filters.minScore,
    filters.maxScore,
    filters.publishedFrom,
    filters.publishedTo,
    filters.deadlineFrom,
    filters.deadlineTo,
  ];
  return values.filter((value) => value !== "").length;
}

function updateUrl(filters: Filters, tab: Tab) {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.track !== "all") params.set("track", filters.track);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.source.trim()) params.set("source", filters.source.trim());
  if (filters.location.trim()) params.set("location", filters.location.trim());
  if (filters.compensation.trim()) params.set("compensation", filters.compensation.trim());
  if (filters.minScore !== "") params.set("minScore", filters.minScore);
  if (filters.maxScore !== "") params.set("maxScore", filters.maxScore);
  if (filters.publishedFrom) params.set("publishedFrom", filters.publishedFrom);
  if (filters.publishedTo) params.set("publishedTo", filters.publishedTo);
  if (filters.deadlineFrom) params.set("deadlineFrom", filters.deadlineFrom);
  if (filters.deadlineTo) params.set("deadlineTo", filters.deadlineTo);
  if (tab !== "all") params.set("tab", tab);
  window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params.toString()}` : ""}`);
}

export function RadarWorkspace({ trackType = "all" }: { trackType?: TrackFilter }) {
  const fixedTrack = trackType === "all" ? null : trackType;
  const [filters, setFilters] = useState<Filters>({ ...EMPTY_FILTERS, track: trackType });
  const [applied, setApplied] = useState<Filters>({ ...EMPTY_FILTERS, track: trackType });
  const [tab, setTab] = useState<Tab>("all");
  const [items, setItems] = useState<Opportunity[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<Tab, number>>({ all: 0, high: 0, saved: 0, review: 0, dismissed: 0 });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [scanning, setScanning] = useState(false);

  const [refreshKey, setRefreshKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  const scanTrack = fixedTrack ?? (applied.track !== "all" ? applied.track : "career");
  const showRun = fixedTrack !== null || applied.track !== "all";
  const filterCount = activeFilterCount(applied, fixedTrack !== null);
  const allSelected = items.length > 0 && items.every((item) => selectedIds.includes(item.id));

  useEffect(() => {
    const saved = new URLSearchParams(window.location.search);
    const initial: Filters = { ...EMPTY_FILTERS, track: fixedTrack ?? "all" };
    const value = (key: string) => saved.get(key) ?? "";
    initial.q = value("q");
    initial.priority = value("priority");
    initial.stage = value("stage");
    initial.source = value("source");
    initial.location = value("location");
    initial.compensation = value("compensation");
    initial.minScore = value("minScore");
    initial.maxScore = value("maxScore");
    initial.publishedFrom = value("publishedFrom");
    initial.publishedTo = value("publishedTo");
    initial.deadlineFrom = value("deadlineFrom");
    initial.deadlineTo = value("deadlineTo");
    const requestedTrack = value("track");
    if (fixedTrack) initial.track = fixedTrack;
    else if (requestedTrack === "career" || requestedTrack === "client" || requestedTrack === "project") {
      initial.track = requestedTrack;
    }
    const requestedTab = value("tab");
    if (requestedTab === "high" || requestedTab === "saved" || requestedTab === "review" || requestedTab === "dismissed") {
      setTab(requestedTab);
    }
    setFilters(initial);
    setApplied(initial);
    setFiltersOpen(activeFilterCount(initial, fixedTrack !== null) > 0);
  }, [fixedTrack]);

  useEffect(() => {
    let ignored = false;
    setLoading(true);
    setError("");
    setSelectedIds([]);
    const params = resultParams(applied, tab);
    params.set("limit", "30");

    async function load() {
      try {
        const data = await readJson<{
          items: Opportunity[];
          total: number;
          nextCursor: string | null;
        }>(`/api/opportunities?${params.toString()}`);
        if (ignored) return;
        setItems(data.items);
        setTotal(data.total);
        setNextCursor(data.nextCursor);
      } catch (caught) {
        if (ignored) return;
        setError(caught instanceof Error ? caught.message : "The results could not be loaded.");
      } finally {
        if (!ignored) setLoading(false);
      }
    }

    async function loadCounts() {
      const results = await Promise.all(
        TAB_DEFINITIONS.map(async (definition) => {
          const query = resultParams(applied, definition.key);
          query.set("limit", "1");
          try {
            const data = await readJson<{ total: number }>(`/api/opportunities?${query.toString()}`);
            return [definition.key, data.total] as const;
          } catch {
            return [definition.key, 0] as const;
          }
        }),
      );
      if (!ignored) setCounts(Object.fromEntries(results) as Record<Tab, number>);
    }

    void load();
    void loadCounts();
    return () => {
      ignored = true;
    };
  }, [applied, tab, refreshKey]);

  useEffect(() => {
    if (!showRun) {
      setRun(null);
      setSteps([]);
      return;
    }
    let ignored = false;
    async function poll() {
      try {
        const data = await readJson<{ run: Run | null; steps: Step[] }>(
          `/api/scans?track=${encodeURIComponent(scanTrack)}`,
        );
        if (!ignored) {
          setRun(data.run);
          setSteps(data.steps);
        }
      } catch {
        // The run strip is secondary to the persisted result list.
      }
    }
    void poll();
    const timer = window.setInterval(poll, 3500);
    return () => {
      ignored = true;
      window.clearInterval(timer);
    };
  }, [scanTrack, showRun]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filters.minScore && filters.maxScore && Number(filters.minScore) > Number(filters.maxScore)) {
      setError("Minimum score cannot be greater than maximum score.");
      return;
    }
    if (filters.publishedFrom && filters.publishedTo && filters.publishedFrom > filters.publishedTo) {
      setError("The published date range is out of order.");
      return;
    }
    if (filters.deadlineFrom && filters.deadlineTo && filters.deadlineFrom > filters.deadlineTo) {
      setError("The deadline date range is out of order.");
      return;
    }
    const next = { ...filters, track: fixedTrack ?? filters.track };
    setApplied(next);
    setError("");
    setNotice("");
    updateUrl(next, tab);
  }

  function applyPreset(patch: Partial<Filters>) {
    const next: Filters = { ...EMPTY_FILTERS, track: fixedTrack ?? "all", ...patch };
    setFilters(next);
    setApplied(next);
    setSelectedIds([]);
    setTab("all");
    setError("");
    setNotice("");
    updateUrl(next, "all");
  }

  function clearFilters() {
    const next: Filters = { ...EMPTY_FILTERS, track: fixedTrack ? fixedTrack : "all" };
    setFilters(next);
    setApplied(next);
    setError("");
    setNotice("");
    updateUrl(next, tab);
  }

  function selectTab(nextTab: Tab) {
    setTab(nextTab);
    updateUrl(applied, nextTab);
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  }

  function toggleAll() {
    setSelectedIds(allSelected ? [] : items.map((item) => item.id));
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = resultParams(applied, tab, nextCursor);
      params.set("limit", "30");
      const data = await readJson<{ items: Opportunity[]; total: number; nextCursor: string | null }>(
        `/api/opportunities?${params.toString()}`,
      );
      setItems((current) => [...current, ...data.items]);
      setTotal(data.total);
      setNextCursor(data.nextCursor);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "More results could not be loaded.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function changeStage(ids: string[], nextStage: "new" | "saved" | "dismissed") {
    const selected = items.filter((item) => ids.includes(item.id));
    if (!selected.length || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    let changed = 0;
    let failure = "";
    for (const item of selected) {
      try {
        await mutateJson(`/api/opportunities/${item.id}`, "PATCH", {
          stage: nextStage,
          version: item.version,
        });
        changed += 1;
      } catch (caught) {
        failure = caught instanceof Error ? caught.message : "One or more updates failed.";
      }
    }
    setSelectedIds([]);
    setBusy(false);
    if (changed) {
      setNotice(`${changed} opportunit${changed === 1 ? "y" : "ies"} marked ${stageLabel(nextStage).toLowerCase()}.`);
      setRefreshKey((value) => value + 1);
    }
    if (failure) setError(failure);
  }

  async function startScan() {
    setScanning(true);
    setError("");
    setNotice("");
    try {
      const result = await mutateJson<{ runId: string }>("/api/scans", "POST", {
        track: scanTrack,
        idempotencyKey: crypto.randomUUID(),
      });
      setNotice("Scan queued. Progress is saved as each source finishes.");
      const data = await readJson<{ run: Run | null; steps: Step[] }>(
        `/api/runs/${encodeURIComponent(result.runId)}`,
      );
      setRun(data.run);
      setSteps(data.steps);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The scan could not be started.");
    } finally {
      setScanning(false);
    }
  }

  const stepErrors = steps
    .map((step) => step.checkpoint.error)
    .filter((value): value is string => typeof value === "string" && value.length > 0);
  const jobError = run?.jobs.find((job) => job.lastError)?.lastError;
  const activeRun = run?.status === "queued" || run?.status === "running";
  const dateHeader =
    fixedTrack === "career" || applied.track === "career"
      ? "Published"
      : fixedTrack === "client" || applied.track === "client"
        ? "First seen"
        : fixedTrack === "project" || applied.track === "project"
          ? "Deadline"
          : "Key date";
  const copy = TRACK_COPY[fixedTrack ?? "all"];
  const presets = fixedTrack ? TRACK_PRESETS[fixedTrack] : [];

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Discover</p>
          <h1>{trackTitle(trackType)}</h1>
          <p>{copy.description}</p>
        </div>
        <div className="fd-page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void startScan()}
            disabled={scanning || activeRun}
          >
            {scanning ? (
              <LoaderCircle size={15} className="fd-spin" aria-hidden="true" />
            ) : (
              <Play size={15} aria-hidden="true" />
            )}
            {scanning ? "Starting scan" : `Run ${scanTrack} scan`}
          </button>
        </div>
      </header>

      {presets.length ? (
        <div className="fd-track-presets" role="group" aria-label="Quick views">
          <span>Quick views</span>
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="fd-track-preset"
              onClick={() => applyPreset(preset.patch)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}

      {showRun ? (
        <div className="fd-run-strip" role="status" aria-live="polite">
          <div className="fd-run-main">
            <span className="fd-run-icon" data-active={activeRun ? "true" : "false"}>
              <CircleDot size={17} aria-hidden="true" />
            </span>
            <div>
              <strong>
                {run
                  ? run.status === "running" || run.status === "queued"
                    ? `Scan ${run.status}`
                    : `Latest scan ${run.status}`
                  : `No ${scanTrack} scan yet`}
              </strong>
              <span>
                {run
                  ? `${run.completed} of ${run.total} jobs complete${run.failed ? ` · ${run.failed} failed` : ""} · ${steps.length} checkpoint${steps.length === 1 ? "" : "s"}`
                  : "Start a scan after confirming your profile facts and provider budgets."}
              </span>
            </div>
          </div>
          <div className="fd-run-side">
            {jobError ? <span className="fd-run-error">{jobError}</span> : null}
            {stepErrors.length ? (
              <span className="fd-run-error">
                {stepErrors.length} source issue{stepErrors.length === 1 ? "" : "s"}
              </span>
            ) : null}
            {run ? <Link href={`/workspace/runs/${encodeURIComponent(run.id)}`}>Open run receipt</Link> : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      ) : null}

      <section className="fd-card fd-radar-controls" aria-label="Opportunity filters">
        <form onSubmit={applyFilters}>
          <div className="fd-radar-search-row">
            <label className="fd-search-box">
              <Search size={16} aria-hidden="true" />
              <span className="visually-hidden">Search opportunity titles and organizations</span>
              <input
                value={filters.q}
                onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))}
                placeholder={copy.search}
                maxLength={100}
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary"
              aria-expanded={filtersOpen}
              aria-controls="radar-advanced-filters"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              Filters
              {filterCount ? <span className="fd-count-pill">{filterCount}</span> : null}
            </button>
            <button type="submit" className="btn btn-primary">
              Apply
            </button>
            {filterCount ? (
              <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                Clear all
              </button>
            ) : null}
          </div>

          {filtersOpen ? (
            <div className="fd-filter-grid" id="radar-advanced-filters">
              {fixedTrack ? null : (
                <label className="fd-control">
                  <span>Track</span>
                  <select
                    value={filters.track}
                    onChange={(event) =>
                      setFilters((current) => ({ ...current, track: event.target.value as TrackFilter }))
                    }
                  >
                    <option value="all">All tracks</option>
                    <option value="career">Career</option>
                    <option value="client">Client Acquisition</option>
                    <option value="project">Project Discovery</option>
                  </select>
                </label>
              )}
              <label className="fd-control">
                <span>Priority</span>
                <select
                  value={filters.priority}
                  onChange={(event) => setFilters((current) => ({ ...current, priority: event.target.value }))}
                >
                  <option value="">Any priority</option>
                  <option value="High">High</option>
                  <option value="Review">Review</option>
                  <option value="Low">Low</option>
                  <option value="Disqualified">Disqualified</option>
                </select>
              </label>
              <label className="fd-control">
                <span>Status</span>
                <select
                  value={filters.stage}
                  onChange={(event) => setFilters((current) => ({ ...current, stage: event.target.value }))}
                >
                  <option value="">Any status</option>
                  <option value="new">New</option>
                  <option value="saved">Saved</option>
                  <option value="dismissed">Dismissed</option>
                </select>
              </label>
              <label className="fd-control">
                <span>Provider</span>
                <input
                  value={filters.source}
                  onChange={(event) => setFilters((current) => ({ ...current, source: event.target.value }))}
                  placeholder="e.g. Tavily"
                  maxLength={60}
                />
              </label>
              <label className="fd-control">
                <span>Location</span>
                <input
                  value={filters.location}
                  onChange={(event) => setFilters((current) => ({ ...current, location: event.target.value }))}
                  placeholder="City or remote"
                  maxLength={100}
                />
              </label>
              <label className="fd-control">
                <span>{copy.compensation}</span>
                <input
                  value={filters.compensation}
                  onChange={(event) => setFilters((current) => ({ ...current, compensation: event.target.value }))}
                  placeholder="Currency or range"
                  maxLength={100}
                />
              </label>
              <div className="fd-control-pair">
                <label className="fd-control">
                  <span>Minimum score</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={filters.minScore}
                    onChange={(event) => setFilters((current) => ({ ...current, minScore: event.target.value }))}
                    placeholder="0"
                  />
                </label>
                <label className="fd-control">
                  <span>Maximum score</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={filters.maxScore}
                    onChange={(event) => setFilters((current) => ({ ...current, maxScore: event.target.value }))}
                    placeholder="100"
                  />
                </label>
              </div>
              <label className="fd-control">
                <span>Published from</span>
                <input
                  type="date"
                  value={filters.publishedFrom}
                  onChange={(event) => setFilters((current) => ({ ...current, publishedFrom: event.target.value }))}
                />
              </label>
              <label className="fd-control">
                <span>Published to</span>
                <input
                  type="date"
                  value={filters.publishedTo}
                  onChange={(event) => setFilters((current) => ({ ...current, publishedTo: event.target.value }))}
                />
              </label>
              <label className="fd-control">
                <span>Deadline from</span>
                <input
                  type="date"
                  value={filters.deadlineFrom}
                  onChange={(event) => setFilters((current) => ({ ...current, deadlineFrom: event.target.value }))}
                />
              </label>
              <label className="fd-control">
                <span>Deadline to</span>
                <input
                  type="date"
                  value={filters.deadlineTo}
                  onChange={(event) => setFilters((current) => ({ ...current, deadlineTo: event.target.value }))}
                />
              </label>
            </div>
          ) : null}
        </form>
      </section>

      <div className="fd-radar-tabs" role="tablist" aria-label="Opportunity views">
        {TAB_DEFINITIONS.map((definition) => (
          <button
            key={definition.key}
            type="button"
            role="tab"
            aria-selected={tab === definition.key}
            className="fd-radar-tab"
            onClick={() => selectTab(definition.key)}
          >
            <span>{definition.label}</span>
            <span className="fd-tab-count">{counts[definition.key]}</span>
          </button>
        ))}
      </div>

      {selectedIds.length ? (
        <div className="fd-bulk-bar" role="status">
          <span>
            <strong>{selectedIds.length}</strong> selected
          </span>
          <div className="fd-bulk-actions">
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={busy}
              onClick={() => void changeStage(selectedIds, "saved")}
            >
              <BookmarkCheck size={14} aria-hidden="true" />
              Save
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={busy}
              onClick={() => void changeStage(selectedIds, "dismissed")}
            >
              <XCircle size={14} aria-hidden="true" />
              Dismiss
            </button>
            <button type="button" className="fd-link-button" onClick={() => setSelectedIds([])}>
              Clear
            </button>
          </div>
        </div>
      ) : null}

      <div className="fd-results-heading">
        <div>
          <h2>{TAB_DEFINITIONS.find((definition) => definition.key === tab)?.label}</h2>
          <p role="status" aria-live="polite">
            {loading ? "Loading persisted results…" : `${total} result${total === 1 ? "" : "s"} match this view.`}
          </p>
        </div>
        {filterCount ? <span className="fd-muted-note">{filterCount} active filter{filterCount === 1 ? "" : "s"}</span> : null}
      </div>

      {loading && items.length === 0 ? (
        <div className="fd-card fd-table-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={filterCount || tab !== "all" ? "No opportunities match this view" : "No opportunities yet"}
          description={
            filterCount || tab !== "all"
              ? "Try a broader filter or clear this view to see the full result set."
              : `Run a ${scanTrack} scan to collect source-backed opportunities for this workspace.`
          }
          action={
            filterCount || tab !== "all" ? (
              <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void startScan()} disabled={scanning || activeRun}>
                <Play size={15} aria-hidden="true" />
                Run {scanTrack} scan
              </button>
            )
          }
        />
      ) : (
        <div className="fd-card fd-table-card">
          <div className="fd-table-wrap">
            <table className="fd-table">
              <thead>
                <tr>
                  <th scope="col" className="fd-col-check">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label={allSelected ? "Clear selection" : "Select all visible opportunities"}
                    />
                  </th>
                  <th scope="col">Opportunity</th>
                  <th scope="col">Score</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Status</th>
                  <th scope="col">Source</th>
                  <th scope="col">{dateHeader}</th>
                  <th scope="col" className="fd-col-actions">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const track = inferTrack(item);
                  const view = viewFor(item, track);
                  const score = scoreValue(view.score);
                  const coverage = coveragePercent(view.coverage);
                  const date = track === "project" ? item.deadlineAt : track === "career" ? item.publishedAt : item.firstSeenAt;
                  const selected = selectedIds.includes(item.id);
                  return (
                    <tr key={item.id} data-selected={selected ? "true" : "false"}>
                      <td className="fd-col-check" data-label="Select">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelected(item.id)}
                          aria-label={`Select ${item.title}`}
                        />
                      </td>
                      <td className="fd-table-main" data-label="Opportunity">
                        <div className="fd-opportunity-cell">
                          <Link href={`/workspace/opportunities/${item.id}`} className="fd-opportunity-link">
                            {item.title}
                          </Link>
                          <span>
                            {[item.organization, item.location, item.workMode].filter(Boolean).join(" · ") || "Organization not specified"}
                          </span>
                          <div className="fd-opportunity-meta">
                            {fixedTrack ? null : (
                              <StatusBadge tone={trackTone(track)}>{trackLabel(track)}</StatusBadge>
                            )}
                            {item.verifiedAt ? <span>Verified {formatDate(item.verifiedAt)}</span> : null}
                          </div>
                        </div>
                      </td>
                      <td data-label="Score">
                        <div className="fd-score-cell">
                          <strong>{score}</strong>
                          <div className="fd-score-track" aria-hidden="true">
                            <span style={{ width: `${score === "—" ? 0 : Number(score)}%` }} />
                          </div>
                          <span>{coverage === null ? "Coverage unavailable" : `${coverage}% evidence coverage`}</span>
                        </div>
                      </td>
                      <td data-label="Priority">
                        <StatusBadge tone={priorityTone(view.priority)}>{view.priority ?? "Unscored"}</StatusBadge>
                      </td>
                      <td data-label="Status">
                        <StatusBadge tone={item.stage === "saved" ? "cyan" : item.stage === "dismissed" ? "rose" : "neutral"}>
                          {stageLabel(item.stage)}
                        </StatusBadge>
                      </td>
                      <td data-label="Source">
                        <div className="fd-source-cell">
                          <strong>{item.provider}</strong>
                          <a href={item.url} target="_blank" rel="noreferrer noopener">
                            {sourceHost(item.url)}
                            <ArrowUpRight size={12} aria-hidden="true" />
                          </a>
                        </div>
                      </td>
                      <td data-label={dateHeader}>{formatDate(date)}</td>
                      <td className="fd-col-actions" data-label="Actions">
                        <div className="fd-row-actions">
                          <Link href={`/workspace/opportunities/${item.id}`} className="fd-row-link">
                            Open
                          </Link>
                          <button
                            type="button"
                            className="fd-row-icon"
                            title={item.stage === "saved" ? "Already saved" : "Save"}
                            aria-label={item.stage === "saved" ? `${item.title} is already saved` : `Save ${item.title}`}
                            disabled={busy || item.stage === "saved"}
                            onClick={() => void changeStage([item.id], "saved")}
                          >
                            <BookmarkCheck size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="fd-row-icon"
                            title={item.stage === "dismissed" ? "Already dismissed" : "Dismiss"}
                            aria-label={item.stage === "dismissed" ? `${item.title} is already dismissed` : `Dismiss ${item.title}`}
                            disabled={busy || item.stage === "dismissed"}
                            onClick={() => void changeStage([item.id], "dismissed")}
                          >
                            <XCircle size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="fd-table-footer">
            <span>
              Showing {items.length} of {total}
            </span>
            {nextCursor ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? <LoaderCircle size={14} className="fd-spin" aria-hidden="true" /> : null}
                Load more
              </button>
            ) : null}
          </div>
        </div>
      )}

    </div>
  );
}
