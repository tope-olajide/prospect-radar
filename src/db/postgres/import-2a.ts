import crypto from "node:crypto";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { withPostgresTransaction } from "./pool";
import { allocateLegacyId, isCanonicalUuid } from "./legacy-ids";
import {
  LegacySnapshotError,
  readLegacySnapshot2A,
  type LegacySnapshot2A,
  type SourceFact2A,
  type SourceOnboarding2A,
  type SourceOwner2A,
  type SourceProfile2A,
  type SourceTrack2A,
  type SourceWorkspace2A,
} from "./snapshot-2a";

export type Import2ACounts = {
  workspaces: number;
  owners: number;
  profiles: number;
  profileFacts: number;
  onboardingStates: number;
  tracks: number;
};

export type Import2ADigests = {
  workspaces: string;
  owners: string;
  profiles: string;
  profileFacts: string;
  onboardingStates: string;
  tracks: string;
};

export type Import2AReport = {
  batch: "2A";
  dryRun: boolean;
  verified: true;
  counts: { source: Import2ACounts; target: Import2ACounts };
  identifiers: {
    preserved: number;
    assigned: number;
    aliasesCreated: number;
    collisions: number;
  };
  digests: Import2ADigests;
  passwordsVerified: true;
};

export class LegacyImport2AError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyImport2AError";
  }
}

const IMPORT_LOCK_ID = 7302001;

function fail(message: string): never {
  throw new LegacyImport2AError(message);
}

type IdentifierTotals = Import2AReport["identifiers"];

function accountIdentifier(
  totals: IdentifierTotals,
  result: { preserved: boolean; aliasCreated: boolean; collision: boolean },
): void {
  if (result.preserved) totals.preserved += 1;
  else totals.assigned += 1;
  if (result.aliasCreated) totals.aliasesCreated += 1;
  if (result.collision) totals.collisions += 1;
}

type MappedWorkspace = { workspaceId: string; preserved: boolean };
type MappedProfile = { profileId: string; workspaceId: string };

class DryRunRollback extends Error {
  constructor(readonly report: Import2AReport) {
    super("Dry run complete");
  }
}

export async function importLegacy2A(
  pool: Pool,
  options: { sourcePath: string; dryRun?: boolean },
): Promise<Import2AReport> {
  let snapshot: LegacySnapshot2A;
  try {
    snapshot = readLegacySnapshot2A(options.sourcePath);
  } catch (error) {
    if (error instanceof LegacySnapshotError) throw new LegacyImport2AError(error.message);
    throw error;
  }

  const dryRun = options.dryRun ?? false;
  try {
    const report = await withPostgresTransaction(pool, null, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock($1)", [IMPORT_LOCK_ID]);
      const verified = await importSnapshot(client, snapshot, dryRun);
      if (dryRun) throw new DryRunRollback(verified);
      return verified;
    });
    return report;
  } catch (error) {
    if (error instanceof DryRunRollback) return error.report;
    throw error;
  }
}

