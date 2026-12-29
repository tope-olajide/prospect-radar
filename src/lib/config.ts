import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  PROSPECT_RADAR_DATA_DIR: z.string().min(1).default("/data/prospect-radar"),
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

export function isDurablePath(path: string): boolean {
  if (typeof path !== "string" || !path.startsWith("/data/")) {
    return false;
  }
  const segments = path.slice("/data/".length).split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
export const TRUSTED_PROXY = process.env.TRUSTED_PROXY === "true";
