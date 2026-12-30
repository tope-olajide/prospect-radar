import type Database from "better-sqlite3";

export type MandatoryStatus = "pass" | "fail" | "unknown";

export interface WeightedDimension {
  name: string;
  weight: number;
  score: number | null;
  mandatory?: boolean;
  mandatoryStatus?: MandatoryStatus;
  explanation?: string;
  evidence?: string[];
}

export interface QualificationThresholds {
  highScore?: number;
  highCoverage?: number;
  reviewScore?: number;
}

export interface QualifiedDimension {
  name: string;
  weight: number;
  score: number | null;
  weightedContribution: number | null;
  mandatory: boolean;
  mandatoryStatus: MandatoryStatus | null;
  explanation: string;
  evidence: string[];
}

export interface QualificationResult {
  score: number;
  coverage: number;
  unknowns: string[];
  priority: "High" | "Review" | "Low" | "Disqualified";
  disqualified: boolean;
  explanation: string;
  nextAction: string;
  dimensions: QualifiedDimension[];
}

export function validateWeights(weights: Record<string, number>): string[] {
  const errors: string[] = [];
  for (const [name, weight] of Object.entries(weights)) {
    if (!Number.isFinite(weight) || weight < 0) errors.push(`${name} has an invalid weight`);
    else if (weight > 1) errors.push(`${name} weight must not exceed 1`);
  }
  const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  if (Object.values(weights).some((weight) => weight > 0) && Math.abs(total - 1) > 0.001) {
    errors.push("Weights must add up to 1");
  }
  return errors;
}

function clampScore(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}

export function calculateTrackScore(
  dimensions: WeightedDimension[],
  thresholds: QualificationThresholds = {},
): QualificationResult {
  const highScore = thresholds.highScore ?? 75;
  const highCoverage = thresholds.highCoverage ?? 0.8;
  const reviewScore = thresholds.reviewScore ?? 50;
  if (
    !Number.isFinite(highScore) ||
    !Number.isFinite(highCoverage) ||
    !Number.isFinite(reviewScore) ||
    highScore < 0 ||
    highScore > 100 ||
    highCoverage < 0 ||
    highCoverage > 1 ||
    reviewScore < 0 ||
    reviewScore > 100
  ) {
    throw new Error("Qualification thresholds are invalid");
  }
  if (dimensions.some((dimension) => !Number.isFinite(dimension.weight) || dimension.weight < 0)) {
    throw new Error("Qualification weights must be non-negative numbers");
  }
  const totalWeight = dimensions.reduce((sum, dimension) => sum + dimension.weight, 0);
  let knownWeight = 0;
  let weighted = 0;
  const unknowns: string[] = [];
  let failedMandatory: string[] = [];
  let unknownMandatory: string[] = [];
  const qualified: QualifiedDimension[] = [];
  for (const dimension of dimensions) {
    const score = clampScore(dimension.score);
    if (score === null) unknowns.push(dimension.name);
    else {
      knownWeight += dimension.weight;
      weighted += dimension.weight * score;
    }
    const status = dimension.mandatoryStatus ?? null;
    if (dimension.mandatory && status === "fail") failedMandatory.push(dimension.name);
    if (dimension.mandatory && status === "unknown") unknownMandatory.push(dimension.name);
    qualified.push({
      name: dimension.name,
      weight: dimension.weight,
      score,
      weightedContribution: score === null ? null : score * dimension.weight,
      mandatory: Boolean(dimension.mandatory),
      mandatoryStatus: status,
      explanation:
        dimension.explanation ??
        (score === null ? "No source-backed value is available." : `Evidence supports a score of ${Math.round(score * 100)}%.`),
      evidence: dimension.evidence ?? [],
    });
  }
  const score = totalWeight > 0 ? Math.round((weighted / totalWeight) * 1000) / 10 : 0;
  const coverage = totalWeight > 0 ? knownWeight / totalWeight : 0;
  const disqualified = failedMandatory.length > 0;
  let priority: QualificationResult["priority"];
  if (disqualified) priority = "Disqualified";
  else if (unknownMandatory.length > 0) priority = "Review";
  else if (score >= highScore && coverage >= highCoverage) priority = "High";
  else if (score >= reviewScore) priority = "Review";
  else priority = "Low";

  const parts = [
    `Score ${Math.round(score)} out of 100 with ${Math.round(coverage * 100)}% evidence coverage.`,
  ];
  if (failedMandatory.length > 0) parts.push(`Mandatory requirement not met: ${failedMandatory.join(", ")}.`);
  else if (unknownMandatory.length > 0) parts.push(`Mandatory requirement not verified: ${unknownMandatory.join(", ")}.`);
  if (unknowns.length > 0) parts.push(`Unknown: ${unknowns.join(", ")}.`);
  parts.push(`Priority: ${priority}.`);
  const nextAction =
    priority === "High"
      ? "Open the source and tailor an application."
      : priority === "Review"
        ? "Resolve the unknown or missing requirement before applying."
        : priority === "Disqualified"
          ? "Skip unless the mandatory requirement changes."
          : "Keep for later or dismiss.";
  return {
    score,
    coverage,
    unknowns,
    priority,
    disqualified,
    explanation: parts.join(" "),
    nextAction,
    dimensions: qualified,
  };
}

