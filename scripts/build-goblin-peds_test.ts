import { assert, assertEquals } from "@std/assert";
import {
  buildGoblinPedDff,
  createGoblinTextureRgba,
  FEMALE_GOBLIN_PEDS,
  MALE_GOBLIN_PEDS,
  REVERTED_ELVEN_EAR_PEDS,
} from "./build-goblin-peds.ts";

Deno.test("goblin ped DFFs are high-detail vanilla-derived meshes with 256x256 textures", async () => {
  for (const isFemale of [false, true]) {
    const dff = await buildGoblinPedDff(isFemale ? "goblin_female" : "goblin_male", isFemale);
    const dv = new DataView(dff.buffer, dff.byteOffset, dff.byteLength);
    assertEquals(dv.getUint32(0, true), 0x10);
    assert(dff.length > 50_000, "Goblin DFF should be high-detail (>50KB)");

    let p = 12;
    const end = 12 + dv.getUint32(4, true);
    let frameCount = 0;
    let atomicCount = 0;
    while (p + 12 <= end) {
      const t = dv.getUint32(p, true);
      const s = dv.getUint32(p + 4, true);
      if (t === 0x0e) {
        frameCount = dv.getUint32(p + 24, true);
      } else if (t === 0x14) {
        atomicCount++;
      }
      p += 12 + s;
    }
    assert(frameCount >= 17);
    assert(atomicCount >= 16);

    const tex = createGoblinTextureRgba(isFemale);
    assertEquals(tex.length, 256 * 256 * 4);
  }
});

Deno.test("only hobo ped models (scum_man, scum_wom) are goblins and 24 others are reverted with elven ears", () => {
  assertEquals([...MALE_GOBLIN_PEDS], ["scum_man"]);
  assertEquals([...FEMALE_GOBLIN_PEDS], ["scum_wom"]);
  assertEquals(REVERTED_ELVEN_EAR_PEDS.length, 24);
});
