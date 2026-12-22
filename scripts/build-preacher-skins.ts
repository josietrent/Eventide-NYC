/**
 * build-preacher-skins.ts
 *
 * Generates three custom religious street-preacher / clergy character skins
 * (`.dff` meshes + 256x256 RGBA `.png` source textures -> `.txd` via Step 20):
 *
 *   1. `priest` (ID 83, base `miguel.dff`/`miguel.txd`):
 *      Catholic Priest in a black clerical cassock / long coat with a sculpted
 *      3D crisp white Roman collar & tab, silver pectoral cross, neat
 *      salt-and-pepper parted hair, and black dress shoes.
 *
 *   2. `nun1` (ID 84, base `misty.dff`/`misty.txd`):
 *      Catholic Nun with a **veil**: floor-length pleated black religious habit
 *      with full-length black sleeves, white turned-down collar, silver cross,
 *      flat black shoes, white forehead bandeau, and a sculpted 3D black veil
 *      draped over the crown, back, and sides of the head (leaving chin/neck
 *      open to distinguish her from `nun2`).
 *
 *   3. `nun2` (ID 85, base `misty.dff`/`misty.txd`):
 *      Catholic Nun with a **wimple**: floor-length pleated black religious
 *      habit with full-length black sleeves, flat black shoes, and a sculpted
 *      3D starched white wimple wrapping the cheeks, chin, neck, and upper
 *      chest bib/guimpe, topped by a white coif and draped black veil.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba } from "./build-menu-txd.ts";
import { parseRwChunk } from "./build-hortic-skin.ts";

const dec = new TextDecoder();
const enc = new TextEncoder();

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

function makeImg(w: number, h: number): RgbaImg {
  return { w, h, data: new Uint8Array(w * h * 4) };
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
        const v00 = src.data[(y0 * src.w + x0) * 4 + c];
        const v10 = src.data[(y0 * src.w + x1) * 4 + c];
        const v01 = src.data[(y1 * src.w + x0) * 4 + c];
        const v11 = src.data[(y1 * src.w + x1) * 4 + c];
        const top = v00 + (v10 - v00) * fx;
        const bot = v01 + (v11 - v01) * fx;
        out[(y * dstW + x) * 4 + c] = Math.round(top + (bot - top) * fy);
      }
    }
  }
  return { w: dstW, h: dstH, data: out };
}

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function setPx(
  img: RgbaImg,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= img.w || iy < 0 || iy >= img.h) return;
  const p = (iy * img.w + ix) * 4;
  if (a >= 255) {
    img.data[p] = clamp255(r);
    img.data[p + 1] = clamp255(g);
    img.data[p + 2] = clamp255(b);
    img.data[p + 3] = 255;
  } else if (a > 0) {
    const f = a / 255;
    img.data[p] = clamp255(img.data[p] * (1 - f) + r * f);
    img.data[p + 1] = clamp255(img.data[p + 1] * (1 - f) + g * f);
    img.data[p + 2] = clamp255(img.data[p + 2] * (1 - f) + b * f);
    img.data[p + 3] = 255;
  }
}

function getPx(img: RgbaImg, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(img.w - 1, x));
  const cy = Math.max(0, Math.min(img.h - 1, y));
  const p = (cy * img.w + cx) * 4;
  return [img.data[p], img.data[p + 1], img.data[p + 2]];
}

function fillRect(
  img: RgbaImg,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      setPx(img, x, y, r, g, b, a);
    }
  }
}

function fillCircle(
  img: RgbaImg,
  cx: number,
  cy: number,
  rad: number,
  r: number,
  g: number,
  b: number,
  soft = 0.8,
) {
  const r0 = Math.floor(cx - rad - 2);
  const r1 = Math.ceil(cx + rad + 2);
  const c0 = Math.floor(cy - rad - 2);
  const c1 = Math.ceil(cy + rad + 2);
  for (let y = c0; y <= c1; y++) {
    for (let x = r0; x <= r1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rad - soft) {
        setPx(img, x, y, r, g, b, 255);
      } else if (d < rad + soft) {
        const alpha = 255 * (1 - (d - (rad - soft)) / (2 * soft));
        setPx(img, x, y, r, g, b, alpha);
      }
    }
  }
}

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// =========================================================================
// RenderWare Geometry Parse / Write & Transform Helpers
// =========================================================================

interface ParsedGeom {
  geomChunk: RwChunk;
  matListChunk: RwChunk;
  hdr28: Uint8Array;
  flags: number;
  prelit: Uint8Array | null;
  uvs: [number, number][];
  tris: [number, number, number][];
  matIds: number[];
  verts: Vec3[];
  norms: Vec3[];
}

function parseGeom(geomChunk: RwChunk): ParsedGeom {
  const st = geomChunk.children![0];
  const matListChunk = geomChunk.children!.find((c) => c.type === 0x08)!;
  const dv = new DataView(st.data.buffer, st.data.byteOffset, st.data.byteLength);
  const hdr28 = new Uint8Array(st.data.subarray(0, 28));
  const flags = dv.getUint32(0, true);
  const numTris = dv.getUint32(4, true);
  const numVerts = dv.getUint32(8, true);
  let p = 28;

  let prelit: Uint8Array | null = null;
  if (flags & 8) {
    prelit = new Uint8Array(st.data.subarray(p, p + numVerts * 4));
    p += numVerts * 4;
  }

  const uvs: [number, number][] = [];
  if (flags & 4) {
    for (let i = 0; i < numVerts; i++) {
      uvs.push([dv.getFloat32(p, true), dv.getFloat32(p + 4, true)]);
      p += 8;
    }
  }

  const tris: [number, number, number][] = [];
  const matIds: number[] = [];
  for (let i = 0; i < numTris; i++) {
    const v2 = dv.getUint16(p, true);
    const v1 = dv.getUint16(p + 2, true);
    const mid = dv.getUint16(p + 4, true);
    const v3 = dv.getUint16(p + 6, true);
    tris.push([v1, v2, v3]);
    matIds.push(mid);
    p += 8;
  }

  p += 16;
  const hasPos = dv.getUint32(p, true);
  p += 4;
  const hasNorm = dv.getUint32(p, true);
  p += 4;

  const verts: Vec3[] = [];
  if (hasPos) {
    for (let i = 0; i < numVerts; i++) {
      verts.push([
        dv.getFloat32(p, true),
        dv.getFloat32(p + 4, true),
        dv.getFloat32(p + 8, true),
      ]);
      p += 12;
    }
  }

  const norms: Vec3[] = [];
  if (hasNorm) {
    for (let i = 0; i < numVerts; i++) {
      norms.push([
        dv.getFloat32(p, true),
        dv.getFloat32(p + 4, true),
        dv.getFloat32(p + 8, true),
      ]);
      p += 12;
    }
  }

  return {
    geomChunk,
    matListChunk,
    hdr28,
    flags,
    prelit,
    uvs,
    tris,
    matIds,
    verts,
    norms,
  };
}

function appendSubmesh(
  pg: ParsedGeom,
  sub: {
    verts: Vec3[];
    norms: Vec3[];
    uvs: [number, number][];
    tris: [number, number, number][];
  },
  matId = 0,
) {
  const base = pg.verts.length;
  for (let i = 0; i < sub.verts.length; i++) {
    pg.verts.push(sub.verts[i]);
    pg.norms.push(sub.norms[i]);
    pg.uvs.push(sub.uvs[i]);
  }
  if (pg.prelit) {
    const ext = new Uint8Array(pg.verts.length * 4);
    ext.set(pg.prelit);
    for (let i = base; i < pg.verts.length; i++) {
      ext[i * 4] = 220;
      ext[i * 4 + 1] = 220;
      ext[i * 4 + 2] = 220;
      ext[i * 4 + 3] = 255;
    }
    pg.prelit = ext;
  }
  for (const [a, b, c] of sub.tris) {
    pg.tris.push([base + a, base + b, base + c]);
    pg.matIds.push(matId);
  }
}

function writeGeom(pg: ParsedGeom) {
  const numVerts = pg.verts.length;
  const numTris = pg.tris.length;
  const hasPrelit = pg.prelit !== null;
  const hasUvs = (pg.flags & 4) !== 0;
  const hasNorms = pg.norms.length === numVerts;
  const totalBytes =
    28 +
    (hasPrelit ? numVerts * 4 : 0) +
    (hasUvs ? numVerts * 8 : 0) +
    numTris * 8 +
    24 +
    numVerts * 12 +
    (hasNorms ? numVerts * 12 : 0);

  const out = new Uint8Array(totalBytes);
  out.set(pg.hdr28, 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, pg.flags, true);
  dv.setUint32(4, numTris, true);
  dv.setUint32(8, numVerts, true);
  let p = 28;

  if (hasPrelit) {
    out.set(pg.prelit!, p);
    p += numVerts * 4;
  }
  if (hasUvs) {
    for (let i = 0; i < numVerts; i++) {
      dv.setFloat32(p, pg.uvs[i][0], true);
      dv.setFloat32(p + 4, pg.uvs[i][1], true);
      p += 8;
    }
  }
  for (let i = 0; i < numTris; i++) {
    const [v1, v2, v3] = pg.tris[i];
    dv.setUint16(p, v2, true);
    dv.setUint16(p + 2, v1, true);
    dv.setUint16(p + 4, pg.matIds[i], true);
    dv.setUint16(p + 6, v3, true);
    p += 8;
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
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
  let rad = 0;
  for (const [x, y, z] of pg.verts) {
    const d = Math.hypot(x - cx, y - cy, z - cz);
    if (d > rad) rad = d;
  }
  dv.setFloat32(p, cx, true);
  dv.setFloat32(p + 4, cy, true);
  dv.setFloat32(p + 8, cz, true);
  dv.setFloat32(p + 12, rad + 0.05, true);
  p += 16;

  dv.setUint32(p, 1, true);
  dv.setUint32(p + 4, hasNorms ? 1 : 0, true);
  p += 8;

  for (const [x, y, z] of pg.verts) {
    dv.setFloat32(p, x, true);
    dv.setFloat32(p + 4, y, true);
    dv.setFloat32(p + 8, z, true);
    p += 12;
  }
  if (hasNorms) {
    for (const [nx, ny, nz] of pg.norms) {
      dv.setFloat32(p, nx, true);
      dv.setFloat32(p + 4, ny, true);
      dv.setFloat32(p + 8, nz, true);
      p += 12;
    }
  }
  pg.geomChunk.children![0].data = out;

  const binMesh = pg.geomChunk.children!
    .find((c) => c.type === 0x03)
    ?.children?.find((c) => c.type === 0x050e);
  if (binMesh) {
    const byMat = new Map<number, number[]>();
    for (let i = 0; i < numTris; i++) {
      const m = pg.matIds[i];
      let arr = byMat.get(m);
      if (!arr) {
        arr = [];
        byMat.set(m, arr);
      }
      const [v1, v2, v3] = pg.tris[i];
      arr.push(v1, v2, v3);
    }
    const entries = [...byMat.entries()].sort((a, b) => a[0] - b[0]);
    const totalIndices = entries.reduce((s, [, arr]) => s + arr.length, 0);
    const bOut = new Uint8Array(12 + entries.length * 8 + totalIndices * 4);
    const bDv = new DataView(bOut.buffer);
    bDv.setUint32(0, 0, true);
    bDv.setUint32(4, entries.length, true);
    bDv.setUint32(8, totalIndices, true);
    let bp = 12;
    for (const [matIdx, arr] of entries) {
      bDv.setUint32(bp, arr.length, true);
      bDv.setUint32(bp + 4, matIdx, true);
      bp += 8;
      for (const idx of arr) {
        bDv.setUint32(bp, idx, true);
        bp += 4;
      }
    }
    binMesh.data = bOut;
  }
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function vAdd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function vCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vNorm(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}
function mulMatVec(m: number[], v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}
function mulMatTVec(m: number[], v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}
function mulMat(a: number[], b: number[]): number[] {
  const r = new Array<number>(9).fill(0);
  for (let c = 0; c < 3; c++) {
    for (let row = 0; row < 3; row++) {
      r[c * 3 + row] =
        a[row] * b[c * 3] +
        a[3 + row] * b[c * 3 + 1] +
        a[6 + row] * b[c * 3 + 2];
    }
  }
  return r;
}

function frontBackU(y: number, z: number, uMin: number, uMax: number): number {
  const t = 0.5 + 0.5 * (Math.atan2(y, Math.abs(z) + 0.001) / (Math.PI / 2));
  return uMin + t * (uMax - uMin);
}

function renameRootFrame(frameList: RwChunk, newName: string) {
  const exts = frameList.children!.filter((c) => c.type === 0x03);
  if (exts.length === 0) return;
  const nameChunk = exts[0].children?.find((c) => c.type === 0x0253f2fe);
  if (nameChunk) {
    nameChunk.data = enc.encode(newName);
  }
}

function renameMaterials(pg: ParsedGeom, map: Record<string, string>) {
  for (const mat of pg.matListChunk.children ?? []) {
    if (mat.type !== 0x07) continue;
    for (const tex of mat.children ?? []) {
      if (tex.type !== 0x06) continue;
      const strChunks = (tex.children ?? []).filter((c) => c.type === 0x02);
      if (strChunks.length === 0) continue;
      const nameChunk = strChunks[0];
      const oldName = dec
        .decode(nameChunk.data)
        .replace(/\0/g, "")
        .toLowerCase();
      if (map[oldName]) {
        const newBytes = enc.encode(map[oldName] + "\0");
        const paddedLen = Math.ceil(newBytes.length / 4) * 4;
        const padded = new Uint8Array(paddedLen);
        padded.set(newBytes);
        nameChunk.data = padded;
      }
    }
  }
}

function getWorldTransformFn(clump: RwChunk) {
  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const flStruct = frameList.children![0];
  const fdv = new DataView(
    flStruct.data.buffer,
    flStruct.data.byteOffset,
    flStruct.data.byteLength,
  );
  const nFrames = fdv.getUint32(0, true);
  const frames: { rot: number[]; pos: Vec3; parent: number }[] = [];
  for (let i = 0; i < nFrames; i++) {
    const off = 4 + i * 56;
    const rot: number[] = [];
    for (let r = 0; r < 9; r++) rot.push(fdv.getFloat32(off + r * 4, true));
    frames.push({
      rot,
      pos: [
        fdv.getFloat32(off + 36, true),
        fdv.getFloat32(off + 40, true),
        fdv.getFloat32(off + 44, true),
      ],
      parent: fdv.getInt32(off + 48, true),
    });
  }
  const worldTransform = (idx: number): { rot: number[]; pos: Vec3 } => {
    if (idx === -1) return { rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pos: [0, 0, 0] };
    const p = worldTransform(frames[idx].parent);
    const f = frames[idx];
    return {
      rot: mulMat(p.rot, f.rot),
      pos: vAdd(p.pos, mulMatVec(p.rot, f.pos)),
    };
  };
  return worldTransform;
}

// =========================================================================
// Procedural World-Space Mesh Builders (Robe Skirt, Sleeves, Collar, Veil, Wimple)
// =========================================================================

interface SkirtRingSpec {
  z: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  pleatAmp: number;
  vUv: number;
  inwardNorm?: boolean;
}

function buildPleatedSkirtWorld(
  rings: SkirtRingSpec[],
  sides = 32,
  pleatCount = 10,
  uMin = 0.514,
  uMax = 0.99,
): {
  verts: Vec3[];
  norms: Vec3[];
  uvs: [number, number][];
  tris: [number, number, number][];
} {
  const verts: Vec3[] = [];
  const norms: Vec3[] = [];
  const uvs: [number, number][] = [];
  const tris: [number, number, number][] = [];

  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    for (let j = 0; j <= sides; j++) {
      const uFrac = j / sides;
      const th = uFrac * Math.PI * 2;
      const pleat = Math.cos(th * pleatCount) * r.pleatAmp;
      const radX = r.rx + pleat;
      const radY = r.ry + pleat;
      verts.push([r.cx + Math.cos(th) * radX, r.cy + Math.sin(th) * radY, r.z]);
      norms.push([Math.cos(th), Math.sin(th), 0.12]);
      const u = uMin + (1 - Math.abs(uFrac * 2 - 1)) * (uMax - uMin);
      uvs.push([u, r.vUv]);
    }
  }

  const stride = sides + 1;
  for (let i = 0; i < rings.length; i++) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(rings.length - 1, i + 1);
    const sign = rings[i].inwardNorm ? -1 : 1;
    for (let j = 0; j < sides; j++) {
      const idx = i * stride + j;
      const pUp = verts[iPrev * stride + j];
      const pDn = verts[iNext * stride + j];
      const pL = verts[i * stride + ((j - 1 + sides) % sides)];
      const pR = verts[i * stride + ((j + 1) % sides)];
      const nrm = vNorm(vCross(vSub(pDn, pUp), vSub(pR, pL)));
      norms[idx] = [nrm[0] * sign, nrm[1] * sign, nrm[2] * sign];
    }
    norms[i * stride + sides] = [...norms[i * stride]] as Vec3;
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const v00 = i * stride + j;
      const v01 = i * stride + j + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = (i + 1) * stride + j + 1;
      tris.push([v00, v10, v11]);
      tris.push([v00, v11, v01]);
    }
  }
  return { verts, norms, uvs, tris };
}

/**
 * Builds a general open or closed surface grid from rows of 3D points.
 * `rows[r][c]` -> `u` along columns, `v` along rows.
 */
