"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  Building2,
  FileText,
  FolderSearch,
  LoaderCircle,
  Search,
  UserRound,
  X,
} from "lucide-react";
type SearchItem = {
  id: string;
  title: string;
  subtitle: string;
  status: string | null;
  href: string;
};

type SearchGroup = {
  kind: string;
  label: string;
  items: SearchItem[];
};

type SearchResponse = {
  query: string;
  groups: SearchGroup[];
};

const GROUP_ICONS: Record<string, typeof Search> = {
  opportunities: BriefcaseBusiness,
  companies: Building2,
  contacts: UserRound,
  profile: UserRound,
  evidence: FolderSearch,
  documents: FileText,
};

const QUICK_LINKS = [
  { label: "Open Overview", subtitle: "Workspace overview", href: "/workspace/overview" },
  { label: "Open Opportunity Radar", subtitle: "All discovered opportunities", href: "/workspace/radar" },
  { label: "Open Pipeline", subtitle: "Track pursuits and outcomes", href: "/workspace/pipeline" },
  { label: "Open Evidence Library", subtitle: "Box files and confirmed facts", href: "/workspace/evidence" },
  { label: "Open Approvals", subtitle: "Plans waiting for a decision", href: "/workspace/approvals" },
  { label: "Open Agent Activity", subtitle: "Runs, steps and receipts", href: "/workspace/agent" },
  { label: "Open Profile", subtitle: "Details, tracks and preferences", href: "/workspace/onboarding" },
  { label: "Open Settings", subtitle: "Integrations, schedules and alerts", href: "/workspace/settings" },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<SearchGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(
    () => groups.flatMap((group) => group.items.map((item) => ({ ...item, kind: group.kind, groupLabel: group.label }))),
    [groups],
  );

  useEffect(() => {
    if (!open) return;
    setError("");
    setQuery("");
    setGroups([]);
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const term = query.trim();
    if (term.length < 2) {
      setGroups([]);
      setError("");
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(term)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Search is unavailable right now.");
        const data = (await response.json()) as SearchResponse;
        setGroups(data.groups);
        setActiveIndex(0);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setGroups([]);
        setError(caught instanceof Error ? caught.message : "Search is unavailable right now.");
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  const quickItems = query.trim().length < 2 ? QUICK_LINKS : [];

  return (
    <div className="fd-palette-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="fd-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search and commands"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="fd-palette-input-wrap">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            className="fd-palette-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
                return;
              }
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((index) => Math.min(index + 1, Math.max(items.length - 1, 0)));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((index) => Math.max(index - 1, 0));
              }
              if (event.key === "Enter" && items[activeIndex]) {
                event.preventDefault();
                go(items[activeIndex].href);
              }
            }}
            placeholder="Search opportunities, companies, contacts, facts, files…"
            aria-label="Search the workspace"
            autoComplete="off"
          />
          <button type="button" className="fd-icon-button" onClick={onClose} aria-label="Close search">
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="fd-palette-body">
          {query.trim().length < 2 ? (
            <div className="fd-palette-group">
              <p className="fd-palette-eyebrow">Go to</p>
              {quickItems.map((item, index) => (
                <button
                  key={item.href}
                  type="button"
                  className="fd-palette-item"
                  data-active={index === activeIndex}
                  onClick={() => go(item.href)}
                >
                  <span className="fd-palette-icon">
                    <Search size={16} aria-hidden="true" />
                  </span>
                  <span className="fd-palette-copy">
                    <strong>{item.label}</strong>
                    <span>{item.subtitle}</span>
                  </span>
                </button>
              ))}
              <p className="fd-palette-hint">Type at least two characters to search every record type.</p>
            </div>
          ) : null}

          {loading ? (
            <div className="fd-palette-state" role="status">
              <LoaderCircle size={18} className="fd-spin" aria-hidden="true" />
              Searching this workspace…
            </div>
          ) : null}

          {error ? <p className="fd-palette-state fd-palette-error">{error}</p> : null}

          {!loading && !error && query.trim().length >= 2 && groups.length === 0 ? (
            <div className="fd-palette-state">
              No records matched “{query.trim()}”. Check the spelling or try a shorter search.
            </div>
          ) : null}

          {!loading && !error
            ? groups.map((group) => {
                const Icon = GROUP_ICONS[group.kind] ?? Search;
                return (
                  <div className="fd-palette-group" key={group.kind}>
                    <p className="fd-palette-eyebrow">{group.label}</p>
                    {group.items.map((item) => {
                      const flatIndex = items.findIndex(
                        (entry) => entry.kind === group.kind && entry.id === item.id,
                      );
                      return (
                        <button
                          key={`${group.kind}-${item.id}`}
                          type="button"
                          className="fd-palette-item"
                          data-active={flatIndex === activeIndex}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => go(item.href)}
                        >
                          <span className="fd-palette-icon">
                            <Icon size={16} aria-hidden="true" />
                          </span>
                          <span className="fd-palette-copy">
                            <strong>{item.title}</strong>
                            <span>{item.subtitle}</span>
                          </span>
                          {item.status ? <span className="fd-palette-status">{item.status}</span> : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            : null}
        </div>

        <footer className="fd-palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
        </footer>
      </section>
    </div>
  );
}
