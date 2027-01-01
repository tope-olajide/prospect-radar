import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import {
  getStagingNotificationSettings,
  listStagingNotificationDeliveries,
  listStagingNotificationItems,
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

  const [settings, deliveries, tracks, items] = await Promise.all([
    getStagingNotificationSettings(pool, session),
    listStagingNotificationDeliveries(pool, session, 30),
    listStagingTracks(pool, session),
    listStagingNotificationItems(pool, session, 20),
  ]);

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Notifications</h1>
            <p>
              See opportunity alerts for {workspace.name} and choose what is worth an
              email. Email delivery is not connected on this deployment yet, so alerts
              stay in your account.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/radar">Open Radar</a>
            <a href="/workspace/settings">Workspace settings</a>
          </div>
        </header>

        <NotificationsWorkbench
          initialSettings={publicStagingNotificationSettings(settings)}
          initialDeliveries={deliveries}
          initialItems={items}
          tracks={tracks}
        />
    </div>
  );
}
