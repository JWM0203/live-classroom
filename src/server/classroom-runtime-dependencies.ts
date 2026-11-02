import { join } from "node:path";
import { isRecord, toLessonStepId } from "@/lib/classroom-boundaries";
import { t } from "@/lib/i18n";
import {
  RECORDING_CLIP_SECONDS,
  clipHeadline,
  describeRecording,
  sceneStem,
  type RecordingDescription,
  type RecordingIo,
} from "@/server/recording-library";
import type { SessionMode } from "@/lib/classroom-contract";
import type { ClassroomRuntimeDependencies } from "@/server/classroom-runtime";
import type {
  ClassroomSessionId,
  LessonDurationSeconds,
  LessonLedger,
  LessonPlan,
  LessonStep,
  PreparationResult,
  ProgressionRole,
  RenderResult,
  ValidatedScenePlan,
} from "@/lib/classroom-types";

/** Simulated "generation" wait used when CLASSROOM_REPLAY_SIMULATE_DELAYS is off. */
export const REPLAY_FAST_DELAY_MS = 300;
/** Simulated wait used when a recording does not carry its own generationTimeMs. */
export const REPLAY_FALLBACK_DELAY_MS = 3_000;

/** Narration stand-in for a clip whose sidecar never recorded one. */
export const REPLAY_CLIP_FALLBACK_NARRATION = "(no narration)";

export type LiveProviders = Readonly<{
  /** True when FAL_KEY is present. Never returns the key itself. */
  keyConfigured(): boolean;
  prepare(input: {
    sessionId: ClassroomSessionId;
    topic: string;
    durationSeconds: LessonDurationSeconds;
  }): Promise<PreparationResult>;
  render(input: {
    sessionId: ClassroomSessionId;
    plan: ValidatedScenePlan;
  }): Promise<RenderResult>;
}>;

export type ReplayIo = RecordingIo &
  Readonly<{
    recordingsRoot: string;
    fileExists(path: string): Promise<boolean>;
    now(): number;
    sleep(ms: number): Promise<void>;
    /** CLASSROOM_REPLAY_SIMULATE_DELAYS: replay the recorded generation time instead of ~300 ms. */
    simulateDelays(): boolean;
  }>;

export type RuntimeIo = Readonly<{
  compile: ClassroomRuntimeDependencies["compile"];
  live: LiveProviders;
  replay: ReplayIo;
}>;

export function sceneFileStem(sceneNumber: number): string {
  return sceneStem(sceneNumber);
}

function replayDirectory(io: ReplayIo, recordingId: ClassroomSessionId): string {
  return join(io.recordingsRoot, recordingId);
}

function initialLedger(): LessonLedger {
  return { nextStepIndex: 0, conceptsPlanned: [], recentNarrations: [], recentVisuals: [] };
}

function failedPreparation(message: string): PreparationResult {
  return { ok: false, message, plannerAttemptsUsed: 1 };
}

