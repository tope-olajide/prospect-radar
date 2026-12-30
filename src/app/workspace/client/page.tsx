import { SetupNotice } from "@/components/shell/setup-notice";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function ClientPage() {
  await requireWorkspacePage();
  return (
    <SetupNotice
      eyebrow="Client Acquisition track"
      title="Client Acquisition"
      description="Client discovery will use your target industries, geography, customer types and service fit."
    />
  );
}
