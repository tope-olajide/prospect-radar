import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileCheck2,
  ListChecks,
  Radar,
  ShieldCheck,
  Sparkles,
  UserRoundCheck,
} from "lucide-react";
import { EmptyState, StatusBadge } from "@/components/ui";
import { RuntimeReadinessCard } from "@/components/runtime/runtime-readiness-card";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { getScanSteps, lastCareerScan } from "@/modules/discovery/scan";
import { listOpportunities } from "@/modules/opportunities";
import { listDueFollowups } from "@/modules/followups";
import { getRuntimeReadiness } from "@/modules/runtime/readiness";
import {
  formatDate,
  formatDateTime,
  inferTrack,
  priorityTone,
  scoreValue,
  trackLabel,
  viewFor,
  type Opportunity,
} from "@/lib/opportunity-view";
import { OverviewScanButton } from "./overview-scan-button";

export const dynamic = "force-dynamic";

function plural(count: number, singular: string, pluralWord = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

export default async function WorkspaceOverviewPage() {
  const session = await requireWorkspacePage();
  const { sqlite } = getDatabase();
  const now = new Date();
  const nowIso = now.toISOString();
  const today = nowIso.slice(0, 10);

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
  const reviewCount = listOpportunities(sqlite, session.workspaceId, { priority: "Review", limit: 1 }).total;
  const highCount = listOpportunities(sqlite, session.workspaceId, { priority: "High", limit: 1 }).total;

  const dueList = listDueFollowups(sqlite, session.workspaceId, nowIso);
  const opportunityTitle = sqlite.prepare(
    "SELECT title FROM opportunities WHERE id = ? AND workspace_id = ?",
  );
  const dueFollowups = dueList.length;
  const dueActions = dueList.slice(0, 2).map((followup) => {
    const record = opportunityTitle.get(followup.opportunityId, session.workspaceId) as
      | { title: string }
      | undefined;
    return {
      ...followup,
      title: record?.title ?? "Opportunity record",
    };
  });

  const deadlineRows = sqlite
    .prepare(
      `SELECT id, title, organization, deadline_at, priority, stage
       FROM opportunities
       WHERE workspace_id = ? AND deadline_at IS NOT NULL AND deadline_at >= ?
       AND stage NOT IN ('won', 'dismissed', 'archived')
       ORDER BY deadline_at ASC LIMIT 2`,
    )
    .all(session.workspaceId, nowIso) as Array<{
    id: string;
    title: string;
    organization: string | null;
    deadline_at: string;
    priority: string | null;
    stage: string;
  }>;
  const upcomingDeadlines = (
    sqlite
      .prepare(
        `SELECT COUNT(*) AS count FROM opportunities
         WHERE workspace_id = ? AND deadline_at IS NOT NULL AND deadline_at >= ?
         AND stage NOT IN ('won', 'dismissed', 'archived')`,
      )
      .get(session.workspaceId, nowIso) as { count: number }
  ).count;

  const run = lastCareerScan(sqlite, session.workspaceId);
  const steps = run ? getScanSteps(sqlite, session.workspaceId, run.id) : [];
  const done = run?.total ? Math.round((run.completed / run.total) * 100) : 0;
  const activeRun = run?.status === "queued" || run?.status === "running";
  const sourceIssues = steps.filter(
    (step) => step.checkpoint.error && typeof step.checkpoint.error === "string",
  ).length;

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
  const nextSchedule = sqlite
    .prepare(
      `SELECT cron, timezone, platform_status FROM schedules
       WHERE workspace_id = ? AND enabled = 1 ORDER BY id LIMIT 1`,
    )
    .get(session.workspaceId) as
    | { cron: string; timezone: string; platform_status: string }
    | undefined;
  const pendingApprovalCount = (
    sqlite
      .prepare(
        `SELECT COUNT(*) AS count FROM runs
         WHERE workspace_id = ? AND kind = 'agent' AND status = 'pending_review'`,
      )
      .get(session.workspaceId) as { count: number }
  ).count;

  const nextActions: Array<{
    id: string;
    label: string;
    title: string;
    detail: string;
    href: string;
    tone: "copper" | "rose" | "neutral";
  }> = [];

  if (pendingApprovalCount > 0) {
    nextActions.push({
      id: "pending-approvals",
      label: "Approvals",
      title: `${plural(pendingApprovalCount, "plan is", "plans are")} waiting for your decision`,
      detail: "Review the exact steps before anything is queued.",
      href: "/workspace/approvals",
      tone: "copper",
    });
  }
  for (const followup of dueActions) {
    nextActions.push({
      id: `followup-${followup.id}`,
      label: "Follow-up due",
      title: followup.title,
      detail: `${followup.contactName} · due ${formatDate(followup.dueAt)}`,
      href: `/workspace/opportunities/${followup.opportunityId}`,
      tone: "copper",
    });
  }
  for (const deadline of deadlineRows) {
    nextActions.push({
      id: `deadline-${deadline.id}`,
      label: "Deadline ahead",
      title: deadline.title,
      detail: `${deadline.organization ?? "Organization not provided"} · ${formatDate(deadline.deadline_at)}`,
      href: `/workspace/opportunities/${deadline.id}`,
      tone: "rose",
    });
  }
  if (reviewCount > 0) {
    nextActions.push({
      id: "review-queue",
      label: "Review queue",
      title: `${plural(reviewCount, "opportunity", "opportunities")} to review`,
      detail: "Open the evidence before deciding what belongs in your pipeline.",
      href: "/workspace/radar?tab=review",
      tone: "neutral",
    });
  }
  if (activeTracks === 0) {
    nextActions.unshift({
      id: "activate-track",
      label: "Setup",
      title: "Choose a track to start discovery",
      detail: "Discovery only searches the tracks you activate.",
      href: "/workspace/onboarding",
      tone: "copper",
    });
  }
  const visibleActions = nextActions.slice(0, 4);

  return (
    <div className="page-stack fd-overview">
      <header className="fd-card fd-overview-hero">
        <div className="fd-overview-hero-copy">
          <p className="eyebrow">Workspace overview</p>
          <h1>Find the work that fits the evidence.</h1>
          <p>
            Your profile, preferred tracks, and source-backed opportunities sit in one calm field desk. Decide what
            deserves your time next.
          </p>
          <div className="fd-overview-statusline">
            <span>
              <ShieldCheck size={14} aria-hidden="true" />
              {plural(confirmedFacts, "confirmed profile fact")}
            </span>
            <span>
              <Radar size={14} aria-hidden="true" />
              {plural(activeTracks, "active track")}
            </span>
            <span>
              <Clock3 size={14} aria-hidden="true" />
              {run ? `Latest scan ${run.status}` : "No persisted scan yet"}
            </span>
          </div>
        </div>
        <div className="fd-overview-scan">
          <OverviewScanButton hasCareerTrack={hasCareerTrack} />
          {nextSchedule ? (
            <p className="fd-overview-schedule">
              Next scheduled discovery <strong>{nextSchedule.cron}</strong> · {nextSchedule.timezone}
            </p>
          ) : (
            <p className="fd-overview-schedule">No enabled discovery schedule. Nothing runs automatically.</p>
          )}
        </div>
      </header>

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

      <section aria-label="Workspace metrics">
        <div className="fd-overview-metrics">
          <Link href="/workspace/radar" className="fd-card fd-metric-tile">
            <span className="fd-metric-top">
              <span>Tracked opportunities</span>
              <ListChecks size={15} aria-hidden="true" />
            </span>
            <strong>{top.total}</strong>
            <span className="fd-metric-foot">
              {newCount} new · {saved} saved <ArrowUpRight size={12} aria-hidden="true" />
            </span>
          </Link>
          <Link href="/workspace/radar?tab=high" className="fd-card fd-metric-tile">
            <span className="fd-metric-top">
              <span>High priority</span>
              <Sparkles size={15} aria-hidden="true" />
            </span>
            <strong>{highCount}</strong>
            <span className="fd-metric-foot">
              {reviewCount} waiting for review <ArrowUpRight size={12} aria-hidden="true" />
            </span>
          </Link>
          <Link href="/workspace/pipeline" className="fd-card fd-metric-tile">
            <span className="fd-metric-top">
              <span>Follow-ups due</span>
              <Clock3 size={15} aria-hidden="true" />
            </span>
            <strong>{dueFollowups}</strong>
            <span className="fd-metric-foot">
              {dueFollowups > 0 ? "Needs a human decision" : "Nothing is overdue"} <ArrowUpRight size={12} aria-hidden="true" />
            </span>
          </Link>
          <Link
            href={`/workspace/radar?deadlineFrom=${today}`}
            className="fd-card fd-metric-tile"
          >
            <span className="fd-metric-top">
              <span>Upcoming deadlines</span>
              <CalendarClock size={15} aria-hidden="true" />
            </span>
            <strong>{upcomingDeadlines}</strong>
            <span className="fd-metric-foot">
              View dated opportunities <ArrowUpRight size={12} aria-hidden="true" />
            </span>
          </Link>
        </div>
        <div className="fd-overview-metrics fd-overview-metrics-secondary">
          <Link href="/workspace/onboarding" className="fd-card fd-mini-metric">
            <UserRoundCheck size={15} aria-hidden="true" />
            <span>
              <strong>{confirmedFacts}</strong>
              Confirmed facts
            </span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
          <Link href="/workspace/onboarding" className="fd-card fd-mini-metric">
            <Radar size={15} aria-hidden="true" />
            <span>
              <strong>{activeTracks}</strong>
              Active tracks
            </span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
          <Link href="/workspace/preparation" className="fd-card fd-mini-metric">
            <FileCheck2 size={15} aria-hidden="true" />
            <span>
              <strong>{approvedDocuments}</strong>
              Approved revisions
            </span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
          <Link href="/workspace/growth" className="fd-card fd-mini-metric">
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>
              <strong>{confirmedOutcomes}</strong>
              Confirmed outcomes
            </span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <div className="fd-overview-grid">
        <div className="fd-overview-main">
          <section className="fd-card fd-dashboard-panel">
            <div className="fd-dashboard-panel-head">
              <div>
                <p className="eyebrow">Do next</p>
                <h2>Next actions</h2>
              </div>
              <span className="fd-muted-note">From recorded deadlines and follow-ups</span>
            </div>
            {visibleActions.length ? (
              <div className="fd-action-list">
                {visibleActions.map((action) => (
                  <Link href={action.href} key={action.id} className="fd-action-row">
                    <span className={`fd-action-mark fd-action-mark-${action.tone}`} aria-hidden="true">
                      {action.tone === "copper" ? (
                        <Clock3 size={15} />
                      ) : action.tone === "rose" ? (
                        <CalendarClock size={15} />
                      ) : (
                        <ListChecks size={15} />
                      )}
                    </span>
                    <span className="fd-action-copy">
                      <span className="fd-action-label">{action.label}</span>
                      <strong>{action.title}</strong>
                      <span>{action.detail}</span>
                    </span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                ))}
                {nextActions.length > visibleActions.length ? (
                  <p className="fd-muted-note fd-action-more">
                    {nextActions.length - visibleActions.length} more recorded actions are waiting.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="fd-quiet-state">
                <CheckCircle2 size={20} aria-hidden="true" />
                <div>
                  <strong>The field is clear.</strong>
                  <p>No follow-ups or deadlines are waiting. Review the Radar or run a new scan when you are ready.</p>
                </div>
              </div>
            )}
          </section>

          <section className="fd-card fd-dashboard-panel">
            <div className="fd-dashboard-panel-head">
              <div>
                <p className="eyebrow">Opportunity Radar</p>
                <h2>Recently surfaced</h2>
              </div>
              <Link href="/workspace/radar" className="fd-text-link">
                Open Radar
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            </div>
            {top.items.length ? (
              <div className="fd-latest-list">
                {top.items.map((item) => {
                  const source = item as unknown as Opportunity;
                  const track = inferTrack(source);
                  const view = viewFor(source, track);
                  return (
                    <Link key={item.id} href={`/workspace/opportunities/${item.id}`} className="fd-latest-row">
                      <span className="fd-latest-main">
                        <span className="fd-latest-meta">
                          {track ? <span>{trackLabel(track)}</span> : null}
                          <StatusBadge tone={priorityTone(view.priority)}>{view.priority ?? "Unscored"}</StatusBadge>
                        </span>
                        <strong>{item.title}</strong>
                        <span>
                          {item.organization ?? "Organization not provided"}
                          {item.location ? ` · ${item.location}` : ""}
                        </span>
                      </span>
                      <span className="fd-latest-score">
                        <strong>{scoreValue(view.score)}</strong>
                        <span>score</span>
                      </span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="fd-quiet-state">
                <Radar size={20} aria-hidden="true" />
                <div>
                  <strong>No opportunities are stored.</strong>
                  <p>A completed scan with no matches will leave this honest and empty.</p>
                </div>
              </div>
            )}
          </section>
        </div>

        <aside className="fd-overview-side">
          <section className="fd-card fd-dashboard-panel fd-scan-panel">
            <div className="fd-dashboard-panel-head">
              <div>
                <p className="eyebrow">Discovery</p>
                <h2>Latest scan</h2>
              </div>
              <StatusBadge tone={run?.status === "completed" ? "cyan" : run?.status === "failed" ? "rose" : "amber"}>
                {run?.status ?? "Not started"}
              </StatusBadge>
            </div>
            {run ? (
              <>
                <div className="fd-scan-progress">
                  <div className="fd-scan-progress-head">
                    <strong>{done}% complete</strong>
                    <span>
                      {run.completed} of {run.total} jobs
                    </span>
                  </div>
                  <div
                    className="fd-scan-bar"
                    role="progressbar"
                    aria-label="Latest scan progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={done}
                  >
                    <span style={{ width: `${done}%` }} />
                  </div>
                </div>
                <dl className="fd-scan-facts">
                  <div>
                    <dt>Last update</dt>
                    <dd>{formatDateTime(run.updatedAt)}</dd>
                  </div>
                  <div>
                    <dt>Failed jobs</dt>
                    <dd>{run.failed}</dd>
                  </div>
                  <div>
                    <dt>Source issues</dt>
                    <dd>{sourceIssues}</dd>
                  </div>
                </dl>
                {activeRun ? (
                  <p className="fd-inline-note">
                    <ArrowDownRight size={13} aria-hidden="true" />
                    The run is continuing in the background.
                  </p>
                ) : null}
                {sourceIssues > 0 ? (
                  <p className="fd-inline-note fd-inline-note-warn">
                    Some sources failed. Results are incomplete, not silently accepted as complete.
                  </p>
                ) : null}
                <Link href="/workspace/agent" className="fd-text-link">
                  Open run activity
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              </>
            ) : (
              <div className="fd-quiet-state fd-quiet-state-compact">
                <Clock3 size={18} aria-hidden="true" />
                <p>No persisted Career scan exists yet. Run a scan to create a durable record.</p>
              </div>
            )}
          </section>

          <section className="fd-card fd-dashboard-panel">
            <div className="fd-dashboard-panel-head">
              <div>
                <p className="eyebrow">Automation</p>
                <h2>Next schedule</h2>
              </div>
            </div>
            {nextSchedule ? (
              <>
                <p className="fd-schedule-cron">{nextSchedule.cron}</p>
                <p className="fd-muted-note">
                  {nextSchedule.timezone} · platform status: {nextSchedule.platform_status}
                </p>
              </>
            ) : (
              <p className="fd-muted-note">
                No enabled schedule. Set one in Settings if you want bounded due-work checks.
              </p>
            )}
            <Link href="/workspace/settings" className="btn btn-secondary fd-full-button">
              Manage schedule
            </Link>
          </section>
        </aside>
      </div>

      <RuntimeReadinessCard readiness={readiness} />
    </div>
  );
}
