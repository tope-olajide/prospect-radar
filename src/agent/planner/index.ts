export interface AgentPlan {
  steps: Array<{ tool: string; args: Record<string, unknown> }>;
  requiresApproval: boolean;
}

export function buildPlan(request: string, activeTracks: string[]): AgentPlan {
  const steps = [];
  if (request.toLowerCase().includes("note")) {
    steps.push({ tool: "create_note", args: { text: request } });
  }
  if (request.toLowerCase().includes("track")) {
    for (const t of activeTracks) steps.push({ tool: "list_tracks", args: {} });
  }
  return { steps, requiresApproval: false };
}
