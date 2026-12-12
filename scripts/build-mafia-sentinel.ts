/**
 * build-mafia-sentinel.ts
 *
 * Transforms vanilla `mafia.dff` + `mafia.txd` (Mafia Sentinel, ID 141) into a
 * 2011 Chrysler 200 Sedan (`data/models/gta3.img/mafia.dff` & `data/models/src/mafia/*.png`):
 *   - Softens the boxy 1980s E32/Sentinel nose into a tapered 2011 Chrysler 200 front fascia
 *   - Removes the Mafia Sentinel's 1980s rear window louvers and trunk lip wing
 *   - Raises & rounds the rear decklid (`boot_hi_ok` / `chassis_hi`) for the 2011 JS-refresh profile
 *   - Upgrades `mafia92864.png` to a clean 256x256 gloss metallic base while preserving all
 *     vanilla dummies and `mafia.col`.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba } from "./build-menu-txd.ts";
import { parseRwChunk } from "./build-hortic-skin.ts";

const dec = new TextDecoder();

interface RwChunk {
  type: number;
  version: number;
  data: Uint8Array;
  children?: RwChunk[];
}

interface RgbaImg {
  w: number;
  h: number;
  data: Uint8Array;
}

type Vec3 = [number, number, number];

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
  throw new Error(`Missing ${entryName} in gta3.dir`);
}

function decodeTxdTextures(txdBuf: Uint8Array): Map<string, RgbaImg> {
  const out = new Map<string, RgbaImg>();
  const dv = new DataView(txdBuf.buffer, txdBuf.byteOffset, txdBuf.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      const sp = p + 24;
      const nameRaw = txdBuf.subarray(sp + 8, sp + 40);
      const z = nameRaw.indexOf(0);
      const name = dec
        .decode(z >= 0 ? nameRaw.subarray(0, z) : nameRaw)
        .toLowerCase();
      const fmt = dv.getUint32(sp + 72, true);
      const hasAlpha = dv.getUint32(sp + 76, true);
      const w = dv.getUint16(sp + 80, true);
      const h = dv.getUint16(sp + 82, true);
      const bpp = txdBuf[sp + 84];
      let q = sp + 88;
      const rgba = new Uint8Array(w * h * 4);
      if (fmt & 0x2000) {
        const pal = txdBuf.subarray(q, q + 1024);
        q += 1024 + 4;
        for (let i = 0; i < w * h; i++) {
          const pi = txdBuf[q + i] * 4;
          rgba[i * 4] = pal[pi];
          rgba[i * 4 + 1] = pal[pi + 1];
          rgba[i * 4 + 2] = pal[pi + 2];
          rgba[i * 4 + 3] = 255;
        }
      } else if (bpp === 32) {
        q += 4;
        for (let i = 0; i < w * h; i++) {
          rgba[i * 4] = txdBuf[q + i * 4 + 2];
          rgba[i * 4 + 1] = txdBuf[q + i * 4 + 1];
          rgba[i * 4 + 2] = txdBuf[q + i * 4];
          rgba[i * 4 + 3] = hasAlpha ? txdBuf[q + i * 4 + 3] : 255;
        }
      }
      out.set(name, { w, h, data: rgba });
    }
    p += 12 + s;
  }
  return out;
}

function upscaleBilinear(src: RgbaImg, dstW: number, dstH: number): RgbaImg {
  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const gy = ((y + 0.5) * src.h) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(src.h - 1, Math.floor(gy)));
    const y1 = Math.max(0, Math.min(src.h - 1, y0 + 1));
    const fy = Math.max(0, gy - y0);
    for (let x = 0; x < dstW; x++) {
      const gx = ((x + 0.5) * src.w) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(src.w - 1, Math.floor(gx)));
      const x1 = Math.max(0, Math.min(src.w - 1, x0 + 1));
      const fx = Math.max(0, gx - x0);
      for (let c = 0; c < 4; c++) {
        const c00 = src.data[(y0 * src.w + x0) * 4 + c];
        const c10 = src.data[(y0 * src.w + x1) * 4 + c];
        const c01 = src.data[(y1 * src.w + x0) * 4 + c];
        const c11 = src.data[(y1 * src.w + x1) * 4 + c];
        const top = c00 + (c10 - c00) * fx;
        const bot = c01 + (c11 - c01) * fx;
        out[(y * dstW + x) * 4 + c] = Math.round(top + (bot - top) * fy);
      }
    }
  }
  return { w: dstW, h: dstH, data: out };
}

// =========================================================================
// Geometry Parsing & Serialization (Preserves Materials, Normals & BinMesh)
// =========================================================================

interface ParsedGeom {
  geomChunk: RwChunk;
  structChunk: RwChunk;
  flags: number;
  nTri: number;
  nVert: number;
  verts: Vec3[];
  norms: Vec3[];
  uvs: [number, number][];
  tris: [number, number, number, number][];
  matAlphas: number[];
  hasPos: number;
  hasNorm: number;
}

function parseGeom(geomChunk: RwChunk): ParsedGeom {
  const children = geomChunk.children!;
  const structChunk = children.find((c) => c.type === 0x01)!;
  const dv = new DataView(
    structChunk.data.buffer,
    structChunk.data.byteOffset,
    structChunk.data.byteLength,
  );
  const flags = dv.getUint32(0, true);
  const nTri = dv.getUint32(4, true);
  const nVert = dv.getUint32(8, true);
  let q = 28;
  if (flags & 0x08) q += nVert * 4;
  const uvs: [number, number][] = [];
  if (flags & (0x04 | 0x80)) {
    for (let i = 0; i < nVert; i++) {
      uvs.push([dv.getFloat32(q, true), dv.getFloat32(q + 4, true)]);
      q += 8;
    }
  }
  const tris: [number, number, number, number][] = [];
  for (let i = 0; i < nTri; i++) {
    tris.push([
      dv.getUint16(q, true),
      dv.getUint16(q + 2, true),
      dv.getUint16(q + 4, true),
      dv.getUint16(q + 6, true),
    ]);
    q += 8;
  }
  const hasPos = dv.getUint32(q + 16, true);
  const hasNorm = dv.getUint32(q + 20, true);
  q += 24;
  const verts: Vec3[] = [];
  if (hasPos) {
    for (let i = 0; i < nVert; i++) {
      verts.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
      q += 12;
    }
  }
  const norms: Vec3[] = [];
  if (hasNorm) {
    for (let i = 0; i < nVert; i++) {
      norms.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
      q += 12;
    }
  }

  const matAlphas: number[] = [];
  const matList = children.find((c) => c.type === 0x08);
  if (matList?.children) {
    for (const mc of matList.children) {
      if (mc.type === 0x07 && mc.children?.[0]) {
        // RpMaterial struct: flags(4) + RGBA(4) -> alpha is byte offset 7
        matAlphas.push(mc.children[0].data[7] ?? 255);
      }
    }
  }

  return {
    geomChunk,
    structChunk,
    flags,
    nTri,
    nVert,
    verts,
    norms,
    uvs,
    tris,
    matAlphas,
    hasPos,
    hasNorm,
  };
}

function writeGeom(pg: ParsedGeom) {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of pg.verts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR = 0;
  for (const [x, y, z] of pg.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > maxR) maxR = r;
  }

  const dv = new DataView(
    pg.structChunk.data.buffer,
    pg.structChunk.data.byteOffset,
    pg.structChunk.data.byteLength,
  );
  let q = 28;
  if (pg.flags & 0x08) q += pg.nVert * 4;
  if (pg.flags & (0x04 | 0x80)) {
    for (let i = 0; i < pg.nVert; i++) {
      dv.setFloat32(q, pg.uvs[i][0], true);
      dv.setFloat32(q + 4, pg.uvs[i][1], true);
      q += 8;
    }
  }
  q += pg.nTri * 8;
  dv.setFloat32(q, cx, true);
  dv.setFloat32(q + 4, cy, true);
  dv.setFloat32(q + 8, cz, true);
  dv.setFloat32(q + 12, maxR + 0.005, true);
  q += 24;
  if (pg.hasPos) {
    for (let i = 0; i < pg.nVert; i++) {
      dv.setFloat32(q, pg.verts[i][0], true);
      dv.setFloat32(q + 4, pg.verts[i][1], true);
      dv.setFloat32(q + 8, pg.verts[i][2], true);
      q += 12;
    }
  }
  if (pg.hasNorm) {
    for (let i = 0; i < pg.nVert; i++) {
      dv.setFloat32(q, pg.norms[i][0], true);
      dv.setFloat32(q + 4, pg.norms[i][1], true);
      dv.setFloat32(q + 8, pg.norms[i][2], true);
      q += 12;
    }
  }
}

// =========================================================================
// Resculpt Mafia Sentinel Geometry -> 2011 Chrysler 200 Sedan Proportions
// =========================================================================

function sculptChrysler200Body(frameName: string, pg: ParsedGeom) {
  const fn = frameName.toLowerCase();

  if (fn.startsWith("misc_") || fn.includes("spoiler") || fn.includes("louver")) {
    for (let i = 0; i < pg.verts.length; i++) {
      pg.verts[i] = [0, 0, -0.15];
    }
    return;
  }

  const isBodyPanel =
    fn.startsWith("chassis") ||
    fn.startsWith("bonnet") ||
    fn.startsWith("boot") ||
    fn.startsWith("bump_front") ||
    fn.startsWith("bump_rear") ||
    fn.startsWith("wing_") ||
    fn.startsWith("door_") ||
    fn.startsWith("windscreen");

  if (!isBodyPanel) return;

  // 1. Remove Mafia Sentinel's trunk wing on boot_hi_ok / boot_hi_dam (boot-local origin is at the trunk hinge)
  if (fn.startsWith("boot")) {
    for (let i = 0; i < pg.verts.length; i++) {
      let [x, y, z] = pg.verts[i];
      const absX = Math.abs(x);
      // Taper outer rear trunk corners slightly
      x *= 1.0 - 0.06 * Math.max(0, (absX - 0.48) / 0.42);
      // Anything rising more than 2.2cm above the trunk hinge plane is the 1980s spoiler wing
      if (z > 0.022) {
        z = 0.022;
      }
      pg.verts[i] = [x, y, z];
    }
    return;
  }

  // 2. Collapse opaque rear-window louver slats inside chassis_hi / chassis_lo while keeping translucent rear glass
  if (fn.startsWith("chassis")) {
    const louverVerts = new Set<number>();
    for (let t = 0; t < pg.tris.length; t++) {
      // GTA III DFF triangle format: [v2, v1, matId, v3]
      const [v2, v1, matId, v3] = pg.tris[t];
      const alpha = pg.matAlphas[matId] ?? 255;
      if (alpha < 250) continue; // Keep translucent rear window glass untouched

      const p1 = pg.verts[v1];
      const p2 = pg.verts[v2];
      const p3 = pg.verts[v3];
      const cx = (p1[0] + p2[0] + p3[0]) / 3;
      const cy = (p1[1] + p2[1] + p3[1]) / 3;
      const cz = (p1[2] + p2[2] + p3[2]) / 3;

      // Rear window opening bounds in chassis-local space (excludes C-pillars at |x| >= 0.63)
      if (
        Math.abs(cx) < 0.62 &&
        cy > -2.08 &&
        cy < -0.82 &&
        cz > 0.28 &&
        cz < 0.88
      ) {
        louverVerts.add(v1);
        louverVerts.add(v2);
        louverVerts.add(v3);
      }
    }
    for (const vi of louverVerts) {
      pg.verts[vi] = [0, 0, -0.2];
    }
  }

  // 3. Deform outer body shell toward 2011 Chrysler 200 proportions
  for (let i = 0; i < pg.verts.length; i++) {
    let [x, y, z] = pg.verts[i];
    if (x === 0 && y === 0 && z === -0.2) continue;
    const absX = Math.abs(x);

    // Front fascia & hood taper (y > 1.35)
    if (y > 1.35) {
      const frontT = Math.min(1, (y - 1.35) / 1.05);
      const cornerFactor = Math.max(0, (absX - 0.52) / 0.42);
      x *= 1.0 - 0.085 * frontT * cornerFactor;

      const centerArch = Math.max(0, 1.0 - absX / 0.55);
      y += 0.045 * frontT * centerArch;

      if (z > 0.15 && z < 0.55) {
        const dome = Math.exp(-Math.pow((absX - 0.34) / 0.14, 2));
        z += 0.018 * frontT * dome;
        z -= 0.022 * Math.pow(frontT, 1.6);
      }
    }

    // Mid-body rising shoulder line
    if (Math.abs(y) <= 1.35 && z > 0.12 && z < 0.45 && absX > 0.72) {
      const riseT = (1.35 - y) / 2.7;
      z += 0.014 * riseT;
    }

    // Rear quarter & bumper corner rounding
    if (y < -1.05) {
      const rearT = Math.min(1, (-1.05 - y) / 1.35);
      const cornerFactor = Math.max(0, (absX - 0.5) / 0.44);
      x *= 1.0 - 0.075 * rearT * cornerFactor;
    }

    pg.verts[i] = [x, y, z];
  }
}

function buildCleanMetallicPaintTex(vanillaTex: RgbaImg): RgbaImg {
  // Keep vanilla UV layout intact while upgrading to a crisp 256x256 gloss metallic base
  // so carcols.dat (0,0 black) renders as deep gloss black without barcode/taillight UV bleed.
  const img = upscaleBilinear(vanillaTex, 256, 256);
  for (let p = 0; p < img.data.length; p += 4) {
    const r = img.data[p];
    const g = img.data[p + 1];
    const b = img.data[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Neutralize any red/brown tint from vanilla Mafia texture into clean neutral silver/charcoal
    const clean = Math.min(248, Math.max(185, lum * 1.08 + 18));
    img.data[p] = clean;
    img.data[p + 1] = clean;
    img.data[p + 2] = Math.min(252, clean + 3);
  }
  return img;
}

// =========================================================================
// Main Exported Builder
// =========================================================================

export async function buildMafiaSentinel(
  repoDir: string,
): Promise<{ dffBytes: number; texCount: number }> {
  const envText = await Deno.readTextFile(join(repoDir, ".env"));
  const gta3Match = envText.match(/^GTA3=(.+)$/m);
  if (!gta3Match) throw new Error("GTA3 missing from .env");
  const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

  const vanillaDff = await readGta3ImgEntry(gta3Dir, "mafia.dff");
  const vanillaTxd = decodeTxdTextures(
    await readGta3ImgEntry(gta3Dir, "mafia.txd"),
  );

  const parsed = parseRwChunk(vanillaDff, 0);
  const clump = parsed.chunk;

  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const exts = frameList.children!.filter((c) => c.type === 0x03);
  const frameNames = exts.map((ext, i) => {
    const nn = ext.children?.find((c) => c.type === 0x0253f2fe);
    return nn ? dec.decode(nn.data).replace(/\0+$/, "") : `frame_${i}`;
  });

  const geomList = clump.children!.find((c) => c.type === 0x1a)!;
  const geoms = geomList.children!.filter((c) => c.type === 0x0f);
  const atomics = clump.children!.filter((c) => c.type === 0x14);

  const sculptedGeoms = new Set<number>();
  for (const a of atomics) {
    const adv = new DataView(
      a.children![0].data.buffer,
      a.children![0].data.byteOffset,
      a.children![0].data.byteLength,
    );
    const fi = adv.getUint32(0, true);
    const gi = adv.getUint32(4, true);
    if (!sculptedGeoms.has(gi)) {
      const pg = parseGeom(geoms[gi]);
      sculptChrysler200Body(frameNames[fi] ?? "", pg);
      writeGeom(pg);
      sculptedGeoms.add(gi);
    }
  }

  const mafiaDff = serializeRwChunk(clump);
  parseRwChunk(mafiaDff, 0);

  const dffOut = join(repoDir, "data", "models", "gta3.img", "mafia.dff");
  const texDir = join(repoDir, "data", "models", "src", "mafia");
  await ensureDir(join(repoDir, "data", "models", "gta3.img"));
  await ensureDir(texDir);
  await Deno.writeFile(dffOut, mafiaDff);

  let texCount = 0;
  for (const [texName, texImg] of vanillaTxd.entries()) {
    const outImg = texName.includes("92864")
      ? buildCleanMetallicPaintTex(texImg)
      : upscaleBilinear(texImg, texImg.w, texImg.h);
    await Deno.writeFile(
      join(texDir, `${texName}.png`),
      await encodePngRgba(outImg.w, outImg.h, outImg.data),
    );
    texCount++;
  }

  return { dffBytes: mafiaDff.length, texCount };
}

if (import.meta.main) {
  const res = await buildMafiaSentinel(Deno.cwd());
  console.log(
    `Built 2011 Chrysler 200 (mafia.dff: ${res.dffBytes}B, ${res.texCount} textures exported to data/models/src/mafia/)`,
  );
}