import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="fd-auth-shell">
      <aside className="fd-auth-brand">
        <Link className="fd-auth-logo" href="/">
          <span className="fd-brand-mark" aria-hidden="true">PR</span>
          <span>
            <strong>Prospect Radar</strong>
            <span>Field Desk</span>
          </span>
        </Link>
        <div className="fd-auth-message">
          <p className="eyebrow">Opportunity work, grounded</p>
          <h2>Keep the signal, the evidence and the next decision in one quiet place.</h2>
          <ul>
            <li>Discover opportunities across your career and client tracks.</li>
            <li>Keep every claim attached to a source you can inspect.</li>
            <li>Move from preparation to approval with a clear trail.</li>
          </ul>
        </div>
        <p className="fd-auth-caption">Private workspace · tenant isolated · PostgreSQL</p>
      </aside>
      <div className="fd-auth-main">{children}</div>
    </div>
  );
}
