import Database from "better-sqlite3";
import path from "node:path";

function withDatabase(work: (sqlite: Database.Database) => void): void {
  const sqlite = new Database(path.join(path.resolve(".playwright-data"), "prospect-radar.sqlite"));
  sqlite.pragma("foreign_keys = ON");
  try {
    work(sqlite);
  } finally {
    sqlite.close();
  }
}

export function resetDiscoveryData(): void {
  withDatabase((sqlite) => {
    const owner = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
      | { workspace_id: string }
      | undefined;
    if (!owner) return;
    sqlite.transaction(() => {
      sqlite
        .prepare("DELETE FROM tracks WHERE profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)")
        .run(owner.workspace_id);
      sqlite
        .prepare("DELETE FROM profile_facts WHERE profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)")
        .run(owner.workspace_id);
      sqlite.prepare("DELETE FROM source_observations WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM business_signals WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM provider_contributions WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM connector_readiness WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM opportunity_tracks WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM opportunities WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM run_steps WHERE run_id IN (SELECT id FROM runs WHERE workspace_id = ?)").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM run_jobs WHERE run_id IN (SELECT id FROM runs WHERE workspace_id = ?)").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM jobs WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM runs WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM usage_ledger WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM provider_cache WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite.prepare("DELETE FROM provider_policies WHERE workspace_id = ?").run(owner.workspace_id);
    })();
  });
}

export function seedFailedScan(): void {
  withDatabase((sqlite) => {
    const owner = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
      | { workspace_id: string }
      | undefined;
    if (!owner) return;
    const now = new Date().toISOString();
    sqlite.transaction(() => {
      sqlite
        .prepare(
          `INSERT INTO jobs (id, workspace_id, kind, payload_json, dedupe_key, state, available_at, attempts, last_error, created_at, updated_at)
           VALUES ('failed-job', ?, 'career.scan', '{}', ?, 'failed', ?, 1, ?, ?, ?)`,
        )
        .run(owner.workspace_id, `failed-${owner.workspace_id}`, now, "The provider did not respond in time.", now, now);
      sqlite
        .prepare(
          `INSERT INTO runs (id, workspace_id, kind, status, created_at, updated_at)
           VALUES ('failed-run', ?, 'career.scan', 'failed', ?, ?)`,
        )
        .run(owner.workspace_id, now, now);
      sqlite
        .prepare("INSERT INTO run_jobs (run_id, job_id) VALUES ('failed-run', 'failed-job')")
        .run();
    })();
  });
}

