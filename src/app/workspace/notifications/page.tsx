import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import {
  getStagingNotificationSettings,
  listStagingNotificationDeliveries,
  publicStagingNotificationSettings,
} from "@/modules/notifications/postgres";
import { listStagingTracks } from "@/modules/tracks/postgres";
import { NotificationsWorkbench } from "./notifications-workbench";

export const dynamic = "force-dynamic";

export default async function StagingNotificationsPage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/login");

  const [settings, deliveries, tracks] = await Promise.all([
    getStagingNotificationSettings(pool, session),
    listStagingNotificationDeliveries(pool, session, 30),
    listStagingTracks(pool, session),
  ]);

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Notifications</h1>
            <p>
              Verify the owner address, choose opportunity alert preferences and inspect
              the tenant-scoped outbox for {workspace.name}. Delivery uses a labelled
              mocked adapter unless live email delivery is configured and approved.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/jobs">Jobs and worker trigger</a>
            <a href="/workspace/settings">Workspace settings</a>
          </div>
        </header>

        <NotificationsWorkbench
          initialSettings={publicStagingNotificationSettings(settings)}
          initialDeliveries={deliveries}
          tracks={tracks}
        />
    </div>
  );
}
