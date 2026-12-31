import { notFound, redirect } from "next/navigation";
import {
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingEnabled,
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
  if (!isPostgresStagingEnabled()) notFound();
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/stage/login");

  const [jobs, schedule] = await Promise.all([
    listStagingJobs(pool, session),
    getStagingSchedule(pool, session),
  ]);

  return (
    <main className="auth-page">
      <div className="page-stack" style={{ width: "min(100%, 58rem)" }}>
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar - Staging</p>
            <h1>Jobs and schedules</h1>
            <p>
              Durable PostgreSQL work for {workspace.name}. The background worker is
              disabled by default; run one tenant-scoped tick manually to demonstrate
              mocked processing.
            </p>
          </div>
          <div className="row">
            <a href="/stage/notifications">Notifications</a>
            <a href="/stage/workspace">Workspace settings</a>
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
    </main>
  );
}
