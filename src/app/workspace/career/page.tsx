import { SetupPageHeading } from "@/components/shell/setup-page-heading";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function CareerPage() {
  await requireWorkspacePage();
  return (
    <SetupPageHeading
      eyebrow="Career track"
      title="Career"
      description="Career discovery will use your role, location, work mode and compensation preferences from profile setup."
    />
  );
}
