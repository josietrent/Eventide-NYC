/**
 * build-marie-skin.ts
 *
 * Generates the custom Marie skin (`misty.dff` + `data/models/src/misty/{misty128,pros_xmisty}.png`)
 * from vanilla `misty.dff` / `misty.txd` in `$GTA3/models/gta3.img`:
 *   - Floor-length light pink crinoline bell dress (`Swaist`) brushing the floor (`Z = -0.980m`,
 *     soles at `-0.995m`), sculpted with 10 gentle vertical gown pleats & inner hem liner
 *   - Delicate black lace trim wrapping the floor-length skirt hem, puffy sleeve cuffs & neckline
 *   - Slightly puffy short sleeves (`supperarml` / `supperarmr`) transitioning cleanly to bare forearms
 *   - Fitted pink satin bodice (`storso` + full `Smid`, removing bare midriff & leopard mini-skirt)
 *   - Low black strapped heels (`sfootl` / `sfootr`) remapped cleanly over `[4..60, 134..250]`
 *   - 256x256 RGBA `misty128.png`: honey-golden blonde hair, sky-blue irises (Book One),
 *     natural clean eyelid makeup, glossy soft rose-pink lip gloss & pearl stud earrings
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

function fillRect(
  img: RgbaImg,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      setPx(img, x, y, r, g, b, 255);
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

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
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

// =========================================================================
// Procedural Dress Meshes: Crinoline Bell Skirt & Puffy Short Sleeves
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

function buildCrinolineSkirtWorld(
  rings: SkirtRingSpec[],
  sides = 36,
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
      norms.push([Math.cos(th), Math.sin(th), 0.15]);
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
      const tangentTheta = vSub(pR, pL);
      const tangentDown = vSub(pDn, pUp);
      const nrm = vNorm(vCross(tangentDown, tangentTheta));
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

interface ArmRingSpec {
  x: number;
  cy: number;
  cz: number;
  r: number;
  puffAmp: number;
  vUv: number;
  flipNorm?: boolean;
}

function buildArmSleeveTube(
  rings: ArmRingSpec[],
  sides = 20,
  uMin = 0.525,
  uMax = 0.985,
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
      const puff = Math.cos(th * 6) * r.puffAmp;
      const rad = r.r + puff;
      verts.push([r.x, r.cy + Math.cos(th) * rad, r.cz + Math.sin(th) * rad]);
      norms.push([0, Math.cos(th), Math.sin(th)]);
      const u = uMin + (1 - Math.abs(uFrac * 2 - 1)) * (uMax - uMin);
      uvs.push([u, r.vUv]);
    }
  }

  const stride = sides + 1;
  for (let i = 0; i < rings.length; i++) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(rings.length - 1, i + 1);
    const sign = rings[i].flipNorm ? -1 : 1;
    for (let j = 0; j < sides; j++) {
      const idx = i * stride + j;
      const tAlong = vSub(verts[iNext * stride + j], verts[iPrev * stride + j]);
      const tAround = vSub(
        verts[i * stride + ((j + 1) % sides)],
        verts[i * stride + ((j - 1 + sides) % sides)],
      );
      const nrm = vNorm(vCross(tAlong, tAround));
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
      tris.push([v00, v01, v11]);
      tris.push([v00, v11, v10]);
    }
  }

  return { verts, norms, uvs, tris };
}

// =========================================================================
// Marie Geometry Pass (.dff)
// =========================================================================

function buildMarieGeometry(
  clump: RwChunk,
  frameNames: string[],
  partGeom: Map<string, ParsedGeom>,
): { minZ: number; maxZ: number; height: number } {
  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const flStruct = frameList.children![0];
  const fdv = new DataView(
    flStruct.data.buffer,
    flStruct.data.byteOffset,
    flStruct.data.byteLength,
  );
  const nFrames = fdv.getUint32(0, true);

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
  const frames = readFrames();
  const worldTransform = (idx: number): { rot: number[]; pos: Vec3 } => {
    if (idx === -1) return { rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pos: [0, 0, 0] };
    const p = worldTransform(frames[idx].parent);
    const f = frames[idx];
    return {
      rot: mulMat(p.rot, f.rot),
      pos: vAdd(p.pos, mulMatVec(p.rot, f.pos)),
    };
  };

  const frameIdxByName = new Map<string, number>();
  for (let i = 0; i < frameNames.length; i++) {
    frameIdxByName.set(frameNames[i].toLowerCase(), i);
  }

  // 1. Remap Storso & Smid into dedicated Bodice [4..122, 4..122] & Neck/Collarbone Skin [134..194, 4..56]
  const storso = partGeom.get("storso")!;
  for (let i = 0; i < storso.verts.length; i++) {
    const [x, y, z] = storso.verts[i];
    const [u, v] = storso.uvs[i];
    const isNeckOrCollar =
      (u > 0.58 && v < 0.5) ||
      (u >= 0.37 && v < 0.175) ||
      (x > 0.23 && y > 0.025 && Math.abs(z) < 0.07);
    if (isNeckOrCollar) {
      const nx = Math.max(0, Math.min(1, (0.345 - x) / 0.17));
      storso.uvs[i] = [frontBackU(y, z, 0.525, 0.75), 0.02 + nx * 0.195];
    } else {
      const tx = Math.max(0, Math.min(1, (0.28 - x) / 0.42));
      storso.uvs[i] = [frontBackU(y, z, 0.02, 0.475), 0.02 + tx * 0.34];
    }
  }

  const smid = partGeom.get("smid")!;
  for (let i = 0; i < smid.verts.length; i++) {
    const [x, y, z] = smid.verts[i];
    const tx = Math.max(0, Math.min(1, (0.285 - x) / 0.32));
    smid.uvs[i] = [frontBackU(y, z, 0.02, 0.475), 0.33 + tx * 0.145];
  }

  // 2. Tuck vanilla supperarml/r inward & append sculpted Princess Puffy Short Sleeve + Bare Upper Arm
  for (const armName of ["supperarml", "supperarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      arm.verts[i] = [x * 0.92, y * 0.42, z * 0.42];
      arm.uvs[i] = [0.88, 0.12];
    }
    const puffRings: ArmRingSpec[] = [
      { x: -0.025, cy: 0.002, cz: 0.0, r: 0.036, puffAmp: 0.0, vUv: 0.268 },
      { x: 0.0, cy: 0.002, cz: 0.0, r: 0.058, puffAmp: 0.0025, vUv: 0.29 },
      { x: 0.032, cy: 0.002, cz: 0.0, r: 0.078, puffAmp: 0.0045, vUv: 0.328 },
      { x: 0.068, cy: 0.002, cz: 0.0, r: 0.084, puffAmp: 0.005, vUv: 0.372 },
      { x: 0.106, cy: 0.002, cz: 0.0, r: 0.075, puffAmp: 0.0045, vUv: 0.418 },
      { x: 0.138, cy: 0.002, cz: 0.0, r: 0.056, puffAmp: 0.002, vUv: 0.452 },
      { x: 0.155, cy: 0.002, cz: 0.0, r: 0.05, puffAmp: 0.0005, vUv: 0.482 },
      {
        x: 0.148,
        cy: 0.002,
        cz: 0.0,
        r: 0.041,
        puffAmp: 0.0,
        vUv: 0.49,
        flipNorm: true,
      },
    ];
    appendSubmesh(arm, buildArmSleeveTube(puffRings, 20, 0.525, 0.98));

    const bareUpperRings: ArmRingSpec[] = [
      { x: 0.142, cy: 0.002, cz: 0.0, r: 0.04, puffAmp: 0.0, vUv: 0.02 },
      { x: 0.195, cy: 0.002, cz: 0.0, r: 0.041, puffAmp: 0.0, vUv: 0.085 },
      { x: 0.245, cy: 0.002, cz: 0.0, r: 0.039, puffAmp: 0.0, vUv: 0.15 },
      { x: 0.292, cy: 0.002, cz: 0.0, r: 0.037, puffAmp: 0.0, vUv: 0.21 },
    ];
    appendSubmesh(arm, buildArmSleeveTube(bareUpperRings, 14, 0.785, 0.98));
  }

  // 3. Remap forearms & hands cleanly to Bare Skin [200..251, 5..56]
  for (const armName of ["slowerarml", "slowerarmr"]) {
    const arm = partGeom.get(armName)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x + 0.05) / 0.32));
      arm.uvs[i] = [frontBackU(y, z, 0.785, 0.98), 0.02 + tx * 0.19];
    }
  }
  for (const handName of ["slhand", "srhand"]) {
    const hand = partGeom.get(handName)!;
    for (let i = 0; i < hand.verts.length; i++) {
      const [x, y, z] = hand.verts[i];
      const tx = Math.max(0, Math.min(1, (x + 0.02) / 0.16));
      hand.uvs[i] = [frontBackU(y, z, 0.79, 0.975), 0.115 + tx * 0.095];
    }
  }

  // 4. Conceal legs inside crinoline skirt & remap low black strapped heels
  for (const legName of ["supperlegl", "supperlegr"]) {
    const leg = partGeom.get(legName)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [x, y, z] = leg.verts[i];
      leg.verts[i] = [x, y * 0.62, z * 0.62];
      leg.uvs[i] = [0.36 + (i % 7) * 0.015, 0.62];
    }
  }
  for (const legName of ["slowerlegl", "slowerlegr"]) {
    const leg = partGeom.get(legName)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [x, y, z] = leg.verts[i];
      leg.verts[i] = [x, y * 0.8, z * 0.8];
      leg.uvs[i] = [0.36 + (i % 7) * 0.015, 0.82];
    }
  }
  for (const footName of ["sfootl", "sfootr"]) {
    const foot = partGeom.get(footName)!;
    for (let i = 0; i < foot.verts.length; i++) {
      const [x, y, z] = foot.verts[i];
      const footLen = Math.max(0, Math.min(1, (x - -0.05) / 0.245));
      const shoeSide =
        0.025 + Math.max(0, Math.min(1, (z + 0.068) / 0.136)) * 0.2;
      const shoeVert = 0.525 + (1 - footLen) * 0.445;
      foot.uvs[i] = [shoeSide, shoeVert];
      void y;
    }
  }

  // 5. Tuck vanilla Swaist mini-skirt & split floor-length crinoline skirt across
  //    swaist (upper hip), supperlegl/r (thighs), and slowerlegl/r (shins -> floor)
  //    so the gown bends with Marie's legs in vehicles instead of poking through the floorpan.
  const waist = partGeom.get("swaist")!;
  for (let i = 0; i < waist.verts.length; i++) {
    const [x, y, z] = waist.verts[i];
    waist.verts[i] = [x * 0.85, y * 0.55, z * 0.55];
    waist.uvs[i] = [0.36, 0.62];
  }

  const attachWorldSkirtToFrame = (
    frameName: string,
    specs: SkirtRingSpec[],
    sides = 32,
    pleatCount = 10,
  ) => {
    const fIdx = frameIdxByName.get(frameName)!;
    const wf = worldTransform(fIdx);
    const toLocal = (wp: Vec3): Vec3 => mulMatTVec(wf.rot, vSub(wp, wf.pos));
    const toLocalNorm = (wn: Vec3): Vec3 => mulMatTVec(wf.rot, wn);
    const mesh = buildCrinolineSkirtWorld(
      specs,
      sides,
      pleatCount,
      0.514,
      0.99,
    );
    appendSubmesh(partGeom.get(frameName)!, {
      verts: mesh.verts.map(toLocal),
      norms: mesh.norms.map(toLocalNorm),
      uvs: mesh.uvs,
      tris: mesh.tris,
    });
  };

  const cx = 0.014;

  // Tier 1: Upper hip bell on swaist (stops at Z = -0.165 so it stays inside car seats)
  attachWorldSkirtToFrame("swaist", [
    {
      z: 0.115,
      cx,
      cy: 0.012,
      rx: 0.138,
      ry: 0.122,
      pleatAmp: 0.001,
      vUv: 0.514,
    },
    {
      z: 0.058,
      cx,
      cy: 0.01,
      rx: 0.166,
      ry: 0.148,
      pleatAmp: 0.0025,
      vUv: 0.542,
    },
    {
      z: -0.02,
      cx,
      cy: 0.006,
      rx: 0.224,
      ry: 0.204,
      pleatAmp: 0.0055,
      vUv: 0.58,
    },
    {
      z: -0.095,
      cx,
      cy: 0.004,
      rx: 0.264,
      ry: 0.246,
      pleatAmp: 0.0075,
      vUv: 0.614,
    },
    {
      z: -0.165,
      cx,
      cy: 0.003,
      rx: 0.285,
      ry: 0.268,
      pleatAmp: 0.009,
      vUv: 0.644,
    },
  ]);

  // Tier 2 & Tier 3: Overlapping left/right crinoline panels bound to thigh & shin frames
  const legPairs: [string, string][] = [
    ["supperlegl", "slowerlegl"],
    ["supperlegr", "slowerlegr"],
  ];

  for (const [upperName, lowerName] of legPairs) {
    const wUpper = worldTransform(frameIdxByName.get(upperName)!);
    const wLower = worldTransform(frameIdxByName.get(lowerName)!);
    // Pull center slightly inward toward body centerline (cx) so left & right bells overlap seamlessly
    const upperX = cx + (wUpper.pos[0] - cx) * 0.42;
    const lowerX = cx + (wLower.pos[0] - cx) * 0.38;

    attachWorldSkirtToFrame(
      upperName,
      [
        {
          z: -0.13,
          cx: upperX,
          cy: 0.004,
          rx: 0.185,
          ry: 0.252,
          pleatAmp: 0.0075,
          vUv: 0.63,
        },
        {
          z: -0.24,
          cx: upperX,
          cy: 0.002,
          rx: 0.205,
          ry: 0.286,
          pleatAmp: 0.0095,
          vUv: 0.674,
        },
        {
          z: -0.365,
          cx: upperX,
          cy: 0.001,
          rx: 0.218,
          ry: 0.312,
          pleatAmp: 0.011,
          vUv: 0.72,
        },
        {
          z: -0.49,
          cx: upperX,
          cy: 0.0,
          rx: 0.226,
          ry: 0.326,
          pleatAmp: 0.012,
          vUv: 0.764,
        },
      ],
      28,
      8,
    );

    attachWorldSkirtToFrame(
      lowerName,
      [
        {
          z: -0.455,
          cx: lowerX,
          cy: 0.0,
          rx: 0.214,
          ry: 0.318,
          pleatAmp: 0.0115,
          vUv: 0.752,
        },
        {
          z: -0.625,
          cx: lowerX,
          cy: 0.0,
          rx: 0.228,
          ry: 0.34,
          pleatAmp: 0.013,
          vUv: 0.808,
        },
        {
          z: -0.79,
          cx: lowerX,
          cy: 0.0,
          rx: 0.236,
          ry: 0.354,
          pleatAmp: 0.014,
          vUv: 0.858,
        },
        {
          z: -0.905,
          cx: lowerX,
          cy: 0.0,
          rx: 0.24,
          ry: 0.36,
          pleatAmp: 0.0145,
          vUv: 0.896,
        },
        {
          z: -0.98,
          cx: lowerX,
          cy: 0.0,
          rx: 0.244,
          ry: 0.364,
          pleatAmp: 0.015,
          vUv: 0.968,
        },
        {
          z: -0.974,
          cx: lowerX,
          cy: 0.0,
          rx: 0.205,
          ry: 0.32,
          pleatAmp: 0.007,
          vUv: 0.984,
          inwardNorm: true,
        },
        {
          z: -0.91,
          cx: lowerX,
          cy: 0.0,
          rx: 0.168,
          ry: 0.276,
          pleatAmp: 0.0,
          vUv: 0.994,
          inwardNorm: true,
        },
      ],
      28,
      8,
    );
  }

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
    const g = partGeom.get(frameNames[fi].toLowerCase());
    if (!g) continue;
    const w = worldTransform(fi);
    for (const lv of g.verts) {
      const wv = vAdd(mulMatVec(w.rot, lv), w.pos);
      if (wv[2] < minZ) minZ = wv[2];
      if (wv[2] > maxZ) maxZ = wv[2];
    }
  }
  const height = maxZ - minZ;
  if (Math.abs(minZ - -0.995) > 0.004 || height > 1.76 || height < 1.69) {
    throw new Error(
      `Marie world bounds check failed: minZ=${minZ.toFixed(4)} maxZ=${maxZ.toFixed(4)} height=${height.toFixed(4)}`,
    );
  }
  return { minZ, maxZ, height };
}

// =========================================================================
// Procedural Marie Head Texture (`misty128.png`, 256x256 RGBA)
// =========================================================================

function buildMarieHead256(vanillaHead128: RgbaImg): RgbaImg {
  const img = upscaleBilinear(vanillaHead128, 256, 256);
  const skinShift = (
    r: number,
    g: number,
    b: number,
  ): [number, number, number] => [
    Math.min(255, r * 1.03 + 12),
    Math.min(255, g * 1.06 + 15),
    Math.min(255, b * 1.15 + 22),
  ];

  const hairRamp = (
    hl: number,
    x: number,
    y: number,
  ): [number, number, number] => {
    const strand = 0.94 + 0.08 * Math.sin(x * 0.28 + y * 0.14);
    const t = Math.max(0.05, Math.min(1, hl * strand));
    return [122 + t * 116, 84 + t * 94, 36 + t * 62];
  };

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      const br = b / Math.max(1, r);
      const bg = b / Math.max(1, g);

      // Eyeball socket outer region [0..64, 192..256]: keep shifted neck skin smoothly outside radius 22
      if (x < 64 && y >= 192 && Math.hypot(x - 28, y - 224) > 21) {
        const [sr, sg, sb] = skinShift(r, g, b);
        setPx(img, x, y, sr, sg, sb);
        continue;
      }
      if (x < 64 && y >= 192) continue;

      // Ear protection centered at [57..98, 100..150] so hair behind ear (x < 57) still recolors cleanly
      const inEarEllipse = Math.hypot((x - 78) / 21, (y - 125) / 24) < 1.0;
      if (inEarEllipse) {
        const [sr, sg, sb] = skinShift(r, g, b);
        setPx(img, x, y, sr, sg, sb);
        continue;
      }

      const inBrowBox = x >= 146 && x <= 226 && y >= 50 && y <= 82;
      const inEyeAndFaceBox = x >= 138 && y >= 48;

      // Organic color-driven Hair detection strictly outside face/eye box & ear
      const inHairDomain =
        !inEyeAndFaceBox &&
        (y < 48 ||
          (x < 145 && y < 104) ||
          (x < 72 && y < 188) ||
          (x >= 99 && x <= 116 && y >= 100 && y <= 146));

      if (inHairDomain) {
        const copperW = Math.max(0, Math.min(1, (0.31 - br) / 0.13));
        const darkW =
          l < 0.45 && (y < 24 || x < 168)
            ? Math.max(0, Math.min(1, (0.45 - l) / 0.16))
            : 0;
        const hairW = Math.max(copperW, darkW);
        if (hairW > 0.01) {
          const hl = Math.max(0.08, Math.min(1, l / 0.36));
          const [hr, hg, hb] = hairRamp(hl, x, y);
          const [sr, sg, sb] = skinShift(r, g, b);
          setPx(
            img,
            x,
            y,
            sr * (1 - hairW) + hr * hairW,
            sg * (1 - hairW) + hg * hairW,
            sb * (1 - hairW) + hb * hairW,
          );
          continue;
        }
      }

      // Eyebrow region [146..226, 50..82]: golden-brown over warm/dark brow only (exclude cool lavender shadow bg >= 0.65)
      if (inBrowBox && bg < 0.65) {
        const darkBrowW = Math.max(0, Math.min(1, (0.49 - l) / 0.14));
        const warmBrowW = Math.max(0, Math.min(1, (0.36 - br) / 0.13));
        const browW = Math.max(darkBrowW, warmBrowW);
        if (browW > 0.01) {
          const hl = Math.max(0.06, Math.min(1, l / 0.38));
          const [brCol, bgCol, bbCol] = [
            106 + hl * 64,
            74 + hl * 46,
            34 + hl * 24,
          ];
          const [sr, sg, sb] = skinShift(r, g, b);
          setPx(
            img,
            x,
            y,
            sr * (1 - browW) + brCol * browW,
            sg * (1 - browW) + bgCol * browW,
            sb * (1 - browW) + bbCol * browW,
          );
          continue;
        }
      }

      // Completely neutralize vanilla lilac/lavender eyeshadow [138..236, 70..103] without touching dark eye socket
      if (
        x >= 138 &&
        x <= 236 &&
        y >= 70 &&
        y <= 103 &&
        bg > 0.625 &&
        l > 0.22
      ) {
        const lavW = Math.max(0, Math.min(1, (bg - 0.62) / 0.12));
        const [sr, sg, sb] = skinShift(r, g, b);
        const shade = Math.max(0.7, Math.min(0.98, 0.56 + l * 0.72));
        const lashTint = Math.max(0, 1 - Math.abs(y - 95) / 14) * 0.1;
        const cleanLidR = Math.min(255, (226 + 8 * lashTint) * shade);
        const cleanLidG = Math.min(255, (164 - 4 * lashTint) * shade);
        const cleanLidB = Math.min(255, (124 + 4 * lashTint) * shade);
        setPx(
          img,
          x,
          y,
          sr * (1 - lavW) + cleanLidR * lavW,
          sg * (1 - lavW) + cleanLidG * lavW,
          sb * (1 - lavW) + cleanLidB * lavW,
        );
        continue;
      }

      // Lip gloss [202..255, 152..206]: strictly match red lipstick (r/g > 1.66) without tinting peach skin
      const lipBlend =
        x >= 202 && y >= 152 && y <= 206 && r > 28
          ? Math.max(0, Math.min(1, (r / Math.max(1, g) - 1.66) / 0.45))
          : 0;
      const [sr, sg, sb] = skinShift(r, g, b);
      if (lipBlend > 0.01) {
        const gloss = Math.max(0, l - 0.14) * 0.65;
        const shade = 0.78 + 0.45 * l;
        const lr = Math.min(255, 214 * shade + gloss * 55);
        const lg = Math.min(255, 114 * shade + gloss * 48);
        const lb = Math.min(255, 134 * shade + gloss * 50);
        setPx(
          img,
          x,
          y,
          sr * (1 - lipBlend) + lr * lipBlend,
          sg * (1 - lipBlend) + lg * lipBlend,
          sb * (1 - lipBlend) + lb * lipBlend,
        );
        continue;
      }

      setPx(img, x, y, sr, sg, sb);
    }
  }

  // Soft dark upper-lash definition hugging Misty's upper eye opening [168..218, 98..112]
  for (let x = 168; x <= 216; x++) {
    const t = (x - 168) / 48;
    const archY = 104 - Math.sin(t * Math.PI) * 5;
    for (let y = Math.floor(archY - 2); y <= Math.ceil(archY + 2); y++) {
      const dist = Math.abs(y - archY);
      if (dist <= 1.5) {
        setPx(img, x, y, 28, 22, 24, (1 - dist / 1.7) * 165);
      }
    }
  }

  // Delicate pearl-and-rose-gold stud earring on earlobe (88, 138)
  fillCircle(img, 88, 138, 4.2, 198, 168, 118, 0.7);
  fillCircle(img, 88, 138, 3.0, 248, 242, 238, 0.6);
  fillCircle(img, 87, 137, 1.1, 255, 255, 255, 0.4);

  // Clean eyeball paint centered at exact Misty eyeball UV (28, 224) — sky-blue irises (Book One:4872)
  const ecx = 28;
  const ecy = 224;
  fillCircle(img, ecx, ecy, 22, 208, 146, 112, 3.0);
  fillCircle(img, ecx, ecy, 20.5, 245, 244, 242, 1.4);
  fillCircle(img, ecx, ecy, 13.5, 22, 82, 158, 1.2);
  for (let y = ecy - 13; y <= ecy + 13; y++) {
    for (let x = ecx - 13; x <= ecx + 13; x++) {
      const d = Math.hypot(x - ecx, y - ecy);
      if (d <= 11.5 && d >= 4.2) {
        const angle = Math.atan2(y - ecy, x - ecx);
        const ray = 0.88 + 0.16 * Math.sin(angle * 16 + d * 0.5);
        const shade = 1.0 - 0.16 * (d / 11.5);
        setPx(
          img,
          x,
          y,
          56 * ray * shade,
          154 * ray * shade,
          232 * ray * shade,
          255,
        );
      }
    }
  }
  fillCircle(img, ecx, ecy, 5.4, 12, 14, 18, 0.8);
  fillCircle(img, ecx + 4.4, ecy - 4.0, 2.6, 255, 255, 255, 0.7);

  return img;
}

// =========================================================================
// Procedural Marie Body Dress Texture (`pros_xmisty.png`, 256x256 RGBA)
// =========================================================================

function buildMarieBody256(): RgbaImg {
  const out = makeImg(256, 256);
  const skinBase: [number, number, number] = [238, 194, 162];

  const pinkFabric = (shade: number): [number, number, number] => [
    Math.min(255, 244 * shade),
    Math.min(255, 188 * shade),
    Math.min(255, 206 * shade),
  ];

  const isLacePattern = (
    x: number,
    y: number,
    bandY: number,
    bandH: number,
  ): "solid" | "lace" | "bg" => {
    const ly = y - bandY;
    if (ly < 0 || ly >= bandH) return "bg";
    if (ly < 3) return "solid";
    const wave = Math.sin((x / 5) * Math.PI);
    const diamond = (x + ly) % 5 === 0 || (x - ly + 64) % 5 === 0;
    const scallopDrop = bandH - 4 + Math.sin((x / 6) * Math.PI) * 3.2;
    if (ly > scallopDrop) return "bg";
    if (ly >= bandH - 6 || diamond || wave > 0.62) return "lace";
    return "bg";
  };

  // 1. Top-Left [0..127, 0..127]: Fitted Light Pink Satin Bodice (storso + Smid)
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const u = x / 127;
      const princessSeam =
        Math.abs(x - 102) < 2 || Math.abs(x - 64) < 2 ? 0.92 : 1.0;
      const silkSheen =
        (0.86 +
          0.16 * Math.pow(Math.sin(u * Math.PI), 1.2) +
          0.03 * Math.sin(x * 0.25)) *
        princessSeam;
      let [r, g, b] = pinkFabric(silkSheen);

      // Smooth satin cinched waist contour fading gently near lower bodice [y = 104..127]
      if (y >= 104) {
        const wFactor = Math.sin(((y - 104) / 23) * Math.PI);
        const ribShade = 1.0 - 0.1 * wFactor;
        r *= ribShade;
        g *= ribShade;
        b *= ribShade;
      }

      // Delicate black lace trim along top bodice neckline border [y = 2..13]
      const neckLace = isLacePattern(x, y, 3, 10);
      if (neckLace === "solid") {
        r = 18;
        g = 16;
        b = 20;
      } else if (neckLace === "lace") {
        r = 26;
        g = 22;
        b = 28;
      }

      setPx(out, x, y, r, g, b);
    }
  }

  // 2. Top-Center [128..196, 0..63]: Bare Neck & Collarbone Skin + Black Lace Collar Edge
  for (let y = 0; y < 64; y++) {
    for (let x = 128; x < 197; x++) {
      const u = (x - 128) / 68;
      const shade = 0.87 + 0.13 * Math.sin(u * Math.PI * 0.8);
      let r = skinBase[0] * shade;
      let g = skinBase[1] * shade;
      let b = skinBase[2] * shade;
      if (y >= 49 && y <= 55) {
        const pat = isLacePattern(x, y, 49, 7);
        if (pat !== "bg") {
          r = 20;
          g = 18;
          b = 24;
        }
      } else if (y > 55) {
        [r, g, b] = pinkFabric(0.92);
      }
      setPx(out, x, y, r, g, b);
    }
  }

  // 3. Top-Right [197..255, 0..63]: Bare Upper Arms, Forearms & Hands (with smooth mip safety margin)
  for (let y = 0; y < 64; y++) {
    for (let x = 197; x < 256; x++) {
      const u = (x - 197) / 58;
      const armShade = 0.88 + 0.13 * Math.sin(u * Math.PI);
      const handTone = y >= 48 ? 0.97 + 0.025 * Math.sin((x - 197) * 0.6) : 1.0;
      setPx(
        out,
        x,
        y,
        skinBase[0] * armShade * handTone,
        skinBase[1] * armShade * handTone,
        skinBase[2] * armShade * handTone,
      );
    }
  }

  // 4. Upper-Right Lower Band [128..255, 64..127]: Slightly Puffy Short Sleeves + Black Lace Cuff
  for (let y = 64; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const vNorm = (y - 64) / 63;
      const pinch = Math.max(0.15, 1.0 - Math.sin(vNorm * Math.PI) * 0.55);
      const gather =
        1.0 + 0.08 * pinch * Math.cos(((x - 128) / 128) * Math.PI * 12);
      const puffHighlight = 0.84 + 0.2 * Math.sin(vNorm * Math.PI);
      let [r, g, b] = pinkFabric(puffHighlight * gather);

      const cuffLace = isLacePattern(x, y, 114, 12);
      if (cuffLace === "solid") {
        r = 18;
        g = 16;
        b = 20;
      } else if (cuffLace === "lace") {
        r = 24;
        g = 20;
        b = 26;
      }

      setPx(out, x, y, r, g, b);
    }
  }

  // 5. Bottom-Left [0..63, 128..255]: Low Black Strapped Heels (sfootl/sfootr)
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 64; x++) {
      const u = x / 63;
      const vFoot = (y - 128) / 127;
      const edgeGloss = 0.85 + 0.35 * Math.sin(u * Math.PI);
      const openArchCut = u >= 0.22 && u <= 0.78;
      const isShoeLeather =
        !openArchCut ||
        vFoot <= 0.36 ||
        (vFoot >= 0.45 && vFoot <= 0.53) ||
        vFoot >= 0.72;
      if (isShoeLeather) {
        const leather = 20 * edgeGloss;
        setPx(out, x, y, leather, leather, leather + 5);
      } else {
        setPx(
          out,
          x,
          y,
          skinBase[0] * 0.94,
          skinBase[1] * 0.94,
          skinBase[2] * 0.94,
        );
      }
    }
  }

  // 6. Bottom-Left Inner [64..127, 128..255]: Concealed Undergarment/Stocking Leg Skin
  fillRect(out, 64, 128, 64, 128, 224, 180, 154);
  fillRect(out, 64, 128, 64, 48, 240, 212, 220);

  // 7. Bottom-Right Quadrant [128..255, 128..255]: Floor-Length Light Pink Crinoline Skirt + Black Lace Hem
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const vSkirt = (y - 128) / 127;
      const uSkirt = (x - 128) / 127;
      const pleatShade =
        0.92 +
        0.1 * Math.cos(uSkirt * Math.PI * 10) +
        0.03 * Math.sin(vSkirt * Math.PI * 3);
      const bellFalloff = 0.96 - 0.08 * vSkirt;
      let [r, g, b] = pinkFabric(pleatShade * bellFalloff);

      if (vSkirt >= 0.16 && vSkirt <= 0.58) {
        const sheen =
          1.03 + 0.03 * Math.sin(((vSkirt - 0.16) / 0.42) * Math.PI);
        r *= sheen;
        g *= sheen;
        b *= sheen;
      }

      if (y >= 228 && y <= 249) {
        const ly = y - 228;
        if (ly <= 2) {
          r = 18;
          g = 16;
          b = 20;
        } else if (ly >= 16) {
          r = 14;
          g = 13;
          b = 17;
        } else {
          const lx = x - 128;
          const diagA = (lx + ly) % 6 === 0 || (lx + ly) % 6 === 1;
          const diagB = (lx - ly + 128) % 6 === 0 || (lx - ly + 128) % 6 === 1;
          const floral = Math.hypot((lx % 12) - 6, ly - 9) < 3.2;
          if (diagA || diagB || floral) {
            r = 22;
            g = 19;
            b = 26;
          } else {
            r *= 0.88;
            g *= 0.88;
            b *= 0.88;
          }
        }
      } else if (y >= 250) {
        r = 36;
        g = 24;
        b = 30;
      }

      setPx(out, x, y, r, g, b);
    }
  }

  return out;
}

// =========================================================================
// Main Exported Builder
// =========================================================================

export async function buildMarieSkin(
  repoDir: string,
): Promise<{ dffBytes: number; height: number; minZ: number; maxZ: number }> {
  const envText = await Deno.readTextFile(join(repoDir, ".env"));
  const gta3Match = envText.match(/^GTA3=(.+)$/m);
  if (!gta3Match) throw new Error("GTA3 missing from .env");
  const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

  const vanillaMistyDff = await readGta3ImgEntry(gta3Dir, "misty.dff");
  const vanillaMistyTxd = decodeTxdTextures(
    await readGta3ImgEntry(gta3Dir, "misty.txd"),
  );
  const mistyHead128 = vanillaMistyTxd.get("misty128");
  if (!mistyHead128) {
    throw new Error("Missing vanilla misty128 texture inside misty.txd");
  }

  const parsed = parseRwChunk(vanillaMistyDff, 0);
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

  const bounds = buildMarieGeometry(clump, frameNames, partGeom);
  for (const pg of partGeom.values()) writeGeom(pg);

  const marieDff = serializeRwChunk(clump);
  parseRwChunk(marieDff, 0);

  const marieHeadPng = buildMarieHead256(mistyHead128);
  const marieBodyPng = buildMarieBody256();

  const dffOut = join(repoDir, "data", "models", "gta3.img", "misty.dff");
  const headPngOut = join(
    repoDir,
    "data",
    "models",
    "src",
    "misty",
    "misty128.png",
  );
  const bodyPngOut = join(
    repoDir,
    "data",
    "models",
    "src",
    "misty",
    "pros_xmisty.png",
  );
  await ensureDir(join(repoDir, "data", "models", "gta3.img"));
  await ensureDir(join(repoDir, "data", "models", "src", "misty"));
  await Deno.writeFile(dffOut, marieDff);
  await Deno.writeFile(
    headPngOut,
    await encodePngRgba(256, 256, marieHeadPng.data),
  );
  await Deno.writeFile(
    bodyPngOut,
    await encodePngRgba(256, 256, marieBodyPng.data),
  );

  return {
    dffBytes: marieDff.length,
    height: bounds.height,
    minZ: bounds.minZ,
    maxZ: bounds.maxZ,
  };
}

if (import.meta.main) {
  const res = await buildMarieSkin(Deno.cwd());
  console.log(
    `Built Marie: misty.dff (${res.dffBytes}B, Z=[${res.minZ.toFixed(3)}, ${res.maxZ.toFixed(3)}], h=${res.height.toFixed(3)}m), misty128.png, pros_xmisty.png`,
  );
}
