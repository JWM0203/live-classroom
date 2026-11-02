import assert from "node:assert/strict";
import test from "node:test";
import {
  compileH3ScenePrompt,
  compileSignoffImagePrompt,
  lessonPlannerSystemPrompt,
  teacherVoice,
  TEACHER,
} from "./classroom-config";
import { preparationPrompt } from "../server/lesson-plan-parser";

test("planning, video and sign-off art share the seal identity without the retired style", () => {
  const prompts = [
    lessonPlannerSystemPrompt(),
    compileH3ScenePrompt({ sceneNumber: 1, visualAction: "Seal gestures beside a globe.", narration: "光纤像高速公路，瞬间连接全世界。" }),
    compileSignoffImagePrompt("光纤如何传递信息"),
  ];
  for (const prompt of prompts) {
    assert.match(prompt, /original anthropomorphic seal/);
    assert.match(prompt, /two short flippers and two small tail flukes/);
    assert.match(prompt, /No external ears, no wings/);
    assert.match(prompt, /No held props/);
    assert.match(prompt, /blue-and-white campus palette/);
    assert.match(prompt, /hand-drawn 2D cel animation/);
    assert.match(prompt, /no 3D rendering/);
    assert.doesNotMatch(prompt, /Tung|wooden log|baseball bat|1970s|stylized 3D|3D animated educational episode/i);
    for (const line of TEACHER.characterSheet) assert.ok(prompt.includes(line));
  }
});

test("the Chinese planner and default voice keep language and anatomy constraints", () => {
  const system = lessonPlannerSystemPrompt();
  const request = preparationPrompt("DNS 与网址解析", 12, "", "zh-CN");
  assert.match(system, /standard Mandarin Chinese/);
  assert.match(system, /Only visualAction uses English/);
  assert.match(system, /must not replace the presenter/);
  assert.doesNotMatch(system, /keep every numbered line in the final prompt/i);
  assert.match(request, /Simplified Chinese/);
  assert.match(request, /seal assistant named Seal/);
  assert.match(request, /never give the teacher human hands or held objects/);
  assert.doesNotMatch(system + request, /Tung|American English/);
  assert.equal(teacherVoice(), TEACHER.voiceZh);
  assert.match(teacherVoice(), /standard Mandarin Chinese/);
});
