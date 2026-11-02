import "server-only";

import { access, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  describeClassroomStartup,
  isLiveDisabled,
  replaySimulatesDelays,
} from "@/lib/classroom-mode";
import { ClassroomRuntime } from "@/server/classroom-runtime";
import { ClassroomPlaylistRuntime } from "@/server/classroom-playlist-runtime";
import { archiveLessonPlan, archiveScene, recordingsEnabled } from "@/server/archive";
import {
  createRuntimeDependencies,
  type ReplayIo,
  type RuntimeIo,
} from "@/server/classroom-runtime-dependencies";
import { generateH3MaxClip } from "@/server/fal";
import { classifyFalError } from "@/server/fal-error";
import { compileLessonScene, prepareLesson } from "@/server/lesson-producer";
import { describeDownloadProxy } from "@/server/proxied-fetch";

export const RECORDINGS_ROOT = join(process.cwd(), "recordings");

export function falKeyConfigured(): boolean {
  return falKey() !== null;
}

function falKey(): string | null {
  const key = process.env.FAL_KEY?.trim();
  return key ? key : null;
}

async function readTextFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

/** Zero-byte files are half-written archives, not clips; the library and replay both ignore them. */
async function listFiles(directory: string): Promise<readonly string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const info = await stat(join(directory, entry.name));
      if (info.size > 0) files.push(entry.name);
    }
    return files;
  } catch {
    return [];
  }
}

export async function listRecordingDirectories(root: string): Promise<readonly string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

export const recordingLibraryIo = { listDirectories: listRecordingDirectories, listFiles, readTextFile } as const;

const replayIo: ReplayIo = {
  recordingsRoot: RECORDINGS_ROOT,
  listFiles,
  readTextFile,
  fileExists: async (path: string): Promise<boolean> => {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  },
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  simulateDelays: () => replaySimulatesDelays(process.env),
};

// The live wiring is the upstream fal path, unchanged: prepare via the planner, render via H3 Max
// with the upstream retry policy, archive best-effort. Only a session created with mode "live"
// ever reaches it.
const liveProviders: RuntimeIo["live"] = {
  keyConfigured: () => falKey() !== null,
  prepare: async ({ sessionId, topic, durationSeconds }) => {
    const key = falKey();
    if (!key) {
      return { ok: false, message: "FAL_KEY is missing.", plannerAttemptsUsed: 1 };
    }
    const result = await prepareLesson({ topic, durationSeconds, falKey: key });
    if (result.ok && recordingsEnabled()) {
      void archiveLessonPlan({ sessionId, lesson: result.lesson });
    }
    return result;
  },
  render: async ({ sessionId, plan }) => {
    const key = falKey();
    if (!key) {
      return {
        ok: false,
        reason: "render-failed",
        message: "FAL_KEY is missing. Add it to .env.local and restart the app.",
      };
    }
    let generated;
    try {
      generated = await generateH3MaxClip({ prompt: plan.prompt, falKey: key });
    } catch (error) {
      const classified = classifyFalError(error);
      const deterministic =
        classified.code === "FAL_CONTENT_REJECTED" ||
        classified.code === "FAL_REQUEST_REJECTED";
      if (deterministic) {
        return { ok: false, reason: "render-failed", message: classified.message };
      }
      const balanceLock = classified.code === "FAL_BALANCE_EXHAUSTED";
      const retries = balanceLock ? 3 : 1;
      const delayMs = balanceLock ? 4_000 : 1_500;
      let lastMessage = classified.message;
      let recovered = null;
      for (let attempt = 0; attempt < retries && recovered === null; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        try {
          recovered = await generateH3MaxClip({ prompt: plan.prompt, falKey: key });
        } catch (retryError) {
          lastMessage = classifyFalError(retryError).message;
        }
      }
      if (recovered === null) {
        const attempts = retries === 1 ? "1 retry" : `${retries} retries`;
        return {
          ok: false,
          reason: "render-failed",
          message: `${lastMessage} (after ${attempts})`,
        };
      }
      generated = recovered;
    }
    // The clip is fetched once, here, through the configured proxy, and the browser plays the
    // local copy: the provider CDN link on this side of the world runs at or below the clip
    // bitrate, and a scene is only "ready" once its bytes are on disk. If the download fails the
    // scene still plays from the provider URL, as upstream did.
    let videoUrl = generated.providerUrl;
    let downloadMs: number | null = null;
    if (recordingsEnabled()) {
      const stored = await archiveScene({
        sessionId,
        sceneNumber: plan.sceneNumber,
        videoUrl: generated.providerUrl,
        narration: plan.narration,
        summary: plan.summary,
        prompt: plan.prompt,
        expandedPrompt: generated.expandedPrompt,
        generationTimeMs: generated.timings.totalMs,
      });
      if (stored.ok) {
        videoUrl = stored.localUrl;
        downloadMs = stored.downloadMs;
        console.info(
          `[classroom] scene ${plan.sceneNumber} stored locally: ${(stored.bytes / 1_000_000).toFixed(1)} MB in ${(stored.downloadMs / 1_000).toFixed(1)}s (${Math.round(stored.bytes / 1024 / Math.max(0.001, stored.downloadMs / 1_000))} KB/s, attempt ${stored.attempts})`,
        );
      } else {
        console.warn(
          `[classroom] scene ${plan.sceneNumber} could not be stored locally after ${stored.attempts} attempt(s): ${stored.message}; playing from the provider URL`,
        );
      }
    }
    return {
      ok: true,
      videoUrl,
      providerUrl: generated.providerUrl,
      expandedPrompt: generated.expandedPrompt,
      timings: { ...generated.timings, downloadMs },
    };
  },
};

function createRuntime(): ClassroomPlaylistRuntime {
  // One line per process, never the key itself.
  console.info(
    `${describeClassroomStartup({
      liveDisabled: isLiveDisabled(process.env),
      keyConfigured: falKey() !== null,
      simulateDelays: replaySimulatesDelays(process.env),
    })} ${describeDownloadProxy(process.env)}`,
  );
  const io: RuntimeIo = { compile: compileLessonScene, replay: replayIo, live: liveProviders };
  return new ClassroomPlaylistRuntime(new ClassroomRuntime(createRuntimeDependencies(io)));
}

declare global {
  var tungClassroomRuntimeV7: ClassroomPlaylistRuntime | undefined;
}

export function getClassroomRuntime(): ClassroomPlaylistRuntime {
  globalThis.tungClassroomRuntimeV7 ??= createRuntime();
  return globalThis.tungClassroomRuntimeV7;
}
