import React from "react";

export function Panel({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <section className="panel">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}
