import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import { stageJson } from "@/lib/stage-http";
import { geminiStageErrorResponse } from "@/modules/gemini/errors";
import { recordGeminiConsent } from "@/modules/gemini/postgres";
import { GEMINI_CONSENT_POLICY_VERSION } from "@/modules/gemini/runtime";

const consentSchema = z
  .object({
    action: z.enum(["grant", "withdraw"]),
    policyVersion: z.string().trim().min(1).max(80),
  })
  .strict();

export async function POST(request: Request) {
  const gate = await requireStageOwner(request, { csrf: true });
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const body = await request.json().catch(() => null);
  const parsed = consentSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Choose grant or withdraw with the current policy." }, 422);
  }
  if (parsed.data.policyVersion !== GEMINI_CONSENT_POLICY_VERSION) {
    return stageJson(
      {
        error:
          "The consent policy changed. Reload and review the current policy before continuing.",
        code: "POLICY_VERSION_MISMATCH",
      },
      409,
    );
  }
  try {
    const consent = await recordGeminiConsent(
      getPostgresStagingPool(),
      gate.session,
      parsed.data.action,
      parsed.data.policyVersion,
    );
    return stageJson({ consent });
  } catch (error) {
    return geminiStageErrorResponse(error);
  }
}
