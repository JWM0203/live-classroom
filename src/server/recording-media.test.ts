import assert from "node:assert/strict";
import test from "node:test";
import { join, resolve } from "node:path";
import {
  RECORDING_FILE_PATTERN,
  contentLengthOf,
  contentRangeHeader,
  parseRangeHeader,
  resolveRecordingPath,
} from "@/server/recording-media";

const SIZE = 1_000;

test("a missing or non-bytes Range header serves the whole file", () => {
  for (const header of [null, undefined, "", "   ", "items=0-10", "bytes"]) {
    assert.deepEqual(parseRangeHeader(header, SIZE), { kind: "full" }, String(header));
  }
});

test("an open-ended range runs to the last byte", () => {
  assert.deepEqual(parseRangeHeader("bytes=0-", SIZE), {
    kind: "partial",
    range: { start: 0, end: 999 },
  });
  assert.deepEqual(parseRangeHeader("bytes=500-", SIZE), {
    kind: "partial",
    range: { start: 500, end: 999 },
  });
});

test("a closed range is honoured and clamped to the file size", () => {
  assert.deepEqual(parseRangeHeader("bytes=10-19", SIZE), {
    kind: "partial",
    range: { start: 10, end: 19 },
  });
  assert.deepEqual(parseRangeHeader("bytes=990-5000", SIZE), {
    kind: "partial",
    range: { start: 990, end: 999 },
  });
  assert.deepEqual(parseRangeHeader(" BYTES=0-0 ", SIZE), {
    kind: "partial",
    range: { start: 0, end: 0 },
  });
});

test("a suffix range returns the tail, clamped to the file", () => {
  assert.deepEqual(parseRangeHeader("bytes=-100", SIZE), {
    kind: "partial",
    range: { start: 900, end: 999 },
  });
  assert.deepEqual(parseRangeHeader("bytes=-5000", SIZE), {
    kind: "partial",
    range: { start: 0, end: 999 },
  });
});

test("out-of-bounds and inverted ranges are unsatisfiable", () => {
  assert.deepEqual(parseRangeHeader("bytes=1000-1100", SIZE), { kind: "unsatisfiable" });
  assert.deepEqual(parseRangeHeader("bytes=20-10", SIZE), { kind: "unsatisfiable" });
  assert.deepEqual(parseRangeHeader("bytes=-0", SIZE), { kind: "unsatisfiable" });
  assert.deepEqual(parseRangeHeader("bytes=0-0", 0), { kind: "unsatisfiable" });
});

test("multi-range and malformed specs fall back to the whole file", () => {
  assert.deepEqual(parseRangeHeader("bytes=0-10,20-30", SIZE), { kind: "full" });
  assert.deepEqual(parseRangeHeader("bytes=abc-def", SIZE), { kind: "full" });
  assert.deepEqual(parseRangeHeader("bytes=10-xyz", SIZE), { kind: "full" });
});

test("range headers translate into HTTP header values", () => {
  const range = { start: 900, end: 999 };
  assert.equal(contentLengthOf(range), 100);
  assert.equal(contentRangeHeader(range, SIZE), "bytes 900-999/1000");
});

test("only two-digit scene clips match the file pattern", () => {
  assert.ok(RECORDING_FILE_PATTERN.test("scene-01.mp4"));
  assert.ok(RECORDING_FILE_PATTERN.test("scene-12.mp4"));
  for (const name of [
    "scene-1.mp4",
    "scene-001.mp4",
    "scene-01.json",
    "scene-01.mp4.exe",
    "lesson.json",
    "../scene-01.mp4",
    "scene-01.mp4/../../.env.local",
  ]) {
    assert.equal(RECORDING_FILE_PATTERN.test(name), false, name);
  }
});

test("recording paths resolve under the recordings root only", () => {
  const root = resolve("/srv/app/recordings");
  assert.equal(
    resolveRecordingPath(root, "classroom-abc", "scene-03.mp4"),
    resolve(join(root, "classroom-abc", "scene-03.mp4")),
  );
  for (const [sessionId, file] of [
    ["..", "scene-01.mp4"],
    ["../..", "scene-01.mp4"],
    ["a/../..", "scene-01.mp4"],
    ["a\\..\\..", "scene-01.mp4"],
    ["classroom-abc", "../../.env.local"],
    ["classroom-abc", "lesson.json"],
  ] as const) {
    assert.equal(resolveRecordingPath(root, sessionId, file), null, `${sessionId}/${file}`);
  }
});
