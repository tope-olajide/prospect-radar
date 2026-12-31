import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { listStagingTracks } from "@/modules/tracks/postgres";
import { TrackEditor } from "./track-editor";

export const dynamic = "force-dynamic";

export default async function GrowthPage() {
  const session = await requireStagingPageSession();
  const tracks = await listStagingTracks(getPostgresStagingPool(), session);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Career and growth direction</p>
          <h1>Shape the work you want to see</h1>
          <p>
            Each track holds your preferences for the opportunities you want. Career, client
            and project tracks drive discovery; growth keeps your learning direction explicit.
          </p>
        </div>
      </header>
      <TrackEditor tracks={tracks} />
    </div>
  );
}
