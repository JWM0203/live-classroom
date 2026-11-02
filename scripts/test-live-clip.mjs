// T1 — one PAID 5-second H3 Max Turbo clip through fal's queue API, with a full evidence trail.
//
//   node scripts/test-live-clip.mjs --allow-paid [--max-cost-usd 0.20] [--rate-usd-per-second 0.025]
//                                   [--beat "visual beat"] [--narration "spoken line"]
//
// Refuses to spend unless --allow-paid is present AND the reserved estimate fits --max-cost-usd.
// Uses queue.submit so the request id is persisted the moment fal accepts the job, then polls
// status → result, downloads the mp4 into recordings/<runId>/ and writes reports/<runId>/.
// This is a single-clip probe: it never starts a lesson, queues a topic, or touches the planner.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { fal } from "@fal-ai/client";
import { compileH3ScenePrompt, H3_MAX_CONFIG } from "../src/lib/classroom-config.ts";
import { checkNarration, resolveLessonLanguage } from "../src/lib/lesson-language.ts";
import { downloadFetch } from "../src/server/proxied-fetch.ts";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
};

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const envValue = (name) => env.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1]?.trim() ?? "";

const allowPaid = flag("--allow-paid");
const maxCostUsd = Number(option("--max-cost-usd", "0.20"));
const rateUsdPerSecond = Number(option("--rate-usd-per-second", envValue("FAL_480P_RATE_USD_PER_SECOND") || "0.025"));
const safetyFactor = 1.1;
const durationSeconds = H3_MAX_CONFIG.duration;
const baseCostUsd = durationSeconds * rateUsdPerSecond;
const reserveUsd = Math.ceil(baseCostUsd * safetyFactor * 1_000_000) / 1_000_000;

