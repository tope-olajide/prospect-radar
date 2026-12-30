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