async function importWorkspaces(
  client: PoolClient,
  workspaces: SourceWorkspace2A[],
  totals: IdentifierTotals,
): Promise<Map<string, string>> {
  const mapped = new Map<string, string>();

  for (const workspace of workspaces) {
    const existing = await client.query<{
      entity_id: string;
      workspace_id: string;
      preserved: boolean;
    }>(
      `SELECT entity_id, workspace_id, preserved FROM legacy_aliases
        WHERE entity_type = 'workspace' AND legacy_id = $1
        ORDER BY workspace_id LIMIT 2`,
      [workspace.id],
    );
    if (existing.rows.length > 1) fail("A legacy workspace identifier is ambiguous");
    const prior = existing.rows[0];

    let workspaceId: string;
    let preserved: boolean;
    let aliasCreated = false;
    let collision = false;

    if (prior) {
      if (prior.workspace_id !== prior.entity_id) {
        fail("A legacy workspace alias does not point at its workspace");
      }
      workspaceId = prior.entity_id;
      preserved = prior.preserved;
    } else {
      workspaceId = isCanonicalUuid(workspace.id) ? workspace.id : randomUUID();
      preserved = workspaceId === workspace.id;
      if (preserved) {
        const targetCollision = await client.query("SELECT 1 FROM workspaces WHERE id = $1", [
          workspaceId,
        ]);
        if (targetCollision.rowCount) {
          workspaceId = randomUUID();
          preserved = false;
          collision = true;
        }
      }
      aliasCreated = true;
    }

    const currentWorkspace = await client.query<{
      name: string;
      created_at: Date;
      settings_json: unknown;
    }>("SELECT name, created_at, settings_json FROM workspaces WHERE id = $1", [
      workspaceId,
    ]);
    const current = currentWorkspace.rows[0];
    if (current) {
      if (
        current.name !== workspace.name ||
        iso(current.created_at) !== workspace.createdAt ||
        stableStringify(current.settings_json) !== stableStringify(workspace.settings)
      ) {
        fail("A target workspace has changed since import; refusing to overwrite it");
      }
    } else {
      await client.query(
        `INSERT INTO workspaces (id, name, created_at, updated_at, settings_json)
         VALUES ($1, $2, $3, now(), $4)`,
        [
          workspaceId,
          workspace.name,
          workspace.createdAt,
          workspace.settings === null ? null : JSON.stringify(workspace.settings),
        ],
      );
    }

    if (aliasCreated) {
      const inserted = await client.query(
        `INSERT INTO legacy_aliases
           (workspace_id, entity_type, legacy_id, entity_id, preserved)
         VALUES ($1, 'workspace', $2, $1, $3)
         ON CONFLICT (workspace_id, entity_type, legacy_id) DO NOTHING
         RETURNING 1`,
        [workspaceId, workspace.id, preserved],
      );
      if (!inserted.rowCount) fail("A legacy workspace alias was allocated concurrently");
    }

    accountIdentifier(totals, { preserved, aliasCreated, collision });
    mapped.set(workspace.id, workspaceId);
  }

  return mapped;
}

