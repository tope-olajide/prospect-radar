import Link from "next/link";
import { Radar } from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import {
  isPipelineTrackType,
  listPipelineRecords,
  type PipelineTrackType,
} from "@/modules/pipeline/postgres";
import { PipelineBoard } from "./pipeline-board";

export const dynamic = "force-dynamic";

export default async function WorkspacePipelinePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireStagingPageSession();
  const params = await searchParams;
  const requested = params.type;
  const requestedTrack = typeof requested === "string" ? requested : null;
  const initialTrack: PipelineTrackType =
    requestedTrack && isPipelineTrackType(requestedTrack) ? requestedTrack : "career";
  const records = await listPipelineRecords(
    getPostgresStagingPool(),
    session,
  );

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Pipeline</p>
          <h1>Move each pursuit forward</h1>
          <p>
            These are the opportunities you chose to pursue. Each type follows its
            own real-world stages, and every move is recorded with notes and next
            actions so you can pick the work back up later.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn" href="/workspace/radar">
            <Radar size={16} aria-hidden="true" />
            Find more opportunities
          </Link>
        </div>
      </header>
      <PipelineBoard initialRecords={records} initialTrack={initialTrack} />
    </div>
  );
}