const key = envValue("FAL_KEY");
const missing = [];
if (!key) missing.push("FAL_KEY is empty in .env.local");
if (!allowPaid) missing.push("--allow-paid was not passed (owner authorization for ONE paid clip)");
if (!Number.isFinite(rateUsdPerSecond) || rateUsdPerSecond <= 0) missing.push("rate must be a positive number");
if (reserveUsd > maxCostUsd) missing.push(`reserve $${reserveUsd} exceeds --max-cost-usd $${maxCostUsd}`);
if (missing.length > 0) {
  console.error("Refusing to spend. Missing/failed preconditions:");
  for (const item of missing) console.error(`  - ${item}`);
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const runId = `T1-clip-${stamp}`;
const reportDir = join(process.cwd(), "reports", runId);
const mediaDir = join(process.cwd(), "recordings", runId);
mkdirSync(reportDir, { recursive: true });
mkdirSync(mediaDir, { recursive: true });
const eventsPath = join(reportDir, "events.jsonl");
const event = (kind, data = {}) => {
  const record = { t: new Date().toISOString(), tMs: Date.now(), runId, kind, ...data };
  appendFileSync(eventsPath, JSON.stringify(record) + "\n");
  console.log(`[${record.t}] ${kind}${Object.keys(data).length ? " " + JSON.stringify(data) : ""}`);
};

// --language zh-CN|en (default: CLASSROOM_LANGUAGE from .env.local, else Mandarin like the app).
const language = resolveLessonLanguage(option("--language", envValue("CLASSROOM_LANGUAGE")));
const visualAction =
  option("--beat", null) ??
  "A simplified cartoon globe rotates, wrapped in a web of glowing interconnected fiber lines.";
const narration =
  option("--narration", null) ??
  (language === "zh-CN"
    ? "光纤像高速公路，瞬间连接全世界。"
    : "It's a high-speed, light-based highway connecting our world in milliseconds.");
const narrationCheck = checkNarration(narration, language);
if (!narrationCheck.ok) {
  console.error(`Refusing to spend: ${narrationCheck.reason}`);
  process.exit(2);
}
const prompt = compileH3ScenePrompt({ sceneNumber: 1, visualAction, narration }, language);
const input = {
  prompt,
  duration: H3_MAX_CONFIG.duration,
  resolution: H3_MAX_CONFIG.resolution,
  aspect_ratio: H3_MAX_CONFIG.aspectRatio,
  seed: H3_MAX_CONFIG.seed,
  prompt_expansion_mode: H3_MAX_CONFIG.promptExpansionMode,
};

writeFileSync(
  join(reportDir, "plan.json"),
  JSON.stringify(
    {
      runId,
      mode: "LIVE",
      endpoint: H3_MAX_CONFIG.endpoint,
      input: { ...input, prompt: undefined },
      promptChars: prompt.length,
      language,
      visualAction,
      narration,
      pricing: { rateUsdPerSecond, durationSeconds, baseCostUsd, safetyFactor, reserveUsd, maxCostUsd },
      keyConfigured: true,
    },
    null,
    2,
  ),
);
writeFileSync(join(reportDir, "prompt.txt"), prompt);

fal.config({ credentials: key });
event("submit:begin", { endpoint: H3_MAX_CONFIG.endpoint, reserveUsd });
const submittedAtMs = Date.now();
let submission;
try {
  submission = await fal.queue.submit(H3_MAX_CONFIG.endpoint, { input });
} catch (error) {
  event("submit:error", { message: error instanceof Error ? error.message : String(error) });
  writeFileSync(
    join(reportDir, "summary.json"),
    JSON.stringify({ runId, outcome: "submission_failed", reserveUsd, billing: "unknown — no request id" }, null, 2),
  );
  process.exit(1);
}
const requestId = submission.request_id;
// Persist the id immediately: if this process dies now, the ledger still knows a paid job may exist.
writeFileSync(join(reportDir, "submission.json"), JSON.stringify({ requestId, submittedAtMs, ...submission }, null, 2));
event("submit:accepted", { requestId, queuePosition: submission.queue_position ?? null });

let firstInProgressAtMs = null;
let lastStatus = null;
let queueLogs = [];
const deadlineMs = Date.now() + 10 * 60 * 1000;
while (Date.now() < deadlineMs) {
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  let status;
  try {
    status = await fal.queue.status(H3_MAX_CONFIG.endpoint, { requestId, logs: true });
  } catch (error) {
    event("status:error", { message: error instanceof Error ? error.message : String(error) });
    continue;
  }
  if (Array.isArray(status.logs)) {
    queueLogs = status.logs.map((entry) => (typeof entry?.message === "string" ? entry.message : JSON.stringify(entry)));
  }
  if (status.status !== lastStatus) {
    lastStatus = status.status;
    event("status:change", { status: status.status, queuePosition: status.queue_position ?? null });
  }
  if (status.status === "IN_PROGRESS" && firstInProgressAtMs === null) firstInProgressAtMs = Date.now();
  if (status.status === "COMPLETED") break;
}
if (lastStatus !== "COMPLETED") {
  event("observe:timeout", { lastStatus });
  writeFileSync(
    join(reportDir, "summary.json"),
    JSON.stringify({ runId, requestId, outcome: "observation_timeout", lastStatus, reserveUsd, billing: "unknown — keep reserve" }, null, 2),
  );
  process.exit(1);
}

const result = await fal.queue.result(H3_MAX_CONFIG.endpoint, { requestId });
const completedAtMs = Date.now();
const data = result?.data ?? {};
const videoUrl = data?.video?.url ?? null;
const expandedPrompt = typeof data?.expanded_prompt === "string" ? data.expanded_prompt : null;
const inferenceSeconds = typeof data?.timings?.inference === "number" ? data.timings.inference : null;
event("result:received", { videoUrl: videoUrl ? "yes" : "no", inferenceSeconds, expandedChars: expandedPrompt?.length ?? null });
writeFileSync(join(reportDir, "result.json"), JSON.stringify(result, null, 2));
if (expandedPrompt) writeFileSync(join(reportDir, "expanded-prompt.txt"), expandedPrompt);

let download = null;
if (videoUrl) {
  const downloadStartMs = Date.now();
  // Same proxied download path as the app: Node's own fetch ignores HTTPS_PROXY.
  const response = await downloadFetch(videoUrl, { signal: AbortSignal.timeout(120_000) });
  if (response.ok) {
    const bytes = Buffer.from(await response.arrayBuffer());
    const mediaPath = join(mediaDir, "scene-01.mp4");
    writeFileSync(mediaPath, bytes);
    writeFileSync(
      join(mediaDir, "scene-01.json"),
      JSON.stringify({ sceneNumber: 1, narration, visualAction, prompt, expandedPrompt, sourceUrl: videoUrl, requestId, savedAt: new Date().toISOString() }, null, 2),
    );
    download = {
      path: mediaPath,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      downloadMs: Date.now() - downloadStartMs,
    };
    event("download:saved", { bytes: download.bytes, downloadMs: download.downloadMs });
  } else {
    event("download:failed", { httpStatus: response.status });
  }
}

let probe = null;
if (download) {
  const ffprobe = spawnSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", download.path],
    { encoding: "utf8" },
  );
  if (ffprobe.status === 0) {
    const parsed = JSON.parse(ffprobe.stdout);
    const video = parsed.streams?.find((stream) => stream.codec_type === "video") ?? null;
    const audio = parsed.streams?.find((stream) => stream.codec_type === "audio") ?? null;
    probe = {
      durationSeconds: parsed.format?.duration ? Number(parsed.format.duration) : null,
      video: video ? { codec: video.codec_name, width: video.width, height: video.height, fps: video.r_frame_rate } : null,
      audio: audio ? { codec: audio.codec_name, sampleRate: audio.sample_rate, channels: audio.channels } : null,
    };
    event("ffprobe:ok", probe);
  } else {
    event("ffprobe:unavailable", { status: ffprobe.status, error: ffprobe.error?.message ?? null });
  }
}

