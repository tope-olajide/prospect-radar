import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import { getStagingProfile, listStagingProfileFacts } from "@/modules/profile/postgres";
import { listStagingTracks } from "@/modules/tracks/postgres";
import { getStagingOnboardingState } from "@/modules/onboarding/postgres";
import { ProfileWorkbench } from "./profile-workbench";
import { GeminiPanel } from "./gemini-panel";

export const dynamic = "force-dynamic";

export default async function StagingProfilePage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/login");

  const [profile, facts, tracks, onboarding] = await Promise.all([
    getStagingProfile(pool, session),
    listStagingProfileFacts(pool, session),
    listStagingTracks(pool, session),
    getStagingOnboardingState(pool, session),
  ]);

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Profile and tracks</h1>
            <p>
              Review the imported profile, its recorded provenance, saved onboarding
              progress and discovery track preferences for {workspace.name}.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/settings">Workspace settings</a>
            <a href="#onboarding">Onboarding</a>
            <a href="/workspace/records">Imported records</a>
          </div>
        </header>

        {profile ? (
          <ProfileWorkbench
            initialProfile={profile}
            initialFacts={facts}
            initialTracks={tracks}
            initialOnboarding={onboarding}
          />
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
              <h2 style={{ margin: 0 }}>Gemini-assisted profile extraction</h2>
              <p className="small muted" style={{ margin: 0 }}>
                Only the workspace owner can manage model-processing consent and start an
                extraction. Manual fact entry remains available.
              </p>
            </div>
          </section>
        )}

        <section className="panel">
          <div className="panel-body stack-sm">
            <h2 style={{ margin: 0 }}>Service boundary</h2>
            <p className="small muted" style={{ margin: 0 }}>
              Provider access remains disabled
              unless an operator configures it and the owner grants current consent.
              Model calls also require an active workspace budget; worker execution and
              the production path remain disabled.
            </p>
          </div>
        </section>
    </div>
  );
}
