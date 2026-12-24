import { assert, assertEquals } from "@std/assert";
import {
  buildGangPedDff,
  createGangTextureRgba,
  GANG_PED_SPECS,
} from "./build-gang-peds.ts";

Deno.test("all 11 gang ped DFFs are high-detail vanilla-derived meshes with 256x256 textures", async () => {
  assertEquals(GANG_PED_SPECS.length, 11);
  for (const spec of GANG_PED_SPECS) {
    const dff = await buildGangPedDff(spec);
    const dv = new DataView(dff.buffer, dff.byteOffset, dff.byteLength);
    assertEquals(dv.getUint32(0, true), 0x10);
    assert(dff.length > 35_000, `${spec.model} DFF should be high-detail (>35KB, got ${dff.length})`);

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

    const tex = createGangTextureRgba(spec.faction, spec.variant);
    assertEquals(tex.length, 256 * 256 * 4);
  }
});
