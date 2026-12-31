import { EvidenceWorkspace } from "@/components/evidence/evidence-workspace";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

export default async function EvidencePage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Evidence</p>
          <h1>Keep the source close.</h1>
          <p>
            Connect an approved Box folder, index only the files you choose, and confirm extracted facts against the
            exact source version. Originals and their sharing permissions stay untouched.
          </p>
        </div>
      </header>
      <EvidenceWorkspace />
    </div>
  );
}
