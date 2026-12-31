import { notFound } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { previewStagingUnsubscribeToken } from "@/modules/notifications/postgres";
import { UnsubscribePanel } from "./unsubscribe-panel";

export const dynamic = "force-dynamic";

export default async function StagingUnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  if (!isPostgresStagingEnabled()) notFound();
  const tokenParam = (await searchParams).token;
  const token = typeof tokenParam === "string" ? tokenParam : "";
  const preview = await previewStagingUnsubscribeToken(getPostgresStagingPool(), token);

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">
          <p className="eyebrow">Prospect Radar - Staging</p>
          <h1>Email preferences</h1>
          {preview.valid ? (
            <p className="muted">
              {preview.consent
                ? "Opt out of opportunity emails for this workspace."
                : "Opportunity emails are already turned off for this workspace."}
            </p>
          ) : (
            <p className="muted">This opt-out link is invalid or has expired.</p>
          )}
        </div>
        {preview.valid ? (
          <UnsubscribePanel token={token} initialConsent={preview.consent} />
        ) : (
          <p className="auth-footnote">
            <a href="/stage/login">Back to sign in</a>
          </p>
        )}
      </section>
    </main>
  );
}
