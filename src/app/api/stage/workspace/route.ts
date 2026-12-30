import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  hasValidStageCsrf,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  readStagingWorkspace,
  renameStagingWorkspace,
  workspaceNameSchema,
} from "@/modules/auth/postgres";

function workspacePayload(workspace: {
  id: string;
  name: string;
  email?: string | null;
  username?: string | null;
}) {
  return {
    workspace: { id: workspace.id, name: workspace.name },
  };
}

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);

  const workspace = await readStagingWorkspace(getPostgresStagingPool(), session);
  if (!workspace) return stageJson({ error: "Unauthorized" }, 401);
  return stageJson({
    ...workspacePayload(workspace),
    account: { email: workspace.email, username: workspace.username },
  });
}

export async function PATCH(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;

  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }

  const body = await request.json().catch(() => null);
  const parsed = workspaceNameSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Workspace name must be 2 to 120 characters" }, 422);
  }

  const workspace = await renameStagingWorkspace(
    getPostgresStagingPool(),
    session,
    parsed.data.name,
  );
  if (!workspace) return stageJson({ error: "Workspace not found" }, 404);
  return stageJson(workspacePayload(workspace));
}