function buildSurfaceGrid(
  rows: Vec3[][],
  uRange: [number, number],
  vRange: [number, number],
  flipWinding = false,
): {
  verts: Vec3[];
  norms: Vec3[];
  uvs: [number, number][];
  tris: [number, number, number][];
} {
  const nR = rows.length;
  const nC = rows[0].length;
  const verts: Vec3[] = [];
  const norms: Vec3[] = [];
  const uvs: [number, number][] = [];
  const tris: [number, number, number][] = [];

  for (let r = 0; r < nR; r++) {
    const v = vRange[0] + (r / (nR - 1)) * (vRange[1] - vRange[0]);
    for (let c = 0; c < nC; c++) {
      const u = uRange[0] + (c / (nC - 1)) * (uRange[1] - uRange[0]);
      verts.push(rows[r][c]);
      uvs.push([u, v]);
      norms.push([0, 0, 1]);
    }
  }

  for (let r = 0; r < nR; r++) {
    const r0 = Math.max(0, r - 1);
    const r1 = Math.min(nR - 1, r + 1);
    for (let c = 0; c < nC; c++) {
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(nC - 1, c + 1);
      const dr = vSub(rows[r1][c], rows[r0][c]);
      const dc = vSub(rows[r][c1], rows[r][c0]);
      let n = vNorm(vCross(dr, dc));
      if (flipWinding) n = [-n[0], -n[1], -n[2]];
      norms[r * nC + c] = n;
    }
  }

  for (let r = 0; r < nR - 1; r++) {
    for (let c = 0; c < nC - 1; c++) {
      const a = r * nC + c;
      const b = r * nC + c + 1;
      const d = (r + 1) * nC + c;
      const e = (r + 1) * nC + c + 1;
      if (flipWinding) {
        tris.push([a, b, e]);
        tris.push([a, e, d]);
      } else {
        tris.push([a, e, b]);
        tris.push([a, d, e]);
      }
    }
  }
  return { verts, norms, uvs, tris };
}

