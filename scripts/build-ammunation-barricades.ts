/**
 * build-ammunation-barricades.ts
 *
 * Boards up both Ammu-Nation storefronts and smashes the Portland storefront glass:
 *  - data/models/gta3.img/ammuboards.txd     (wood2x4_a, wood2x4_b, wood_end_nail)
 *  - data/models/gta3.img/ammu_planks_ind.dff (ID 1269: weathered 2x4 planks across Portland door)
 *  - data/models/gta3.img/ammu_cluster_com.dff (ID 1270: cross-nailed 2x4 cluster across Staunton door)
 *  - data/models/gta3.img/maindragn.txd      (cloned from $GTA3 + appended gunwin_smashl, gunwin_smashr, gunwin_shard)
 *  - data/models/gta3.img/ind_maintglas.dff  (ID 605 override: jagged polygonal cutouts, alpha mask & 3D shards)
 *  - data/models/coll/generic.col            (idempotent COLL entries for 1269 & 1270)
 *  - data/maps/generic.IDE                   (registers IDs 1269 & 1270)
 *  - data/maps/industne/INDUSTNE.IPL         (places 1269 at Portland Ammu-Nation doorway)
 *  - data/maps/comnbtm/comNbtm.ipl           (places 1270 at Staunton Ammu-Nation doorway)
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";

const RW_VER = 0x0800ffff;
const PORTLAND_PLANKS_ID = 1269;
const STAUNTON_CLUSTER_ID = 1270;

const enc = new TextEncoder();
const dec = new TextDecoder();

// ============================================================================
// Binary & RenderWare Chunk Helpers
// ============================================================================
function u32(val: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val >>> 0, true);
  return b;
}

function f32s(vals: number[]): Uint8Array {
  const b = new Uint8Array(vals.length * 4);
  const dv = new DataView(b.buffer);
  for (let i = 0; i < vals.length; i++) dv.setFloat32(i * 4, vals[i], true);
  return b;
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

function rwChunk(type: number, payload: Uint8Array, ver = RW_VER): Uint8Array {
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, ver >>> 0, true);
  return concat([hdr, payload]);
}

function rwString(str: string, ver = RW_VER): Uint8Array {
  const raw = enc.encode(str);
  const paddedLen = Math.max(4, Math.ceil((raw.length + 1) / 4) * 4);
  const buf = new Uint8Array(paddedLen);
  buf.set(raw);
  return rwChunk(0x02, buf, ver);
}

function writeFixedCString(buf: Uint8Array, offset: number, str: string) {
  const bytes = enc.encode(str);
  buf.set(bytes.subarray(0, 31), offset);
}

function readGta3Dir(repoDir: string): string {
  const fromEnv = Deno.env.get("GTA3");
  if (fromEnv) return fromEnv.trim().replace(/^["']|["']$/g, "");
  const envText = Deno.readTextFileSync(join(repoDir, ".env"));
  const m = envText.match(/^GTA3=(.+)$/m);
  if (!m) throw new Error("GTA3 missing from .env");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isFile;
  } catch {
    return false;
  }
}

function readFromImgArchive(gta3Dir: string, entryName: string): Uint8Array {
  const dirBytes = Deno.readFileSync(join(gta3Dir, "models", "gta3.dir"));
  const imgFile = Deno.openSync(join(gta3Dir, "models", "gta3.img"), {
    read: true,
  });
  try {
    const target = entryName.toLowerCase();
    for (let i = 0; i + 32 <= dirBytes.length; i += 32) {
      const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset + i, 32);
      const off = dv.getUint32(0, true) * 2048;
      const sz = dv.getUint32(4, true) * 2048;
      const name = dec
        .decode(dirBytes.subarray(i + 8, i + 32))
        .replace(/\0.*/, "");
      if (name.toLowerCase() === target) {
        const buf = new Uint8Array(sz);
        imgFile.seekSync(off, Deno.SeekMode.Start);
        imgFile.readSync(buf);
        return buf;
      }
    }
    throw new Error(
      `${entryName} not found in ${join(gta3Dir, "models", "gta3.img")}`,
    );
  } finally {
    imgFile.close();
  }
}

