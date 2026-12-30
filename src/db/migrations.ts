import Database from "better-sqlite3";
import fs from "node:fs";

export const CURRENT_SCHEMA_VERSION = 12;

const BASELINE_TABLES_SQL = `
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      settings_json TEXT
    );
    CREATE TABLE IF NOT EXISTS owner_credentials (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_facts (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL,
      type TEXT NOT NULL,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      source_type TEXT NOT NULL,
      evidence_item_id TEXT,
      confidence TEXT NOT NULL,
      status TEXT NOT NULL,
      confirmed_at TEXT,
      checked_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tracks (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL,
      type TEXT NOT NULL,
      active TEXT NOT NULL,
      preferences_json TEXT NOT NULL,
      scoring_weights_json TEXT NOT NULL,
      search_strategy_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS box_workspaces (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL UNIQUE,
      root_folder_id TEXT NOT NULL,
      allowed_folder_ids_json TEXT NOT NULL,
      selected_file_ids_json TEXT NOT NULL,
      consent_at TEXT NOT NULL,
      auto_save_enabled INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS evidence_files (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      box_file_id TEXT NOT NULL,
      box_version TEXT NOT NULL,
      folder_id TEXT NOT NULL,
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size TEXT NOT NULL,
      checksum TEXT,
      indexed_at TEXT,
      status TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      UNIQUE(workspace_id, box_file_id, box_version)
    );
    CREATE TABLE IF NOT EXISTS evidence_items (
      id TEXT PRIMARY KEY,
      evidence_file_id TEXT NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      source_location_json TEXT NOT NULL,
      confidence TEXT NOT NULL,
      status TEXT NOT NULL,
      content_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS usage_ledger (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      units INTEGER NOT NULL,
      estimated INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS opportunities (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      score REAL,
      explanation TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS verification_tokens (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS packets (
      id TEXT PRIMARY KEY,
      opportunity_id TEXT NOT NULL,
      facts_json TEXT NOT NULL,
      gaps_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS document_revisions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      content TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pipelines (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      track_type TEXT NOT NULL,
      stage TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      source_attribution TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS followups (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      contact TEXT NOT NULL,
      due_at TEXT NOT NULL,
      do_not_contact INTEGER NOT NULL DEFAULT 0,
      suppressed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      followup_id TEXT,
      due_at TEXT NOT NULL,
      sent INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS worker_leases (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL UNIQUE,
      token TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_activity (
      id TEXT PRIMARY KEY,
      tool TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      usage TEXT,
      sources TEXT,
      file_refs TEXT,
      error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_controls (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      paused INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS agent_plans (
      id TEXT PRIMARY KEY,
      request TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      requiresApproval INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      cron TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      lastRunAt TEXT,
      lastResult TEXT
    );
    CREATE TABLE IF NOT EXISTS agent_checkpoints (
      id TEXT PRIMARY KEY,
      steps_json TEXT NOT NULL,
      paused INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS outcomes (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      opportunity_id TEXT NOT NULL,
      track_type TEXT NOT NULL,
      source TEXT NOT NULL,
      confirmed INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL UNIQUE,
      display_name TEXT,
      headline TEXT,
      location TEXT,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      summary TEXT,
      updated_at TEXT NOT NULL
    );
`;

