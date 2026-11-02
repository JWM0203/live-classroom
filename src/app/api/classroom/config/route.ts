import { CLASSROOM_CONFIG, H3_MAX_CONFIG, sceneCountForDuration } from "@/lib/classroom-config";
import { isLiveDisabled, resolvePricing } from "@/lib/classroom-mode";
import { resolveLessonLanguage } from "@/lib/lesson-language";
import type { ClassroomConfigResponse } from "@/lib/classroom-contract";
import { falKeyConfigured } from "@/server/classroom-runtime-instance";

export const runtime = "nodejs";

/**
 * What the lobby needs before it can create a session: whether the live entrance is open, what a
 * lesson would cost, and which model would render it. Never carries the key itself.
 */
export async function GET(): Promise<Response> {
  const body: ClassroomConfigResponse = {
    ok: true,
    config: {
      keyConfigured: falKeyConfigured(),
      liveDisabled: isLiveDisabled(process.env),
      lessonLanguage: resolveLessonLanguage(process.env.CLASSROOM_LANGUAGE),
      pricing: resolvePricing(
        process.env,
        CLASSROOM_CONFIG.clipDurationSeconds,
        sceneCountForDuration(60),
      ),
      model: H3_MAX_CONFIG.endpoint,
      resolution: H3_MAX_CONFIG.resolution,
    },
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
