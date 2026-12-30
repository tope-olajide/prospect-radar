import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import {
  isPostgresStagingEnabled,
  isPostgresStagingSignupEnabled,
} from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { STAGE_SESSION_COOKIE } from "@/modules/auth/postgres";
import { resolveStagingSession } from "@/modules/auth/postgres";
import { StageLoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function StagingLoginPage() {
  if (!isPostgresStagingEnabled()) notFound();
  const token = (await cookies()).get(STAGE_SESSION_COOKIE)?.value;
  if (token && (await resolveStagingSession(getPostgresStagingPool(), token))) {
    redirect("/stage/workspace");
  }
  return <StageLoginForm signupEnabled={isPostgresStagingSignupEnabled()} />;
}
