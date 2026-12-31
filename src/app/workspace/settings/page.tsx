import { requireWorkspacePage } from "@/lib/workspace-page";
import { getDatabase } from "@/lib/db";
import { getRuntimeReadiness } from "@/modules/runtime/readiness";
import { RuntimeReadinessCard } from "@/components/runtime/runtime-readiness-card";
import { SettingsClient } from "./settings-client";
import { ScheduleClient } from "./schedule-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await requireWorkspacePage();
  const readiness = await getRuntimeReadiness(getDatabase().sqlite, session.workspaceId);
  return (
    <div className="page-stack fd-settings-page">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Set the operating limits.</h1>
          <p>
            Confirm which providers are ready, choose the operations allowed to run unattended, and keep explicit request
            budgets. Nothing is treated as connected until a live check says so.
          </p>
        </div>
      </header>
      <RuntimeReadinessCard readiness={readiness} detailed />
      <ScheduleClient />
      <SettingsClient />
    </div>
  );
}
