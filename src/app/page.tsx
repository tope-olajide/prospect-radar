import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  STAGE_SESSION_COOKIE,
  resolveStagingSession,
} from "@/modules/auth/postgres";

export const dynamic = "force-dynamic";

export default async function Home() {
  const token = (await cookies()).get(STAGE_SESSION_COOKIE)?.value;
  if (token && (await resolveStagingSession(getPostgresStagingPool(), token))) {
    redirect("/workspace");
  }
  redirect("/login");
}
