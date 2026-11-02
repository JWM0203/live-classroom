import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import {
  toClassroomSessionId,
  toLessonStepId,
  toPrompt,
  toSceneId,
} from "@/lib/classroom-boundaries";
import { t } from "@/lib/i18n";
import { ClassroomRuntime } from "@/server/classroom-runtime";
import {
  REPLAY_CLIP_FALLBACK_NARRATION,
  REPLAY_FALLBACK_DELAY_MS,
  REPLAY_FAST_DELAY_MS,
  createRuntimeDependencies,
  sceneFileStem,
} from "@/server/classroom-runtime-dependencies";
import type { RuntimeIo } from "@/server/classroom-runtime-dependencies";
import type {
  ClassroomSessionId,
  LessonPlan,
  ValidatedScenePlan,
} from "@/lib/classroom-types";

const RECORDINGS_ROOT = join("/srv", "app", "recordings");
const SESSION = toClassroomSessionId("classroom-replay-fixture");
const CLIP_FOLDER = toClassroomSessionId("T1-clip-2026-09-05T09-13-29-475Z");

function recordedLesson(): LessonPlan {
  return {
    topic: "How does a DNS lookup turn a name into an address?",
    title: "The Internet's Address Book",
    bigQuestion: "How does a name become a number?",
    durationSeconds: 60,
    targetSceneCount: 12,
    steps: Array.from({ length: 12 }, (_, index) => ({
      id: toLessonStepId(`step-${index + 1}`),
      position: index + 1,
      role: index === 0 ? "hook" : "mechanism",
      title: `Beat ${index + 1}`,
      teachingGoal: `Teach fact ${index + 1}`,
      narration: `Recorded narration ${index + 1}.`,
      concept: `Concept ${index + 1}`,
      summary: `Summary ${index + 1}`,
      visualAction: `Tung demonstrates beat ${index + 1}.`,
      required: true,
    })),
    preparedBy: "fal OpenRouter / google/gemini-2.5-flash-lite",
    preparationLatencyMs: 7_044,
    suggestedTopics: [
      "What happens when a DNS record changes?",
      "How do browsers cache DNS answers?",
      "Why do DNS outages take whole sites down?",
    ],
  };
}

function scenePlan(sceneNumber: number): ValidatedScenePlan {
  return {
    validation: "validated",
    sceneNumber,
    purpose: { kind: "lesson", stepId: toLessonStepId(`step-${sceneNumber}`) },
    prompt: toPrompt(`Prompt ${sceneNumber}`),
    narration: `Recorded narration ${sceneNumber}.`,
    captions: [],
    concept: `Concept ${sceneNumber}`,
    summary: `Summary ${sceneNumber}`,
    visualAction: `Tung demonstrates beat ${sceneNumber}.`,
    ledgerAfter: {
      nextStepIndex: sceneNumber,
      conceptsPlanned: [],
      recentNarrations: [],
      recentVisuals: [],
    },
  };
}

type Harness = Readonly<{
  io: RuntimeIo;
  liveCalls: string[];
  sleeps: number[];
}>;

function harness(files: Record<string, string>, simulateDelays = false): Harness {
  const liveCalls: string[] = [];
  const sleeps: number[] = [];
  let clock = 1_000;
  const io: RuntimeIo = {
    compile: () => {
      throw new Error("compile is never exercised by these tests");
    },
    live: {
      keyConfigured: () => {
        liveCalls.push("keyConfigured");
        return true;
      },
      prepare: async () => {
        liveCalls.push("prepare");
        throw new Error("the live planner must never run in these tests");
      },
      render: async () => {
        liveCalls.push("render");
        throw new Error("generateH3MaxClip must never run in these tests");
      },
    },
    replay: {
      recordingsRoot: RECORDINGS_ROOT,
      listFiles: async (directory) => {
        // `join` decides the separator, so the fake tree works on Windows and POSIX alike.
        const marker = join(directory, "x");
        const prefix = marker.slice(0, marker.length - 1);
        return Object.keys(files)
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length))
          .filter((name) => name.length > 0 && !name.includes("/") && !name.includes("\\"));
      },
      readTextFile: async (path) => files[path] ?? null,
      fileExists: async (path) => Object.hasOwn(files, path),
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      simulateDelays: () => simulateDelays,
    },
  };
  return { io, liveCalls, sleeps };
}

