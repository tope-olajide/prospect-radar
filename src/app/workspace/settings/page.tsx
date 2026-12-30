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
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Discovery providers and budgets</h1>
          <p>Choose which verified free operations may run unattended and set conservative request limits.</p>
        </div>
      </header>
      <RuntimeReadinessCard readiness={readiness} detailed />
      <ScheduleClient />
      <SettingsClient />
    </div>
  );
}
