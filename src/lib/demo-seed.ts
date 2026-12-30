import type Database from "better-sqlite3";

export const DEMO_WORKSPACE_NAME = "Demo — Sample Data";
export const DEMO_PROFILE_NAME = "Demo — Sample Professional";

const SAMPLE_TRACKS = [
  {
    type: "career",
    preferences: {
      roles: ["Platform Engineer"],
      locations: ["Remote"],
      skills: ["TypeScript"],
    },
    weights: { role: 3, location: 1, skill: 2 },
  },
  {
    type: "client",
    preferences: {
      services: ["Developer platform consulting"],
      targetIndustries: ["Developer tools"],
      locations: ["Remote"],
    },
    weights: { service: 3, industry: 2, location: 1 },
  },
  {
    type: "project",
    preferences: {
      projectTypes: ["Developer tools"],
      skills: ["TypeScript"],
      locations: ["Remote"],
    },
    weights: { projectType: 3, skill: 2, location: 1 },
  },
] as const;

const SAMPLE_OPPORTUNITIES = [
  {
    key: "career",
    title: "Demo — Platform Engineering Lead (illustrative)",
    url: "https://www.fly.io/hackmas/",
    organization: "Sample Organization",
    type: "career",
    description:
      "Demo — sample data. This is an illustrative opportunity for the sample Career track, not a live job listing found by a scan.",
    trackType: "career",
    priority: "High",
    score: 84,
  },
  {
    key: "client",
    title: "Demo — Developer platform advisory (illustrative)",
    url: "https://developer.box.com/guides/",
    organization: "Sample Client",
    type: "client",
    description:
      "Demo — sample data. This is an illustrative opportunity for the sample Client Acquisition track, not a live request found by a scan.",
    trackType: "client",
    priority: "Review",
    score: 71,
  },
  {
    key: "project",
    title: "Demo — Internal developer portal (illustrative)",
    url: "https://www.tavily.com/",
    organization: "Sample Project",
    type: "project",
    description:
      "Demo — sample data. This is an illustrative opportunity for the sample Projects track, not a live project found by a scan.",
    trackType: "project",
    priority: "Review",
    score: 68,
  },
] as const;

export function seedDemoWorkspace(
  sqlite: Database.Database,
  workspaceId: string,
): { profileId: string; opportunities: number } {
  const now = new Date().toISOString();
  const profileId = workspaceId;
  const seed = sqlite.transaction(() => {
    sqlite
      .prepare("UPDATE workspaces SET name = ? WHERE id = ?")
      .run(DEMO_WORKSPACE_NAME, workspaceId);
    sqlite
      .prepare(
        `UPDATE profiles
         SET display_name = ?, headline = ?, location = ?, timezone = ?, summary = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(
        DEMO_PROFILE_NAME,
        "Sample platform engineering profile",
        "Remote",
        "UTC",
        "Demo — sample data. Replace this sample profile before using the workspace for real opportunities.",
        now,
        profileId,
        workspaceId,
      );

    const insertFact = sqlite.prepare(
      `INSERT INTO profile_facts
       (id, profile_id, type, key, value_json, source_type, confidence, status, checked_at)
       VALUES (?, ?, ?, ?, ?, 'demo', 'high', 'confirmed', ?)
       ON CONFLICT(id) DO UPDATE SET
         type = excluded.type, key = excluded.key, value_json = excluded.value_json,
         source_type = excluded.source_type, confidence = excluded.confidence,
         status = excluded.status, checked_at = excluded.checked_at`,
    );
    insertFact.run(
      `demo:${workspaceId}:fact:role`,
      profileId,
      "experience",
      "current_role",
      JSON.stringify("Platform engineer (illustrative sample)"),
      now,
    );
    insertFact.run(
      `demo:${workspaceId}:fact:skill`,
      profileId,
      "skill",
      "primary_skill",
      JSON.stringify("TypeScript"),
      now,
    );

    const insertTrack = sqlite.prepare(
      `INSERT INTO tracks
       (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
       VALUES (?, ?, ?, '1', ?, ?, '{}', ?)
       ON CONFLICT(id) DO UPDATE SET
         active = excluded.active, preferences_json = excluded.preferences_json,
         scoring_weights_json = excluded.scoring_weights_json, updated_at = excluded.updated_at`,
    );
    for (const track of SAMPLE_TRACKS) {
      insertTrack.run(
        `${profileId}:${track.type}`,
        profileId,
        track.type,
        JSON.stringify(track.preferences),
        JSON.stringify(track.weights),
        now,
      );
    }

    const insertOpportunity = sqlite.prepare(
      `INSERT INTO opportunities
       (id, workspace_id, title, url, source, status, created_at, provider, type, organization,
        description, location, work_mode, availability, classification, priority, stage, updated_at, first_seen_at,
        score, explanation)
       VALUES (?, ?, ?, ?, 'demo', 'saved', ?, 'demo', ?, ?, ?, 'Remote', 'remote', 'unknown', 'sample', ?, 'saved', ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title, url = excluded.url, source = excluded.source, status = excluded.status,
         provider = excluded.provider, type = excluded.type, organization = excluded.organization,
         description = excluded.description, location = excluded.location, work_mode = excluded.work_mode,
         availability = excluded.availability, classification = excluded.classification,
         priority = excluded.priority, stage = excluded.stage, updated_at = excluded.updated_at,
         first_seen_at = excluded.first_seen_at, score = excluded.score, explanation = excluded.explanation`,
    );
    const insertObservation = sqlite.prepare(
      `INSERT INTO source_observations
       (id, workspace_id, opportunity_id, provider, source_url, canonical_url, excerpt, observed_at, verification_status)
       VALUES (?, ?, ?, 'demo', ?, ?, ?, ?, 'unverified')
       ON CONFLICT(id) DO UPDATE SET
         source_url = excluded.source_url, canonical_url = excluded.canonical_url,
         excerpt = excluded.excerpt, observed_at = excluded.observed_at,
         verification_status = excluded.verification_status`,
    );
    const insertOpportunityTrack = sqlite.prepare(
      `INSERT INTO opportunity_tracks
       (opportunity_id, track_id, workspace_id, assessment_json, score, priority, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(opportunity_id, track_id) DO UPDATE SET
         assessment_json = excluded.assessment_json, score = excluded.score,
         priority = excluded.priority, updated_at = excluded.updated_at`,
    );

    for (const sample of SAMPLE_OPPORTUNITIES) {
      const opportunityId = `demo:${workspaceId}:${sample.key}`;
      const trackId = `${profileId}:${sample.trackType}`;
      insertOpportunity.run(
        opportunityId,
        workspaceId,
        sample.title,
        sample.url,
        now,
        sample.type,
        sample.organization,
        sample.description,
        sample.priority,
        now,
        now,
        sample.score,
        "Demo — illustrative sample score, not produced by a live model.",
      );
      insertObservation.run(
        `demo:${workspaceId}:observation:${sample.key}`,
        workspaceId,
        opportunityId,
        sample.url,
        sample.url,
        "Demo — illustrative sample data, not a live source result.",
        now,
      );
      insertOpportunityTrack.run(
        opportunityId,
        trackId,
        workspaceId,
        JSON.stringify({
          score: sample.score,
          coverage: 75,
          priority: sample.priority,
          explanation: "Demo — illustrative sample score, not produced by a live model.",
        }),
        sample.score,
        sample.priority,
        now,
      );
    }

    return { profileId, opportunities: SAMPLE_OPPORTUNITIES.length };
  });
  return seed();
}