function doubleSideSurface(
  rows: Vec3[][],
  uRange: [number, number],
  vRange: [number, number],
  thicknessOffset = 0.002,
): {
  verts: Vec3[];
  norms: Vec3[];
  uvs: [number, number][];
  tris: [number, number, number][];
} {
  const outer = buildSurfaceGrid(rows, uRange, vRange, false);
  const innerRows = rows.map((row, r) =>
    row.map((pt, c) => {
      const n = outer.norms[r * row.length + c];
      return [
        pt[0] - n[0] * thicknessOffset,
        pt[1] - n[1] * thicknessOffset,
        pt[2] - n[2] * thicknessOffset,
      ] as Vec3;
    }),
  );
  const inner = buildSurfaceGrid(innerRows, uRange, vRange, true);
  const base = outer.verts.length;
  return {
    verts: [...outer.verts, ...inner.verts],
    norms: [...outer.norms, ...inner.norms],
    uvs: [...outer.uvs, ...inner.uvs],
    tris: [
      ...outer.tris,
      ...inner.tris.map(
        ([a, b, c]) => [base + a, base + b, base + c] as [number, number, number],
      ),
    ],
  };
}

// =========================================================================
// 1. Catholic Priest (`priest.dff` / `priest128.png` / `priest256.png`)
// =========================================================================

