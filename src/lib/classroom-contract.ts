// Shared contract between the server routes and the client pages. Both sides import from here so
// the recording library, the config endpoint and the per-session mode agree on one shape.
// No runtime code, no environment access: types and a few constants only.

/** How a classroom session behaves; fixed when the session is created, never switched afterwards. */
export type SessionMode = "replay" | "live";

export type RecordingKind =
  /** lesson.json present and every planned clip saved: plays as a full lesson */
  | "lesson"
  /** lesson.json present but some clips missing: plays with gaps announced */
  | "partial"
  /** no lesson plan, one or more scene clips (e.g. a single test clip): plays as a 1-scene lesson */
  | "clip";

export type RecordingSource = "live" | "clip-test" | "unknown";

export type RecordingLanguage = "zh-CN" | "en";

/** One entry of the replay library. Never carries prompts, provider URLs or keys. */
export type RecordingSummary = Readonly<{
  /** recordings/<id> directory name; valid ClassroomSessionId characters only */
  id: string;
  kind: RecordingKind;
  source: RecordingSource;
  title: string;
  topic: string;
  language: RecordingLanguage;
  /** planned scenes (lesson.targetSceneCount, or the number of clips for a clip-only folder) */
  sceneCount: number;
  /** scene-NN.mp4 files actually present */
  availableClips: number;
  clipSeconds: number;
  /** ISO timestamp from the first scene sidecar, or null */
  savedAt: string | null;
  /** same-origin URL of the first clip, for a poster frame via <video preload="metadata"> */
  thumbnailUrl: string;
  preparedBy: string | null;
}>;

export type RecordingsResponse = Readonly<{ ok: true; recordings: readonly RecordingSummary[] }>;

export type ClassroomPricing = Readonly<{
  rateUsdPerSecond: number;
  clipSeconds: number;
  lessonClips: number;
  lessonSeconds: number;
  clipUsd: number;
  lessonUsd: number;
  /** ISO timestamp the operator last confirmed the rate against fal's pricing page, or null */
  confirmedAt: string | null;
}>;

/** GET /api/classroom/config — what the pages need before creating a session. */
export type ClassroomConfigStatus = Readonly<{
  /** FAL_KEY present on the server (never the key itself) */
  keyConfigured: boolean;
  /** CLASSROOM_DISABLE_LIVE=1: the live entrance is closed on this machine */
  liveDisabled: boolean;
  /** CLASSROOM_LANGUAGE: language the planner writes narration in */
  lessonLanguage: RecordingLanguage;
  pricing: ClassroomPricing;
  model: string;
  resolution: string;
}>;

export type ClassroomConfigResponse = Readonly<{ ok: true; config: ClassroomConfigStatus }>;

/** Error codes the create-session route returns besides the upstream INVALID_* ones. */
export const CREATE_SESSION_ERROR_CODES = {
  liveDisabled: "LIVE_DISABLED",
  modeRequired: "MODE_REQUIRED",
} as const;

export const SESSION_MODES: readonly SessionMode[] = ["replay", "live"];

export function isSessionMode(value: unknown): value is SessionMode {
  return value === "replay" || value === "live";
}
