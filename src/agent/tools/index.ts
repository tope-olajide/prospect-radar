export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  permission: string;
}

export const TOOL_SPECS: ToolSpec[] = [
  { name: "get_profile", description: "Get the current workspace profile", inputSchema: {}, outputSchema: { type: "object" }, permission: "profile:read" },
  { name: "list_tracks", description: "List active tracks", inputSchema: {}, outputSchema: { type: "object" }, permission: "tracks:read" },
  { name: "create_note", description: "Create a note", inputSchema: { type: "object" }, outputSchema: { type: "object" }, permission: "notes:write" },
];

export function validateToolCall(spec: ToolSpec, args: unknown): string[] {
  const errors: string[] = [];
  if (typeof args !== "object" || args === null || Array.isArray(args)) return ["args must be an object"];
  for (const key of Object.keys(spec.inputSchema)) {
    if (!(key in (args as object))) errors.push(`missing input: ${key}`);
  }
  return errors;
}

export function validateToolOutput(spec: ToolSpec, output: unknown): string[] {
  const errors: string[] = [];
  if (!output || typeof output !== "object") return ["output must be an object"];
  for (const key of Object.keys(spec.outputSchema)) {
    if (!(key in (output as object))) errors.push(`missing output: ${key}`);
  }
  return errors;
}
