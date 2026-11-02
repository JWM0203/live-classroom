import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  describeRecording,
  listRecordings,
  type RecordingLibraryIo,
} from "@/server/recording-library";

const fixture = JSON.parse(
  readFileSync(new URL("../../fixtures/lessons/dns-zh-CN.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

// A valid LessonPlan for the parser: the fixture carries extra teaching fields, which are ignored.
const lessonJson = JSON.stringify(fixture);

const ROOT = join("C:", "root");

function fakeIo(tree: Record<string, Record<string, string>>): RecordingLibraryIo {
  const norm = (value: string) => value.replace(/\\/g, "/");
  return {
    listDirectories: async () => Object.keys(tree),
    listFiles: async (directory) => {
      const name = norm(directory).split("/").pop() ?? "";
      return Object.keys(tree[name] ?? {});
    },
    readTextFile: async (path) => {
      const parts = norm(path).split("/");
      const file = parts.pop() ?? "";
      const dir = parts.pop() ?? "";
      return tree[dir]?.[file] ?? null;
    },
  };
}

const clipSidecar = JSON.stringify({
  sceneNumber: 1,
  narration: "It's a high-speed, light-based highway connecting our world in milliseconds.",
  visualAction: "A cartoon globe rotates, wrapped in glowing fiber lines.",
  requestId: "01a070d8-2e37-7dd1-a8a9-4a2f561b8823",
  savedAt: "2026-09-05T09:13:39.751Z",
});

test("a complete recording is a lesson, sourced live, with a thumbnail and no prompts", async () => {
  const io = fakeIo({
    "classroom-complete": {
      "lesson.json": lessonJson,
      ...Object.fromEntries(
        Array.from({ length: 12 }, (_, index) => [
          `scene-${String(index + 1).padStart(2, "0")}.mp4`,
          "",
        ]),
      ),
      "scene-01.json": JSON.stringify({ savedAt: "2026-09-01T00:00:00.000Z" }),
    },
  });
  const [recording] = await listRecordings(ROOT, io);
  assert.ok(recording);
  assert.equal(recording.id, "classroom-complete");
  assert.equal(recording.kind, "lesson");
  assert.equal(recording.source, "live");
  assert.equal(recording.title, "互联网的通讯录");
  assert.equal(recording.language, "zh-CN");
  assert.equal(recording.sceneCount, 12);
  assert.equal(recording.availableClips, 12);
  assert.equal(recording.clipSeconds, 5);
  assert.equal(recording.savedAt, "2026-09-01T00:00:00.000Z");
  assert.equal(recording.thumbnailUrl, "/api/recordings/classroom-complete/scene-01.mp4");
  assert.ok(recording.preparedBy);
  assert.ok(!("prompt" in recording), "summaries must not leak prompts");
  assert.ok(!("expandedPrompt" in recording), "summaries must not leak expanded prompts");
});

test("a plan with missing clips is partial", async () => {
  const io = fakeIo({
    "classroom-partial": {
      "lesson.json": lessonJson,
      "scene-01.mp4": "",
      "scene-02.mp4": "",
      "scene-01.json": JSON.stringify({ savedAt: "2026-09-02T00:00:00.000Z" }),
    },
  });
  const [recording] = await listRecordings(ROOT, io);
  assert.equal(recording?.kind, "partial");
  assert.equal(recording?.sceneCount, 12);
  assert.equal(recording?.availableClips, 2);
});

test("a folder of clips without a plan is a clip test", async () => {
  const io = fakeIo({
    "T1-clip-2026-09-05T09-13-29-475Z": {
      "scene-01.mp4": "",
      "scene-01.json": clipSidecar,
    },
  });
  const [recording] = await listRecordings(ROOT, io);
  assert.ok(recording);
  assert.equal(recording.kind, "clip");
  assert.equal(recording.source, "clip-test");
  assert.equal(recording.title, "It's a high-speed, light-based");
  assert.equal(recording.topic, "A cartoon globe rotates, wrapped in glowing fiber lines.");
  assert.equal(recording.language, "en");
  assert.equal(recording.sceneCount, 1);
  assert.equal(recording.availableClips, 1);
  assert.equal(recording.preparedBy, null);
  assert.equal(recording.savedAt, "2026-09-05T09:13:39.751Z");
});

test("several clips with no request id and no plan are an incomplete lesson of unknown origin", async () => {
  const io = fakeIo({
    "playlist-child-7a5dc0e1": {
      "scene-01.mp4": "",
      "scene-02.mp4": "",
      "scene-01.json": JSON.stringify({
        narration: "让我们一起看看三维建模到底是怎么回事。",
        summary: "三维建模入门",
        savedAt: "2026-09-05T09:51:32.685Z",
      }),
    },
  });
  const [recording] = await listRecordings(ROOT, io);
  assert.equal(recording?.kind, "partial");
  assert.equal(recording?.source, "unknown");
  assert.equal(recording?.title, "三维建模入门");
  assert.equal(recording?.language, "zh-CN");
  assert.equal(recording?.sceneCount, 2);
});

test("folders without clips, with bad names, or with a broken plan are skipped", async () => {
  const io = fakeIo({
    "classroom-no-clips": { "lesson.json": lessonJson },
    "classroom-empty": {},
    "bad name!": { "lesson.json": lessonJson, "scene-01.mp4": "" },
    "classroom-broken": { "lesson.json": "{not json", "scene-01.mp4": "" },
  });
  assert.deepEqual(await listRecordings(ROOT, io), []);
});

test("recordings are newest first, undated folders last", async () => {
  const io = fakeIo({
    "classroom-older": {
      "scene-01.mp4": "",
      "scene-01.json": JSON.stringify({ narration: "Older", savedAt: "2026-09-01T00:00:00.000Z" }),
    },
    "classroom-undated": { "scene-01.mp4": "" },
    "classroom-newer": {
      "scene-01.mp4": "",
      "scene-01.json": JSON.stringify({ narration: "Newer", savedAt: "2026-09-05T00:00:00.000Z" }),
    },
  });
  assert.deepEqual(
    (await listRecordings(ROOT, io)).map((recording) => recording.id),
    ["classroom-newer", "classroom-older", "classroom-undated"],
  );
});

test("the thumbnail points at the lowest-numbered clip that exists", async () => {
  const io = fakeIo({
    "classroom-gap": {
      "scene-03.mp4": "",
      "scene-05.mp4": "",
      "scene-03.json": JSON.stringify({ narration: "Third", savedAt: "2026-09-04T00:00:00.000Z" }),
    },
  });
  const [recording] = await listRecordings(ROOT, io);
  assert.equal(recording?.thumbnailUrl, "/api/recordings/classroom-gap/scene-03.mp4");
  assert.equal(recording?.savedAt, "2026-09-04T00:00:00.000Z");
  assert.equal(recording?.availableClips, 2);
});

test("describeRecording hands the caller the plan and the clip numbers", async () => {
  const io = fakeIo({
    "classroom-described": {
      "lesson.json": lessonJson,
      "scene-01.mp4": "",
      "scene-04.mp4": "",
    },
  });
  const described = await describeRecording(ROOT, "classroom-described", io);
  assert.ok(described);
  assert.equal(described.lesson?.targetSceneCount, 12);
  assert.deepEqual(described.clipNumbers, [1, 4]);
  assert.equal(described.summary.kind, "partial");
  assert.equal(await describeRecording(ROOT, "classroom-missing", io), null);
});
