import Link from "next/link";
import { Radar, Sparkles } from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { isPostgresStagingDiscoveryEnabled } from "@/db/postgres/config";
import { listWorkspaceOpportunities } from "@/modules/workspace/postgres";
import { RadarTable } from "./radar-table";

export const dynamic = "force-dynamic";

export default async function WorkspaceRadarPage() {
  const session = await requireStagingPageSession();
  const opportunities = await listWorkspaceOpportunities(getPostgresStagingPool(), session);
  const discoveryEnabled = isPostgresStagingDiscoveryEnabled();

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Opportunity radar</p>
          <h1>Find the signal, not the noise</h1>
          <p>
            Search every opportunity in this workspace, then move only the ones worth your
            attention into the pipeline.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn btn-primary" href="/workspace/jobs">
            <Radar size={16} aria-hidden="true" />
            {discoveryEnabled ? "Run discovery" : "View discovery jobs"}
          </Link>
        </div>
      </header>

      {opportunities.length === 0 ? (
        <section className="panel">
          <div className="panel-body empty-state pg-empty">
            <Sparkles size={24} aria-hidden="true" />
            <h2>No opportunities on the radar yet</h2>
            <p>
              Discovery writes verified opportunities here. Open Jobs &amp; automation to
              run a discovery job or check the next scheduled run.
            </p>
            <Link className="btn btn-primary" href="/workspace/jobs">Open jobs</Link>
          </div>
        </section>
      ) : (
        <RadarTable opportunities={opportunities} />
      )}
    </div>
  );
}