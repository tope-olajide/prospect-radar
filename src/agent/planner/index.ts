import { z } from "zod";
import { TOOL_REGISTRY, type AgentToolName } from "@/agent/tools";

export interface AgentPlanStep {
  tool: AgentToolName;
  args: Record<string, unknown>;
}

export interface AgentPlan {
  steps: AgentPlanStep[];
  requiresApproval: boolean;
  purpose: string;
}

export const TRUSTED_RUN_PERMISSIONS = [
  "profile:read",
  "tracks:read",
  "opportunities:read",
  "notes:write",
] as const;

const planSchema = z.object({
  purpose: z.string().trim().max(300).default("Workspace review"),
  requiresApproval: z.boolean().default(true),
  steps: z
    .array(
      z.object({
        tool: z.string().trim().min(1).max(60),
        args: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(8),
});

export function validatePlan(
  candidate: unknown,
  allowedPermissions: string[] = [...TRUSTED_RUN_PERMISSIONS],
): { ok: true; plan: AgentPlan } | { ok: false; code: "INVALID_PLAN" | "UNAUTHORIZED_TOOL"; message: string } {
  const parsed = planSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false, code: "INVALID_PLAN", message: "The plan shape is invalid." };
  const steps: AgentPlanStep[] = [];
  for (const step of parsed.data.steps) {
    const tool = TOOL_REGISTRY[step.tool as AgentToolName];
    if (!tool) return { ok: false, code: "UNAUTHORIZED_TOOL", message: "The plan contains an unknown tool." };
    if (!allowedPermissions.includes(tool.permission)) {
      return { ok: false, code: "UNAUTHORIZED_TOOL", message: "The plan contains an unauthorized tool." };
    }
    const args = tool.inputSchema.safeParse(step.args);
    if (!args.success) return { ok: false, code: "INVALID_PLAN", message: "The plan contains invalid tool arguments." };
    steps.push({ tool: tool.name as AgentToolName, args: args.data });
  }
  return {
    ok: true,
    plan: {
      purpose: parsed.data.purpose,
      requiresApproval: parsed.data.requiresApproval,
      steps,
    },
  };
}

export function buildPlan(
  request: string,
  activeTracks: string[],
  proposed?: unknown,
): AgentPlan {
  if (proposed !== undefined) {
    const validated = validatePlan(proposed);
    if (!validated.ok) throw new Error(validated.message);
    return validated.plan;
  }
  const tracks = [...new Set(activeTracks.filter((track) => ["career", "client", "project"].includes(track)))];
  const steps: AgentPlanStep[] = [
    { tool: "list_tracks", args: {} },
    { tool: "get_profile", args: {} },
    { tool: "list_opportunities", args: { limit: 5 } },
  ];
  return {
    purpose: tracks.length
      ? `Review active ${tracks.join(", ")} work and the saved opportunity pipeline.`
      : "Review the workspace; no active track is selected.",
    steps,
    requiresApproval: true,
  };
}
