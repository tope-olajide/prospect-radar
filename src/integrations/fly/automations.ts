import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runFile = promisify(execFile);

export interface FlyAutomation {
  id: string;
  name: string;
  cron: string;
  timezone: string;
  state: "active" | "paused" | "unknown";
}

export interface FlyAutomationInput {
  spriteName: string;
  name: string;
  cron: string;
  timezone: string;
  command: string[];
}

export interface FlyAutomationClient {
  list(spriteName: string): Promise<FlyAutomation[]>;
  create(input: FlyAutomationInput): Promise<FlyAutomation>;
  pause(id: string): Promise<void>;
  verify(id: string): Promise<boolean>;
}

export class FlyAutomationError extends Error {
  constructor(
    public readonly code:
      | "FLY_NOT_CONFIGURED"
      | "FLY_SCOPE_INVALID"
      | "FLY_UNAVAILABLE"
      | "FLY_INVALID_RESPONSE",
    message: string,
  ) {
    super(message);
    this.name = "FlyAutomationError";
  }
}

interface FlyConfig {
  token: string;
  organization: string;
  spriteName: string;
}

export function flyConfigFromEnv(env: NodeJS.ProcessEnv = process.env): FlyConfig | null {
  const token = env.FLY_CONTROL_TOKEN?.trim();
  const organization = env.FLY_ORGANIZATION?.trim();
  const spriteName = env.FLY_SPRITE_NAME?.trim();
  if (!token || !organization || !spriteName) return null;
  return { token, organization, spriteName };
}

function parseAutomations(stdout: string): FlyAutomation[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new FlyAutomationError("FLY_INVALID_RESPONSE", "Fly returned an unreadable automation list.");
  }
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { automations?: unknown }).automations)
      ? ((parsed as { automations: unknown[] }).automations)
      : null;
  if (!items) throw new FlyAutomationError("FLY_INVALID_RESPONSE", "Fly returned no automation list.");
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.name !== "string") return [];
    return [
      {
        id: record.id,
        name: record.name,
        cron: typeof record.cron === "string" ? record.cron : "",
        timezone: typeof record.timezone === "string" ? record.timezone : "",
        state: record.state === "paused" ? ("paused" as const) : record.state === "active" ? ("active" as const) : ("unknown" as const),
      },
    ];
  });
}

/**
 * Uses the Fly CLI with a separately scoped FLY_CONTROL_TOKEN. The token is
 * passed only to the server-side child process and never to a browser or model.
 */
export function createFlyAutomationClient(
  env: NodeJS.ProcessEnv = process.env,
): FlyAutomationClient | null {
  const config = flyConfigFromEnv(env);
  if (!config) return null;

  const run = async (args: string[]): Promise<string> => {
    try {
      const result = await runFile("fly", args, {
        env: { ...process.env, FLY_API_TOKEN: config.token, FLY_ACCESS_TOKEN: config.token },
        encoding: "utf8",
        windowsHide: true,
        timeout: 30_000,
      });
      return result.stdout;
    } catch (error) {
      const output = error as { stderr?: string; code?: number };
      if (output.stderr && /unauthorized|forbidden|scope|permission/i.test(output.stderr)) {
        throw new FlyAutomationError("FLY_SCOPE_INVALID", "The Fly control token cannot manage this Sprite.");
      }
      throw new FlyAutomationError("FLY_UNAVAILABLE", "Fly automation access is unavailable.");
    }
  };

  return {
    async list(spriteName) {
      const stdout = await run([
        "sprites",
        "automations",
        "list",
        "-o",
        config.organization,
        spriteName,
        "--json",
      ]);
      return parseAutomations(stdout);
    },
    async create(input) {
      const stdout = await run([
        "sprites",
        "automations",
        "create",
        "-o",
        config.organization,
        input.spriteName,
        input.name,
        "--cron",
        input.cron,
        "--timezone",
        input.timezone,
        "--exec",
        "--",
        ...input.command,
      ]);
      const created = parseAutomations(stdout);
      if (created[0]) return created[0];
      throw new FlyAutomationError("FLY_INVALID_RESPONSE", "Fly did not confirm the created automation.");
    },
    async pause(id) {
      await run(["sprites", "automations", "pause", "-o", config.organization, id]);
    },
    async verify(id) {
      const list = await run([
        "sprites",
        "automations",
        "list",
        "-o",
        config.organization,
        config.spriteName,
        "--json",
      ]);
      return parseAutomations(list).some((item) => item.id === id && item.state === "active");
    },
  };
}
