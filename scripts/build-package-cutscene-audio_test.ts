import { assertEquals } from "@std/assert";
import { buildCutsceneCueMap } from "./build-package-cutscene-audio.ts";

Deno.test("buildCutsceneCueMap computes exact phase and credits timestamps", () => {
  const cues = buildCutsceneCueMap({
    phase1And2Ms: 150_250,
    mainEditMs: 319_500,
    outroLoopMs: 60_000,
    creditsTailMs: 95_000,
  });
  assertEquals(cues.phase1StartMs, 0);
  assertEquals(cues.drumsCueMs, 32_000);
  assertEquals(cues.firstLyricMergeMs, 45_000);
  assertEquals(cues.phase2StartMs, 70_000);
  assertEquals(cues.feedMonsterFrostiesMs, 117_000);
  assertEquals(cues.phase3StartMs, 150_250);
  assertEquals(cues.phase4StartMs, 289_500);
  assertEquals(cues.loopOutroStartMs, 289_500);
  assertEquals(cues.creditsStartMs, 349_500);
  assertEquals(cues.totalMs, 444_500);
});
