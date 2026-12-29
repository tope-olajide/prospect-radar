"use client";
import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const NAV = [
  { href: "/workspace", label: "Workspace" },
  { href: "/workspace/overview", label: "Overview" },
  { href: "/workspace/radar", label: "Radar" },
  { href: "/workspace/pipeline", label: "Pipeline" },
  { href: "/workspace/evidence", label: "Evidence" },
  { href: "/workspace/onboarding", label: "Onboarding" },
  { href: "/workspace/agent", label: "Agent" },
];

const TITLES: Record<string, string> = {
  "/workspace": "Workspace",
  "/workspace/overview": "Overview",
  "/workspace/radar": "Radar",
  "/workspace/pipeline": "Pipeline",
  "/workspace/evidence": "Evidence",
  "/workspace/onboarding": "Onboarding",
  "/workspace/agent": "Agent Activity",
};

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const title = TITLES[pathname] ?? "Workspace";

  async function handleLogout() {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ csrfToken }),
    });
    if (res.ok) window.location.assign("/login");
  }

  const navList = (
    <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {NAV.map((item) => (
        <li key={item.href}>
          <Link href={item.href} aria-current={pathname === item.href ? "page" : undefined} style={{ display: "block", padding: "8px 0", color: pathname === item.href ? "var(--accent)" : "var(--text)", fontWeight: pathname === item.href ? 600 : 400 }}>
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
          <button type="button" className="mobile-toggle" aria-label="Open navigation" onClick={() => setDrawerOpen(true)}>☰</button>
          <span>{title}</span>
        </header>
        <main style={{ padding: 16 }}>{children}</main>
      </div>
      {drawerOpen && (
        <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Navigation" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
          <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} onClick={() => setDrawerOpen(false)} />
          <nav style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 260, background: "var(--surface)", padding: 16 }} aria-label="Mobile primary">
            <button type="button" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}>✕</button>
            {navList}
          </nav>
        </div>
      )}
    </div>
  );
}
