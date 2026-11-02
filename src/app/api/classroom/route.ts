import {
  ClassroomRequestError,
  parseCreateClassroomRequest,
} from "@/lib/classroom-boundaries";
import { CREATE_SESSION_ERROR_CODES } from "@/lib/classroom-contract";
import { isLiveDisabled } from "@/lib/classroom-mode";
import { t } from "@/lib/i18n";
import type { ClassroomApiResponse } from "@/lib/classroom-types";
import { getClassroomRuntime } from "@/server/classroom-runtime-instance";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string): Response {
  const body: ClassroomApiResponse = { ok: false, error: { code, message } };
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/**
 * Creates a session in the mode the client asked for. The mode is fixed here and never switched:
 * a replay session cannot become a paid one later.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "INVALID_JSON", "The create request was not valid JSON.");
  }
  let input;
  try {
    input = parseCreateClassroomRequest(body);
  } catch (error) {
    if (error instanceof ClassroomRequestError) {
      return errorResponse(400, error.code, error.message);
    }
    return errorResponse(
      400,
      "INVALID_CREATE_REQUEST",
      error instanceof Error ? error.message : "The create request was invalid.",
    );
  }
  if (input.mode === "live" && isLiveDisabled(process.env)) {
    return errorResponse(409, CREATE_SESSION_ERROR_CODES.liveDisabled, t("server.liveDisabled"));
  }
  const response: ClassroomApiResponse = {
    ok: true,
    outcome: {
      kind: "snapshot",
      snapshot: getClassroomRuntime().create(input),
    },
  };
  return Response.json(response, { headers: { "cache-control": "no-store" } });
}
