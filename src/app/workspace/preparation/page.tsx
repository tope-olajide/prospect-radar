import { PreparationStudio } from "@/components/preparation/preparation-studio";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

export default async function PreparationPage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Preparation studio</p>
          <h1>Prepare from evidence.</h1>
          <p>
            Build a versioned packet from confirmed facts, draft only from cited material, and approve an exact revision
            before export or a Box copy. Nothing here submits an application or sends outreach.
          </p>
        </div>
      </header>
      <PreparationStudio />
    </div>
  );
}
