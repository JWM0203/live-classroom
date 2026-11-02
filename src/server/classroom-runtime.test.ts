import assert from "node:assert/strict";
import test from "node:test";
import {
  toClassroomSessionId,
  toCommandId,
  toLessonStepId,
  toPrompt,
} from "@/lib/classroom-boundaries";
import { CLASSROOM_CONFIG, quoteForDuration } from "@/lib/classroom-config";
import { t } from "@/lib/i18n";
import type { SessionMode } from "@/lib/classroom-contract";
import type { ClassroomRuntimeDependencies } from "@/server/classroom-runtime";
import { ClassroomRuntime } from "@/server/classroom-runtime";
import type {
  LessonLedger,
  LessonPlan,
  PreparationResult,
  RenderResult,
  ScenePurpose,
  ValidatedScenePlan,
} from "@/lib/classroom-types";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 1_000; attempt += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
  throw new Error("Timed out waiting for classroom state");
}

function lesson(sceneCount = 12): LessonPlan {
  return {
    topic: "Why does the Moon have phases?",
    title: "Moon Shapes",
    bigQuestion: "Why does the Moon look different through the month?",
    durationSeconds: sceneCount * 5,
    targetSceneCount: sceneCount,
    steps: Array.from({ length: sceneCount }, (_, index) => ({
      id: toLessonStepId(`step-${index + 1}`),
      position: index + 1,
      role:
        index === 0
          ? "hook"
          : index === sceneCount - 1
            ? "recap"
            : index === 6
              ? "transition"
              : "mechanism",
      title: `Beat ${index + 1}`,
      teachingGoal: `Teach distinct fact ${index + 1}`,
      narration: `Lesson fact ${index + 1} moves forward.`,
      concept: `Distinct fact ${index + 1}`,
      summary: `Summary ${index + 1}`,
      visualAction: `Tung demonstrates scene ${index + 1}.`,
      required: true,
    })),
    preparedBy: "test-planner",
    preparationLatencyMs: 2,
    suggestedTopics: [
      "How are eclipses different from Moon phases?",
      "Why does the Moon always show us one face?",
      "How do Moon phases affect ocean tides?",
    ],
  };
}

function initialLedger(): LessonLedger {
  return {
    nextStepIndex: 0,
    conceptsPlanned: [],
    recentNarrations: [],
    recentVisuals: [],
  };
}

function planFor(
  sceneNumber: number,
  purpose: ScenePurpose,
  ledger: LessonLedger,
): ValidatedScenePlan {
  const narration = `Lesson fact ${ledger.nextStepIndex + 1} moves forward.`;
  return {
    validation: "validated",
    sceneNumber,
    purpose,
    prompt: toPrompt(`H3 prompt for scene ${sceneNumber}`),
    narration,
    captions: [{ startSeconds: 0.2, endSeconds: 4.8, text: narration }],
    concept: narration,
    summary: narration,
    visualAction: `Tung demonstrates scene ${sceneNumber}.`,
    ledgerAfter: {
      nextStepIndex: ledger.nextStepIndex + 1,
      conceptsPlanned: [...ledger.conceptsPlanned, narration],
      recentNarrations: [...ledger.recentNarrations, narration].slice(-4),
      recentVisuals: [...ledger.recentVisuals, `visual-${sceneNumber}`].slice(-4),
    },
  };
}

function createHarness(input?: {
  preparation?: Promise<PreparationResult>;
  compilationFailure?: string;
  sceneCount?: number;
  configured?: boolean;
}) {
  const prepareCalls: Array<{ topic: string; mode: SessionMode; recordingId?: string }> = [];
  const compileCalls: ScenePurpose[] = [];
  const renders: Array<{ mode: SessionMode; result: ReturnType<typeof deferred<RenderResult>> }> = [];
  const dependencies: ClassroomRuntimeDependencies = {
    configured: () => input?.configured ?? true,
    fixture: (mode) => mode === "replay",
    prepare: async ({ topic, mode, recordingId }) => {
      prepareCalls.push({ topic, mode, recordingId });
      return input?.preparation ?? {
        ok: true,
        lesson: lesson(input?.sceneCount ?? 12),
        ledger: initialLedger(),
        plannerAttemptsUsed: 1,
      };
    },
    compile: ({ sceneNumber, purpose, ledger }) => {
      compileCalls.push(purpose);
      if (input?.compilationFailure) throw new Error(input.compilationFailure);
      return planFor(sceneNumber, purpose, ledger);
    },
    render: async ({ mode }) => {
      const result = deferred<RenderResult>();
      renders.push({ mode, result });
      return result.promise;
    },
    clear: async () => {},
  };
  return {
    runtime: new ClassroomRuntime(dependencies),
    prepareCalls,
    compileCalls,
    renders,
  };
}

