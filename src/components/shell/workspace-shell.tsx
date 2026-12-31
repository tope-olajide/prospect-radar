"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  ChevronRight,
  FilePenLine,
  FolderKanban,
  LayoutDashboard,
  Library,
  ListChecks,
  Menu,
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
import { LogoutButton } from "@/components/pg/logout-button";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  hint: string;
};

type NavGroup = {
  label: string;
  items: NavItem[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Discover",
    items: [
      { href: "/workspace", label: "Overview", icon: LayoutDashboard, hint: "Your daily desk" },
      { href: "/workspace/radar", label: "Radar", icon: Radar, hint: "Find and qualify opportunities" },
      { href: "/workspace/pipeline", label: "Pipeline", icon: Workflow, hint: "Move work forward" },
      { href: "/workspace/growth", label: "Growth", icon: TrendingUp, hint: "Positioning and proof" },
    ],
  },
  {
    label: "Prepare",
    items: [
      { href: "/workspace/preparation", label: "Preparation", icon: FilePenLine, hint: "Build submissions" },
      { href: "/workspace/approvals", label: "Approvals", icon: ListChecks, hint: "Review before sending" },
      { href: "/workspace/evidence", label: "Evidence", icon: Library, hint: "Source-backed proof" },
      { href: "/workspace/box", label: "Box", icon: FolderKanban, hint: "Connected source folder" },
    ],
  },
  {
    label: "Operate",
    items: [
      { href: "/workspace/jobs", label: "Jobs & automation", icon: BriefcaseBusiness, hint: "Runs and schedules" },
      { href: "/workspace/records", label: "Records", icon: Building2, hint: "Underlying workspace records" },
      { href: "/workspace/notifications", label: "Notifications", icon: Bell, hint: "Alerts and preferences" },
    ],
  },
  {
    label: "Account",
    items: [
      { href: "/workspace/profile", label: "Profile", icon: UserRound, hint: "Facts and tracks" },
      { href: "/workspace/settings", label: "Settings", icon: Settings, hint: "Workspace controls" },
    ],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/workspace": "Overview",
  "/workspace/radar": "Opportunity Radar",
  "/workspace/pipeline": "Pipeline",
  "/workspace/growth": "Growth",
  "/workspace/preparation": "Preparation",
  "/workspace/approvals": "Approvals",
  "/workspace/evidence": "Evidence",
  "/workspace/box": "Box",
  "/workspace/jobs": "Jobs & automation",
  "/workspace/records": "Records",
  "/workspace/notifications": "Notifications",
  "/workspace/profile": "Profile",
  "/workspace/settings": "Settings",
};

function isActive(pathname: string, href: string): boolean {
  return href === "/workspace"
    ? pathname === "/workspace"
    : pathname === href || pathname.startsWith(`${href}/`);
}

function brandMark() {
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

function SidebarContents({
  pathname,
  collapsed,
  workspaceName,
  userEmail,
  onNavigate,
}: {
  pathname: string;
  collapsed: boolean;
  workspaceName: string;
  userEmail: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="fd-sidebar-inner">
      <div className="fd-sidebar-head">
        <Link href="/workspace" className="fd-brand" onClick={onNavigate} aria-label="Prospect Radar home">
          {brandMark()}
          <span className="fd-brand-copy">
            <strong>Prospect Radar</strong>
            <span>Field desk</span>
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
        <div className="fd-sidebar-account">
          <span className="fd-avatar" aria-hidden="true">
            {workspaceName.trim().slice(0, 1).toUpperCase() || "P"}
          </span>
          <span className="fd-sidebar-account-copy">
            <strong>{userEmail}</strong>
            <span>{workspaceName}</span>
          </span>
          <LogoutButton />
        </div>
      </div>
    </div>
  );
}

function Palette({
  open,
  pathname,
  onClose,
}: {
  open: boolean;
  pathname: string;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const items = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return NAV_GROUPS.flatMap((group) => group.items).filter(
      (item) =>
        !needle ||
        item.label.toLowerCase().includes(needle) ||
        item.hint.toLowerCase().includes(needle),
    );
  }, [query]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  if (!open) return null;

  return (
    <div className="fd-palette-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="fd-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Workspace search"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="fd-palette-input-wrap">
          <Search size={18} aria-hidden="true" />
          <input
            className="fd-palette-input"
            autoFocus
            placeholder="Go to a workspace area..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="fd-palette-body">
          {items.length === 0 ? (
            <p className="fd-palette-hint">No matching workspace area.</p>
          ) : (
            <div className="fd-palette-group">
              <p className="fd-palette-eyebrow">Workspace areas</p>
              {items.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="fd-palette-item"
                    onClick={onClose}
                    aria-current={pathname === item.href ? "page" : undefined}
                  >
                    <span className="fd-palette-icon">
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="fd-palette-copy">
                      <strong>{item.label}</strong>
                      <span>{item.hint}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
        <div className="fd-palette-footer">
          <span>Ctrl K opens search</span>
          <span>Escape to close</span>
        </div>
      </section>
    </div>
  );
}

export function WorkspaceShell({
  workspaceName,
  userEmail,
  children,
}: {
  workspaceName: string;
  userEmail: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const title = pathname.startsWith("/workspace/opportunities/")
    ? "Opportunity"
    : PAGE_TITLES[pathname] ?? "Workspace";

  useEffect(() => {
    if (window.localStorage.getItem("pr-sidebar-collapsed") === "true") setCollapsed(true);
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
      if (event.key === "Escape") setPaletteOpen(false);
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

  function toggleCollapsed() {
    setCollapsed((value) => {
      window.localStorage.setItem("pr-sidebar-collapsed", String(!value));
      return !value;
    });
  }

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
          userEmail={userEmail}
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
              <strong>{title}</strong>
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
              <kbd>Ctrl K</kbd>
            </button>
            <Link href="/workspace/notifications" className="fd-icon-button" aria-label="Notifications" title="Notifications">
              <Bell size={17} aria-hidden="true" />
            </Link>
            <details className="fd-user-menu">
              <summary aria-label="Open account menu">
                <span className="fd-avatar" aria-hidden="true">
                  {workspaceName.trim().slice(0, 1).toUpperCase() || "P"}
                </span>
              </summary>
              <div className="fd-user-menu-panel">
                <span className="fd-user-menu-kicker">Signed in as</span>
                <strong>{userEmail}</strong>
                <Link href="/workspace/profile">Profile</Link>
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
            onClick={closeDrawer}
          />
          <aside className="fd-drawer" role="dialog" aria-modal="true" aria-label="Navigation">
            <div className="fd-drawer-head">
              <span>Navigation</span>
              <button
                type="button"
                className="fd-icon-button"
                aria-label="Close navigation"
                onClick={closeDrawer}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <SidebarContents
              pathname={pathname}
              collapsed={false}
              workspaceName={workspaceName}
              userEmail={userEmail}
              onNavigate={closeDrawer}
            />
          </aside>
        </div>
      ) : null}

      <Palette open={paletteOpen} pathname={pathname} onClose={closePalette} />
    </div>
  );
}
