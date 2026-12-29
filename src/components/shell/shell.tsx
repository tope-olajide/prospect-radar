"use client";
import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/workspace", label: "Workspace" },
  { href: "/workspace/overview", label: "Overview" },
  { href: "/workspace/radar", label: "Radar" },
  { href: "/workspace/pipeline", label: "Pipeline" },
  { href: "/workspace/evidence", label: "Evidence" },
  { href: "/workspace/onboarding", label: "Onboarding" },
  { href: "/workspace/agent", label: "Agent" },
];

export function Shell({ children, title }: { children: React.ReactNode; title: string }) {
  const pathname = usePathname();
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <nav className="shell-rail" aria-label="Primary">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} style={{ display: "block", padding: "8px 0", color: pathname === item.href ? "var(--accent)" : "var(--text)" }}>
            {item.label}
          </Link>
        ))}
      </nav>
      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <header className="shell-topbar">
          <span>{title}</span>
          <Link href="/workspace/agent">Ask</Link>
        </header>
        <main style={{ padding: 16 }}>{children}</main>
      </div>
    </div>
  );
}