function buildPriestHead256(vanillaMiguel128: RgbaImg): RgbaImg {
  const img = upscaleBilinear(vanillaMiguel128, 256, 256);

  // Paint neat salt-and-pepper / dark-brown parted hair over scalp & temples,
  // removing Miguel's bandana/ponytail look while preserving facial skin UVs.
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const lum = luma(r, g, b);
      // Miguel's hair/bandana region is top half / back of head
      const inHairBand = y < 86 || (x < 46 && y < 135) || (x > 210 && y < 135);
      const isDarkOrRedBandana =
        (r > g + 22 && r > b + 22) || lum < 0.28 || (inHairBand && lum < 0.65);
      if (inHairBand && isDarkOrRedBandana) {
        const strand = Math.sin(x * 0.45 + y * 0.12) * 8;
        const salt = ((x * 17 + y * 31) % 19 === 0 ? 34 : 0);
        setPx(img, x, y, 48 + strand + salt, 44 + strand + salt, 42 + strand + salt);
      }
      // Tone down Miguel's goatee/stubble into a clean-shaven solemn face
      const inChinJaw = y > 175 && x >= 78 && x <= 178;
      if (inChinJaw && lum < 0.42) {
        setPx(img, x, y, 186, 144, 120, 180);
      }
    }
  }

  // Calm, solemn hazel-grey eyes & neat dark brows
  fillRect(img, 88, 92, 24, 5, 52, 44, 40, 180);
  fillRect(img, 144, 92, 24, 5, 52, 44, 40, 180);
  fillCircle(img, 26, 231, 8, 98, 114, 122, 1.0);
  fillCircle(img, 26, 231, 4, 16, 18, 22, 0.7);
  fillCircle(img, 24, 229, 1.5, 242, 246, 252, 0.5);

  return img;
}

function buildPriestBody256(): RgbaImg {
  const img = makeImg(256, 256);

  // Region A [0..127, 0..127]: Black wool cassock torso & sleeves
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const weave = Math.sin(x * 0.45) * 1.5 + Math.cos(y * 0.35) * 1.5;
      const crease = Math.sin((x - 64) * 0.14) * 3;
      setPx(img, x, y, 22 + weave + crease, 22 + weave + crease, 26 + weave + crease);
    }
  }
  // Vertical button placket & small dark horn buttons down front center (u~0.25 -> x=64)
  fillRect(img, 62, 14, 4, 110, 16, 16, 20, 220);
  for (let by = 22; by <= 114; by += 16) {
    fillCircle(img, 64, by, 2.3, 38, 38, 44, 0.5);
  }
  // Subtle silver pectoral cross on upper chest (x=64, y=38..62)
  fillRect(img, 63, 36, 2, 24, 206, 212, 222);
  fillRect(img, 57, 42, 14, 2, 206, 212, 222);
  fillCircle(img, 64, 43, 1.6, 236, 240, 248, 0.4);

  // Region B [128..255, 0..127]: Crisp White Roman Collar + Black Neckband + White Cuffs
  // Upper half [128..255, 0..72]: Black collar band with crisp white Roman collar tab
  fillRect(img, 128, 0, 128, 72, 20, 20, 24);
  // Crisp white clerical collar strip across middle
  fillRect(img, 128, 18, 128, 22, 242, 244, 248);
  fillRect(img, 128, 18, 128, 2, 210, 214, 220);
  fillRect(img, 128, 38, 128, 2, 195, 200, 208);
  // Lower half [128..255, 72..127]: Black sleeve with crisp white cuff edge at bottom
  fillRect(img, 128, 72, 128, 46, 22, 22, 26);
  fillRect(img, 128, 118, 128, 10, 238, 240, 245);

  // Region C [0..127, 128..255]: Black clerical slacks & polished black leather shoes
  fillRect(img, 0, 128, 128, 128, 24, 24, 28);
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 64; x++) {
      // Dress shoe sheen on toe
      const sheen = Math.max(0, 1 - Math.hypot((x - 30) / 18, (y - 175) / 28)) * 26;
      setPx(img, x, y, 18 + sheen, 18 + sheen, 22 + sheen);
    }
  }

  // Region D [128..255, 128..255]:
  //   Left [128..210, 128..255]: Pleated black cassock lower skirt + hanging rosary
  //   Right [212..255, 128..255]: Pale warm skin for hands
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 212; x++) {
      const pleat = Math.sin((x - 170) * 0.34) * 5;
      setPx(img, x, y, 21 + pleat, 21 + pleat, 25 + pleat);
    }
  }
  // Subtle silver rosary beads hanging at waist side
  for (let ry = 136; ry <= 198; ry += 6) {
    fillCircle(img, 148, ry, 1.4, 175, 180, 190, 0.4);
  }
  fillRect(img, 147, 202, 2, 10, 188, 194, 204);
  fillRect(img, 144, 205, 8, 2, 188, 194, 204);

  // Skin for hands
  fillRect(img, 212, 128, 44, 128, 208, 166, 138);

  return img;
}

