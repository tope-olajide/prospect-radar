import Link from "next/link";
import { Radar } from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { listWorkspaceOpportunities } from "@/modules/workspace/postgres";
import { PipelineBoard } from "./pipeline-board";

export const dynamic = "force-dynamic";

export default async function WorkspacePipelinePage() {
  const session = await requireStagingPageSession();
  const opportunities = await listWorkspaceOpportunities(getPostgresStagingPool(), session);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Opportunity pipeline</p>
          <h1>Move work from signal to outcome</h1>
          <p>
            Every column is a real stage in this workspace. Change a stage when your decision
            changes, not just to tidy the board.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn" href="/workspace/radar">
            <Radar size={16} aria-hidden="true" />
            Add from radar
          </Link>
        </div>
      </header>

      {opportunities.length === 0 ? (
        <section className="panel">
          <div className="panel-body empty-state pg-empty">
            <h2>Your pipeline is empty</h2>
            <p>Save a qualified opportunity from the radar to start the board.</p>
            <Link className="btn btn-primary" href="/workspace/radar">Open radar</Link>
          </div>
        </section>
      ) : (
        <PipelineBoard opportunities={opportunities} />
      )}
    </div>
  );
}
