import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import {
  getStagingProfile,
  listStagingProfileFacts,
} from "@/modules/profile/postgres";
import { ProfileWorkbench } from "./profile-workbench";
import { GeminiPanel } from "./gemini-panel";

export const dynamic = "force-dynamic";

export default async function StagingProfilePage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/login");

  const profile = await getStagingProfile(pool, session);
  const facts = profile
    ? (await listStagingProfileFacts(pool, session)).filter(
        (fact) => fact.status === "confirmed",
      )
    : [];

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Your profile</h1>
            <p>
              Keep your experience, skills and story current. Review what was extracted
              from your evidence and correct anything that does not represent you.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/settings">Workspace settings</a>
            <a href="/workspace/growth">Opportunity preferences</a>
          </div>
        </header>

        {profile ? (
          <ProfileWorkbench initialProfile={profile} initialFacts={facts} />
        ) : (
          <section className="panel">
            <div className="panel-body stack-sm">
              <h2 style={{ margin: 0 }}>No profile</h2>
              <p className="small muted" style={{ margin: 0 }}>
                This workspace has no imported profile, so its facts and tracks cannot be
                reviewed yet.
              </p>
            </div>
          </section>
        )}

        {session.role === "owner" ? (
          <GeminiPanel />
        ) : (
          <section className="panel">
            <div className="panel-body stack-sm">
              <h2 style={{ margin: 0 }}>AI-assisted evidence review</h2>
              <p className="small muted" style={{ margin: 0 }}>
                Only the workspace owner can change AI-processing consent and start an
                evidence extraction. You can always add facts yourself.
              </p>
            </div>
          </section>
        )}

    </div>
  );
}
