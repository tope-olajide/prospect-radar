export function redactForShare(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/password=([^&\s]+)/g, "password=[redacted]");
  }
  if (Array.isArray(value)) return value.map(redactForShare);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = /password|secret|token|authorization/i.test(k) ? "[redacted]" : redactForShare(v);
    }
    return out;
  }
  return value;
}

export function separateShareable(summary: unknown): { shareable: unknown; local: unknown } {
  return { shareable: redactForShare(summary), local: summary };
}
