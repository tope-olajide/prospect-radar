import path from "node:path";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  PROSPECT_RADAR_DATA_DIR: z.string().min(1).default("/data/prospect-radar"),
  PROSPECT_RADAR_DURABLE_ROOT: z.string().min(1).default("/data"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

export const runtimeConfig = envSchema.parse(process.env);

export const DEV_SEED_DEFAULTS = {
  username: "owner",
  password: "secret",
} as const;

export const DATABASE_FILE_NAME = "prospect-radar.sqlite";

export function databaseFilePath(durableDataDir: string): string {
  return `${durableDataDir}/${DATABASE_FILE_NAME}`;
}

type PathFlavor = typeof path.posix | typeof path.win32;

function pathFlavor(value: unknown): PathFlavor | null {
  if (typeof value !== "string") return null;
  if (value.startsWith("/")) return path.posix;
  if (path.win32.isAbsolute(value)) return path.win32;
  return null;
}

function isCanonicalAbsolutePath(value: string, flavor: PathFlavor): boolean {
  if (value === "/" || /^[A-Za-z]:[\\/]$/.test(value)) return true;
  if (value.endsWith("/") || value.endsWith("\\")) return false;
  const body = value.replace(/^[A-Za-z]:/, "").replace(/^[\\/]+/, "");
  return body
    .split(/[\\/]/)
    .every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

export function isDurablePath(candidate: string, root = "/data"): boolean {
  const candidateFlavor = pathFlavor(candidate);
  const rootFlavor = pathFlavor(root);
  if (!candidateFlavor || !rootFlavor || candidateFlavor !== rootFlavor) return false;
  if (
    !isCanonicalAbsolutePath(candidate, candidateFlavor) ||
    !isCanonicalAbsolutePath(root, rootFlavor)
  ) {
    return false;
  }
  const relative = candidateFlavor.relative(
    candidateFlavor.normalize(root),
    candidateFlavor.normalize(candidate),
  );
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${candidateFlavor.sep}`) &&
    !candidateFlavor.isAbsolute(relative)
  );
}
export const TRUSTED_PROXY = process.env.TRUSTED_PROXY === "true";
