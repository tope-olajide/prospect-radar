const SENSITIVE_KEYS = new Set([
  "password",
  "token",
  "secret",
  "apiKey",
  "authorization",
  "cookie",
]);

export function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase()) || SENSITIVE_KEYS.has(key)) {
        result[key] = "[redacted]";
      } else {
        result[key] = redact(val);
      }
    }
    return result;
  }
  return value;
}

export function errorSummary(error: unknown): { name: string; code?: string } {
  const name = error instanceof Error ? error.name : "UnknownError";
  const rawCode =
    error && typeof error === "object" && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  return typeof rawCode === "string" && /^[A-Z0-9_]{1,64}$/.test(rawCode)
    ? { name, code: rawCode }
    : { name };
}

export function logInfo(message: string, data?: unknown): void {
  console.log(message, data ? JSON.stringify(redact(data)) : "");
}

export function logError(message: string, data?: unknown): void {
  console.error(message, data ? JSON.stringify(redact(data)) : "");
}

export function validateServerOnlyConfig(env: Record<string, string | undefined>): string[] {
  const violations: string[] = [];
  for (const key of Object.keys(env)) {
    if (key.startsWith("NEXT_PUBLIC_") && /SECRET|TOKEN|PASSWORD|KEY/i.test(key)) {
      violations.push(key);
    }
  }
  return violations;
}
