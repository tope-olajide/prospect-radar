import { redirect } from "next/navigation";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function WorkspacePage() {
  await requireWorkspacePage();
  redirect("/workspace/overview");
}
