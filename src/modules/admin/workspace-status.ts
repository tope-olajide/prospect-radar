import type { PoolClient } from "pg";

/**
 * Read the operational suspension flag for one workspace. Uses the narrow
 * SECURITY DEFINER SQL predicate so it works in tenant, worker and global
 * transactions without widening tenant RLS.
 */
export async function isWorkspaceSuspended(
  client: Pick<PoolClient, "query">,
  workspaceId: string,
): Promise<boolean> {
  const result = await client.query<{ suspended: boolean }>(
    "SELECT workspace_is_suspended($1) AS suspended",
    [workspaceId],
  );
  return Boolean(result.rows[0]?.suspended);
}

export async function assertWorkspaceActive(
  client: Pick<PoolClient, "query">,
  workspaceId: string,
): Promise<void> {
  if (await isWorkspaceSuspended(client, workspaceId)) {
    throw new WorkspaceSuspendedError();
  }
}

export class WorkspaceSuspendedError extends Error {
  constructor(message = "This workspace is suspended.") {
    super(message);
    this.name = "WorkspaceSuspendedError";
  }
}
