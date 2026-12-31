import { redirect } from "next/navigation";

const REDIRECTS: Record<string, string> = {
  login: "/login",
  signup: "/signup",
  "forgot-password": "/forgot-password",
  "reset-password": "/reset-password",
  "verify-email": "/verify-email",
  "resend-verification": "/resend-verification",
  "verify-notification": "/verify-notification",
  unsubscribe: "/unsubscribe",
  profile: "/workspace/profile",
  box: "/workspace/box",
  jobs: "/workspace/jobs",
  records: "/workspace/records",
  notifications: "/workspace/notifications",
  workspace: "/workspace/settings",
};

export default async function StageRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug = [] } = await params;
  const key = slug.join("/");
  const target = REDIRECTS[key] ?? "/workspace";
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") query.set(name, value);
    else if (Array.isArray(value)) {
      for (const item of value) query.append(name, item);
    }
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  redirect(`${target}${suffix}`);
}
