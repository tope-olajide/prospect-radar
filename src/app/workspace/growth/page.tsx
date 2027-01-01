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
          <p className="eyebrow">What I&apos;m looking for</p>
          <h1>Opportunity preferences</h1>
          <p>
            Tell Prospect Radar what makes a good opportunity for you. Active Career,
            Client acquisition and Project discovery preferences shape what gets
            searched and how results are matched. Learning and growth is your own
            development direction and does not feed the radar.
          </p>
        </div>
      </header>
      <TrackEditor tracks={tracks} />
    </div>
  );
}
