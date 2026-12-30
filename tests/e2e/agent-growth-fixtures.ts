import Database from "better-sqlite3";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import path from "node:path";
import { approveAgentRun, createAgentRun } from "@/agent/runtime";

function withDatabase(work: (sqlite: Database.Database) => void): void {
  const sqlite = new Database(path.join(path.resolve(".playwright-data"), "prospect-radar.sqlite"));
  sqlite.pragma("foreign_keys = ON");
  try {
    work(sqlite);
  } finally {
    sqlite.close();
  }
}

function owner(sqlite: Database.Database): { workspaceId: string; profileId: string } {
  const row = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
    | { workspace_id: string }
    | undefined;
  if (!row) throw new Error("Owner must be seeded before agent/growth fixtures.");
  const profile = sqlite
    .prepare("SELECT id FROM profiles WHERE workspace_id = ? LIMIT 1")
    .get(row.workspace_id) as { id: string } | undefined;
  if (!profile) throw new Error("Owner profile missing.");
  return { workspaceId: row.workspace_id, profileId: profile.id };
}

export interface WorkerProcess {
  close(): Promise<void>;
}

export function startWorkerProcess(): WorkerProcess {
  const child: ChildProcess = spawn(
    process.execPath,
    [path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"), "src/jobs/worker.ts"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PROSPECT_RADAR_DATA_DIR: path.resolve(".playwright-data"),
      },
      stdio: "ignore",
    },
  );
  return {
    async close() {
      if (child.exitCode !== null) return;
      if (process.platform === "win32" && child.pid) {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        return;
      }
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2_000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

export function seedHeldQueuedAgentRun(): string {
  let runId = "";
  withDatabase((sqlite) => {
    const { workspaceId } = owner(sqlite);
    const run = createAgentRun(sqlite, {
      workspaceId,
      trackIds: ["career"],
      instruction: "Review the workspace without sending anything.",
    });
    approveAgentRun(sqlite, workspaceId, run.id);
    runId = run.id;
    sqlite
      .prepare(
        `UPDATE jobs SET available_at = ?
         WHERE id IN (SELECT job_id FROM run_jobs WHERE run_id = ?)`,
      )
      .run(new Date(Date.now() + 60 * 60 * 1000).toISOString(), run.id);
  });
  return runId;
}

export function resetAgentData(): void {
  withDatabase((sqlite) => {
    const { workspaceId } = owner(sqlite);
    sqlite.transaction(() => {
      sqlite
        .prepare(
          "DELETE FROM run_steps WHERE run_id IN (SELECT id FROM runs WHERE workspace_id = ? AND kind = 'agent')",
        )
        .run(workspaceId);
      sqlite
        .prepare(
          "DELETE FROM run_jobs WHERE run_id IN (SELECT id FROM runs WHERE workspace_id = ? AND kind = 'agent')",
        )
        .run(workspaceId);
      sqlite.prepare("DELETE FROM runs WHERE workspace_id = ? AND kind = 'agent'").run(workspaceId);
      sqlite
        .prepare("DELETE FROM jobs WHERE workspace_id = ? AND kind IN ('agent.execute','scheduled.tick')")
        .run(workspaceId);
      sqlite.prepare("DELETE FROM agent_activity WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM agent_controls WHERE workspace_id = ?").run(workspaceId);
    })();
  });
}

export function ensureActiveCareerTrack(): void {
  ensureActiveTracks(["career"]);
}

export function ensureActiveTracks(types: Array<"career" | "client" | "project">): void {
  withDatabase((sqlite) => {
    const { profileId } = owner(sqlite);
    const now = new Date().toISOString();
    for (const type of types) {
      const existing = sqlite
        .prepare("SELECT id FROM tracks WHERE profile_id = ? AND type = ?")
        .get(profileId, type) as { id: string } | undefined;
      if (existing) {
        sqlite.prepare("UPDATE tracks SET active = '1', updated_at = ? WHERE id = ?").run(now, existing.id);
        continue;
      }
      sqlite
        .prepare(
          `INSERT INTO tracks
           (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
           VALUES (?, ?, ?, '1', '{}', '{}', '{}', ?)`,
        )
        .run(`agent-${type}-track`, profileId, type, now);
    }
  });
}

export function resetGrowthData(): void {
  withDatabase((sqlite) => {
    const { workspaceId } = owner(sqlite);
    sqlite.transaction(() => {
      sqlite.prepare("DELETE FROM outcomes WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM schedules WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM activities WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM followups WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM pipelines WHERE workspace_id = ?").run(workspaceId);
      sqlite.prepare("DELETE FROM opportunities WHERE workspace_id = ?").run(workspaceId);
    })();
  });
}

export function seedGrowthData(): void {
  withDatabase((sqlite) => {
    const { workspaceId } = owner(sqlite);
    const now = new Date().toISOString();
    const insert = sqlite.prepare(
      `INSERT INTO opportunities
       (id, workspace_id, title, url, source, status, created_at, canonical_url, external_id, provider, type,
        organization, description, location, work_mode, compensation_json, published_at, deadline_at,
        first_seen_at, availability, priority, score_json, next_action, stage, updated_at, version,
        eligibility_json, deliverables_json, submission_rules, signal_kind, potential_fit, contact_json)
       VALUES (?, ?, ?, ?, 'fixture', 'open', ?, ?, ?, 'fixture', 'career', 'Example Studio',
        'Accessible React and TypeScript products.', 'Remote', 'remote', NULL, NULL, ?, ?, 'open',
        'High', '{}', 'Review the source.', 'new', ?, 1, ?, '[]', NULL, NULL, 0, NULL)`,
    );
    for (const [id, title, requirements] of [
      ["growth-role-1", "Growth React lead", ["React", "TypeScript"]],
      ["growth-role-2", "Growth design engineer", ["React", "Figma"]],
    ] as const) {
      insert.run(
        id,
        workspaceId,
        title,
        `https://example.com/${id}`,
        now,
        `https://example.com/${id}`,
        id,
        new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        now,
        now,
        JSON.stringify({ requirements }),
      );
    }
    sqlite
      .prepare(
        `INSERT INTO outcomes
         (id, workspace_id, opportunity_id, track_type, source, confirmed, recorded_at,
          outcome_type, details_json, amount_cents, currency)
         VALUES ('growth-outcome-1', ?, 'growth-role-1', 'career', 'fixture', 1, ?, 'won',
          '{"note":"Signed fixture agreement","actor":"owner_confirmed"}', 250000, 'NGN')`,
      )
      .run(workspaceId, now);
    sqlite
      .prepare(
        `INSERT INTO schedules
         (id, workspace_id, kind, cron, timezone, enabled, revision, platform_status)
         VALUES (?, ?, 'due_work', '0 9 * * *', 'UTC', 1, 1, 'pending')`,
      )
      .run(workspaceId, workspaceId);
  });
}
