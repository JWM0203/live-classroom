import { join } from "node:path";
import type { DownloadFetch } from "@/server/proxied-fetch";

/**
 * Local clip storage: every rendered clip is downloaded once, by the server, into
 * `recordings/<sessionId>/scene-NN.mp4`, and the browser plays that copy over localhost through
 * the Range route. The provider CDN is read exactly once per clip, at the server's pace, and the
 * archive is complete the moment the scene is ready. Pure: every side effect goes through `io`.
 */

export function clipFileName(sceneNumber: number): string {
  return `scene-${String(sceneNumber).padStart(2, "0")}.mp4`;
}

export function sidecarFileName(sceneNumber: number): string {
  return `scene-${String(sceneNumber).padStart(2, "0")}.json`;
}

export function localClipUrl(sessionId: string, sceneNumber: number): string {
  return `/api/recordings/${sessionId}/${clipFileName(sceneNumber)}`;
}

export type ClipStoreIo = Readonly<{
  fetch: DownloadFetch;
  mkdir(directory: string): Promise<void>;
  writeFile(path: string, data: Uint8Array | string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  now(): number;
  sleep(ms: number): Promise<void>;
}>;

export type StoreClipInput = Readonly<{
  root: string;
  sessionId: string;
  sceneNumber: number;
  providerUrl: string;
  /** Download attempts before giving up (default 2). */
  attempts?: number;
  /** Per-attempt timeout (default 60 s: a 3 MB clip at 100 KB/s). */
  timeoutMs?: number;
  retryDelayMs?: number;
}>;

export type StoreClipResult =
  | Readonly<{
      ok: true;
      path: string;
      localUrl: string;
      bytes: number;
      downloadMs: number;
      attempts: number;
    }>
  | Readonly<{ ok: false; message: string; downloadMs: number; attempts: number }>;

/** Statuses that will not change on retry: an expired signed URL, a refused request. */
const PERMANENT = new Set([400, 401, 403, 404, 410]);

function describeError(error: unknown, timeoutMs: number): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return `download timed out after ${timeoutMs} ms`;
    }
    return error.message;
  }
  return String(error);
}

export async function storeClip(io: ClipStoreIo, input: StoreClipInput): Promise<StoreClipResult> {
  const attempts = Math.max(1, input.attempts ?? 2);
  const timeoutMs = input.timeoutMs ?? 60_000;
  const retryDelayMs = input.retryDelayMs ?? 1_500;
  const directory = join(input.root, input.sessionId);
  const finalPath = join(directory, clipFileName(input.sceneNumber));
  // Written under a temporary name and renamed at the end, so the Range route never serves a
  // half-written clip (it already ignores zero-byte files; this closes the partial-file window).
  const partPath = `${finalPath}.part`;
  const startedAt = io.now();
  let lastMessage = "no download attempted";
  let used = 0;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    used = attempt;
    let permanent = false;
    try {
      const response = await io.fetch(input.providerUrl, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) {
        permanent = PERMANENT.has(response.status);
        throw new Error(`provider answered HTTP ${response.status}`);
      }
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.byteLength === 0) throw new Error("provider returned an empty file");
      await io.mkdir(directory);
      await io.writeFile(partPath, data);
      await io.rename(partPath, finalPath);
      return {
        ok: true,
        path: finalPath,
        localUrl: localClipUrl(input.sessionId, input.sceneNumber),
        bytes: data.byteLength,
        downloadMs: io.now() - startedAt,
        attempts: attempt,
      };
    } catch (error) {
      lastMessage = describeError(error, timeoutMs);
      if (permanent) break;
      if (attempt < attempts) await io.sleep(retryDelayMs);
    }
  }
  return { ok: false, message: lastMessage, downloadMs: io.now() - startedAt, attempts: used };
}

export type SceneSidecar = Readonly<{
  sceneNumber: number;
  narration: string;
  summary: string;
  prompt: string;
  expandedPrompt: string | null;
  generationTimeMs: number | null;
  sourceUrl: string;
  savedAt: string;
  storedLocally: boolean;
  downloadMs: number | null;
  bytes: number | null;
}>;

export async function writeSceneSidecar(
  io: Pick<ClipStoreIo, "mkdir" | "writeFile">,
  root: string,
  sessionId: string,
  sidecar: SceneSidecar,
): Promise<void> {
  const directory = join(root, sessionId);
  await io.mkdir(directory);
  await io.writeFile(join(directory, sidecarFileName(sidecar.sceneNumber)), JSON.stringify(sidecar, null, 2));
}