function replayFiles(
  extra: Record<string, string> = {},
  lesson: LessonPlan = recordedLesson(),
): Record<string, string> {
  const directory = join(RECORDINGS_ROOT, SESSION);
  return {
    [join(directory, "lesson.json")]: JSON.stringify(lesson),
    [join(directory, "scene-01.mp4")]: "binary",
    [join(directory, "scene-02.mp4")]: "binary",
    ...extra,
  };
}

test("replay is configured without a key and reports itself as a fixture", () => {
  const { io, liveCalls } = harness(replayFiles());
  const dependencies = createRuntimeDependencies(io);
  assert.equal(dependencies.configured("replay"), true);
  assert.equal(dependencies.fixture("replay"), true);
  assert.equal(dependencies.fixture("live"), false);
  assert.deepEqual(liveCalls, []);
});

test("live reports itself configured only when a key is present", () => {
  const { io, liveCalls } = harness({});
  assert.equal(createRuntimeDependencies(io).configured("live"), true);
  assert.deepEqual(liveCalls, ["keyConfigured"]);
});

test("replay prepare reads the recorded lesson and never calls the planner", async () => {
  const { io, liveCalls } = harness(replayFiles());
  const result = await createRuntimeDependencies(io).prepare({
    sessionId: toClassroomSessionId("classroom-live-session"),
    mode: "replay",
    topic: "Something completely different from the recording",
    durationSeconds: 60,
    recordingId: SESSION,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.lesson.topic, recordedLesson().topic, "the recorded topic wins");
  assert.equal(result.lesson.preparedBy, `replay / ${SESSION}`);
  assert.equal(result.lesson.preparationLatencyMs, 0);
  assert.equal(result.lesson.steps.length, 12);
  assert.equal(result.plannerAttemptsUsed, 1);
  assert.deepEqual(result.ledger, {
    nextStepIndex: 0,
    conceptsPlanned: [],
    recentNarrations: [],
    recentVisuals: [],
  });
  assert.deepEqual(liveCalls, [], "prepareLesson must not be referenced in replay");
});

test("replay prepare refuses an unreadable or unknown recording", async () => {
  const empty = harness({});
  const missing = await createRuntimeDependencies(empty.io).prepare({
    sessionId: SESSION,
    mode: "replay",
    topic: "A topic long enough to pass validation",
    durationSeconds: 60,
    recordingId: SESSION,
  });
  assert.equal(missing.ok, false);
  if (missing.ok) return;
  assert.equal(missing.message, t("server.replayRecordingMissing", { id: SESSION }));

  const broken = harness(
    replayFiles({ [join(RECORDINGS_ROOT, SESSION, "lesson.json")]: "{oops" }),
  );
  const invalid = await createRuntimeDependencies(broken.io).prepare({
    sessionId: SESSION,
    mode: "replay",
    topic: "A topic long enough to pass validation",
    durationSeconds: 60,
    recordingId: SESSION,
  });
  assert.equal(invalid.ok, false);
  if (invalid.ok) return;
  assert.equal(invalid.message, t("server.replayRecordingMissing", { id: SESSION }));
  assert.deepEqual(broken.liveCalls, []);
});

test("replay prepare without a recording asks for one", async () => {
  const { io, liveCalls } = harness(replayFiles());
  const result = await createRuntimeDependencies(io).prepare({
    sessionId: SESSION,
    mode: "replay",
    topic: "A topic long enough to pass validation",
    durationSeconds: 60,
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.message, t("server.replayNeedsRecording"));
  assert.deepEqual(liveCalls, []);
});

test("a clip-only folder becomes a one-beat lesson", async () => {
  const directory = join(RECORDINGS_ROOT, CLIP_FOLDER);
  const { io, liveCalls } = harness({
    [join(directory, "scene-01.mp4")]: "binary",
    [join(directory, "scene-01.json")]: JSON.stringify({
      sceneNumber: 1,
      narration: "It's a high-speed, light-based highway connecting our world in milliseconds.",
      visualAction: "A cartoon globe rotates, wrapped in glowing fiber lines.",
      requestId: "01a070d8-2e37-7dd1-a8a9-4a2f561b8823",
      savedAt: "2026-09-05T09:13:39.751Z",
    }),
  });
  const result = await createRuntimeDependencies(io).prepare({
    sessionId: toClassroomSessionId("classroom-clip-session"),
    mode: "replay",
    topic: "The topic the lobby typed, which the recording overrules",
    durationSeconds: 60,
    recordingId: CLIP_FOLDER,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.lesson.targetSceneCount, 1);
  assert.equal(result.lesson.durationSeconds, 5);
  assert.equal(result.lesson.steps.length, 1);
  assert.equal(result.lesson.steps[0]?.role, "hook");
  assert.equal(result.lesson.steps[0]?.position, 1);
  assert.equal(
    result.lesson.steps[0]?.narration,
    "It's a high-speed, light-based highway connecting our world in milliseconds.",
  );
  assert.equal(result.lesson.title, "It's a high-speed, light-based");
  assert.equal(result.lesson.topic, "A cartoon globe rotates, wrapped in glowing fiber lines.");
  assert.equal(result.lesson.bigQuestion, result.lesson.topic);
  assert.equal(result.lesson.preparedBy, `replay-clip / ${CLIP_FOLDER}`);
  assert.equal(result.lesson.suggestedTopics.length, 3);
  for (const suggestion of result.lesson.suggestedTopics) {
    assert.ok(suggestion.length >= 8 && suggestion.length <= 500, suggestion);
  }
  assert.deepEqual(liveCalls, []);
});

test("a clip without a narration still produces a playable beat", async () => {
  const directory = join(RECORDINGS_ROOT, CLIP_FOLDER);
  const { io } = harness({
    [join(directory, "scene-01.mp4")]: "binary",
    [join(directory, "scene-02.mp4")]: "binary",
  });
  const result = await createRuntimeDependencies(io).prepare({
    sessionId: toClassroomSessionId("classroom-bare-clip"),
    mode: "replay",
    topic: "A topic long enough to pass validation",
    durationSeconds: 60,
    recordingId: CLIP_FOLDER,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.lesson.targetSceneCount, 2);
  assert.equal(result.lesson.steps[0]?.narration, REPLAY_CLIP_FALLBACK_NARRATION);
  assert.equal(result.lesson.steps[0]?.role, "hook");
  assert.equal(result.lesson.steps[1]?.role, "recap");
});

test("replay render serves the local clip and waits the fast delay by default", async () => {
  const { io, liveCalls, sleeps } = harness(replayFiles());
  const result = await createRuntimeDependencies(io).render({
    sessionId: toClassroomSessionId("classroom-any-session"),
    mode: "replay",
    sceneId: toSceneId("scene-1-abc"),
    plan: scenePlan(1),
    recordingId: SESSION,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.videoUrl, `/api/recordings/${SESSION}/scene-01.mp4`);
  assert.equal(result.providerUrl, result.videoUrl);
  assert.equal(result.expandedPrompt, null);
  assert.deepEqual(result.timings, {
    requestId: `replay:${SESSION}:scene-01`,
    queueWaitMs: null,
    inferenceMs: null,
    totalMs: REPLAY_FAST_DELAY_MS,
  });
  assert.deepEqual(sleeps, [REPLAY_FAST_DELAY_MS]);
  assert.deepEqual(liveCalls, [], "generateH3MaxClip must not be referenced in replay");
});

test("simulated delays replay the recorded generation time, or fall back", async () => {
  const recorded = harness(
    replayFiles({
      [join(RECORDINGS_ROOT, SESSION, "scene-01.json")]: JSON.stringify({
        generationTimeMs: 42_000,
        expandedPrompt: "the rewritten prompt fal returned",
      }),
    }),
    true,
  );
  const withSidecar = await createRuntimeDependencies(recorded.io).render({
    sessionId: SESSION,
    mode: "replay",
    sceneId: toSceneId("scene-1-abc"),
    plan: scenePlan(1),
    recordingId: SESSION,
  });
  assert.equal(withSidecar.ok, true);
  if (!withSidecar.ok) return;
  assert.equal(withSidecar.expandedPrompt, "the rewritten prompt fal returned");
  assert.equal(withSidecar.timings.totalMs, 42_000);
  assert.deepEqual(recorded.sleeps, [42_000]);

  const bare = harness(replayFiles(), true);
  const withoutSidecar = await createRuntimeDependencies(bare.io).render({
    sessionId: SESSION,
    mode: "replay",
    sceneId: toSceneId("scene-2-abc"),
    plan: scenePlan(2),
    recordingId: SESSION,
  });
  assert.equal(withoutSidecar.ok, true);
  assert.deepEqual(bare.sleeps, [REPLAY_FALLBACK_DELAY_MS]);
});

test("replay render reports a missing clip instead of calling a provider", async () => {
  const { io, liveCalls, sleeps } = harness(replayFiles());
  const result = await createRuntimeDependencies(io).render({
    sessionId: SESSION,
    mode: "replay",
    sceneId: toSceneId("scene-7-abc"),
    plan: scenePlan(7),
    recordingId: SESSION,
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "render-failed");
  assert.equal(result.message, "Replay clip scene-07.mp4 is missing");
  assert.deepEqual(sleeps, [], "a missing clip must not even wait");
  assert.deepEqual(liveCalls, []);
});

test("a live session delegates to the fal-backed providers", async () => {
  const { io, liveCalls } = harness({});
  const dependencies = createRuntimeDependencies(io);
  await assert.rejects(
    dependencies.prepare({
      sessionId: SESSION,
      mode: "live",
      topic: "A topic long enough to pass validation",
      durationSeconds: 60,
    }),
    /the live planner must never run/,
  );
  assert.ok(liveCalls.includes("prepare"), "a live session reaches the live planner");
  await assert.rejects(
    dependencies.render({
      sessionId: SESSION,
      mode: "live",
      sceneId: toSceneId("scene-1-abc"),
      plan: scenePlan(1),
    }),
    /generateH3MaxClip must never run/,
  );
});

test("scene file stems are zero-padded", () => {
  assert.equal(sceneFileStem(1), "scene-01");
  assert.equal(sceneFileStem(12), "scene-12");
});

test("the snapshot carries the session's own mode", () => {
  const { io } = harness(replayFiles());
  const runtime = new ClassroomRuntime(createRuntimeDependencies(io));
  const replayId: ClassroomSessionId = toClassroomSessionId("classroom-snapshot-replay");
  const replay = runtime.create({ sessionId: replayId, mode: "replay" });
  assert.equal(replay.mode, "replay");
  assert.equal(replay.paidAllowed, false);
  assert.equal(replay.configured, true);
  assert.equal(replay.fixture, true);

  const liveId: ClassroomSessionId = toClassroomSessionId("classroom-snapshot-live");
  const live = runtime.create({ sessionId: liveId, mode: "live" });
  assert.equal(live.mode, "live");
  assert.equal(live.paidAllowed, true);
  assert.equal(live.fixture, false);
});

test("a plan-less folder with a gap plays its clips in file order and skips the hole", async () => {
  const folder = toClassroomSessionId("playlist-child-gap");
  const directory = join(RECORDINGS_ROOT, folder);
  const { io, liveCalls } = harness({
    [join(directory, "scene-01.mp4")]: "binary",
    [join(directory, "scene-02.mp4")]: "binary",
    [join(directory, "scene-04.mp4")]: "binary",
    [join(directory, "scene-01.json")]: JSON.stringify({
      narration: "Beat one.",
      summary: "A short lesson that lost scene three.",
      savedAt: "2026-09-05T09:51:32.685Z",
    }),
  });
  const dependencies = createRuntimeDependencies(io);
  const prepared = await dependencies.prepare({
    sessionId: toClassroomSessionId("classroom-gap-session"),
    mode: "replay",
    topic: "ignored by replay, long enough for the boundary",
    durationSeconds: 60,
    recordingId: folder,
  });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  // Three clips exist, so the synthesized plan has three beats — not four with a hole.
  assert.equal(prepared.lesson.targetSceneCount, 3);
  // Beat 3 is the third clip present, which is scene-04.mp4 on disk.
  const third = await dependencies.render({
    sessionId: toClassroomSessionId("classroom-gap-session"),
    mode: "replay",
    sceneId: toSceneId("scene-3-abc"),
    plan: scenePlan(3),
    recordingId: folder,
  });
  assert.equal(third.ok, true);
  if (!third.ok) return;
  assert.equal(third.videoUrl, `/api/recordings/${folder}/scene-04.mp4`);
  assert.equal(third.timings.requestId, `replay:${folder}:scene-04`);
  // A folder WITH lesson.json keeps the direct scene-NN mapping (a missing clip is reported as such).
  const direct = await dependencies.render({
    sessionId: toClassroomSessionId("classroom-any-session"),
    mode: "replay",
    sceneId: toSceneId("scene-3-def"),
    plan: scenePlan(3),
    recordingId: SESSION,
  });
  assert.equal(direct.ok, false);
  if (!direct.ok) assert.match(direct.message, /scene-03\.mp4 is missing/);
  assert.deepEqual(liveCalls, []);
});
