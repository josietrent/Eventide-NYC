/**
 * ped-skin-utils.ts
 *
 * Shared RenderWare DFF/TXD parsing, geometry sculpting, skeleton scaling,
 * bilinear upscaling, and 256x256 RGBA texture-painting helpers for
 * Eventide III custom pedestrian models.
 */

import { join } from "@std/path";
import { parseRwChunk } from "./build-hortic-skin.ts";

const dec = new TextDecoder("latin1");

export interface RwChunk {
  type: number;
  version: number;
  data: Uint8Array;
  children?: RwChunk[];
}

export interface RgbaImg {
  w: number;
  h: number;
  data: Uint8Array;
}

export type Vec3 = [number, number, number];

export interface ParsedGeom {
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

export interface TubeSlice {
  p: Vec3;
  rx: number;
  ry?: number;
  vUv: number;
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function serializeRwChunk(chunk: RwChunk): Uint8Array {
  const payload = chunk.children
    ? concatBytes(chunk.children.map((c) => serializeRwChunk(c)))
    : chunk.data;
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, chunk.type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, chunk.version >>> 0, true);
  return concatBytes([hdr, payload]);
}

export async function resolveGta3Dir(cwd: string): Promise<string> {
  const fromEnv = Deno.env.get("GTA3");
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.trim().replace(/^"|"$/g, "");
  }
  const envText = await Deno.readTextFile(join(cwd, ".env"));
  const m = envText.match(/GTA3=(.+)/);
  if (!m) throw new Error("GTA3 path not found in .env or environment");
  return m[1].trim().replace(/^"|"$/g, "");
}

export async function readGta3ImgEntry(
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

export function decodeTxdTextures(txdBuf: Uint8Array): Map<string, RgbaImg> {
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
          const idx = txdBuf[q + i] * 4;
          rgba[i * 4 + 0] = pal[idx + 0];
          rgba[i * 4 + 1] = pal[idx + 1];
          rgba[i * 4 + 2] = pal[idx + 2];
          rgba[i * 4 + 3] = hasAlpha ? pal[idx + 3] : 255;
        }
      } else {
        const bytesPerPx = Math.max(2, bpp >> 3);
        q += 4;
        for (let i = 0; i < w * h; i++) {
          const off = q + i * bytesPerPx;
          rgba[i * 4 + 0] = txdBuf[off + 2];
          rgba[i * 4 + 1] = txdBuf[off + 1];
          rgba[i * 4 + 2] = txdBuf[off + 0];
          rgba[i * 4 + 3] = bytesPerPx === 4 && hasAlpha ? txdBuf[off + 3] : 255;
        }
      }
      out.set(name, { w, h, data: rgba });
    }
    p += 12 + s;
  }
  return out;
}

export function upscaleBilinear(
  src: RgbaImg,
  dstW: number,
  dstH: number,
): RgbaImg {
  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const sy = ((y + 0.5) * src.h) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(src.h - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(src.h - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < dstW; x++) {
      const sx = ((x + 0.5) * src.w) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(src.w - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(src.w - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const dstIdx = (y * dstW + x) * 4;
      for (let c = 0; c < 4; c++) {
        const c00 = src.data[(y0 * src.w + x0) * 4 + c];
        const c10 = src.data[(y0 * src.w + x1) * 4 + c];
        const c01 = src.data[(y1 * src.w + x0) * 4 + c];
        const c11 = src.data[(y1 * src.w + x1) * 4 + c];
        const v0 = c00 * (1 - fx) + c10 * fx;
        const v1 = c01 * (1 - fx) + c11 * fx;
        out[dstIdx + c] = Math.round(v0 * (1 - fy) + v1 * fy);
      }
    }
  }
  return { w: dstW, h: dstH, data: out };
}

export function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

export function setPx(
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
  const idx = (iy * img.w + ix) * 4;
  if (a >= 255) {
    img.data[idx] = clamp255(r);
    img.data[idx + 1] = clamp255(g);
    img.data[idx + 2] = clamp255(b);
    img.data[idx + 3] = 255;
  } else if (a > 0) {
    const t = a / 255;
    img.data[idx] = clamp255(img.data[idx] * (1 - t) + r * t);
    img.data[idx + 1] = clamp255(img.data[idx + 1] * (1 - t) + g * t);
    img.data[idx + 2] = clamp255(img.data[idx + 2] * (1 - t) + b * t);
    img.data[idx + 3] = 255;
  }
}

export function getPx(img: RgbaImg, x: number, y: number): [number, number, number] {
  const ix = Math.max(0, Math.min(img.w - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(img.h - 1, Math.round(y)));
  const idx = (iy * img.w + ix) * 4;
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2]];
}

export function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function hashNoise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

export function fillCircle(
  img: RgbaImg,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  feather = 1.0,
  alpha = 255,
) {
  const x0 = Math.floor(cx - radius - feather);
  const x1 = Math.ceil(cx + radius + feather);
  const y0 = Math.floor(cy - radius - feather);
  const y1 = Math.ceil(cy + radius + feather);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= radius + feather) {
        const cov =
          d <= radius - feather
            ? 1
            : Math.max(
                0,
                Math.min(1, (radius + feather - d) / Math.max(0.01, 2 * feather)),
              );
        setPx(img, x, y, r, g, b, alpha * cov);
      }
    }
  }
}

