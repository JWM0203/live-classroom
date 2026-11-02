import { join } from "node:path";
import { isRecord, parseLessonPlan, toClassroomSessionId } from "@/lib/classroom-boundaries";
import { languageOfNarration } from "@/lib/lesson-language";
import type {
  RecordingKind,
  RecordingLanguage,
  RecordingSource,
  RecordingSummary,
} from "@/lib/classroom-contract";
import type { LessonPlan } from "@/lib/classroom-types";

export type { RecordingSummary };

/** Every saved clip is one five-second beat; the archive never wrote anything else. */
export const RECORDING_CLIP_SECONDS = 5;

/** How long a clip narration may be before a synthesized title is cut short. */
const TITLE_LENGTH = 30;

const CLIP_PATTERN = /^scene-(\d{2})\.mp4$/;

/** Just enough of the filesystem to read one recordings/<id> folder. */
export type RecordingIo = Readonly<{
  listFiles(directory: string): Promise<readonly string[]>;
  readTextFile(path: string): Promise<string | null>;
}>;

export type RecordingLibraryIo = RecordingIo &
  Readonly<{ listDirectories(root: string): Promise<readonly string[]> }>;

/**
 * Everything both callers need from one folder: the lobby renders `summary`, replay preparation
 * turns `lesson` (or the sidecars behind `clipNumbers`) into the plan it teaches from.
 */
export type RecordingDescription = Readonly<{
  summary: RecordingSummary;
  /** The archived plan, or null for a folder that only holds clips. */
  lesson: LessonPlan | null;
  /** Scene numbers of the `scene-NN.mp4` files actually present, ascending. */
  clipNumbers: readonly number[];
  /** Parsed sidecar of the lowest-numbered clip, or null. */
  firstSidecar: Record<string, unknown> | null;
}>;

export function sceneStem(sceneNumber: number): string {
  return `scene-${String(sceneNumber).padStart(2, "0")}`;
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function stringField(sidecar: Record<string, unknown> | null, field: string): string | null {
  const value = sidecar?.[field];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function clipNumbersOf(files: readonly string[]): number[] {
  const numbers: number[] = [];
  for (const file of files) {
    const match = CLIP_PATTERN.exec(file);
    if (match) numbers.push(Number(match[1]));
  }
  return numbers.sort((left, right) => left - right);
}

function titleFromNarration(narration: string): string {
  const trimmed = narration.trim();
  return trimmed.length > TITLE_LENGTH ? trimmed.slice(0, TITLE_LENGTH) : trimmed;
}

/** Title and topic for a folder without a plan: the sidecar says what the clip shows. */
export function clipHeadline(
  id: string,
  sidecar: Record<string, unknown> | null,
): Readonly<{ title: string; topic: string; narration: string | null }> {
  const narration = stringField(sidecar, "narration");
  const summary = stringField(sidecar, "summary");
  const visualAction = stringField(sidecar, "visualAction");
  const title = summary ?? (narration ? titleFromNarration(narration) : id);
  const topic = visualAction ?? narration ?? id;
  return { title, topic, narration };
}

function languageOf(narration: string | null): RecordingLanguage {
  return narration ? languageOfNarration(narration) : "en";
}

// A plan-less folder with several clips is a lesson that lost its plan (recorded before lesson.json
// was archived, or cut short), not a test clip: it belongs with the incomplete lessons.
function kindOf(lesson: LessonPlan | null, availableClips: number): RecordingKind {
  if (!lesson) return availableClips === 1 ? "clip" : "partial";
  return availableClips >= lesson.targetSceneCount ? "lesson" : "partial";
}

function sourceOf(lesson: LessonPlan | null, sidecar: Record<string, unknown> | null): RecordingSource {
  if (lesson) return "live";
  return stringField(sidecar, "requestId") ? "clip-test" : "unknown";
}

/**
 * Reads one `recordings/<id>` folder. Returns null when the name is not a usable session id or the
 * folder holds no clip at all — an empty folder is not something the lobby can offer or replay.
 *
 * An archived `lesson.json` that cannot be parsed hides the folder rather than throwing: a
 * half-written plan is not a lesson, and guessing a clip-only reading of it would misreport it.
 */
export async function describeRecording(
  root: string,
  directory: string,
  io: RecordingIo,
): Promise<RecordingDescription | null> {
  let id: string;
  try {
    id = toClassroomSessionId(directory);
  } catch {
    return null;
  }
  const path = join(root, directory);
  const files = await io.listFiles(path);
  const clipNumbers = clipNumbersOf(files);
  if (clipNumbers.length === 0) return null;

  const rawLesson = await io.readTextFile(join(path, "lesson.json"));
  let lesson: LessonPlan | null = null;
  if (rawLesson !== null) {
    try {
      lesson = parseLessonPlan(JSON.parse(rawLesson));
    } catch {
      return null;
    }
  }

  const firstClip = clipNumbers[0]!;
  const parsedSidecar = parseJson(await io.readTextFile(join(path, `${sceneStem(firstClip)}.json`)));
  const firstSidecar = isRecord(parsedSidecar) ? parsedSidecar : null;
  const headline = clipHeadline(id, firstSidecar);
  const narration = lesson ? (lesson.steps[0]?.narration ?? null) : headline.narration;

  return {
    lesson,
    clipNumbers,
    firstSidecar,
    summary: {
      id,
      kind: kindOf(lesson, clipNumbers.length),
      source: sourceOf(lesson, firstSidecar),
      title: lesson ? lesson.title : headline.title,
      topic: lesson ? lesson.topic : headline.topic,
      language: languageOf(narration),
      sceneCount: lesson ? lesson.targetSceneCount : clipNumbers.length,
      availableClips: clipNumbers.length,
      clipSeconds: RECORDING_CLIP_SECONDS,
      savedAt: stringField(firstSidecar, "savedAt"),
      thumbnailUrl: `/api/recordings/${id}/${sceneStem(firstClip)}.mp4`,
      preparedBy: lesson ? lesson.preparedBy : null,
    },
  };
}

/** Everything under `root` that has at least one clip, newest first, undated folders last. */
export async function listRecordings(
  root: string,
  io: RecordingLibraryIo,
): Promise<RecordingSummary[]> {
  const directories = await io.listDirectories(root);
  const described = await Promise.all(
    directories.map((directory) => describeRecording(root, directory, io)),
  );
  return described
    .filter((entry): entry is RecordingDescription => entry !== null)
    .map((entry) => entry.summary)
    .sort((left, right) => {
      if (left.savedAt === right.savedAt) return left.id.localeCompare(right.id);
      if (left.savedAt === null) return 1;
      if (right.savedAt === null) return -1;
      return right.savedAt.localeCompare(left.savedAt);
    });
}