function buildPriestGeometry(
  clump: RwChunk,
  frameNames: string[],
  partGeom: Map<string, ParsedGeom>,
) {
  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  renameRootFrame(frameList, "priest");
  for (const pg of partGeom.values()) {
    renameMaterials(pg, { miguel128: "priest128", miguel256: "priest256" });
  }

  const worldTransform = getWorldTransformFn(clump);
  const frameIdxByName = new Map<string, number>();
  for (let i = 0; i < frameNames.length; i++) {
    frameIdxByName.set(frameNames[i].toLowerCase(), i);
  }

  // Remap storso & Smid to Region A (cassock torso)
  const storso = partGeom.get("storso")!;
  for (let i = 0; i < storso.verts.length; i++) {
    const [x, y, z] = storso.verts[i];
    const tx = Math.max(0, Math.min(1, (0.36 - x) / 0.45));
    storso.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.03 + tx * 0.44];
  }
  const smid = partGeom.get("smid")!;
  for (let i = 0; i < smid.verts.length; i++) {
    const [x, y, z] = smid.verts[i];
    const tx = Math.max(0, Math.min(1, (0.24 - x) / 0.34));
    smid.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.35 + tx * 0.12];
  }

  // Sleeves (upper & lower arms) -> Region B lower half (with white cuff at wrist)
  for (const armName of ["supperarml", "supperarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.02) / 0.28));
      arm.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.03 + tx * 0.3];
    }
  }
  for (const armName of ["slowerarml", "slowerarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.02) / 0.26));
      arm.uvs[i] = [frontBackU(y, z, 0.52, 0.96), 0.29 + tx * 0.2];
    }
  }

  // Hands -> skin patch in Region D right
  for (const handName of ["slhand", "srhand"]) {
    const hand = partGeom.get(handName)!;
    for (let i = 0; i < hand.verts.length; i++) {
      hand.uvs[i] = [0.9, 0.72];
    }
  }

  // Legs & shoes -> Region C
  for (const legName of ["supperlegl", "supperlegr", "slowerlegl", "slowerlegr"]) {
    const leg = partGeom.get(legName)!;
    for (let i = 0; i < leg.verts.length; i++) {
      leg.uvs[i] = [0.36, 0.75];
    }
  }
  for (const footName of ["sfootl", "sfootr"]) {
    const foot = partGeom.get(footName)!;
    for (let i = 0; i < foot.verts.length; i++) {
      const [x, , z] = foot.verts[i];
      const footLen = Math.max(0, Math.min(1, (x - -0.05) / 0.24));
      const shoeSide = 0.03 + Math.max(0, Math.min(1, (z + 0.07) / 0.14)) * 0.19;
      foot.uvs[i] = [shoeSide, 0.53 + (1 - footLen) * 0.42];
    }
  }

  // Add sculpted 3D White Roman Collar around neck on storso
  {
    const fIdx = frameIdxByName.get("storso")!;
    const wf = worldTransform(fIdx);
    const toLocal = (wp: Vec3): Vec3 => mulMatTVec(wf.rot, vSub(wp, wf.pos));
    const toLocalNorm = (wn: Vec3): Vec3 => mulMatTVec(wf.rot, wn);
    const collar = buildPleatedSkirtWorld(
      [
        { z: 0.515, cx: 0.005, cy: 0.032, rx: 0.068, ry: 0.068, pleatAmp: 0, vUv: 0.08 },
        { z: 0.482, cx: 0.005, cy: 0.032, rx: 0.075, ry: 0.075, pleatAmp: 0, vUv: 0.12 },
        { z: 0.455, cx: 0.005, cy: 0.030, rx: 0.086, ry: 0.084, pleatAmp: 0, vUv: 0.16 },
      ],
      20,
      0,
      0.52,
      0.96,
    );
    appendSubmesh(storso, {
      verts: collar.verts.map(toLocal),
      norms: collar.norms.map(toLocalNorm),
      uvs: collar.uvs,
      tris: collar.tris,
    }, 0);
  }

  // Add 3-tier cassock lower coat/skirt (Swaist + supperlegl/r) down to mid-calf
  const waist = partGeom.get("swaist")!;
  for (let i = 0; i < waist.verts.length; i++) {
    waist.uvs[i] = [0.66, 0.65];
  }
  const attachWorldCassock = (
    frameName: string,
    specs: SkirtRingSpec[],
    sides = 28,
    pleatCount = 8,
  ) => {
    const fIdx = frameIdxByName.get(frameName)!;
    const wf = worldTransform(fIdx);
    const toLocal = (wp: Vec3): Vec3 => mulMatTVec(wf.rot, vSub(wp, wf.pos));
    const toLocalNorm = (wn: Vec3): Vec3 => mulMatTVec(wf.rot, wn);
    const mesh = buildPleatedSkirtWorld(specs, sides, pleatCount, 0.52, 0.80);
    appendSubmesh(partGeom.get(frameName)!, {
      verts: mesh.verts.map(toLocal),
      norms: mesh.norms.map(toLocalNorm),
      uvs: mesh.uvs,
      tris: mesh.tris,
    }, 0);
  };

  attachWorldCassock("swaist", [
    { z: 0.05, cx: 0.002, cy: 0.02, rx: 0.165, ry: 0.135, pleatAmp: 0.002, vUv: 0.52 },
    { z: -0.05, cx: 0.002, cy: 0.02, rx: 0.182, ry: 0.152, pleatAmp: 0.004, vUv: 0.60 },
    { z: -0.16, cx: 0.002, cy: 0.02, rx: 0.198, ry: 0.168, pleatAmp: 0.006, vUv: 0.68 },
  ]);

  for (const thighName of ["supperlegl", "supperlegr"]) {
    const isLeft = thighName.endsWith("l");
    const cx = isLeft ? -0.068 : 0.072;
    attachWorldCassock(
      thighName,
      [
        { z: -0.14, cx, cy: 0.02, rx: 0.132, ry: 0.155, pleatAmp: 0.003, vUv: 0.68 },
        { z: -0.34, cx, cy: 0.02, rx: 0.145, ry: 0.172, pleatAmp: 0.005, vUv: 0.82 },
        { z: -0.56, cx, cy: 0.02, rx: 0.156, ry: 0.185, pleatAmp: 0.006, vUv: 0.96 },
      ],
      22,
      6,
    );
  }
}

// =========================================================================
// 2 & 3. Nuns (`nun1` with Veil, `nun2` with Wimple)
// =========================================================================

function buildNunHead256(
  vanillaMisty128: RgbaImg,
  variant: "veil" | "wimple",
): RgbaImg {
  const img = upscaleBilinear(vanillaMisty128, 256, 256);

  // Clean natural face (remove Misty's heavy makeup, add serene natural tones)
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const lum = luma(r, g, b);
      // Hair / crown / back of head -> black veil fabric
      const inCrownOrBack = y < 74 || x < 48 || x > 208;
      if (inCrownOrBack && lum < 0.72) {
        const fold = Math.sin(x * 0.25 + y * 0.15) * 3;
        setPx(img, x, y, 18 + fold, 18 + fold, 22 + fold);
      }
      // Clean eyelids (remove purple eyeshadow)
      if (y >= 94 && y <= 122 && ((x >= 82 && x <= 116) || (x >= 140 && x <= 174))) {
        if (b > r - 10) {
          setPx(img, x, y, 206, 168, 146, 175);
        }
      }
      // Soft natural lips
      if (y >= 170 && y <= 194 && x >= 102 && x <= 154 && r > g + 25) {
        setPx(img, x, y, 182, 114, 112, 190);
      }
    }
  }

  // Calm brown/hazel irises
  fillCircle(img, 26, 231, 8, variant === "veil" ? 78 : 92, variant === "veil" ? 56 : 74, 44, 1.0);
  fillCircle(img, 26, 231, 4, 16, 14, 14, 0.7);
  fillCircle(img, 24, 229, 1.5, 245, 245, 250, 0.5);

  // Dedicated UV islands for 3D Veil & Wimple attachments on Shead:
  // Top-left corner [0..60, 0..48]: Pure black veil cloth with subtle fold shading
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 60; x++) {
      const fold = Math.sin(x * 0.25) * 3 + Math.cos(y * 0.2) * 2;
      setPx(img, x, y, 18 + fold, 18 + fold, 22 + fold);
    }
  }
  // Top-right corner [196..255, 0..48]: Crisp starched white linen (bandeau / wimple)
  for (let y = 0; y < 48; y++) {
    for (let x = 196; x < 256; x++) {
      const fold = Math.sin(x * 0.2) * 3;
      setPx(img, x, y, 242 + fold, 244 + fold, 248 + fold);
    }
  }

  return img;
}

