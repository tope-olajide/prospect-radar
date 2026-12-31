import { requireAdminPageSession } from "@/lib/admin-session";
import { AdminWorkbench } from "./admin-workbench";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await requireAdminPageSession();
  return <AdminWorkbench session={session} />;
}