export function seedMultiTrackResults(): void {
  withDatabase((sqlite) => {
    const owner = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
      | { workspace_id: string }
      | undefined;
    if (!owner) return;
    const profile = sqlite.prepare("SELECT id FROM profiles WHERE workspace_id = ?").get(owner.workspace_id) as
      | { id: string }
      | undefined;
    if (!profile) return;
    const now = new Date().toISOString();
    const tracks = { career: `${profile.id}:career`, client: `${profile.id}:client`, project: `${profile.id}:project` };
    const insertOpportunity = sqlite.prepare(
      `INSERT INTO opportunities
        (id, workspace_id, title, url, source, status, created_at, canonical_url, external_id, provider, type,
         organization, description, location, work_mode, compensation_json, published_at, deadline_at,
         first_seen_at, availability, priority, score_json, next_action, stage, updated_at, version,
         eligibility_json, deliverables_json, submission_rules, signal_kind, potential_fit, contact_json)
       VALUES (?, ?, ?, ?, 'source', 'open', ?, ?, ?, 'fixture', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open',
         ?, ?, ?, 'new', ?, 1, ?, ?, ?, ?, ?, ?)`,
    );
    const insertAssessment = sqlite.prepare(
      `INSERT INTO opportunity_tracks
        (opportunity_id, track_id, workspace_id, assessment_json, score, priority, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(opportunity_id, track_id) DO UPDATE SET
         assessment_json = excluded.assessment_json, score = excluded.score,
         priority = excluded.priority, updated_at = excluded.updated_at`,
    );
    sqlite.transaction(() => {
      for (const type of ["career", "client", "project"] as const) {
        sqlite
          .prepare(
            `INSERT INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
             VALUES (?, ?, ?, '1', ?, '{}', '{}', ?)
             ON CONFLICT(id) DO UPDATE SET active = '1', updated_at = excluded.updated_at`,
          )
          .run(tracks[type], profile.id, type, JSON.stringify({ sources: ["publicboards"] }), now);
      }
      insertOpportunity.run(
        "multi-overlap",
        owner.workspace_id,
        "Platform Engineer",
        "https://jobs.example/overlap",
        now,
        "https://jobs.example/overlap",
        "overlap-1",
        "career",
        "Example Studio",
        "Build reliable platforms with TypeScript for a growing product team.",
        "Remote",
        "remote",
        null,
        now,
        null,
        now,
        "High",
        JSON.stringify({ score: 84, coverage: 0.9 }),
        "Review the source and apply.",
        now,
        "{}",
        "[]",
        null,
        null,
        0,
        null,
      );
      insertOpportunity.run(
        "multi-client",
        owner.workspace_id,
        "Retail brand refresh",
        "https://business.example/signals/refresh",
        now,
        "https://business.example/signals/refresh",
        "client-1",
        "client",
        "Northwind Retail",
        "The company published a request for proposals for a retail brand refresh.",
        "Lagos",
        "hybrid",
        JSON.stringify({ kind: "estimated", text: "Estimated budget not published" }),
        now,
        null,
        now,
        "Review",
        JSON.stringify({ score: 65, coverage: 0.6 }),
        "Confirm the published request and identify the contact route.",
        now,
        "{}",
        "[]",
        "Published request in the business update.",
        "direct_request",
        0,
        JSON.stringify({ name: "Ada Obi", role: "Procurement Lead", sourceUrl: "https://business.example/signals/refresh" }),
      );
      insertOpportunity.run(
        "multi-project",
        owner.workspace_id,
        "Brand identity for product launch",
        "https://projects.example/briefs/launch",
        now,
        "https://projects.example/briefs/launch",
        "project-1",
        "project",
        "Northwind Studio",
        "A public brief for a complete brand identity package before launch.",
        "Remote",
        "remote",
        JSON.stringify({ kind: "published", amount: 5000, currency: "USD" }),
        now,
        "2099-01-15T00:00:00.000Z",
        now,
        "High",
        JSON.stringify({ score: 82, coverage: 0.85 }),
        "Check capacity and submit the required portfolio.",
        now,
        JSON.stringify({ summary: "Published eligibility criteria", items: ["Registered studio"] }),
        JSON.stringify(["Logo suite", "Brand guidelines", "Launch assets"]),
        "Submit a proposal through the published form.",
        null,
        0,
        null,
      );
      sqlite
        .prepare(
          `INSERT INTO business_signals
            (id, workspace_id, opportunity_id, kind, title, excerpt, source_url, observed_at, contact_json,
             service_fit_json, discovery_question, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "multi-signal-client",
          owner.workspace_id,
          "multi-client",
          "direct_request",
          "Retail brand refresh",
          "The company published a request for proposals for a retail brand refresh.",
          "https://business.example/signals/refresh",
          now,
          JSON.stringify({ name: "Ada Obi", role: "Procurement Lead" }),
          JSON.stringify(["Brand strategy", "Identity design"]),
          "Who owns the review and what selection criteria will be used?",
          now,
        );
      sqlite
        .prepare(
          `INSERT INTO business_signals
            (id, workspace_id, opportunity_id, kind, title, excerpt, source_url, observed_at, contact_json,
             service_fit_json, discovery_question, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?)`,
        )
        .run(
          "multi-signal-inferred",
          owner.workspace_id,
          "multi-overlap",
          "inferred_need",
          "Platform team growth",
          "The published role suggests a potential future need for product support.",
          "https://jobs.example/overlap",
          now,
          JSON.stringify(["Product design"]),
          now,
        );
      insertAssessment.run(
        "multi-overlap",
        tracks.career,
        owner.workspace_id,
        JSON.stringify({
          score: 84,
          coverage: 0.9,
          priority: "High",
          explanation: "Career fit from published role details.",
          unknowns: [],
          dimensions: [{ name: "skills", score: 0.9, weight: 1, explanation: "TypeScript is published in the role." }],
        }),
        84,
        "High",
        now,
      );
      insertAssessment.run(
        "multi-overlap",
        tracks.client,
        owner.workspace_id,
        JSON.stringify({
          score: 58,
          coverage: 0.5,
          priority: "Review",
          explanation: "Client fit inferred from the same public organization.",
          unknowns: ["contactRoute"],
          dimensions: [{ name: "idealCustomerFit", score: 0.6, weight: 1, explanation: "Industry matches the profile." }],
        }),
        58,
        "Review",
        now,
      );
      insertAssessment.run(
        "multi-client",
        tracks.client,
        owner.workspace_id,
        JSON.stringify({
          score: 65,
          coverage: 0.6,
          priority: "Review",
          explanation: "A published request with a public contact route.",
          unknowns: ["timing"],
          dimensions: [{ name: "signalStrength", score: 1, weight: 1, explanation: "Direct published request." }],
        }),
        65,
        "Review",
        now,
      );
      insertAssessment.run(
        "multi-project",
        tracks.project,
        owner.workspace_id,
        JSON.stringify({
          score: 82,
          coverage: 0.85,
          priority: "High",
          explanation: "Published scope and budget match the project profile.",
          unknowns: [],
          dimensions: [{ name: "commercialFit", score: 0.8, weight: 1, explanation: "Published budget is above the profile minimum." }],
        }),
        82,
        "High",
        now,
      );
      sqlite
        .prepare(
          `INSERT INTO source_observations
            (id, workspace_id, opportunity_id, provider, source_url, canonical_url, application_url, external_id,
             excerpt, observed_at, verification_status, primary_source, direct_request)
           VALUES (?, ?, ?, 'fixture', ?, ?, ?, ?, ?, ?, 'verified', 1, ?)`,
        )
        .run(
          "multi-evidence-career",
          owner.workspace_id,
          "multi-overlap",
          "https://jobs.example/overlap",
          "https://jobs.example/overlap",
          "https://jobs.example/overlap",
          "overlap-1",
          "Published role details from the fixture.",
          now,
          "0",
        );
      sqlite
        .prepare(
          `INSERT INTO source_observations
            (id, workspace_id, opportunity_id, provider, source_url, canonical_url, application_url, external_id,
             excerpt, observed_at, verification_status, primary_source, direct_request)
           VALUES (?, ?, ?, 'fixture', ?, ?, ?, ?, ?, ?, 'verified', 1, 1)`,
        )
        .run(
          "multi-evidence-project",
          owner.workspace_id,
          "multi-project",
          "https://projects.example/briefs/launch",
          "https://projects.example/briefs/launch",
          "https://projects.example/briefs/launch",
          "project-1",
          "Published project brief from the fixture.",
          now,
        );
    })();
  });
}

export function seedDiscoveryResults(): void {
  withDatabase((sqlite) => {
    const owner = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
      | { workspace_id: string }
      | undefined;
    if (!owner) return;
    const profile = sqlite.prepare("SELECT id FROM profiles WHERE workspace_id = ?").get(owner.workspace_id) as
      | { id: string }
      | undefined;
    if (!profile) return;
    const now = new Date().toISOString();
    sqlite.transaction(() => {
      sqlite
        .prepare(
          `INSERT INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
           VALUES (?, ?, 'career', '1', ?, '{}', '{}', ?)
           ON CONFLICT(id) DO UPDATE SET active = '1', preferences_json = excluded.preferences_json, updated_at = excluded.updated_at`,
        )
        .run(
          `${profile.id}:career`,
          profile.id,
          JSON.stringify({ roles: ["Platform Engineer"], skills: ["TypeScript"], locations: ["Remote"], sources: ["publicboards"] }),
          now,
        );
      const insert = sqlite.prepare(
        `INSERT INTO opportunities
          (id, workspace_id, title, url, source, status, created_at, canonical_url, external_id, provider, type,
           organization, description, location, work_mode, availability, priority, score_json, next_action, stage, updated_at, version)
         VALUES (?, ?, ?, ?, 'source', 'open', ?, ?, ?, 'publicboards', 'career',
           ?, ?, 'Remote', 'remote', 'open', ?, ?, 'Review the source and apply.', ?, ?, 1)`,
      );
      insert.run(
        "discovery-opp-1",
        owner.workspace_id,
        "Platform Engineer",
        "https://jobs.example/platform",
        now,
        "https://jobs.example/platform",
        "public-1",
        "Example",
        "Build reliable platforms with TypeScript.",
        "High",
        JSON.stringify({ score: 88, coverage: 0.9 }),
        "new",
        now,
      );
      insert.run(
        "discovery-opp-2",
        owner.workspace_id,
        "Backend Engineer",
        "https://jobs.example/backend",
        now,
        "https://jobs.example/backend",
        "public-2",
        "Example",
        "Build backend services.",
        "Low",
        JSON.stringify({ score: 35, coverage: 0.7 }),
        "dismissed",
        now,
      );
      sqlite
        .prepare(
          `INSERT INTO source_observations
            (id, workspace_id, opportunity_id, provider, source_url, canonical_url, application_url, external_id,
             excerpt, observed_at, verification_status, primary_source, direct_request)
           VALUES (?, ?, 'discovery-opp-1', 'publicboards', ?, ?, ?, 'public-1',
             'Published on the company board.', ?, 'verified', 1, 1)`,
        )
        .run(
          "observation-1",
          owner.workspace_id,
          "https://jobs.example/platform",
          "https://jobs.example/platform",
          "https://jobs.example/platform/apply",
          now,
        );
    })();
  });
}