function buildNunBody256(variant: "veil" | "wimple"): RgbaImg {
  const img = makeImg(256, 256);

  // Region A [0..127, 0..127]: Black habit bodice & sleeves
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const weave = Math.sin(x * 0.4) * 1.5 + Math.cos(y * 0.35) * 1.5;
      setPx(img, x, y, 20 + weave, 20 + weave, 24 + weave);
    }
  }
  if (variant === "veil") {
    // Nun 1 (veil): small crisp white turned-down collar at neckline + silver cross
    fillRect(img, 42, 4, 44, 14, 242, 244, 248);
    fillRect(img, 63, 30, 2, 20, 210, 216, 226);
    fillRect(img, 58, 36, 12, 2, 210, 216, 226);
  } else {
    // Nun 2 (wimple): subtle silver cross lower on chest below white guimpe bib
    fillRect(img, 63, 46, 2, 20, 210, 216, 226);
    fillRect(img, 58, 52, 12, 2, 210, 216, 226);
  }

  // Region B [128..255, 0..127]:
  //   Left [128..194, 0..64]: Skin (for hands) OR crisp white wimple bib
  //   Right [196..255, 0..127]: Black sleeve with white wrist cuff
  fillRect(img, 128, 0, 66, 64, 212, 174, 150); // hand skin
  fillRect(img, 128, 64, 66, 64, 242, 244, 248); // crisp white wimple bib / collar linen
  fillRect(img, 196, 0, 60, 114, 20, 20, 24); // black sleeve
  fillRect(img, 196, 114, 60, 14, 240, 242, 246); // crisp white wrist cuff

  // Region C [0..127, 128..255]: Flat black leather shoes
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const sheen = Math.max(0, 1 - Math.hypot((x - 32) / 18, (y - 178) / 26)) * 22;
      setPx(img, x, y, 18 + sheen, 18 + sheen, 22 + sheen);
    }
  }

  // Region D [128..255, 128..255]: Pleated black habit skirt + waist cincture & rosary
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const pleat = Math.sin((x - 192) * 0.34) * 5;
      setPx(img, x, y, 19 + pleat, 19 + pleat, 23 + pleat);
    }
  }
  // Black rope cincture belt at top of skirt + hanging rosary
  fillRect(img, 128, 128, 128, 8, 12, 12, 16);
  for (let ry = 140; ry <= 204; ry += 6) {
    fillCircle(img, 152, ry, 1.4, 182, 188, 198, 0.4);
  }
  fillRect(img, 151, 208, 2, 10, 195, 200, 210);
  fillRect(img, 148, 211, 8, 2, 195, 200, 210);

  return img;
}

