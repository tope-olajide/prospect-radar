import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function OnboardingPage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Profile setup</p>
          <h1>Set up a profile you can stand behind.</h1>
          <p>
            Describe your work, confirm the facts, and activate the tracks you want to pursue.
            Progress is saved to this workspace so you can return at any step.
          </p>
        </div>
      </header>
      <OnboardingWizard />
    </div>
  );
}
