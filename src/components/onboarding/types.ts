export type FactStatus = "proposed" | "confirmed" | "rejected";

export interface ProfileFact {
  id: string;
  type: string;
  key: string;
  value: unknown;
  sourceType: string;
  evidenceItemId: string | null;
  confidence: number;
  status: FactStatus;
  confirmedAt: string | null;
  checkedAt: string;
}

export interface Profile {
  id: string;
  displayName: string | null;
  headline: string | null;
  location: string | null;
  timezone: string;
  summary: string | null;
  updatedAt: string;
}

export type TrackType = "career" | "client" | "project";

export interface TrackRecord {
  id: string;
  type: TrackType;
  active: boolean;
  preferences: Record<string, unknown>;
  scoringWeights: Record<string, number>;
  searchStrategy: Record<string, unknown>;
  updatedAt: string;
}

export interface OnboardingState {
  currentStep: number;
  completedSteps: number[];
  draft: Record<string, unknown>;
  updatedAt: string | null;
}

export interface ProfileResponse {
  profile: Profile;
  facts: ProfileFact[];
  tracks: TrackRecord[];
}

export interface TrackForm {
  active: boolean;
  location: string;
  workMode: "remote" | "hybrid" | "onsite" | "flexible";
  availability: string;
  exclusions: string;
  targetRoles: string;
  minCompensation: string;
  currency: string;
  targetIndustries: string;
  customerTypes: string;
  services: string;
  rateRange: string;
  geography: string;
  projectTypes: string;
  budgetMin: string;
  budgetMax: string;
  rate: string;
  capacity: string;
}

export function emptyTrackForm(): TrackForm {
  return {
    active: false,
    location: "",
    workMode: "flexible",
    availability: "",
    exclusions: "",
    targetRoles: "",
    minCompensation: "",
    currency: "USD",
    targetIndustries: "",
    customerTypes: "",
    services: "",
    rateRange: "",
    geography: "",
    projectTypes: "",
    budgetMin: "",
    budgetMax: "",
    rate: "",
    capacity: "",
  };
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asList(value: unknown): string {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").join(", ") : "";
}

function asNumberText(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

export function trackFormFromRecord(record?: TrackRecord): TrackForm {
  const form = emptyTrackForm();
  if (!record) return form;
  const p = record.preferences;
  return {
    ...form,
    active: record.active,
    location: asText(p.location),
    workMode:
      p.workMode === "remote" || p.workMode === "hybrid" || p.workMode === "onsite"
        ? p.workMode
        : "flexible",
    availability: asText(p.availability),
    exclusions: asList(p.exclusions),
    targetRoles: asList(p.targetRoles),
    minCompensation: asNumberText(p.minCompensation),
    currency: asText(p.currency) || "USD",
    targetIndustries: asList(p.targetIndustries),
    customerTypes: asList(p.customerTypes),
    services: asList(p.services),
    rateRange: asText(p.rateRange),
    geography: asText(p.geography),
    projectTypes: asList(p.projectTypes),
    budgetMin: asNumberText(p.budgetMin),
    budgetMax: asNumberText(p.budgetMax),
    rate: asText(p.rate),
    capacity: asText(p.capacity),
  };
}

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function trackFormFieldErrors(
  type: TrackType,
  form: TrackForm,
): Partial<Record<keyof TrackForm, string>> {
  const fields: ("minCompensation" | "budgetMin" | "budgetMax")[] =
    type === "career"
      ? ["minCompensation"]
      : type === "project"
        ? ["budgetMin", "budgetMax"]
        : [];
  const errors: Partial<Record<keyof TrackForm, string>> = {};
  for (const field of fields) {
    const value = form[field];
    if (value.trim() && !/^\d+(?:\.\d+)?$/.test(value.trim())) {
      errors[field] = "Use a nonnegative number.";
    }
  }
  if (
    type === "project" &&
    form.budgetMin.trim() &&
    form.budgetMax.trim() &&
    Number(form.budgetMin) > Number(form.budgetMax)
  ) {
    errors.budgetMax = "Maximum budget must be at least the minimum.";
  }
  return errors;
}

export function trackFormToPreferences(type: TrackType, form: TrackForm): Record<string, unknown> {
  const common = {
    location: form.location.trim(),
    workMode: form.workMode,
    availability: form.availability.trim(),
    exclusions: splitList(form.exclusions),
  };
  if (type === "career") {
    return {
      ...common,
      targetRoles: splitList(form.targetRoles),
      ...(optionalNumber(form.minCompensation) !== undefined
        ? { minCompensation: optionalNumber(form.minCompensation) }
        : {}),
      currency: form.currency.trim() || "USD",
    };
  }
  if (type === "client") {
    return {
      ...common,
      targetIndustries: splitList(form.targetIndustries),
      customerTypes: splitList(form.customerTypes),
      services: splitList(form.services),
      rateRange: form.rateRange.trim(),
      geography: form.geography.trim(),
    };
  }
  return {
    ...common,
    projectTypes: splitList(form.projectTypes),
    ...(optionalNumber(form.budgetMin) !== undefined ? { budgetMin: optionalNumber(form.budgetMin) } : {}),
    ...(optionalNumber(form.budgetMax) !== undefined ? { budgetMax: optionalNumber(form.budgetMax) } : {}),
    rate: form.rate.trim(),
    capacity: form.capacity.trim(),
  };
}
