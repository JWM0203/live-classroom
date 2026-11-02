import assert from "node:assert/strict";
import { basename } from "node:path";
import test from "node:test";
import {
  clipFileName,
  localClipUrl,
  storeClip,
  writeSceneSidecar,
  type ClipStoreIo,
} from "@/server/clip-store";
import type { DownloadResponse } from "@/server/proxied-fetch";

type Responder = () => Promise<DownloadResponse>;

function body(bytes: number): DownloadResponse {
  return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(bytes).fill(7).buffer };
}

function status(code: number): DownloadResponse {
  return { ok: false, status: code, arrayBuffer: async () => new ArrayBuffer(0) };
}

function fakeIo(responders: Responder[]) {
  const files = new Map<string, Uint8Array | string>();
  const log: string[] = [];
  let clock = 0;
  const io: ClipStoreIo = {
    fetch: async () => {
      const next = responders.shift();
      if (!next) throw new Error("unexpected extra fetch");
      clock += 1_000;
      return next();
    },
    mkdir: async (directory) => {
      log.push(`mkdir ${basename(directory)}`);
    },
    writeFile: async (path, data) => {
      files.set(path, data);
      log.push(`write ${basename(path)}`);
    },
    rename: async (from, to) => {
      const data = files.get(from);
      if (data === undefined) throw new Error(`rename of missing ${from}`);
      files.delete(from);
      files.set(to, data);
      log.push(`rename ${basename(from)} -> ${basename(to)}`);
    },
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      log.push(`sleep ${ms}`);
    },
  };
  return { io, files, log };
}

const input = { root: "/rec", sessionId: "classroom-abc", sceneNumber: 3, providerUrl: "https://cdn.example/clip.mp4" };

test("file names are zero-padded and the local URL points at the Range route", () => {
  assert.equal(clipFileName(3), "scene-03.mp4");
  assert.equal(clipFileName(12), "scene-12.mp4");
  assert.equal(localClipUrl("classroom-abc", 7), "/api/recordings/classroom-abc/scene-07.mp4");
});

test("a clip is written under a temporary name and renamed once it is complete", async () => {
  const { io, files, log } = fakeIo([async () => body(2_048)]);
  const result = await storeClip(io, input);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.bytes, 2_048);
  assert.equal(result.attempts, 1);
  assert.equal(result.localUrl, "/api/recordings/classroom-abc/scene-03.mp4");
  assert.match(result.path, /scene-03\.mp4$/);
  assert.deepEqual(log, ["mkdir classroom-abc", "write scene-03.mp4.part", "rename scene-03.mp4.part -> scene-03.mp4"]);
  assert.equal([...files.keys()].some((path) => path.endsWith(".part")), false);
});

test("a transient provider error is retried after the retry delay", async () => {
  const { io, log } = fakeIo([async () => status(503), async () => body(10)]);
  const result = await storeClip(io, { ...input, retryDelayMs: 250 });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.ok(log.includes("sleep 250"));
});

test("an expired or refused URL is not retried", async () => {
  const { io, log } = fakeIo([async () => status(404)]);
  const result = await storeClip(io, { ...input, attempts: 3 });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.attempts, 1);
  assert.match(result.message, /HTTP 404/);
  assert.equal(log.some((line) => line.startsWith("sleep")), false);
});

test("network failures and empty bodies exhaust the attempts and report the last reason", async () => {
  const { io } = fakeIo([
    async () => { throw new Error("socket hang up"); },
    async () => body(0),
  ]);
  const result = await storeClip(io, { ...input, attempts: 2 });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.attempts, 2);
  assert.match(result.message, /empty file/);
  assert.ok(result.downloadMs > 0);
});

test("a timeout is reported as such", async () => {
  const { io } = fakeIo([async () => { throw new DOMException("aborted", "TimeoutError"); }]);
  const result = await storeClip(io, { ...input, attempts: 1, timeoutMs: 5_000 });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.message, /timed out after 5000 ms/);
});

test("the sidecar keeps the replay keys and records how the clip was stored", async () => {
  const { io, files } = fakeIo([]);
  await writeSceneSidecar(io, "/rec", "classroom-abc", {
    sceneNumber: 3,
    narration: "旁白",
    summary: "Summary",
    prompt: "Prompt",
    expandedPrompt: null,
    generationTimeMs: 3_210,
    sourceUrl: "https://cdn.example/clip.mp4",
    savedAt: "2026-09-07T00:00:00.000Z",
    storedLocally: true,
    downloadMs: 6_700,
    bytes: 2_048,
  });
  const [path, data] = [...files.entries()][0];
  assert.match(path, /scene-03\.json$/);
  const parsed = JSON.parse(String(data));
  assert.equal(parsed.generationTimeMs, 3_210);
  assert.equal(parsed.expandedPrompt, null);
  assert.equal(parsed.storedLocally, true);
  assert.equal(parsed.downloadMs, 6_700);
});
