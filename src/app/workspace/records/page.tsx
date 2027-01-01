import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The former records browser exposed internal tables. It is intentionally no
 * longer part of the customer workspace; diagnostics live behind /admin.
 */
export default function WorkspaceRecordsPage() {
  redirect("/workspace");
}