export interface CareerAssessmentInput {
  title: string;
  description: string;
  location: string | null;
  workMode: string | null;
  availability: "open" | "closed" | "unknown";
  compensation?: unknown;
  publishedAt: string | null;
  preferences: Record<string, unknown>;
  weights?: Record<string, number>;
  corrections?: Record<string, number | null>;
  now?: Date;
}

function values(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return [];
}

function hasTerms(text: string, terms: string[]): number {
  if (terms.length === 0) return 0;
  const lower = text.toLowerCase();
  return terms.filter((term) => lower.includes(term.toLowerCase())).length;
}

function compensationNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^0-9.]/g, ""));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["minimum", "min", "amount", "value", "maximum"]) {
      const parsed = compensationNumber(record[key]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function detectWorkMode(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("remote")) return "remote";
  if (lower.includes("hybrid")) return "hybrid";
  if (lower.includes("on-site") || lower.includes("onsite")) return "onsite";
  return null;
}

export function assessCareerOpportunity(input: CareerAssessmentInput): QualificationResult {
  const now = input.now ?? new Date();
  const preferences = input.preferences;
  const text = `${input.title} ${input.description} ${input.location ?? ""}`;
  const skills = [...values(preferences.skills), ...values(preferences.keywords)];
  const roles = [...values(preferences.roles), ...values(preferences.titles)];
  const locations = values(preferences.locations ?? preferences.location);
  const seniority = values(preferences.seniority);
  const preferredModes = values(preferences.workModes ?? preferences.workMode).map((mode) => mode.toLowerCase());
  const candidateMode = (input.workMode ?? detectWorkMode(text))?.toLowerCase() ?? null;
  const maximumAgeDays =
    typeof preferences.maxAgeDays === "number" && Number.isFinite(preferences.maxAgeDays)
      ? preferences.maxAgeDays
      : null;
  const minimumCompensation = compensationNumber(preferences.minimumCompensation ?? preferences.minCompensation);

  const skillHits = hasTerms(text, skills);
  const roleHits = hasTerms(input.title, roles);
  const locationHits = hasTerms(`${input.location ?? ""} ${text}`, locations);
  const seniorityHits = hasTerms(text, seniority);
  const compensation = compensationNumber(input.compensation);
  const ageDays = input.publishedAt
    ? Math.max(0, (now.getTime() - Date.parse(input.publishedAt)) / 86_400_000)
    : null;

  const dimensions: WeightedDimension[] = [
    {
      name: "skills",
      weight: 0.25,
      score: skills.length > 0 ? skillHits / skills.length : null,
      explanation:
        skills.length > 0
          ? `${skillHits} of ${skills.length} owner-listed skills appear in the source.`
          : "No owner-listed skills are available.",
      evidence: skills,
    },
    {
      name: "role",
      weight: 0.2,
      score: roles.length > 0 ? roleHits / roles.length : null,
      explanation:
        roles.length > 0
          ? `${roleHits} of ${roles.length} preferred role terms appear in the title.`
          : "No preferred role terms are saved.",
      evidence: roles,
    },
    {
      name: "location",
      weight: 0.15,
      score: locations.length > 0 && input.location ? (locationHits > 0 ? 1 : 0) : null,
      explanation:
        locations.length === 0
          ? "No location preference is saved."
          : input.location
            ? locationHits > 0
              ? "The source location matches a preference."
              : "The source location does not match a preference."
            : "The source does not state a location.",
      evidence: locations,
    },
    {
      name: "workMode",
      weight: 0.1,
      score: preferredModes.length > 0 && candidateMode ? (preferredModes.includes(candidateMode) ? 1 : 0) : null,
      mandatory: preferredModes.length > 0,
      mandatoryStatus:
        preferredModes.length === 0
          ? undefined
          : !candidateMode
            ? "unknown"
            : preferredModes.includes(candidateMode)
              ? "pass"
              : "fail",
      explanation:
        preferredModes.length === 0
          ? "No work-mode preference is saved."
          : !candidateMode
            ? "The source does not state a work mode."
            : `Source work mode is ${candidateMode}.`,
      evidence: preferredModes,
    },
    {
      name: "seniority",
      weight: 0.1,
      score: seniority.length > 0 ? (seniorityHits > 0 ? 1 : 0) : null,
      explanation:
        seniority.length > 0
          ? seniorityHits > 0
            ? "The source mentions the owner's seniority."
            : "The source does not mention the owner's seniority."
          : "No seniority preference is saved.",
      evidence: seniority,
    },
    {
      name: "compensation",
      weight: 0.1,
      score:
        minimumCompensation !== null && compensation !== null
          ? compensation >= minimumCompensation
            ? 1
            : 0
          : null,
      explanation:
        minimumCompensation === null
          ? "No minimum compensation is saved."
          : compensation === null
            ? "The source does not provide structured compensation."
            : compensation >= minimumCompensation
              ? "The source meets the minimum compensation."
              : "The source is below the minimum compensation.",
    },
    {
      name: "freshness",
      weight: 0.1,
      score:
        maximumAgeDays !== null && ageDays !== null && maximumAgeDays > 0
          ? Math.max(0, 1 - ageDays / maximumAgeDays)
          : null,
      explanation:
        maximumAgeDays === null
          ? "No maximum listing age is saved."
          : ageDays === null
            ? "The source does not state a publication date."
            : `${Math.round(ageDays)} days since the source was published.`,
    },
  ];

  const configuredWeights = input.weights ?? {};
  for (const dimension of dimensions) {
    const weight = configuredWeights[dimension.name];
    if (typeof weight === "number" && Number.isFinite(weight) && weight >= 0) dimension.weight = weight;
    if (input.corrections && dimension.name in input.corrections) {
      const correction = input.corrections[dimension.name];
      dimension.score = correction === null ? null : clampScore(correction);
      dimension.explanation = `Owner-corrected assessment: ${dimension.explanation}`;
    }
  }
  const eligibility: WeightedDimension[] = [
    {
      name: "availability",
      weight: 0,
      score: null,
      mandatory: true,
      mandatoryStatus:
        input.availability === "closed" ? "fail" : input.availability === "open" ? "pass" : "unknown",
      explanation:
        input.availability === "closed"
          ? "The source says this listing is closed."
          : input.availability === "open"
            ? "The source currently lists this opportunity as open."
            : "The source does not confirm current availability.",
    },
  ];
  return calculateTrackScore([...eligibility, ...dimensions]);
}

function applyTrackOverrides(
  dimensions: WeightedDimension[],
  weights: Record<string, number> | undefined,
  corrections: Record<string, number | null> | undefined,
): WeightedDimension[] {
  for (const dimension of dimensions) {
    const weight = weights?.[dimension.name];
    if (typeof weight === "number" && Number.isFinite(weight) && weight >= 0) dimension.weight = weight;
    if (corrections && dimension.name in corrections) {
      const correction = corrections[dimension.name];
      dimension.score = correction === null ? null : clampScore(correction);
      dimension.explanation = `Owner-corrected assessment: ${dimension.explanation}`;
    }
  }
  return dimensions;
}

function freshnessDimension(
  publishedAt: string | null,
  maximumAgeDays: number | null,
  now: Date,
): WeightedDimension {
  const ageDays = publishedAt
    ? Math.max(0, (now.getTime() - Date.parse(publishedAt)) / 86_400_000)
    : null;
  return {
    name: "freshness",
    weight: 0.1,
    score:
      maximumAgeDays !== null && ageDays !== null && maximumAgeDays > 0
        ? Math.max(0, 1 - ageDays / maximumAgeDays)
        : null,
    explanation:
      maximumAgeDays === null
        ? "No maximum listing age is saved."
        : ageDays === null
          ? "The source does not state a publication date."
          : `${Math.round(ageDays)} days since the source was published.`,
  };
}

export interface ClientAssessmentInput {
  title: string;
  description: string;
  excerpt?: string;
  organization?: string | null;
  location: string | null;
  availability: "open" | "closed" | "unknown";
  signalKind?: "direct_request" | "inferred_need" | null;
  contact?: unknown;
  publishedAt: string | null;
  preferences: Record<string, unknown>;
  weights?: Record<string, number>;
  corrections?: Record<string, number | null>;
  now?: Date;
}

export function assessClientOpportunity(input: ClientAssessmentInput): QualificationResult {
  const now = input.now ?? new Date();
  const preferences = input.preferences;
  const text = `${input.title} ${input.description} ${input.excerpt ?? ""} ${input.organization ?? ""}`;
  const industries = [...values(preferences.targetIndustries), ...values(preferences.customerTypes)];
  const services = values(preferences.services);
  const portfolio = [...values(preferences.skills), ...values(preferences.portfolio)];
  const geography = values(preferences.geography ?? preferences.location);
  const maximumAgeDays =
    typeof preferences.maxAgeDays === "number" && Number.isFinite(preferences.maxAgeDays)
      ? preferences.maxAgeDays
      : null;
  const dimensions: WeightedDimension[] = [
    {
      name: "idealCustomerFit",
      weight: 0.2,
      score: industries.length > 0 ? hasTerms(text, industries) / industries.length : null,
      explanation:
        industries.length > 0
          ? `${hasTerms(text, industries)} of ${industries.length} target industry or customer terms appear in the source.`
          : "No target industries or customer types are saved.",
    },
    {
      name: "signalStrength",
      weight: 0.15,
      score:
        input.signalKind === "direct_request" ? 1 : input.signalKind === "inferred_need" ? 0.5 : null,
      explanation:
        input.signalKind === "direct_request"
          ? "The source publishes a direct request."
          : input.signalKind === "inferred_need"
            ? "Potential fit only: the need is inferred from the published context."
            : "No business signal is available.",
    },
    {
      name: "serviceRelevance",
      weight: 0.2,
      score: services.length > 0 ? hasTerms(text, services) / services.length : null,
      explanation:
        services.length > 0
          ? `${hasTerms(text, services)} of ${services.length} saved services appear in the source.`
          : "No services are saved.",
    },
    {
      name: "portfolioRelevance",
      weight: 0.1,
      score: portfolio.length > 0 ? hasTerms(text, portfolio) / portfolio.length : null,
      explanation:
        portfolio.length > 0
          ? `${hasTerms(text, portfolio)} of ${portfolio.length} portfolio terms appear in the source.`
          : "No portfolio or skill evidence is saved.",
    },
    {
      name: "contactRoute",
      weight: 0.1,
      score: input.contact ? 1 : 0,
      explanation: input.contact
        ? "A relevant contact is publicly listed with its source."
        : "Contact unknown: no relevant public contact is listed.",
    },
    {
      name: "timing",
      weight: 0.05,
      score: input.availability === "open" ? 1 : input.availability === "closed" ? 0 : null,
      explanation:
        input.availability === "open"
          ? "The source currently publishes an active request."
          : input.availability === "closed"
            ? "The source says the request is closed."
            : "The source does not confirm timing.",
    },
    {
      name: "geography",
      weight: 0.05,
      score: geography.length > 0 && input.location ? (hasTerms(input.location, geography) > 0 ? 1 : 0) : null,
      explanation:
        geography.length === 0
          ? "No geography preference is saved."
          : input.location
            ? "The source location is compared with saved geography."
            : "The source does not state a location.",
    },
    {
      name: "capacity",
      weight: 0.05,
      score: null,
      explanation: "Capacity is not stated by this client signal.",
    },
    freshnessDimension(input.publishedAt, maximumAgeDays, now),
  ];
  applyTrackOverrides(dimensions, input.weights, input.corrections);
  const eligibility: WeightedDimension[] = [
    {
      name: "availability",
      weight: 0,
      score: null,
      mandatory: true,
      mandatoryStatus:
        input.availability === "closed" ? "fail" : input.availability === "open" ? "pass" : "unknown",
      explanation:
        input.availability === "closed"
          ? "The source says this signal is closed."
          : input.availability === "open"
            ? "The source currently publishes this request."
            : "The source does not confirm current availability.",
    },
  ];
  return calculateTrackScore([...eligibility, ...dimensions]);
}

export interface ProjectAssessmentInput {
  title: string;
  description: string;
  location: string | null;
  availability: "open" | "closed" | "unknown";
  compensation?: unknown;
  publishedAt: string | null;
  deadlineAt?: string | null;
  eligibility?: unknown;
  deliverables?: string[];
  preferences: Record<string, unknown>;
  weights?: Record<string, number>;
  corrections?: Record<string, number | null>;
  now?: Date;
}

export function assessProjectOpportunity(input: ProjectAssessmentInput): QualificationResult {
  const now = input.now ?? new Date();
  const preferences = input.preferences;
  const text = `${input.title} ${input.description}`;
  const skills = [...values(preferences.skills), ...values(preferences.projectTypes), ...values(preferences.keywords)];
  const budget = compensationNumber(input.compensation);
  const budgetMin = compensationNumber(preferences.budgetMin);
  const budgetMax = compensationNumber(preferences.budgetMax);
  const maximumAgeDays =
    typeof preferences.maxAgeDays === "number" && Number.isFinite(preferences.maxAgeDays)
      ? preferences.maxAgeDays
      : null;
  const eligibilityText =
    typeof input.eligibility === "string"
      ? input.eligibility
      : input.eligibility && typeof input.eligibility === "object"
        ? JSON.stringify(input.eligibility)
        : "";
  const deliverables = input.deliverables ?? [];
  const deliverableHits = deliverables.filter((item) => text.toLowerCase().includes(item.toLowerCase())).length;
  const deadline = input.deadlineAt ? Date.parse(input.deadlineAt) : Number.NaN;
  const deadlineKnown = Number.isFinite(deadline);
  const dimensions: WeightedDimension[] = [
    {
      name: "skillFit",
      weight: 0.2,
      score: skills.length > 0 ? hasTerms(text, skills) / skills.length : null,
      explanation:
        skills.length > 0
          ? `${hasTerms(text, skills)} of ${skills.length} saved project or skill terms appear.`
          : "No project skills or types are saved.",
    },
    {
      name: "deliverables",
      weight: 0.15,
      score: deliverables.length > 0 ? deliverableHits / deliverables.length : null,
      explanation:
        deliverables.length > 0
          ? `${deliverableHits} of ${deliverables.length} published deliverables are explicit in the source.`
          : "The source does not publish a structured deliverable list.",
    },
    {
      name: "commercialFit",
      weight: 0.15,
      score:
        budget !== null && (budgetMin !== null || budgetMax !== null)
          ? (budgetMin === null || budget >= budgetMin) && (budgetMax === null || budget <= budgetMax)
            ? 1
            : 0
          : null,
      explanation:
        budget === null
          ? "No source-backed budget is available."
          : budgetMin === null && budgetMax === null
            ? "No budget preference is saved."
            : "The published budget is compared with the saved range.",
    },
    {
      name: "deadlineAndCapacity",
      weight: 0.15,
      score: deadlineKnown && input.availability !== "closed" ? (deadline > now.getTime() ? 1 : 0) : null,
      explanation: deadlineKnown
        ? deadline > now.getTime()
          ? "The submission deadline is still open."
          : "The submission deadline has passed."
        : "No submission deadline is published.",
    },
    {
      name: "eligibility",
      weight: 0.15,
      score: eligibilityText ? (/\b(not eligible|ineligible)\b/i.test(eligibilityText) ? 0 : 1) : null,
      explanation: eligibilityText
        ? "Published eligibility terms are present in the source."
        : "The source does not publish eligibility terms.",
    },
    {
      name: "evidenceStrength",
      weight: 0.1,
      score: input.description.trim() ? 1 : null,
      explanation: input.description.trim()
        ? "The opportunity includes an original source description."
        : "No original source description is available.",
    },
    freshnessDimension(input.publishedAt, maximumAgeDays, now),
  ];
  applyTrackOverrides(dimensions, input.weights, input.corrections);
  const eligibility: WeightedDimension[] = [
    {
      name: "availability",
      weight: 0,
      score: null,
      mandatory: true,
      mandatoryStatus:
        input.availability === "closed" ? "fail" : input.availability === "open" ? "pass" : "unknown",
      explanation:
        input.availability === "closed"
          ? "The source says this project is closed."
          : input.availability === "open"
            ? "The source currently publishes this project."
            : "The source does not confirm current availability.",
    },
  ];
  return calculateTrackScore([...eligibility, ...dimensions]);
}

export function recalculateCareerAssessments(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    trackId: string;
    preferences: Record<string, unknown>;
    weights?: Record<string, number>;
    now?: Date;
  },
): number {
  const rows = sqlite
    .prepare(
      `SELECT id, title, description, location, work_mode, availability, compensation_json, published_at
       FROM opportunities WHERE workspace_id = ? AND type = 'career'`,
    )
    .all(input.workspaceId) as Array<{
    id: string;
    title: string;
    description: string | null;
    location: string | null;
    work_mode: string | null;
    availability: "open" | "closed" | "unknown";
    compensation_json: string | null;
    published_at: string | null;
  }>;
  let count = 0;
  for (const row of rows) {
    let compensation: unknown = null;
    try {
      compensation = row.compensation_json ? JSON.parse(row.compensation_json) : null;
    } catch {
      compensation = null;
    }
    const result = assessCareerOpportunity({
      title: row.title,
      description: row.description ?? "",
      location: row.location,
      workMode: row.work_mode,
      availability: row.availability,
      compensation,
      publishedAt: row.published_at,
      preferences: input.preferences,
      weights: input.weights,
      now: input.now,
    });
    persistAssessment(sqlite, {
      workspaceId: input.workspaceId,
      opportunityId: row.id,
      trackId: input.trackId,
      result,
    });
    count += 1;
  }
  return count;
}