async function readSceneSidecar(
  io: ReplayIo,
  directory: string,
  stem: string,
): Promise<Record<string, unknown> | null> {
  const raw = await io.readTextFile(join(directory, `${stem}.json`));
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function recordedDelayMs(sidecar: Record<string, unknown> | null): number {
  const recorded = sidecar?.generationTimeMs;
  return typeof recorded === "number" && Number.isFinite(recorded) && recorded >= 0
    ? recorded
    : REPLAY_FALLBACK_DELAY_MS;
}

function recordedExpandedPrompt(sidecar: Record<string, unknown> | null): string | null {
  const expanded = sidecar?.expandedPrompt;
  return typeof expanded === "string" && expanded.trim() ? expanded : null;
}

// `topicOf` in the boundaries insists on 8–500 characters, and the client re-parses every snapshot,
// so a synthesized suggestion has to stay inside that window whatever the sidecar said.
function suggestionsFor(topic: string): readonly [string, string, string] {
  const base = topic.trim().slice(0, 200) || "this recorded clip";
  const padded = base.length >= 6 ? base : `${base} in this recorded clip`;
  return [`${padded} · 1`, `${padded} · 2`, `${padded} · 3`];
}

function clipRole(index: number, total: number): ProgressionRole {
  if (index === 0) return "hook";
  if (index === total - 1) return "recap";
  return "mechanism";
}

/**
 * Turns a folder that only holds clips (a single-clip probe, or the leftovers of a lesson whose
 * plan was never archived) into a lesson plan: one beat per clip, in file order.
 */
async function clipLessonPlan(
  io: ReplayIo,
  recordingId: ClassroomSessionId,
  description: RecordingDescription,
): Promise<LessonPlan> {
  const directory = replayDirectory(io, recordingId);
  const total = description.clipNumbers.length;
  const steps: LessonStep[] = [];
  for (const [index, clipNumber] of description.clipNumbers.entries()) {
    const sidecar =
      index === 0
        ? description.firstSidecar
        : await readSceneSidecar(io, directory, sceneStem(clipNumber));
    const headline = clipHeadline(recordingId, sidecar);
    const narration = headline.narration ?? REPLAY_CLIP_FALLBACK_NARRATION;
    const summary =
      (typeof sidecar?.summary === "string" && sidecar.summary.trim()) || narration;
    const visualAction =
      (typeof sidecar?.visualAction === "string" && sidecar.visualAction.trim()) || narration;
    steps.push({
      id: toLessonStepId(`step-${index + 1}`),
      position: index + 1,
      role: clipRole(index, total),
      title: summary,
      teachingGoal: summary,
      narration,
      concept: summary,
      summary,
      visualAction,
      required: true,
    });
  }
  return {
    topic: description.summary.topic,
    title: description.summary.title,
    bigQuestion: description.summary.topic,
    durationSeconds: total * RECORDING_CLIP_SECONDS,
    targetSceneCount: total,
    steps,
    preparedBy: `replay-clip / ${recordingId}`,
    preparationLatencyMs: 0,
    suggestedTopics: suggestionsFor(description.summary.topic),
  };
}

/**
 * Prepares a replay session from the recording the lobby picked. A `lesson`/`partial` folder
 * teaches its archived plan; a `clip` folder gets a plan synthesized from its sidecars. Nothing
 * here can reach a provider.
 */
export async function replayPrepare(
  io: ReplayIo,
  recordingId: ClassroomSessionId | undefined,
): Promise<PreparationResult> {
  if (!recordingId) return failedPreparation(t("server.replayNeedsRecording"));
  const startedAtMs = io.now();
  const description = await describeRecording(io.recordingsRoot, recordingId, io);
  if (!description) {
    return failedPreparation(t("server.replayRecordingMissing", { id: recordingId }));
  }
  const lesson =
    description.lesson === null
      ? await clipLessonPlan(io, recordingId, description)
      : { ...description.lesson, preparedBy: `replay / ${recordingId}` };
  return {
    ok: true,
    lesson: { ...lesson, preparationLatencyMs: Math.max(0, io.now() - startedAtMs) },
    ledger: initialLedger(),
    plannerAttemptsUsed: 1,
  };
}

export async function replayRender(
  io: ReplayIo,
  recordingId: ClassroomSessionId | undefined,
  sceneNumber: number,
): Promise<RenderResult> {
  if (!recordingId) {
    return { ok: false, reason: "render-failed", message: `Replay clip ${sceneStem(sceneNumber)}.mp4 is missing` };
  }
  // A folder without lesson.json got a plan synthesized from whatever clips exist, one beat per
  // clip in file order — so beat N is the N-th clip present, not necessarily scene-NN.mp4 (a
  // folder may have lost scene-07 and still play 01…06, 08, 09 back to back).
  const description = await describeRecording(io.recordingsRoot, recordingId, io);
  const fileNumber =
    description && description.lesson === null
      ? (description.clipNumbers[sceneNumber - 1] ?? sceneNumber)
      : sceneNumber;
  const stem = sceneStem(fileNumber);
  const directory = replayDirectory(io, recordingId);
  if (!(await io.fileExists(join(directory, `${stem}.mp4`)))) {
    return { ok: false, reason: "render-failed", message: `Replay clip ${stem}.mp4 is missing` };
  }
  const sidecar = await readSceneSidecar(io, directory, stem);
  const delayMs = io.simulateDelays() ? recordedDelayMs(sidecar) : REPLAY_FAST_DELAY_MS;
  const startedAtMs = io.now();
  await io.sleep(delayMs);
  const localUrl = `/api/recordings/${recordingId}/${stem}.mp4`;
  return {
    ok: true,
    videoUrl: localUrl,
    providerUrl: localUrl,
    expandedPrompt: recordedExpandedPrompt(sidecar),
    timings: {
      requestId: `replay:${recordingId}:${stem}`,
      queueWaitMs: null,
      inferenceMs: null,
      totalMs: Math.max(0, io.now() - startedAtMs),
    },
  };
}

/**
 * One dependency set for the whole server; every call carries the mode of the session it belongs
 * to. A replay session never reaches `io.live`, so no fal client code runs on that path, and a
 * live session never reads the recordings tree.
 */
export function createRuntimeDependencies(io: RuntimeIo): ClassroomRuntimeDependencies {
  const isReplay = (mode: SessionMode) => mode === "replay";
  return {
    // Replay plays files that are already on disk, so it is "configured" with no key at all.
    configured: (mode) => (isReplay(mode) ? true : io.live.keyConfigured()),
    fixture: (mode) => isReplay(mode),
    prepare: (input) =>
      isReplay(input.mode)
        ? replayPrepare(io.replay, input.recordingId)
        : io.live.prepare({
            sessionId: input.sessionId,
            topic: input.topic,
            durationSeconds: input.durationSeconds,
          }),
    compile: io.compile,
    render: (input) =>
      isReplay(input.mode)
        ? replayRender(io.replay, input.recordingId, input.plan.sceneNumber)
        : io.live.render({ sessionId: input.sessionId, plan: input.plan }),
    clear: async () => {},
  };
}
