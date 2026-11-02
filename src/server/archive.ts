import "server-only";

import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { LessonPlan } from "@/lib/classroom-types";
import { storeClip, writeSceneSidecar, type ClipStoreIo, type StoreClipResult } from "@/server/clip-store";
import { downloadFetch } from "@/server/proxied-fetch";

const RECORDINGS_ROOT = join(process.cwd(), "recordings");

const io: ClipStoreIo = {
  fetch: downloadFetch,
  mkdir: async (directory) => {
    await mkdir(directory, { recursive: true });
  },
  writeFile: (path, data) => writeFile(path, data),
  rename,
  now: () => Date.now(),
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

export function recordingsEnabled(): boolean {
  const flag = process.env.SAVE_RECORDINGS?.trim().toLowerCase();
  return !(flag === "0" || flag === "false" || flag === "off");
}

/**
 * Saves the lesson plan next to its clips so a replay session can re-teach the lesson without
 * a planner call. Best-effort: the lesson never depends on it.
 */
export async function archiveLessonPlan(input: {
  sessionId: string;
  lesson: LessonPlan;
}): Promise<void> {
  try {
    const directory = join(RECORDINGS_ROOT, input.sessionId);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "lesson.json"), `${JSON.stringify(input.lesson, null, 2)}\n`);
  } catch {
    // Archiving is best-effort; the lesson never depends on it.
  }
}

/**
 * Downloads the rendered clip into recordings/<sessionId>/ and writes its sidecar.
 *
 * Unlike the upstream fire-and-forget archive this is awaited by the render step: the browser
 * then plays the local copy over localhost instead of streaming from the provider CDN, and the
 * recording is complete by the time the scene is ready. A failed download leaves the scene
 * playable from the provider URL; the caller decides which URL to hand out.
 */
export async function archiveScene(input: {
  sessionId: string;
  sceneNumber: number;
  videoUrl: string;
  narration: string;
  summary: string;
  prompt: string;
  expandedPrompt?: string | null;
  generationTimeMs?: number | null;
}): Promise<StoreClipResult> {
  const stored = await storeClip(io, {
    root: RECORDINGS_ROOT,
    sessionId: input.sessionId,
    sceneNumber: input.sceneNumber,
    providerUrl: input.videoUrl,
  });
  if (stored.ok) {
    try {
      await writeSceneSidecar(io, RECORDINGS_ROOT, input.sessionId, {
        sceneNumber: input.sceneNumber,
        narration: input.narration,
        summary: input.summary,
        prompt: input.prompt,
        expandedPrompt: input.expandedPrompt ?? null,
        generationTimeMs: input.generationTimeMs ?? null,
        sourceUrl: input.videoUrl,
        savedAt: new Date().toISOString(),
        storedLocally: true,
        downloadMs: stored.downloadMs,
        bytes: stored.bytes,
      });
    } catch {
      // The clip is on disk and playable; a missing sidecar only costs replay its timing.
    }
  }
  return stored;
}
