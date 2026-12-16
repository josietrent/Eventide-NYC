/**
 * build-indust-col-fixes.ts
 *
 * Patches collision entries in data/models/coll/indust.col:
 *  - indhibuild9: lowers the front eave of the slanted steel shed roof
 *    (box 2 maxZ -5.61 -> -5.75) and eases the roof triangle slope from
 *    35.3 deg (nz=0.816) to 24.8 deg (nz=0.908) so the player can jump onto
 *    the roof from a vehicle and stand/walk on it without sliding off.
 */

import { join } from "@std/path";

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function buildIndustColFixes(repoDir = Deno.cwd()) {
  const colPath = join(repoDir, "data", "models", "coll", "indust.col");
  const raw = await Deno.readFile(colPath);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);

  let off = 0;
  let patched = false;
  while (off + 8 <= raw.length) {
    const fourcc = dec.decode(raw.subarray(off, off + 4));
    if (fourcc !== "COLL") break;
    const size = dv.getUint32(off + 4, true);
    const name = dec.decode(raw.subarray(off + 8, off + 30)).split("\0")[0].toLowerCase();

    if (name === "indhibuild9") {
      let p = off + 8 + 24 + 40;
      const ns = dv.getUint32(p, true); p += 4 + ns * 20;
      const nl = dv.getUint32(p, true); p += 4 + nl * 24;
      const nb = dv.getUint32(p, true); p += 4;
      for (let i = 0; i < nb; i++) {
        if (i === 2) {
          // Box 2 (shed body under slanted roof): lower maxZ from -5.61 to -5.75
          dv.setFloat32(p + 20, -5.75, true);
        }
        p += 28;
      }
      const nv = dv.getUint32(p, true); p += 4;
      for (let i = 0; i < nv; i++) {
        const y = dv.getFloat32(p + 4, true);
        const z = dv.getFloat32(p + 8, true);
        if (y < -17.0) {
          dv.setFloat32(p + 8, -5.75, true);
        } else if (z > -4.5) {
          dv.setFloat32(p + 8, -4.55, true);
        } else {
          dv.setFloat32(p + 8, -5.75, true);
        }
        p += 12;
      }
      patched = true;
      break;
    }
    off += 8 + size;
  }

  if (!patched) {
    throw new Error("indhibuild9 not found in data/models/coll/indust.col");
  }
  await Deno.writeFile(colPath, raw);
}

if (import.meta.main) {
  await buildIndustColFixes();
  console.log("✅ Patched indhibuild9 roof collision in data/models/coll/indust.col");
}
