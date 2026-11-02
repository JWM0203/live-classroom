import assert from "node:assert/strict";
import test from "node:test";
import { MESSAGES, translate, type Locale, type MessageKey } from "@/lib/i18n";

const LOCALES = ["zh-CN", "en"] as const satisfies readonly Locale[];

test("every locale carries exactly the same keys", () => {
  const english = Object.keys(MESSAGES.en).sort();
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(MESSAGES[locale]).sort(), english, `${locale} key set drifted`);
  }
});

test("no locale ships an empty string", () => {
  for (const locale of LOCALES) {
    for (const [key, value] of Object.entries(MESSAGES[locale])) {
      assert.ok(value.trim().length > 0, `${locale}/${key} is empty`);
    }
  }
});

test("every placeholder in English also exists in Simplified Chinese", () => {
  const placeholders = (value: string) => (value.match(/\{[a-zA-Z]+\}/g) ?? []).sort();
  for (const [key, value] of Object.entries(MESSAGES.en)) {
    assert.deepEqual(
      placeholders(MESSAGES["zh-CN"][key as MessageKey]),
      placeholders(value),
      `${key} placeholders drifted`,
    );
  }
});

test("interpolation fills named placeholders in both locales", () => {
  assert.equal(translate("en", "lineup.filming", { ready: 3, target: 12 }), "filming 3/12");
  assert.equal(translate("zh-CN", "lineup.filming", { ready: 3, target: 12 }), "拍摄中 3/12");
  assert.equal(
    translate("zh-CN", "guide.nothingQueuedAutoplay", { teacher: "Tung" }),
    "队列为空——本节结束后 Tung 会自动播放一个推荐主题。",
  );
  assert.equal(translate("en", "guide.timeLeft", { time: "0:22" }), "0:22 left");
  assert.equal(translate("zh-CN", "guide.timeLeft", { time: "0:22" }), "剩余 0:22");
});

test("an unknown placeholder is left in place instead of blanked", () => {
  assert.equal(translate("en", "guide.timeLeft", { nope: "x" }), "{time} left");
});

test("English stays byte-identical to the upstream copy", () => {
  assert.equal(MESSAGES.en["lobby.prompt"], "What do you want to learn about?");
  assert.equal(MESSAGES.en["guide.title"], "Program guide");
  assert.equal(MESSAGES.en["guide.upNext"], "Up next");
  assert.equal(MESSAGES.en["guide.addToQueue"], "Add to queue");
  assert.equal(MESSAGES.en["signoff.thanks"], "Thanks for watching!");
});

test("the mode switch is gone and the two entrances have their own copy", () => {
  const keys = new Set(Object.keys(MESSAGES.en));
  // Everything the run-mode toggle used to say; a page cannot switch mode any more.
  for (const dead of [
    "settings.mode",
    "settings.modeHint",
    "settings.switchConfirmTitle",
    "settings.switchConfirm",
    "settings.switchFailed",
    "mode.problem.busy",
    "mode.problem.locked",
    "notice.paidOff",
    "lobby.replayTitle",
  ]) {
    assert.equal(keys.has(dead), false, `${dead} outlived the mode toggle`);
  }
  for (const live of ["home.replayTitle", "home.liveTitle", "library.heading", "live.costLine", "settings.page"]) {
    assert.equal(keys.has(live), true, `${live} is missing`);
  }
});

test("the cost line names the clips, the rate and the lesson price in both locales", () => {
  const vars = { clips: 12, clipSeconds: 5, lessonUsd: "$1.50", rate: "$0.025" };
  assert.equal(
    translate("zh-CN", "live.costLine", vars),
    "每节课 12 段 × 5 秒 ≈ $1.50（$0.025/秒，以 fal 账单为准）。",
  );
  assert.match(translate("en", "live.costLine", vars), /12 clips × 5 s ≈ \$1\.50/);
});

test("the runtime locale store flips t() and notifies subscribers", async () => {
  const { getLocale, setLocale, subscribeLocale, t, isLocale, LOCALE } = await import("@/lib/i18n");
  const initial = getLocale();
  let notified = 0;
  const unsubscribe = subscribeLocale(() => { notified += 1; });
  try {
    setLocale("en");
    assert.equal(t("lobby.prompt"), "What do you want to learn about?");
    setLocale("zh-CN");
    assert.equal(t("lobby.prompt"), "你想学什么？");
    setLocale("zh-CN");
    assert.equal(notified, 2, "setting the same locale again must not notify");
    assert.equal(isLocale("en"), true);
    assert.equal(isLocale("fr"), false);
    assert.equal(isLocale(null), false);
    assert.ok(LOCALE === "zh-CN" || LOCALE === "en");
  } finally {
    unsubscribe();
    setLocale(initial);
  }
});
