import { SetupNotice } from "@/components/shell/setup-notice";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function ProjectsPage() {
  await requireWorkspacePage();
  return (
    <SetupNotice
      eyebrow="Projects track"
      title="Projects"
      description="Project discovery will use your availability, rate, capacity and deadline preferences."
    />
  );
}
