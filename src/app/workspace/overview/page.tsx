import Link from "next/link";
import { EmptyState, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { lastCareerScan, getScanSteps } from "@/modules/discovery/scan";
import { listOpportunities } from "@/modules/opportunities";
import { listDueFollowups } from "@/modules/followups";
import { OverviewScanButton } from "./overview-scan-button";
import { RuntimeReadinessCard } from "@/components/runtime/runtime-readiness-card";
import { getRuntimeReadiness } from "@/modules/runtime/readiness";

export const dynamic = "force-dynamic";

export default async function WorkspaceOverviewPage() {
  const session = await requireWorkspacePage();
  const { sqlite } = getDatabase();
  const profile = sqlite
    .prepare("SELECT id FROM profiles WHERE workspace_id = ?")
    .get(session.workspaceId) as { id: string } | undefined;
  const confirmedFacts = profile
    ? (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM profile_facts WHERE profile_id = ? AND status = 'confirmed'")
          .get(profile.id) as { count: number }
      ).count
    : 0;
  const activeTracks = profile
    ? (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM tracks WHERE profile_id = ? AND active = '1'")
          .get(profile.id) as { count: number }
      ).count
    : 0;
  const hasCareerTrack = profile
    ? Boolean(
        sqlite
          .prepare("SELECT 1 FROM tracks WHERE profile_id = ? AND active = '1' AND type = 'career'")
          .get(profile.id),
      )
    : false;
  const top = listOpportunities(sqlite, session.workspaceId, { limit: 4 });
  const saved = listOpportunities(sqlite, session.workspaceId, { stage: "saved", limit: 1 }).total;
  const newCount = listOpportunities(sqlite, session.workspaceId, { stage: "new", limit: 1 }).total;
  const priorityRows = sqlite
    .prepare(
      `SELECT priority, COUNT(*) AS count FROM opportunities
       WHERE workspace_id = ? AND stage = 'new' AND priority IS NOT NULL GROUP BY priority`,
    )
    .all(session.workspaceId) as Array<{ priority: string; count: number }>;
  const run = lastCareerScan(sqlite, session.workspaceId);
  const steps = run ? getScanSteps(sqlite, session.workspaceId, run.id) : [];
  const done = run?.total ? Math.round((run.completed / run.total) * 100) : 0;
  const activeRun = run?.status === "queued" || run?.status === "running";
  const sourceIssues = steps.filter(
    (step) => step.checkpoint.error && typeof step.checkpoint.error === "string",
  ).length;
  const dueFollowups = listDueFollowups(sqlite, session.workspaceId, new Date().toISOString()).length;
  const readiness = await getRuntimeReadiness(sqlite, session.workspaceId);
  const confirmedOutcomes = (
    sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM outcomes WHERE workspace_id = ? AND confirmed = 1 AND outcome_type NOT LIKE '%draft%'",
      )
      .get(session.workspaceId) as { count: number }
  ).count;
  const approvedDocuments = (
    sqlite
      .prepare("SELECT COUNT(*) AS count FROM generated_documents WHERE workspace_id = ? AND status = 'approved'")
      .get(session.workspaceId) as { count: number }
  ).count;
  const upcomingDeadlines = (
    sqlite
      .prepare(
        `SELECT COUNT(*) AS count FROM opportunities
         WHERE workspace_id = ? AND deadline_at IS NOT NULL AND deadline_at >= ?
         AND stage NOT IN ('won', 'dismissed', 'archived')`,
      )
      .get(session.workspaceId, new Date().toISOString()) as { count: number }
  ).count;
  const nextSchedule = sqlite
    .prepare(
      `SELECT cron, timezone, platform_status FROM schedules
       WHERE workspace_id = ? AND enabled = 1 ORDER BY id LIMIT 1`,
    )
    .get(session.workspaceId) as
    | { cron: string; timezone: string; platform_status: string }
    | undefined;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Workspace overview</p>
          <h1>Find work that fits the evidence.</h1>
          <p>Your profile, preferences, and source-backed discovery in one workspace.</p>
        </div>
        <OverviewScanButton hasCareerTrack={hasCareerTrack} />
      </header>

      <RuntimeReadinessCard readiness={readiness} />

      {confirmedFacts === 0 && activeTracks === 0 ? (
        <EmptyState
          title="Start with a confirmed professional profile"
          description="Describe your work, review proposed facts, and choose the tracks you want to pursue. Nothing is sent to a model until you consent."
          action={
            <Link href="/workspace/onboarding" className="btn btn-primary">
              Start profile setup
            </Link>
          }
        />
      ) : null}

      <div className="grid-three">
        <Panel>
          <PanelHeader title="Confirmed facts" description="Evidence-backed inputs" />
          <PanelBody>
            <p className="tabular" style={{ fontSize: "2rem", fontWeight: 750, margin: 0 }}>{confirmedFacts}</p>
            <Link href="/workspace/onboarding">Review profile</Link>
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader title="Active tracks" description="What discovery searches for" />
          <PanelBody>
            <p className="tabular" style={{ fontSize: "2rem", fontWeight: 750, margin: 0 }}>{activeTracks}</p>
            <Link href="/workspace/onboarding">Open preferences</Link>
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader title="Opportunities" description={`${newCount} new · ${saved} saved`} />
          <PanelBody>
            <p className="tabular" style={{ fontSize: "2rem", fontWeight: 750, margin: 0 }}>{top.total}</p>
            {priorityRows.length > 0 ? (
              <p className="small muted" style={{ margin: "0.25rem 0" }}>
                {priorityRows.map((row) => `${row.priority} ${row.count}`).join(" · ")}
              </p>
            ) : null}
            <Link href="/workspace/radar">Open Radar</Link>
          </PanelBody>
        </Panel>
      </div>

      <div className="grid-four metrics-grid" role="list" aria-label="Workspace progress">
        <Link role="listitem" className="card metric-card" href="/workspace/pipeline">
          <span className="small muted">Due follow-ups</span>
          <strong className="tabular">{dueFollowups}</strong>
        </Link>
        <Link role="listitem" className="card metric-card" href="/workspace/pipeline">
          <span className="small muted">Upcoming deadlines</span>
          <strong className="tabular">{upcomingDeadlines}</strong>
        </Link>
        <Link role="listitem" className="card metric-card" href="/workspace/preparation">
          <span className="small muted">Approved revisions</span>
          <strong className="tabular">{approvedDocuments}</strong>
        </Link>
        <Link role="listitem" className="card metric-card" href="/workspace/growth">
          <span className="small muted">Confirmed outcomes</span>
          <strong className="tabular">{confirmedOutcomes}</strong>
        </Link>
      </div>

      <Panel>
        <PanelHeader
          title="Next schedule"
          description={nextSchedule ? "Saved schedule; Fly reconciliation state is shown explicitly." : "No enabled schedule yet."}
          action={<Link href="/workspace/settings" className="btn btn-secondary btn-sm">Manage schedule</Link>}
        />
        <PanelBody>
          <p className="small muted" style={{ margin: 0 }}>
            {nextSchedule
              ? `${nextSchedule.cron} in ${nextSchedule.timezone} · ${nextSchedule.platform_status}`
              : "Set a bounded due-work schedule in Settings. Nothing is sent automatically."}
          </p>
        </PanelBody>
      </Panel>

      <div className="grid-two">
        <Panel>
          <PanelHeader
            title="Latest scan"
            description={run ? `Updated ${new Date(run.updatedAt).toLocaleString()}` : "No persisted scan yet"}
            action={
              <StatusBadge tone={run?.status === "completed" ? "cyan" : run?.status === "failed" ? "rose" : "neutral"}>
                {run?.status ?? "Not started"}
              </StatusBadge>
            }
          />
          <PanelBody>
            <div className="stack-sm">
              <div className="radar-visual" role="img" aria-label={`Latest scan ${run?.status ?? "not started"}, ${done}% complete`}>
                <span className="radar-label">{run ? `${done}% complete` : "Waiting for a real run"}</span>
              </div>
              <p role="status" style={{ margin: 0 }}>
                {run
                  ? `${run.completed} of ${run.total} jobs completed${run.failed ? `, ${run.failed} failed` : ""}.`
                  : "Start a scan to create a durable run."}
              </p>
              {sourceIssues > 0 ? (
                <p className="small muted" style={{ margin: 0 }}>
                  {sourceIssues} source issue{sourceIssues === 1 ? "" : "s"} left this run partial. Review details in Radar.
                </p>
              ) : null}
              {activeRun ? <p className="small muted" style={{ margin: 0 }}>The scan continues in the background.</p> : null}
            </div>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader
            title="Current priorities"
            description={top.total ? "Highest-priority results in the workspace" : "Nothing persisted yet"}
            action={<Link href="/workspace/radar" className="btn btn-secondary btn-sm">View all</Link>}
          />
          <PanelBody>
            {top.items.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>
                No opportunities are stored. A completed scan with no matches will show an honest empty result here.
              </p>
            ) : (
              <div className="stack-sm">
                {top.items.map((item) => (
                  <div key={item.id} className="row-between">
                    <div>
                      <h3 style={{ margin: 0 }}>{item.title}</h3>
                      <p className="small muted" style={{ margin: 0 }}>{item.organization ?? "Organization not provided"} · {item.stage}</p>
                    </div>
                    <StatusBadge tone={item.priority === "High" ? "cyan" : item.priority === "Review" ? "amber" : "neutral"}>
                      {item.priority ?? "Unscored"}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>
      </div>

      <Panel>
        <PanelHeader title="Next best step" description="The workspace stays honest about what is connected." />
        <PanelBody>
          <div className="row-between">
            <p style={{ margin: 0 }}>
              {activeTracks === 0
                ? "Choose and activate a track so discovery knows what to look for."
                : top.total === 0
                  ? "Check provider eligibility and budgets, then start a Career scan."
                  : "Review the evidence behind each result before saving or dismissing it."}
            </p>
            <Link href={activeTracks === 0 ? "/workspace/onboarding" : "/workspace/settings"} className="btn btn-secondary">
              {activeTracks === 0 ? "Open profile & preferences" : "Review provider budgets"}
            </Link>
          </div>
        </PanelBody>
      </Panel>
    </div>
  );
}