const REPLAY_RECORDING = toClassroomSessionId("T1-clip-2026-09-05T09-13-29-475Z");

/** Every replay start needs the recording the lobby picked. */
function replayStart(id: string, topic: string) {
  return {
    kind: "start",
    id: toCommandId(id),
    topic,
    durationSeconds: 60,
    atMs: 1,
    recordingId: REPLAY_RECORDING,
  } as const;
}

function successfulRender(index: number): RenderResult {
  return {
    ok: true,
    videoUrl: `https://example.com/scene-${index}.mp4`,
    providerUrl: `https://example.com/scene-${index}.mp4`,
    expandedPrompt: null,
    timings: {
      requestId: `request-${index}`,
      queueWaitMs: 100,
      inferenceMs: 1_500,
      totalMs: 2_000,
    },
  };
}

test("duration quotes cover 12 and 24 distinct clips", () => {
  assert.deepEqual(quoteForDuration(60), {
    sceneCount: 12,
    expectedCents: 157,
    protectedMaximumCents: 158,
  });
  assert.deepEqual(quoteForDuration(120), {
    sceneCount: 24,
    expectedCents: 313,
    protectedMaximumCents: 314,
  });
});

test("creating and viewing an idle classroom performs no provider work", () => {
  const harness = createHarness();
  const sessionId = toClassroomSessionId("classroom-idle");
  const created = harness.runtime.create({ sessionId, mode: "replay" });
  assert.equal(created.phase, "idle");
  assert.equal(created.mode, "replay");
  assert.equal(created.paidAllowed, false);
  assert.equal(created.metrics.estimatedSpendCents, 0);
  assert.equal(harness.prepareCalls.length, 0);
  assert.equal(harness.renders.length, 0);
});

test("the session's mode reaches every dependency call", async () => {
  const harness = createHarness({ sceneCount: 1 });
  const sessionId = toClassroomSessionId("classroom-mode-is-per-session");
  const created = harness.runtime.create({ sessionId, mode: "live" });
  assert.equal(created.mode, "live");
  assert.equal(created.paidAllowed, true);
  assert.equal(created.fixture, false);
  harness.runtime.command(sessionId, {
    kind: "start",
    id: toCommandId("command-live-start"),
    topic: "Why does the Moon have phases?",
    durationSeconds: 60,
    atMs: 1,
  });
  await waitFor(() => harness.renders.length === 1);
  assert.deepEqual(harness.prepareCalls, [
    { topic: "Why does the Moon have phases?", mode: "live", recordingId: undefined },
  ]);
  assert.equal(harness.renders[0]?.mode, "live");
});

test("a replay start without a recording admits nothing", async () => {
  const harness = createHarness();
  const sessionId = toClassroomSessionId("classroom-replay-without-recording");
  harness.runtime.create({ sessionId, mode: "replay" });
  const outcome = harness.runtime.command(sessionId, {
    kind: "start",
    id: toCommandId("command-replay-no-recording"),
    topic: "Why does the Moon have phases?",
    durationSeconds: 60,
    atMs: 1,
  });
  assert.equal(outcome?.snapshot.production.kind, "idle");
  assert.equal(outcome?.snapshot.warning, t("server.replayNeedsRecording"));
  assert.equal(outcome?.snapshot.metrics.estimatedSpendCents, 0);
  assert.equal(harness.prepareCalls.length, 0);
  assert.equal(harness.renders.length, 0);
});

test("a replay session books nothing while a live session books the planner estimate", async () => {
  const replay = createHarness();
  const replayId = toClassroomSessionId("classroom-replay-costs-nothing");
  replay.runtime.create({ sessionId: replayId, mode: "replay" });
  replay.runtime.command(replayId, replayStart("command-replay-cost", "Why does the Moon have phases?"));
  await waitFor(() => replay.renders.length === 2);
  assert.equal(replay.runtime.view(replayId)?.metrics.estimatedSpendCents, 0);
  assert.equal(replay.prepareCalls[0]?.recordingId, REPLAY_RECORDING);

  const live = createHarness();
  const liveId = toClassroomSessionId("classroom-live-costs");
  live.runtime.create({ sessionId: liveId, mode: "live" });
  live.runtime.command(liveId, {
    kind: "start",
    id: toCommandId("command-live-cost"),
    topic: "Why does the Moon have phases?",
    durationSeconds: 60,
    atMs: 1,
  });
  await waitFor(() => live.renders.length === 2);
  assert.ok((live.runtime.view(liveId)?.metrics.estimatedSpendCents ?? 0) > 0);
});