// ============================================================================
// Deterministic Noise & Vector Math Helpers
// ============================================================================
function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function hash2d(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi, seed);
  const b = hash2d(xi + 1, yi, seed);
  const c = hash2d(xi, yi + 1, seed);
  const d = hash2d(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm(x: number, y: number, seed = 42, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

type Vec3 = [number, number, number];
type Vec2 = [number, number];

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = clamp01(((px - ax) * vx + (py - ay) * vy) / lenSq);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function pointInPolygon(px: number, py: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToPolygonEdge(px: number, py: number, poly: Vec2[]): number {
  let minD = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const d = distToSegment(
      px,
      py,
      poly[j][0],
      poly[j][1],
      poly[i][0],
      poly[i][1],
    );
    if (d < minD) minD = d;
  }
  return minD;
}

// ============================================================================
// 1. Procedural Weathered 2x4 Wood & Rusted Nail Textures (ammuboards.txd)
// ============================================================================
function generateWeatheredWoodRgba(variant: "bleached" | "dark"): Uint8Array {
  const W = 256;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);

  const knots: [number, number, number, number][] =
    variant === "bleached"
      ? [
          [72, 46, 22, 8],
          [194, 84, 18, 7],
        ]
      : [
          [44, 78, 20, 7],
          [160, 42, 24, 9],
        ];

  const baseR = variant === "bleached" ? 134 : 96;
  const baseG = variant === "bleached" ? 112 : 76;
  const baseB = variant === "bleached" ? 86 : 56;
  const seed = variant === "bleached" ? 511 : 829;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let kyWarp = 0;
      let knotDarken = 0;
      for (const [kx, ky, rx, ry] of knots) {
        const dx = (x - kx) / rx;
        const dy = (y - ky) / ry;
        const d = Math.hypot(dx, dy);
        if (d < 2.2) {
          kyWarp += Math.exp(-d * 1.4) * (y >= ky ? 1 : -1) * 7.5;
        }
        if (d < 1.0) {
          knotDarken = Math.max(knotDarken, (1 - d) * 0.62);
        }
      }

      const warp = fbm(x / 46, y / 18, seed, 3) * 8.0 + kyWarp;
      const ringCoord =
        (y + warp) * 0.34 + fbm(x / 22, y / 9, seed + 17, 2) * 2.2;
      const ring = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI);
      const fiber = fbm(x / 4.5, y / 24, seed + 33, 3);
      const grime = fbm(x / 36, y / 36, seed + 71, 3);

      const checkMask = fbm(x / 18, y / 2.2, seed + 111, 2);
      const isCheck =
        checkMask > 0.74 && fiber < 0.45 ? (checkMask - 0.74) * 3.8 : 0;

      const endDist = Math.min(x, W - 1 - x);
      const endSoak = endDist < 18 ? (1 - endDist / 18) * 0.32 : 0;

      const edgeDist = Math.min(y, H - 1 - y);
      const edgeShade = edgeDist < 6 ? 0.72 + (edgeDist / 6) * 0.28 : 1.0;

      const silverT =
        variant === "bleached" && grime > 0.56 ? (grime - 0.56) * 1.5 : 0;

      let r =
        baseR + (ring - 0.5) * 32 + (fiber - 0.5) * 24 - (grime - 0.5) * 20;
      let g =
        baseG + (ring - 0.5) * 27 + (fiber - 0.5) * 20 - (grime - 0.5) * 18;
      let b =
        baseB + (ring - 0.5) * 20 + (fiber - 0.5) * 15 - (grime - 0.5) * 14;

      r = r * (1 - silverT * 0.45) + 148 * (silverT * 0.45);
      g = g * (1 - silverT * 0.45) + 144 * (silverT * 0.45);
      b = b * (1 - silverT * 0.45) + 136 * (silverT * 0.45);

      const mult =
        (1 - knotDarken) *
        (1 - Math.min(0.65, isCheck)) *
        (1 - endSoak) *
        edgeShade;
      r *= mult;
      g *= mult;
      b *= mult;

      for (const nx of [20, 235]) {
        for (const ny of [38, 90]) {
          const rx = Math.abs(x - nx);
          const ry = y - ny;
          if (rx < 7 && ry >= -4 && ry < 38) {
            const drip =
              Math.exp(-rx * 0.45) * clamp01(1 - Math.max(0, ry) / 38) * 0.48;
            r = r * (1 - drip) + 72 * drip;
            g = g * (1 - drip) + 38 * drip;
            b = b * (1 - drip) + 22 * drip;
          }
        }
      }

      const idx = (y * W + x) * 4;
      rgba[idx + 0] = clampByte(r);
      rgba[idx + 1] = clampByte(g);
      rgba[idx + 2] = clampByte(b);
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function generateWoodEndAndNailRgba(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const n = fbm(x / 10, y / 10, 991, 3);
      if (y < 64) {
        const grit = hash2d(x, y, 777) * 16;
        const rust = n > 0.48 ? (n - 0.48) * 1.9 : 0;
        const r = 68 + rust * 54 + grit;
        const g = 58 + rust * 24 + grit * 0.8;
        const b = 52 + grit * 0.6;
        rgba[idx + 0] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
      } else {
        const d = Math.hypot((x - 64) * 0.8, (y - 96) * 1.4);
        const rings = 0.5 + 0.5 * Math.sin(d * 0.9 + n * 4.0);
        const shade = 74 + rings * 30 + (n - 0.5) * 18;
        rgba[idx + 0] = clampByte(shade + 14);
        rgba[idx + 1] = clampByte(shade);
        rgba[idx + 2] = clampByte(shade - 16);
      }
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

// ============================================================================
// 2. DFF Mesh Builder Helpers
// ============================================================================
interface MeshBuilder {
  verts: Vec3[];
  uvs: Vec2[];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
}

function addTri(
  m: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  uv0: Vec2,
  uv1: Vec2,
  uv2: Vec2,
  mat: number,
  c0: number,
  c1 = c0,
  c2 = c0,
) {
  const base = m.verts.length;
  m.verts.push(p0, p1, p2);
  m.uvs.push(uv0, uv1, uv2);
  m.prelit.push(c0, c1, c2);
  m.tris.push({ a: base, b: base + 1, c: base + 2, mat });
}

function addQuad(
  m: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  uv0: Vec2,
  uv1: Vec2,
  uv2: Vec2,
  uv3: Vec2,
  mat: number,
  c0: number,
  c1 = c0,
  c2 = c0,
  c3 = c0,
) {
  const base = m.verts.length;
  m.verts.push(p0, p1, p2, p3);
  m.uvs.push(uv0, uv1, uv2, uv3);
  m.prelit.push(c0, c1, c2, c3);
  m.tris.push({ a: base, b: base + 1, c: base + 2, mat });
  m.tris.push({ a: base, b: base + 2, c: base + 3, mat });
}

function addPlankSegment(
  m: MeshBuilder,
  a: Vec3,
  b: Vec3,
  outN: Vec3,
  width: number,
  thickness: number,
  faceMat: number,
  endMat: number,
  colorFace = 0xffdad5cc,
  colorSide = 0xffb6b0a6,
  uvRepeatU = 1.0,
) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir: Vec3 = [dx / len, dy / len, dz / len];

  const nLen = Math.hypot(outN[0], outN[1], outN[2]) || 1;
  const n0: Vec3 = [outN[0] / nLen, outN[1] / nLen, outN[2] / nLen];

  let sx = n0[1] * dir[2] - n0[2] * dir[1];
  let sy = n0[2] * dir[0] - n0[0] * dir[2];
  let sz = n0[0] * dir[1] - n0[1] * dir[0];
  const sLen = Math.hypot(sx, sy, sz) || 1;
  sx /= sLen;
  sy /= sLen;
  sz /= sLen;
  const side: Vec3 = [sx, sy, sz];

  const out: Vec3 = [
    dir[1] * side[2] - dir[2] * side[1],
    dir[2] * side[0] - dir[0] * side[2],
    dir[0] * side[1] - dir[1] * side[0],
  ];

  const hw = width * 0.5;
  const ht = thickness * 0.5;

  function pt(endPt: Vec3, sMul: number, oMul: number): Vec3 {
    return [
      endPt[0] + side[0] * (sMul * hw) + out[0] * (oMul * ht),
      endPt[1] + side[1] * (sMul * hw) + out[1] * (oMul * ht),
      endPt[2] + side[2] * (sMul * hw) + out[2] * (oMul * ht),
    ];
  }

  const afb = pt(a, -1, 1);
  const aft = pt(a, 1, 1);
  const abb = pt(a, -1, -1);
  const abt = pt(a, 1, -1);
  const bfb = pt(b, -1, 1);
  const bft = pt(b, 1, 1);
  const bbb = pt(b, -1, -1);
  const bbt = pt(b, 1, -1);

  const uMax = uvRepeatU;

  addQuad(
    m,
    afb,
    bfb,
    bft,
    aft,
    [0, 1],
    [uMax, 1],
    [uMax, 0],
    [0, 0],
    faceMat,
    colorFace,
  );
  addQuad(
    m,
    bbb,
    abb,
    abt,
    bbt,
    [0, 1],
    [uMax, 1],
    [uMax, 0],
    [0, 0],
    faceMat,
    colorSide,
  );
  addQuad(
    m,
    aft,
    bft,
    bbt,
    abt,
    [0, 0.35],
    [uMax, 0.35],
    [uMax, 0],
    [0, 0],
    faceMat,
    colorSide,
  );
  addQuad(
    m,
    abb,
    bbb,
    bfb,
    afb,
    [0, 0.35],
    [uMax, 0.35],
    [uMax, 0],
    [0, 0],
    faceMat,
    colorSide,
  );
  addQuad(
    m,
    abb,
    afb,
    aft,
    abt,
    [0.1, 0.95],
    [0.9, 0.95],
    [0.9, 0.55],
    [0.1, 0.55],
    endMat,
    colorSide,
  );
  addQuad(
    m,
    bfb,
    bbb,
    bbt,
    bft,
    [0.1, 0.95],
    [0.9, 0.95],
    [0.9, 0.55],
    [0.1, 0.55],
    endMat,
    colorSide,
  );
}

function addNailHead(
  m: MeshBuilder,
  pos: Vec3,
  outN: Vec3,
  matIdx: number,
  radius = 0.011,
  protrusion = 0.008,
) {
  const nLen = Math.hypot(outN[0], outN[1], outN[2]) || 1;
  const n: Vec3 = [outN[0] / nLen, outN[1] / nLen, outN[2] / nLen];
  const up: Vec3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u: Vec3 = [
    n[1] * up[2] - n[2] * up[1],
    n[2] * up[0] - n[0] * up[2],
    n[0] * up[1] - n[1] * up[0],
  ];
  const ul = Math.hypot(u[0], u[1], u[2]) || 1;
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const v: Vec3 = [
    n[1] * u[2] - n[2] * u[1],
    n[2] * u[0] - n[0] * u[2],
    n[0] * u[1] - n[1] * u[0],
  ];

  const c: Vec3 = [
    pos[0] + n[0] * protrusion,
    pos[1] + n[1] * protrusion,
    pos[2] + n[2] * protrusion,
  ];
  const p0: Vec3 = [
    pos[0] - u[0] * radius - v[0] * radius,
    pos[1] - u[1] * radius - v[1] * radius,
    pos[2] - u[2] * radius - v[2] * radius,
  ];
  const p1: Vec3 = [
    pos[0] + u[0] * radius - v[0] * radius,
    pos[1] + u[1] * radius - v[1] * radius,
    pos[2] + u[2] * radius - v[2] * radius,
  ];
  const p2: Vec3 = [
    pos[0] + u[0] * radius + v[0] * radius,
    pos[1] + u[1] * radius + v[1] * radius,
    pos[2] + u[2] * radius + v[2] * radius,
  ];
  const p3: Vec3 = [
    pos[0] - u[0] * radius + v[0] * radius,
    pos[1] - u[1] * radius + v[1] * radius,
    pos[2] - u[2] * radius + v[2] * radius,
  ];
  const uv0: Vec2 = [0.2, 0.1];
  const uv1: Vec2 = [0.8, 0.1];
  const uv2: Vec2 = [0.5, 0.4];
  const col = 0xff705446;
  addTri(m, p0, p1, c, uv0, uv1, uv2, matIdx, col);
  addTri(m, p1, p2, c, uv0, uv1, uv2, matIdx, col);
  addTri(m, p2, p3, c, uv0, uv1, uv2, matIdx, col);
  addTri(m, p3, p0, c, uv0, uv1, uv2, matIdx, col);
}

function buildMaterialChunk(
  texName: string,
  maskName = "",
  specular = 0.05,
): Uint8Array {
  const matStruct = new Uint8Array(28);
  const mdv = new DataView(matStruct.buffer);
  mdv.setUint32(0, 0, true);
  mdv.setUint32(4, 0xffffffff, true);
  mdv.setUint32(8, 0, true);
  mdv.setUint32(12, 1, true);
  mdv.setFloat32(16, 1.0, true);
  mdv.setFloat32(20, specular, true);
  mdv.setFloat32(24, 1.0, true);

  const texStruct = u32(0x1102);
  const texChunk = rwChunk(
    0x06,
    concat([
      rwChunk(0x01, texStruct),
      rwString(texName),
      rwString(maskName),
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );

  return rwChunk(
    0x07,
    concat([
      rwChunk(0x01, matStruct),
      texChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

function serializeDff(
  frameName: string,
  m: MeshBuilder,
  materials: { texName: string; maskName?: string; specular?: number }[],
): Uint8Array {
  const nVert = m.verts.length;
  const nTri = m.tris.length;
  const geomStructSize =
    28 + nVert * 4 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12;
  const geomStruct = new Uint8Array(geomStructSize);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, 0x0001002c, true);
  gdv.setUint32(4, nTri, true);
  gdv.setUint32(8, nVert, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nVert; i++) {
    gdv.setUint32(q, m.prelit[i] >>> 0, true);
    q += 4;
  }
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, m.uvs[i][0], true);
    gdv.setFloat32(q + 4, m.uvs[i][1], true);
    q += 8;
  }
  for (const t of m.tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const [x, y, z] of m.verts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const rad = Math.max(
    0.5,
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 0.05,
  );

  gdv.setFloat32(q, cx, true);
  gdv.setFloat32(q + 4, cy, true);
  gdv.setFloat32(q + 8, cz, true);
  gdv.setFloat32(q + 12, rad, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, m.verts[i][0], true);
    gdv.setFloat32(q + 4, m.verts[i][1], true);
    gdv.setFloat32(q + 8, m.verts[i][2], true);
    q += 12;
  }

  const matListStruct = new Uint8Array(4 + materials.length * 4);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, materials.length, true);
  for (let i = 0; i < materials.length; i++) mldv.setInt32(4 + i * 4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([
      rwChunk(0x01, matListStruct),
      ...materials.map((mat) =>
        buildMaterialChunk(
          mat.texName,
          mat.maskName ?? "",
          mat.specular ?? 0.05,
        ),
      ),
    ]),
  );

  const splits: number[][] = Array.from({ length: materials.length }, () => []);
  for (const t of m.tris) {
    splits[t.mat].push(t.a, t.b, t.c);
  }
  const activeSplits = splits
    .map((indices, matIdx) => ({ matIdx, indices }))
    .filter((s) => s.indices.length > 0);
  const totalIndices = activeSplits.reduce((s, a) => s + a.indices.length, 0);
  const binMeshBytes = new Uint8Array(
    12 + activeSplits.reduce((s, a) => s + 8 + a.indices.length * 4, 0),
  );
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, activeSplits.length, true);
  bdv.setUint32(8, totalIndices, true);
  let bo = 12;
  for (const sp of activeSplits) {
    bdv.setUint32(bo, sp.indices.length, true);
    bdv.setUint32(bo + 4, sp.matIdx, true);
    bo += 8;
    for (const idx of sp.indices) {
      bdv.setUint32(bo, idx, true);
      bo += 4;
    }
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );
  const geometryChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]),
  );
  const geomListChunk = rwChunk(
    0x1a,
    concat([rwChunk(0x01, u32(1)), geometryChunk]),
  );

  const frameStruct = concat([
    u32(1),
    f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    u32(0xffffffff),
    u32(0),
  ]);
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode(frameName)));
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, frameStruct), frameExt]),
  );

  const atomicStruct = concat([u32(0), u32(0), u32(5), u32(0)]);
  const atomicExt = rwChunk(0x03, rwChunk(0x120, u32(0)));
  const atomicChunk = rwChunk(
    0x14,
    concat([rwChunk(0x01, atomicStruct), atomicExt]),
  );

  return rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(1)),
      frameListChunk,
      geomListChunk,
      atomicChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

