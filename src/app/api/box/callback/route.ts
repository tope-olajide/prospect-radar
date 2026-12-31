import { NextResponse } from "next/server";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { BoxOAuthError } from "@/integrations/box/oauth";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  boxStagingRestrictedForWorkspace,
  completeStagingBoxConnect,
  getStagingBoxProvider,
} from "@/modules/box/postgres";

function resultRedirect(request: Request, result: string): NextResponse {
  const url = new URL("/workspace/box", request.url);
  url.searchParams.set("box", result);
  return NextResponse.redirect(url, {
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}

export async function GET(request: Request) {
  const gate = await requireStageOwner(request);
  if (isStageOwnerGateFailure(gate)) return gate.response;
  if (boxStagingRestrictedForWorkspace(gate.session.workspaceId)) {
    return resultRedirect(request, "restricted");
  }
  const provider = getStagingBoxProvider(gate.session.workspaceId);
  if (!provider) {
    return NextResponse.redirect(new URL("/workspace/box?box=unavailable", request.url), {
      headers: { "Cache-Control": "no-store" },
    });
  }
  const url = new URL(request.url);
  if (url.searchParams.get("error")) return resultRedirect(request, "denied");
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (!state || !code || state.length > 256 || code.length > 2048) {
    return resultRedirect(request, "invalid");
  }
  try {
    await completeStagingBoxConnect(
      getPostgresStagingPool(),
      gate.session,
      provider,
      { state, code },
    );
    return resultRedirect(request, "connected");
  } catch (error) {
    const codeName =
      error instanceof BoxOAuthError ? error.code : "BOX_OPERATION_FAILED";
    return resultRedirect(request, codeName.toLowerCase());
  }
}
