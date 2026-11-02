import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClassroomSet } from "./classroom-set";
import { Classroom } from "./classroom";

test("the canvas fallback never mounts a second lesson media tree", () => {
  // Canvas mounts its DOM fallback even when WebGL works. Putting the deck there would
  // create hidden video slots that report duplicate playback events alongside the 3D deck.
  const html = renderToStaticMarkup(ClassroomSet({
    focusScreen: false,
    children: createElement("video", { "data-playing-lesson": "regression-probe" }),
  }));
  assert.match(html, /<canvas/);
  assert.doesNotMatch(html, /data-playing-lesson/);
});

test("both classroom entrances include the 3D scene before a lesson starts", () => {
  for (const mode of ["replay", "live"] as const) {
    const html = renderToStaticMarkup(createElement(Classroom, { mode }));
    assert.match(html, /<canvas/, `${mode} must open in the classroom`);
    assert.match(html, /scene-lobby-panel/, `${mode} uses a classroom overlay`);
    assert.doesNotMatch(html, /scene-active/);
  }
});