// ============================================================================
// 3. Portland Weathered 2x4 Planks DFF (ammu_planks_ind, ID 1269)
// Placed at (1065.77, -395.16, 15.28)
// Doorway opening: Y in [-0.795 .. +0.787], Z in [-1.149 .. +1.153], wall face X = 0.0
// ============================================================================
function buildPortlandPlanksDff(): Uint8Array {
  const m: MeshBuilder = { verts: [], uvs: [], prelit: [], tris: [] };

  const planks: {
    y0: number;
    z0: number;
    y1: number;
    z1: number;
    xMid: number;
    width: number;
    thick: number;
    mat: number;
    col: number;
  }[] = [
    // Bottom kick plank resting near sill threshold
    {
      y0: -0.96,
      z0: -1.04,
      y1: 0.95,
      z1: -0.98,
      xMid: -0.024,
      width: 0.125,
      thick: 0.048,
      mat: 0,
      col: 0xffd2ccc2,
    },
    // Lower knee plank tilted the opposite way
    {
      y0: -0.93,
      z0: -0.71,
      y1: 0.99,
      z1: -0.78,
      xMid: -0.022,
      width: 0.12,
      thick: 0.046,
      mat: 1,
      col: 0xffc6bfb4,
    },
    // Mid-low plank
    {
      y0: -0.98,
      z0: -0.42,
      y1: 0.95,
      z1: -0.37,
      xMid: -0.026,
      width: 0.125,
      thick: 0.048,
      mat: 0,
      col: 0xffded8ce,
    },
    // Mid-waist heavy plank
    {
      y0: -0.95,
      z0: -0.08,
      y1: 1.0,
      z1: -0.01,
      xMid: -0.028,
      width: 0.13,
      thick: 0.05,
      mat: 1,
      col: 0xffccc5b8,
    },
    // Overlapping shorter splint nailed hastily across center gap
    {
      y0: -0.84,
      z0: 0.15,
      y1: 0.88,
      z1: 0.28,
      xMid: -0.068,
      width: 0.11,
      thick: 0.042,
      mat: 0,
      col: 0xffe4ded4,
    },
    // Upper chest plank
    {
      y0: -0.97,
      z0: 0.5,
      y1: 0.96,
      z1: 0.43,
      xMid: -0.024,
      width: 0.122,
      thick: 0.046,
      mat: 1,
      col: 0xffc8c1b6,
    },
    // Upper header plank
    {
      y0: -0.94,
      z0: 0.78,
      y1: 0.98,
      z1: 0.85,
      xMid: -0.026,
      width: 0.125,
      thick: 0.048,
      mat: 0,
      col: 0xffd6d0c4,
    },
    // Top lintel plank sealing top doorway edge
    {
      y0: -0.97,
      z0: 1.06,
      y1: 0.95,
      z1: 1.01,
      xMid: -0.024,
      width: 0.12,
      thick: 0.046,
      mat: 1,
      col: 0xffc4bdb2,
    },
  ];

  const outN: Vec3 = [-1, 0, 0];
  for (const p of planks) {
    addPlankSegment(
      m,
      [p.xMid, p.y0, p.z0],
      [p.xMid, p.y1, p.z1],
      outN,
      p.width,
      p.thick,
      p.mat,
      2,
      p.col,
      0xff9c968c,
      1.25,
    );
    const frontX = p.xMid - p.thick * 0.5;
    for (const t of [0.06, 0.94]) {
      const ny = p.y0 + (p.y1 - p.y0) * t;
      const nz = p.z0 + (p.z1 - p.z0) * t;
      addNailHead(m, [frontX, ny, nz + 0.024], outN, 2, 0.011, 0.008);
      addNailHead(m, [frontX, ny, nz - 0.024], outN, 2, 0.011, 0.008);
    }
  }

  return serializeDff("ammu_planks_ind", m, [
    { texName: "wood2x4_a" },
    { texName: "wood2x4_b" },
    { texName: "wood_end_nail" },
  ]);
}