async function importOwner(
  client: PoolClient,
  owner: SourceOwner2A,
  workspaceId: string,
  totals: IdentifierTotals,
): Promise<string> {
  const allocation = await allocateLegacyId(client, {
    workspaceId,
    entityType: "owner_credential",
    legacyId: owner.id,
  });

  const sameUsername = await client.query<{ id: string }>(
    "SELECT id FROM users WHERE lower(username) = lower($1) LIMIT 2",
    [owner.username],
  );
  if (sameUsername.rows.some((row) => row.id !== allocation.entityId)) {
    fail("A legacy owner username conflicts with an existing account");
  }

  const existingUser = await client.query<{
    username: string | null;
    password_hash: string;
  }>("SELECT username, password_hash FROM users WHERE id = $1", [allocation.entityId]);
  if (existingUser.rows[0]) {
    if (
      existingUser.rows[0].username !== owner.username ||
      existingUser.rows[0].password_hash !== owner.passwordHash
    ) {
      fail("An imported owner identity conflicts with an existing account");
    }
  } else {
    await client.query(
      `INSERT INTO users
         (id, email, username, password_hash, email_verified_at, created_at)
       VALUES ($1, NULL, $2, $3, NULL, $4)`,
      [allocation.entityId, owner.username, owner.passwordHash, owner.createdAt],
    );
  }

  const anotherOwnerWorkspace = await client.query<{ workspace_id: string }>(
    `SELECT workspace_id FROM workspace_memberships
      WHERE user_id = $1 AND role = 'owner' AND workspace_id <> $2
      LIMIT 1`,
    [allocation.entityId, workspaceId],
  );
  if (anotherOwnerWorkspace.rows[0]) {
    fail("An imported owner already owns a different workspace");
  }

  const existingOwner = await client.query<{ user_id: string }>(
    `SELECT user_id FROM workspace_memberships
      WHERE workspace_id = $1 AND role = 'owner' LIMIT 1`,
    [workspaceId],
  );
  if (existingOwner.rows[0] && existingOwner.rows[0].user_id !== allocation.entityId) {
    fail("A destination workspace already has a different owner");
  }

  await client.query(
    `INSERT INTO workspace_memberships (workspace_id, user_id, role, created_at)
     VALUES ($1, $2, 'owner', $3)
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
    [workspaceId, allocation.entityId, owner.createdAt],
  );

  const membership = await client.query<{ role: string }>(
    "SELECT role FROM workspace_memberships WHERE workspace_id = $1 AND user_id = $2",
    [workspaceId, allocation.entityId],
  );
  if (membership.rows[0]?.role !== "owner") {
    fail("The imported owner could not be assigned the owner role");
  }

  accountIdentifier(totals, allocation);
  return allocation.entityId;
}

async function importProfiles(
  client: PoolClient,
  profiles: SourceProfile2A[],
  ids: ImportedIds,
  totals: IdentifierTotals,
): Promise<void> {
  for (const profile of profiles) {
    const workspaceId = ids.workspaces.get(profile.workspaceId);
    if (!workspaceId) fail("A profile references an unmapped workspace");

    const allocation = await allocateLegacyId(client, {
      workspaceId,
      entityType: "profile",
      legacyId: profile.id,
    });

    const existingForWorkspace = await client.query<{ id: string }>(
      "SELECT id FROM profiles WHERE workspace_id = $1",
      [workspaceId],
    );
    if (existingForWorkspace.rows[0] && existingForWorkspace.rows[0].id !== allocation.entityId) {
      fail("A destination workspace already has a different profile");
    }

    const currentProfile = await client.query<{
      workspace_id: string;
      display_name: string | null;
      headline: string | null;
      location: string | null;
      timezone: string;
      summary: string | null;
      ai_processing_consent: boolean;
      updated_at: Date;
    }>(
      `SELECT workspace_id, display_name, headline, location, timezone, summary,
              ai_processing_consent, updated_at
         FROM profiles WHERE id = $1`,
      [allocation.entityId],
    );
    const current = currentProfile.rows[0];
    if (current) {
      if (
        current.workspace_id !== workspaceId ||
        current.display_name !== profile.displayName ||
        current.headline !== profile.headline ||
        current.location !== profile.location ||
        current.timezone !== profile.timezone ||
        current.summary !== profile.summary ||
        current.ai_processing_consent !== profile.aiProcessingConsent ||
        iso(current.updated_at) !== profile.updatedAt
      ) {
        fail("A target profile has changed since import; refusing to overwrite it");
      }
    } else {
      await client.query(
        `INSERT INTO profiles
           (id, workspace_id, display_name, headline, location, timezone, summary,
            ai_processing_consent, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          allocation.entityId,
          workspaceId,
          profile.displayName,
          profile.headline,
          profile.location,
          profile.timezone,
          profile.summary,
          profile.aiProcessingConsent,
          profile.updatedAt,
        ],
      );
    }

    accountIdentifier(totals, allocation);
    ids.profiles.set(profile.id, { profileId: allocation.entityId, workspaceId });
  }
}

