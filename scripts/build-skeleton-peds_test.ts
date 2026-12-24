import { assertEquals } from "@std/assert";
import { buildSkeletonPedDff, SKELETON_PEDS } from "./build-skeleton-peds.ts";

Deno.test("skeleton ped DFF contains 17 RwFrames and 16 atomics", () => {
  const dff = buildSkeletonPedDff(SKELETON_PEDS[0]);
  const dv = new DataView(dff.buffer, dff.byteOffset, dff.byteLength);
  assertEquals(dv.getUint32(0, true), 0x10);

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
  assertEquals(frameCount, 17);
  assertEquals(atomicCount, 16);
});