// ============================================================================
// 4. Staunton Cross-Nailed Doorway Cluster DFF (ammu_cluster_com, ID 1270)
// Placed at (352.01, -711.46, 26.48) rotated 180 deg Z (0, 0, 1, 0) to face North
// Doorway opening: X in [-0.801 .. +0.793], Z in [-1.154 .. +1.148], wall face Y = 0.0
// ============================================================================
function buildStauntonClusterDff(): Uint8Array {
  const m: MeshBuilder = { verts: [], uvs: [], prelit: [], tris: [] };
  const outN: Vec3 = [0, -1, 0];

  interface Beam {
    a: Vec3;
    b: Vec3;
    width: number;
    thick: number;
    mat: number;
    col: number;
    nailsAt: number[];
  }

  const beams: Beam[] = [
    // Layer 1: Vertical jamb cleats (anchored into masonry piers full height)
    {
      a: [-0.87, -0.025, -1.12],
      b: [-0.87, -0.025, 1.12],
      width: 0.115,
      thick: 0.048,
      mat: 1,
      col: 0xffbab3a8,
      nailsAt: [0.1, 0.36, 0.62, 0.9],
    },
    {
      a: [0.87, -0.025, -1.12],
      b: [0.87, -0.025, 1.12],
      width: 0.115,
      thick: 0.048,
      mat: 1,
      col: 0xffbab3a8,
      nailsAt: [0.1, 0.36, 0.62, 0.9],
    },
    // Top & bottom lock headers spanning cleats flush with lintel and sill
    {
      a: [-0.97, -0.032, 1.05],
      b: [0.96, -0.032, 1.02],
      width: 0.12,
      thick: 0.046,
      mat: 0,
      col: 0xffd2ccc2,
      nailsAt: [0.05, 0.95],
    },
    {
      a: [-0.96, -0.032, -1.03],
      b: [0.97, -0.032, -1.01],
      width: 0.12,
      thick: 0.046,
      mat: 0,
      col: 0xffd2ccc2,
      nailsAt: [0.05, 0.95],
    },

    // Layer 2: Upper X-brace crossed beams
    {
      a: [-0.95, -0.072, 1.07],
      b: [0.93, -0.072, -0.08],
      width: 0.122,
      thick: 0.046,
      mat: 0,
      col: 0xffddd7cd,
      nailsAt: [0.06, 0.5, 0.94],
    },
    {
      a: [-0.93, -0.116, -0.05],
      b: [0.95, -0.116, 1.06],
      width: 0.122,
      thick: 0.046,
      mat: 1,
      col: 0xffc6bfb2,
      nailsAt: [0.06, 0.48, 0.52, 0.94],
    },

    // Layer 2: Lower X-brace crossed beams
    {
      a: [-0.95, -0.072, 0.06],
      b: [0.94, -0.072, -1.05],
      width: 0.122,
      thick: 0.046,
      mat: 1,
      col: 0xffc9c2b6,
      nailsAt: [0.06, 0.5, 0.94],
    },
    {
      a: [-0.94, -0.116, -1.04],
      b: [0.94, -0.116, 0.07],
      width: 0.122,
      thick: 0.046,
      mat: 0,
      col: 0xffdcd6cc,
      nailsAt: [0.06, 0.48, 0.52, 0.94],
    },

    // Layer 3: Front cross-nailed lock bars & diagonal gusset cluster
    {
      a: [-0.98, -0.158, 0.02],
      b: [0.97, -0.158, -0.02],
      width: 0.13,
      thick: 0.044,
      mat: 0,
      col: 0xffe4ded4,
      nailsAt: [0.05, 0.14, 0.5, 0.86, 0.95],
    },
    {
      a: [-0.66, -0.158, 0.46],
      b: [0.68, -0.158, 0.58],
      width: 0.11,
      thick: 0.042,
      mat: 1,
      col: 0xffccc5b9,
      nailsAt: [0.1, 0.47, 0.53, 0.9],
    },
    {
      a: [-0.68, -0.158, -0.56],
      b: [0.66, -0.158, -0.45],
      width: 0.11,
      thick: 0.042,
      mat: 1,
      col: 0xffc8c0b4,
      nailsAt: [0.1, 0.47, 0.53, 0.9],
    },
  ];

  for (const b of beams) {
    addPlankSegment(
      m,
      b.a,
      b.b,
      outN,
      b.width,
      b.thick,
      b.mat,
      2,
      b.col,
      0xff989288,
      1.3,
    );
    const frontY = b.a[1] - b.thick * 0.5;
    for (const t of b.nailsAt) {
      const nx = b.a[0] + (b.b[0] - b.a[0]) * t;
      const nz = b.a[2] + (b.b[2] - b.a[2]) * t;
      addNailHead(m, [nx - 0.018, frontY, nz + 0.018], outN, 2, 0.011, 0.008);
      addNailHead(m, [nx + 0.018, frontY, nz - 0.018], outN, 2, 0.011, 0.008);
    }
  }

  return serializeDff("ammu_cluster_com", m, [
    { texName: "wood2x4_a" },
    { texName: "wood2x4_b" },
    { texName: "wood_end_nail" },
  ]);
}

// ============================================================================
// 5. Portland Smashed Glass Textures + Alpha Mask + 3D Cutout Shards
// ============================================================================
function extractTextureFromTxdRgba(
  txdBytes: Uint8Array,
  targetName: string,
): { width: number; height: number; rgba: Uint8Array } {
  const dv = new DataView(
    txdBytes.buffer,
    txdBytes.byteOffset,
    txdBytes.byteLength,
  );
  const end = 12 + dv.getUint32(4, true);
  let p = 12;
  while (p + 12 <= end) {
    const ct = dv.getUint32(p, true);
    const cs = dv.getUint32(p + 4, true);
    if (ct === 0x15) {
      const s = p + 24;
      const name = dec
        .decode(txdBytes.subarray(s + 8, s + 40))
        .replace(/\0.*/, "");
      if (name.toLowerCase() === targetName.toLowerCase()) {
        const w = dv.getUint16(s + 80, true);
        const h = dv.getUint16(s + 82, true);
        const bpp = txdBytes[s + 84];
        const rgba = new Uint8Array(w * h * 4);
        if (bpp === 8) {
          // RW PC PAL8 palette stores R, G, B, A bytes in order
          const palOff = s + 88;
          const pxOff = palOff + 1024 + 4;
          for (let i = 0; i < w * h; i++) {
            const idx = txdBytes[pxOff + i];
            const po = palOff + idx * 4;
            rgba[i * 4 + 0] = txdBytes[po + 0]; // R
            rgba[i * 4 + 1] = txdBytes[po + 1]; // G
            rgba[i * 4 + 2] = txdBytes[po + 2]; // B
            rgba[i * 4 + 3] = txdBytes[po + 3]; // A
          }
          return { width: w, height: h, rgba };
        }
        if (bpp === 32) {
          const pxOff = s + 92;
          for (let i = 0; i < w * h; i++) {
            rgba[i * 4 + 0] = txdBytes[pxOff + i * 4 + 2];
            rgba[i * 4 + 1] = txdBytes[pxOff + i * 4 + 1];
            rgba[i * 4 + 2] = txdBytes[pxOff + i * 4 + 0];
            rgba[i * 4 + 3] = txdBytes[pxOff + i * 4 + 3];
          }
          return { width: w, height: h, rgba };
        }
      }
    }
    p += 12 + cs;
  }
  throw new Error(`Texture ${targetName} not found in TXD`);
}

