"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Bell,
  BriefcaseBusiness,
  Building2,
  ChevronRight,
  CircleDot,
  FilePenLine,
  FolderKanban,
  LayoutDashboard,
  Library,
  ListChecks,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Search,
  Settings,
  TrendingUp,
  UserRound,
  Workflow,
  X,
} from "lucide-react";
import { AskPanel } from "@/components/agent/ask-panel";
import LogoutButton from "@/app/workspace/logout-button";
import { CommandPalette } from "@/components/shell/command-palette";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
};

type NavGroup = {
  label: string;
  items: NavItem[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Discover",
    items: [
      { href: "/workspace/overview", label: "Overview", icon: LayoutDashboard },
      { href: "/workspace/radar", label: "Opportunity Radar", icon: Radar },
      { href: "/workspace/career", label: "Career", icon: BriefcaseBusiness },
      { href: "/workspace/client", label: "Client Acquisition", icon: Building2 },
      { href: "/workspace/projects", label: "Projects", icon: FolderKanban },
      { href: "/workspace/pipeline", label: "Pipeline", icon: Workflow },
      { href: "/workspace/growth", label: "Growth & Positioning", icon: TrendingUp },
    ],
  },
  {
    label: "Library",
    items: [
      { href: "/workspace/evidence", label: "Evidence Library", icon: Library },
      { href: "/workspace/preparation", label: "Preparation Studio", icon: FilePenLine },
      { href: "/workspace/approvals", label: "Approvals", icon: ListChecks },
      { href: "/workspace/agent", label: "Agent Activity", icon: Activity },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/workspace/notifications", label: "Notifications", icon: Bell },
      { href: "/workspace/onboarding", label: "Profile & preferences", icon: UserRound },
      { href: "/workspace/settings", label: "Settings", icon: Settings },
    ],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/workspace/overview": "Overview",
  "/workspace/radar": "Opportunity Radar",
  "/workspace/career": "Career",
  "/workspace/client": "Client Acquisition",
  "/workspace/projects": "Projects",
  "/workspace/pipeline": "Pipeline",
  "/workspace/growth": "Growth & Positioning",
  "/workspace/evidence": "Evidence Library",
  "/workspace/preparation": "Preparation Studio",
  "/workspace/approvals": "Approvals",
  "/workspace/notifications": "Notifications",
  "/workspace/agent": "Agent Activity",
  "/workspace/onboarding": "Profile & preferences",
  "/workspace/settings": "Settings",
};

const RUN_STATUS: Record<string, { label: string; tone: string }> = {
  running: { label: "Agent running", tone: "active" },
  queued: { label: "Agent queued", tone: "active" },
  pending_review: { label: "Plan awaiting review", tone: "warning" },
  paused: { label: "Agent paused", tone: "warning" },
  failed: { label: "Last run failed", tone: "danger" },
  cancelled: { label: "Last run cancelled", tone: "neutral" },
  completed: { label: "Agent idle", tone: "neutral" },
  completed_with_errors: { label: "Last run had errors", tone: "danger" },
};

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function pageTitle(pathname: string): string {
  if (pathname.startsWith("/workspace/opportunities/")) return "Opportunity";
  if (pathname.startsWith("/workspace/runs/")) return "Run receipt";
  return PAGE_TITLES[pathname] ?? "Workspace";
}

function BrandMark() {
  return (
    <span className="fd-brand-mark" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="4.25" stroke="currentColor" strokeWidth="1.2" opacity="0.62" />
        <path d="M12 12 18.8 7.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      </svg>
    </span>
  );
}

function Navigation({
  pathname,
  collapsed,
  onNavigate,
}: {
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav className="fd-nav" aria-label="Workspace navigation">
      {NAV_GROUPS.map((group) => (
        <div className="fd-nav-group" key={group.label}>
          <p className="fd-nav-label">{group.label}</p>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="fd-nav-link"
                aria-current={active ? "page" : undefined}
                aria-label={collapsed ? item.label : undefined}
                title={collapsed ? item.label : undefined}
                onClick={onNavigate}
              >
                <Icon size={17} strokeWidth={active ? 2 : 1.65} aria-hidden="true" />
                <span className="fd-nav-text">{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function AgentStatus({ run }: { run: { status: string; updatedAt: string } | null }) {
  const state = run ? (RUN_STATUS[run.status] ?? { label: run.status.replaceAll("_", " "), tone: "neutral" }) : null;
  return (
    <Link href="/workspace/agent" className="fd-agent-status" title="Open Agent Activity">
      <span className="fd-status-dot" data-tone={state?.tone ?? "idle"} aria-hidden="true">
        <CircleDot size={14} />
      </span>
      <span className="fd-agent-copy">
        <strong>{state?.label ?? "No agent run yet"}</strong>
        <span suppressHydrationWarning>
          {run
            ? `Updated ${new Date(run.updatedAt).toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}`
            : "Start from a track scan"}
        </span>
      </span>
    </Link>
  );
}

function SidebarContents({
  pathname,
  collapsed,
  workspaceName,
  latestRun,
  onNavigate,
}: {
  pathname: string;
  collapsed: boolean;
  workspaceName: string;
  latestRun: { status: string; updatedAt: string } | null;
  onNavigate?: () => void;
}) {
  return (
    <div className="fd-sidebar-inner">
      <div className="fd-sidebar-head">
        <Link href="/workspace/overview" className="fd-brand" onClick={onNavigate} aria-label="Prospect Radar home">
          <BrandMark />
          <span className="fd-brand-copy">
            <strong>Prospect Radar</strong>
            <span>Opportunity desk</span>
          </span>
        </Link>
      </div>

      <div className="fd-workspace-card">
        <span className="fd-workspace-kicker">Current workspace</span>
        <strong>{workspaceName}</strong>
        <span className="fd-workspace-note">Private to your account</span>
      </div>

      <div className="fd-nav-scroll">
        <Navigation pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} />
      </div>

      <div className="fd-sidebar-footer">
        <AgentStatus run={latestRun} />
        <div className="fd-sidebar-account">
          <span className="fd-avatar" aria-hidden="true">
            {workspaceName.trim().slice(0, 1).toUpperCase() || "P"}
          </span>
          <span className="fd-sidebar-account-copy">
            <strong>Workspace owner</strong>
            <span>{workspaceName}</span>
          </span>
          <LogoutButton />
        </div>
      </div>
    </div>
  );
}

export function WorkspaceShell({
  workspaceName,
  latestRun,
  children,
}: {
  workspaceName: string;
  latestRun: { status: string; updatedAt: string } | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const closeAsk = useCallback(() => setAskOpen(false), []);

  useEffect(() => {
    const stored = window.localStorage.getItem("pr-sidebar-collapsed");
    if (stored === "true") setCollapsed(true);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", handleEscape);
    };
  }, [drawerOpen]);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      window.localStorage.setItem("pr-sidebar-collapsed", String(!value));
      return !value;
    });
  };

  return (
    <div className="fd-shell" data-collapsed={collapsed ? "true" : "false"}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <aside className="fd-sidebar" aria-label="Sidebar">
        <SidebarContents
          pathname={pathname}
          collapsed={collapsed}
          workspaceName={workspaceName}
          latestRun={latestRun}
        />
        <button
          type="button"
          className="fd-collapse-button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={17} aria-hidden="true" /> : <PanelLeftClose size={17} aria-hidden="true" />}
        </button>
      </aside>

      <div className="fd-workspace">
        <header className="fd-topbar">
          <div className="fd-topbar-left">
            <button
              type="button"
              className="fd-icon-button fd-mobile-menu"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <div className="fd-breadcrumb">
              <span>{workspaceName}</span>
              <ChevronRight size={14} aria-hidden="true" />
              <strong>{pageTitle(pathname)}</strong>
            </div>
          </div>

          <div className="fd-topbar-actions">
            <button
              type="button"
              className="fd-search-trigger"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search workspace"
            >
              <Search size={16} aria-hidden="true" />
              <span>Search</span>
              <kbd>⌘K</kbd>
            </button>
            <Link href="/workspace/notifications" className="fd-icon-button" aria-label="Notifications" title="Notifications">
              <Bell size={17} aria-hidden="true" />
            </Link>
            <button type="button" className="fd-ask-button" onClick={() => setAskOpen(true)}>
              <MessageSquare size={16} aria-hidden="true" />
              <span>Ask Radar</span>
            </button>
            <details className="fd-user-menu">
              <summary aria-label="Open account menu">
                <span className="fd-avatar" aria-hidden="true">
                  {workspaceName.trim().slice(0, 1).toUpperCase() || "P"}
                </span>
              </summary>
              <div className="fd-user-menu-panel">
                <span className="fd-user-menu-kicker">Signed in to</span>
                <strong>{workspaceName}</strong>
                <Link href="/workspace/onboarding">Profile & preferences</Link>
                <Link href="/workspace/settings">Settings</Link>
                <div className="fd-user-menu-logout">
                  <LogoutButton />
                </div>
              </div>
            </details>
          </div>
        </header>

        <main id="main-content" className="fd-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      {drawerOpen ? (
        <div className="fd-drawer-layer">
          <button
            type="button"
            className="fd-drawer-backdrop"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="fd-drawer" role="dialog" aria-modal="true" aria-label="Navigation">
            <div className="fd-drawer-head">
              <span>Navigation</span>
              <button
                type="button"
                className="fd-icon-button"
                aria-label="Close navigation"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <SidebarContents
              pathname={pathname}
              collapsed={false}
              workspaceName={workspaceName}
              latestRun={latestRun}
              onNavigate={() => setDrawerOpen(false)}
            />
          </aside>
        </div>
      ) : null}

      <AskPanel open={askOpen} onClose={closeAsk} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
