/**
 * build-reinhardt-skin.ts
 *
 * Generates the custom Reinhardt the Redcap skin (`gang05.dff` + `data/models/src/gang05/chico.png`)
 * from vanilla `gang05.dff` / `gang05.txd` in `$GTA3/models/gta3.img`:
 *   - Short, stocky & thickset proportions (`BODY_LEN = 0.77`, `BODY_GIRTH = 0.93`, `HEAD_SCALE = 0.88`)
 *     bringing world height from 1.755m down to ~1.37m (~4'6") with iron-shod soles grounded at Z = -0.995m
 *   - Sculpted pointed goblin ears jutting from beneath his Redcap hood
 *   - Six sculpted coarse grisly grey hair locks streaming over collar & shoulders on `Shead`
 *   - Chunky iron-shod boot silhouette on `sfootl` / `sfootr` & barrel-chested coat bulk on `storso` / `Smid`
 *   - 256x256 RGBA `chico.png`: crimson blood-soaked cap (paisley removed), glowing fiery-red eyes,
 *     razor-sharp toothy grin, gnarled goblin skin & grey whiskers (gold earring removed), tattered
 *     charcoal Border coat (`D` crown removed), sinewy talon-nailed hands, and riveted iron-tipped boots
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

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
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
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const p = (y * img.w + x) * 4;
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

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function hashNoise(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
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
  maxAlpha = 255,
) {
  const r0 = Math.floor(cx - rad - soft - 1);
  const r1 = Math.ceil(cx + rad + soft + 1);
  const c0 = Math.floor(cy - rad - soft - 1);
  const c1 = Math.ceil(cy + rad + soft + 1);
  for (let y = c0; y <= c1; y++) {
    for (let x = r0; x <= r1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rad - soft) {
        setPx(img, x, y, r, g, b, maxAlpha);
      } else if (d < rad + soft) {
        const alpha = maxAlpha * (1 - (d - (rad - soft)) / (2 * soft));
        setPx(img, x, y, r, g, b, alpha);
      }
    }
  }
}

// =========================================================================
// Geometry Parsing, Appending & Serialization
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
  bmIndices: number[];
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
  const bmIndices: number[] = [];
  const extChunk = children.find((c) => c.type === 0x03);
  const bmChunk = extChunk?.children?.find((c) => c.type === 0x50e);
  if (bmChunk) {
    const bdv = new DataView(
      bmChunk.data.buffer,
      bmChunk.data.byteOffset,
      bmChunk.data.byteLength,
    );
    const totalIdx = bdv.getUint32(8, true);
    for (let i = 0; i < totalIdx; i++) {
      bmIndices.push(bdv.getUint32(20 + i * 4, true));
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
    bmIndices,
    hasPos,
    hasNorm,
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
) {
  const base = pg.verts.length;
  for (let i = 0; i < sub.verts.length; i++) {
    pg.verts.push(sub.verts[i]);
    pg.norms.push(sub.norms[i]);
    pg.uvs.push(sub.uvs[i]);
  }
  for (const [a, b, c] of sub.tris) {
    const va = base + a;
    const vb = base + b;
    const vc = base + c;
    pg.tris.push([vb, va, 0, vc]);
    pg.bmIndices.push(va, vb, vc);
  }
  pg.nVert = pg.verts.length;
  pg.nTri = pg.tris.length;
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

  const hasColors = (pg.flags & 0x08) !== 0;
  const hasUvs = (pg.flags & (0x04 | 0x80)) !== 0;
  const hdr28 = pg.structChunk.data.subarray(0, 28);
  const totalSize =
    28 +
    (hasColors ? pg.nVert * 4 : 0) +
    (hasUvs ? pg.nVert * 8 : 0) +
    pg.nTri * 8 +
    24 +
    (pg.hasPos ? pg.nVert * 12 : 0) +
    (pg.hasNorm ? pg.nVert * 12 : 0);

  const out = new Uint8Array(totalSize);
  out.set(hdr28, 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(4, pg.nTri >>> 0, true);
  dv.setUint32(8, pg.nVert >>> 0, true);
  let q = 28;
  if (hasColors) {
    for (let i = 0; i < pg.nVert; i++) {
      out[q++] = 255;
      out[q++] = 255;
      out[q++] = 255;
      out[q++] = 255;
    }
  }
  if (hasUvs) {
    for (let i = 0; i < pg.nVert; i++) {
      dv.setFloat32(q, pg.uvs[i][0], true);
      dv.setFloat32(q + 4, pg.uvs[i][1], true);
      q += 8;
    }
  }
  for (let i = 0; i < pg.nTri; i++) {
    const [t0, t1, t2, t3] = pg.tris[i];
    dv.setUint16(q, t0, true);
    dv.setUint16(q + 2, t1, true);
    dv.setUint16(q + 4, t2, true);
    dv.setUint16(q + 6, t3, true);
    q += 8;
  }
  dv.setFloat32(q, cx, true);
  dv.setFloat32(q + 4, cy, true);
  dv.setFloat32(q + 8, cz, true);
  dv.setFloat32(q + 12, maxR + 0.005, true);
  dv.setUint32(q + 16, pg.hasPos, true);
  dv.setUint32(q + 20, pg.hasNorm, true);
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
  pg.structChunk.data = out;

  const extChunk = pg.geomChunk.children!.find((c) => c.type === 0x03);
  const bmChunk = extChunk?.children?.find((c) => c.type === 0x50e);
  if (bmChunk) {
    const bmData = new Uint8Array(20 + pg.bmIndices.length * 4);
    const bdv = new DataView(bmData.buffer);
    bdv.setUint32(0, 0, true);
    bdv.setUint32(4, 1, true);
    bdv.setUint32(8, pg.bmIndices.length >>> 0, true);
    bdv.setUint32(12, pg.bmIndices.length >>> 0, true);
    bdv.setUint32(16, 0, true);
    for (let i = 0; i < pg.bmIndices.length; i++) {
      bdv.setUint32(20 + i * 4, pg.bmIndices[i] >>> 0, true);
    }
    bmChunk.data = bmData;
  }
}

// =========================================================================
// Vector & Frame Transform Math
// =========================================================================

function vSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function vAdd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function vScale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function vDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function vCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vNorm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
}

function mulMatVec(m: number[], v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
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

interface TubeSlice {
  p: Vec3;
  rx: number;
  ry?: number;
  vUv: number;
}

function buildSweptTube(
  slices: TubeSlice[],
  sides: number,
  uMin: number,
  uMax: number,
  capBase = true,
  capTip = true,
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

  const tangents: Vec3[] = [];
  for (let i = 0; i < slices.length; i++) {
    const prev = slices[Math.max(0, i - 1)].p;
    const next = slices[Math.min(slices.length - 1, i + 1)].p;
    tangents.push(vNorm(vSub(next, prev)));
  }

  const T0 = tangents[0];
  const ref: Vec3 = Math.abs(T0[2]) < 0.85 ? [0, 0, 1] : [1, 0, 0];
  let Nrm = vNorm(vCross(ref, T0));
  let Bin = vNorm(vCross(T0, Nrm));

  const ringStarts: number[] = [];
  const ringFrames: { Nrm: Vec3; Bin: Vec3; T: Vec3 }[] = [];

  for (let i = 0; i < slices.length; i++) {
    const T = tangents[i];
    if (i > 0) {
      const proj = vSub(Nrm, vScale(T, vDot(Nrm, T)));
      if (Math.hypot(proj[0], proj[1], proj[2]) > 1e-6) {
        Nrm = vNorm(proj);
      }
      Bin = vNorm(vCross(T, Nrm));
    }
    ringFrames.push({ Nrm, Bin, T });
    ringStarts.push(verts.length);

    const { p, rx, ry = rx, vUv } = slices[i];
    for (let j = 0; j <= sides; j++) {
      const th = (j / sides) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const offset = vAdd(vScale(Nrm, c * rx), vScale(Bin, s * ry));
      verts.push(vAdd(p, offset));
      norms.push(
        vNorm(
          vAdd(
            vScale(Nrm, c / Math.max(1e-4, rx)),
            vScale(Bin, s / Math.max(1e-4, ry)),
          ),
        ),
      );
      const uFrac = j / sides;
      const triU = 1 - Math.abs(uFrac * 2 - 1);
      uvs.push([uMin + triU * (uMax - uMin), vUv]);
    }
  }

  for (let i = 0; i < slices.length - 1; i++) {
    const r0 = ringStarts[i];
    const r1 = ringStarts[i + 1];
    for (let j = 0; j < sides; j++) {
      const v00 = r0 + j;
      const v01 = r0 + j + 1;
      const v10 = r1 + j;
      const v11 = r1 + j + 1;
      tris.push([v00, v01, v11]);
      tris.push([v00, v11, v10]);
    }
  }

  if (capBase && slices[0].rx > 1e-4) {
    const f = ringFrames[0];
    const negT = vScale(f.T, -1);
    const cIdx = verts.length;
    verts.push(slices[0].p);
    norms.push(negT);
    uvs.push([(uMin + uMax) * 0.5, slices[0].vUv]);
    const capStart = verts.length;
    const { p, rx, ry = rx, vUv } = slices[0];
    for (let j = 0; j <= sides; j++) {
      const th = (j / sides) * Math.PI * 2;
      const offset = vAdd(
        vScale(f.Nrm, Math.cos(th) * rx),
        vScale(f.Bin, Math.sin(th) * ry),
      );
      verts.push(vAdd(p, offset));
      norms.push(negT);
      uvs.push([(uMin + uMax) * 0.5, vUv]);
    }
    for (let j = 0; j < sides; j++) {
      tris.push([cIdx, capStart + j + 1, capStart + j]);
    }
  }

  if (capTip && slices[slices.length - 1].rx > 1e-4) {
    const last = slices.length - 1;
    const f = ringFrames[last];
    const cIdx = verts.length;
    verts.push(slices[last].p);
    norms.push(f.T);
    uvs.push([(uMin + uMax) * 0.5, slices[last].vUv]);
    const capStart = verts.length;
    const { p, rx, ry = rx, vUv } = slices[last];
    for (let j = 0; j <= sides; j++) {
      const th = (j / sides) * Math.PI * 2;
      const offset = vAdd(
        vScale(f.Nrm, Math.cos(th) * rx),
        vScale(f.Bin, Math.sin(th) * ry),
      );
      verts.push(vAdd(p, offset));
      norms.push(f.T);
      uvs.push([(uMin + uMax) * 0.5, vUv]);
    }
    for (let j = 0; j < sides; j++) {
      tris.push([cIdx, capStart + j, capStart + j + 1]);
    }
  }

  return { verts, norms, uvs, tris };
}

// =========================================================================
// Reinhardt Redcap Geometry Pass (.dff)
// =========================================================================

function buildReinhardtGeometry(
  clump: RwChunk,
  frameNames: string[],
  partGeom: Map<string, ParsedGeom>,
): { minZ: number; maxZ: number; height: number } {
  const BODY_LEN = 0.77; // Vertical/bone length -> ~1.37m (~4'6") short stature
  const BODY_GIRTH = 0.93; // Broad, stocky cross-section (0.93 / 0.77 = 1.21x thicker)
  const HEAD_SCALE = 0.88; // Slightly oversized goblin/dwarf head ratio

  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const flStruct = frameList.children![0];
  const fdv = new DataView(
    flStruct.data.buffer,
    flStruct.data.byteOffset,
    flStruct.data.byteLength,
  );
  const nFrames = fdv.getUint32(0, true);

  for (let i = 2; i < nFrames; i++) {
    const posOff = 4 + i * 56 + 36;
    const px = fdv.getFloat32(posOff, true) * BODY_LEN;
    const py = fdv.getFloat32(posOff + 4, true) * BODY_GIRTH;
    const pz = fdv.getFloat32(posOff + 8, true) * BODY_GIRTH;
    fdv.setFloat32(posOff, px, true);
    fdv.setFloat32(posOff + 4, py, true);
    fdv.setFloat32(posOff + 8, pz, true);
  }

  const head = partGeom.get("shead")!;
  for (let i = 0; i < head.verts.length; i++) {
    let [x, y, z] = head.verts[i];

    // Pointed goblin ears jutting beneath the crimson cap sides
    if (
      Math.abs(z) > 0.064 &&
      x >= 0.015 &&
      x <= 0.088 &&
      y >= -0.045 &&
      y <= 0.032
    ) {
      const side = z >= 0 ? 1 : -1;
      const latW = Math.max(0, Math.min(1, (Math.abs(z) - 0.064) / 0.012));
      const upW = Math.max(0, Math.min(1, (x - 0.032) / 0.042));
      const rearW = Math.max(0, Math.min(1, (0.018 - y) / 0.048));
      const tipW = latW * (0.28 + 0.72 * upW * rearW);
      x += 0.034 * tipW;
      y -= 0.024 * tipW;
      z += side * 0.036 * tipW;
    }

    // Craggy goblin jaw/cheekbones
    if (y > 0.04 && x >= -0.01 && x <= 0.065 && Math.abs(z) > 0.025) {
      const side = z >= 0 ? 1 : -1;
      const w = Math.min(1, (Math.abs(z) - 0.025) / 0.035);
      z += side * 0.005 * w;
      y += 0.003 * w;
    }

    head.verts[i] = [x * HEAD_SCALE, y * HEAD_SCALE, z * HEAD_SCALE];
  }

  const hairLocks: {
    base: Vec3;
    mid: Vec3;
    low: Vec3;
    tip: Vec3;
    rxBase: number;
    ryBase: number;
  }[] = [
    {
      base: [0.062, -0.088, 0.026],
      mid: [-0.015, -0.132, 0.036],
      low: [-0.118, -0.156, 0.048],
      tip: [-0.21, -0.158, 0.058],
      rxBase: 0.026,
      ryBase: 0.015,
    },
    {
      base: [0.062, -0.088, -0.026],
      mid: [-0.015, -0.132, -0.036],
      low: [-0.118, -0.156, -0.048],
      tip: [-0.21, -0.158, -0.058],
      rxBase: 0.026,
      ryBase: 0.015,
    },
    {
      base: [0.056, -0.095, 0.0],
      mid: [-0.024, -0.138, 0.004],
      low: [-0.128, -0.162, -0.003],
      tip: [-0.222, -0.165, 0.0],
      rxBase: 0.028,
      ryBase: 0.016,
    },
    {
      base: [0.042, -0.056, 0.062],
      mid: [-0.028, -0.088, 0.086],
      low: [-0.112, -0.104, 0.104],
      tip: [-0.184, -0.098, 0.112],
      rxBase: 0.021,
      ryBase: 0.013,
    },
    {
      base: [0.042, -0.056, -0.062],
      mid: [-0.028, -0.088, -0.086],
      low: [-0.112, -0.104, -0.104],
      tip: [-0.184, -0.098, -0.112],
      rxBase: 0.021,
      ryBase: 0.013,
    },
    {
      base: [0.025, -0.088, 0.052],
      mid: [-0.052, -0.128, 0.072],
      low: [-0.134, -0.146, 0.082],
      tip: [-0.194, -0.148, 0.086],
      rxBase: 0.019,
      ryBase: 0.012,
    },
  ];
  for (const l of hairLocks) {
    const slices: TubeSlice[] = [
      { p: l.base, rx: l.rxBase, ry: l.ryBase, vUv: 0.012 },
      { p: l.mid, rx: l.rxBase * 0.92, ry: l.ryBase * 0.88, vUv: 0.025 },
      { p: l.low, rx: l.rxBase * 0.68, ry: l.ryBase * 0.65, vUv: 0.039 },
      { p: l.tip, rx: 0.003, ry: 0.003, vUv: 0.052 },
    ];
    appendSubmesh(head, buildSweptTube(slices, 7, 0.525, 0.635, true, true));
  }

  for (const [name, g] of partGeom.entries()) {
    if (name === "shead") continue;
    for (let i = 0; i < g.verts.length; i++) {
      let [x, y, z] = g.verts[i];

      if (name === "storso" || name === "smid") {
        y *= 1.06;
        z *= 1.05;
      }

      if ((name === "sfootl" || name === "sfootr") && y > 0.035) {
        const toeW = Math.min(1, (y - 0.035) / 0.11);
        z *= 1 + 0.14 * toeW;
        y *= 1 + 0.04 * toeW;
      }

      g.verts[i] = [x * BODY_LEN, y * BODY_GIRTH, z * BODY_GIRTH];
      if (g.norms[i]) {
        g.norms[i] = vNorm([
          g.norms[i][0] / BODY_LEN,
          g.norms[i][1] / BODY_GIRTH,
          g.norms[i][2] / BODY_GIRTH,
        ]);
      }
    }
  }

  const readFrames = () => {
    const out: { rot: number[]; pos: Vec3; parent: number }[] = [];
    for (let i = 0; i < nFrames; i++) {
      const off = 4 + i * 56;
      const rot: number[] = [];
      for (let r = 0; r < 9; r++) rot.push(fdv.getFloat32(off + r * 4, true));
      out.push({
        rot,
        pos: [
          fdv.getFloat32(off + 36, true),
          fdv.getFloat32(off + 40, true),
          fdv.getFloat32(off + 44, true),
        ],
        parent: fdv.getInt32(off + 48, true),
      });
    }
    return out;
  };

  const measureWorldZ = (): { minZ: number; maxZ: number } => {
    const frames = readFrames();
    const wt = (idx: number): { rot: number[]; pos: Vec3 } => {
      if (idx === -1) {
        return { rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pos: [0, 0, 0] };
      }
      const p = wt(frames[idx].parent);
      const f = frames[idx];
      const wp = mulMatVec(p.rot, f.pos);
      return { rot: mulMat(p.rot, f.rot), pos: vAdd(p.pos, wp) };
    };
    const atomics = clump.children!.filter((c) => c.type === 0x14);
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const a of atomics) {
      const adv = new DataView(
        a.children![0].data.buffer,
        a.children![0].data.byteOffset,
        a.children![0].data.byteLength,
      );
      const fi = adv.getUint32(0, true);
      const fname = frameNames[fi].toLowerCase();
      const g = partGeom.get(fname);
      if (!g) continue;
      const w = wt(fi);
      for (const lv of g.verts) {
        const wv = vAdd(mulMatVec(w.rot, lv), w.pos);
        if (wv[2] < minZ) minZ = wv[2];
        if (wv[2] > maxZ) maxZ = wv[2];
      }
    }
    return { minZ, maxZ };
  };

  const beforeDrop = measureWorldZ();
  const waistZOff = 4 + 1 * 56 + 44; // frame[1] Swaist pos.z
  const curWaistZ = fdv.getFloat32(waistZOff, true);
  fdv.setFloat32(waistZOff, curWaistZ + (-0.995 - beforeDrop.minZ), true);

  const afterDrop = measureWorldZ();
  const height = afterDrop.maxZ - afterDrop.minZ;
  if (
    Math.abs(afterDrop.minZ - -0.995) > 0.002 ||
    height > 1.48 ||
    height < 1.25
  ) {
    throw new Error(
      `Reinhardt world bounds verification failed: minZ=${afterDrop.minZ.toFixed(4)} maxZ=${afterDrop.maxZ.toFixed(4)} height=${height.toFixed(4)}`,
    );
  }
  return { minZ: afterDrop.minZ, maxZ: afterDrop.maxZ, height };
}

// =========================================================================
// Procedural Redcap Texture (data/models/src/gang05/chico.png, 256x256 RGBA)
// =========================================================================

function buildReinhardtChico256(vanillaChico: RgbaImg): RgbaImg {
  const img = upscaleBilinear(vanillaChico, 256, 256);

  // 1. Top-Left Quadrant [0..127, 0..127]: Faded, tattered charcoal Border coat (REMOVE yellow "D" crown)
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const sx = x < 64 && y < 60 ? 64 + x : x;
      const [r, g, b] = getPx(img, sx, y);
      const l = luma(r, g, b);
      const weave =
        0.92 +
        0.08 * Math.sin(x * 0.85) +
        0.06 * (hashNoise(x * 0.7, y * 0.7) - 0.5);
      const base = (0.38 + 0.92 * l) * weave;
      let cr = 52 * base;
      let cg = 47 * base;
      let cb = 44 * base;
      if ((y >= 54 && y <= 63) || y >= 116) {
        const dirt = 0.76 + 0.24 * hashNoise(x, y * 0.5);
        cr *= dirt;
        cg *= dirt * 0.94;
        cb *= dirt * 0.88;
      }
      setPx(img, x, y, cr, cg, cb);
    }
  }
  for (const by of [18, 30, 42]) {
    fillCircle(img, 63, by, 2.2, 88, 72, 54, 0.5);
    fillCircle(img, 63, by, 1.1, 134, 114, 86, 0.4);
  }

  // 2. Bottom-Left Quadrant [0..127, 128..255]: Rugged dark Border wool/leather trousers
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      const grain = 0.93 + 0.08 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
      const shade = (0.48 + 0.88 * l) * grain;
      let pr = 64 * shade;
      let pg = 54 * shade;
      let pb = 46 * shade;
      if (y > 232) {
        const m = ((y - 232) / 24) * 0.45 * hashNoise(x * 0.4, y * 0.4);
        pr = pr * (1 - m) + 46 * m;
        pg = pg * (1 - m) + 38 * m;
        pb = pb * (1 - m) + 28 * m;
      }
      setPx(img, x, y, pr, pg, pb);
    }
  }

  // 3. Top-Right Quadrant [128..255, 0..127]: Redcap face, ear, grisly whiskers & blood cap rim
  for (let y = 0; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      const inBandanaZone = y <= Math.max(24, 92 - (x - 128) * 0.72);
      const isBandanaRed = inBandanaZone && r > g * 1.75 && r > 90;
      const isWhitePaisley =
        inBandanaZone && r > 125 && g > 105 && b > 100 && Math.abs(g - b) < 28;

      if (isBandanaRed || isWhitePaisley) {
        const blotch =
          Math.sin(x * 0.14 + y * 0.12) +
          0.5 * Math.cos(x * 0.07 - y * 0.16) +
          0.35 * (hashNoise(Math.floor(x / 5), Math.floor(y / 5)) - 0.5);
        const darkBlood = blotch > 0.48 ? 0.56 : 0.94;
        setPx(img, x, y, 166 * darkBlood, 18 * darkBlood, 22 * darkBlood);
      } else {
        const crag = 0.95 + 0.06 * (hashNoise(x * 0.8, y * 0.8) - 0.5);
        const skin = (0.3 + 0.98 * Math.pow(l, 0.92)) * crag;
        setPx(img, x, y, 162 * skin, 152 * skin, 120 * skin);
      }
    }
  }

  // Remove vanilla gold earring on earlobe (~[162, 74]) and heal softly with goblin ear flesh
  fillCircle(img, 162, 74, 5.5, 114, 108, 84, 2.5);
  fillCircle(img, 162, 74, 2.5, 134, 126, 98, 1.5);

  // Battle scar across cheek (x=196..226, y=70..84)
  for (let k = 0; k <= 26; k++) {
    const t = k / 26;
    const sx = Math.round(196 + t * 28);
    const sy = Math.round(70 + t * 14 + Math.sin(t * 5) * 1.1);
    fillCircle(img, sx, sy, 1.0, 92, 56, 52, 0.5, 220);
    fillCircle(img, sx, sy + 1.4, 0.65, 178, 164, 138, 0.4, 130);
  }

  // Coarse grisly silver-grey sideburns & feathered chin stubble
  for (let y = 58; y <= 100; y++) {
    for (let x = 172; x <= 192; x++) {
      const d = Math.hypot((x - 182) / 9, (y - 78) / 21);
      if (d < 1.0 && hashNoise(x, y * 2) > 0.35) {
        const tone = 115 + 75 * hashNoise(x * 1.3, y);
        setPx(img, x, y, tone, tone, tone + 4, (1 - d) * 195);
      }
    }
  }
  for (let y = 104; y <= 124; y++) {
    for (let x = 230; x <= 255; x++) {
      const d = Math.hypot((x - 254) / 22, (y - 114) / 11);
      if (d < 1.0 && hashNoise(x * 1.4, y) > 0.4) {
        const tone = 124 + 65 * hashNoise(x, y * 1.7);
        setPx(img, x, y, tone, tone, tone + 5, (1 - d) * 175);
      }
    }
  }

  // Heavy furrowed grisly grey brow overhanging eyes (x=200..253, y=38..46)
  for (let x = 200; x <= 253; x++) {
    const t = (x - 200) / 53;
    const by = Math.round(44 - 5 * Math.sin(t * Math.PI) + 4 * t);
    const c = 86 + 44 * hashNoise(x, by);
    fillCircle(img, x, by, 3.0 - 0.8 * t, c, c, c + 4, 1.0, 235);
  }

  // Large glowing fiery-red eyes centered on Shead socket UV (x=215, y=59)
  for (let y = 46; y <= 72; y++) {
    for (let x = 197; x <= 236; x++) {
      const d = Math.hypot((x - 216) / 18, (y - 59) / 11);
      if (d < 1.05) {
        setPx(img, x, y, 22, 12, 10, (1 - d / 1.05) * 190);
      }
    }
  }
  fillCircle(img, 216, 59, 8.0, 195, 22, 10, 1.4);
  fillCircle(img, 216, 59, 6.0, 255, 58, 12, 1.0);
  fillCircle(img, 216, 59, 3.5, 255, 165, 36, 0.8);
  for (let dy = -3; dy <= 3; dy++) {
    fillCircle(img, 216, 59 + dy * 0.9, 1.35, 14, 6, 8, 0.4);
  }
  fillCircle(img, 218.5, 56.5, 1.3, 255, 245, 220, 0.4);

  // Razor-sharp toothy grin on mouth opening (x=226..255, y=94..106)
  for (let x = 226; x <= 255; x++) {
    const t = (x - 226) / 29;
    const my = Math.round(97 + 4 * Math.sin(t * Math.PI * 0.65));
    fillCircle(img, x, my, 4.2, 24, 10, 12, 0.7);
  }
  for (let fx = 230; fx <= 254; fx += 4) {
    const t = (fx - 226) / 29;
    const my = Math.round(97 + 4 * Math.sin(t * Math.PI * 0.65));
    fillCircle(img, fx, my - 1, 1.6, 236, 228, 198, 0.4);
    fillCircle(img, fx, my + 0.8, 0.9, 245, 240, 218, 0.35);
    if (fx + 2 <= 255) {
      fillCircle(img, fx + 2, my + 2.1, 1.3, 222, 214, 184, 0.35);
    }
  }

  // 4. Completely Free UV Island [128..166, 0..16]: Coarse grisly silver-grey hair locks
  for (let y = 0; y < 17; y++) {
    for (let x = 128; x < 167; x++) {
      const fine = Math.sin(x * 2.1 + Math.sin(y * 0.45) * 1.8);
      const streak =
        0.72 + 0.24 * fine + 0.16 * (hashNoise(x * 0.8, y * 0.4) - 0.5);
      const base = 148 * streak;
      setPx(img, x, y, base, base + 2, base + 7);
    }
  }

  // 5. Middle-Right Hand Square [128..191, 128..191]:
  // Top cuff [128..191, 128..157] in tattered Border coat; lower fingers [128..191, 158..191] sinewy + talon nails
  for (let y = 128; y < 158; y++) {
    for (let x = 128; x < 192; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      const isWrist = r > g * 1.28 && b < g * 0.95 && y >= 140;
      if (isWrist) {
        const s = 0.45 + 0.85 * l;
        setPx(img, x, y, 162 * s, 148 * s, 114 * s);
      } else {
        const s = 0.38 + 0.85 * l;
        setPx(img, x, y, 52 * s, 47 * s, 44 * s);
      }
    }
  }
  for (let y = 158; y < 192; y++) {
    for (let x = 128; x < 192; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      const skin = 0.42 + 0.92 * l;
      let fr = 156 * skin;
      let fg = 142 * skin;
      let fb = 110 * skin;
      if (y >= 164 && y <= 173) {
        fr *= 0.88;
        fg *= 0.86;
        fb *= 0.86;
      }
      // Sharp individual dark keratin talons over bright finger tips (skipping inter-finger shadow gaps)
      if (y >= 180 && l > 0.43) {
        const tipT = (y - 180) / 11;
        const talon = 1 - tipT * 0.78;
        const ridge = Math.min(1.18, 0.8 + (l - 0.43) * 1.4);
        fr = (20 + 52 * talon) * ridge;
        fg = (18 + 46 * talon) * ridge;
        fb = (22 + 44 * talon) * ridge;
      }
      setPx(img, x, y, fr, fg, fb);
    }
  }

  // 6. Lower-Middle Cap Tile [128..191, 192..255]: Crimson blood-soaked Redcap cloth (no paisley!)
  for (let y = 192; y < 256; y++) {
    for (let x = 128; x < 192; x++) {
      const weave =
        0.92 +
        0.08 * Math.sin(x * 0.9 + y * 0.5) +
        0.06 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
      const stainWave =
        Math.sin(x * 0.14 + y * 0.11) +
        0.65 * Math.cos(x * 0.08 - y * 0.17) +
        0.4 * (hashNoise(Math.floor(x / 4), Math.floor(y / 4)) - 0.5);
      const isClot = stainWave > 0.52;
      const r = (isClot ? 92 : 164) * weave;
      const g = (isClot ? 10 : 18) * weave;
      const b = (isClot ? 14 : 22) * weave;
      setPx(img, x, y, r, g, b);
    }
  }

  // 7. Right-Half Footwear [192..255, 128..255]: Heavy dark iron-shod / iron-tipped Border boots
  for (let y = 128; y < 256; y++) {
    for (let x = 192; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      if (y < 164) {
        const cyl = 0.65 + 0.45 * Math.sin(((x - 192) / 63) * Math.PI);
        const hammer =
          0.88 + 0.22 * (hashNoise(Math.floor(x / 2), Math.floor(y / 2)) - 0.5);
        const steel = (0.48 + 0.72 * l) * cyl * hammer;
        setPx(img, x, y, 108 * steel, 114 * steel, 124 * steel);
      } else {
        const scuffed = 0.92 + 0.14 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
        const shade = (0.38 + 0.62 * l) * scuffed;
        let br = 68 * shade;
        let bg = 52 * shade;
        let bb = 42 * shade;
        if (x >= 246 || y >= 244) {
          br = 84 * (0.62 + 0.48 * l);
          bg = 88 * (0.62 + 0.48 * l);
          bb = 96 * (0.62 + 0.48 * l);
        }
        setPx(img, x, y, br, bg, bb);
      }
    }
  }
  for (const rx of [200, 210, 221, 232, 242]) {
    fillCircle(img, rx, 160, 2.0, 42, 44, 48, 0.5);
    fillCircle(img, rx, 159.5, 1.2, 172, 180, 194, 0.4);
  }

  return img;
}

// =========================================================================
// Main Exporter
// =========================================================================

export async function buildReinhardtSkin(
  repoDir: string,
): Promise<{ dffBytes: number; minZ: number; height: number }> {
  let gta3Dir = Deno.env.get("GTA3") ?? "";
  if (!gta3Dir) {
    const envText = await Deno.readTextFile(join(repoDir, ".env"));
    const m = envText.match(/^GTA3=(.+)$/m);
    if (!m) throw new Error("GTA3 missing from .env");
    gta3Dir = m[1].trim().replace(/^["']|["']$/g, "");
  } else {
    gta3Dir = gta3Dir.trim().replace(/^["']|["']$/g, "");
  }

  const vanillaDff = await readGta3ImgEntry(gta3Dir, "gang05.dff");
  const vanillaTxd = decodeTxdTextures(
    await readGta3ImgEntry(gta3Dir, "gang05.txd"),
  );
  const chicoSrc = vanillaTxd.get("chico")!;

  const parsed = parseRwChunk(vanillaDff);
  const frameList = parsed.chunk.children!.find((c) => c.type === 0x0e)!;
  const geomList = parsed.chunk.children!.find((c) => c.type === 0x1a)!;
  const atomics = parsed.chunk.children!.filter((c) => c.type === 0x14);

  const frameNames: string[] = [];
  for (const ch of frameList.children!) {
    if (ch.type === 0x03) {
      const nm = ch.children?.find((c) => c.type === 0x0253f2fe);
      frameNames.push(nm ? dec.decode(nm.data).replace(/\0/g, "") : "");
    }
  }

  const parsedGeoms = geomList
    .children!.filter((c) => c.type === 0x0f)
    .map((g) => parseGeom(g));
  const partGeom = new Map<string, ParsedGeom>();
  for (const a of atomics) {
    const st = a.children!.find((c) => c.type === 0x01)!;
    const adv = new DataView(
      st.data.buffer,
      st.data.byteOffset,
      st.data.byteLength,
    );
    partGeom.set(
      frameNames[adv.getUint32(0, true)].toLowerCase(),
      parsedGeoms[adv.getUint32(4, true)],
    );
  }

  const { minZ, height } = buildReinhardtGeometry(
    parsed.chunk,
    frameNames,
    partGeom,
  );
  for (const g of partGeom.values()) {
    writeGeom(g);
  }

  const gang05Dff = serializeRwChunk(parsed.chunk);
  parseRwChunk(gang05Dff); // Validate chunk tree round-trip

  const chicoImg = buildReinhardtChico256(chicoSrc);

  await ensureDir(join(repoDir, "data", "models", "gta3.img"));
  await ensureDir(join(repoDir, "data", "models", "src", "gang05"));
  await Deno.writeFile(
    join(repoDir, "data", "models", "gta3.img", "gang05.dff"),
    gang05Dff,
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "gang05", "chico.png"),
    await encodePngRgba(256, 256, chicoImg.data),
  );

  return { dffBytes: gang05Dff.length, minZ, height };
}

if (import.meta.main) {
  const { dffBytes, minZ, height } = await buildReinhardtSkin(Deno.cwd());
  console.log(
    `Built Reinhardt: gang05.dff (${dffBytes}B, height=${height.toFixed(3)}m, minZ=${minZ.toFixed(4)}m), chico.png`,
  );
}
