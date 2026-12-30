export type LogFields = Record<string, string | number | boolean | null>;

/**
 * Small secret-free structured logger. Callers pass event names and durable
 * identifiers only; passwords, tokens, cookies, CSRF values, hashes and full
 * database URLs must never be supplied here.
 */
export function logEvent(event: string, fields: LogFields = {}): void {
  console.log(JSON.stringify({ level: "info", event, ...fields }));
}