function upscaleRgba2x(
  src: Uint8Array,
  sw: number,
  sh: number,
): { width: number; height: number; rgba: Uint8Array } {
  const dw = sw * 2;
  const dh = sh * 2;
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.max(0, Math.min(sh - 1.001, (y + 0.5) / 2 - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.max(0, Math.min(sw - 1.001, (x + 0.5) / 2 - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;
      const dst = (y * dw + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v00 = src[(y0 * sw + x0) * 4 + c];
        const v10 = src[(y0 * sw + x1) * 4 + c];
        const v01 = src[(y1 * sw + x0) * 4 + c];
        const v11 = src[(y1 * sw + x1) * 4 + c];
        const v =
          (v00 * (1 - fx) + v10 * fx) * (1 - fy) +
          (v01 * (1 - fx) + v11 * fx) * fy;
        out[dst + c] = clampByte(v);
      }
    }
  }
  return { width: dw, height: dh, rgba: out };
}

interface GlassHoleSpec {
  center: Vec2;
  /** Organic asymmetric shattered plate-glass polygon in UV [0..1]^2 */
  poly: Vec2[];
  /** Radiating spiderweb fracture arms [u0, v0, u1, v1] */
  cracks: [number, number, number, number][];
}

function makeAsymmetricGlassHole(
  cu: number,
  cv: number,
  anglesAndRadii: [number, number][],
  rx: number,
  ry: number,
  clampMaxV = 0.985,
): Vec2[] {
  return anglesAndRadii.map(([deg, rScale]) => {
    const rad = (deg * Math.PI) / 180;
    return [
      Math.max(0.02, Math.min(0.98, cu + Math.cos(rad) * rx * rScale)),
      Math.max(0.02, Math.min(clampMaxV, cv + Math.sin(rad) * ry * rScale)),
    ];
  });
}

function makeRadialCracks(
  poly: Vec2[],
  cu: number,
  cv: number,
  reachMin: number,
  reachMax: number,
  seed: number,
): [number, number, number, number][] {
  const segs: [number, number, number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    // Emit primary radial cracks mostly from deep outward notches
    if (hash2d(i, seed, 19) < 0.35) continue;
    const [pu, pv] = poly[i];
    const du = pu - cu;
    const dv = pv - cv;
    const len = Math.hypot(du, dv) || 0.05;
    const ux = du / len;
    const uy = dv / len;
    const reach = reachMin + hash2d(i, seed, 44) * (reachMax - reachMin);
    const midU = clamp01(
      pu + ux * reach * 0.52 + (hash2d(i, seed, 55) - 0.5) * 0.04,
    );
    const midV = clamp01(
      pv + uy * reach * 0.52 + (hash2d(i, seed, 66) - 0.5) * 0.04,
    );
    const endU = clamp01(
      midU + ux * reach * 0.58 + (hash2d(i, seed, 77) - 0.5) * 0.05,
    );
    const endV = clamp01(
      midV + uy * reach * 0.58 + (hash2d(i, seed, 88) - 0.5) * 0.05,
    );
    segs.push([pu, pv, midU, midV]);
    segs.push([midU, midV, endU, endV]);
    if (i + 1 < poly.length && hash2d(i, seed, 99) > 0.55) {
      const [pu2, pv2] = poly[i + 1];
      const du2 = pu2 - cu;
      const dv2 = pv2 - cv;
      const l2 = Math.hypot(du2, dv2) || 0.05;
      const r2 = reachMin + hash2d(i + 1, seed, 44) * (reachMax - reachMin);
      const midU2 = clamp01(pu2 + (du2 / l2) * r2 * 0.48);
      const midV2 = clamp01(pv2 + (dv2 / l2) * r2 * 0.48);
      segs.push([midU, midV, midU2, midV2]);
    }
  }
  return segs;
}

function getPortlandWindowHoles(): {
  left: GlassHoleSpec[];
  right: GlassHoleSpec[];
} {
  // Left bay (next to boarded doorway): wide jagged blowout chewing through center/'N'/AMMUNITION down to sill
  const lMainPoly = makeAsymmetricGlassHole(
    0.46,
    0.66,
    [
      [12, 1.05],
      [28, 0.72],
      [48, 1.18],
      [76, 1.24],
      [98, 0.88],
      [118, 1.26],
      [144, 0.82],
      [166, 1.12],
      [188, 0.64],
      [212, 1.04],
      [234, 0.78],
      [256, 1.12],
      [278, 0.58],
      [304, 0.96],
      [332, 0.74],
      [350, 1.14],
    ],
    0.26,
    0.24,
    0.97,
  );
  // Smaller irregular bullet/brick punch high on upper-right edge
  const lTopPoly = makeAsymmetricGlassHole(
    0.78,
    0.27,
    [
      [18, 1.1],
      [52, 0.65],
      [88, 1.15],
      [124, 0.72],
      [162, 0.98],
      [205, 0.62],
      [246, 1.18],
      [292, 0.7],
      [335, 1.05],
    ],
    0.11,
    0.12,
  );

  // Right bay: large lower-right smash all the way toward bottom frame + mid-left cracked blowout
  const rMainPoly = makeAsymmetricGlassHole(
    0.58,
    0.69,
    [
      [8, 1.18],
      [34, 0.86],
      [60, 1.24],
      [88, 1.12],
      [112, 0.94],
      [136, 1.22],
      [158, 0.72],
      [182, 1.08],
      [208, 0.68],
      [236, 1.05],
      [264, 0.62],
      [292, 0.98],
      [318, 0.74],
      [342, 1.15],
    ],
    0.27,
    0.24,
    0.975,
  );
  const rLeftPoly = makeAsymmetricGlassHole(
    0.27,
    0.4,
    [
      [10, 1.06],
      [48, 0.64],
      [92, 1.12],
      [134, 0.74],
      [176, 1.16],
      [216, 0.62],
      [260, 1.04],
      [310, 0.68],
    ],
    0.12,
    0.12,
  );

  return {
    left: [
      {
        center: [0.46, 0.66],
        poly: lMainPoly,
        cracks: makeRadialCracks(lMainPoly, 0.46, 0.66, 0.08, 0.28, 101),
      },
      {
        center: [0.78, 0.27],
        poly: lTopPoly,
        cracks: makeRadialCracks(lTopPoly, 0.78, 0.27, 0.06, 0.18, 202),
      },
    ],
    right: [
      {
        center: [0.58, 0.69],
        poly: rMainPoly,
        cracks: makeRadialCracks(rMainPoly, 0.58, 0.69, 0.08, 0.26, 303),
      },
      {
        center: [0.27, 0.4],
        poly: rLeftPoly,
        cracks: makeRadialCracks(rLeftPoly, 0.27, 0.4, 0.06, 0.18, 404),
      },
    ],
  };
}

function generateSmashedGlassRgba(
  base256: Uint8Array,
  holes: GlassHoleSpec[],
  grimeSeed: number,
): Uint8Array {
  const W = 256;
  const H = 256;
  const out = new Uint8Array(base256);

  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const idx = (y * W + x) * 4;

      // Subtle grime & rain-streaked shopfront dust
      const grime = fbm(u * 10, v * 5, grimeSeed, 3);
      out[idx + 0] = clampByte(out[idx + 0] * (0.94 + grime * 0.08));
      out[idx + 1] = clampByte(out[idx + 1] * (0.94 + grime * 0.08));
      out[idx + 2] = clampByte(out[idx + 2] * (0.96 + grime * 0.06));

      let insideHole = false;
      let minHoleEdgeDist = Infinity;
      for (const h of holes) {
        if (pointInPolygon(u, v, h.poly)) {
          insideHole = true;
          break;
        }
        const d = distToPolygonEdge(u, v, h.poly);
        if (d < minHoleEdgeDist) minHoleEdgeDist = d;
      }

      if (insideHole) {
        out[idx + 3] = 0;
        continue;
      }

      // Crisp thin sheared-glass thickness rim around broken polygon edge
      if (minHoleEdgeDist < 0.009) {
        const rimT = 1 - minHoleEdgeDist / 0.009;
        out[idx + 0] = clampByte(
          out[idx + 0] * (1 - rimT * 0.65) + 220 * (rimT * 0.65),
        );
        out[idx + 1] = clampByte(
          out[idx + 1] * (1 - rimT * 0.65) + 234 * (rimT * 0.65),
        );
        out[idx + 2] = clampByte(
          out[idx + 2] * (1 - rimT * 0.65) + 242 * (rimT * 0.65),
        );
        out[idx + 3] = clampByte(Math.max(out[idx + 3], 195 * rimT));
      }

      // Radial spiderweb fracture lines
      let minCrack = Infinity;
      for (const h of holes) {
        for (const [u0, v0, u1, v1] of h.cracks) {
          const d = distToSegment(u, v, u0, v0, u1, v1);
          if (d < minCrack) minCrack = d;
        }
      }
      if (minCrack < 0.0055) {
        const cT = 1 - minCrack / 0.0055;
        if (minCrack < 0.0018) {
          out[idx + 0] = clampByte(out[idx + 0] * 0.42);
          out[idx + 1] = clampByte(out[idx + 1] * 0.46);
          out[idx + 2] = clampByte(out[idx + 2] * 0.52);
          out[idx + 3] = clampByte(Math.max(out[idx + 3], 165));
        } else {
          out[idx + 0] = clampByte(
            out[idx + 0] * (1 - cT * 0.5) + 218 * (cT * 0.5),
          );
          out[idx + 1] = clampByte(
            out[idx + 1] * (1 - cT * 0.5) + 234 * (cT * 0.5),
          );
          out[idx + 2] = clampByte(
            out[idx + 2] * (1 - cT * 0.5) + 244 * (cT * 0.5),
          );
          out[idx + 3] = clampByte(Math.max(out[idx + 3], 150 * cT));
        }
      }
    }
  }
  return out;
}