function buildNunGeometry(
  clump: RwChunk,
  frameNames: string[],
  partGeom: Map<string, ParsedGeom>,
  variant: "veil" | "wimple",
) {
  const modelName = variant === "veil" ? "nun1" : "nun2";
  const headTex = variant === "veil" ? "nun1_128" : "nun2_128";
  const bodyTex = variant === "veil" ? "nun1_256" : "nun2_256";

  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  renameRootFrame(frameList, modelName);
  for (const pg of partGeom.values()) {
    renameMaterials(pg, { misty128: headTex, pros_xmisty: bodyTex });
  }

  const worldTransform = getWorldTransformFn(clump);
  const frameIdxByName = new Map<string, number>();
  for (let i = 0; i < frameNames.length; i++) {
    frameIdxByName.set(frameNames[i].toLowerCase(), i);
  }

  // 1. Torso & Mid -> Region A (modest black habit bodice)
  const storso = partGeom.get("storso")!;
  for (let i = 0; i < storso.verts.length; i++) {
    const [x, y, z] = storso.verts[i];
    const tx = Math.max(0, Math.min(1, (0.28 - x) / 0.42));
    storso.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.02 + tx * 0.34];
  }
  const smid = partGeom.get("smid")!;
  for (let i = 0; i < smid.verts.length; i++) {
    const [x, y, z] = smid.verts[i];
    const tx = Math.max(0, Math.min(1, (0.285 - x) / 0.32));
    smid.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.33 + tx * 0.145];
  }

  // 2. Full-length black habit sleeves on upper & lower arms (no bare skin!)
  for (const armName of ["supperarml", "supperarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.02) / 0.3));
      arm.uvs[i] = [frontBackU(y, z, 0.78, 0.98), 0.02 + tx * 0.25];
    }
  }
  for (const armName of ["slowerarml", "slowerarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.02) / 0.28));
      arm.uvs[i] = [frontBackU(y, z, 0.78, 0.98), 0.22 + tx * 0.27];
    }
  }

  // Hands -> skin patch in Region B left
  for (const handName of ["slhand", "srhand"]) {
    const hand = partGeom.get(handName)!;
    for (let i = 0; i < hand.verts.length; i++) {
      hand.uvs[i] = [0.62, 0.12];
    }
  }

  // Legs & flat black shoes -> Region C
  for (const legName of ["supperlegl", "supperlegr", "slowerlegl", "slowerlegr"]) {
    const leg = partGeom.get(legName)!;
    for (let i = 0; i < leg.verts.length; i++) {
      leg.uvs[i] = [0.12, 0.65];
    }
  }
  for (const footName of ["sfootl", "sfootr"]) {
    const foot = partGeom.get(footName)!;
    for (let i = 0; i < foot.verts.length; i++) {
      const [x, , z] = foot.verts[i];
      const footLen = Math.max(0, Math.min(1, (x - -0.05) / 0.245));
      const shoeSide = 0.025 + Math.max(0, Math.min(1, (z + 0.068) / 0.136)) * 0.2;
      foot.uvs[i] = [shoeSide, 0.525 + (1 - footLen) * 0.445];
    }
  }

  // 3. Floor-length pleated black habit skirt (Swaist + thighs + shins)
  const waist = partGeom.get("swaist")!;
  for (let i = 0; i < waist.verts.length; i++) {
    const [x, y, z] = waist.verts[i];
    waist.verts[i] = [x * 0.85, y * 0.55, z * 0.55];
    waist.uvs[i] = [0.66, 0.65];
  }

  const attachWorldHabitSkirt = (
    frameName: string,
    specs: SkirtRingSpec[],
    sides = 30,
    pleatCount = 10,
  ) => {
    const fIdx = frameIdxByName.get(frameName)!;
    const wf = worldTransform(fIdx);
    const toLocal = (wp: Vec3): Vec3 => mulMatTVec(wf.rot, vSub(wp, wf.pos));
    const toLocalNorm = (wn: Vec3): Vec3 => mulMatTVec(wf.rot, wn);
    const mesh = buildPleatedSkirtWorld(specs, sides, pleatCount, 0.514, 0.99);
    appendSubmesh(partGeom.get(frameName)!, {
      verts: mesh.verts.map(toLocal),
      norms: mesh.norms.map(toLocalNorm),
      uvs: mesh.uvs,
      tris: mesh.tris,
    });
  };

  const cx = 0.014;
  attachWorldHabitSkirt("swaist", [
    { z: 0.115, cx, cy: 0.012, rx: 0.138, ry: 0.122, pleatAmp: 0.001, vUv: 0.514 },
    { z: 0.04, cx, cy: 0.010, rx: 0.165, ry: 0.145, pleatAmp: 0.003, vUv: 0.56 },
    { z: -0.06, cx, cy: 0.006, rx: 0.195, ry: 0.175, pleatAmp: 0.005, vUv: 0.61 },
    { z: -0.165, cx, cy: 0.004, rx: 0.218, ry: 0.198, pleatAmp: 0.007, vUv: 0.65 },
  ]);

  for (const [thighName, shinName] of [
    ["supperlegl", "slowerlegl"],
    ["supperlegr", "slowerlegr"],
  ] as [string, string][]) {
    const isLeft = thighName.endsWith("l");
    const upperX = isLeft ? -0.066 : 0.094;
    const lowerX = isLeft ? -0.070 : 0.098;
    attachWorldHabitSkirt(
      thighName,
      [
        { z: -0.135, cx: upperX, cy: 0.004, rx: 0.142, ry: 0.175, pleatAmp: 0.005, vUv: 0.65 },
        { z: -0.34, cx: upperX, cy: 0.003, rx: 0.158, ry: 0.200, pleatAmp: 0.007, vUv: 0.74 },
        { z: -0.545, cx: upperX, cy: 0.002, rx: 0.172, ry: 0.222, pleatAmp: 0.009, vUv: 0.83 },
      ],
      24,
      8,
    );
    attachWorldHabitSkirt(
      shinName,
      [
        { z: -0.50, cx: lowerX, cy: 0.002, rx: 0.168, ry: 0.218, pleatAmp: 0.008, vUv: 0.82 },
        { z: -0.74, cx: lowerX, cy: 0.001, rx: 0.184, ry: 0.244, pleatAmp: 0.010, vUv: 0.91 },
        { z: -0.96, cx: lowerX, cy: 0.0, rx: 0.198, ry: 0.268, pleatAmp: 0.012, vUv: 0.98 },
      ],
      24,
      8,
    );
  }

  // 4. Sculpted Headpiece on Shead (world-space -> Shead-local)
  // misty.dff Shead world bounds: X=[-0.114..0.133] (center +0.013), Y=[-0.015..0.205], Z=[0.450..0.633]
  const head = partGeom.get("shead")!;
  const headIdx = frameIdxByName.get("shead")!;
  const hw = worldTransform(headIdx);
  const toHeadLocal = (wp: Vec3): Vec3 => mulMatTVec(hw.rot, vSub(wp, hw.pos));
  const toHeadNorm = (wn: Vec3): Vec3 => mulMatTVec(hw.rot, wn);

  const hcX = 0.010;
  const hcY = 0.088;

  // 4a. White Forehead Bandeau / Coif (both nuns wear a white band across the forehead)
  {
    const rows: Vec3[][] = [];
    const nLat = 5;
    const nLon = 15;
    for (let r = 0; r < nLat; r++) {
      const t = r / (nLat - 1);
      const z = 0.618 - t * 0.042;
      const radX = 0.106 + Math.sin(t * Math.PI) * 0.004;
      const radY = 0.102 + Math.sin(t * Math.PI) * 0.004;
      const row: Vec3[] = [];
      for (let c = 0; c < nLon; c++) {
        // Front arc from right temple (-110 deg) through +Y (+90 deg) to left temple (+290 deg? No: 0..PI)
        const ang = -0.15 * Math.PI + (c / (nLon - 1)) * 1.3 * Math.PI;
        row.push([
          hcX + Math.cos(ang) * radX,
          hcY + Math.sin(ang) * radY,
          z,
        ]);
      }
      rows.push(row);
    }
    const band = doubleSideSurface(rows, [0.79, 0.97], [0.02, 0.16], 0.003);
    appendSubmesh(head, {
      verts: band.verts.map(toHeadLocal),
      norms: band.norms.map(toHeadNorm),
      uvs: band.uvs,
      tris: band.tris,
    }, 0);
  }

  // 4b. Sculpted 3D Black Veil draped over crown, sides, and back of head
  {
    const rows: Vec3[][] = [];
    // 7 elevation rings from crown peak down over nape/upper shoulders
    const veilSpecs = [
      { z: 0.652, cy: 0.075, rx: 0.068, ry: 0.088, angStart: 0.65, angEnd: 2.35 },
      { z: 0.625, cy: 0.068, rx: 0.114, ry: 0.116, angStart: 0.52, angEnd: 2.48 },
      { z: 0.565, cy: 0.055, rx: 0.128, ry: 0.128, angStart: 0.45, angEnd: 2.55 },
      { z: 0.505, cy: 0.042, rx: 0.138, ry: 0.134, angStart: 0.48, angEnd: 2.52 },
      { z: 0.445, cy: 0.028, rx: 0.152, ry: 0.142, angStart: 0.55, angEnd: 2.45 },
      { z: 0.390, cy: 0.015, rx: 0.168, ry: 0.152, angStart: 0.62, angEnd: 2.38 },
    ];
    const nLon = 18;
    for (let r = 0; r < veilSpecs.length; r++) {
      const s = veilSpecs[r];
      const row: Vec3[] = [];
      for (let c = 0; c < nLon; c++) {
        const u = c / (nLon - 1);
        // Sweep around the BACK (-Y) from right side through -Y to left side:
        // In XY: +Y is pi/2 (front), -Y is 3pi/2 (back)
        const ang = Math.PI * (s.angStart + u * (s.angEnd - s.angStart));
        const ripple = Math.sin(u * Math.PI * 5) * 0.004 * (r / (veilSpecs.length - 1));
        row.push([
          hcX + Math.cos(ang) * (s.rx + ripple),
          s.cy + Math.sin(ang) * (s.ry + ripple),
          s.z,
        ]);
      }
      rows.push(row);
    }
    const veil = doubleSideSurface(rows, [0.02, 0.21], [0.02, 0.17], 0.004);
    appendSubmesh(head, {
      verts: veil.verts.map(toHeadLocal),
      norms: veil.norms.map(toHeadNorm),
      uvs: veil.uvs,
      tris: veil.tris,
    }, 0);
  }

  // 4c. Nun 2 Only: Starched White Wimple (cheeks + under-chin wrap on Shead + chest bib on storso)
  if (variant === "wimple") {
    // Cheek & under-chin wrap on Shead (enclosing sides of face, jawline, and throat)
    const wimpleRows: Vec3[][] = [];
    const specs = [
      { z: 0.585, cy: 0.095, rx: 0.106, ry: 0.098, angMin: -0.18, angMax: 1.18 },
      { z: 0.530, cy: 0.098, rx: 0.104, ry: 0.102, angMin: -0.25, angMax: 1.25 },
      { z: 0.478, cy: 0.094, rx: 0.096, ry: 0.098, angMin: -0.35, angMax: 1.35 },
      { z: 0.435, cy: 0.072, rx: 0.088, ry: 0.090, angMin: -0.45, angMax: 1.45 },
    ];
    const nLon = 16;
    for (const s of specs) {
      const row: Vec3[] = [];
      for (let c = 0; c < nLon; c++) {
        // Wrap around the sides and chin (skipping the center face window? No,
        // wait: -Y is back, +Y is front! We want the wimple to wrap the SIDES & CHIN,
        // so at upper rings it stays on the cheeks (left/right) and at lower rings
        // it closes across the front under the chin!)
        const t = c / (nLon - 1);
        const ang = Math.PI * (s.angMin + t * (s.angMax - s.angMin));
        row.push([
          hcX + Math.cos(ang) * s.rx,
          s.cy + Math.sin(ang) * s.ry,
          s.z,
        ]);
      }
      wimpleRows.push(row);
    }
    // Lower chin-to-neck collar ring (fully closed around front throat, below chin!)
    const chinRing = buildPleatedSkirtWorld(
      [
        { z: 0.468, cx: hcX, cy: 0.068, rx: 0.084, ry: 0.088, pleatAmp: 0, vUv: 0.08 },
        { z: 0.432, cx: hcX, cy: 0.056, rx: 0.092, ry: 0.094, pleatAmp: 0, vUv: 0.14 },
      ],
      20,
      0,
      0.79,
      0.97,
    );
    appendSubmesh(head, {
      verts: chinRing.verts.map(toHeadLocal),
      norms: chinRing.norms.map(toHeadNorm),
      uvs: chinRing.uvs,
      tris: chinRing.tris,
    }, 0);

    // Side cheek flaps (left and right sides framing the face cleanly)
    for (const side of [-1, 1]) {
      const flapRows: Vec3[][] = [];
      for (let r = 0; r < 4; r++) {
        const tz = r / 3;
        const z = 0.595 - tz * 0.145;
        const row: Vec3[] = [];
        for (let c = 0; c < 5; c++) {
          const ty = c / 4;
          const y = 0.055 + ty * 0.105;
          const x = hcX + side * (0.092 - ty * 0.014 + tz * 0.008);
          row.push([x, y, z]);
        }
        flapRows.push(row);
      }
      const flap = doubleSideSurface(flapRows, [0.79, 0.97], [0.02, 0.16], 0.003);
      appendSubmesh(head, {
        verts: flap.verts.map(toHeadLocal),
        norms: flap.norms.map(toHeadNorm),
        uvs: flap.uvs,
        tris: flap.tris,
      }, 0);
    }

    // White chest bib / guimpe on storso (covers upper chest cleanly)
    const torsoIdx = frameIdxByName.get("storso")!;
    const tw = worldTransform(torsoIdx);
    const toTorsoLocal = (wp: Vec3): Vec3 => mulMatTVec(tw.rot, vSub(wp, tw.pos));
    const toTorsoNorm = (wn: Vec3): Vec3 => mulMatTVec(tw.rot, wn);
    const bib = buildPleatedSkirtWorld(
      [
        { z: 0.445, cx: 0.014, cy: 0.032, rx: 0.098, ry: 0.092, pleatAmp: 0, vUv: 0.30 },
        { z: 0.385, cx: 0.014, cy: 0.032, rx: 0.142, ry: 0.118, pleatAmp: 0, vUv: 0.38 },
        { z: 0.315, cx: 0.014, cy: 0.030, rx: 0.155, ry: 0.125, pleatAmp: 0, vUv: 0.46 },
      ],
      22,
      0,
      0.52,
      0.74,
    );
    appendSubmesh(storso, {
      verts: bib.verts.map(toTorsoLocal),
      norms: bib.norms.map(toTorsoNorm),
      uvs: bib.uvs,
      tris: bib.tris,
    }, 0);
  }
}