const sheetSurvival = {
  nose: /nose/i, cheeks: /cheek/i, teeth: /teeth/i, irises: /iris/i, feet: /feet|toes/i,
  "three fingers": /three-finger|three finger/i, "flat top": /flat rounded top|rounded top/i,
  "no clothing": /no clothing|no tie|no hat/i, bat: /\bbat\b/i, accent: /American/i,
};
const survived = expandedPrompt
  ? Object.fromEntries(Object.entries(sheetSurvival).map(([name, re]) => [name, re.test(expandedPrompt)]))
  : null;

const summary = {
  runId,
  mode: "LIVE",
  outcome: videoUrl ? (download ? "clip_generated_and_saved" : "clip_generated_download_failed") : "completed_without_video",
  endpoint: H3_MAX_CONFIG.endpoint,
  requestId,
  timeline: {
    submittedAt: new Date(submittedAtMs).toISOString(),
    queueWaitMs: firstInProgressAtMs === null ? null : firstInProgressAtMs - submittedAtMs,
    totalMs: completedAtMs - submittedAtMs,
    upstreamInferenceSeconds: inferenceSeconds,
    pollingNote: "status polled every 1 s; queueWaitMs is first observed IN_PROGRESS minus submit ack (≤1 s granularity)",
  },
  media: download ? { ...download, probe } : null,
  expandedPromptChars: expandedPrompt?.length ?? null,
  characterSheetSurvived: survived,
  queueLogs,
  cost: {
    rateUsdPerSecond,
    durationSeconds,
    estimatedUsd: baseCostUsd,
    reservedUsd: reserveUsd,
    officialBilledUsd: null,
    note: "estimate = duration × confirmed rate; official fal invoice not checked by this script",
  },
};
writeFileSync(join(reportDir, "summary.json"), JSON.stringify(summary, null, 2));
const md = [
  `# ${runId} — LIVE single clip`,
  "",
  `- outcome: **${summary.outcome}**`,
  `- request id: \`${requestId}\``,
  `- queue wait: ${summary.timeline.queueWaitMs ?? "n/a"} ms · total submit→result: ${summary.timeline.totalMs} ms · upstream inference: ${inferenceSeconds ?? "n/a"} s`,
  download ? `- media: ${download.bytes} bytes, sha256 ${download.sha256.slice(0, 16)}…, ffprobe ${probe ? `${probe.durationSeconds}s ${probe.video?.width}x${probe.video?.height} audio=${probe.audio ? "yes" : "no"}` : "n/a"}` : "- media: not saved",
  `- estimated cost: $${baseCostUsd.toFixed(5)} at $${rateUsdPerSecond}/s (reserved $${reserveUsd}); official bill: not checked`,
  survived ? `- character sheet survived rewrite: ${Object.entries(survived).map(([k, v]) => `${k}=${v ? "Y" : "-"}`).join("  ")}` : "- expanded prompt: not returned",
  "",
].join("\n");
writeFileSync(join(reportDir, "summary.md"), md);
console.log("\n" + md);
