// Lesson language: which language the teacher speaks in the generated clips and the planner writes
// narration in. Pure helpers shared by the server (planner, prompt compiler) and the test scripts.
// Server code resolves the choice from CLASSROOM_LANGUAGE; nothing here reads the environment.

export type LessonLanguage = "zh-CN" | "en";

export const DEFAULT_LESSON_LANGUAGE: LessonLanguage = "zh-CN";

export function resolveLessonLanguage(value: string | undefined | null): LessonLanguage {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (normalized === "en" || normalized === "en-us" || normalized === "english") return "en";
  return DEFAULT_LESSON_LANGUAGE;
}

// A five-second beat comfortably carries 12–20 Chinese characters at a relaxed teaching pace;
// 26 is the hard ceiling before the line gets clipped or rushed. Design target, not a model limit.
export const ZH_NARRATION_LIMITS = { targetMin: 12, targetMax: 20, hardMax: 26, minToCountAsChinese: 4 } as const;

const CJK_PATTERN = /[㐀-䶿一-鿿豈-﫿]/g;

export function countChineseCharacters(text: string): number {
  return text.match(CJK_PATTERN)?.length ?? 0;
}

// Detects the language a recorded or planned narration is actually written in, so prompts compiled
// for archived English lessons stay English even when the server default is Chinese.
export function languageOfNarration(narration: string): LessonLanguage {
  return countChineseCharacters(narration) >= ZH_NARRATION_LIMITS.minToCountAsChinese ? "zh-CN" : "en";
}

export type NarrationCheck = Readonly<{ ok: true }> | Readonly<{ ok: false; reason: string }>;

// Runs before any video request is admitted; a failing line makes the planner repair the plan
// instead of the runtime truncating the string.
export function checkNarration(narration: string, language: LessonLanguage): NarrationCheck {
  const trimmed = narration.trim();
  if (!trimmed) return { ok: false, reason: "narration is empty" };
  if (language === "en") return { ok: true };
  const chinese = countChineseCharacters(trimmed);
  if (chinese < ZH_NARRATION_LIMITS.minToCountAsChinese) {
    return {
      ok: false,
      reason: `narration must be spoken Mandarin Chinese (found ${chinese} Chinese characters in "${trimmed.slice(0, 40)}")`,
    };
  }
  if (chinese > ZH_NARRATION_LIMITS.hardMax) {
    return {
      ok: false,
      reason: `narration has ${chinese} Chinese characters; keep each five-second line at most ${ZH_NARRATION_LIMITS.hardMax} (aim for ${ZH_NARRATION_LIMITS.targetMin}–${ZH_NARRATION_LIMITS.targetMax}): "${trimmed.slice(0, 40)}"`,
    };
  }
  return { ok: true };
}
