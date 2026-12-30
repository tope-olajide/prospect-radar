import { SetupNotice } from "@/components/shell/setup-notice";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function PipelinePage() {
  await requireWorkspacePage();
  return (
    <SetupNotice
      eyebrow="Pipeline"
      title="Pipeline"
      description="Track-specific stages, confirmed outcomes and follow-up reminders arrive with the pipeline slice."
    />
  );
}
