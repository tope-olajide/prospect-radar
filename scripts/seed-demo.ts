import { findOwnerCredential } from "@/modules/auth";
import { getDatabase } from "@/lib/db";
import { upsertOwnerCredentials } from "@/lib/seed";
import { DEMO_WORKSPACE_NAME, seedDemoWorkspace } from "@/lib/demo-seed";

function parseArguments(argv: string[]): { username: string } {
  let username = "demo-owner";
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--username") username = argv[index + 1] ?? "";
  }
  return { username: username.trim() };
}

async function main() {
  const { username } = parseArguments(process.argv.slice(2));
  if (!username) throw new Error("A demo username is required.");
  const { sqlite } = getDatabase();
  let credential = findOwnerCredential(sqlite, username);
  if (credential) {
    const workspace = sqlite
      .prepare("SELECT name FROM workspaces WHERE id = ?")
      .get(credential.workspaceId) as { name: string } | undefined;
    if (workspace?.name !== DEMO_WORKSPACE_NAME) {
      throw new Error(
        "Refusing to seed a workspace that is not clearly labelled Demo — Sample Data. Use a dedicated demo account.",
      );
    }
  } else {
    const password = process.env.PROSPECT_RADAR_SEED_PASSWORD;
    if (!password) {
      throw new Error("Set PROSPECT_RADAR_SEED_PASSWORD for the new demo owner.");
    }
    const result = await upsertOwnerCredentials(username, password);
    if (!result.created) {
      throw new Error("The demo owner could not be created.");
    }
    credential = findOwnerCredential(sqlite, username);
  }
  if (!credential) throw new Error("The demo owner credential is missing.");

  const workspaceId = credential.workspaceId;
  const workspace = sqlite
    .prepare("SELECT name FROM workspaces WHERE id = ?")
    .get(workspaceId) as { name: string } | undefined;
  if (workspace?.name !== DEMO_WORKSPACE_NAME) {
    sqlite
      .prepare("UPDATE workspaces SET name = ? WHERE id = ?")
      .run(DEMO_WORKSPACE_NAME, workspaceId);
  }
  const seeded = seedDemoWorkspace(sqlite, workspaceId);
  console.log(
    JSON.stringify({
      workspaceId,
      username,
      label: DEMO_WORKSPACE_NAME,
      opportunities: seeded.opportunities,
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Demo seed failed.");
  process.exitCode = 1;
});
