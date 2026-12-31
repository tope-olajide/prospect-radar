import Link from "next/link";
import { ArrowUpRight, Radar } from "lucide-react";
import { PipelineWorkspace } from "@/components/pipeline/pipeline-workspace";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Pipeline</p>
          <h1>Move with evidence.</h1>
          <p>
            Career, client, and project opportunities follow their own stages. Confirm real outcomes with a time and
            source, record interactions, and keep follow-ups respectful of do-not-contact.
          </p>
        </div>
        <Link href="/workspace/radar" className="btn btn-secondary">
          <Radar size={15} aria-hidden="true" />
          Browse Radar
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </header>
      <PipelineWorkspace />
    </div>
  );
}
