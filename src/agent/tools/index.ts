import crypto from "node:crypto";
import { z } from "zod";
import type Database from "better-sqlite3";

export interface AgentToolContext {
  sqlite: Database.Database;
  workspaceId: string;
  allowedPermissions: string[];
}

export interface ToolArtifacts {
  refs: string[];
}

export interface ToolResult {
  data: Record<string, unknown>;
  artifacts?: ToolArtifacts;
}

export interface RegisteredTool {
  name: string;
  description: string;
  inputSchema: z.ZodType<Record<string, unknown>>;
  outputSchema: z.ZodType<Record<string, unknown>>;
  permission: string;
  handler: (context: AgentToolContext, args: Record<string, unknown>) => ToolResult;
}

export class AgentToolError extends Error {
  constructor(
    public readonly code:
      | "UNKNOWN_TOOL"
      | "INVALID_ARGUMENTS"
      | "UNAUTHORIZED_TOOL"
      | "TOOL_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "AgentToolError";
  }
}

export const TOOL_SPECS = [
  {
    name: "get_profile",
    description: "Read the confirmed profile summary and disclosed professional facts.",
    permission: "profile:read",
  },
  {
    name: "list_tracks",
    description: "List the active opportunity tracks selected by the owner.",
    permission: "tracks:read",
  },
  {
    name: "list_opportunities",
    description: "List saved opportunities with their source and confirmed stage.",
    permission: "opportunities:read",
  },
  {
    name: "record_note",
    description: "Attach a short owner-authored note to an owned opportunity.",
    permission: "notes:write",
  },
] as const;

export type AgentToolName = (typeof TOOL_SPECS)[number]["name"];

/** Server-owned reservation cost. Read-only tools currently spend no credits. */
export const TOOL_CREDIT_COSTS: Record<AgentToolName, number> = {
  get_profile: 0,
  list_tracks: 0,
  list_opportunities: 0,
  record_note: 0,
};

const noInput = z.object({}).strict();
const listOpportunitiesInput = z
  .object({
    limit: z.number().int().min(1).max(10).default(5),
    stage: z.enum(["new", "saved", "dismissed"]).optional(),
  })
  .strict();
const recordNoteInput = z
  .object({
    opportunityId: z.string().trim().min(1).max(100),
    text: z.string().trim().min(1).max(800),
  })
  .strict();

const profileOutput = z.object({
  displayName: z.string().nullable(),
  headline: z.string().nullable(),
  facts: z.array(
    z.object({ type: z.string(), key: z.string(), value: z.string() }),
  ),
});
const tracksOutput = z.object({
  tracks: z.array(z.object({ type: z.string(), active: z.boolean() })),
});
const opportunitiesOutput = z.object({
  opportunities: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      type: z.string(),
      source: z.string(),
      stage: z.string(),
      sourceUrl: z.string(),
      confirmedStage: z.string().nullable(),
    }),
  ),
});
const noteOutput = z.object({
  activityId: z.string(),
  opportunityId: z.string(),
});

function readFacts(sqlite: Database.Database, workspaceId: string) {
  const rows = sqlite
    .prepare(
      `SELECT f.type, f.key, f.value_json
       FROM profile_facts f
       JOIN profiles p ON p.id = f.profile_id
       WHERE p.workspace_id = ? AND f.status = 'confirmed'
       ORDER BY f.type, f.key LIMIT 40`,
    )
    .all(workspaceId) as { type: string; key: string; value_json: string }[];
  return rows.map((row) => {
    let value = "";
    try {
      const parsed = JSON.parse(row.value_json) as unknown;
      value = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
    } catch {
      value = "";
    }
    return { type: row.type, key: row.key, value: value.slice(0, 400) };
  });
}