function generateGlassShardRgba(): Uint8Array {
  const W = 64;
  const H = 64;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const u = x / (W - 1);
      const v = y / (H - 1);
      // Semi-transparent pale icy plate glass with gleaming sheared rim highlight
      const rimGlint = Math.max(
        Math.pow(clamp01(1 - Math.abs(u - 0.5) * 2.2), 2),
        Math.pow(clamp01(1 - v), 3),
      );
      const frost = fbm(u * 8, v * 8, 555, 2);
      rgba[idx + 0] = clampByte(184 + rimGlint * 56 + frost * 16);
      rgba[idx + 1] = clampByte(206 + rimGlint * 40 + frost * 16);
      rgba[idx + 2] = clampByte(220 + rimGlint * 30 + frost * 14);
      rgba[idx + 3] = clampByte(62 + rimGlint * 108 + (1 - v) * 22);
    }
  }
  return rgba;
}

function insetPoly(poly: Vec2[], center: Vec2, scale: number): Vec2[] {
  return poly.map(([u, v]) => [
    center[0] + (u - center[0]) * scale,
    center[1] + (v - center[1]) * scale,
  ]);
}

function addDoubleSidedTri(
  m: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  uv0: Vec2,
  uv1: Vec2,
  uv2: Vec2,
  mat: number,
  colFront: number,
  colBack: number,
) {
  addTri(m, p0, p1, p2, uv0, uv1, uv2, mat, colFront);
  addTri(m, p0, p2, p1, uv0, uv2, uv1, mat, colBack);
}

function buildSmashedGlassDff(holes: {
  left: GlassHoleSpec[];
  right: GlassHoleSpec[];
}): Uint8Array {
  const m: MeshBuilder = { verts: [], uvs: [], prelit: [], tris: [] };

  const xGlass = -0.0001;
  const zTop = 1.3868;
  const zBot = -1.3852;
  const bays: {
    yLeft: number;
    yRight: number;
    mat: number;
    holes: GlassHoleSpec[];
    seed: number;
  }[] = [
    { yLeft: 3.6872, yRight: -0.04, mat: 0, holes: holes.left, seed: 101 },
    { yLeft: -0.04, yRight: -3.6868, mat: 1, holes: holes.right, seed: 303 },
  ];

  const cols = 30;
  const rows = 24;
  const glassCol = 0xffccc8bc;

  for (const bay of bays) {
    const insetHoles = bay.holes.map((h) => insetPoly(h.poly, h.center, 0.88));

    const uvToWorld = (u: number, v: number, xOff = 0): Vec3 => [
      xGlass + xOff,
      bay.yLeft + (bay.yRight - bay.yLeft) * u,
      zTop + (zBot - zTop) * v,
    ];

    // 1. Subdivided bay mesh skipping triangles completely inside inset hole polygons
    for (let r = 0; r < rows; r++) {
      const v0 = r / rows;
      const v1 = (r + 1) / rows;
      for (let c = 0; c < cols; c++) {
        const u0 = c / cols;
        const u1 = (c + 1) / cols;

        const triPairs: [Vec2, Vec2, Vec2][] = [
          [
            [u0, v0],
            [u0, v1],
            [u1, v1],
          ],
          [
            [u0, v0],
            [u1, v1],
            [u1, v0],
          ],
        ];
        for (const [t0, t1, t2] of triPairs) {
          const allInside = [t0, t1, t2].every(([tu, tv]) =>
            insetHoles.some((ip) => pointInPolygon(tu, tv, ip)),
          );
          if (allInside) continue;
          addTri(
            m,
            uvToWorld(t0[0], t0[1]),
            uvToWorld(t1[0], t1[1]),
            uvToWorld(t2[0], t2[1]),
            t0,
            t1,
            t2,
            bay.mat,
            glassCol,
          );
        }
      }
    }

    // 2. Crisp translucent 3D jagged glass splinters jutting gently from select rim teeth
    for (let hi = 0; hi < bay.holes.length; hi++) {
      const h = bay.holes[hi];
      const n = h.poly.length;
      for (let i = 0; i < n; i++) {
        if (hash2d(i, hi + bay.seed, 107) < 0.35) continue;
        const prev = h.poly[(i - 1 + n) % n];
        const cur = h.poly[i];
        const next = h.poly[(i + 1) % n];

        const du = h.center[0] - cur[0];
        const dv = h.center[1] - cur[1];
        const dLen = Math.hypot(du, dv) || 0.05;
        const inU = du / dLen;
        const inV = dv / dLen;

        // Narrow base tucked cleanly along the rim edge
        const baseA: Vec2 = [
          clamp01(cur[0] + (prev[0] - cur[0]) * 0.28 - inU * 0.008),
          clamp01(cur[1] + (prev[1] - cur[1]) * 0.28 - inV * 0.008),
        ];
        const baseB: Vec2 = [
          clamp01(cur[0] + (next[0] - cur[0]) * 0.28 - inU * 0.008),
          clamp01(cur[1] + (next[1] - cur[1]) * 0.28 - inV * 0.008),
        ];

        const tipDist = 0.016 + hash2d(i, hi + bay.seed, 121) * 0.028;
        const tipUV: Vec2 = [
          clamp01(
            cur[0] + inU * tipDist + (hash2d(i, bay.seed, 131) - 0.5) * 0.012,
          ),
          clamp01(
            cur[1] + inV * tipDist + (hash2d(i, bay.seed, 141) - 0.5) * 0.012,
          ),
        ];
        const dirSign = i % 2 === 0 ? -1 : 1;
        const xTilt = dirSign * (0.024 + hash2d(i, bay.seed, 151) * 0.042);

        const pA = uvToWorld(baseA[0], baseA[1], 0.0);
        const pB = uvToWorld(baseB[0], baseB[1], 0.0);
        const pTip = uvToWorld(tipUV[0], tipUV[1], xTilt);

        addDoubleSidedTri(
          m,
          pA,
          pB,
          pTip,
          [0.12, 0.92],
          [0.88, 0.92],
          [0.5, 0.08],
          2,
          0xffd8e8f2,
          0xffaec2ce,
        );
      }
    }

    // 3. Fallen translucent glass shard splinters along the lower window sill
    for (let s = 0; s < 14; s++) {
      const su = 0.1 + hash2d(s, bay.seed, 211) * 0.8;
      const sx = -0.1 + hash2d(s, bay.seed, 222) * 0.14;
      const sz = zBot + 0.01 + hash2d(s, bay.seed, 233) * 0.012;
      const ang = hash2d(s, bay.seed, 244) * Math.PI * 2;
      const len = 0.075 + hash2d(s, bay.seed, 255) * 0.095;
      const wid = 0.038 + hash2d(s, bay.seed, 266) * 0.055;
      const sy = bay.yLeft + (bay.yRight - bay.yLeft) * su;

      const c1: Vec3 = [
        sx + Math.cos(ang) * len * 0.5,
        sy + Math.sin(ang) * len * 0.5,
        sz + 0.006,
      ];
      const c2: Vec3 = [
        sx - Math.cos(ang) * len * 0.4 + Math.sin(ang) * wid * 0.5,
        sy - Math.sin(ang) * len * 0.4 - Math.cos(ang) * wid * 0.5,
        sz,
      ];
      const c3: Vec3 = [
        sx - Math.cos(ang) * len * 0.4 - Math.sin(ang) * wid * 0.5,
        sy - Math.sin(ang) * len * 0.4 + Math.cos(ang) * wid * 0.5,
        sz + 0.01,
      ];

      addDoubleSidedTri(
        m,
        c1,
        c2,
        c3,
        [0.5, 0.08],
        [0.1, 0.9],
        [0.9, 0.9],
        2,
        0xffd8e8f2,
        0xffaec2ce,
      );
    }
  }

  return serializeDff("ind_maintglas", m, [
    { texName: "gunwin_smashl", specular: 0.18 },
    { texName: "gunwin_smashr", specular: 0.18 },
    { texName: "gunwin_shard", specular: 0.45 },
  ]);
}

