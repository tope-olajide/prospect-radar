import { ConfirmEmailClient } from "./confirm-email-client";

export const dynamic = "force-dynamic";

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className="page-stack" style={{ maxWidth: 640, margin: "3rem auto", padding: "0 1rem" }}>
      <header>
        <p className="eyebrow">Email verification</p>
        <h1>Verify your owner email address</h1>
        <p>Verification only confirms control of the address. It does not turn on alerts.</p>
      </header>
      <ConfirmEmailClient token={typeof params.token === "string" ? params.token : ""} />
    </main>
  );
}
