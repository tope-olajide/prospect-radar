import { requireWorkspacePage } from "@/lib/workspace-page";
import { SettingsClient } from "./settings-client";
import { ScheduleClient } from "./schedule-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Discovery providers and budgets</h1>
          <p>Choose which verified free operations may run unattended and set conservative request limits.</p>
        </div>
      </header>
      <ScheduleClient />
      <SettingsClient />
    </div>
  );
}
