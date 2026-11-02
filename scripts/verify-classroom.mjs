// No-spend smoke test against a real production build: boots `next start` with a blank FAL_KEY and
// proves the app serves, creates sessions, and refuses to admit any paid work without a key.
// Run `npm run build` first; then `npm run verify`.
import { spawn } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";

const port = 3217;
const baseUrl = `http://127.0.0.1:${port}`;

function check(condition, message) {
  if (!condition) throw new Error(message);
  process.stdout.write(`✓ ${message}\n`);
}

async function waitForServer() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error("The production server did not become ready within 30 seconds");
}

// Spawned in its own process group so the whole tree (npm wrapper + next server) can be killed:
// killing only the wrapper orphans the server on Linux and hangs CI on its open output pipes.
// On Windows `spawn("npm")` is ENOENT (the launcher is npm.cmd, which Node refuses to spawn without a
// shell), so run the Next.js bin directly with the current Node — no wrapper, nothing to orphan.
const windows = process.platform === "win32";
const nextBin = new URL("../node_modules/next/dist/bin/next", import.meta.url);
const server = spawn(
  windows ? process.execPath : "npm",
  windows
    ? [fileURLToPath(nextBin), "start", "-H", "127.0.0.1", "-p", String(port)]
    : ["run", "start", "--", "-H", "127.0.0.1", "-p", String(port)],
  {
    cwd: process.cwd(),
    // A blank key with a live session is the no-spend shape this script proves. Mode is a property
    // of the session now, so it is chosen per request below, not through the environment.
    env: { ...process.env, PORT: String(port), FAL_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: !windows,
  },
);

let serverOutput = "";
server.stdout.on("data", (chunk) => { serverOutput += chunk.toString(); });
server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

try {
  await waitForServer();

  const pageResponse = await fetch(baseUrl);
  const page = await pageResponse.text();
  check(pageResponse.status === 200, "home page responds with HTTP 200");
  // Task-based entrances, in either supported build-time locale.
  const entranceHeadings = ["Teaching Classroom", "教学课堂"];
  check(
    entranceHeadings.some((heading) => page.includes(heading)),
    "home page renders the entrance",
  );
  check(page.includes('href="/replay"') && page.includes('href="/live"'), "home links to both teaching tasks");
  check(page.includes("<canvas"), "home includes the 3D classroom");

  const replayResponse = await fetch(`${baseUrl}/replay`);
  const replayPage = await replayResponse.text();
  check(replayResponse.status === 200, "replay lobby responds with HTTP 200");
  const lobbyPrompts = ["Course library", "课程库"];
  check(lobbyPrompts.some((prompt) => replayPage.includes(prompt)), "replay lobby renders");
  check(replayPage.includes("<canvas"), "the course library opens inside the 3D classroom");

  const createResponsePage = await fetch(`${baseUrl}/live`);
  const createPage = await createResponsePage.text();
  check(createResponsePage.status === 200 && createPage.includes('id="lesson-topic"'), "lesson preparation renders without starting a lesson");
  check(createPage.includes("<canvas"), "lesson preparation keeps the 3D classroom");
  const welcomeResponse = await fetch(`${baseUrl}/welcome`);
  const welcomePage = await welcomeResponse.text();
  check(welcomeResponse.status === 200 && welcomePage.includes("assistant-explaining.png"), "welcome page renders the seal assistant");

  const configResponse = await fetch(`${baseUrl}/api/classroom/config`);
  const configBody = await configResponse.json();
  check(configResponse.status === 200, "the config endpoint answers");
  check(
    configBody?.config?.keyConfigured === false && typeof configBody?.config?.pricing?.lessonUsd === "number",
    "the config endpoint reports the blank key without leaking it",
  );
  check(
    !JSON.stringify(configBody).toLowerCase().includes("fal_key") &&
      !("key" in (configBody?.config ?? {})),
    "the config endpoint never carries the key itself",
  );

  const modelessResponse = await fetch(`${baseUrl}/api/classroom`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId: "classroom-no-spend-modeless" }),
  });
  const modeless = await modelessResponse.json();
  check(
    modelessResponse.status === 400 && modeless?.error?.code === "MODE_REQUIRED",
    "a create request without a mode is refused with MODE_REQUIRED",
  );

  const sessionId = "classroom-no-spend-verification";
  const createResponse = await fetch(`${baseUrl}/api/classroom`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId, mode: "live" }),
  });
  const created = await createResponse.json();
  check(createResponse.status === 200, "idle live session can be created");
  check(
    created?.outcome?.snapshot?.configured === false &&
      created?.outcome?.snapshot?.metrics?.estimatedSpendCents === 0,
    "blank-key session is unconfigured and has admitted zero provider work",
  );

  const startResponse = await fetch(`${baseUrl}/api/classroom/${sessionId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      kind: "start",
      id: "command-no-spend-start",
      topic: "Why does the Moon appear to change shape?",
      durationSeconds: 60,
      atMs: Date.now(),
    }),
  });
  const started = await startResponse.json();
  check(startResponse.status === 200, "start returns an explicit setup result without a key");
  check(
    started?.outcome?.snapshot?.production?.kind === "idle" &&
      started?.outcome?.snapshot?.metrics?.estimatedSpendCents === 0 &&
      started?.outcome?.snapshot?.scenes?.length === 0,
    "missing-key start fails before lesson planning or any H3 admission",
  );
} catch (error) {
  process.stderr.write(`${serverOutput}\n`);
  throw error;
} finally {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    server.kill("SIGTERM");
  }
}
