import assert from "node:assert/strict";
import test from "node:test";
import { hasBufferedClip, playToFirstFrame, remainingSegments } from "@/components/playback-media";
import { toLessonStepId, toPrompt, toSceneId } from "@/lib/classroom-boundaries";
import type { ClientPlaybackSegment } from "@/lib/classroom-types";

function buffered(ranges: number[][], duration = 5, readyState = 4) {
  return { duration, readyState, buffered: {
    length: ranges.length,
    start: (index: number) => ranges[index][0],
    end: (index: number) => ranges[index][1],
  } };
}

test("canplay is insufficient: require the whole finite clip without a hole in its buffer", () => {
  assert.equal(hasBufferedClip(buffered([[0, 0.8]], 5, 3)), false);
  assert.equal(hasBufferedClip(buffered([[0, 2], [3, 5]])), false);
  assert.equal(hasBufferedClip(buffered([[2, 5]])), false);
  assert.equal(hasBufferedClip(buffered([[0, 5]], NaN)), false);
  assert.equal(hasBufferedClip(buffered([[0, 5]], 5, 2)), false);
  assert.equal(hasBufferedClip(buffered([[0, 4.98]], 5, 3)), true);
});

class FakeVideo extends EventTarget {
  callbacks = new Map<number, VideoFrameRequestCallback>();
  plays = 0;
  error: Error | null = null;
  readyState = 4;
  videoWidth = 960;
  async play() { this.plays += 1; if (this.error) throw this.error; }
  requestVideoFrameCallback(callback: VideoFrameRequestCallback) { this.callbacks.set(1, callback); return 1; }
  cancelVideoFrameCallback(id: number) { this.callbacks.delete(id); }
  present() { this.callbacks.get(1)?.(0, {} as VideoFrameCallbackMetadata); }
}

test("each clip waits for its presented frame even after play resolves", async () => {
  const video = new FakeVideo();
  video.readyState = 1;
  let revealed = false;
  const playback = playToFirstFrame(video, new AbortController().signal).then(() => { revealed = true; });
  await Promise.resolve();
  assert.equal(video.plays, 1);
  assert.equal(revealed, false);
  video.present();
  await playback;
  assert.equal(revealed, true);
  assert.equal(video.callbacks.size, 0);
});

test("changing lessons cancels a pending handoff and releases the frame callback", async () => {
  const video = new FakeVideo();
  const controller = new AbortController();
  const playback = playToFirstFrame(video, controller.signal);
  controller.abort();
  await assert.rejects(playback, { name: "AbortError" });
  assert.equal(video.callbacks.size, 0);
  video.present();
  const next = playToFirstFrame(video, new AbortController().signal);
  video.present();
  await next;
  assert.equal(video.plays, 2);
});

test("autoplay refusal and decode failure remain distinguishable and release callbacks", async () => {
  const video = new FakeVideo();
  video.error = new DOMException("A gesture is needed", "NotAllowedError");
  await assert.rejects(playToFirstFrame(video, new AbortController().signal), { name: "NotAllowedError" });
  assert.equal(video.callbacks.size, 0);
  video.error = null;
  const failed = playToFirstFrame(video, new AbortController().signal);
  video.dispatchEvent(new Event("error"));
  await assert.rejects(failed, /Media playback failed/);
  assert.equal(video.callbacks.size, 0);
});

test("an occluded video's throttled frame callback cannot hold back its already decoded picture", async () => {
  const video = new FakeVideo();
  const playback = playToFirstFrame(video, new AbortController().signal);
  // No frame/animation callbacks: the prepared current frame is sufficient even when occluded.
  await playback;
  assert.equal(video.callbacks.size, 0);
});

test("a delayed server playhead or duplicate ready entry cannot replay a completed clip", () => {
  const clips = [1, 2, 3].map((number): ClientPlaybackSegment => ({
    kind: "skipped", id: toSceneId(`scene-${number}`), number, durationSeconds: 5,
    summary: "Recap", captions: [], reason: "delivery-failed", message: "Unavailable",
    prompt: toPrompt("A teaching scene"), purpose: { kind: "lesson", stepId: toLessonStepId(`step-${number}`) },
  }));
  assert.deepEqual(remainingSegments([clips[0], clips[0], clips[1], clips[1], clips[2]], new Set([clips[0].id])), clips.slice(1));
});
