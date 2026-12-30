import { notFound } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { StageResendVerificationForm } from "../auth-forms";

export const dynamic = "force-dynamic";

export default function StageResendVerificationPage() {
  if (!isPostgresStagingEnabled()) notFound();
  return <StageResendVerificationForm />;
}
