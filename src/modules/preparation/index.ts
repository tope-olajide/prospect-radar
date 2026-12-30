import crypto from "node:crypto";
import type Database from "better-sqlite3";

export type TrackType = "career" | "client" | "project";

export type DocumentType =
  | "resume"
  | "cover_letter"
  | "application_answers"
  | "company_brief"
  | "outreach"
  | "discovery_questions"
  | "follow_up"
  | "proposal";

export interface PacketClaim {
  factId: string;
  label: string;
  value: string;
  factType: string;
  evidenceItemId: string;
  evidenceFileId: string;
  boxFileId: string;
  boxVersion: string;
  sourceLocation: unknown;
  reason: string;
  matchedRequirement: string | null;
  score: number;
}

export interface PacketGap {
  requirement: string;
  reason: string;
}

export interface EvidencePacket {
  id: string;
  workspaceId: string;
  opportunityId: string;
  version: number;
  documentTypes: DocumentType[];
  claims: PacketClaim[];
  gaps: PacketGap[];
  requirements: string[];
  reason: string;
  originPacketId: string | null;
  createdAt: string;
  updatedAt: string;
}

export class PreparationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "PreparationError";
  }
}

export function documentTypesForTrack(trackType: TrackType): DocumentType[] {
  if (trackType === "client") return ["company_brief", "outreach", "discovery_questions", "follow_up", "proposal"];
  if (trackType === "project") return ["proposal"];
  return ["resume", "cover_letter", "application_answers"];
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function normalizeTokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9+#. ]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "your", "you", "are", "our", "will",
  "have", "has", "into", "about", "over", "their", "they", "them", "role", "work", "job",
]);

function stringValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => stringValue(item)).filter(Boolean).join("; ");
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}: ${stringValue(item)}`)
      .join("; ");
  }
  return value === null || value === undefined ? "" : String(value);
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function opportunityConstraintGaps(row: Record<string, unknown>): PacketGap[] {
  const gaps: PacketGap[] = [];
  const deadline = stringValue(row.deadline_at).trim();
  if (deadline && Number.isFinite(Date.parse(deadline)) && Date.parse(deadline) < Date.now()) {
    gaps.push({
      requirement: "Published deadline",
      reason: "The published deadline has passed. Confirm whether this opportunity is still open before preparing or submitting.",
    });
  }
  if (row.type === "project") {
    const deliverables = parseJson<unknown[]>(row.deliverables_json, []);
    if (deliverables.length === 0) {
      gaps.push({
        requirement: "Published scope",
        reason: "No deliverables were published. Ask the client to clarify scope before committing to an approach or estimate.",
      });
    }
    if (!stringValue(row.submission_rules).trim()) {
      gaps.push({
        requirement: "Submission rules",
        reason: "No submission rules were published. Confirm how and when the proposal must be submitted.",
      });
    }
  }
  return gaps;
}

function requirementsForOpportunity(row: Record<string, unknown>): string[] {
  const requirements: string[] = [];
  const title = stringValue(row.title).trim();
  if (title) requirements.push(`Role or engagement: ${title}`);
  for (const item of parseJson<unknown[]>(row.deliverables_json, [])) {
    const text = stringValue(item).trim();
    if (text) requirements.push(`Published deliverable: ${text}`);
  }
  const eligibility = recordValue(parseJson<unknown>(row.eligibility_json, {}));
  for (const key of ["requirements", "skills", "mustHave"]) {
    const value = eligibility[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = stringValue(item).trim();
        if (text) requirements.push(`Eligibility: ${text}`);
      }
    }
  }
  if (row.type === "client") requirements.push("Confirmed service terms or rates");
  if (row.type === "project") requirements.push("Confirmed rates or budget");
  if (requirements.length === 0) requirements.push("Relevant confirmed evidence");
  return [...new Set(requirements)];
}

interface CandidateClaim extends PacketClaim {
  tokens: Set<string>;
}

function listCandidateClaims(
  sqlite: Database.Database,
  workspaceId: string,
): CandidateClaim[] {
  const rows = sqlite
    .prepare(
      `SELECT f.id AS fact_id, f.type AS fact_type, f.key, f.value_json, f.checked_at,
              fe.evidence_item_id, fe.evidence_file_id, fe.box_version, fe.source_location_json,
              ef.box_file_id, ef.name AS file_name, ei.text
       FROM profiles p
       JOIN profile_facts f ON f.profile_id = p.id
       JOIN fact_evidence fe ON fe.profile_fact_id = f.id AND fe.relationship = 'supports'
       JOIN evidence_items ei ON ei.id = fe.evidence_item_id AND ei.status = 'active'
       JOIN evidence_files ef ON ef.id = fe.evidence_file_id AND ef.status = 'indexed'
       WHERE p.workspace_id = ? AND f.status = 'confirmed' AND fe.workspace_id = ?
       ORDER BY f.checked_at DESC, f.rowid DESC, fe.created_at DESC`,
    )
    .all(workspaceId, workspaceId) as Array<Record<string, unknown>>;
  const seen = new StructuredCloneMap();
  for (const row of rows) {
    const factId = String(row.fact_id);
    if (seen.has(factId)) continue;
    const label = `${String(row.key).replace(/[_-]+/g, " ")}: ${stringValue(parseJson(row.value_json, row.value_json))}`;
    const claim: CandidateClaim = {
      factId,
      label,
      value: stringValue(parseJson(row.value_json, row.value_json)),
      factType: String(row.fact_type),
      evidenceItemId: String(row.evidence_item_id),
      evidenceFileId: String(row.evidence_file_id),
      boxFileId: String(row.box_file_id),
      boxVersion: String(row.box_version),
      sourceLocation: parseJson(row.source_location_json, null),
      reason: "",
      matchedRequirement: null,
      score: 0,
      tokens: normalizeTokens(`${label} ${String(row.file_name ?? "")} ${String(row.text ?? "")}`),
    };
    seen.set(factId, claim);
  }
  return [...seen.values()];
}

class StructuredCloneMap {
  private readonly entries = new Map<string, CandidateClaim>();
  has(key: string): boolean {
    return this.entries.has(key);
  }
  set(key: string, value: CandidateClaim): void {
    this.entries.set(key, value);
  }
  values(): CandidateClaim[] {
    return [...this.entries.values()];
  }
}

function matchClaims(
  candidates: CandidateClaim[],
  requirements: string[],
): { claims: PacketClaim[]; gaps: PacketGap[] } {
  const chosen = new Map<string, PacketClaim>();
  const gaps: PacketGap[] = [];
  for (const requirement of requirements) {
    const requirementTokens = normalizeTokens(requirement);
    let best: { candidate: CandidateClaim; score: number } | null = null;
    for (const candidate of candidates) {
      let score = 0;
      for (const token of requirementTokens) {
        if (candidate.tokens.has(token)) score += 1;
      }
      if (score > 0 && (!best || score > best.score)) best = { candidate, score };
    }
    if (!best) {
      gaps.push({
        requirement,
        reason: "No confirmed, active Box evidence matched this requirement.",
      });
      continue;
    }
    const existing = chosen.get(best.candidate.factId);
    if (existing) {
      existing.score += best.score;
      if (!existing.matchedRequirement) existing.matchedRequirement = requirement;
      continue;
    }
    chosen.set(best.candidate.factId, {
      factId: best.candidate.factId,
      label: best.candidate.label,
      value: best.candidate.value,
      factType: best.candidate.factType,
      evidenceItemId: best.candidate.evidenceItemId,
      evidenceFileId: best.candidate.evidenceFileId,
      boxFileId: best.candidate.boxFileId,
      boxVersion: best.candidate.boxVersion,
      sourceLocation: best.candidate.sourceLocation,
      reason: `Matched requirement: ${requirement}`,
      matchedRequirement: requirement,
      score: best.score,
    });
  }
  return { claims: [...chosen.values()], gaps };
}

function rowToPacket(row: Record<string, unknown>): EvidencePacket {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    opportunityId: String(row.opportunity_id),
    version: Number(row.version ?? 1),
    documentTypes: parseJson<DocumentType[]>(row.document_types_json, []),
    claims: parseJson<PacketClaim[]>(row.selections_json, []),
    gaps: parseJson<PacketGap[]>(row.gaps_json, []),
    requirements: parseJson<string[]>(row.requirements_json, []),
    reason: String(row.reason ?? ""),
    originPacketId: typeof row.created_from_packet_id === "string" ? row.created_from_packet_id : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
  };
}

export function getPacket(
  sqlite: Database.Database,
  workspaceId: string,
  packetId: string,
): EvidencePacket | null {
  const row = sqlite
    .prepare("SELECT * FROM packets WHERE id = ? AND workspace_id = ?")
    .get(packetId, workspaceId) as Record<string, unknown> | undefined;
  return row ? rowToPacket(row) : null;
}

export function listPackets(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): EvidencePacket[] {
  return (
    sqlite
      .prepare(
        `SELECT * FROM packets WHERE workspace_id = ? AND opportunity_id = ?
         ORDER BY version DESC, created_at DESC`,
      )
      .all(workspaceId, opportunityId) as Array<Record<string, unknown>>
  ).map(rowToPacket);
}

function assertOpportunity(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): Record<string, unknown> {
  const opportunity = sqlite
    .prepare("SELECT * FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(opportunityId, workspaceId) as Record<string, unknown> | undefined;
  if (!opportunity) {
    throw new PreparationError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  return opportunity;
}

function validateDocumentTypes(trackType: TrackType, requested: unknown): DocumentType[] {
  const allowed = new Set(documentTypesForTrack(trackType));
  if (requested === undefined) return [...allowed];
  if (!Array.isArray(requested) || requested.length === 0) {
    throw new PreparationError("INVALID_DOCUMENT_TYPES", "Choose at least one supported document type.");
  }
  const clean = [...new Set(requested)];
  for (const item of clean) {
    if (typeof item !== "string" || !allowed.has(item as DocumentType)) {
      throw new PreparationError(
        "INVALID_DOCUMENT_TYPES",
        `That document type is not available for this track. Supported types: ${[...allowed].join(", ")}.`,
      );
    }
  }
  return clean as DocumentType[];
}

function selectOwnerClaims(
  candidates: CandidateClaim[],
  selectedEvidenceIds: unknown,
  requirements: string[],
): PacketClaim[] {
  if (selectedEvidenceIds === undefined) return [];
  if (!Array.isArray(selectedEvidenceIds) || selectedEvidenceIds.some((id) => typeof id !== "string")) {
    throw new PreparationError("INVALID_EVIDENCE_SELECTION", "Evidence selections must be a list of evidence IDs.");
  }
  const ids = [...new Set(selectedEvidenceIds as string[])];
  if (ids.length === 0) return [];
  const byId = new Map<string, CandidateClaim>();
  for (const candidate of candidates) {
    byId.set(candidate.factId, candidate);
    byId.set(candidate.evidenceItemId, candidate);
    byId.set(candidate.evidenceFileId, candidate);
    byId.set(candidate.boxFileId, candidate);
  }
  const chosen: PacketClaim[] = [];
  const seenFacts = new Set<string>();
  for (const id of ids) {
    const candidate = byId.get(id);
    if (!candidate) {
      throw new PreparationError(
        "EVIDENCE_NOT_ACCESSIBLE",
        "One of the selected evidence IDs is not active, confirmed, or accessible in this workspace.",
      );
    }
    if (seenFacts.has(candidate.factId)) continue;
    seenFacts.add(candidate.factId);
    const matched = requirements.find((requirement) => {
      const tokens = normalizeTokens(requirement);
      return [...tokens].some((token) => candidate.tokens.has(token));
    });
    chosen.push({
      factId: candidate.factId,
      label: candidate.label,
      value: candidate.value,
      factType: candidate.factType,
      evidenceItemId: candidate.evidenceItemId,
      evidenceFileId: candidate.evidenceFileId,
      boxFileId: candidate.boxFileId,
      boxVersion: candidate.boxVersion,
      sourceLocation: candidate.sourceLocation,
      reason: matched ? `Owner-selected support for requirement: ${matched}` : "Owner-selected confirmed evidence.",
      matchedRequirement: matched ?? null,
      score: matched ? 1 : 0,
    });
  }
  return chosen;
}

export interface CreatePacketInput {
  workspaceId: string;
  opportunityId: string;
  documentTypes?: unknown;
  selectedEvidenceIds?: unknown;
  reusePacketId?: string;
}

export function createPacket(
  sqlite: Database.Database,
  input: CreatePacketInput,
): EvidencePacket {
  const opportunity = assertOpportunity(sqlite, input.workspaceId, input.opportunityId);
  const trackType = (["career", "client", "project"].includes(String(opportunity.type))
    ? String(opportunity.type)
    : "career") as TrackType;
  const documentTypes = validateDocumentTypes(trackType, input.documentTypes);
  const requirements = requirementsForOpportunity(opportunity);
  const candidates = listCandidateClaims(sqlite, input.workspaceId);
  const matched = matchClaims(candidates, requirements);
  const ownerClaims = selectOwnerClaims(candidates, input.selectedEvidenceIds, requirements);
  const claims = ownerClaims.length > 0 ? ownerClaims : matched.claims;
  const providedRequirements = new Set(claims.map((claim) => claim.matchedRequirement).filter(Boolean));
  const gaps = matched.gaps.filter((gap) => !providedRequirements.has(gap.requirement));
  if (ownerClaims.length > 0) {
    for (const requirement of requirements) {
      if (!claims.some((claim) => claim.matchedRequirement === requirement)) {
        if (!gaps.some((gap) => gap.requirement === requirement)) {
          gaps.push({
            requirement,
            reason: "Selected evidence does not cover this requirement.",
          });
        }
      }
    }
  }
  for (const gap of opportunityConstraintGaps(opportunity)) {
    if (!gaps.some((item) => item.requirement === gap.requirement)) gaps.push(gap);
  }
  let originPacketId: string | null = null;
  let reason = ownerClaims.length > 0
    ? "Evidence packet created from the owner's explicit selections."
    : "Evidence packet ranked confirmed claims against this opportunity's requirements.";
  if (input.reusePacketId) {
    const source = getPacket(sqlite, input.workspaceId, input.reusePacketId);
    if (!source) {
      throw new PreparationError("PACKET_NOT_FOUND", "The source packet is not available.", 404);
    }
    originPacketId = source.id;
    reason = `Relevance was evaluated again for this opportunity from packet ${source.id}; the original was preserved.`;
  }
  const now = new Date().toISOString();
  const versionRow = sqlite
    .prepare("SELECT COALESCE(MAX(version), 0) + 1 AS version FROM packets WHERE workspace_id = ? AND opportunity_id = ?")
    .get(input.workspaceId, input.opportunityId) as { version: number };
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO packets
        (id, opportunity_id, facts_json, gaps_json, created_at, workspace_id, version,
         document_types_json, selections_json, requirements_json, reason, created_from_packet_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.opportunityId,
      JSON.stringify(claims.map((claim) => claim.factId)),
      JSON.stringify(gaps),
      now,
      input.workspaceId,
      Number(versionRow.version),
      JSON.stringify(documentTypes),
      JSON.stringify(claims),
      JSON.stringify(requirements),
      reason,
      originPacketId,
      now,
    );
  return getPacket(sqlite, input.workspaceId, id)!;
}

export function updatePacketSelection(
  sqlite: Database.Database,
  input: { workspaceId: string; packetId: string; selectedEvidenceIds: unknown; expectedVersion: number },
): EvidencePacket {
  const source = getPacket(sqlite, input.workspaceId, input.packetId);
  if (!source) throw new PreparationError("PACKET_NOT_FOUND", "That packet is not available.", 404);
  if (source.version !== input.expectedVersion) {
    throw new PreparationError("PACKET_CONFLICT", "This packet changed. Reload it before editing selections.", 409);
  }
  const opportunity = assertOpportunity(sqlite, input.workspaceId, source.opportunityId);
  const candidates = listCandidateClaims(sqlite, input.workspaceId);
  const claims = selectOwnerClaims(candidates, input.selectedEvidenceIds, source.requirements);
  const gaps = source.requirements
    .filter((requirement) => !claims.some((claim) => claim.matchedRequirement === requirement))
    .map((requirement) => ({
      requirement,
      reason: "Selected evidence does not cover this requirement.",
    }));
  const now = new Date().toISOString();
  const versionRow = sqlite
    .prepare("SELECT COALESCE(MAX(version), 0) + 1 AS version FROM packets WHERE workspace_id = ? AND opportunity_id = ?")
    .get(input.workspaceId, source.opportunityId) as { version: number };
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO packets
        (id, opportunity_id, facts_json, gaps_json, created_at, workspace_id, version,
         document_types_json, selections_json, requirements_json, reason, created_from_packet_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      source.opportunityId,
      JSON.stringify(claims.map((claim) => claim.factId)),
      JSON.stringify(gaps),
      now,
      input.workspaceId,
      Number(versionRow.version),
      JSON.stringify(source.documentTypes),
      JSON.stringify(claims),
      JSON.stringify(requirementsForOpportunity(opportunity)),
      "Owner changed the evidence selection; the previous packet version is preserved.",
      source.id,
      now,
    );
  return getPacket(sqlite, input.workspaceId, id)!;
}

export function packetEvidenceIds(packet: EvidencePacket): string[] {
  return packet.claims.map((claim) => claim.factId);
}
