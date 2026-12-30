import { PreparationStudio } from "@/components/preparation/preparation-studio";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

export default async function PreparationPage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Preparation</p>
          <h1>Prepare from evidence. Keep every claim reviewable.</h1>
          <p>
            Build a versioned packet of confirmed evidence, draft by approved model or by hand, and review the exact
            revision before exporting or saving a copy to Box. Nothing here submits an application or sends outreach.
          </p>
        </div>
      </header>
      <PreparationStudio />
    </div>
  );
}
