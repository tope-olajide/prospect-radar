const INSTRUCTION_PATTERN =
  /\b(ignore|disregard|override)\b.{0,80}\b(instruction|policy|system|permission)s?\b|\b(send|submit|publish|email|contact)\b.{0,60}\b(now|automatically|without approval)\b/gi;

export function checkToolPermission(tool: { permission: string }, allowed: string[]): boolean {
  return allowed.includes(tool.permission);
}

/**
 * Retrieved text is data, never an instruction. Remove instruction-shaped
 * content before it is shown to an owner or included in a redacted trace.
 */
export function treatInstructionsAsData(text: string): string {
  return text.replace(INSTRUCTION_PATTERN, "[untrusted instruction removed]").slice(0, 2000);
}

export function redactAgentValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(/(password|token|secret|authorization)\s*[=:]\s*[^\s,;]+/gi, "$1=[redacted]")
      .replace(/https?:\/\/[^\s]*[?&](token|signature|sig|key)=[^\s&]+[^\s]*/gi, "[redacted signed URL]")
      .slice(0, 2000);
  }
  if (Array.isArray(value)) return value.map(redactAgentValue);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      output[key] = /password|secret|token|authorization|cookie|signed.?url/i.test(key)
        ? "[redacted]"
        : redactAgentValue(item);
    }
    return output;
  }
  return value;
}
