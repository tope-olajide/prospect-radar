import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { listOpportunities } from "@/modules/opportunities";

type SearchItem = {
  id: string;
  title: string;
  subtitle: string;
  status: string | null;
  href: string;
};

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 80) : "";
}

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to search this workspace.");
  const query = clean(new URL(request.url).searchParams.get("q"));
  if (query.length < 2) {
    return apiJson({ query, groups: [] });
  }

  const pattern = `%${query}%`;
  const opportunityPage = listOpportunities(resolved.sqlite, resolved.workspaceId, {
    query,
    limit: 5,
  });

  const opportunityItems: SearchItem[] = opportunityPage.items.map((item) => ({
    id: item.id,
    title: item.title,
    subtitle: [item.organization, item.location].filter(Boolean).join(" · ") || item.provider,
    status: item.stage,
    href: `/workspace/opportunities/${item.id}`,
  }));

  const companies = resolved.sqlite
    .prepare(
      `SELECT organization, COUNT(*) AS count FROM opportunities
       WHERE workspace_id = ? AND organization IS NOT NULL AND organization LIKE ?
       GROUP BY organization ORDER BY count DESC, organization COLLATE NOCASE LIMIT 5`,
    )
    .all(resolved.workspaceId, pattern) as Array<{ organization: string; count: number }>;

  const contacts = resolved.sqlite
    .prepare(
      `SELECT c.id, c.name, c.email, c.do_not_contact, c.opportunity_id, o.title AS opportunity_title
       FROM contacts c JOIN opportunities o ON o.id = c.opportunity_id
       WHERE c.workspace_id = ? AND (c.name LIKE ? OR COALESCE(c.email, '') LIKE ?)
       ORDER BY c.name COLLATE NOCASE LIMIT 5`,
    )
    .all(resolved.workspaceId, pattern, pattern) as Array<{
    id: string;
    name: string;
    email: string | null;
    do_not_contact: number;
    opportunity_id: string;
    opportunity_title: string;
  }>;

  const facts = resolved.sqlite
    .prepare(
      `SELECT f.id, f.key, f.value_json, f.status
       FROM profile_facts f JOIN profiles p ON p.id = f.profile_id
       WHERE p.workspace_id = ? AND (f.key LIKE ? OR f.value_json LIKE ?)
       ORDER BY CASE WHEN f.status = 'confirmed' THEN 0 ELSE 1 END, f.checked_at DESC LIMIT 5`,
    )
    .all(resolved.workspaceId, pattern, pattern) as Array<{
    id: string;
    key: string;
    value_json: string;
    status: string;
  }>;

  const files = resolved.sqlite
    .prepare(
      `SELECT id, name, status FROM evidence_files
       WHERE workspace_id = ? AND status != 'removed' AND name LIKE ?
       ORDER BY last_seen_at DESC LIMIT 5`,
    )
    .all(resolved.workspaceId, pattern) as Array<{ id: string; name: string; status: string }>;

  const documents = resolved.sqlite
    .prepare(
      `SELECT id, opportunity_id, type, status, content FROM generated_documents
       WHERE workspace_id = ? AND (type LIKE ? OR content LIKE ?)
       ORDER BY updated_at DESC LIMIT 5`,
    )
    .all(resolved.workspaceId, pattern, pattern) as Array<{
    id: string;
    opportunity_id: string | null;
    type: string;
    status: string;
    content: string;
  }>;

  const groups = [
    {
      kind: "opportunities",
      label: "Opportunities",
      items: opportunityItems,
    },
    {
      kind: "companies",
      label: "Companies",
      items: companies.map((company) => ({
        id: company.organization,
        title: company.organization,
        subtitle: `${company.count} ${company.count === 1 ? "opportunity" : "opportunities"}`,
        status: null,
        href: `/workspace/radar?q=${encodeURIComponent(company.organization)}`,
      })),
    },
    {
      kind: "contacts",
      label: "Contacts",
      items: contacts.map((contact) => ({
        id: contact.id,
        title: contact.name,
        subtitle: [contact.email, contact.opportunity_title].filter(Boolean).join(" · "),
        status: contact.do_not_contact ? "Do not contact" : null,
        href: `/workspace/opportunities/${contact.opportunity_id}#contacts`,
      })),
    },
    {
      kind: "profile",
      label: "Profile",
      items: facts.map((fact) => ({
        id: fact.id,
        title: fact.key.replaceAll("_", " "),
        subtitle: fact.value_json.replace(/[{}"[\]]/g, " ").replaceAll(",", " · ").slice(0, 120),
        status: fact.status,
        href: `/workspace/onboarding?facts=${encodeURIComponent(fact.key)}`,
      })),
    },
    {
      kind: "evidence",
      label: "Evidence files",
      items: files.map((file) => ({
        id: file.id,
        title: file.name,
        subtitle: "Evidence file",
        status: file.status,
        href: `/workspace/evidence?file=${encodeURIComponent(file.id)}`,
      })),
    },
    {
      kind: "documents",
      label: "Prepared documents",
      items: documents.map((document) => ({
        id: document.id,
        title: `${document.type.replaceAll("_", " ")} · ${document.status}`,
        subtitle: document.content.replace(/\s+/g, " ").trim().slice(0, 120),
        status: document.status,
        href: `/workspace/preparation?document=${encodeURIComponent(document.id)}`,
      })),
    },
  ].filter((group) => group.items.length > 0);

  return apiJson({ query, groups });
}
