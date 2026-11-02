import type { ClientPlaybackSegment, SceneId } from "@/lib/classroom-types";

type BufferedMedia = Pick<HTMLVideoElement, "readyState" | "duration" | "buffered">;

// These are short, finite clips. HAVE_FUTURE_DATA alone may mean only a fraction of a second:
// download the whole clip before handing it to the screen so network stalls happen off screen.
export function hasBufferedClip(video: BufferedMedia): boolean {
  if (video.readyState < 3 || !Number.isFinite(video.duration) || video.duration <= 0) return false;
  for (let index = 0; index < video.buffered.length; index += 1) {
    if (video.buffered.start(index) <= 0.05 && video.buffered.end(index) >= video.duration - 0.05) return true;
  }
  return false;
}

// Reports and polling can arrive after the browser has already advanced. Never replay a locally
// completed clip, or spend one of the three media slots on a duplicate/stale server playhead.
export function remainingSegments(
  segments: readonly (ClientPlaybackSegment | null)[],
  completed: ReadonlySet<SceneId>,
): ClientPlaybackSegment[] {
  const seen = new Set(completed);
  return segments.filter((segment): segment is ClientPlaybackSegment => {
    if (!segment || seen.has(segment.id)) return false;
    seen.add(segment.id);
    return true;
  });
}

type PresentableVideo = Pick<HTMLVideoElement, "play" | "readyState" | "videoWidth" | "addEventListener" | "removeEventListener"> &
  Partial<Pick<HTMLVideoElement, "requestVideoFrameCallback" | "cancelVideoFrameCallback">>;

// A resolved play() promise alone isn't proof a frame is decoded. Reserve the incoming slot and
// keep the previous clip visible until both are ready. Cancellation releases every callback when
// the lesson changes; an old promise must never swap the screen or pause a newly assigned clip.
export function playToFirstFrame(video: PresentableVideo, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let frame: number | null = null;
    let playing = false;
    let presented = false;
    let settled = false;
    const clean = () => {
      if (frame !== null) video.cancelVideoFrameCallback?.(frame);
      signal.removeEventListener("abort", abort);
      video.removeEventListener("error", failed);
      video.removeEventListener("loadeddata", decoded);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clean();
      reject(error);
    };
    const finish = () => {
      if (settled || !playing || !presented) return;
      settled = true;
      clean();
      resolve();
    };
    const abort = () => fail(new DOMException("Playback activation cancelled", "AbortError"));
    const failed = () => fail(new Error("Media playback failed"));
    const decoded = () => {
      if (video.readyState >= 2 && video.videoWidth > 0) { presented = true; finish(); }
    };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    video.addEventListener("error", failed, { once: true });
    video.addEventListener("loadeddata", decoded);
    if (video.requestVideoFrameCallback) {
      frame = video.requestVideoFrameCallback(() => { presented = true; finish(); });
    }
    void video.play().then(() => {
      if (settled) return;
      playing = true;
      // Chromium throttles frame/animation callbacks for occluded players/windows. A fully buffered
      // clip already has its current frame decoded; don't wait another callback while audio runs.
      decoded();
      finish();
    }, fail);
  });
}