export function fillEllipse(
  img: RgbaImg,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  r: number,
  g: number,
  b: number,
  feather = 1.0,
  alpha = 255,
) {
  const x0 = Math.floor(cx - rx - feather);
  const x1 = Math.ceil(cx + rx + feather);
  const y0 = Math.floor(cy - ry - feather);
  const y1 = Math.ceil(cy + ry + feather);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot((x - cx) / Math.max(0.1, rx), (y - cy) / Math.max(0.1, ry));
      if (d <= 1.0 + feather / Math.min(rx, ry)) {
        const cov =
          d <= 1.0
            ? 1
            : Math.max(
                0,
                Math.min(1, 1 - (d - 1.0) / Math.max(0.01, feather / Math.min(rx, ry))),
              );
        setPx(img, x, y, r, g, b, alpha * cov);
      }
    }
  }
}

export function drawGlowingEye(
  img: RgbaImg,
  cx: number,
  cy: number,
  outerRgb: [number, number, number],
  coreRgb: [number, number, number],
  radius = 6.0,
  slitPupil = false,
) {
  // Subtle dark socket
  fillEllipse(img, cx, cy, radius * 1.9, radius * 1.25, 16, 12, 16, 2.0, 175);
  // Outer glow & iris
  fillCircle(img, cx, cy, radius, outerRgb[0], outerRgb[1], outerRgb[2], 1.4, 240);
  fillCircle(img, cx, cy, radius * 0.65, coreRgb[0], coreRgb[1], coreRgb[2], 0.9, 255);
  if (slitPupil) {
    for (let dy = -radius * 0.55; dy <= radius * 0.55; dy += 0.9) {
      fillCircle(img, cx, cy + dy, 1.05, 12, 8, 12, 0.35, 255);
    }
  } else {
    fillCircle(img, cx, cy, radius * 0.28, 14, 10, 14, 0.4, 255);
  }
  // Crisp specular catchlight
  fillCircle(img, cx + radius * 0.3, cy - radius * 0.3, 1.15, 255, 250, 240, 0.4, 255);
}

export function vSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function vAdd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function vScale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function vDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function vCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
export function vNorm(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}

export function mulMatVec(m: number[], v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}

export function mulMat(a: number[], b: number[]): number[] {
  const out = new Array(9).fill(0);
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      out[col * 3 + row] =
        a[row] * b[col * 3] +
        a[3 + row] * b[col * 3 + 1] +
        a[6 + row] * b[col * 3 + 2];
    }
  }
  return out;
}

export function parseGeom(geomChunk: RwChunk): ParsedGeom {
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

export function appendSubmesh(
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

export function writeGeom(pg: ParsedGeom) {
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
      const [u, v] = pg.uvs[i];
      dv.setFloat32(q, u, true);
      dv.setFloat32(q + 4, v, true);
      q += 8;
    }
  }
  for (let i = 0; i < pg.nTri; i++) {
    const [b, a, m, c] = pg.tris[i];
    dv.setUint16(q, b, true);
    dv.setUint16(q + 2, a, true);
    dv.setUint16(q + 4, m, true);
    dv.setUint16(q + 6, c, true);
    q += 8;
  }
  dv.setFloat32(q, cx, true);
  dv.setFloat32(q + 4, cy, true);
  dv.setFloat32(q + 8, cz, true);
  dv.setFloat32(q + 12, maxR, true);
  dv.setUint32(q + 16, pg.hasPos, true);
  dv.setUint32(q + 20, pg.hasNorm, true);
  q += 24;
  if (pg.hasPos) {
    for (let i = 0; i < pg.nVert; i++) {
      const [x, y, z] = pg.verts[i];
      dv.setFloat32(q, x, true);
      dv.setFloat32(q + 4, y, true);
      dv.setFloat32(q + 8, z, true);
      q += 12;
    }
  }
  if (pg.hasNorm) {
    for (let i = 0; i < pg.nVert; i++) {
      const [nx, ny, nz] = pg.norms[i];
      dv.setFloat32(q, nx, true);
      dv.setFloat32(q + 4, ny, true);
      dv.setFloat32(q + 8, nz, true);
      q += 12;
    }
  }
  pg.structChunk.data = out;

  const extChunk = pg.geomChunk.children!.find((c) => c.type === 0x03);
  const bmChunk = extChunk?.children?.find((c) => c.type === 0x50e);
  if (bmChunk && pg.bmIndices.length > 0) {
    const bm = new Uint8Array(20 + pg.bmIndices.length * 4);
    const bdv = new DataView(bm.buffer);
    bdv.setUint32(0, 0, true);
    bdv.setUint32(4, 1, true);
    bdv.setUint32(8, pg.bmIndices.length >>> 0, true);
    bdv.setUint32(12, pg.bmIndices.length >>> 0, true);
    bdv.setUint32(16, 0, true);
    for (let i = 0; i < pg.bmIndices.length; i++) {
      bdv.setUint32(20 + i * 4, pg.bmIndices[i] >>> 0, true);
    }
    bmChunk.data = bm;
  }
}

