import { EvidenceWorkspace } from "@/components/evidence/evidence-workspace";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

export default async function EvidencePage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Evidence</p>
          <h1>Authorize sources. Confirm facts. Keep the originals untouched.</h1>
          <p>
            Connect an approved Box folder, choose individual files, and review extracted content
            with links to the exact source version. Prospect Radar never deletes originals or
            changes their sharing permissions.
          </p>
        </div>
      </header>
      <EvidenceWorkspace />
    </div>
  );
}
