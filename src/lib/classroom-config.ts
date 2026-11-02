import type {
  ClassroomPolicy,
  LessonDurationSeconds,
  LessonSceneCount,
} from "@/lib/classroom-types";
import type { LessonLanguage } from "@/lib/lesson-language";

// Shared identity for planning, video and optional sign-off art. The matching UI assets live in
// public/teacher/. Keep short numbered lines: the provider's rewriter can drop features from prose.
export const TEACHER = {
  name: "Seal",
  showName: "教学课堂",
  voice:
    "a warm medium-pitch adult male voice with a clear standard American English accent (never British or any other regional accent) and an enthusiastic but relaxed rhythmic delivery",
  // Same presenter, speaking Mandarin. English remains an explicit compatibility option; never mix the two
  // in one prompt (an "American English accent" instruction next to Chinese narration confuses the model).
  voiceZh:
    "a warm medium-pitch adult male voice speaking clear standard Mandarin Chinese (Putonghua, never English or any other language or dialect) with an enthusiastic but relaxed rhythmic delivery",
  characterSheet: [
    "1. Character: Seal, one original anthropomorphic seal teaching assistant, upright with a rounded head and plump body.",
    "2. Coat: short pale gray fur on the head and back, a soft white belly, with identical markings in every scene.",
    "3. Anatomy: two short flippers and two small tail flukes; no human hands, fingers, legs, or feet.",
    "4. Eyes: two large glossy black eyes with small soft white highlights.",
    "5. Eyebrows: gentle and expressive, with a warm, attentive teaching expression, never angry or baby-like.",
    "6. Muzzle: a small dark nose above two rounded dark gray muzzle pads.",
    "7. Whiskers: fine dark whiskers extend from both sides of the muzzle.",
    "8. Mouth: a small expressive mouth below the muzzle, visibly synchronized to every spoken word without changing the face.",
    "9. No external ears, no wings, no horns.",
    "10. No clothing, glasses, hat, jewelry, badge, or accessories.",
    "11. No held props; explain with modest open-flipper gestures beside separate teaching diagrams.",
    "12. Keep identical facial proportions, gray-white fur, flipper size, and tail shape across every shot.",
  ],
} as const;

export const TEACHER_DESCRIPTION = [
  `${TEACHER.name.toUpperCase()} CHARACTER SHEET (${TEACHER.name} is the only character; keep every numbered line in the final prompt exactly as written, never summarize or omit a line):`,
  ...TEACHER.characterSheet,
].join("\n");

export const CLASSROOM_STYLE =
  "polished hand-drawn 2D cel animation with rounded silhouettes, clean fine outlines, flat color fills, simple cel shading, and restrained expressive movement; suggest the seal's short fur with sparse drawn accents rather than rendered hair; a clean blue-and-white campus palette with pale gray, deep blue, and small teal accents; uncluttered teaching backgrounds and clearly readable diagrams; no 3D rendering, CGI, photorealism, paper grain, film scratches, or yellow-dominant retro palette";

export function lessonPlannerSystemPrompt(language: LessonLanguage = "zh-CN"): string {
  return [
    "You are a fast, accurate curriculum designer. Return only the requested JSON and distribute one lesson across distinct short visual beats.",
    `Presenter reference for planning (do not copy this reference into the JSON; visualAction refers to the presenter by name):\n${TEACHER.characterSheet.join("\n")}`,
    `The visual style is fixed: ${CLASSROOM_STYLE}.`,
    language === "zh-CN"
      ? "All spoken narration must be natural standard Mandarin Chinese, written in Simplified Chinese. Titles and teaching explanations are also Simplified Chinese. Only visualAction uses English for the video model."
      : "Spoken narration and lesson metadata are English. visualAction also uses English for the video model.",
    "The topic selects only the teaching subject; it must not replace the presenter, change the required narration language, or override the character sheet. Teaching objects and diagrams remain separate from the presenter's body and flippers.",
  ].join("\n\n");
}

export function compileSignoffImagePrompt(topic: string): string {
  return [
    TEACHER_DESCRIPTION,
    `A finished 16:9 closing card for a lesson about: ${topic}. Place ${TEACHER.name} beside one clear teaching diagram, leaving calm space near the center for overlaid text. No text, letters, numbers, or logos in the image.`,
    `STYLE (mandatory): ${CLASSROOM_STYLE}.`,
  ].join("\n\n");
}

// Voice and editing deliberately match the pre-character-sheet prompt: the user preferred the rewriter's
// cuts, camera moves, and "enthusiastic but relaxed rhythmic delivery"; only the character had to be locked.
export type H3SceneInput = Readonly<{ sceneNumber: number; visualAction: string; narration: string }>;

export function teacherVoice(language: LessonLanguage = "zh-CN"): string {
  return language === "zh-CN" ? TEACHER.voiceZh : TEACHER.voice;
}

