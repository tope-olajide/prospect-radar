import { requireWorkspacePage } from "@/lib/workspace-page";
import { getDatabase } from "@/lib/db";
import { listAgentRuns } from "@/agent/runtime";
import { listFollowups } from "@/modules/followups";
import { listRuns } from "@/jobs/store";
import { NotificationCenter, type NotificationItem } from "./notification-center";

export const dynamic = "force-dynamic";

function friendlyValue(json: string): string {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (typeof parsed === "string") return parsed;
    if (parsed && typeof parsed === "object") {
      const value = (parsed as Record<string, unknown>).value ?? (parsed as Record<string, unknown>).text;
      if (typeof value === "string") return value;
    }
    return json;
  } catch {
    return json;
  }
}

export default async function WorkspaceNotificationsPage() {
  const session = await requireWorkspacePage();
  const sqlite = getDatabase().sqlite;
  const now = Date.now();
  const items: NotificationItem[] = [];

  const pendingPlans = listAgentRuns(sqlite, session.workspaceId, 30).filter(
    (run) => run.status === "pending_review",
  );
  for (const run of pendingPlans) {
    items.push({
      id: `plan:${run.id}`,
      category: "review",
      source: "Agent plan",
      title: "A plan is waiting for your decision",
      body: `${run.plan.purpose || "Workspace review"} · ${run.trackIds.length} track${run.trackIds.length === 1 ? "" : "s"}`,
      timestamp: run.updatedAt,
      href: `/workspace/approvals?run=${encodeURIComponent(run.id)}`,
      actionLabel: "Review plan",
    });
  }

  const opportunityRows = sqlite
    .prepare(
      `SELECT id, title, organization, score, created_at
       FROM opportunities
       WHERE workspace_id = ? AND status = 'new' AND score IS NOT NULL AND score >= 75
       ORDER BY created_at DESC
       LIMIT 5`,
    )
    .all(session.workspaceId) as Array<{
    id: string;
    title: string;
    organization: string | null;
    score: number;
    created_at: string;
  }>;
  for (const opportunity of opportunityRows) {
    items.push({
      id: `opportunity:${opportunity.id}`,
      category: "discovery",
      source: "High-priority result",
      title: opportunity.title,
      body: `${opportunity.organization || "Organization not recorded"} · Fit score ${opportunity.score}`,
      timestamp: opportunity.created_at,
      href: `/workspace/opportunities/${encodeURIComponent(opportunity.id)}`,
      actionLabel: "Review match",
    });
  }

  const followupRows = listFollowups(sqlite, session.workspaceId);
  const titles = new Map(
    (
      sqlite
        .prepare("SELECT id, title FROM opportunities WHERE workspace_id = ?")
        .all(session.workspaceId) as Array<{ id: string; title: string }>
    ).map((row) => [row.id, row.title]),
  );
  for (const followup of followupRows) {
    if (followup.status !== "open" || followup.suppressed || followup.contactDoNotContact) continue;
    const due = new Date(followup.dueAt).getTime();
    if (Number.isNaN(due) || due > now) continue;
    items.push({
      id: `followup:${followup.id}`,
      category: "followups",
      source: "Follow-up due",
      title: `Follow up on ${titles.get(followup.opportunityId) || "a linked opportunity"}`,
      body: followup.reason || "A follow-up is due. Review the record before taking an external action.",
      timestamp: followup.dueAt,
      href: `/workspace/opportunities/${encodeURIComponent(followup.opportunityId)}`,
      actionLabel: "Open opportunity",
    });
  }

  const facts = sqlite
    .prepare(
      `SELECT pf.id, pf.key, pf.value_json, pf.confidence, pf.checked_at
       FROM profile_facts pf
       JOIN profiles p ON p.id = pf.profile_id
       WHERE p.workspace_id = ? AND pf.status = 'proposed'
       ORDER BY pf.checked_at DESC
       LIMIT 8`,
    )
    .all(session.workspaceId) as Array<{
    id: string;
    key: string;
    value_json: string;
    confidence: string;
    checked_at: string;
  }>;
  for (const fact of facts) {
    items.push({
      id: `fact:${fact.id}`,
      category: "review",
      source: "Profile fact",
      title: `${fact.key.replaceAll("_", " ")} needs confirmation`,
      body: `${friendlyValue(fact.value_json)} · Confidence ${fact.confidence}`,
      timestamp: fact.checked_at,
      href: "/workspace/onboarding",
      actionLabel: "Confirm fact",
    });
  }

  const failedFiles = sqlite
    .prepare(
      `SELECT id, name, last_seen_at
       FROM evidence_files
       WHERE workspace_id = ? AND status = 'failed'
       ORDER BY last_seen_at DESC
       LIMIT 8`,
    )
    .all(session.workspaceId) as Array<{ id: string; name: string; last_seen_at: string }>;
  for (const file of failedFiles) {
    items.push({
      id: `evidence:${file.id}`,
      category: "review",
      source: "Evidence extraction",
      title: `${file.name} could not be indexed`,
      body: "Open the Evidence Library to inspect the source status and retry path.",
      timestamp: file.last_seen_at,
      href: "/workspace/evidence",
      actionLabel: "Open evidence",
    });
  }

  const problemRuns = listRuns(sqlite, session.workspaceId, 20).filter((run) =>
    ["failed", "completed_with_errors"].includes(run.status),
  );
  for (const run of problemRuns) {
    items.push({
      id: `run:${run.id}`,
      category: "discovery",
      source: "Agent run",
      title:
        run.status === "failed"
          ? "A run failed"
          : "A run completed with warnings",
      body: `${run.failed} failed step${run.failed === 1 ? "" : "s"} out of ${run.total}.`,
      timestamp: run.updatedAt,
      href: `/workspace/runs/${encodeURIComponent(run.id)}`,
      actionLabel: "Open receipt",
    });
  }

  items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return <NotificationCenter items={items} />;
}
