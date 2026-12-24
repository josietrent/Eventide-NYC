import { assertEquals } from "@std/assert";
import {
  CUTSCENE_ACTORS,
  buildCutsceneRigAssets,
  verifyHAnimRig,
} from "./build-cutscene-rigs.ts";

Deno.test("all Act 3 cutscene rigs contain valid HAnim bone hierarchies and SkinPLG", async () => {
  assertEquals(CUTSCENE_ACTORS.length, 7);
  const assets = await buildCutsceneRigAssets({ writeFiles: false });
  const dffs = assets.filter((a) => a.filename.endsWith(".dff"));
  assertEquals(dffs.length, 7);

  for (const dff of dffs) {
    const res = verifyHAnimRig(dff.bytes);
    assertEquals(res.valid, true, `${dff.filename}: ${res.errors.join(", ")}`);
    assertEquals(res.boneCount >= 22, true, `${dff.filename} boneCount=${res.boneCount}`);
  }
});
