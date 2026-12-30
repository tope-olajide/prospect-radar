import { notFound } from "next/navigation";
import {
  isPostgresStagingEnabled,
  isPostgresStagingSignupEnabled,
} from "@/db/postgres/config";
import { isStageAuthEmailAdapterConfigured } from "@/modules/auth/email-delivery";
import { StageSignupForm } from "../auth-forms";

export const dynamic = "force-dynamic";

export default function StageSignupPage() {
  if (!isPostgresStagingEnabled()) notFound();
  const available =
    isPostgresStagingSignupEnabled() && isStageAuthEmailAdapterConfigured();

  if (!available) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="auth-brand">
            <p className="eyebrow">Prospect Radar · Staging</p>
            <h1>Registration is disabled</h1>
            <p className="muted">
              This environment does not allow public sign-up. Existing accounts
              can still use the staging sign-in. Email verification must also be
              configured before registration can run.
            </p>
          </div>
          <p className="auth-footnote">
            <a href="/stage/login">Back to sign in</a>
          </p>
        </section>
      </main>
    );
  }

  return <StageSignupForm />;
}