export function buildSweptTube(
  slices: TubeSlice[],
  segs: number,
  uMin: number,
  uMax: number,
  capStart = true,
  capEnd = true,
) {
  const verts: Vec3[] = [];
  const norms: Vec3[] = [];
  const uvs: [number, number][] = [];
  const tris: [number, number, number][] = [];
  const ring = segs + 1;

  let prevRef: Vec3 = [0, 1, 0];
  for (let i = 0; i < slices.length; i++) {
    const p = slices[i].p;
    const tang = vNorm(
      i === 0
        ? vSub(slices[1].p, p)
        : i === slices.length - 1
          ? vSub(p, slices[i - 1].p)
          : vSub(slices[i + 1].p, slices[i - 1].p),
    );
    let side = vCross(tang, prevRef);
    if (Math.hypot(side[0], side[1], side[2]) < 1e-4) {
      side = vCross(tang, [0, 0, 1]);
    }
    side = vNorm(side);
    const up = vNorm(vCross(side, tang));
    prevRef = up;

    const rx = slices[i].rx;
    const ry = slices[i].ry ?? rx;
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const offset = vAdd(vScale(side, ca * rx), vScale(up, sa * ry));
      verts.push(vAdd(p, offset));
      norms.push(vNorm(vAdd(vScale(side, ca), vScale(up, sa))));
      uvs.push([uMin + (j / segs) * (uMax - uMin), slices[i].vUv]);
    }
  }

  for (let i = 0; i < slices.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * ring + j;
      const b = a + 1;
      const c = (i + 1) * ring + j;
      const d = c + 1;
      tris.push([a, c, b], [b, c, d]);
    }
  }

  if (capStart) {
    const cIdx = verts.length;
    const t0 = vNorm(vSub(slices[0].p, slices[1].p));
    verts.push(slices[0].p);
    norms.push(t0);
    uvs.push([(uMin + uMax) * 0.5, slices[0].vUv]);
    for (let j = 0; j < segs; j++) {
      tris.push([cIdx, j, j + 1]);
    }
  }

  if (capEnd) {
    const last = slices.length - 1;
    const cIdx = verts.length;
    const t1 = vNorm(vSub(slices[last].p, slices[last - 1].p));
    verts.push(slices[last].p);
    norms.push(t1);
    uvs.push([(uMin + uMax) * 0.5, slices[last].vUv]);
    const base = last * ring;
    for (let j = 0; j < segs; j++) {
      tris.push([cIdx, base + j + 1, base + j]);
    }
  }

  return { verts, norms, uvs, tris };
}

export function parsePedDff(dffBytes: Uint8Array): {
  clump: RwChunk;
  frameNames: string[];
  partGeom: Map<string, ParsedGeom>;
} {
  const { chunk: clump } = parseRwChunk(dffBytes, 0);
  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const frameNames: string[] = [];
  for (const child of frameList.children!) {
    if (child.type === 0x03) {
      const nameChunk = child.children?.find((c) => c.type === 0x0253f2fe);
      const raw = nameChunk
        ? dec.decode(nameChunk.data).replace(/\0.*/, "").toLowerCase()
        : "";
      frameNames.push(raw);
    }
  }
  const geomList = clump.children!.find((c) => c.type === 0x1a)!;
  const geomChunks = geomList.children!.filter((c) => c.type === 0x0f);
  const atomics = clump.children!.filter((c) => c.type === 0x14);
  const partGeom = new Map<string, ParsedGeom>();
  for (const atom of atomics) {
    const s = atom.children![0].data;
    const dv = new DataView(s.buffer, s.byteOffset, s.byteLength);
    const frameIdx = dv.getUint32(0, true);
    const geomIdx = dv.getUint32(4, true);
    const name = frameNames[frameIdx] || `frame_${frameIdx}`;
    partGeom.set(name, parseGeom(geomChunks[geomIdx]));
  }
  return { clump, frameNames, partGeom };
}

