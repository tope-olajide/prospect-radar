"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "@/components/ui";
import LogoutButton from "@/app/workspace/logout-button";

type NavItem = {
  href: string;
  label: string;
  badge?: string;
};

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Discover",
    items: [
      { href: "/workspace/overview", label: "Overview" },
      { href: "/workspace/radar", label: "Radar" },
      { href: "/workspace/pipeline", label: "Pipeline" },
    ],
  },
  {
    label: "Tracks",
    items: [
      { href: "/workspace/career", label: "Career", badge: "Setup" },
      { href: "/workspace/client", label: "Client Acquisition", badge: "Setup" },
      { href: "/workspace/projects", label: "Projects", badge: "Setup" },
    ],
  },
  {
    label: "Evidence",
    items: [
      { href: "/workspace/evidence", label: "Evidence Library" },
      { href: "/workspace/preparation", label: "Preparation Studio", badge: "Setup" },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/workspace/agent", label: "Agent Activity" },
      { href: "/workspace/onboarding", label: "Profile & preferences" },
      { href: "/workspace/settings", label: "Settings", badge: "Setup" },
    ],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/workspace/overview": "Overview",
  "/workspace/radar": "Radar",
  "/workspace/pipeline": "Pipeline",
  "/workspace/career": "Career",
  "/workspace/client": "Client Acquisition",
  "/workspace/projects": "Projects",
  "/workspace/evidence": "Evidence Library",
  "/workspace/preparation": "Preparation Studio",
  "/workspace/agent": "Agent Activity",
  "/workspace/onboarding": "Profile & preferences",
  "/workspace/settings": "Settings",
};

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavIcon({ href }: { href: string }) {
  const shared = {
    width: 17,
    height: 17,
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": true,
    className: "nav-icon",
  } as const;

  if (href === "/workspace/overview") {
    return (
      <svg {...shared}>
        <path d="M4 13h6V4H4v9Zm10 7h6v-9h-6v9ZM4 20h6v-3H4v3Zm10-11h6V4h-6v5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }
  if (href === "/workspace/radar") {
    return (
      <svg {...shared}>
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M12 4v2M12 18v2M4 12h2M18 12h2" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  if (href === "/workspace/evidence") {
    return (
      <svg {...shared}>
        <path d="M5 4h10l4 4v12H5V4Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M15 4v4h4M8 12h8M8 16h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (href === "/workspace/agent") {
    return (
      <svg {...shared}>
        <rect x="5" y="7" width="14" height="11" rx="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M9 12h.01M15 12h.01M9 15.5h6M12 4v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }
  if (href === "/workspace/pipeline" || href === "/workspace/preparation") {
    return (
      <svg {...shared}>
        <path d="M4 6h6v5H4V6Zm10 7h6v5h-6v-5ZM7 11v4h7" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }
  if (href === "/workspace/settings") {
    return (
      <svg {...shared}>
        <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (href === "/workspace/onboarding") {
    return (
      <svg {...shared}>
        <circle cx="12" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 20c.7-4 3.2-6 7-6s6.3 2 7 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg {...shared}>
      <path d="M5 19V5m0 0h9l-1.5 3L14 11H5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function Brand() {
  return (
    <Link href="/workspace/overview" className="brand" aria-label="Prospect Radar workspace">
      <span className="brand-mark" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.5" />
          <path d="M12 4v2M12 18v2M4 12h2M18 12h2" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </span>
      <span className="brand-copy">
        <span className="brand-name">Prospect Radar</span>
        <span className="brand-subtitle">Evidence-led discovery</span>
      </span>
    </Link>
  );
}

function Navigation({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Workspace navigation">
      {NAV_GROUPS.map((group) => (
        <div className="nav-section" key={group.label}>
          <p className="nav-section-label">{group.label}</p>
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="nav-link"
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
              onClick={onNavigate}
            >
              <span className="nav-link-label">
                <NavIcon href={item.href} />
                {item.label}
              </span>
              {item.badge ? <span className="nav-badge">{item.badge}</span> : null}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function WorkspaceShell({
  workspaceName,
  children,
}: {
  workspaceName: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeAsk = useCallback(() => setAskOpen(false), []);
  const title = PAGE_TITLES[pathname] ?? "Workspace";

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = drawerRef.current;
    drawer?.querySelector<HTMLElement>("a[href], button:not([disabled])")?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawerOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      (previous ?? menuButtonRef.current)?.focus();
    };
  }, [drawerOpen]);

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <div className="app-shell">
        <aside className="sidebar" aria-label="Workspace sidebar">
          <div className="sidebar-inner">
            <Brand />
            <div className="workspace-context">
              <p className="workspace-context-label">Workspace</p>
              <p className="workspace-context-name" title={workspaceName}>
                {workspaceName}
              </p>
            </div>
            <div style={{ flex: 1 }}>
              <Navigation pathname={pathname} />
            </div>
            <div className="sidebar-footer">
              <LogoutButton />
            </div>
          </div>
        </aside>

        <div className="workspace-main">
          <header className="topbar">
            <button
              ref={menuButtonRef}
              type="button"
              className="icon-button mobile-only"
              aria-label="Open navigation"
              aria-expanded={drawerOpen}
              aria-controls="mobile-navigation"
              onClick={() => setDrawerOpen(true)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
            <div className="topbar-copy">
              <p className="topbar-eyebrow">{workspaceName}</p>
              <p className="topbar-title">{title}</p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAskOpen(true)}>
              <span aria-hidden="true">✦</span>
              Ask
            </button>
          </header>

          <main id="main-content" className="content" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>

      {drawerOpen ? (
        <>
          <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <div
            id="mobile-navigation"
            ref={drawerRef}
            className="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
          >
            <div className="drawer-header">
              <h2>Navigation</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close navigation"
                onClick={() => setDrawerOpen(false)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <div className="sidebar-inner">
              <Brand />
              <Navigation pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
              <div className="sidebar-footer">
                <LogoutButton />
              </div>
            </div>
          </div>
        </>
      ) : null}

      <Dialog open={askOpen} title="Ask Prospect Radar" onClose={closeAsk}>
        <div className="stack-sm">
          <p>
            Agent tools are being connected in a later slice. For now, use the workspace screens to
            prepare your profile and preferences.
          </p>
          <p className="small muted">
            No model call is made from this dialog. It will remain available as the agent gains
            verified, budgeted tools.
          </p>
          <div className="row">
            <Link href="/workspace/onboarding" className="btn btn-primary btn-sm" onClick={closeAsk}>
              Open profile setup
            </Link>
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeAsk}>
              Close
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
