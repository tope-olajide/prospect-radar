import { z } from "zod";

export const flyRuntimeSchema = z
  .object({
    serviceName: z.string().min(1).default("prospect-radar"),
    httpPort: z.coerce.number().int().positive(),
    workerPrivate: z.boolean().default(true),
    durableDataDir: z.string().startsWith("/data/"),
    publicService: z.boolean().default(false),
    publicServiceAuthRequired: z.boolean().default(true),
  })
  .refine((value) => !value.publicService || value.publicServiceAuthRequired, {
    message: "Public Fly service requires application authentication",
    path: ["publicServiceAuthRequired"],
  });

export type FlyRuntimeConfig = z.infer<typeof flyRuntimeSchema>;

export function validateFlyRuntime(input: unknown): FlyRuntimeConfig {
  return flyRuntimeSchema.parse(input);
}

export function loadFlyRuntimeFromEnv(): FlyRuntimeConfig {
  return validateFlyRuntime({
    serviceName: process.env.FLY_APP_NAME ?? "prospect-radar",
    httpPort: process.env.PORT ?? 3000,
    workerPrivate: true,
    durableDataDir: process.env.PROSPECT_RADAR_DATA_DIR ?? "/data/prospect-radar",
    publicService: process.env.PROSPECT_RADAR_PUBLIC_SERVICE === "true",
    publicServiceAuthRequired: process.env.PROSPECT_RADAR_PUBLIC_SERVICE_AUTH !== "false",
  });
}