export function finalizePedDff(
  clump: RwChunk,
  partGeom: Map<string, ParsedGeom>,
): Uint8Array {
  for (const pg of partGeom.values()) {
    writeGeom(pg);
  }
  return serializeRwChunk(clump);
}

/**
 * Scales a vanilla ped's bone offsets & vertex coordinates uniformly or
 * non-uniformly (length vs girth, plus optional head scale), keeping feet
 * grounded at the original ped root Z (~ -1.0m).
 */
export function scaleVanillaPed(
  clump: RwChunk,
  partGeom: Map<string, ParsedGeom>,
  bodyLen: number,
  bodyGirth: number,
  headScale: number,
) {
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
    const px = fdv.getFloat32(posOff, true) * bodyLen;
    const py = fdv.getFloat32(posOff + 4, true) * bodyGirth;
    const pz = fdv.getFloat32(posOff + 8, true) * bodyGirth;
    fdv.setFloat32(posOff, px, true);
    fdv.setFloat32(posOff + 4, py, true);
    fdv.setFloat32(posOff + 8, pz, true);
  }

  for (const [name, g] of partGeom.entries()) {
    const sx = name === "shead" ? headScale : bodyLen;
    const syz = name === "shead" ? headScale : bodyGirth;
    for (let i = 0; i < g.verts.length; i++) {
      const [x, y, z] = g.verts[i];
      g.verts[i] = [x * sx, y * syz, z * syz];
      if (g.norms[i]) {
        g.norms[i] = vNorm([
          g.norms[i][0] / sx,
          g.norms[i][1] / syz,
          g.norms[i][2] / syz,
        ]);
      }
    }
  }

  // Ground foot soles at ~ -1.000m in ped root space
  const fl = clump.children!.find((c) => c.type === 0x0e)!;
  const fls = fl.children![0];
  const rdv = new DataView(fls.data.buffer, fls.data.byteOffset, fls.data.byteLength);
  const parents: number[] = [];
  const localPos: Vec3[] = [];
  const localRot: number[][] = [];
  for (let i = 0; i < nFrames; i++) {
    const base = 4 + i * 56;
    const rot: number[] = [];
    for (let j = 0; j < 9; j++) rot.push(rdv.getFloat32(base + j * 4, true));
    localRot.push(rot);
    localPos.push([
      rdv.getFloat32(base + 36, true),
      rdv.getFloat32(base + 40, true),
      rdv.getFloat32(base + 44, true),
    ]);
    parents.push(rdv.getInt32(base + 48, true));
  }
  const worldPos: Vec3[] = new Array(nFrames);
  const worldRot: number[][] = new Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    const p = parents[i];
    if (p < 0) {
      worldPos[i] = localPos[i];
      worldRot[i] = localRot[i];
    } else {
      worldRot[i] = mulMat(worldRot[p], localRot[i]);
      worldPos[i] = vAdd(worldPos[p], mulMatVec(worldRot[p], localPos[i]));
    }
  }
  const frameNames: string[] = [];
  for (const child of fl.children!) {
    if (child.type === 0x03) {
      const nc = child.children?.find((c) => c.type === 0x0253f2fe);
      frameNames.push(nc ? dec.decode(nc.data).replace(/\0.*/, "").toLowerCase() : "");
    }
  }
  const atomics = clump.children!.filter((c) => c.type === 0x14);
  let minZ = Infinity;
  for (const atom of atomics) {
    const s = atom.children![0].data;
    const adv = new DataView(s.buffer, s.byteOffset, s.byteLength);
    const fi = adv.getUint32(0, true);
    const pg = partGeom.get(frameNames[fi]);
    if (!pg) continue;
    for (const v of pg.verts) {
      const wp = vAdd(worldPos[fi], mulMatVec(worldRot[fi], v));
      if (wp[2] < minZ) minZ = wp[2];
    }
  }
  if (Number.isFinite(minZ)) {
    const zShift = -1.0 - minZ;
    // Frame 1 (Swaist) sits directly under player (Frame 0)
    const f1Off = 4 + 1 * 56 + 36;
    rdv.setFloat32(f1Off + 8, rdv.getFloat32(f1Off + 8, true) + zShift, true);
  }
}

