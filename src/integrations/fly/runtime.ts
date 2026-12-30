import { z } from "zod";
import { isDurablePath } from "@/lib/config";
import { DEFAULT_WORKER_COMMAND, getWorkerEntryPoint } from "@/jobs/worker";

export const DEFAULT_WEB_COMMAND = "next start";

export const flyRuntimeSchema = z
  .object({
    serviceName: z.string().min(1).default("prospect-radar"),
    httpPort: z.coerce.number().int().positive(),
    workerPrivate: z.boolean().default(true),
    durableRoot: z.string().min(1).default("/data"),
    durableDataDir: z.string().min(1),
    publicService: z.boolean().default(false),
    publicServiceAuthRequired: z.boolean().default(true),
    webCommand: z.string().min(1).default(DEFAULT_WEB_COMMAND),
    workerCommand: z.string().min(1).default(DEFAULT_WORKER_COMMAND),
  })
  .refine((value) => isDurablePath(value.durableDataDir, value.durableRoot), {
    message: "Durable data path must be under the configured durable root",
    path: ["durableDataDir"],
  })
  .refine((value) => !value.publicService || value.publicServiceAuthRequired, {
    message: "Public Fly service requires application authentication",
    path: ["publicServiceAuthRequired"],
  })
  .refine((value) => value.workerPrivate, {
    message: "Worker must be private",
    path: ["workerPrivate"],
  });

export type FlyRuntimeConfig = z.infer<typeof flyRuntimeSchema>;

export interface FlyEntryPoint {
  name: "web" | "worker";
  command: string;
  httpPort?: number;
  durableDataDir: string;
}

export function validateFlyRuntime(input: unknown): FlyRuntimeConfig {
  return flyRuntimeSchema.parse(input);
}

export function getFlyEntryPoints(config: FlyRuntimeConfig): FlyEntryPoint[] {
  const workerEntry = getWorkerEntryPoint(config);
  return [
    {
      name: "web",
      command: config.webCommand,
      httpPort: config.httpPort,
      durableDataDir: config.durableDataDir,
    },
    {
      name: "worker",
      command: workerEntry.command,
      durableDataDir: workerEntry.durableDataDir,
    },
  ];
}

export interface FlyRuntimeHealth {
  serviceName: string;
  httpPort: number;
  workerPrivate: boolean;
  publicService: boolean;
  durableDataDir: string;
}

export function getFlyRuntimeHealth(config: FlyRuntimeConfig): FlyRuntimeHealth {
  return {
    serviceName: config.serviceName,
    httpPort: config.httpPort,
    workerPrivate: config.workerPrivate,
    publicService: config.publicService,
    durableDataDir: config.durableDataDir,
  };
}

export function loadFlyRuntimeFromEnv(): FlyRuntimeConfig {
  return validateFlyRuntime({
    serviceName: process.env.FLY_APP_NAME ?? "prospect-radar",
    httpPort: process.env.PORT ?? 3000,
    workerPrivate: process.env.FLY_WORKER_PRIVATE !== "false",
    durableRoot: process.env.PROSPECT_RADAR_DURABLE_ROOT ?? "/data",
    durableDataDir: process.env.PROSPECT_RADAR_DATA_DIR ?? "/data/prospect-radar",
    publicService: process.env.PROSPECT_RADAR_PUBLIC_SERVICE === "true",
    publicServiceAuthRequired: process.env.PROSPECT_RADAR_PUBLIC_SERVICE_AUTH !== "false",
    webCommand: process.env.FLY_WEB_COMMAND ?? DEFAULT_WEB_COMMAND,
    workerCommand: process.env.FLY_WORKER_COMMAND ?? DEFAULT_WORKER_COMMAND,
  });
}