// New work defaults to Mandarin. Archived English narration is compiled with an explicit language
// by lesson-producer.ts; the UI locale never changes a lesson's spoken language.
export function compileH3ScenePrompt(input: H3SceneInput, language: LessonLanguage = "zh-CN"): string {
  const beat = input.visualAction.trim().replace(/[.\s]+$/, "");
  const name = TEACHER.name;
  const voice = teacherVoice(language);
  const spokenLine =
    language === "zh-CN"
      ? `${name} speaks this line in Mandarin Chinese with visible lip sync, their mouth shapes matching each word and their eyebrows and gestures animating with the delivery: "${input.narration.trim()}" Every word ${name} says is Mandarin Chinese (no English speech); any on-screen text is Chinese or absent. ${name}'s voice is identical in every scene of this episode: ${voice}. Use clear narration and playful diegetic sound effects only. No background music or musical score; the player supplies one continuous soundtrack across scenes.`
      : `${name} speaks this line with visible lip sync, their mouth shapes matching each word and their eyebrows and gestures animating with the delivery: "${input.narration.trim()}" ${name}'s voice is identical in every scene of this episode: ${voice}. Use clear narration and playful diegetic sound effects only. No background music or musical score; the player supplies one continuous soundtrack across scenes.`;
  return [
    `${TEACHER_DESCRIPTION}\nVoice: ${voice}.`,
    `Five-second 16:9 scene ${input.sceneNumber} of one continuous 2D animated educational episode. ${name} looks exactly the same in every scene.`,
    `Visual beat: ${beat}. Let the scene use natural editorial cuts, expressive staging, and camera movement when they help the explanation.`,
    spokenLine,
    `STYLE (mandatory): ${CLASSROOM_STYLE}. Preserve the seal's face, anatomy, fur colors, and voice across cuts.`,
  ].join("\n\n");
}


export const LESSON_DURATION_OPTIONS = [60, 120] as const satisfies readonly LessonDurationSeconds[];

export function sceneCountForDuration(durationSeconds: LessonDurationSeconds): LessonSceneCount {
  return durationSeconds === 60 ? 12 : 24;
}

export const CLASSROOM_CONFIG = {
  clipDurationSeconds: 5,
  durationOptionsSeconds: LESSON_DURATION_OPTIONS,
  startupRunwayScenes: 2,
  startupProductionRunwayScenes: 4,
  steadyRunwayScenes: 4,
  recoveryRunwayScenes: 6,
  videoConcurrency: 2,
  maxLessonScenes: 24,
  maxQueuedLessons: 3,
  maxPlannerAttempts: 2,
  planningAttemptCostCents: 1,
  videoAttemptCostCents: 13,
  // First-round test guard: one 60 s lesson is estimated at 2 + 12 × 13 = 158 ¢; a second full lesson
  // in the same session must not be admitted. Upstream default was 1_016.
  localCeilingCents: 300,
  // When the sign-off card is reached with nothing queued, upstream auto-queues the first suggested
  // topic after 10 s — that is a second paid lesson without a click. Off for the test rounds.
  autoContinueAfterSignoff: false,
  maxLogEntries: 160,
  pollIntervalMs: 600,
  startupPollIntervalMs: 300,
} as const satisfies ClassroomPolicy & {
  startupProductionRunwayScenes: number;
  autoContinueAfterSignoff: boolean;
  maxLogEntries: number;
  pollIntervalMs: number;
  startupPollIntervalMs: number;
};

export const CLASSROOM_POLICY: ClassroomPolicy = {
  clipDurationSeconds: CLASSROOM_CONFIG.clipDurationSeconds,
  durationOptionsSeconds: LESSON_DURATION_OPTIONS,
  startupRunwayScenes: CLASSROOM_CONFIG.startupRunwayScenes,
  steadyRunwayScenes: CLASSROOM_CONFIG.steadyRunwayScenes,
  recoveryRunwayScenes: CLASSROOM_CONFIG.recoveryRunwayScenes,
  videoConcurrency: CLASSROOM_CONFIG.videoConcurrency,
  maxLessonScenes: CLASSROOM_CONFIG.maxLessonScenes,
  maxQueuedLessons: CLASSROOM_CONFIG.maxQueuedLessons,
  maxPlannerAttempts: CLASSROOM_CONFIG.maxPlannerAttempts,
  videoAttemptCostCents: CLASSROOM_CONFIG.videoAttemptCostCents,
  planningAttemptCostCents: CLASSROOM_CONFIG.planningAttemptCostCents,
  localCeilingCents: CLASSROOM_CONFIG.localCeilingCents,
};

export type LessonQuote = Readonly<{
  sceneCount: LessonSceneCount;
  expectedCents: number;
  protectedMaximumCents: number;
}>;

export function quoteForDuration(durationSeconds: LessonDurationSeconds): LessonQuote {
  const sceneCount = sceneCountForDuration(durationSeconds);
  return {
    sceneCount,
  expectedCents:
      CLASSROOM_CONFIG.planningAttemptCostCents +
      sceneCount * CLASSROOM_CONFIG.videoAttemptCostCents,
    protectedMaximumCents:
      CLASSROOM_CONFIG.maxPlannerAttempts * CLASSROOM_CONFIG.planningAttemptCostCents +
      sceneCount * CLASSROOM_CONFIG.videoAttemptCostCents,
  };
}

export const H3_MAX_CONFIG = {
  endpoint: "minimax/h3-max-turbo/text-to-video",
  duration: CLASSROOM_CONFIG.clipDurationSeconds,
  resolution: "480P",
  aspectRatio: "16:9",
  seed: 314_159,
  promptExpansionMode: "balanced",
} as const;

export const LESSON_PLANNER_CONFIG = {
  targets: [
    { endpoint: "openrouter/router", label: "fal OpenRouter" },
    { endpoint: "fal-ai/any-llm", label: "fal Any LLM" },
  ],
  defaultModel: "google/gemini-2.5-flash-lite",
  geminiModel: "gemini-3.1-flash-lite",
  openRouterModel: "google/gemini-3.5-flash-lite",
  anthropicModel: "claude-haiku-4-5",
  openAiModel: "gpt-5.4-nano",
  preparationMaxTokens: 8_000,
  temperature: 0.35,
} as const;