async function importFacts(
  client: PoolClient,
  facts: SourceFact2A[],
  ids: ImportedIds,
  totals: IdentifierTotals,
): Promise<void> {
  for (const fact of facts) {
    const profile = ids.profiles.get(fact.profileId);
    if (!profile) fail("A profile fact references an unmapped profile");

    const allocation = await allocateLegacyId(client, {
      workspaceId: profile.workspaceId,
      entityType: "profile_fact",
      legacyId: fact.id,
    });

    const currentFact = await client.query<{
      workspace_id: string;
      profile_id: string;
      type: string;
      key: string;
      value_json: unknown;
      source_type: string;
      legacy_evidence_item_id: string | null;
      confidence: string;
      status: string;
      confirmed_at: Date | null;
      checked_at: Date;
    }>(
      `SELECT workspace_id, profile_id, type, key, value_json, source_type,
              legacy_evidence_item_id, confidence, status, confirmed_at, checked_at
         FROM profile_facts WHERE id = $1`,
      [allocation.entityId],
    );
    const current = currentFact.rows[0];
    if (current) {
      if (
        current.workspace_id !== profile.workspaceId ||
        current.profile_id !== profile.profileId ||
        current.type !== fact.type ||
        current.key !== fact.key ||
        stableStringify(current.value_json) !== stableStringify(fact.value) ||
        current.source_type !== fact.sourceType ||
        current.legacy_evidence_item_id !== fact.evidenceItemId ||
        current.confidence !== fact.confidence ||
        current.status !== fact.status ||
        optionalIso(current.confirmed_at) !== fact.confirmedAt ||
        iso(current.checked_at) !== fact.checkedAt
      ) {
        fail("A target profile fact has changed since import; refusing to overwrite it");
      }
    } else {
      await client.query(
        `INSERT INTO profile_facts
           (id, workspace_id, profile_id, type, key, value_json, source_type,
            evidence_item_id, legacy_evidence_item_id, confidence, status,
            confirmed_at, checked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, $9, $10, $11, $12)`,
        [
          allocation.entityId,
          profile.workspaceId,
          profile.profileId,
          fact.type,
          fact.key,
          JSON.stringify(fact.value),
          fact.sourceType,
          fact.evidenceItemId,
          fact.confidence,
          fact.status,
          fact.confirmedAt,
          fact.checkedAt,
        ],
      );
    }

    accountIdentifier(totals, allocation);
    ids.facts.set(fact.id, allocation.entityId);
  }
}

async function importOnboarding(
  client: PoolClient,
  states: SourceOnboarding2A[],
  ids: ImportedIds,
): Promise<void> {
  for (const state of states) {
    const workspaceId = ids.workspaces.get(state.workspaceId);
    if (!workspaceId) fail("Onboarding state references an unmapped workspace");

    const currentOnboarding = await client.query<{
      current_step: number;
      completed_steps_json: unknown;
      draft_json: unknown;
      updated_at: Date;
    }>(
      `SELECT current_step, completed_steps_json, draft_json, updated_at
         FROM onboarding_state WHERE workspace_id = $1`,
      [workspaceId],
    );
    const current = currentOnboarding.rows[0];
    if (current) {
      if (
        current.current_step !== state.currentStep ||
        stableStringify(current.completed_steps_json) !==
          stableStringify(state.completedSteps) ||
        stableStringify(current.draft_json) !== stableStringify(state.draft) ||
        iso(current.updated_at) !== state.updatedAt
      ) {
        fail("A target onboarding state has changed since import; refusing to overwrite it");
      }
    } else {
      await client.query(
        `INSERT INTO onboarding_state
           (workspace_id, current_step, completed_steps_json, draft_json, updated_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          workspaceId,
          state.currentStep,
          JSON.stringify(state.completedSteps),
          JSON.stringify(state.draft),
          state.updatedAt,
        ],
      );
    }
  }
}

async function importTracks(
  client: PoolClient,
  tracks: SourceTrack2A[],
  ids: ImportedIds,
  totals: IdentifierTotals,
): Promise<void> {
  for (const track of tracks) {
    const profile = ids.profiles.get(track.profileId);
    if (!profile) fail("A track references an unmapped profile");

    const allocation = await allocateLegacyId(client, {
      workspaceId: profile.workspaceId,
      entityType: "track",
      legacyId: track.id,
    });

    const existingForProfile = await client.query<{ id: string }>(
      "SELECT id FROM tracks WHERE profile_id = $1 AND type = $2",
      [profile.profileId, track.type],
    );
    if (existingForProfile.rows[0] && existingForProfile.rows[0].id !== allocation.entityId) {
      fail("A destination profile already has a different track of this type");
    }

    const currentTrack = await client.query<{
      workspace_id: string;
      profile_id: string;
      type: string;
      active: boolean;
      preferences_json: unknown;
      scoring_weights_json: unknown;
      search_strategy_json: unknown;
      updated_at: Date;
    }>(
      `SELECT workspace_id, profile_id, type, active, preferences_json,
              scoring_weights_json, search_strategy_json, updated_at
         FROM tracks WHERE id = $1`,
      [allocation.entityId],
    );
    const current = currentTrack.rows[0];
    if (current) {
      if (
        current.workspace_id !== profile.workspaceId ||
        current.profile_id !== profile.profileId ||
        current.type !== track.type ||
        current.active !== track.active ||
        stableStringify(current.preferences_json) !== stableStringify(track.preferences) ||
        stableStringify(current.scoring_weights_json) !==
          stableStringify(track.scoringWeights) ||
        stableStringify(current.search_strategy_json) !== stableStringify(track.searchStrategy) ||
        iso(current.updated_at) !== track.updatedAt
      ) {
        fail("A target track has changed since import; refusing to overwrite it");
      }
    } else {
      await client.query(
        `INSERT INTO tracks
           (id, workspace_id, profile_id, type, active, preferences_json,
            scoring_weights_json, search_strategy_json, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          allocation.entityId,
          profile.workspaceId,
          profile.profileId,
          track.type,
          track.active,
          JSON.stringify(track.preferences),
          JSON.stringify(track.scoringWeights),
          JSON.stringify(track.searchStrategy),
          track.updatedAt,
        ],
      );
    }

    accountIdentifier(totals, allocation);
    ids.tracks.set(track.id, allocation.entityId);
  }
}

