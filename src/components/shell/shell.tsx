"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/workspace", label: "Workspace" },
  { href: "/workspace/overview", label: "Overview" },
  { href: "/workspace/radar", label: "Radar" },
  { href: "/workspace/pipeline", label: "Pipeline" },
  { href: "/workspace/evidence", label: "Evidence" },
  { href: "/workspace/onboarding", label: "Onboarding" },
  { href: "/workspace/ask", label: "Ask" },
  { href: "/workspace/agent", label: "Agent" },
];

const TITLES: Record<string, string> = {
  "/workspace": "Workspace",
  "/workspace/overview": "Overview",
  "/workspace/radar": "Radar",
  "/workspace/pipeline": "Pipeline",
  "/workspace/evidence": "Evidence",
  "/workspace/onboarding": "Onboarding",
  "/workspace/ask": "Ask",
  "/workspace/agent": "Agent Activity",
};

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const title = TITLES[pathname] ?? "Workspace";

  async function handleLogout() {
    setLogoutError("");
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ csrfToken }),
      });
      if (res.ok) window.location.assign("/login");
      else setLogoutError("Logout failed");
    } catch {
      setLogoutError("Logout failed");
    }
  }

  const navList = (
    <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {NAV.map((item) => (
        <li key={item.href}>
          <Link href={item.href} aria-current={pathname === item.href ? "page" : undefined} style={{ display: "block", padding: "8px 0", color: pathname === item.href ? "var(--accent)" : "var(--text)", fontWeight: pathname === item.href ? 600 : 400 }} onClick={() => setDrawerOpen(false)}>
            {item.label}
          </Link>
        </li>
      ))}
      <li>
        <button type="button" onClick={handleLogout} style={{ marginTop: 12 }}>Log out</button>
      </li>
    </ul>
  );

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <nav className="shell-rail" aria-label="Primary">{navList}</nav>
      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <header className="shell-topbar">
          <button type="button" className="mobile-toggle" aria-label="Open navigation" onClick={() => setDrawerOpen(true)}>Menu</button>
          <span>{title}</span>
          <span aria-label="Workspace context">Workspace</span>
          {logoutError && <span role="alert">{logoutError}</span>}
        </header>
        <div style={{ padding: 16 }}>{children}</div>
      </div>
      {drawerOpen && (
        <MobileDrawer onClose={() => setDrawerOpen(false)}>{navList}</MobileDrawer>
      )}
    </div>
  );
}

function MobileDrawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const container = ref.current;
    const focusable = container ? Array.from(container.querySelectorAll<HTMLElement>("a, button")) : [];
    (focusable[0] as HTMLElement | undefined)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab" || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const links = container?.querySelectorAll("a") ?? [];
    const handlers: Array<() => void> = [];
    links.forEach((l) => {
      const h = () => onClose();
      l.addEventListener("click", h);
      handlers.push(() => l.removeEventListener("click", h));
    });
    return () => {
      document.removeEventListener("keydown", onKey);
      handlers.forEach((h) => h());
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Navigation" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
      <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} onClick={onClose} />
      <nav ref={ref} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 260, background: "var(--surface)", padding: 16, overflowY: "auto" }} aria-label="Mobile primary">
        <button type="button" aria-label="Close navigation" onClick={onClose}>X</button>
        {children}
      </nav>
    </div>
  );
}
