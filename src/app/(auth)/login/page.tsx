import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isPostgresStagingSignupEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { STAGE_SESSION_COOKIE } from "@/modules/auth/postgres";
import { resolveStagingSession } from "@/modules/auth/postgres";
import { StageLoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function StagingLoginPage() {
  const token = (await cookies()).get(STAGE_SESSION_COOKIE)?.value;
  if (token && (await resolveStagingSession(getPostgresStagingPool(), token))) {
    redirect("/workspace");
  }
  return <StageLoginForm signupEnabled={isPostgresStagingSignupEnabled()} />;
}