type CanonicalRow = Record<string, unknown>;

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, stableValue(entry)]),
    );
  }
  return value;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value)) ?? "null";
}

function digestRows(rows: CanonicalRow[]): string {
  const ordered = [...rows].sort((left, right) =>
    stableStringify(left).localeCompare(stableStringify(right)),
  );
  return crypto.createHash("sha256").update(stableStringify(ordered), "utf8").digest("hex");
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

function optionalIso(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}

function mapped<T>(value: T | undefined, label: string): T {
  if (value === undefined) fail(`A ${label} is missing from the identifier map`);
  return value;
}

async function verifyImportedSnapshot(
  client: PoolClient,
  snapshot: LegacySnapshot2A,
  ids: ImportedIds,
  identifiers: IdentifierTotals,
  dryRun: boolean,
): Promise<Import2AReport> {
  const workspaceIds = [...ids.workspaces.values()];
  const ownerIds = [...ids.owners.values()];
  const profileIds = [...ids.profiles.values()].map((profile) => profile.profileId);
  const factIds = [...ids.facts.values()];
  const trackIds = [...ids.tracks.values()];

  const workspaceResult = await client.query<{
    id: string;
    name: string;
    created_at: Date;
    settings_json: unknown;
  }>(
    `SELECT id, name, created_at, settings_json FROM workspaces
      WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [workspaceIds],
  );
  const ownerResult = await client.query<{
    id: string;
    username: string | null;
    created_at: Date;
    password_hash: string;
    workspace_id: string;
  }>(
    `SELECT u.id, u.username, u.created_at, u.password_hash, wm.workspace_id
       FROM users u
       JOIN workspace_memberships wm ON wm.user_id = u.id AND wm.role = 'owner'
      WHERE u.id = ANY($1::uuid[])
      ORDER BY u.id, wm.workspace_id`,
    [ownerIds],
  );
  const profileResult = await client.query<{
    id: string;
    workspace_id: string;
    display_name: string | null;
    headline: string | null;
    location: string | null;
    timezone: string;
    summary: string | null;
    ai_processing_consent: boolean;
    updated_at: Date;
  }>(
    `SELECT id, workspace_id, display_name, headline, location, timezone, summary,
            ai_processing_consent, updated_at
       FROM profiles WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [profileIds],
  );
  const factResult = await client.query<{
    id: string;
    workspace_id: string;
    profile_id: string;
    type: string;
    key: string;
    value_json: unknown;
    source_type: string;
    legacy_evidence_item_id: string | null;
    confidence: string;
    status: string;
    confirmed_at: Date | null;
    checked_at: Date;
  }>(
    `SELECT id, workspace_id, profile_id, type, key, value_json, source_type,
            legacy_evidence_item_id, confidence, status, confirmed_at, checked_at
       FROM profile_facts WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [factIds],
  );
  const onboardingResult = await client.query<{
    workspace_id: string;
    current_step: number;
    completed_steps_json: unknown;
    draft_json: unknown;
    updated_at: Date;
  }>(
    `SELECT workspace_id, current_step, completed_steps_json, draft_json, updated_at
       FROM onboarding_state WHERE workspace_id = ANY($1::uuid[])
       ORDER BY workspace_id`,
    [workspaceIds],
  );
  const trackResult = await client.query<{
    id: string;
    workspace_id: string;
    profile_id: string;
    type: string;
    active: boolean;
    preferences_json: unknown;
    scoring_weights_json: unknown;
    search_strategy_json: unknown;
    updated_at: Date;
  }>(
    `SELECT id, workspace_id, profile_id, type, active, preferences_json,
            scoring_weights_json, search_strategy_json, updated_at
       FROM tracks WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [trackIds],
  );

  const sourceRows: Record<keyof Import2ACounts, CanonicalRow[]> = {
    workspaces: snapshot.workspaces.map((workspace) => ({
      id: mapped(ids.workspaces.get(workspace.id), "workspace"),
      name: workspace.name,
      createdAt: workspace.createdAt,
      settings: workspace.settings,
    })),
    owners: snapshot.owners.map((owner) => ({
      userId: mapped(ids.owners.get(owner.id), "owner"),
      workspaceId: mapped(ids.workspaces.get(owner.workspaceId), "owner workspace"),
      username: owner.username,
      createdAt: owner.createdAt,
    })),
    profiles: snapshot.profiles.map((profile) => {
      const target = mapped(ids.profiles.get(profile.id), "profile");
      return {
        id: target.profileId,
        workspaceId: target.workspaceId,
        displayName: profile.displayName,
        headline: profile.headline,
        location: profile.location,
        timezone: profile.timezone,
        summary: profile.summary,
        aiProcessingConsent: profile.aiProcessingConsent,
        updatedAt: profile.updatedAt,
      };
    }),
    profileFacts: snapshot.facts.map((fact) => {
      const profile = mapped(ids.profiles.get(fact.profileId), "fact profile");
      return {
        id: mapped(ids.facts.get(fact.id), "fact"),
        workspaceId: profile.workspaceId,
        profileId: profile.profileId,
        type: fact.type,
        key: fact.key,
        value: fact.value,
        sourceType: fact.sourceType,
        legacyEvidenceItemId: fact.evidenceItemId,
        confidence: fact.confidence,
        status: fact.status,
        confirmedAt: fact.confirmedAt,
        checkedAt: fact.checkedAt,
      };
    }),
    onboardingStates: snapshot.onboarding.map((state) => ({
      workspaceId: mapped(ids.workspaces.get(state.workspaceId), "onboarding workspace"),
      currentStep: state.currentStep,
      completedSteps: state.completedSteps,
      draft: state.draft,
      updatedAt: state.updatedAt,
    })),
    tracks: snapshot.tracks.map((track) => {
      const profile = mapped(ids.profiles.get(track.profileId), "track profile");
      return {
        id: mapped(ids.tracks.get(track.id), "track"),
        workspaceId: profile.workspaceId,
        profileId: profile.profileId,
        type: track.type,
        active: track.active,
        preferences: track.preferences,
        scoringWeights: track.scoringWeights,
        searchStrategy: track.searchStrategy,
        updatedAt: track.updatedAt,
      };
    }),
  };

  const targetRows: Record<keyof Import2ACounts, CanonicalRow[]> = {
    workspaces: workspaceResult.rows.map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: iso(row.created_at),
      settings: row.settings_json,
    })),
    owners: ownerResult.rows.map((row) => ({
      userId: row.id,
      workspaceId: row.workspace_id,
      username: row.username,
      createdAt: iso(row.created_at),
    })),
    profiles: profileResult.rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      displayName: row.display_name,
      headline: row.headline,
      location: row.location,
      timezone: row.timezone,
      summary: row.summary,
      aiProcessingConsent: row.ai_processing_consent,
      updatedAt: iso(row.updated_at),
    })),
    profileFacts: factResult.rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      profileId: row.profile_id,
      type: row.type,
      key: row.key,
      value: row.value_json,
      sourceType: row.source_type,
      legacyEvidenceItemId: row.legacy_evidence_item_id,
      confidence: row.confidence,
      status: row.status,
      confirmedAt: optionalIso(row.confirmed_at),
      checkedAt: iso(row.checked_at),
    })),
    onboardingStates: onboardingResult.rows.map((row) => ({
      workspaceId: row.workspace_id,
      currentStep: row.current_step,
      completedSteps: row.completed_steps_json,
      draft: row.draft_json,
      updatedAt: iso(row.updated_at),
    })),
    tracks: trackResult.rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      profileId: row.profile_id,
      type: row.type,
      active: row.active,
      preferences: row.preferences_json,
      scoringWeights: row.scoring_weights_json,
      searchStrategy: row.search_strategy_json,
      updatedAt: iso(row.updated_at),
    })),
  };

  const targetPasswordHashes = new Map(ownerResult.rows.map((row) => [row.id, row.password_hash]));
  for (const owner of snapshot.owners) {
    const ownerId = mapped(ids.owners.get(owner.id), "owner");
    const targetHash = targetPasswordHashes.get(ownerId);
    if (targetHash !== owner.passwordHash) {
      fail("An imported owner password hash does not match the source");
    }
  }

  const sourceCounts: Import2ACounts = {
    workspaces: sourceRows.workspaces.length,
    owners: sourceRows.owners.length,
    profiles: sourceRows.profiles.length,
    profileFacts: sourceRows.profileFacts.length,
    onboardingStates: sourceRows.onboardingStates.length,
    tracks: sourceRows.tracks.length,
  };
  const targetCounts: Import2ACounts = {
    workspaces: targetRows.workspaces.length,
    owners: targetRows.owners.length,
    profiles: targetRows.profiles.length,
    profileFacts: targetRows.profileFacts.length,
    onboardingStates: targetRows.onboardingStates.length,
    tracks: targetRows.tracks.length,
  };
  const tableNames = Object.keys(sourceCounts) as Array<keyof Import2ACounts>;
  for (const table of tableNames) {
    if (sourceCounts[table] !== targetCounts[table]) {
      fail(`Imported ${table} row count does not match the source`);
    }
  }

  const digests = Object.fromEntries(
    tableNames.map((table) => [table, digestRows(targetRows[table])]),
  ) as Import2ADigests;
  for (const table of tableNames) {
    if (digestRows(sourceRows[table]) !== digests[table]) {
      fail(`Imported ${table} content does not match the source`);
    }
  }

  return {
    batch: "2A",
    dryRun,
    verified: true,
    counts: { source: sourceCounts, target: targetCounts },
    identifiers,
    digests,
    passwordsVerified: true,
  };
}

