import { assertEquals, assert } from "@std/assert";
import { buildElfPedDff, createElfTextureRgba, ELF_PEDS } from "./build-elf-peds.ts";

Deno.test("elf ped DFF contains vanilla-derived 17+ RwFrames, atomics, and 256x256 texture", async () => {
  const dff = await buildElfPedDff(ELF_PEDS[0]);
  const dv = new DataView(dff.buffer, dff.byteOffset, dff.byteLength);
  assertEquals(dv.getUint32(0, true), 0x10);
  assert(dff.length > 50_000, "Elf DFF should be high-detail (>50KB)");

  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  let frameCount = 0;
  let atomicCount = 0;
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x0e) frameCount = dv.getUint32(p + 24, true);
    else if (t === 0x14) atomicCount++;
    p += 12 + s;
  }
  assert(frameCount >= 17);
  assert(atomicCount >= 16);

  const tex = createElfTextureRgba();
  assertEquals(tex.length, 256 * 256 * 4);
});
