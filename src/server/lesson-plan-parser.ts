// Pure planner-side logic: the prompt we send to the lesson planner and the parser/validator for its
// JSON reply. No network, no environment, no "server-only" marker — so node:test can exercise the
// Chinese narration rules without a running Next.js server. lesson-producer.ts owns the actual calls.
import { isRecord, toLessonStepId } from "@/lib/classroom-boundaries";
import { TEACHER, CLASSROOM_CONFIG, sceneCountForDuration } from "@/lib/classroom-config";
import type { LessonDurationSeconds, LessonPlan, LessonStep } from "@/lib/classroom-types";
import { ZH_NARRATION_LIMITS, checkNarration, type LessonLanguage } from "@/lib/lesson-language";
import { plannerProgressionRole } from "@/server/progression-role";

function requiredString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`The lesson planner omitted ${field}`);
  }
  return value.trim();
}

function jsonObject(value: string): Record<string, unknown> {
  const cleaned = value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const parsed: unknown = JSON.parse(cleaned);
  if (!isRecord(parsed)) {
    throw new Error("The lesson planner did not return a JSON object");
  }
  return parsed;
}

function parseSteps(input: {
  record: Record<string, unknown>;
  count: number;
  language: LessonLanguage;
}): readonly LessonStep[] {
  if (!Array.isArray(input.record.steps) || input.record.steps.length !== input.count) {
    throw new Error(`The lesson planner must return exactly ${input.count} steps`);
  }
  return input.record.steps.map((value, index) => {
    if (!isRecord(value)) {
      throw new Error("The lesson planner returned an invalid step");
    }
    const position = index + 1;
    const concept = requiredString(value, "concept");
    const optionalString = (field: string, fallback: string) => {
      const candidate = value[field];
      return typeof candidate === "string" && candidate.trim() ? candidate.trim() : fallback;
    };
    const narration = requiredString(value, "narration");
    // Checked here, before any video request exists: a bad line sends the planner back for a repair
    // instead of letting the runtime submit (and pay for) a clipped or non-Chinese narration.
    const narrationCheck = checkNarration(narration, input.language);
    if (!narrationCheck.ok) {
      throw new Error(`Step ${position}: ${narrationCheck.reason}`);
    }
    return {
      id: toLessonStepId(`step-${position}`),
      position,
      role: plannerProgressionRole({
        value: value.role,
        position,
        totalPositions: input.count,
      }),
      title: optionalString("title", concept.length > 60 ? `${concept.slice(0, 57)}…` : concept),
      teachingGoal: optionalString("teachingGoal", concept),
      narration,
      concept,
      summary: optionalString("summary", concept),
      visualAction: requiredString(value, "visualAction"),
      required: value.required !== false,
    };
  });
}

function languageRequirements(language: LessonLanguage): string {
  if (language !== "zh-CN") return "";
  const { targetMin, targetMax, hardMax } = ZH_NARRATION_LIMITS;
  return `
Language (mandatory):
- "narration" is the teacher's spoken line in Simplified Chinese (标准普通话), ${targetMin} to ${targetMax} Chinese characters and never more than ${hardMax}. One teaching point per beat, natural spoken Mandarin, no English words except unavoidable acronyms such as DNS or IP.
- "title", "bigQuestion", "concept", "summary", "teachingGoal" and every entry of "suggestedTopics" are in Simplified Chinese.
- "visualAction" stays in English (an English-language video model reads it); refer to the teacher only as ${TEACHER.name}.
`;
}

