import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isPostgresStagingAdminEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { ADMIN_SESSION_COOKIE, resolvePlatformAdminSession } from "@/modules/admin/postgres";
import { AdminLoginForm } from "./admin-login-form";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  if (!isPostgresStagingAdminEnabled()) notFound();
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  if (token && (await resolvePlatformAdminSession(getPostgresStagingPool(), token))) {
    redirect("/admin");
  }
  return <AdminLoginForm />;
}
