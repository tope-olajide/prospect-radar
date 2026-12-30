import Database from "better-sqlite3";
import path from "node:path";

/**
 * Browser tests share one isolated SQLite database. Reset the onboarding
 * slice's workspace data before a flow so specs do not depend on test order.
 */
export function resetOnboardingData(): void {
  const dataDir = path.resolve(".playwright-data");
  const sqlite = new Database(path.join(dataDir, "prospect-radar.sqlite"));
  try {
    const owner = sqlite
      .prepare("SELECT workspace_id FROM owner_credentials LIMIT 1")
      .get() as { workspace_id: string } | undefined;
    if (!owner) return;
    sqlite.transaction(() => {
      sqlite.prepare("DELETE FROM login_throttle").run();
      sqlite.prepare("DELETE FROM onboarding_state WHERE workspace_id = ?").run(owner.workspace_id);
      sqlite
        .prepare("DELETE FROM tracks WHERE profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)")
        .run(owner.workspace_id);
      sqlite
        .prepare("DELETE FROM profile_facts WHERE profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)")
        .run(owner.workspace_id);
    })();
  } finally {
    sqlite.close();
  }
}
