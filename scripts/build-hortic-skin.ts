/**
 * build-hortic-skin.ts
 *
 * Generates the custom Hortic skin (`ray.dff` + `data/models/src/ray/{ray128,ray256}.png`)
 * from vanilla `ray.dff` / `ray.txd` in `$GTA3/models/gta3.img`:
 *   - Scaled to ~4 ft (1.28 m total with horns; shoe soles grounded at Z = -1.000 m)
 *   - Sculpted pointed imp ears & sleek cranium silhouette
 *   - Twin curved 1940s cartoon devil horns on `Shead`
 *   - Whip-like curved devil tail with 3D diamond spade on `Swaist`
 *   - 3D miniature devil pitchfork held in `SRhand`
 *   - 256x256 RGBA 1940s shoulder-devil textures (`ray128.png` + `ray256.png`)
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba } from "./build-menu-txd.ts";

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

const CONTAINER_TYPES = new Set([
  0x10, 0x0e, 0x1a, 0x0f, 0x08, 0x07, 0x06, 0x14, 0x03,
]);

export function parseRwChunk(
  buf: Uint8Array,
  offset = 0,
): { chunk: RwChunk; next: number } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const type = dv.getUint32(offset, true);
  const size = dv.getUint32(offset + 4, true);
  const version = dv.getUint32(offset + 8, true);
  const start = offset + 12;
  const end = start + size;
  if (end > buf.length) {
    throw new Error(
      `Chunk 0x${type.toString(16)} overflows buffer at ${offset}`,
    );
  }
  const raw = buf.subarray(start, end);
  if (CONTAINER_TYPES.has(type)) {
    const children: RwChunk[] = [];
    let p = start;
    while (p + 12 <= end) {
      const sub = parseRwChunk(buf, p);
      children.push(sub.chunk);
      p = sub.next;
    }
    if (p === end) {
      return { chunk: { type, version, data: raw, children }, next: end };
    }
  }
  return { chunk: { type, version, data: new Uint8Array(raw) }, next: end };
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

function makeImg(w: number, h: number): RgbaImg {
  return { w, h, data: new Uint8Array(w * h * 4) };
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
// Procedural Swept 3D Mesh Builders & Hortic Mesh Sculpting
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

function frontBackU(y: number, z: number, uMin: number, uMax: number): number {
  const t = 0.5 + 0.5 * (Math.atan2(y, Math.abs(z) + 0.001) / (Math.PI / 2));
  return uMin + t * (uMax - uMin);
}

function buildHorticGeometry(
  clump: RwChunk,
  partGeom: Map<string, ParsedGeom>,
) {
  const BODY_SCALE = 0.64;
  const HEAD_SCALE = 0.8;
  const WAIST_DROP = 0.954 * (1 - BODY_SCALE);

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
    const px = fdv.getFloat32(posOff, true) * BODY_SCALE;
    const py = fdv.getFloat32(posOff + 4, true) * BODY_SCALE;
    const pz = fdv.getFloat32(posOff + 8, true) * BODY_SCALE;
    const xAdj = i <= 4 ? px - WAIST_DROP : px;
    fdv.setFloat32(posOff, xAdj, true);
    fdv.setFloat32(posOff + 4, py, true);
    fdv.setFloat32(posOff + 8, pz, true);
  }

  // Shead: smooth round dome + pointed imp ears + twin sweeping 1940s devil horns
  const head = partGeom.get("shead")!;
  for (let i = 0; i < head.verts.length; i++) {
    let [x, y, z] = head.verts[i];
    const [uRaw, vRaw] = head.uvs[i];
    const u = ((uRaw % 1) + 1) % 1;
    const v = ((vRaw % 1) + 1) % 1;

    if (x > 0.158) {
      x = 0.158 + (x - 0.158) * 0.28;
    }

    const isEarUv = u >= 0.13 && u <= 0.42 && v >= 0.25 && v <= 0.64;
    if (isEarUv && Math.abs(z) > 0.063) {
      const side = z >= 0 ? 1 : -1;
      const latW = Math.max(0, Math.min(1, (Math.abs(z) - 0.064) / 0.014));
      const upW = Math.max(0, Math.min(1, (x - 0.042) / 0.045));
      const tipW = latW * (0.35 + 0.65 * upW);
      x += 0.038 * tipW;
      y -= 0.028 * tipW;
      z += side * 0.026 * tipW;
    }

    head.verts[i] = [x * HEAD_SCALE, y * HEAD_SCALE, z * HEAD_SCALE];
  }

  for (const side of [-1, 1]) {
    const hornSlices: TubeSlice[] = [];
    const steps = 10;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const hx = 0.112 + 0.118 * Math.pow(t, 0.9);
      const hy = 0.044 + 0.026 * Math.sin(t * Math.PI * 0.78) - 0.038 * t * t;
      const hz =
        side * (0.03 + 0.038 * Math.sin(t * Math.PI * 0.7) - 0.008 * t * t);
      const r = 0.022 * Math.pow(1 - t * 0.92, 0.85) + (t === 1 ? 0.001 : 0);
      hornSlices.push({ p: [hx, hy, hz], rx: r, vUv: 0.77 + t * 0.21 });
    }
    appendSubmesh(head, buildSweptTube(hornSlices, 10, 0.28, 0.46, true, true));
  }

  for (const [name, g] of partGeom.entries()) {
    if (name === "shead") continue;
    for (let i = 0; i < g.verts.length; i++) {
      const [x, y, z] = g.verts[i];
      g.verts[i] = [
        x * BODY_SCALE - (name === "swaist" ? WAIST_DROP : 0),
        y * BODY_SCALE,
        z * BODY_SCALE,
      ];
    }
  }

  // Remap all ray256 body UVs into 4 non-overlapping quadrants
  const torso = partGeom.get("storso")!;
  for (let i = 0; i < torso.verts.length; i++) {
    const [x, y, z] = torso.verts[i];
    if (x > 0.162) {
      const tx = Math.max(0, Math.min(1, (x - 0.162) / 0.055));
      torso.uvs[i] = [frontBackU(y, z, 0.54, 0.7), 0.7 - tx * 0.16];
    } else {
      const tx = Math.max(0, Math.min(1, (0.162 - x) / 0.26));
      torso.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.03 + tx * 0.44];
    }
  }
  const mid = partGeom.get("smid")!;
  for (let i = 0; i < mid.verts.length; i++) {
    const [x, y, z] = mid.verts[i];
    const tx = Math.max(0, Math.min(1, (0.14 - x) / 0.16));
    mid.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.36 + tx * 0.11];
  }
  for (const armName of ["supperarml", "supperarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.03) / 0.25));
      arm.uvs[i] = [frontBackU(y, z, 0.02, 0.48), 0.03 + tx * 0.26];
    }
  }
  for (const armName of ["slowerarml", "slowerarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.04) / 0.23));
      arm.uvs[i] = [frontBackU(y, z, 0.54, 0.76), 0.76 + tx * 0.2];
    }
  }
  for (const handName of ["slhand", "srhand"]) {
    const hand = partGeom.get(handName)!;
    for (let i = 0; i < hand.verts.length; i++) {
      const [x, y, z] = hand.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.01) / 0.11));
      hand.uvs[i] = [frontBackU(y, z, 0.78, 0.96), 0.76 + tx * 0.2];
    }
  }
  const waist = partGeom.get("swaist")!;
  for (let i = 0; i < waist.verts.length; i++) {
    const [x, y, z] = waist.verts[i];
    const tx = Math.max(0, Math.min(1, (-0.17 - x) / 0.22));
    waist.uvs[i] = [frontBackU(y, z, 0.53, 0.96), 0.02 + tx * 0.12];
  }
  for (const legName of ["supperlegl", "supperlegr"]) {
    const leg = partGeom.get(legName)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [x, y, z] = leg.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.06) / 0.38));
      leg.uvs[i] = [frontBackU(y, z, 0.53, 0.96), 0.14 + tx * 0.18];
    }
  }
  for (const legName of ["slowerlegl", "slowerlegr"]) {
    const leg = partGeom.get(legName)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [x, y, z] = leg.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.04) / 0.36));
      leg.uvs[i] = [frontBackU(y, z, 0.53, 0.96), 0.32 + tx * 0.15];
    }
  }
  for (const footName of ["sfootl", "sfootr"]) {
    const foot = partGeom.get(footName)!;
    for (let i = 0; i < foot.verts.length; i++) {
      const [x, y, z] = foot.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.01) / 0.1));
      foot.uvs[i] = [frontBackU(y, z, 0.04, 0.22), 0.54 + tx * 0.4];
    }
  }

  // Devil tail + spade tip on Swaist
  const tailSlices: TubeSlice[] = [];
  const tSteps = 12;
  for (let k = 0; k <= tSteps; k++) {
    const t = k / tSteps;
    const tx = -0.305 - 0.04 * Math.sin(t * Math.PI * 0.9) + 0.16 * t * t;
    const ty = -0.092 - 0.24 * Math.sin(t * Math.PI * 0.55) - 0.06 * t;
    const tz = -0.065 * Math.sin(t * Math.PI * 0.85);
    const r = 0.011 * (1 - 0.48 * t);
    tailSlices.push({ p: [tx, ty, tz], rx: r, vUv: 0.54 + t * 0.14 });
  }
  appendSubmesh(waist, buildSweptTube(tailSlices, 8, 0.27, 0.46, true, false));

  const tailEnd = tailSlices[tailSlices.length - 1].p;
  const tailPrev = tailSlices[tailSlices.length - 2].p;
  const tailDir = vNorm(vSub(tailEnd, tailPrev));
  appendSubmesh(
    waist,
    buildSweptTube(
      [
        {
          p: vSub(tailEnd, vScale(tailDir, 0.004)),
          rx: 0.008,
          ry: 0.005,
          vUv: 0.68,
        },
        {
          p: vAdd(tailEnd, vScale(tailDir, 0.016)),
          rx: 0.036,
          ry: 0.009,
          vUv: 0.7,
        },
        {
          p: vAdd(tailEnd, vScale(tailDir, 0.036)),
          rx: 0.02,
          ry: 0.006,
          vUv: 0.71,
        },
        {
          p: vAdd(tailEnd, vScale(tailDir, 0.058)),
          rx: 0.002,
          ry: 0.002,
          vUv: 0.72,
        },
      ],
      4,
      0.28,
      0.45,
      true,
      true,
    ),
  );

  // 3D miniature devil pitchfork in SRhand
  const rhand = partGeom.get("srhand")!;
  const grip: Vec3 = [0.048, 0.008, 0.024];
  const forkUp: Vec3 = vNorm([-0.95, -0.1, 0.295]);
  const forkSide: Vec3 = vNorm(vCross([0, 0, 1], forkUp));
  const forkFwd: Vec3 = vNorm(vCross(forkUp, forkSide));

  appendSubmesh(
    rhand,
    buildSweptTube(
      [
        { p: vAdd(grip, vScale(forkUp, -0.34)), rx: 0.012, vUv: 0.77 },
        { p: vAdd(grip, vScale(forkUp, -0.32)), rx: 0.014, vUv: 0.78 },
        { p: grip, rx: 0.013, vUv: 0.81 },
        { p: vAdd(grip, vScale(forkUp, 0.5)), rx: 0.012, vUv: 0.85 },
        { p: vAdd(grip, vScale(forkUp, 0.525)), rx: 0.022, vUv: 0.86 },
      ],
      8,
      0.28,
      0.46,
      true,
      true,
    ),
  );

  const crossSlices: TubeSlice[] = [];
  for (let k = -4; k <= 4; k++) {
    const f = k / 4;
    const pCross = vAdd(
      vAdd(grip, vScale(forkUp, 0.528 + 0.02 * f * f)),
      vScale(forkSide, f * 0.082),
    );
    crossSlices.push({
      p: pCross,
      rx: 0.014 - 0.003 * Math.abs(f),
      vUv: 0.88,
    });
  }
  appendSubmesh(rhand, buildSweptTube(crossSlices, 6, 0.28, 0.46, true, true));

  const centerTineBase = vAdd(grip, vScale(forkUp, 0.525));
  appendSubmesh(
    rhand,
    buildSweptTube(
      [
        { p: centerTineBase, rx: 0.013, ry: 0.008, vUv: 0.89 },
        {
          p: vAdd(centerTineBase, vScale(forkUp, 0.11)),
          rx: 0.01,
          ry: 0.006,
          vUv: 0.93,
        },
        {
          p: vAdd(centerTineBase, vScale(forkUp, 0.14)),
          rx: 0.02,
          ry: 0.008,
          vUv: 0.95,
        },
        {
          p: vAdd(centerTineBase, vScale(forkUp, 0.19)),
          rx: 0.002,
          ry: 0.002,
          vUv: 0.98,
        },
      ],
      4,
      0.28,
      0.46,
      true,
      true,
    ),
  );

  for (const side of [-1, 1]) {
    appendSubmesh(
      rhand,
      buildSweptTube(
        [
          {
            p: vAdd(
              vAdd(grip, vScale(forkUp, 0.545)),
              vScale(forkSide, side * 0.078),
            ),
            rx: 0.011,
            ry: 0.007,
            vUv: 0.89,
          },
          {
            p: vAdd(
              vAdd(grip, vScale(forkUp, 0.615)),
              vScale(forkSide, side * 0.095),
            ),
            rx: 0.01,
            ry: 0.006,
            vUv: 0.93,
          },
          {
            p: vAdd(
              vAdd(
                vAdd(grip, vScale(forkUp, 0.705)),
                vScale(forkSide, side * 0.076),
              ),
              vScale(forkFwd, 0.005),
            ),
            rx: 0.002,
            ry: 0.002,
            vUv: 0.98,
          },
        ],
        4,
        0.28,
        0.46,
        true,
        true,
      ),
    );
  }
}

// =========================================================================
// 1940s Shoulder-Devil Procedural Textures (ray128.png & ray256.png)
// =========================================================================

function buildHorticHead256(vanillaRay128: RgbaImg): RgbaImg {
  const img = upscaleBilinear(vanillaRay128, 256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      if (x < 68 && y >= 188) continue;
      if (x >= 68 && x <= 127 && y >= 188) continue;
      const [r, g, b] = getPx(img, x, y);
      let l = luma(r, g, b);
      // Smoothly lift vanilla dark brow & stubble blotches inside soft ellipses (no hard rectangle edges)
      const browDist = Math.hypot((x - 216) / 40, (y - 74) / 18);
      if (browDist < 1.0) {
        const w = 1 - browDist;
        l = l * (1 - w) + Math.max(l, 0.56) * w;
      }
      const chinDist = Math.hypot((x - 242) / 42, (y - 196) / 48);
      if (chinDist < 1.0) {
        const w = 1 - chinDist;
        l = l * (1 - w) + Math.max(l, 0.54) * w;
      }
      const shade = 0.56 + 0.54 * Math.min(1, l * 1.15);
      setPx(img, x, y, 224 * shade, 36 * shade, 32 * shade);
    }
  }

  // Ear concha crease shading
  fillCircle(img, 76, 128, 12, 138, 18, 20, 4.0);

  // Sharp arched ink-black 1940s devil eyebrows directly over actual Shead brow ridge (y=66..84)
  for (let x = 182; x <= 246; x++) {
    const t = (x - 182) / 64; // 0 = high outer peak, 1 = fierce inner bridge
    const by = Math.round(
      66 + 18 * Math.pow(t, 1.25) - 5 * Math.sin(t * Math.PI),
    );
    fillCircle(img, x, by, 2.2 + 1.5 * t, 14, 10, 14, 0.7);
  }

  // Subtle crimson eye socket shadow aligned to actual Shead socket (y=86..126)
  for (let y = 84; y <= 128; y++) {
    for (let x = 186; x <= 234; x++) {
      const d = Math.hypot((x - 210) / 22, (y - 106) / 16);
      if (d < 1.1) {
        setPx(img, x, y, 86, 12, 16, (1 - d / 1.1) * 90);
      }
    }
  }

  // Sleek 1940s devil pencil moustache (above upper lip: y=156..168)
  for (let x = 212; x <= 255; x++) {
    const t = (x - 212) / 43;
    const my = Math.round(
      159 + 8 * Math.sin(t * Math.PI * 0.5) - (t < 0.25 ? (0.25 - t) * 14 : 0),
    );
    fillCircle(img, x, my, 1.5 + 1.0 * t, 14, 10, 14, 0.5);
  }

  // Mischievous toothy smirk right on Shead mouth opening (y=175..187, x=224..255)
  // Pass 1: Dark comic-ink mouth outline; Pass 2: Full ivory grin teeth (never overwritten by Pass 1!)
  const smileYAt = (x: number) => {
    const t = (x - 224) / 31;
    return Math.round(176 + 6 * Math.sin(t * Math.PI * 0.5));
  };
  for (let x = 223; x <= 255; x++) {
    fillCircle(img, x, smileYAt(x), 4.0, 16, 10, 14, 0.6);
  }
  for (let x = 228; x <= 255; x++) {
    fillCircle(img, x, smileYAt(x), 2.3, 248, 242, 226, 0.45);
  }

  // Neat pointed black goatee on actual chin (y=200..240, x=236..255)
  for (let y = 200; y <= 240; y++) {
    const t = (y - 200) / 40;
    const halfW = 16 * (1 - t * 0.8);
    for (let x = Math.round(255 - halfW); x <= 255; x++) {
      setPx(img, x, y, 16, 12, 16, 240);
    }
  }

  // Golden-amber devil eyes centered at exact Shead eyeball UV (26, 231)
  fillRect(img, 0, 188, 68, 68, 128, 18, 20, 255);
  fillCircle(img, 26, 231, 22, 250, 206, 58, 1.4);
  fillCircle(img, 26, 231, 13.5, 184, 42, 16, 1.1);
  for (let y = 218; y <= 244; y++) {
    for (let x = 13; x <= 39; x++) {
      const d = Math.hypot(x - 26, y - 231);
      if (d <= 11.5 && d >= 4.5) {
        const angle = Math.atan2(y - 231, x - 26);
        const ray = 0.88 + 0.14 * Math.sin(angle * 16 + d * 0.5);
        setPx(img, x, y, 238 * ray, 132 * ray, 22 * ray, 255);
      }
    }
  }
  fillCircle(img, 26, 231, 5.6, 12, 12, 16, 0.8);
  fillCircle(img, 30.5, 227, 2.6, 255, 255, 255, 0.7);
  // Subtle upper-lid shadow
  for (let y = 196; y <= 216; y++) {
    for (let x = 0; x <= 58; x++) {
      if (Math.hypot(x - 26, y - 231) < 23) {
        setPx(img, x, y, 110, 22, 18, 120);
      }
    }
  }

  // Horn UV island [68..127, 188..255]: warm amber base -> obsidian tip with subtle rings
  for (let y = 188; y < 256; y++) {
    const t = Math.max(0, Math.min(1, (y - 196) / 54));
    const ridge = 0.85 + 0.15 * Math.sin(t * 28);
    for (let x = 68; x < 128; x++) {
      const cyl = 0.78 + 0.26 * Math.sin(((x - 68) / 59) * Math.PI);
      const dark = Math.pow(t, 0.75);
      setPx(
        img,
        x,
        y,
        (224 * (1 - dark) + 34 * dark) * ridge * cyl,
        (176 * (1 - dark) + 26 * dark) * ridge * cyl,
        (118 * (1 - dark) + 32 * dark) * ridge * cyl,
        255,
      );
    }
  }

  return img;
}

function buildHorticBody256(): RgbaImg {
  const out = makeImg(256, 256);
  const skinBase: [number, number, number] = [208, 34, 30];

  // Region A [0..127, 0..127]: Crimson devil tunic with black scalloped capelet collar & brass belt
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const u = x / 127;
      const cyl = 0.8 + 0.22 * Math.sin(u * Math.PI);
      let r = 186 * cyl;
      let g = 24 * cyl;
      let b = 24 * cyl;

      const scallopY = 26 + 5 * Math.sin(u * Math.PI * 5);
      if (y <= scallopY) {
        r = 22 * cyl;
        g = 20 * cyl;
        b = 26 * cyl;
        if (y >= scallopY - 2) {
          r = 168;
          g = 128;
          b = 44;
        }
      }
      if (x >= 114 && x <= 124 && y > scallopY && y < 102) {
        r *= 0.88;
        g *= 0.88;
        b *= 0.88;
      }
      if (y >= 104) {
        r = 20 * cyl;
        g = 18 * cyl;
        b = 22 * cyl;
        if (x >= 112 && y >= 106 && y <= 122) {
          const edge = x === 112 || x >= 123 || y === 106 || y === 122;
          if (edge) {
            r = 224;
            g = 180;
            b = 64;
          } else {
            r = 120;
            g = 22;
            b = 24;
          }
        }
      }
      setPx(out, x, y, r, g, b);
    }
  }

  // Region B [128..255, 0..127]: Pelvis belt + crimson devil hose/breeches
  for (let y = 0; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const u = (x - 128) / 127;
      const cyl = 0.8 + 0.22 * Math.sin(u * Math.PI);
      if (y <= 18) {
        setPx(out, x, y, 22 * cyl, 20 * cyl, 24 * cyl);
      } else {
        const rib = x % 6 === 0 ? 0.93 : 1.0;
        setPx(out, x, y, 162 * cyl * rib, 22 * cyl * rib, 24 * cyl * rib);
      }
    }
  }

  // Region C left [0..63, 128..255]: Glossy obsidian imp boots + gold cuff
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 64; x++) {
      const u = x / 63;
      const shine = 0.72 + 0.45 * Math.sin(u * Math.PI);
      if (y < 142) {
        setPx(out, x, y, 198 * shine, 152 * shine, 52 * shine);
      } else {
        setPx(out, x, y, 20 * shine, 18 * shine, 24 * shine);
      }
    }
  }

  // Region C top-right [64..127, 128..190]: Crimson devil tail + dark ruby spade
  for (let y = 128; y < 191; y++) {
    const t = (y - 128) / 62;
    for (let x = 64; x < 128; x++) {
      const cyl = 0.78 + 0.26 * Math.sin(((x - 64) / 63) * Math.PI);
      if (t > 0.72) {
        setPx(out, x, y, 178 * cyl, 22 * cyl, 26 * cyl);
      } else {
        setPx(out, x, y, 212 * cyl, 36 * cyl, 32 * cyl);
      }
    }
  }

  // Region C bottom-right [64..127, 191..255]: Hardwood shaft + gleaming brass trident prongs
  for (let y = 191; y < 256; y++) {
    for (let x = 64; x < 128; x++) {
      const cyl = 0.75 + 0.35 * Math.sin(((x - 64) / 63) * Math.PI);
      if (y < 219) {
        const grain = 0.92 + 0.1 * Math.sin(x * 0.7 + y * 0.2);
        setPx(out, x, y, 64 * cyl * grain, 30 * cyl * grain, 22 * cyl * grain);
      } else {
        const tipGlow = y > 240 ? 1.12 : 1.0;
        setPx(
          out,
          x,
          y,
          Math.min(255, 226 * cyl * tipGlow),
          Math.min(255, 168 * cyl * tipGlow),
          Math.min(255, 52 * cyl),
        );
      }
    }
  }

  // Region D [128..255, 128..255]: Crimson neck, bare forearms, & hands
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const u = (x - 128) / 127;
      const shade = 0.8 + 0.22 * Math.sin(u * Math.PI);
      setPx(
        out,
        x,
        y,
        skinBase[0] * shade,
        skinBase[1] * shade,
        skinBase[2] * shade,
      );
    }
  }

  return out;
}

export async function buildHorticSkin(
  repoDir: string,
): Promise<{ dffBytes: number }> {
  let gta3Dir = Deno.env.get("GTA3") ?? "";
  if (!gta3Dir) {
    const envText = await Deno.readTextFile(join(repoDir, ".env"));
    const m = envText.match(/^GTA3=(.+)$/m);
    if (!m) throw new Error("GTA3 missing from .env");
    gta3Dir = m[1].trim().replace(/^["']|["']$/g, "");
  } else {
    gta3Dir = gta3Dir.trim().replace(/^["']|["']$/g, "");
  }

  const vanillaRayDff = await readGta3ImgEntry(gta3Dir, "ray.dff");
  const vanillaRayTxd = decodeTxdTextures(
    await readGta3ImgEntry(gta3Dir, "ray.txd"),
  );
  const ray128Src = vanillaRayTxd.get("ray128")!;

  const parsed = parseRwChunk(vanillaRayDff);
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

  buildHorticGeometry(parsed.chunk, partGeom);
  for (const g of partGeom.values()) {
    writeGeom(g);
  }

  const rayDff = serializeRwChunk(parsed.chunk);
  parseRwChunk(rayDff);

  const rayHead = buildHorticHead256(ray128Src);
  const rayBody = buildHorticBody256();

  await ensureDir(join(repoDir, "data", "models", "gta3.img"));
  await ensureDir(join(repoDir, "data", "models", "src", "ray"));
  await Deno.writeFile(
    join(repoDir, "data", "models", "gta3.img", "ray.dff"),
    rayDff,
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "ray", "ray128.png"),
    await encodePngRgba(256, 256, rayHead.data),
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "ray", "ray256.png"),
    await encodePngRgba(256, 256, rayBody.data),
  );

  return { dffBytes: rayDff.length };
}

if (import.meta.main) {
  const { dffBytes } = await buildHorticSkin(Deno.cwd());
  console.log(`Built Hortic: ray.dff (${dffBytes}B), ray128.png, ray256.png`);
}
