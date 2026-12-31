import { z } from "zod";

export const TRACK_TYPES = ["career", "client", "project", "growth"] as const;
export type DiscoveryTrackType = (typeof TRACK_TYPES)[number];

const shortText = z.string().trim().max(160);
const stringList = z.array(z.string().trim().min(1).max(100)).max(30).default([]);

const common = {
  location: shortText.optional().default(""),
  workMode: z.enum(["remote", "hybrid", "onsite", "flexible"]).optional().default("flexible"),
  availability: shortText.optional().default(""),
  exclusions: stringList,
};

export const trackPreferencesSchemas = {
  career: z
    .object({
      ...common,
      targetRoles: stringList,
      minCompensation: z.number().min(0).max(1_000_000_000).optional(),
      currency: z.string().trim().max(8).optional().default("USD"),
    })
    .strict(),
  client: z
    .object({
      ...common,
      targetIndustries: stringList,
      customerTypes: stringList,
      services: stringList,
      rateRange: shortText.optional().default(""),
      geography: shortText.optional().default(""),
    })
    .strict(),
  project: z
    .object({
      ...common,
      projectTypes: stringList,
      budgetMin: z.number().min(0).max(1_000_000_000).optional(),
      budgetMax: z.number().min(0).max(1_000_000_000).optional(),
      rate: shortText.optional().default(""),
      capacity: shortText.optional().default(""),
    })
    .strict(),
  growth: z
    .object({
      ...common,
      targetDomains: stringList,
      skills: stringList,
      learningGoals: stringList,
    })
    .strict(),
} as const;

export const scoringWeightsSchema = z
  .object({
    skillFit: z.number().min(0).max(10).optional(),
    goalFit: z.number().min(0).max(10).optional(),
    locationFit: z.number().min(0).max(10).optional(),
    compensationFit: z.number().min(0).max(10).optional(),
    availabilityFit: z.number().min(0).max(10).optional(),
    industryFit: z.number().min(0).max(10).optional(),
    evidenceStrength: z.number().min(0).max(10).optional(),
  })
  .strict();

export const trackWriteSchema = z
  .object({
    active: z.boolean(),
    activationConfirmed: z.boolean().optional().default(false),
    preferences: z.unknown().optional().default({}),
    scoringWeights: scoringWeightsSchema.optional().default({}),
  })
  .strict();

export function parseTrackPreferences(type: DiscoveryTrackType, input: unknown) {
  return trackPreferencesSchemas[type].parse(input ?? {});
}

export function defaultScoringWeights(): Record<string, number> {
  return {
    skillFit: 3,
    goalFit: 3,
    locationFit: 2,
    compensationFit: 2,
    availabilityFit: 1,
    industryFit: 2,
    evidenceStrength: 2,
  };
}
