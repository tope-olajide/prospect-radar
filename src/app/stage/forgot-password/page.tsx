import { notFound } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { StageForgotPasswordForm } from "../auth-forms";

export const dynamic = "force-dynamic";

export default function StageForgotPasswordPage() {
  if (!isPostgresStagingEnabled()) notFound();
  return <StageForgotPasswordForm />;
}