export function persistAssessment(
  sqlite: Database.Database,
  input: { workspaceId: string; opportunityId: string; trackId: string; result: QualificationResult },
): void {
  const now = new Date().toISOString();
  const existing = sqlite
    .prepare(
      `SELECT id FROM opportunities WHERE id = ? AND workspace_id = ?`,
    )
    .get(input.opportunityId, input.workspaceId);
  if (!existing) throw new Error("Opportunity not found");
  sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO opportunity_tracks (opportunity_id, track_id, workspace_id, assessment_json, score, priority, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(opportunity_id, track_id) DO UPDATE SET
           assessment_json = excluded.assessment_json, score = excluded.score,
           priority = excluded.priority, updated_at = excluded.updated_at`,
      )
      .run(
        input.opportunityId,
        input.trackId,
        input.workspaceId,
        JSON.stringify(input.result),
        input.result.score,
        input.result.priority,
        now,
      );
    sqlite
      .prepare(
        `UPDATE opportunities SET score = ?, explanation = ?, score_json = ?, priority = ?,
           classification = ?, next_action = ?, updated_at = ?, version = version + 1
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(
        input.result.score,
        input.result.explanation,
        JSON.stringify(input.result),
        input.result.priority,
        input.result.priority,
        input.result.nextAction,
        now,
        input.opportunityId,
        input.workspaceId,
      );
  })();
}