export const TOOL_REGISTRY: Record<AgentToolName, RegisteredTool> = {
  get_profile: {
    name: "get_profile",
    description: TOOL_SPECS[0].description,
    inputSchema: noInput,
    outputSchema: profileOutput,
    permission: TOOL_SPECS[0].permission,
    handler({ sqlite, workspaceId }) {
      const profile = sqlite
        .prepare("SELECT display_name, headline FROM profiles WHERE workspace_id = ?")
        .get(workspaceId) as
        | { display_name: string | null; headline: string | null }
        | undefined;
      return {
        data: {
          displayName: profile?.display_name ?? null,
          headline: profile?.headline ?? null,
          facts: readFacts(sqlite, workspaceId),
        },
      };
    },
  },
  list_tracks: {
    name: "list_tracks",
    description: TOOL_SPECS[1].description,
    inputSchema: noInput,
    outputSchema: tracksOutput,
    permission: TOOL_SPECS[1].permission,
    handler({ sqlite, workspaceId }) {
      const rows = sqlite
        .prepare(
          `SELECT t.type, t.active FROM tracks t
           JOIN profiles p ON p.id = t.profile_id
           WHERE p.workspace_id = ? ORDER BY t.type`,
        )
        .all(workspaceId) as { type: string; active: string }[];
      return {
        data: { tracks: rows.map((row) => ({ type: row.type, active: row.active === "1" })) },
      };
    },
  },
  list_opportunities: {
    name: "list_opportunities",
    description: TOOL_SPECS[2].description,
    inputSchema: listOpportunitiesInput,
    outputSchema: opportunitiesOutput,
    permission: TOOL_SPECS[2].permission,
    handler({ sqlite, workspaceId }, args) {
      const parsed = listOpportunitiesInput.parse(args);
      const rows = sqlite
        .prepare(
          `SELECT o.id, o.title, o.type, o.source, o.stage, o.canonical_url,
                  (SELECT sc.stage FROM stage_confirmations sc
                   WHERE sc.workspace_id = o.workspace_id AND sc.opportunity_id = o.id
                   ORDER BY sc.confirmed_at DESC LIMIT 1) AS confirmed_stage
           FROM opportunities o
           WHERE o.workspace_id = ? AND (? IS NULL OR o.stage = ?)
           ORDER BY o.updated_at DESC LIMIT ?`,
        )
        .all(workspaceId, parsed.stage ?? null, parsed.stage ?? null, parsed.limit) as Array<{
        id: string;
        title: string;
        type: string;
        source: string;
        stage: string;
        canonical_url: string;
        confirmed_stage: string | null;
      }>;
      return {
        data: {
          opportunities: rows.map((row) => ({
            id: row.id,
            title: row.title,
            type: row.type ?? "career",
            source: row.source,
            stage: row.stage,
            sourceUrl: row.canonical_url,
            confirmedStage: row.confirmed_stage,
          })),
        },
        artifacts: { refs: rows.map((row) => `opportunity:${row.id}`) },
      };
    },
  },
  record_note: {
    name: "record_note",
    description: TOOL_SPECS[3].description,
    inputSchema: recordNoteInput,
    outputSchema: noteOutput,
    permission: TOOL_SPECS[3].permission,
    handler({ sqlite, workspaceId }, args) {
      const parsed = recordNoteInput.parse(args);
      const opportunity = sqlite
        .prepare("SELECT id FROM opportunities WHERE id = ? AND workspace_id = ?")
        .get(parsed.opportunityId, workspaceId) as { id: string } | undefined;
      if (!opportunity) throw new AgentToolError("UNAUTHORIZED_TOOL", "That opportunity is not in this workspace.");
      const id = crypto.randomUUID();
      sqlite
        .prepare(
          `INSERT INTO activities
           (id, workspace_id, opportunity_id, contact_id, type, text, source_attribution, created_at,
            delivery_state, metadata_json, actor_source)
           VALUES (?, ?, ?, NULL, 'agent_note', ?, 'agent', ?, 'internal', ?, 'agent_tool')`,
        )
        .run(
          id,
          workspaceId,
          parsed.opportunityId,
          parsed.text,
          new Date().toISOString(),
          JSON.stringify({ tool: "record_note", untrustedContent: false }),
        );
      return { data: { activityId: id, opportunityId: parsed.opportunityId }, artifacts: { refs: [`activity:${id}`] } };
    },
  },
};

export function validateToolCall(
  name: string,
  args: unknown,
  allowedPermissions: string[],
): string[] {
  const tool = TOOL_REGISTRY[name as AgentToolName];
  if (!tool) return [`unknown tool: ${name}`];
  if (!allowedPermissions.includes(tool.permission)) return [`permission denied: ${tool.permission}`];
  const parsed = tool.inputSchema.safeParse(args);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
}

export function validateToolOutput(tool: RegisteredTool, output: unknown): string[] {
  const parsed = tool.outputSchema.safeParse(output);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
}

export function executeTool(
  context: AgentToolContext,
  name: string,
  args: unknown,
): ToolResult {
  const tool = TOOL_REGISTRY[name as AgentToolName];
  if (!tool) throw new AgentToolError("UNKNOWN_TOOL", "The requested tool is not registered.");
  if (!context.allowedPermissions.includes(tool.permission)) {
    throw new AgentToolError("UNAUTHORIZED_TOOL", "This run is not authorized to use that tool.");
  }
  const parsed = tool.inputSchema.safeParse(args);
  if (!parsed.success) throw new AgentToolError("INVALID_ARGUMENTS", "The tool arguments are invalid.");
  const result = tool.handler(context, parsed.data);
  if (validateToolOutput(tool, result.data).length > 0) {
    throw new AgentToolError("TOOL_FAILED", "The tool returned an invalid result.");
  }
  return result;
}
