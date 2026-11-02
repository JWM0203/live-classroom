import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { compileH3ScenePrompt, TEACHER } from "@/lib/classroom-config";
import {
  checkNarration,
  countChineseCharacters,
  languageOfNarration,
  resolveLessonLanguage,
  ZH_NARRATION_LIMITS,
} from "@/lib/lesson-language";
import { parseInitialLesson } from "@/server/lesson-plan-parser";
import type { LessonDurationSeconds } from "@/lib/classroom-types";
import type { LessonLanguage } from "@/lib/lesson-language";

function parsePlannerLessonForTest(input: {
  topic: string;
  durationSeconds: LessonDurationSeconds;
  output: string;
  language: LessonLanguage;
}) {
  return parseInitialLesson({ ...input, latencyMs: 0, preparedBy: "test" });
}

const scene = {
  sceneNumber: 3,
  visualAction: "A name card flips over and becomes a number card.",
  narration: "把名字换成数字，这一步叫 DNS 解析。",
};

test("CLASSROOM_LANGUAGE defaults to zh-CN and only explicit English switches the baseline", () => {
  assert.equal(resolveLessonLanguage(undefined), "zh-CN");
  assert.equal(resolveLessonLanguage(""), "zh-CN");
  assert.equal(resolveLessonLanguage("zh-CN"), "zh-CN");
  assert.equal(resolveLessonLanguage("en"), "en");
  assert.equal(resolveLessonLanguage(" EN-US "), "en");
});

test("Chinese narration is measured in Chinese characters, not whitespace tokens", () => {
  assert.equal(countChineseCharacters("电脑先问 DNS 服务器：这个名字对应哪个地址？"), 17);
  assert.equal(countChineseCharacters("It's a high-speed, light-based highway."), 0);
  assert.equal(languageOfNarration("网址是给人记的名字，好记好念。"), "zh-CN");
  assert.equal(languageOfNarration("Think of website names as easy-to-remember nicknames."), "en");
});

test("narration check rejects non-Chinese and over-long lines before any video is admitted", () => {
  assert.deepEqual(checkNarration("网址是给人记的名字，好记好念。", "zh-CN"), { ok: true });
  const english = checkNarration("Think of website names as nicknames.", "zh-CN");
  assert.equal(english.ok, false);
  const tooLong = checkNarration("这是一句故意写得非常非常长、远远超过五秒钟能够自然讲完的中文旁白台词内容。", "zh-CN");
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert.match(tooLong.reason, new RegExp(`most ${ZH_NARRATION_LIMITS.hardMax}`));
  assert.deepEqual(checkNarration("Think of website names as nicknames.", "en"), { ok: true });
  assert.equal(checkNarration("   ", "en").ok, false);
});

test("explicit English narration retains its English voice without Mandarin instructions", () => {
  const prompt = compileH3ScenePrompt(
    { sceneNumber: 7, visualAction: "A globe rotates.", narration: "It connects our world." },
    "en",
  );
  assert.ok(prompt.includes(`Voice: ${TEACHER.voice}.`));
  assert.ok(prompt.includes("speaks this line with visible lip sync"));
  assert.ok(!prompt.includes("Mandarin"));
});

test("the Chinese prompt swaps the voice and never carries the American-English instruction", () => {
  const prompt = compileH3ScenePrompt(scene, "zh-CN");
  assert.ok(prompt.includes(`Voice: ${TEACHER.voiceZh}.`));
  assert.ok(prompt.includes("speaks this line in Mandarin Chinese"));
  assert.ok(prompt.includes(scene.narration));
  assert.ok(!prompt.includes("American English"));
  // Character sheet and style paragraph are language-independent and must survive verbatim.
  for (const line of TEACHER.characterSheet) assert.ok(prompt.includes(line));
});

test("omitting the prompt language uses the same Mandarin setting as new lessons", () => {
  assert.equal(compileH3ScenePrompt(scene), compileH3ScenePrompt(scene, "zh-CN"));
});

test("a Chinese planner reply with one over-long line is rejected with the offending step", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("../../fixtures/lessons/dns-zh-CN.json", import.meta.url), "utf8"),
  ) as { title: string; bigQuestion: string; suggestedTopics: string[]; steps: { role: string; narration: string; concept: string; visualAction: string }[] };
  const good = parsePlannerLessonForTest({
    topic: "DNS",
    durationSeconds: 60,
    language: "zh-CN",
    output: JSON.stringify({
      title: fixture.title,
      bigQuestion: fixture.bigQuestion,
      suggestedTopics: fixture.suggestedTopics,
      steps: fixture.steps.map((step) => ({ role: step.role, narration: step.narration, concept: step.concept, visualAction: step.visualAction })),
    }),
  });
  assert.equal(good.steps.length, 12);
  assert.ok(good.steps.every((step) => countChineseCharacters(step.narration) <= ZH_NARRATION_LIMITS.hardMax));

  const steps = fixture.steps.map((step) => ({ role: step.role, narration: step.narration, concept: step.concept, visualAction: step.visualAction }));
  steps[4] = { ...steps[4]!, narration: "当你在浏览器里输入一个网址的时候，你的电脑会先去问一台专门负责解析域名的服务器这个名字到底对应哪一个地址。" };
  assert.throws(
    () =>
      parsePlannerLessonForTest({
        topic: "DNS",
        durationSeconds: 60,
        language: "zh-CN",
        output: JSON.stringify({ title: fixture.title, bigQuestion: fixture.bigQuestion, suggestedTopics: fixture.suggestedTopics, steps }),
      }),
    /Step 5: narration has \d+ Chinese characters/,
  );

  const englishSteps = steps.map((step) => ({ ...step, narration: "An English line slipped through." }));
  assert.throws(
    () =>
      parsePlannerLessonForTest({
        topic: "DNS",
        durationSeconds: 60,
        language: "zh-CN",
        output: JSON.stringify({ title: fixture.title, bigQuestion: fixture.bigQuestion, suggestedTopics: fixture.suggestedTopics, steps: englishSteps }),
      }),
    /Step 1: narration must be spoken Mandarin Chinese/,
  );
});

test("the zh-CN fixture lesson obeys its own length rule and stays English in visualAction", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("../../fixtures/lessons/dns-zh-CN.json", import.meta.url), "utf8"),
  ) as { steps: { narration: string; visualAction: string }[]; suggestedTopics: string[] };
  assert.equal(fixture.steps.length, 12);
  for (const step of fixture.steps) {
    const count = countChineseCharacters(step.narration);
    assert.ok(count >= ZH_NARRATION_LIMITS.targetMin && count <= ZH_NARRATION_LIMITS.targetMax, `${step.narration} has ${count}`);
    assert.equal(countChineseCharacters(step.visualAction), 0, step.visualAction);
  }
  assert.equal(fixture.suggestedTopics.length, 3);
});
