import { notFound, redirect } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";

export default function StagingIndexPage() {
  if (!isPostgresStagingEnabled()) notFound();
  redirect("/stage/login");
}
