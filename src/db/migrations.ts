import Database from "better-sqlite3";
import fs from "node:fs";

export const CURRENT_SCHEMA_VERSION = 6;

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
      sqlite.exec(`CREATE TABLE IF NOT EXISTS onboarding_progress (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
        step TEXT NOT NULL,
        data_json TEXT NOT NULL DEFAULT '{}',
        completed INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );`);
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