type ImportedIds = {
  workspaces: Map<string, string>;
  owners: Map<string, string>;
  profiles: Map<string, MappedProfile>;
  facts: Map<string, string>;
  tracks: Map<string, string>;
};

async function importSnapshot(
  client: PoolClient,
  snapshot: LegacySnapshot2A,
  dryRun: boolean,
): Promise<Import2AReport> {
  const totals: IdentifierTotals = {
    preserved: 0,
    assigned: 0,
    aliasesCreated: 0,
    collisions: 0,
  };
  const ids: ImportedIds = {
    workspaces: new Map(),
    owners: new Map(),
    profiles: new Map(),
    facts: new Map(),
    tracks: new Map(),
  };

  ids.workspaces = await importWorkspaces(client, snapshot.workspaces, totals);

  for (const owner of snapshot.owners) {
    const workspaceId = ids.workspaces.get(owner.workspaceId);
    if (!workspaceId) fail("An owner references an unmapped workspace");
    ids.owners.set(owner.id, await importOwner(client, owner, workspaceId, totals));
  }

  await importProfiles(client, snapshot.profiles, ids, totals);
  await importFacts(client, snapshot.facts, ids, totals);
  await importOnboarding(client, snapshot.onboarding, ids);
  await importTracks(client, snapshot.tracks, ids, totals);

  const report = await verifyImportedSnapshot(client, snapshot, ids, totals, dryRun);
  return report;
}