// =========================================================================
// Main Entrypoint
// =========================================================================

function extractPartGeoms(clump: RwChunk) {
  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const exts = frameList.children!.filter((c) => c.type === 0x03);
  const frameNames = exts.map((ext, i) => {
    const nn = ext.children?.find((c) => c.type === 0x0253f2fe);
    return nn ? dec.decode(nn.data).replace(/\0+$/, "") : `frame_${i}`;
  });
  const geomList = clump.children!.find((c) => c.type === 0x1a)!;
  const geoms = geomList.children!.filter((c) => c.type === 0x0f);
  const atomics = clump.children!.filter((c) => c.type === 0x14);
  const partGeom = new Map<string, ParsedGeom>();
  for (const a of atomics) {
    const adv = new DataView(
      a.children![0].data.buffer,
      a.children![0].data.byteOffset,
      a.children![0].data.byteLength,
    );
    const fi = adv.getUint32(0, true);
    const gi = adv.getUint32(4, true);
    partGeom.set(frameNames[fi].toLowerCase(), parseGeom(geoms[gi]));
  }
  return { frameNames, partGeom };
}

export async function buildPreacherSkins(repoDir: string): Promise<{
  priestDffBytes: number;
  nun1DffBytes: number;
  nun2DffBytes: number;
}> {
  const envText = await Deno.readTextFile(join(repoDir, ".env"));
  const gta3Match = envText.match(/^GTA3=(.+)$/m);
  if (!gta3Match) throw new Error("GTA3 missing from .env");
  const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

  const imgDir = join(repoDir, "data", "models", "gta3.img");
  await ensureDir(imgDir);

  // 1. Priest (`priest.dff` + `src/priest/{priest128,priest256}.png`)
  const vanillaMiguelDff = await readGta3ImgEntry(gta3Dir, "miguel.dff");
  const vanillaMiguelTxd = decodeTxdTextures(
    await readGta3ImgEntry(gta3Dir, "miguel.txd"),
  );
  const miguelHead128 = vanillaMiguelTxd.get("miguel128");
  if (!miguelHead128) throw new Error("Missing miguel128 in miguel.txd");

  const priestClump = parseRwChunk(vanillaMiguelDff, 0).chunk;
  const priestExtracted = extractPartGeoms(priestClump);
  buildPriestGeometry(
    priestClump,
    priestExtracted.frameNames,
    priestExtracted.partGeom,
  );
  for (const pg of priestExtracted.partGeom.values()) writeGeom(pg);
  const priestDff = serializeRwChunk(priestClump);
  parseRwChunk(priestDff, 0);

  await ensureDir(join(repoDir, "data", "models", "src", "priest"));
  await Deno.writeFile(join(imgDir, "priest.dff"), priestDff);
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "priest", "priest128.png"),
    await encodePngRgba(256, 256, buildPriestHead256(miguelHead128).data),
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "priest", "priest256.png"),
    await encodePngRgba(256, 256, buildPriestBody256().data),
  );

  // 2 & 3. Nuns (`nun1.dff` veil + `nun2.dff` wimple)
  const vanillaMistyDff = await readGta3ImgEntry(gta3Dir, "misty.dff");
  const vanillaMistyTxd = decodeTxdTextures(
    await readGta3ImgEntry(gta3Dir, "misty.txd"),
  );
  const mistyHead128 = vanillaMistyTxd.get("misty128");
  if (!mistyHead128) throw new Error("Missing misty128 in misty.txd");

  const buildNun = async (variant: "veil" | "wimple") => {
    const modelName = variant === "veil" ? "nun1" : "nun2";
    const clump = parseRwChunk(vanillaMistyDff, 0).chunk;
    const extracted = extractPartGeoms(clump);
    buildNunGeometry(clump, extracted.frameNames, extracted.partGeom, variant);
    for (const pg of extracted.partGeom.values()) writeGeom(pg);
    const dffBytes = serializeRwChunk(clump);
    parseRwChunk(dffBytes, 0);

    await ensureDir(join(repoDir, "data", "models", "src", modelName));
    await Deno.writeFile(join(imgDir, `${modelName}.dff`), dffBytes);
    await Deno.writeFile(
      join(repoDir, "data", "models", "src", modelName, `${modelName}_128.png`),
      await encodePngRgba(256, 256, buildNunHead256(mistyHead128, variant).data),
    );
    await Deno.writeFile(
      join(repoDir, "data", "models", "src", modelName, `${modelName}_256.png`),
      await encodePngRgba(256, 256, buildNunBody256(variant).data),
    );
    return dffBytes.length;
  };

  const nun1DffBytes = await buildNun("veil");
  const nun2DffBytes = await buildNun("wimple");

  return {
    priestDffBytes: priestDff.length,
    nun1DffBytes,
    nun2DffBytes,
  };
}

if (import.meta.main) {
  const res = await buildPreacherSkins(Deno.cwd());
  console.log(
    `Built Preachers: priest.dff (${res.priestDffBytes}B), nun1.dff (${res.nun1DffBytes}B), nun2.dff (${res.nun2DffBytes}B)`,
  );
}
