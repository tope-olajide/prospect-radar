import type { ReactNode } from "react";

type BadgeTone = "neutral" | "violet" | "cyan" | "amber" | "rose";

export function StatusBadge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: BadgeTone;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
