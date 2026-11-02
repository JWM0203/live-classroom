// Server-side environment switches for the classroom. Mode is a property of a *session* now (the
// client asks for "replay" or "live" when it creates one), so nothing here decides a mode: the
// environment only closes the live entrance, prices the estimates, and tunes replay timing.
//
// Pure functions over an env record; no process.env access at module scope, so the tests can pass
// an object and the config route can pass process.env.

import type { ClassroomPricing } from "@/lib/classroom-contract";

export type { ClassroomPricing };

export type ClassroomModeEnv = Readonly<Record<string, string | undefined>>;

function trimmed(value: string | undefined): string {
  return value?.trim() ?? "";
}

function isEnabled(value: string | undefined): boolean {
  return trimmed(value) === "1";
}

/**
 * CLASSROOM_DISABLE_LIVE=1 closes the live entrance on this machine: `POST /api/classroom` refuses
 * `mode: "live"` and the lobby hides the live path. Replay keeps working.
 */
export function isLiveDisabled(env: ClassroomModeEnv = process.env): boolean {
  return isEnabled(env.CLASSROOM_DISABLE_LIVE);
}

/**
 * CLASSROOM_REPLAY_SIMULATE_DELAYS=1 makes a replayed clip become ready after the generation time
 * recorded in its sidecar (3000 ms when it has none); 0 replays at ~300 ms for fast UI work.
 */
export function replaySimulatesDelays(env: ClassroomModeEnv = process.env): boolean {
  return isEnabled(env.CLASSROOM_REPLAY_SIMULATE_DELAYS);
}

/** Price used for every on-screen estimate. Defaults to fal's 480P list price; the promo rate must be opted into. */
export const DEFAULT_480P_RATE_USD_PER_SECOND = 0.025;

export function resolvePricing(
  env: ClassroomModeEnv = process.env,
  clipSeconds = 5,
  lessonClips = 12,
): ClassroomPricing {
  const raw = Number(trimmed(env.FAL_480P_RATE_USD_PER_SECOND));
  const rateUsdPerSecond =
    Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_480P_RATE_USD_PER_SECOND;
  const lessonSeconds = clipSeconds * lessonClips;
  return {
    rateUsdPerSecond,
    clipSeconds,
    lessonClips,
    lessonSeconds,
    clipUsd: clipSeconds * rateUsdPerSecond,
    lessonUsd: lessonSeconds * rateUsdPerSecond,
    confirmedAt: trimmed(env.CLASSROOM_PRICE_CONFIRMED_AT) || null,
  };
}

/** One start-up line per process. Never carries the fal key, only whether one is present. */
export function describeClassroomStartup(input: {
  liveDisabled: boolean;
  keyConfigured: boolean;
  simulateDelays: boolean;
}): string {
  return [
    "[classroom]",
    `live=${input.liveDisabled ? "disabled" : "enabled"}`,
    `key=${input.keyConfigured ? "configured" : "missing"}`,
    `simulateDelays=${input.simulateDelays}`,
  ].join(" ");
}
