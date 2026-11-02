// Passive observer for a running classroom session: polls GET /api/classroom/<sessionId>, records every
// scene / production / playback / metrics transition to reports/<runId>/events.jsonl, and writes a
// summary with the timeline evidence (first playback, per-scene generation, "still generating while
// playing", server-side seam gaps). It never sends a command, so it can never cause spend.
//
//   node scripts/observe-session.mjs <sessionId> [--base http://127.0.0.1:3000] [--run-id T2-...]
//                                                [--interval-ms 500] [--timeout-seconds 1200]
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const sessionId = args.find((value) => !value.startsWith("--"));
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
};
if (!sessionId) {
  console.error("usage: node scripts/observe-session.mjs <sessionId> [--base url] [--run-id id]");
  process.exit(2);
}
const base = option("--base", "http://127.0.0.1:3000").replace(/[/]+$/, "");
const intervalMs = Number(option("--interval-ms", "500"));
const timeoutMs = Number(option("--timeout-seconds", "1200")) * 1000;
const runId = option("--run-id", `T2-observe-${new Date().toISOString().replace(/[:.]/g, "-")}`);
const reportDir = join(process.cwd(), "reports", runId);
mkdirSync(reportDir, { recursive: true });
const eventsPath = join(reportDir, "events.jsonl");

const event = (kind, data = {}) => {
  const record = { t: new Date().toISOString(), tMs: Date.now(), runId, sessionId, kind, ...data };
  appendFileSync(eventsPath, JSON.stringify(record) + "\n");
  console.log(`[${record.t.slice(11, 23)}] ${kind} ${JSON.stringify(data)}`);
  return record;
};

const sceneKinds = new Map();
const sceneRecords = new Map();
let lastProduction = null;
let lastPlayback = null;
let lastPhase = null;
let lastMetrics = null;
let lastWarning = null;
let lastLogId = 0;
let startObservedAtMs = null;
let firstPlayingAtMs = null;
let firstPlayingConcurrentlyGenerating = null;
let snapshot = null;
let sawActivity = false;
const beganAtMs = Date.now();

event("observe:begin", { base, intervalMs });
while (Date.now() - beganAtMs < timeoutMs) {
  await new Promise((resolve) => setTimeout(resolve, intervalMs));
  let payload;
  try {
    const response = await fetch(`${base}/api/classroom/${sessionId}`, { cache: "no-store" });
    payload = await response.json();
    if (!payload?.ok) {
      event("poll:error", { status: response.status, error: payload?.error ?? null });
      continue;
    }
  } catch (error) {
    event("poll:network-error", { message: error instanceof Error ? error.message : String(error) });
    continue;
  }
  snapshot = payload.outcome.snapshot;
  const now = Date.now();

  if (snapshot.phase !== lastPhase) {
    event("phase", { from: lastPhase, to: snapshot.phase });
    lastPhase = snapshot.phase;
  }
  const productionKey = JSON.stringify(snapshot.production);
  if (productionKey !== lastProduction) {
    event("production", snapshot.production);
    if (snapshot.production.kind !== "idle" && startObservedAtMs === null) startObservedAtMs = now;
    if (snapshot.production.kind !== "idle") sawActivity = true;
    lastProduction = productionKey;
  }
  const playbackKey = JSON.stringify(snapshot.playback);
  if (playbackKey !== lastPlayback) {
    event("playback", snapshot.playback);
    lastPlayback = playbackKey;
  }
  if (snapshot.warning !== lastWarning) {
    event("warning", { warning: snapshot.warning });
    lastWarning = snapshot.warning;
  }
  for (const log of snapshot.logs ?? []) {
    if (log.id > lastLogId) {
      event("server-log", { level: log.level, atMs: log.atMs, message: log.message });
      lastLogId = log.id;
    }
  }
  for (const scene of snapshot.scenes ?? []) {
    const previous = sceneKinds.get(scene.number);
    if (previous !== scene.kind) {
      const generatingCount = snapshot.scenes.filter((s) => s.kind === "generating").length;
      const readyCount = snapshot.scenes.filter((s) => s.kind === "ready").length;
      const detail = {
        scene: scene.number,
        from: previous ?? null,
        to: scene.kind,
        generationTimeMs: scene.generationTimeMs ?? null,
        startedAtMs: scene.startedAtMs ?? null,
        endedAtMs: scene.endedAtMs ?? null,
        requestId: scene.segment?.timings?.requestId ?? null,
        queueWaitMs: scene.segment?.timings?.queueWaitMs ?? null,
        inferenceMs: scene.segment?.timings?.inferenceMs ?? null,
        totalMs: scene.segment?.timings?.totalMs ?? null,
        generatingNow: generatingCount,
        readyNow: readyCount,
        message: scene.message ?? null,
      };
      event("scene", detail);
      sceneKinds.set(scene.number, scene.kind);
      const record = sceneRecords.get(scene.number) ?? { scene: scene.number, transitions: [] };
      record.transitions.push({ tMs: now, to: scene.kind });
      if (scene.kind === "ready" || scene.kind === "playing" || scene.kind === "played") {
        record.generationTimeMs = scene.generationTimeMs ?? record.generationTimeMs ?? null;
        record.timings = scene.segment?.timings ?? record.timings ?? null;
      }
      if (scene.kind === "playing") {
        record.playStartedAtMs = scene.startedAtMs ?? null;
        if (firstPlayingAtMs === null) {
          firstPlayingAtMs = now;
          firstPlayingConcurrentlyGenerating = generatingCount;
          event("evidence:first-playing", {
            scene: scene.number,
            wallSinceStartObservedMs: startObservedAtMs === null ? null : now - startObservedAtMs,
            scenesStillGenerating: generatingCount,
            scenesReadyAhead: readyCount,
            scenesNotYetSubmitted: snapshot.scenes.filter((s) => s.kind === "waiting" || s.kind === "planned").length,
          });
        }
      }
      if (scene.kind === "played") {
        record.playStartedAtMs = scene.startedAtMs ?? record.playStartedAtMs ?? null;
        record.playEndedAtMs = scene.endedAtMs ?? null;
      }
      sceneRecords.set(scene.number, record);
    }
  }
  const metricsKey = JSON.stringify(snapshot.metrics);
  if (metricsKey !== lastMetrics) {
    event("metrics", snapshot.metrics);
    lastMetrics = metricsKey;
  }
  if (sawActivity && (snapshot.phase === "complete" || snapshot.phase === "failed")) {
    // Give the playlist runtime a moment to settle, then stop.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    break;
  }
}

