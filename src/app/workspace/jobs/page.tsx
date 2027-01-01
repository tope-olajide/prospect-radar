import { redirect } from "next/navigation";
import {
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingScheduledDiscoveryEnabled,
  isPostgresStagingWorkerEnabled,
} from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import { listStagingJobs } from "@/modules/jobs/postgres";
import { getStagingSchedule } from "@/modules/jobs/postgres-schedules";
import { JobsWorkbench } from "./jobs-workbench";

export const dynamic = "force-dynamic";

export default async function StagingJobsPage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/login");

  const [jobs, schedule] = await Promise.all([
    listStagingJobs(pool, session),
    getStagingSchedule(pool, session),
  ]);

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Discovery activity</h1>
            <p>
              Start a search for {workspace.name}, see what recent searches found, and
              choose whether Radar should refresh automatically.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/radar">Open Radar</a>
            <a href="/workspace/notifications">Notifications</a>
          </div>
        </header>

        <JobsWorkbench
          initialJobs={jobs}
          initialSchedule={schedule}
          flags={{
            workerEnabled: isPostgresStagingWorkerEnabled(),
            discoveryEnabled: isPostgresStagingDiscoveryEnabled(),
            scheduledDiscoveryEnabled: isPostgresStagingScheduledDiscoveryEnabled(),
          }}
        />
    </div>
  );
}