// ============================================================================
// 6. RenderWare 3.2 (0x0800ffff) Texture Append into maindragn.txd
// ============================================================================
interface RgbaTextureSpec {
  name: string;
  width: number;
  height: number;
  rgba: Uint8Array;
}

function buildRw32TextureNative(
  tex: RgbaTextureSpec,
  ver = RW_VER,
): Uint8Array {
  const pixelBytes = tex.width * tex.height * 4;
  const structPayload = new Uint8Array(88 + 4 + pixelBytes);
  const sdv = new DataView(structPayload.buffer);

  sdv.setUint32(0, 8, true);
  sdv.setUint32(4, 0x1102, true);
  writeFixedCString(structPayload, 8, tex.name);
  writeFixedCString(structPayload, 40, "");
  sdv.setUint32(72, 0x0500, true);
  sdv.setUint32(76, 1, true);
  sdv.setUint16(80, tex.width, true);
  sdv.setUint16(82, tex.height, true);
  structPayload[84] = 32;
  structPayload[85] = 1;
  structPayload[86] = 4;
  structPayload[87] = 0;
  sdv.setUint32(88, pixelBytes, true);

  for (let i = 0; i < tex.width * tex.height; i++) {
    const src = i * 4;
    const dst = 92 + src;
    structPayload[dst + 0] = tex.rgba[src + 2]; // B
    structPayload[dst + 1] = tex.rgba[src + 1]; // G
    structPayload[dst + 2] = tex.rgba[src + 0]; // R
    structPayload[dst + 3] = tex.rgba[src + 3]; // A
  }

  return rwChunk(
    0x15,
    concat([
      rwChunk(0x01, structPayload, ver),
      rwChunk(0x03, new Uint8Array(0), ver),
    ]),
    ver,
  );
}

function patchTxdAppendingTextures(
  baseTxd: Uint8Array,
  additions: RgbaTextureSpec[],
): Uint8Array {
  const dv = new DataView(
    baseTxd.buffer,
    baseTxd.byteOffset,
    baseTxd.byteLength,
  );
  const rootType = dv.getUint32(0, true);
  const rootSize = dv.getUint32(4, true);
  const rootVer = dv.getUint32(8, true);
  if (rootType !== 0x16 || 12 + rootSize > baseTxd.length) {
    throw new Error("Invalid RW TexDictionary header in maindragn.txd");
  }

  const addMap = new Map(additions.map((a) => [a.name.toLowerCase(), a]));
  const keptTextures: Uint8Array[] = [];
  let p = 12;
  const end = 12 + rootSize;
  while (p + 12 <= end) {
    const ct = dv.getUint32(p, true);
    const cs = dv.getUint32(p + 4, true);
    if (ct === 0x15) {
      const sOff = p + 24;
      const tName = dec
        .decode(baseTxd.subarray(sOff + 8, sOff + 40))
        .replace(/\0.*/, "")
        .toLowerCase();
      if (!addMap.has(tName)) {
        keptTextures.push(baseTxd.subarray(p, p + 12 + cs));
      }
    }
    p += 12 + cs;
  }

  const newChunks = additions.map((a) => buildRw32TextureNative(a, rootVer));
  const totalCount = keptTextures.length + newChunks.length;
  const dictHeader = new Uint8Array(4);
  new DataView(dictHeader.buffer).setUint16(0, totalCount, true);

  return rwChunk(
    0x16,
    concat([
      rwChunk(0x01, dictHeader, rootVer),
      ...keptTextures,
      ...newChunks,
      rwChunk(0x03, new Uint8Array(0), rootVer),
    ]),
    rootVer,
  );
}

// ============================================================================
// 7. COL v1 Entry Builder & Generic COL Merger
// ============================================================================
function buildSolidBoxColEntry(
  modelName: string,
  modelId: number,
  min: Vec3,
  max: Vec3,
  surface = 14,
): Uint8Array {
  const nSpheres = 2;
  const nBoxes = 1;
  const bodySize = 24 + 40 + 4 + nSpheres * 20 + 4 + 4 + nBoxes * 28 + 4 + 4;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);

  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  const cx = (min[0] + max[0]) * 0.5;
  const cy = (min[1] + max[1]) * 0.5;
  const cz = (min[2] + max[2]) * 0.5;
  const rad =
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.5 + 0.05;

  dv.setFloat32(32, rad, true);
  dv.setFloat32(36, cx, true);
  dv.setFloat32(40, cy, true);
  dv.setFloat32(44, cz, true);
  dv.setFloat32(48, min[0], true);
  dv.setFloat32(52, min[1], true);
  dv.setFloat32(56, min[2], true);
  dv.setFloat32(60, max[0], true);
  dv.setFloat32(64, max[1], true);
  dv.setFloat32(68, max[2], true);

  let q = 72;
  dv.setUint32(q, nSpheres, true);
  q += 4;
  for (const scz of [cz - 0.55, cz + 0.55]) {
    dv.setFloat32(q, 0.55, true);
    dv.setFloat32(q + 4, cx, true);
    dv.setFloat32(q + 8, cy, true);
    dv.setFloat32(q + 12, scz, true);
    out[q + 16] = surface;
    q += 20;
  }

  dv.setUint32(q, 0, true);
  dv.setUint32(q + 4, nBoxes, true);
  q += 8;

  for (const [i, v] of [...min, ...max].entries()) {
    dv.setFloat32(q + i * 4, v, true);
  }
  out[q + 24] = surface;
  q += 28;

  dv.setUint32(q, 0, true);
  dv.setUint32(q + 4, 0, true);
  return out;
}

function mergeIntoGenericCol(
  existingBytes: Uint8Array,
  entriesToReplace: Map<string, Uint8Array>,
): Uint8Array {
  const dv = new DataView(
    existingBytes.buffer,
    existingBytes.byteOffset,
    existingBytes.byteLength,
  );
  const kept: Uint8Array[] = [];
  let p = 0;
  while (p + 8 <= existingBytes.length) {
    const sz = dv.getUint32(p + 4, true);
    const name = dec
      .decode(existingBytes.subarray(p + 8, p + 30))
      .replace(/\0.*/, "")
      .toLowerCase();
    const total = 8 + sz;
    if (!entriesToReplace.has(name)) {
      kept.push(existingBytes.subarray(p, p + total));
    }
    p += total;
  }
  for (const entry of entriesToReplace.values()) {
    kept.push(entry);
  }
  return concat(kept);
}