const scenes = [...sceneRecords.values()].sort((a, b) => a.scene - b.scene);
const seams = [];
for (let index = 1; index < scenes.length; index += 1) {
  const previous = scenes[index - 1];
  const current = scenes[index];
  if (previous.playEndedAtMs && current.playStartedAtMs) {
    seams.push({ from: previous.scene, to: current.scene, gapMs: current.playStartedAtMs - previous.playEndedAtMs });
  }
}
const generationTimes = scenes.map((s) => s.generationTimeMs).filter((v) => typeof v === "number");
const stats = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    n: sorted.length,
    min: sorted[0],
    median: sorted[Math.floor(sorted.length / 2)],
    mean: Math.round(sum / sorted.length),
    max: sorted[sorted.length - 1],
  };
};
const summary = {
  runId,
  sessionId,
  mode: "LIVE (observed server-side via /api/classroom; timestamps are server or observer clock, not browser first-frame)",
  finalPhase: snapshot?.phase ?? null,
  topic: snapshot?.topic ?? null,
  lessonTitle: snapshot?.lesson?.title ?? null,
  preparedBy: snapshot?.lesson?.preparedBy ?? null,
  preparationLatencyMs: snapshot?.lesson?.preparationLatencyMs ?? null,
  targetSceneCount: snapshot?.lesson?.targetSceneCount ?? null,
  firstPlaying: {
    wallSinceStartObservedMs: firstPlayingAtMs === null || startObservedAtMs === null ? null : firstPlayingAtMs - startObservedAtMs,
    scenesStillGeneratingAtThatMoment: firstPlayingConcurrentlyGenerating,
  },
  generationTimeMs: stats(generationTimes),
  queueWaitMs: stats(scenes.map((s) => s.timings?.queueWaitMs).filter((v) => typeof v === "number")),
  inferenceMs: stats(scenes.map((s) => s.timings?.inferenceMs).filter((v) => typeof v === "number")),
  seams: { count: seams.length, over1000ms: seams.filter((s) => s.gapMs > 1000), all: seams },
  finalMetrics: snapshot?.metrics ?? null,
  scenes,
  observerNote: `polled every ${intervalMs} ms; scene state changes are detected with up to ${intervalMs} ms lag`,
};
writeFileSync(join(reportDir, "summary.json"), JSON.stringify(summary, null, 2));
writeFileSync(join(reportDir, "final-snapshot.json"), JSON.stringify(snapshot, null, 2));
const lines = [
  `# ${runId} — observed session ${sessionId}`,
  "",
  `- final phase: **${summary.finalPhase}** · topic: ${summary.topic ?? "n/a"} · title: ${summary.lessonTitle ?? "n/a"}`,
  `- planner: ${summary.preparedBy ?? "n/a"} in ${summary.preparationLatencyMs ?? "n/a"} ms`,
  `- first scene playing: ${summary.firstPlaying.wallSinceStartObservedMs ?? "n/a"} ms after start observed; ${summary.firstPlaying.scenesStillGeneratingAtThatMoment ?? "n/a"} scene(s) still generating at that moment`,
  `- generation time per clip (server, submit→result): ${summary.generationTimeMs ? `n=${summary.generationTimeMs.n} min=${summary.generationTimeMs.min} median=${summary.generationTimeMs.median} mean=${summary.generationTimeMs.mean} max=${summary.generationTimeMs.max} ms` : "n/a"}`,
  `- seams: ${summary.seams.count} measured, ${summary.seams.over1000ms.length} over 1000 ms`,
  `- final metrics: ${JSON.stringify(summary.finalMetrics)}`,
  "",
  "| scene | generation ms | queue wait ms | inference ms | play start | play end |",
  "|---:|---:|---:|---:|---|---|",
  ...scenes.map((s) => `| ${s.scene} | ${s.generationTimeMs ?? ""} | ${s.timings?.queueWaitMs ?? ""} | ${s.timings?.inferenceMs ?? ""} | ${s.playStartedAtMs ? new Date(s.playStartedAtMs).toISOString().slice(11, 23) : ""} | ${s.playEndedAtMs ? new Date(s.playEndedAtMs).toISOString().slice(11, 23) : ""} |`),
  "",
];
writeFileSync(join(reportDir, "summary.md"), lines.join("\n"));
console.log("\n" + lines.join("\n"));
