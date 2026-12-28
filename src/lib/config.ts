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

export function isDurablePath(path: string): boolean {
  return path.startsWith("/data/");
}