export function preparationPrompt(
  topic: string,
  sceneCount: number,
  repair: string,
  language: LessonLanguage,
): string {
  return `Design one continuous ${sceneCount * CLASSROOM_CONFIG.clipDurationSeconds}-second visual lesson about:\n${topic}\n${repair}${languageRequirements(language)}
Return only JSON:
{
  "title":"short playful lesson title",
  "bigQuestion":"the precise question this lesson answers",
  "suggestedTopics":["related follow-up question","related follow-up question","related follow-up question"],
  "steps":[
    {"role":"hook|foundation|mechanism|example|connection|misconception|application|transition|synthesis|recap","narration":"one relaxed line spoken in this beat","concept":"the exact fact delivered","visualAction":"one specific animated demonstration"}
  ]
}

Requirements:
- Exactly ${sceneCount} ordered steps for ${sceneCount} consecutive five-second scenes.
- This is one lesson arc, not ${sceneCount} miniature versions of the whole lesson.
- Start with a hook, build foundations and mechanisms, use examples and applications, correct a misconception, synthesize, and end with a recap.
- Write the narration, concept, and visual action for every beat now. No later LLM call will rewrite individual scenes.
- Each beat must advance the previous beat and fit one visual demonstration with narration that can be spoken naturally within five seconds.
- The narration is the teacher's own spoken words, in first person, addressed to the learner. The teacher never says his own name, never refers to himself, the show, the classroom, or how this video was made, and never claims credit for the topic (no "${TEACHER.name}'s model", "${TEACHER.name} creates").
- In visualAction, the teacher is the original seal assistant named ${TEACHER.name}: refer to the teacher only by that name, never redefine the teacher's appearance, clothing, or props, and never add other characters. Use open-flipper gestures beside separate teaching diagrams; never give the teacher human hands or held objects.
- Vary staging, diagrams, camera distance, and editorial cuts across adjacent beats.
- Do not repeat narration, openings, or visual actions.
- Use reinforcement beats where the longer duration benefits from breathing room.
- Include exactly three distinct, natural follow-up lesson questions in suggestedTopics. They should deepen or branch from this lesson without repeating its topic.
- Be accurate for a curious general audience.
- Output the JSON immediately with no preamble or analysis.`;
}

function fallbackSuggestedTopics(input: {
  topic: string;
  title: string;
  bigQuestion: string;
  language: LessonLanguage;
}): readonly [string, string, string] {
  const fit = (value: string) => value.trim().slice(0, 500);
  if (input.language === "zh-CN") {
    return [
      fit(`“${input.title}”在日常生活里哪里能见到？`),
      fit(`关于“${input.topic}”，常见的误解是什么？`),
      fit(`学完“${input.bigQuestion}”之后，接下来该学什么？`),
    ];
  }
  return [
    fit(`How does ${input.title} show up in everyday life?`),
    fit(`What is a common misconception about ${input.topic}?`),
    fit(`What should I understand next after learning: ${input.bigQuestion}`),
  ];
}

function suggestedTopicsOf(
  value: unknown,
  fallback: readonly [string, string, string],
): readonly [string, string, string] {
  if (!Array.isArray(value) || value.length !== 3) return fallback;
  const topics = value.map((item) => (typeof item === "string" ? item.trim() : ""));
  if (
    topics.some((topic) => topic.length < 8 || topic.length > 500) ||
    new Set(topics.map((topic) => topic.toLowerCase())).size !== 3
  ) {
    return fallback;
  }
  return [topics[0]!, topics[1]!, topics[2]!];
}

export function parseInitialLesson(input: {
  topic: string;
  durationSeconds: LessonDurationSeconds;
  output: string;
  latencyMs: number;
  preparedBy: string;
  language: LessonLanguage;
}): LessonPlan {
  const record = jsonObject(input.output);
  const targetSceneCount = sceneCountForDuration(input.durationSeconds);
  const steps = parseSteps({ record, count: targetSceneCount, language: input.language });
  const title = requiredString(record, "title");
  const bigQuestion = requiredString(record, "bigQuestion");
  return {
    topic: input.topic,
    title,
    bigQuestion,
    durationSeconds: input.durationSeconds,
    targetSceneCount,
    steps,
    preparedBy: input.preparedBy,
    preparationLatencyMs: input.latencyMs,
    suggestedTopics: suggestedTopicsOf(
      record.suggestedTopics,
      fallbackSuggestedTopics({ topic: input.topic, title, bigQuestion, language: input.language }),
    ),
  };
}
