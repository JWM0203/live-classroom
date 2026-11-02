import assert from "node:assert/strict";
import test from "node:test";
import { playbackRunway } from "@/lib/playback-runway";

const base = {
  hasPlaybackBegun: false,
  playback: { kind: "priming" }, production: { kind: "teaching" },
  policy: { startupRunwayScenes: 2 }, lesson: { targetSceneCount: 12 }, scenes: [],
} as const;

test("startup and recovery build a runway; uninterrupted playback does not wait for extra clips", () => {
  assert.equal(playbackRunway(base, 2), 2);
  assert.equal(playbackRunway({ ...base, hasPlaybackBegun: true, playback: { kind: "playing" } }, 2), 0);
  assert.equal(playbackRunway({ ...base, hasPlaybackBegun: true, playback: { kind: "buffering" } }, 2), 2);
});

test("a single clip and the last clip after an underrun can finish without a two-clip deadlock", () => {
  assert.equal(playbackRunway({ ...base, lesson: { targetSceneCount: 1 } }, 2), 1);
  assert.equal(playbackRunway({ ...base, hasPlaybackBegun: true, playback: { kind: "buffering" },
    production: { kind: "draining" }, scenes: [{ kind: "played" }, { kind: "ready" }],
  }, 2), 1);
  assert.equal(playbackRunway({ ...base, production: { kind: "draining" } }, 2), 0);
});