/**
 * Appends sculpted 3D pointed ears to `Shead` using skin-tone UVs sampled
 * from the face/cheek region of the ped's own `Shead` geometry.
 */
export function appendPointedEarsToShead(
  head: ParsedGeom,
  opts: {
    outward?: number;
    upward?: number;
    backward?: number;
    baseHalfH?: number;
    baseDepth?: number;
    earX?: number;
    earY?: number;
    uvSample?: [number, number];
  } = {},
) {
  let maxAbsZ = 0;
  for (const [, , z] of head.verts) {
    if (Math.abs(z) > maxAbsZ) maxAbsZ = Math.abs(z);
  }
  const halfW = Math.min(0.088, Math.max(0.062, maxAbsZ * 0.92));

  // Sample a skin-tone UV from Shead vertices near the cheek/temple
  let skinUv: [number, number] = opts.uvSample ?? [0.76, 0.25];
  if (!opts.uvSample) {
    let bestScore = Infinity;
    for (let i = 0; i < head.verts.length; i++) {
      const [vx, vy, vz] = head.verts[i];
      const d = Math.hypot(vx - 0.05, vy - 0.02) + Math.abs(Math.abs(vz) - 0.055);
      if (d < bestScore && head.uvs[i]) {
        bestScore = d;
        skinUv = head.uvs[i];
      }
    }
  }

  const earX = opts.earX ?? 0.062;
  const earY = opts.earY ?? -0.012;
  const outward = opts.outward ?? 0.044;
  const upward = opts.upward ?? 0.052;
  const backward = opts.backward ?? 0.046;
  const baseHalfH = opts.baseHalfH ?? 0.018;
  const baseDepth = opts.baseDepth ?? 0.024;

  const addVerts: Vec3[] = [];
  const addNorms: Vec3[] = [];
  const addUvs: [number, number][] = [];
  const addTris: [number, number, number][] = [];

  for (const side of [1, -1]) {
    const z0 = side * (halfW - 0.004);
    const tipZ = side * (halfW + outward);
    const pTop: Vec3 = [earX + baseHalfH, earY, z0];
    const pBot: Vec3 = [earX - baseHalfH, earY - 0.005, z0];
    const pFront: Vec3 = [earX - 0.002, earY + baseDepth, z0];
    const pTip: Vec3 = [earX + upward, earY - backward, tipZ];

    const faces: [Vec3, Vec3, Vec3][] =
      side > 0
        ? [
            [pTop, pTip, pFront],
            [pFront, pTip, pBot],
            [pBot, pTip, pTop],
            [pTop, pFront, pBot],
          ]
        : [
            [pTop, pFront, pTip],
            [pFront, pBot, pTip],
            [pBot, pTop, pTip],
            [pTop, pBot, pFront],
          ];

    for (const [a, b, c] of faces) {
      const n = vNorm(vCross(vSub(b, a), vSub(c, a)));
      const base = addVerts.length;
      addVerts.push(a, b, c);
      addNorms.push(n, n, n);
      addUvs.push(skinUv, skinUv, skinUv);
      addTris.push([base, base + 1, base + 2]);
    }
  }

  appendSubmesh(head, {
    verts: addVerts,
    norms: addNorms,
    uvs: addUvs,
    tris: addTris,
  });
}

/**
 * Replaces the texture name inside all Material -> Texture chunks of a DFF
 * (for example when using `b_man1.dff` as `male03.dff` with a custom TXD).
 */
export function setDffTextureName(clump: RwChunk, newTexName: string) {
  const enc = new TextEncoder();
  const raw = enc.encode(newTexName);
  const withNull = new Uint8Array(raw.length + 1);
  withNull.set(raw, 0);
  const padLen = (4 - (withNull.length % 4)) % 4;
  const padded = new Uint8Array(withNull.length + padLen);
  padded.set(withNull, 0);

  const geomList = clump.children!.find((c) => c.type === 0x1a)!;
  for (const geom of geomList.children!) {
    if (geom.type !== 0x0f) continue;
    const matList = geom.children?.find((c) => c.type === 0x08);
    if (!matList) continue;
    for (const mat of matList.children ?? []) {
      if (mat.type !== 0x07) continue;
      const tex = mat.children?.find((c) => c.type === 0x06);
      if (!tex?.children) continue;
      const strChunks = tex.children.filter((c) => c.type === 0x02);
      if (strChunks.length > 0) {
        strChunks[0].data = padded;
      }
    }
  }
}
