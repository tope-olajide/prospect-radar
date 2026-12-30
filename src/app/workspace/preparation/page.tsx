import { SetupNotice } from "@/components/shell/setup-notice";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function PreparationPage() {
  await requireWorkspacePage();
  return (
    <SetupNotice
      eyebrow="Preparation"
      title="Preparation Studio"
      description="Evidence packets, editable drafts, claims review and Box saves arrive with the preparation slice."
    />
  );
}
