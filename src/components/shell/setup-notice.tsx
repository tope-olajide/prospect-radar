import Link from "next/link";
import { EmptyState, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";

export function SetupNotice({
  eyebrow,
  title,
  description,
  nextHref = "/workspace/onboarding",
  nextLabel = "Open profile & preferences",
}: {
  eyebrow: string;
  title: string;
  description: string;
  nextHref?: string;
  nextLabel?: string;
}) {
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <StatusBadge tone="amber">Setup pending</StatusBadge>
      </header>

      <EmptyState
        title="This workspace area is not connected yet"
        description="It will become available when its slice is implemented. The page is intentionally not showing sample opportunities, scores or connector results."
        action={
          <Link href={nextHref} className="btn btn-primary">
            {nextLabel}
          </Link>
        }
      />

      <Panel>
        <PanelHeader title="What is available now" description="Only features backed by saved workspace data are shown." />
        <PanelBody>
          <ul className="stack-sm" style={{ margin: 0, paddingLeft: "1.1rem" }}>
            <li>Profile facts and track preferences can be saved and reloaded.</li>
            <li>Workspace routes require an authenticated owner session.</li>
            <li>External connectors stay disabled until their supported operations are verified.</li>
          </ul>
        </PanelBody>
      </Panel>
    </div>
  );
}
