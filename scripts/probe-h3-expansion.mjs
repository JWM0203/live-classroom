// Renders ONE H3 Max clip (paid: one 480P clip) from a sample beat using the production prompt compiler,
// then prints fal's expanded prompt and which seal character-sheet cues survived the rewrite.
// Usage: node --experimental-strip-types scripts/probe-h3-expansion.mjs [--dry-run] ["visual beat"] ["narration"]
// --dry-run compiles locally and exits before reading credentials or contacting any provider.
import { readFileSync } from "node:fs";
import { compileH3ScenePrompt, H3_MAX_CONFIG } from "../src/lib/classroom-config.ts";
import { languageOfNarration } from "../src/lib/lesson-language.ts";

const args = process.argv.slice(2).filter((arg) => arg !== "--dry-run");
const visualAction = args[0] ?? "Seal gestures beside a globe wrapped in blue glowing fiber lines.";
const narration = args[1] ?? "光纤像高速公路，瞬间连接全世界。";
const prompt = compileH3ScenePrompt({ sceneNumber: 7, visualAction, narration }, languageOfNarration(narration));
console.log("===== OUR PROMPT =====\n" + prompt + "\n");
if (!process.argv.includes("--dry-run")) {
  const { fal } = await import("@fal-ai/client");
  const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const key = env.match(/^FAL_KEY=(.+)$/m)?.[1]?.trim();
  if (!key) throw new Error("FAL_KEY missing from .env.local");
  fal.config({ credentials: key });
  const startedAt = Date.now();
  const result = await fal.subscribe(H3_MAX_CONFIG.endpoint, {
    input: {
      prompt,
      duration: H3_MAX_CONFIG.duration,
      resolution: H3_MAX_CONFIG.resolution,
      aspect_ratio: H3_MAX_CONFIG.aspectRatio,
      seed: H3_MAX_CONFIG.seed,
      prompt_expansion_mode: H3_MAX_CONFIG.promptExpansionMode,
    },
    logs: false,
  });
  const expanded = result.data?.expanded_prompt ?? "(no expansion returned)";
  console.log(`===== EXPANDED (${((Date.now() - startedAt) / 1000).toFixed(1)}s total) =====\n` + expanded + "\n");

  const features = {
    seal: /seal/i, flippers: /flipper/i, tail: /tail flukes?/i,
    fur: /fur/i, muzzle: /muzzle/i, whiskers: /whisker/i,
    "no wings": /no wings|without wings/i, "no clothing": /no clothing|wears no clothing/i,
    "no held props": /no held props|holds no props/i, voice: /Mandarin|Putonghua/i,
  };
  console.log("survived: " + Object.entries(features).map(([k, re]) => `${k}=${re.test(expanded) ? "Y" : "-"}`).join("  "));
  console.log("shots: " + (expanded.match(/\[Shot/g) ?? []).length);
  console.log("video: " + result.data?.video?.url);
}