// ============================================================================
// 8. IDE & IPL Patching Helpers
// ============================================================================
function patchSectionLines(
  text: string,
  sectionName: string,
  linesToEnsure: string[],
  dedupeKeyFn: (line: string) => string,
  stripPredicate?: (line: string) => boolean,
): { updated: string; changed: boolean } {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const re = new RegExp(`^(${sectionName})\\r?\\n([\\s\\S]*?)\\r?\\nend`, "m");
  let changed = false;
  const updated = text.replace(re, (_m, hdr: string, body: string) => {
    const rawLines = body.split(/\r?\n/);
    const existingLines = stripPredicate
      ? rawLines.filter((l) => !stripPredicate(l))
      : rawLines;
    if (existingLines.length !== rawLines.length) changed = true;
    const existingKeys = new Set(existingLines.map(dedupeKeyFn));
    const additions = linesToEnsure.filter(
      (l) => !existingKeys.has(dedupeKeyFn(l)),
    );
    if (additions.length === 0 && !changed) {
      return `${hdr}${nl}${body}${nl}end`;
    }
    if (additions.length > 0) changed = true;
    return `${hdr}${nl}${[...existingLines, ...additions].join(nl)}${nl}end`;
  });
  return { updated, changed };
}

// ============================================================================
// Main Builder Entry Point
// ============================================================================
export async function buildAmmunationBarricades(
  repoDir: string,
): Promise<void> {
  const gta3Dir = readGta3Dir(repoDir);
  const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
  const modelsCollDir = join(repoDir, "data", "models", "coll");
  await ensureDir(modelsImgDir);
  await ensureDir(modelsCollDir);

  // 1. Procedural weathered 2x4 boards TXD (ammuboards.txd)
  const boardsTxd = buildRw33Txd([
    {
      name: "wood2x4_a",
      width: 256,
      height: 128,
      rgba: generateWeatheredWoodRgba("bleached"),
      opaque: true,
    },
    {
      name: "wood2x4_b",
      width: 256,
      height: 128,
      rgba: generateWeatheredWoodRgba("dark"),
      opaque: true,
    },
    {
      name: "wood_end_nail",
      width: 128,
      height: 128,
      rgba: generateWoodEndAndNailRgba(),
      opaque: true,
    },
  ]);
  await Deno.writeFile(join(modelsImgDir, "ammuboards.txd"), boardsTxd);

  // 2. Portland & Staunton doorway barricade DFFs
  await Deno.writeFile(
    join(modelsImgDir, "ammu_planks_ind.dff"),
    buildPortlandPlanksDff(),
  );
  await Deno.writeFile(
    join(modelsImgDir, "ammu_cluster_com.dff"),
    buildStauntonClusterDff(),
  );

  // 3. Portland smashed glass TXD append (maindragn.txd) & DFF (ind_maintglas.dff)
  const vanillaMaindragn = readFromImgArchive(gta3Dir, "maindragn.txd");
  const vanillaWin = extractTextureFromTxdRgba(
    vanillaMaindragn,
    "gunwin_256128",
  );
  const upscaledWin = upscaleRgba2x(
    vanillaWin.rgba,
    vanillaWin.width,
    vanillaWin.height,
  );
  const holes = getPortlandWindowHoles();

  const patchedMaindragn = patchTxdAppendingTextures(vanillaMaindragn, [
    {
      name: "gunwin_smashl",
      width: 256,
      height: 256,
      rgba: generateSmashedGlassRgba(upscaledWin.rgba, holes.left, 1401),
    },
    {
      name: "gunwin_smashr",
      width: 256,
      height: 256,
      rgba: generateSmashedGlassRgba(upscaledWin.rgba, holes.right, 2802),
    },
    {
      name: "gunwin_shard",
      width: 64,
      height: 64,
      rgba: generateGlassShardRgba(),
    },
  ]);
  await Deno.writeFile(join(modelsImgDir, "maindragn.txd"), patchedMaindragn);
  await Deno.writeFile(
    join(modelsImgDir, "ind_maintglas.dff"),
    buildSmashedGlassDff(holes),
  );

  // 4. Merge solid doorway COL entries into data/models/coll/generic.col
  const genericColPath = join(modelsCollDir, "generic.col");
  let baseCol: Uint8Array;
  try {
    baseCol = await Deno.readFile(genericColPath);
  } catch {
    baseCol = await Deno.readFile(
      join(gta3Dir, "models", "coll", "generic.col"),
    );
  }
  const colReplacements = new Map<string, Uint8Array>([
    [
      "ammu_planks_ind",
      buildSolidBoxColEntry(
        "ammu_planks_ind",
        PORTLAND_PLANKS_ID,
        [-0.08, -0.95, -1.15],
        [0.2, 0.95, 1.15],
        14,
      ),
    ],
    [
      "ammu_cluster_com",
      buildSolidBoxColEntry(
        "ammu_cluster_com",
        STAUNTON_CLUSTER_ID,
        [-0.95, -0.18, -1.15],
        [0.95, 0.2, 1.15],
        14,
      ),
    ],
  ]);
  await Deno.writeFile(
    genericColPath,
    mergeIntoGenericCol(baseCol, colReplacements),
  );

  // 5. Register IDs 1269 & 1270 in data/maps/generic.IDE
  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  await ensureDir(dirname(idePath));
  let ideText: string;
  try {
    ideText = await Deno.readTextFile(idePath);
  } catch {
    ideText = await Deno.readTextFile(
      join(gta3Dir, "data", "maps", "generic.IDE"),
    );
  }
  const { updated: patchedIde, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    [
      `${PORTLAND_PLANKS_ID}, ammu_planks_ind, ammuboards, 1, 110, 0`,
      `${STAUNTON_CLUSTER_ID}, ammu_cluster_com, ammuboards, 1, 130, 0`,
    ],
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) => {
      const id = ln.split(",")[0]?.trim();
      return (
        id === String(PORTLAND_PLANKS_ID) || id === String(STAUNTON_CLUSTER_ID)
      );
    },
  );
  if (ideChanged || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  // 6. Place barricades idempotently in Portland & Staunton IPLs
  const iplPlacements: Record<string, { id: number; lines: string[] }> = {
    "industne/INDUSTNE.IPL": {
      id: PORTLAND_PLANKS_ID,
      lines: [
        `${PORTLAND_PLANKS_ID}, ammu_planks_ind, 1065.77, -395.16, 15.28, 1, 1, 1, 0, 0, 0, 1`,
      ],
    },
    "comnbtm/comNbtm.ipl": {
      id: STAUNTON_CLUSTER_ID,
      lines: [
        `${STAUNTON_CLUSTER_ID}, ammu_cluster_com, 352.01, -711.46, 26.48, 1, 1, 1, 0, 0, 1, 0`,
      ],
    },
  };

  for (const [relPath, spec] of Object.entries(iplPlacements)) {
    const outPath = join(repoDir, "data", "maps", relPath);
    await ensureDir(dirname(outPath));
    const existed = await fileExists(outPath);
    const iplText = existed
      ? await Deno.readTextFile(outPath)
      : await Deno.readTextFile(join(gta3Dir, "data", "maps", relPath));
    const { updated: patchedIpl, changed: iplChanged } = patchSectionLines(
      iplText,
      "inst",
      spec.lines,
      (ln) => {
        const parts = ln.split(",").map((s) => s.trim());
        if (parts.length < 5) return ln.trim();
        return `${parts[0]}|${Number(parts[2]).toFixed(1)}|${Number(parts[3]).toFixed(1)}`;
      },
      (ln) => ln.split(",")[0]?.trim() === String(spec.id),
    );
    if (!existed || iplChanged) {
      await Deno.writeTextFile(outPath, patchedIpl);
    }
  }
}

if (import.meta.main) {
  await buildAmmunationBarricades(Deno.cwd());
  console.log(
    "Generated Ammu-Nation barricades (ammuboards.txd, ammu_planks_ind.dff, ammu_cluster_com.dff, maindragn.txd, ind_maintglas.dff, generic.col, generic.IDE & IPLs).",
  );
}
