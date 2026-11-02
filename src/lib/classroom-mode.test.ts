import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_480P_RATE_USD_PER_SECOND,
  describeClassroomStartup,
  isLiveDisabled,
  replaySimulatesDelays,
  resolvePricing,
} from "@/lib/classroom-mode";

test("an empty environment leaves the live entrance open and delays off", () => {
  assert.equal(isLiveDisabled({}), false);
  assert.equal(replaySimulatesDelays({}), false);
});

test("only the exact string 1 closes the live entrance", () => {
  assert.equal(isLiveDisabled({ CLASSROOM_DISABLE_LIVE: "1" }), true);
  for (const value of ["0", "true", "yes", "", " ", "on"]) {
    assert.equal(
      isLiveDisabled({ CLASSROOM_DISABLE_LIVE: value }),
      false,
      `CLASSROOM_DISABLE_LIVE=${JSON.stringify(value)}`,
    );
  }
});

test("only the exact string 1 replays recorded generation times", () => {
  assert.equal(replaySimulatesDelays({ CLASSROOM_REPLAY_SIMULATE_DELAYS: "1" }), true);
  for (const value of ["0", "true", "", " "]) {
    assert.equal(
      replaySimulatesDelays({ CLASSROOM_REPLAY_SIMULATE_DELAYS: value }),
      false,
      `CLASSROOM_REPLAY_SIMULATE_DELAYS=${JSON.stringify(value)}`,
    );
  }
});

test("pricing falls back to the fal list price and reports no confirmation", () => {
  const pricing = resolvePricing({}, 5, 12);
  assert.equal(pricing.rateUsdPerSecond, DEFAULT_480P_RATE_USD_PER_SECOND);
  assert.equal(pricing.clipSeconds, 5);
  assert.equal(pricing.lessonClips, 12);
  assert.equal(pricing.lessonSeconds, 60);
  assert.equal(pricing.clipUsd, 0.125);
  assert.equal(pricing.lessonUsd, 1.5);
  assert.equal(pricing.confirmedAt, null);
});

test("a configured rate and confirmation date are carried through", () => {
  const pricing = resolvePricing(
    {
      FAL_480P_RATE_USD_PER_SECOND: "0.00625",
      CLASSROOM_PRICE_CONFIRMED_AT: "2026-09-05T17:05+08:00",
    },
    5,
    12,
  );
  assert.equal(pricing.rateUsdPerSecond, 0.00625);
  assert.equal(pricing.clipUsd, 0.03125);
  assert.equal(pricing.lessonUsd, 0.375);
  assert.equal(pricing.confirmedAt, "2026-09-05T17:05+08:00");
});

test("a nonsense or non-positive rate falls back to the list price", () => {
  for (const value of ["abc", "0", "-1", ""]) {
    assert.equal(
      resolvePricing({ FAL_480P_RATE_USD_PER_SECOND: value }).rateUsdPerSecond,
      DEFAULT_480P_RATE_USD_PER_SECOND,
      `FAL_480P_RATE_USD_PER_SECOND=${JSON.stringify(value)}`,
    );
  }
});

test("the start-up line never carries the fal key", () => {
  assert.equal(
    describeClassroomStartup({ liveDisabled: false, keyConfigured: true, simulateDelays: true }),
    "[classroom] live=enabled key=configured simulateDelays=true",
  );
  assert.equal(
    describeClassroomStartup({ liveDisabled: true, keyConfigured: false, simulateDelays: false }),
    "[classroom] live=disabled key=missing simulateDelays=false",
  );
});
