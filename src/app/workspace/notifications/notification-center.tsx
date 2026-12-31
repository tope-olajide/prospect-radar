"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Activity, ArrowRight, Bell, Clock3, Radar } from "lucide-react";

export type NotificationItem = {
  id: string;
  category: "review" | "followups" | "discovery";
  source: string;
  title: string;
  body: string;
  timestamp: string;
  href: string;
  actionLabel: string;
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "review", label: "Needs review" },
  { key: "followups", label: "Follow-ups" },
  { key: "discovery", label: "Discovery" },
] as const;

function formatWhen(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function SourceIcon({ category }: { category: NotificationItem["category"] }) {
  if (category === "followups") return <Clock3 size={17} aria-hidden="true" />;
  if (category === "discovery") return <Radar size={17} aria-hidden="true" />;
  return <Bell size={17} aria-hidden="true" />;
}

export function NotificationCenter({ items }: { items: NotificationItem[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");

  const shown = useMemo(
    () => (filter === "all" ? items : items.filter((item) => item.category === filter)),
    [filter, items],
  );

  const count = (key: (typeof FILTERS)[number]["key"]) =>
    key === "all" ? items.length : items.filter((item) => item.category === key).length;

  return (
    <div className="page-stack fd-notifications">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Notifications</p>
          <h1>What deserves a closer look.</h1>
          <p>
            Actionable changes from your plans, profile, follow-ups, evidence and discovery runs. These items reflect the
            current workspace records; nothing is marked as sent or resolved until a server action confirms it.
          </p>
        </div>
      </header>

      <div className="fd-notification-filters" role="tablist" aria-label="Notification source">
        {FILTERS.map((option) => (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={filter === option.key}
            className={filter === option.key ? "is-active" : ""}
            onClick={() => setFilter(option.key)}
          >
            {option.label}
            <span>{count(option.key)}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="fd-card fd-inline-empty">
          <strong>No items in this view.</strong>
          <p>New reviews, follow-ups and discovery warnings will appear here from their source records.</p>
        </div>
      ) : (
        <ul className="fd-notification-list" aria-label="Notifications">
          {shown.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="fd-card fd-notification-item">
                <span className={`fd-notification-icon category-${item.category}`}>
                  <SourceIcon category={item.category} />
                </span>
                <span className="fd-notification-copy">
                  <span className="fd-notification-meta">
                    <span>{item.source}</span>
                    <time dateTime={item.timestamp}>{formatWhen(item.timestamp)}</time>
                  </span>
                  <strong>{item.title}</strong>
                  <span>{item.body}</span>
                </span>
                <span className="fd-notification-action">
                  {item.actionLabel}
                  <ArrowRight size={15} aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="fd-notification-footnote">
        <Activity size={14} aria-hidden="true" />
        Open an item to act on the underlying record. Read state is not tracked by this backend.
      </p>
    </div>
  );
}