test("a one-scene replay lesson plays after a single render", async () => {
  const harness = createHarness({ sceneCount: 1 });
  const sessionId = toClassroomSessionId("classroom-single-scene");
  const idle = harness.runtime.create({ sessionId, mode: "replay" });
  assert.equal(idle.phase, "idle");

  const started = harness.runtime.command(
    sessionId,
    replayStart("command-single-scene", "What does one recorded clip teach?"),
  );
  assert.equal(started?.snapshot.phase, "preparing");

  await waitFor(() => harness.renders.length === 1);
  // One scene committed, and the runtime never waits for a second that the plan does not have.
  assert.equal(harness.runtime.view(sessionId)?.committedThrough, 1);
  harness.renders[0]?.result.resolve(successfulRender(1));
  await waitFor(() => harness.runtime.view(sessionId)?.ready.length === 1);
  const primed = harness.runtime.view(sessionId);
  assert.equal(primed?.phase, "priming");
  assert.equal(primed?.lesson?.targetSceneCount, 1);
  // The client must not wait for a second ready scene that will never exist.
  assert.equal(primed?.policy.startupRunwayScenes, 1);
  assert.equal(harness.renders.length, 1);

  const only = primed?.ready[0];
  assert.ok(only);
  harness.runtime.command(sessionId, {
    kind: "report-playback",
    id: toCommandId("command-single-scene-playing"),
    report: { kind: "started", sceneId: only.id, atMs: 2 },
  });
  assert.equal(harness.runtime.view(sessionId)?.phase, "live");

  harness.runtime.command(sessionId, {
    kind: "report-playback",
    id: toCommandId("command-single-scene-drained"),
    report: { kind: "drained", finishedSceneId: only.id, atMs: 3 },
  });
  const finished = harness.runtime.view(sessionId);
  assert.equal(finished?.phase, "complete");
  assert.equal(harness.renders.length, 1);
  assert.equal(finished?.metrics.estimatedSpendCents, 0);
});

test("a local compilation failure sends no request to H3", async () => {
  const harness = createHarness({ compilationFailure: "invalid compiled scene" });
  const sessionId = toClassroomSessionId("classroom-invalid-plan");
  harness.runtime.create({ sessionId, mode: "replay" });
  harness.runtime.command(
    sessionId,
    replayStart("command-start-invalid", "Why does the Moon have phases?"),
  );
  await waitFor(() => harness.runtime.view(sessionId)?.production.kind === "draining");
  assert.equal(harness.renders.length, 0);
  assert.equal(harness.runtime.view(sessionId)?.scenes[0]?.kind, "rejected");
});

test("render completions remain ordered even when the second finishes first", async () => {
  const harness = createHarness();
  const sessionId = toClassroomSessionId("classroom-render-order");
  harness.runtime.create({ sessionId, mode: "replay" });
  harness.runtime.command(
    sessionId,
    replayStart("command-start-order", "Why does the Moon have phases?"),
  );
  await waitFor(() => harness.renders.length === 2);
  harness.renders[1]?.result.resolve(successfulRender(2));
  await waitFor(() => harness.runtime.view(sessionId)?.scenes[1]?.kind === "ready");
  assert.equal(harness.runtime.view(sessionId)?.ready.length, 0);
  harness.renders[0]?.result.resolve(successfulRender(1));
  await waitFor(() => harness.runtime.view(sessionId)?.ready.length === 2);
  assert.deepEqual(harness.runtime.view(sessionId)?.ready.map((segment) => segment.number), [1, 2]);
});

test("two H3 slots start immediately while two ready scenes unlock playback", async () => {
  const harness = createHarness();
  const sessionId = toClassroomSessionId("classroom-fast-start");
  harness.runtime.create({ sessionId, mode: "replay" });
  harness.runtime.command(sessionId, replayStart("command-fast-start", "How do humans see color?"));

  await waitFor(() => harness.renders.length === 2);
  assert.equal(CLASSROOM_CONFIG.startupRunwayScenes, 2);

  harness.renders[0]?.result.resolve(successfulRender(1));
  harness.renders[1]?.result.resolve(successfulRender(2));
  await waitFor(() => harness.runtime.view(sessionId)?.ready.length === 2);
  const firstScene = harness.runtime.view(sessionId)?.ready[0];
  assert.ok(firstScene);

  harness.runtime.command(sessionId, {
    kind: "report-playback",
    id: toCommandId("command-fast-start-playing"),
    report: { kind: "started", sceneId: firstScene.id, atMs: 2 },
  });

  await waitFor(() => harness.renders.length === 4);
  assert.equal(harness.runtime.view(sessionId)?.playback.kind, "playing");
  assert.equal(harness.runtime.view(sessionId)?.committedThrough, 4);

  harness.renders[2]?.result.resolve(successfulRender(3));
  await waitFor(() => harness.renders.length === 5);
  assert.equal(harness.runtime.view(sessionId)?.metrics.activeVideoJobs, 2);
});
