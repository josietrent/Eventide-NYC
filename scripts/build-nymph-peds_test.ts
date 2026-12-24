import { assert, assertEquals, assertNotEquals } from "@std/assert";
import {
  buildNymphPedDff,
  createNymphTextureRgba,
  NYMPH_PEDS,
} from "./build-nymph-peds.ts";

Deno.test("nymph ped DFFs are high-detail vanilla-derived meshes", async () => {
  for (const [model, kind] of [
    ["prostitute", "dryad"],
    ["prostitute2", "naiad"],
  ] as const) {
    const dff = await buildNymphPedDff(model, kind);
    const dv = new DataView(dff.buffer, dff.byteOffset, dff.byteLength);
    assertEquals(dv.getUint32(0, true), 0x10);
    assert(dff.length > 50_000, `${model} DFF should be high-detail (>50KB)`);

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
  }
});

Deno.test("dryad and naiad nymph textures are distinct 256x256 RGBA and cover prostitute + prostitute2", () => {
  assertEquals([...NYMPH_PEDS], ["prostitute", "prostitute2"]);
  const dryad = createNymphTextureRgba("dryad");
  const naiad = createNymphTextureRgba("naiad");
  assertEquals(dryad.length, 256 * 256 * 4);
  assertEquals(naiad.length, 256 * 256 * 4);
  assertNotEquals(dryad[0], naiad[0]);
});
