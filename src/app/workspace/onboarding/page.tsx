import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function OnboardingPage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Profile &amp; preferences</p>
          <h1>Describe the work. Confirm what is true.</h1>
          <p>
            Build a profile from facts you have confirmed. You control model processing, active tracks, and every
            preference that guides discovery.
          </p>
        </div>
      </header>
      <OnboardingWizard />
    </div>
  );
}
