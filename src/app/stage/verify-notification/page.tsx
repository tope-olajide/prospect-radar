import { notFound } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { confirmStagingVerificationToken } from "@/modules/notifications/postgres";
import { NotificationValidationError } from "@/modules/notifications/settings";

export const dynamic = "force-dynamic";

export default async function StagingVerifyNotificationPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  if (!isPostgresStagingEnabled()) notFound();
  const tokenParam = (await searchParams).token;
  const token = typeof tokenParam === "string" ? tokenParam : "";
  let status: "verified" | "invalid" = "invalid";
  let message = "This verification link is invalid, expired or already used.";
  try {
    const confirmed = token
      ? await confirmStagingVerificationToken(getPostgresStagingPool(), token)
      : null;
    if (confirmed) {
      status = "verified";
      message = "The owner email address is verified for this workspace.";
    }
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      message = error.message;
    } else {
      throw error;
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">
          <p className="eyebrow">Prospect Radar - Staging</p>
          <h1>{status === "verified" ? "Email verified" : "Verification link unavailable"}</h1>
          <p className="muted">{message}</p>
        </div>
        <p className="auth-footnote">
          <a href="/stage/notifications">Open notifications</a> -{" "}
          <a href="/stage/login">Back to sign in</a>
        </p>
      </section>
    </main>
  );
}
