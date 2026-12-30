import { notFound } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { authTokenSchema } from "@/modules/auth/registration";
import { StageVerifyEmailForm } from "../auth-forms";

export const dynamic = "force-dynamic";

export default async function StageVerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  if (!isPostgresStagingEnabled()) notFound();
  const tokenParam = (await searchParams).token;
  const token = typeof tokenParam === "string" ? tokenParam : "";

  if (!authTokenSchema.safeParse({ token }).success) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="auth-brand">
            <p className="eyebrow">Prospect Radar · Staging</p>
            <h1>Verification link unavailable</h1>
            <p className="muted">
              This verification link is invalid, expired or already used.
            </p>
          </div>
          <p className="auth-footnote">
            <a href="/stage/resend-verification">Request a new link</a> ·{" "}
            <a href="/stage/login">Back to sign in</a>
          </p>
        </section>
      </main>
    );
  }

  return <StageVerifyEmailForm token={token} />;
}
