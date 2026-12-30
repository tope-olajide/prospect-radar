import { UnsubscribeClient } from "./unsubscribe-client";

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className="page-stack" style={{ maxWidth: 640, margin: "3rem auto", padding: "0 1rem" }}>
      <header>
        <p className="eyebrow">Email preferences</p>
        <h1>Turn off opportunity emails</h1>
        <p>Confirm below. Opening this page alone does not change any settings.</p>
      </header>
      <UnsubscribeClient token={typeof params.token === "string" ? params.token : ""} />
    </main>
  );
}
