import { redirect } from "next/navigation";

export default function StageRootRedirect() {
  redirect("/workspace");
}
