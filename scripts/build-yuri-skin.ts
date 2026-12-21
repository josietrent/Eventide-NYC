/**
 * build-yuri-skin.ts
 *
 * Generates Yuri's custom replacement skin for Catalina (`cat.dff` +
 * `data/models/src/cat/{cat256,cat128}.png`) from vanilla `luigi.dff`
 * in `$GTA3/models/gta3.img`:
 *   - Tall male elf silhouette with sculpted pointed elf ears & a high
 *     light-brown ponytail falling to just above the shoulders on `Shead`
 *   - Material textures renamed to `cat256` and `cat128` (compiled by
 *     `deno task build` Step 20 into `data/models/gta3.img/cat.txd`)
 *   - Chapter 13 outfit from Book One:
 *       * Light brown hair in a high ponytail & green eyes (`cat128.png`)
 *       * Collared black coat with gold-trim stitching and alternating
 *         emerald & ruby jewels along the lapel and collar
 *       * Aquamarine linen shirt beneath the open coat
 *       * Tan pants & dark boots (`cat256.png`)
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { decodePngRgba, encodePngRgba } from "./build-menu-txd.ts";
import { parseRwChunk } from "./build-hortic-skin.ts";

const dec = new TextDecoder();
const enc = new TextEncoder();

interface RwChunk {
  type: number;
  version: number;
  data: Uint8Array;
  children?: RwChunk[];
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function serializeRwChunk(chunk: RwChunk): Uint8Array {
  const payload = chunk.children
    ? concat(chunk.children.map((c) => serializeRwChunk(c)))
    : chunk.data;
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, chunk.type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, chunk.version >>> 0, true);
  return concat([hdr, payload]);
}

async function readGta3ImgEntry(
  gta3Dir: string,
  entryName: string,
): Promise<Uint8Array> {
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));
  const dirDv = new DataView(dirBytes.buffer);
  const target = entryName.toLowerCase();
  for (let i = 0; i < dirBytes.length; i += 32) {
    const rawName = dirBytes.subarray(i + 8, i + 32);
    const z = rawName.indexOf(0);
    const name = dec
      .decode(z >= 0 ? rawName.subarray(0, z) : rawName)
      .toLowerCase();
    if (name === target) {
      const off = dirDv.getUint32(i, true) * 2048;
      const size = dirDv.getUint32(i + 4, true) * 2048;
      const imgFile = await Deno.open(join(gta3Dir, "models", "gta3.img"), {
        read: true,
      });
      const buf = new Uint8Array(size);
      await imgFile.seek(off, Deno.SeekMode.Start);
      let readTotal = 0;
      while (readTotal < size) {
        const n = await imgFile.read(buf.subarray(readTotal));
        if (n === null) break;
        readTotal += n;
      }
      imgFile.close();
      return buf;
    }
  }
  throw new Error(`${entryName} not found in gta3.img`);
}

function findChunks(chunk: RwChunk, type: number, out: RwChunk[] = []): RwChunk[] {
  if (chunk.type === type) out.push(chunk);
  if (chunk.children) {
    for (const c of chunk.children) findChunks(c, type, out);
  }
  return out;
}

function renameMaterialTextures(root: RwChunk) {
  const textures = findChunks(root, 0x06); // RwTexture
  for (const tex of textures) {
    if (!tex.children) continue;
    const strs = tex.children.filter((c) => c.type === 0x02); // RwString
    if (strs.length === 0) continue;
    const nameChunk = strs[0];
    const oldName = dec.decode(nameChunk.data).replace(/\0+$/, "");
    let newName = oldName;
    if (oldName.toLowerCase().includes("256")) {
      newName = "cat256";
    } else if (oldName.toLowerCase().includes("128")) {
      newName = "cat128";
    }
    if (newName !== oldName) {
      const b = enc.encode(newName + "\0");
      const padLen = Math.ceil(b.length / 4) * 4;
      const out = new Uint8Array(padLen);
      out.set(b);
      nameChunk.data = out;
    }
  }
}

function sculptElfEarsAndPonytail(root: RwChunk) {
  // Find Shead geometry (largest vertex count or frame name Shead)
  const clump = root;
  const frameLists = findChunks(clump, 0x0e);
  let headIdx = -1;
  if (frameLists.length > 0) {
    const fl = frameLists[0];
    const names = findChunks(fl, 0x02); // RwString frame names in extensions
    for (let i = 0; i < names.length; i++) {
      const n = dec.decode(names[i].data).replace(/\0+$/, "");
      if (n.toLowerCase() === "shead") {
        headIdx = i;
        break;
      }
    }
  }

  const geoms = findChunks(clump, 0x0f);
  // In GTA III ped DFFs, Shead is typically geometry index 1 or has vertices around Y~0.7
  for (let gi = 0; gi < geoms.length; gi++) {
    const geom = geoms[gi];
    if (!geom.children) continue;
    const struct = geom.children.find((c) => c.type === 0x01);
    if (!struct) continue;
    const dv = new DataView(
      struct.data.buffer,
      struct.data.byteOffset,
      struct.data.byteLength,
    );
    const numTris = dv.getUint32(4, true);
    const numVerts = dv.getUint32(8, true);
    const flags = dv.getUint32(0, true);
    const hasColors = (flags & 0x08) !== 0;
    const hasUVs = (flags & 0x04) !== 0;
    const hasUVs2 = (flags & 0x80) !== 0;
    let off = 16;
    if (hasColors) off += numVerts * 4;
    if (hasUVs) off += numVerts * 8;
    if (hasUVs2) off += numVerts * 8;
    off += numTris * 8; // triangles
    off += 16; // bounding sphere

    // Check if this geometry is head (vertices near Z=0..0.15, X=+-0.08)
    let minZ = 999,
      maxZ = -999;
    for (let v = 0; v < numVerts; v++) {
      const z = dv.getFloat32(off + v * 12 + 8, true);
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const isHead =
      (headIdx >= 0 && gi === 1) || (numVerts > 100 && minZ > -0.25 && maxZ < 0.25);
    if (!isHead) continue;

    // 1. Pointed elf ears: pull ear-tip vertices outward/backward/upward
    // 2. High ponytail: pull back-of-head crown vertices backward & downward
    for (let v = 0; v < numVerts; v++) {
      const vx = dv.getFloat32(off + v * 12 + 0, true);
      const vy = dv.getFloat32(off + v * 12 + 4, true);
      const vz = dv.getFloat32(off + v * 12 + 8, true);

      // Ears: |vx| > 0.068, vy around -0.02..0.03, vz around -0.02..0.05
      if (Math.abs(vx) > 0.068 && vy > -0.035 && vy < 0.035 && vz > -0.02 && vz < 0.06) {
        const sign = vx >= 0 ? 1 : -1;
        dv.setFloat32(off + v * 12 + 0, vx + sign * 0.026, true);
        dv.setFloat32(off + v * 12 + 4, vy - 0.018, true);
        dv.setFloat32(off + v * 12 + 8, vz + 0.022, true);
      }

      // High ponytail at back-upper head: vy < -0.075, vz > 0.04, |vx| < 0.045
      if (vy < -0.075 && vz > 0.035 && Math.abs(vx) < 0.045) {
        dv.setFloat32(off + v * 12 + 4, vy - 0.055, true);
        dv.setFloat32(off + v * 12 + 8, vz - 0.045, true);
      }
    }
    break;
  }
}

async function generateYuriTextures(baseDir: string) {
  const srcCatDir = join(baseDir, "data", "models", "src", "cat");
  await ensureDir(srcCatDir);

  // --- 1. cat256.png (256x256): Yuri's Chapter 13 outfit ---
  // Based on luigi.dff UV layout:
  //   x=0..127: coat body (open V-neck shirt at x=40..88, y=98..155; collar at y=0..25)
  //   x=128..191, y=0..64: coat sleeves & cuffs
  //   x=128..191, y=124..176: hands
  //   x=128..191, y=176..255: shoes
  //   x=192..255: tan pants
  const luigi256Path = join(baseDir, "data", "models", "src", "luigi", "luigi256.png");
  const base256 = await decodePngRgba(await Deno.readFile(luigi256Path));
  const W = base256.width;
  const H = base256.height;
  const out256 = new Uint8Array(base256.rgba);

  const setPx = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const idx = (y * W + x) * 4;
    out256[idx + 0] = r;
    out256[idx + 1] = g;
    out256[idx + 2] = b;
    out256[idx + 3] = 255;
  };
  const disc = (cx: number, cy: number, rad: number, r: number, g: number, b: number) => {
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        if (Math.hypot(x - cx, y - cy) <= rad) setPx(x, y, r, g, b);
      }
    }
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const lum =
        (out256[idx] * 0.3 + out256[idx + 1] * 0.59 + out256[idx + 2] * 0.11) /
        255;

      // Hands region (128..191, 124..176): fair elven skin tone
      if (x >= 128 && x < 192 && y >= 124 && y < 176) {
        out256[idx] = Math.min(255, Math.round(out256[idx] * 1.06 + 10));
        out256[idx + 1] = Math.min(255, Math.round(out256[idx + 1] * 1.04 + 8));
        out256[idx + 2] = Math.min(255, Math.round(out256[idx + 2] * 1.04 + 8));
        continue;
      }

      // Tan pants region (192..255)
      if (x >= 192) {
        const shade = 0.55 + lum * 0.9;
        setPx(
          x,
          y,
          Math.min(255, Math.round(196 * shade)),
          Math.min(255, Math.round(164 * shade)),
          Math.min(255, Math.round(118 * shade)),
        );
        continue;
      }

      // Shoes region (128..191, 176..255): polished black leather
      if (x >= 128 && x < 192 && y >= 176) {
        const v = Math.round(16 + lum * 36);
        setPx(x, y, v, v, v + 2);
        continue;
      }

      // Sleeves region (128..191, 0..64): black coat sleeves
      if (x >= 128 && x < 192 && y < 64) {
        const v = Math.round(14 + (1 - Math.abs(lum - 0.85)) * 18);
        setPx(x, y, v, v, v + 3);
        continue;
      }

      // Open V-neck aquamarine linen shirt (centered around x=64, y=104..152)
      const dx = (x - 64) / 18;
      const dy = (y - 118) / 28;
      const inShirtV =
        y >= 98 &&
        y <= 152 &&
        Math.abs(x - 64) <= Math.max(4, 22 - (y - 98) * 0.36) &&
        dx * dx + dy * dy <= 1.25;
      if (inShirtV) {
        const weave = ((x + y) % 2 === 0 ? 6 : -4) + lum * 28;
        setPx(
          x,
          y,
          Math.max(0, Math.min(255, Math.round(62 + weave))),
          Math.max(0, Math.min(255, Math.round(202 + weave))),
          Math.max(0, Math.min(255, Math.round(192 + weave))),
        );
        continue;
      }

      // Collared black coat body (0..127)
      if (x < 128) {
        const fold = Math.round(14 + lum * 22);
        setPx(x, y, fold, fold, fold + 3);
      }
    }
  }

  // Gold-trim embroidery along coat collar, lapels, front seam, and sleeve cuffs
  // Collar gold trim (top of coat texture y=16..18)
  for (let x = 14; x <= 114; x++) {
    setPx(x, 16, 214, 174, 62);
    setPx(x, 17, 232, 194, 84);
  }
  // Lapel gold trim framing the aquamarine shirt
  for (let t = 0; t <= 56; t++) {
    const lx = Math.round(42 + t * 0.38);
    const rx = Math.round(86 - t * 0.38);
    const ly = 98 + t;
    setPx(lx, ly, 218, 178, 66);
    setPx(lx - 1, ly, 190, 148, 48);
    setPx(rx, ly, 218, 178, 66);
    setPx(rx + 1, ly, 190, 148, 48);
  }
  // Center coat seam gold stitching + hem trim
  for (let y = 154; y < 224; y++) {
    setPx(64, y, 208, 168, 58);
  }
  for (let x = 0; x < 128; x++) {
    setPx(x, 222, 214, 174, 62);
    setPx(x, 223, 185, 145, 45);
  }
  // Sleeve cuff gold trim
  for (let x = 128; x < 192; x++) {
    setPx(x, 58, 214, 174, 62);
    setPx(x, 59, 185, 145, 45);
  }

  // Alternating Emerald & Ruby jewels embedded at even intervals along lapel & collar
  const lapelGems: [number, number, boolean][] = [
    [44, 104, true],
    [49, 118, false],
    [54, 132, true],
    [59, 146, false],
    [84, 104, false],
    [79, 118, true],
    [74, 132, false],
    [69, 146, true],
    [32, 16, true],
    [48, 16, false],
    [80, 16, true],
    [96, 16, false],
  ];
  for (const [gx, gy, isEmerald] of lapelGems) {
    disc(gx, gy, 2.3, 214, 174, 62); // gold bezel
    if (isEmerald) {
      disc(gx, gy, 1.5, 18, 196, 120); // emerald
    } else {
      disc(gx, gy, 1.5, 224, 34, 68); // ruby
    }
  }

  await Deno.writeFile(
    join(srcCatDir, "cat256.png"),
    await encodePngRgba(W, H, out256),
  );

  // --- 2. cat128.png (128x128): Light brown hair + green eyes ---
  const luigi128Path = join(baseDir, "data", "models", "src", "luigi", "luigi128_2.png");
  const base128 = await decodePngRgba(await Deno.readFile(luigi128Path));
  const hw = base128.width;
  const hh = base128.height;
  const out128 = new Uint8Array(base128.rgba);

  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const idx = (y * hw + x) * 4;
      const r = out128[idx];
      const g = out128[idx + 1];
      const b = out128[idx + 2];

      // Recolor brown iris in bottom-left eye circle (center ~16,110) to green
      if (x < 34 && y > 92) {
        const d = Math.hypot(x - 16, y - 110);
        if (d > 3.2 && d < 9.5 && r > b + 12) {
          out128[idx] = Math.round(r * 0.42);
          out128[idx + 1] = Math.min(255, Math.round(g * 1.45 + 32));
          out128[idx + 2] = Math.round(b * 0.72 + 12);
        }
        continue;
      }

      // Light brown hair & eyebrows (dark pixels in upper/left hair regions)
      const lum = (r + g + b) / 3;
      if (lum < 85 && (y < 44 || (x < 54 && y < 84) || (x >= 72 && x < 118 && y >= 32 && y < 50))) {
        const t = lum / 85;
        out128[idx] = Math.round(92 + t * 76);
        out128[idx + 1] = Math.round(62 + t * 56);
        out128[idx + 2] = Math.round(38 + t * 38);
      }
    }
  }

  await Deno.writeFile(
    join(srcCatDir, "cat128.png"),
    await encodePngRgba(hw, hh, out128),
  );
}

export async function buildYuriSkin(baseDir: string, gta3Dir: string) {
  const luigiDff = await readGta3ImgEntry(gta3Dir, "luigi.dff");
  const { chunk: root } = parseRwChunk(luigiDff, 0);
  renameMaterialTextures(root);
  sculptElfEarsAndPonytail(root);
  const outDff = serializeRwChunk(root);
  const outDffPath = join(baseDir, "data", "models", "gta3.img", "cat.dff");
  await ensureDir(join(outDffPath, ".."));
  await Deno.writeFile(outDffPath, outDff);
  await generateYuriTextures(baseDir);
  console.log("Built Yuri replacement: cat.dff, cat256.png, cat128.png");
}

if (import.meta.main) {
  const env = await Deno.readTextFile(".env");
  const gta3 = env.match(/^GTA3="?([^"\r\n]+)"?/m)?.[1];
  if (!gta3) throw new Error("GTA3 not set in .env");
  await buildYuriSkin(Deno.cwd(), gta3);
}