export function ensureSchemaMigrationsTable(sqlite: Database.Database): void {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);`);
}

export function getSchemaVersion(sqlite: Database.Database): number {
  ensureSchemaMigrationsTable(sqlite);
  const row = sqlite.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number | null };
  return row?.v ?? 0;
}

export const MIGRATIONS: { version: number; up: (sqlite: Database.Database) => void }[] = [
  {
    version: 1,
    up: (sqlite) => {
      sqlite.exec(BASELINE_TABLES_SQL);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_opportunities_workspace ON opportunities(workspace_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_evidence_files_workspace ON evidence_files(workspace_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_profile_facts_profile ON profile_facts(profile_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_tracks_profile ON tracks(profile_id);`);
    },
  },
  {
    version: 2,
    up: (sqlite) => {
      try {
        sqlite.exec(`ALTER TABLE workspaces ADD COLUMN settings_json TEXT;`);
      } catch {
        // column already exists
      }
      sqlite.exec(`CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL UNIQUE,
        display_name TEXT,
        headline TEXT,
        location TEXT,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        summary TEXT,
        updated_at TEXT NOT NULL
      );`);
      const ids = sqlite
        .prepare(`SELECT DISTINCT profile_id FROM tracks UNION SELECT DISTINCT profile_id FROM profile_facts`)
        .all() as { profile_id: string }[];
      for (const { profile_id } of ids) {
        const ws = sqlite.prepare("SELECT id FROM workspaces WHERE id = ?").get(profile_id);
        if (!ws) {
          throw new Error(`Migration error: orphaned profile_id ${profile_id} has no matching workspace`);
        }
        sqlite
          .prepare(
            `INSERT OR IGNORE INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, ?, ?)`,
          )
          .run(profile_id, profile_id, "Owner", "UTC", new Date().toISOString());
      }
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_profiles_workspace ON profiles(workspace_id);`);
    },
  },
  {
    version: 3,
    up: (sqlite) => {
      // Ensure a profile row exists for every workspace (needed for FK integrity).
      const wsRows = sqlite.prepare("SELECT id FROM workspaces").all() as { id: string }[];
      for (const { id } of wsRows) {
        sqlite.prepare(`INSERT OR IGNORE INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?, ?, ?, ?)`).run(id, id, "UTC", new Date().toISOString());
      }
      // Rebuild tables with real foreign-key constraints (SQLite requires table recreation).
      const rebuild = (oldName: string, createSql: string, copySql: string) => {
        const tmp = oldName + "_new";
        sqlite.exec(createSql.replace(oldName, tmp));
        sqlite.exec(copySql.replace(oldName, oldName).replace("INTO " + tmp, "INTO " + tmp));
        sqlite.exec(`DROP TABLE ${oldName};`);
        sqlite.exec(`ALTER TABLE ${tmp} RENAME TO ${oldName};`);
      };

      // owner_credentials
      sqlite.exec(`CREATE TABLE IF NOT EXISTS owner_credentials_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL UNIQUE REFERENCES workspaces(id),
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO owner_credentials_new SELECT * FROM owner_credentials;`);
      sqlite.exec(`DROP TABLE owner_credentials;`);
      sqlite.exec(`ALTER TABLE owner_credentials_new RENAME TO owner_credentials;`);

      // profiles
      sqlite.exec(`CREATE TABLE IF NOT EXISTS profiles_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL UNIQUE REFERENCES workspaces(id),
        display_name TEXT,
        headline TEXT,
        location TEXT,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        summary TEXT,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO profiles_new SELECT * FROM profiles;`);
      sqlite.exec(`DROP TABLE profiles;`);
      sqlite.exec(`ALTER TABLE profiles_new RENAME TO profiles;`);

      // profile_facts
      sqlite.exec(`CREATE TABLE IF NOT EXISTS profile_facts_new (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id),
        type TEXT NOT NULL,
        key TEXT NOT NULL,
        value_json TEXT NOT NULL,
        source_type TEXT NOT NULL,
        evidence_item_id TEXT,
        confidence TEXT NOT NULL,
        status TEXT NOT NULL,
        confirmed_at TEXT,
        checked_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO profile_facts_new SELECT * FROM profile_facts;`);
      sqlite.exec(`DROP TABLE profile_facts;`);
      sqlite.exec(`ALTER TABLE profile_facts_new RENAME TO profile_facts;`);

      // tracks
      sqlite.exec(`CREATE TABLE IF NOT EXISTS tracks_new (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id),
        type TEXT NOT NULL,
        active TEXT NOT NULL,
        preferences_json TEXT NOT NULL,
        scoring_weights_json TEXT NOT NULL,
        search_strategy_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO tracks_new SELECT * FROM tracks;`);
      sqlite.exec(`DROP TABLE tracks;`);
      sqlite.exec(`ALTER TABLE tracks_new RENAME TO tracks;`);

      // box_workspaces
      sqlite.exec(`CREATE TABLE IF NOT EXISTS box_workspaces_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL UNIQUE REFERENCES workspaces(id),
        root_folder_id TEXT NOT NULL,
        allowed_folder_ids_json TEXT NOT NULL,
        selected_file_ids_json TEXT NOT NULL,
        consent_at TEXT NOT NULL,
        auto_save_enabled INTEGER NOT NULL
      );`);
      sqlite.exec(`INSERT INTO box_workspaces_new SELECT * FROM box_workspaces;`);
      sqlite.exec(`DROP TABLE box_workspaces;`);
      sqlite.exec(`ALTER TABLE box_workspaces_new RENAME TO box_workspaces;`);

      // sessions
      sqlite.exec(`CREATE TABLE IF NOT EXISTS sessions_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO sessions_new SELECT * FROM sessions;`);
      sqlite.exec(`DROP TABLE sessions;`);
      sqlite.exec(`ALTER TABLE sessions_new RENAME TO sessions;`);

      // evidence_files
      sqlite.exec(`CREATE TABLE IF NOT EXISTS evidence_files_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        box_file_id TEXT NOT NULL,
        box_version TEXT NOT NULL,
        folder_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size TEXT NOT NULL,
        checksum TEXT,
        indexed_at TEXT,
        status TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        UNIQUE(workspace_id, box_file_id, box_version)
      );`);
      sqlite.exec(`INSERT INTO evidence_files_new SELECT * FROM evidence_files;`);
      sqlite.exec(`DROP TABLE evidence_files;`);
      sqlite.exec(`ALTER TABLE evidence_files_new RENAME TO evidence_files;`);

      // evidence_items
      sqlite.exec(`CREATE TABLE IF NOT EXISTS evidence_items_new (
        id TEXT PRIMARY KEY,
        evidence_file_id TEXT NOT NULL,
        type TEXT NOT NULL,
        text TEXT NOT NULL,
        source_location_json TEXT NOT NULL,
        confidence TEXT NOT NULL,
        status TEXT NOT NULL,
        content_hash TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO evidence_items_new SELECT * FROM evidence_items;`);
      sqlite.exec(`DROP TABLE evidence_items;`);
      sqlite.exec(`ALTER TABLE evidence_items_new RENAME TO evidence_items;`);

      // opportunities
      sqlite.exec(`CREATE TABLE IF NOT EXISTS opportunities_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL,
        score REAL,
        explanation TEXT,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO opportunities_new SELECT * FROM opportunities;`);
      sqlite.exec(`DROP TABLE opportunities;`);
      sqlite.exec(`ALTER TABLE opportunities_new RENAME TO opportunities;`);

      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_opportunities_workspace ON opportunities(workspace_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_evidence_files_workspace ON evidence_files(workspace_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_profile_facts_profile ON profile_facts(profile_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_tracks_profile ON tracks(profile_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_profiles_workspace ON profiles(workspace_id);`);
    },
  },
  {
    version: 4,
    up: (sqlite) => {
      // sessions
      sqlite.exec(`CREATE TABLE IF NOT EXISTS sessions_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO sessions_new SELECT * FROM sessions;`);
      sqlite.exec(`DROP TABLE sessions;`);
      sqlite.exec(`ALTER TABLE sessions_new RENAME TO sessions;`);

      // evidence_files
      sqlite.exec(`CREATE TABLE IF NOT EXISTS evidence_files_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        box_file_id TEXT NOT NULL,
        box_version TEXT NOT NULL,
        folder_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size TEXT NOT NULL,
        checksum TEXT,
        indexed_at TEXT,
        status TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        UNIQUE(workspace_id, box_file_id, box_version)
      );`);
      sqlite.exec(`INSERT INTO evidence_files_new SELECT * FROM evidence_files;`);
      sqlite.exec(`DROP TABLE evidence_files;`);
      sqlite.exec(`ALTER TABLE evidence_files_new RENAME TO evidence_files;`);

      // evidence_items
      sqlite.exec(`CREATE TABLE IF NOT EXISTS evidence_items_new (
        id TEXT PRIMARY KEY,
        evidence_file_id TEXT NOT NULL REFERENCES evidence_files(id),
        type TEXT NOT NULL,
        text TEXT NOT NULL,
        source_location_json TEXT NOT NULL,
        confidence TEXT NOT NULL,
        status TEXT NOT NULL,
        content_hash TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO evidence_items_new SELECT * FROM evidence_items;`);
      sqlite.exec(`DROP TABLE evidence_items;`);
      sqlite.exec(`ALTER TABLE evidence_items_new RENAME TO evidence_items;`);

      // opportunities
      sqlite.exec(`CREATE TABLE IF NOT EXISTS opportunities_new (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL,
        score REAL,
        explanation TEXT,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`INSERT INTO opportunities_new SELECT * FROM opportunities;`);
      sqlite.exec(`DROP TABLE opportunities;`);
      sqlite.exec(`ALTER TABLE opportunities_new RENAME TO opportunities;`);

      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_opportunities_workspace ON opportunities(workspace_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_evidence_files_workspace ON evidence_files(workspace_id);`);
    },
  },
  {
    version: 5,
    up: (sqlite) => {
      sqlite.exec(`CREATE TABLE IF NOT EXISTS login_throttle (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        count INTEGER NOT NULL DEFAULT 0,
        reset_at TEXT NOT NULL
      );`);
    },
  },
  {
    version: 6,
    up: (sqlite) => {
      sqlite.exec(`CREATE TABLE IF NOT EXISTS onboarding_state (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        current_step INTEGER NOT NULL DEFAULT 1,
        completed_steps_json TEXT NOT NULL DEFAULT '[]',
        draft_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_profile_facts_profile_status ON profile_facts(profile_id, status);`);
    },
  },
  {
    version: 7,
    up: (sqlite) => {
      const boxColumns = sqlite
        .prepare("PRAGMA table_info(box_workspaces)")
        .all() as { name: string }[];
      const boxColumnNames = new Set(boxColumns.map((column) => column.name));
      if (!boxColumnNames.has("connection_state")) {
        sqlite.exec("ALTER TABLE box_workspaces ADD COLUMN connection_state TEXT NOT NULL DEFAULT 'setup';");
      }
      if (!boxColumnNames.has("last_checked_at")) {
        sqlite.exec("ALTER TABLE box_workspaces ADD COLUMN last_checked_at TEXT;");
      }
      if (!boxColumnNames.has("last_error_code")) {
        sqlite.exec("ALTER TABLE box_workspaces ADD COLUMN last_error_code TEXT;");
      }
      if (!boxColumnNames.has("ocr_consent")) {
        sqlite.exec("ALTER TABLE box_workspaces ADD COLUMN ocr_consent INTEGER NOT NULL DEFAULT 0;");
      }

      sqlite.exec(`CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL DEFAULT 'queued',
        available_at TEXT NOT NULL,
        lease_owner TEXT,
        lease_until TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_jobs_state_available ON jobs(state, available_at);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_runs_workspace ON runs(workspace_id, created_at);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS run_jobs (
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        PRIMARY KEY (run_id, job_id)
      );`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS fact_evidence (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        profile_fact_id TEXT NOT NULL REFERENCES profile_facts(id) ON DELETE CASCADE,
        evidence_item_id TEXT NOT NULL REFERENCES evidence_items(id),
        evidence_file_id TEXT NOT NULL REFERENCES evidence_files(id),
        box_version TEXT NOT NULL,
        relationship TEXT NOT NULL CHECK (relationship IN ('supports', 'conflicts')),
        source_location_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(profile_fact_id, evidence_item_id, relationship)
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_fact_evidence_fact ON fact_evidence(profile_fact_id);`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_fact_evidence_file ON fact_evidence(evidence_file_id);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS review_flags (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        detail_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_review_flags_workspace_status ON review_flags(workspace_id, status);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS generated_documents (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        opportunity_id TEXT,
        type TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS generated_document_facts (
        document_id TEXT NOT NULL REFERENCES generated_documents(id) ON DELETE CASCADE,
        profile_fact_id TEXT NOT NULL REFERENCES profile_facts(id),
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        evidence_file_id TEXT,
        box_version TEXT,
        PRIMARY KEY (document_id, profile_fact_id)
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_generated_document_facts_fact ON generated_document_facts(profile_fact_id);`);
    },
  },
  {
    version: 8,
    up: (sqlite) => {
      for (const column of [
        "workspace_id TEXT",
        "account_scope TEXT NOT NULL DEFAULT 'local'",
        "operation TEXT NOT NULL DEFAULT 'unknown'",
        "unit_type TEXT NOT NULL DEFAULT 'request'",
        "reservation_key TEXT",
        "run_id TEXT",
        "status TEXT NOT NULL DEFAULT 'reserved'",
        "estimated_units INTEGER",
        "actual_units INTEGER",
        "policy_revision INTEGER NOT NULL DEFAULT 0",
        "updated_at TEXT",
      ]) {
        sqlite.exec(`ALTER TABLE usage_ledger ADD COLUMN ${column};`);
      }
      sqlite.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_reservation_key ON usage_ledger(reservation_key) WHERE reservation_key IS NOT NULL;`,
      );
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_usage_provider_scope ON usage_ledger(provider, account_scope, unit_type, created_at);`,
      );
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_usage_workspace_run ON usage_ledger(workspace_id, run_id);`,
      );

      sqlite.exec(`CREATE TABLE IF NOT EXISTS provider_policies (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        provider TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        priority INTEGER NOT NULL DEFAULT 100,
        free_only INTEGER NOT NULL DEFAULT 1,
        verified_free INTEGER NOT NULL DEFAULT 0,
        connection_state TEXT NOT NULL DEFAULT 'untested',
        allowed_operations_json TEXT NOT NULL DEFAULT '[]',
        limits_json TEXT NOT NULL DEFAULT '{}',
        verified_at TEXT,
        expires_at TEXT,
        safety_reserve_json TEXT NOT NULL DEFAULT '{}',
        policy_revision INTEGER NOT NULL DEFAULT 1,
        last_checked_at TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, provider)
      );`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS provider_cache (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        provider TEXT NOT NULL,
        operation TEXT NOT NULL,
        cache_key TEXT NOT NULL,
        result_json TEXT NOT NULL,
        policy_revision INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, provider, operation, cache_key)
      );`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS source_observations (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        source_url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        application_url TEXT,
        external_id TEXT,
        excerpt TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        published_at TEXT,
        verified_at TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified',
        primary_source INTEGER NOT NULL DEFAULT 0,
        signal_type TEXT,
        direct_request INTEGER NOT NULL DEFAULT 0,
        UNIQUE (opportunity_id, provider, source_url)
      );`);
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_source_observations_workspace ON source_observations(workspace_id, opportunity_id);`,
      );

      sqlite.exec(`CREATE TABLE IF NOT EXISTS run_steps (
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_key TEXT NOT NULL,
        status TEXT NOT NULL,
        checkpoint_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (run_id, step_key)
      );`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS opportunity_tracks (
        opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        track_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        assessment_json TEXT NOT NULL DEFAULT '{}',
        score REAL,
        priority TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (opportunity_id, track_id)
      );`);

      for (const column of [
        "canonical_url TEXT",
        "external_id TEXT",
        "provider TEXT",
        "type TEXT NOT NULL DEFAULT 'career'",
        "organization TEXT",
        "description TEXT",
        "location TEXT",
        "work_mode TEXT",
        "compensation_json TEXT",
        "published_at TEXT",
        "deadline_at TEXT",
        "first_seen_at TEXT",
        "verified_at TEXT",
        "availability TEXT NOT NULL DEFAULT 'unknown'",
        "classification TEXT",
        "priority TEXT",
        "score_json TEXT",
        "requirements_json TEXT",
        "next_action TEXT",
        "stage TEXT NOT NULL DEFAULT 'new'",
        "updated_at TEXT",
        "version INTEGER NOT NULL DEFAULT 1",
      ]) {
        sqlite.exec(`ALTER TABLE opportunities ADD COLUMN ${column};`);
      }
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_opportunities_identity ON opportunities(workspace_id, provider, external_id);`,
      );
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_opportunities_canonical ON opportunities(workspace_id, canonical_url);`,
      );
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_opportunities_radar ON opportunities(workspace_id, stage, priority, updated_at);`,
      );
    },
  },
  {
    version: 9,
    up(sqlite) {
      for (const column of [
        "project_details_json TEXT NOT NULL DEFAULT '{}'",
        "eligibility_json TEXT NOT NULL DEFAULT '{}'",
        "submission_rules TEXT",
        "deliverables_json TEXT NOT NULL DEFAULT '[]'",
        "contact_json TEXT",
        "signal_kind TEXT",
        "potential_fit INTEGER NOT NULL DEFAULT 0",
      ]) {
        sqlite.exec(`ALTER TABLE opportunities ADD COLUMN ${column};`);
      }
      sqlite.exec(`CREATE TABLE IF NOT EXISTS business_signals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('direct_request', 'inferred_need')),
        title TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        source_url TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        contact_json TEXT,
        service_fit_json TEXT NOT NULL DEFAULT '[]',
        discovery_question TEXT,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_business_signals_workspace ON business_signals(workspace_id, opportunity_id, observed_at);`,
      );
      sqlite.exec(`CREATE TABLE IF NOT EXISTS provider_contributions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        run_id TEXT,
        step_key TEXT,
        provider TEXT NOT NULL,
        operation TEXT NOT NULL,
        decision TEXT NOT NULL,
        reason TEXT NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'started',
        usage_unit TEXT NOT NULL DEFAULT 'request',
        estimated_units INTEGER NOT NULL DEFAULT 0,
        actual_units INTEGER,
        usage_provenance TEXT NOT NULL DEFAULT 'unknown',
        cache_hit INTEGER NOT NULL DEFAULT 0,
        fixture INTEGER NOT NULL DEFAULT 0,
        opportunity_ids_json TEXT NOT NULL DEFAULT '[]',
        observation_ids_json TEXT NOT NULL DEFAULT '[]',
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_contributions_run ON provider_contributions(workspace_id, run_id, created_at);`,
      );
      sqlite.exec(`CREATE TABLE IF NOT EXISTS connector_readiness (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        provider TEXT NOT NULL,
        operation TEXT NOT NULL,
        state TEXT NOT NULL,
        last_probe_at TEXT,
        last_success_at TEXT,
        result_reference TEXT,
        usage_provenance TEXT,
        detail TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, provider, operation)
      );`);
    },
  },
  {
    version: 10,
    up(sqlite) {
      sqlite.exec(`DROP TABLE IF EXISTS verification_tokens;`);
      sqlite.exec(`CREATE TABLE verification_tokens (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        address_hash TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK (purpose IN ('verification', 'unsubscribe')),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        revoked_at TEXT,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_verification_tokens_lookup ON verification_tokens(workspace_id, address_hash, purpose, created_at);`,
      );
      sqlite.exec(`CREATE TABLE IF NOT EXISTS notification_settings (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        address_encrypted TEXT,
        address_hash TEXT,
        address_status TEXT NOT NULL DEFAULT 'unset' CHECK (address_status IN ('unset', 'pending', 'verified')),
        verified_at TEXT,
        consent INTEGER NOT NULL DEFAULT 0,
        consent_at TEXT,
        track_ids_json TEXT NOT NULL DEFAULT '[]',
        min_fit REAL NOT NULL DEFAULT 60,
        exclusions_json TEXT NOT NULL DEFAULT '[]',
        cadence TEXT NOT NULL DEFAULT 'immediate' CHECK (cadence IN ('immediate', 'daily', 'weekly')),
        timezone TEXT NOT NULL DEFAULT 'UTC',
        suppressed INTEGER NOT NULL DEFAULT 0,
        suppression_reason TEXT,
        last_digest_at TEXT,
        next_digest_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE TABLE IF NOT EXISTS notification_items (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        generation_key TEXT NOT NULL,
        track_ids_json TEXT NOT NULL DEFAULT '[]',
        title TEXT NOT NULL,
        match_reasons_json TEXT NOT NULL DEFAULT '[]',
        source_json TEXT NOT NULL DEFAULT '{}',
        score REAL,
        status TEXT NOT NULL DEFAULT 'queued',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workspace_id, opportunity_id, generation_key)
      );`);
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_notification_items_workspace ON notification_items(workspace_id, status, created_at);`,
      );
      sqlite.exec(`CREATE TABLE IF NOT EXISTS notification_outbox (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK (purpose IN ('verification', 'alert', 'digest', 'test')),
        recipient_ref TEXT NOT NULL,
        payload_encrypted TEXT NOT NULL DEFAULT '',
        payload_hash TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('scheduled', 'queued', 'sending', 'accepted', 'delivered', 'failed', 'suppressed', 'unknown', 'canceled')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT,
        window_expires_at TEXT,
        last_error_code TEXT,
        last_error TEXT,
        provider_message_id TEXT,
        accepted_at TEXT,
        delivered_at TEXT,
        last_event_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_notification_outbox_workspace ON notification_outbox(workspace_id, status, created_at);`,
      );
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_notification_outbox_provider_message ON notification_outbox(provider_message_id);`,
      );
      sqlite.exec(`CREATE TABLE IF NOT EXISTS notification_outbox_items (
        outbox_id TEXT NOT NULL REFERENCES notification_outbox(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES notification_items(id) ON DELETE CASCADE,
        PRIMARY KEY (outbox_id, item_id)
      );`);
      sqlite.exec(`CREATE TABLE IF NOT EXISTS notification_webhook_events (
        provider_event_id TEXT PRIMARY KEY,
        provider_message_id TEXT,
        event_type TEXT NOT NULL,
        occurred_at TEXT,
        received_at TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        outcome TEXT NOT NULL
      );`);
    },
  },
  {
    version: 11,
    up: (sqlite) => {
      sqlite.exec(`ALTER TABLE profiles ADD COLUMN ai_processing_consent INTEGER NOT NULL DEFAULT 0;`);

      for (const column of [
        "workspace_id TEXT",
        "version INTEGER NOT NULL DEFAULT 1",
        "document_types_json TEXT NOT NULL DEFAULT '[]'",
        "selections_json TEXT NOT NULL DEFAULT '[]'",
        "requirements_json TEXT NOT NULL DEFAULT '[]'",
        "reason TEXT NOT NULL DEFAULT ''",
        "created_from_packet_id TEXT",
        "updated_at TEXT",
      ]) {
        sqlite.exec(`ALTER TABLE packets ADD COLUMN ${column};`);
      }
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_packets_workspace_opportunity ON packets(workspace_id, opportunity_id, version);`);

      for (const column of [
        "workspace_id TEXT",
        "prompt_version TEXT",
        "evidence_refs_json TEXT NOT NULL DEFAULT '[]'",
        "content_hash TEXT",
        "review_note TEXT",
        "reviewed_at TEXT",
      ]) {
        sqlite.exec(`ALTER TABLE document_revisions ADD COLUMN ${column};`);
      }
      sqlite.exec(
        `UPDATE document_revisions
         SET workspace_id = (SELECT d.workspace_id FROM generated_documents d WHERE d.id = document_revisions.document_id)
         WHERE workspace_id IS NULL;`,
      );
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_document_revisions_document ON document_revisions(document_id, version);`);

      for (const column of [
        "packet_id TEXT",
        "template_version TEXT NOT NULL DEFAULT 'manual-v1'",
      ]) {
        sqlite.exec(`ALTER TABLE generated_documents ADD COLUMN ${column};`);
      }
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_generated_documents_opportunity ON generated_documents(workspace_id, opportunity_id, updated_at);`);

      for (const column of [
        "opportunity_id TEXT",
        "track_id TEXT",
        "version INTEGER NOT NULL DEFAULT 1",
        "created_at TEXT",
      ]) {
        sqlite.exec(`ALTER TABLE pipelines ADD COLUMN ${column};`);
      }
      sqlite.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_pipelines_opportunity_track
         ON pipelines(opportunity_id, track_type) WHERE opportunity_id IS NOT NULL;`,
      );

      for (const column of [
        "opportunity_id TEXT",
        "contact_id TEXT",
        "delivery_state TEXT NOT NULL DEFAULT 'internal'",
        "metadata_json TEXT NOT NULL DEFAULT '{}'",
        "actor_source TEXT",
      ]) {
        sqlite.exec(`ALTER TABLE activities ADD COLUMN ${column};`);
      }
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_activities_opportunity ON activities(workspace_id, opportunity_id, created_at);`);

      for (const column of [
        "opportunity_id TEXT",
        "contact_id TEXT",
        "timezone TEXT NOT NULL DEFAULT 'UTC'",
        "reason TEXT",
        "status TEXT NOT NULL DEFAULT 'open'",
        "created_at TEXT",
        "updated_at TEXT",
        "completed_at TEXT",
        "dismissed_at TEXT",
      ]) {
        sqlite.exec(`ALTER TABLE followups ADD COLUMN ${column};`);
      }
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_followups_workspace_due ON followups(workspace_id, status, due_at);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS contacts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT,
        do_not_contact INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_contacts_opportunity ON contacts(workspace_id, opportunity_id, name);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS document_approvals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        document_id TEXT NOT NULL REFERENCES generated_documents(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        payload_hash TEXT NOT NULL,
        destination TEXT NOT NULL,
        action TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        approved_by TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_document_approvals_document ON document_approvals(workspace_id, document_id, revision);`);

      sqlite.exec(`CREATE TABLE IF NOT EXISTS document_box_uploads (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        document_id TEXT NOT NULL REFERENCES generated_documents(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        destination_folder_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('intent', 'uploading', 'completed', 'uncertain', 'failed')),
        box_file_id TEXT,
        box_version TEXT,
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
      sqlite.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_box_uploads_identity
         ON document_box_uploads(document_id, revision, destination_folder_id, content_hash);`,
      );

      sqlite.exec(`CREATE TABLE IF NOT EXISTS stage_confirmations (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        opportunity_id TEXT NOT NULL,
        pipeline_id TEXT NOT NULL,
        track_type TEXT NOT NULL,
        stage TEXT NOT NULL,
        confirmed_at TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL
      );`);
      sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_stage_confirmations_pipeline ON stage_confirmations(workspace_id, pipeline_id, created_at);`);
    },
  },
  {
    version: 12,
    up(sqlite) {
      const addColumn = (table: string, column: string, definition: string) => {
        const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
        if (!columns.some((item) => item.name === column)) {
          sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
        }
      };

      addColumn("jobs", "lease_token", "TEXT");
      addColumn("agent_activity", "workspace_id", "TEXT");
      addColumn("agent_activity", "run_id", "TEXT");
      addColumn("agent_activity", "step_key", "TEXT");
      addColumn("agent_activity", "artifact_refs_json", "TEXT NOT NULL DEFAULT '[]'");
      addColumn("run_steps", "step_name", "TEXT NOT NULL DEFAULT ''");
      addColumn("run_steps", "duration_ms", "INTEGER NOT NULL DEFAULT 0");
      addColumn("run_steps", "input_json", "TEXT NOT NULL DEFAULT '{}'");
      addColumn("run_steps", "output_json", "TEXT NOT NULL DEFAULT '{}'");
      addColumn("run_steps", "artifact_refs_json", "TEXT NOT NULL DEFAULT '[]'");
      addColumn("run_steps", "error", "TEXT");
      addColumn("run_steps", "attempt", "INTEGER NOT NULL DEFAULT 0");

      for (const [column, definition] of [
        ["instruction", "TEXT"],
        ["track_ids_json", "TEXT NOT NULL DEFAULT '[]'"],
        ["budget_json", "TEXT NOT NULL DEFAULT '{}'"],
        ["plan_json", "TEXT NOT NULL DEFAULT '[]'"],
        ["status_detail", "TEXT"],
        ["pause_requested", "INTEGER NOT NULL DEFAULT 0"],
        ["cancel_requested", "INTEGER NOT NULL DEFAULT 0"],
        ["started_at", "TEXT"],
        ["finished_at", "TEXT"],
        ["result_json", "TEXT NOT NULL DEFAULT '{}'"],
      ] as const) {
        addColumn("runs", column, definition);
      }

      for (const [column, definition] of [
        ["kind", "TEXT NOT NULL DEFAULT 'due_work'"],
        ["timezone", "TEXT NOT NULL DEFAULT 'UTC'"],
        ["revision", "INTEGER NOT NULL DEFAULT 1"],
        ["automation_id", "TEXT"],
        ["platform_status", "TEXT NOT NULL DEFAULT 'pending'"],
        ["last_error", "TEXT"],
        ["replacement_json", "TEXT"],
        ["last_window_key", "TEXT"],
      ] as const) {
        addColumn("schedules", column, definition);
      }

      for (const [column, definition] of [
        ["outcome_type", "TEXT NOT NULL DEFAULT 'confirmed'"],
        ["details_json", "TEXT NOT NULL DEFAULT '{}'"],
        ["amount_cents", "INTEGER"],
        ["currency", "TEXT"],
      ] as const) {
        addColumn("outcomes", column, definition);
      }

      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_outcomes_workspace_date ON outcomes(workspace_id, confirmed, recorded_at);`,
      );
      sqlite.exec(
        `CREATE INDEX IF NOT EXISTS idx_schedules_workspace ON schedules(workspace_id, enabled);`,
      );
    },
  },
];

export function applyMigrations(sqlite: Database.Database, filePath: string): void {
  ensureSchemaMigrationsTable(sqlite);
  const current = getSchemaVersion(sqlite);
  if (current > CURRENT_SCHEMA_VERSION) {
    throw new Error(`Database schema version ${current} is newer than application supports (${CURRENT_SCHEMA_VERSION})`);
  }
  const pending = MIGRATIONS.filter((m) => m.version > current).sort((a, b) => a.version - b.version) as { version: number; up: (sqlite: Database.Database) => void }[];
  if (pending.length === 0) return;
  const backupPath = filePath + ".backup";
  try { fs.rmSync(backupPath, { force: true }); } catch {}
  // VACUUM INTO produces a transactionally consistent snapshot that includes
  // committed WAL data, even with concurrent connections.
  sqlite.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
  for (const m of pending) {
    const tx = sqlite.transaction(() => {
      m.up(sqlite);
      sqlite.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(m.version, new Date().toISOString());
    });
    tx();
  }
}
