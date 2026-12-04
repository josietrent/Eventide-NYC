/**
 * build-cliff-access.ts
 *
 * 1. Patches clif1 (ID 2469) in data/maps/landne/LANDne.col (cloned from $GTA3):
 *    - Removes the 15 invisible border-wall faces above world Z > 93.0m
 *    - Restores the missing upper summit/plateau triangles from clif1.dff
 *      (with GTA III COL clockwise winding and matching rock/grass surfaces)
 * 2. Generates a parallel chipped & cracked stone staircase ascending the
 *    cliffside next to (-1387.98, 572.00) onto the newly walkable upper ridge:
 *    - data/models/gta3.img/cliffstairs.txd (ststone_tread, ststone_wall, ststone_chip)
 *    - data/models/gta3.img/cliffstairs.dff (ID 1273)
 *    - data/models/coll/generic.col         (cliffstairs COL entry)
 *    - data/maps/generic.IDE                (registers ID 1273)
 *    - data/maps/landne/landne.ipl          (places cliffstairs at (-1378.41, 572.09, 85.00))
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";

const RW_VER = 0x0800ffff;
const CLIFFSTAIRS_ID = 1273;
const CLIFFSTAIRS_ORIGIN: [number, number, number] = [-1378.41, 572.09, 85.0];
const CLIF1_ORIGIN: [number, number, number] = [-1332.04, 674.683, 35.5405];

const enc = new TextEncoder();
const dec = new TextDecoder();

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

function rwString(str: string): Uint8Array {
  const raw = enc.encode(str);
  const paddedLen = Math.max(4, Math.ceil((raw.length + 1) / 4) * 4);
  const buf = new Uint8Array(paddedLen);
  buf.set(raw);
  return rwChunk(0x02, buf);
}

function readGta3Dir(repoDir: string): string {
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

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

// ============================================================================
// Procedural Chipped & Cracked Stone Textures (cliffstairs.txd)
// ============================================================================
function drawCrackLine(
  mask: Float32Array,
  W: number,
  H: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  seed: number,
) {
  const steps = Math.max(12, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const wob = (fbm(t * 7.5 + seed, seed * 0.37, seed, 2) - 0.5) * 9.0 * Math.sin(t * Math.PI);
    const px = x0 + dx * t + nx * wob;
    const py = y0 + dy * t + ny * wob;
    const rad = width * (0.65 + 0.55 * hash2d(s, seed, 99));
    const ix0 = Math.floor(px - rad - 1);
    const ix1 = Math.ceil(px + rad + 1);
    const iy0 = Math.floor(py - rad - 1);
    const iy1 = Math.ceil(py + rad + 1);
    for (let yy = iy0; yy <= iy1; yy++) {
      for (let xx = ix0; xx <= ix1; xx++) {
        if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
        const d = Math.hypot(xx + 0.5 - px, yy + 0.5 - py);
        if (d < rad + 0.8) {
          const strength = Math.max(0, 1 - d / (rad + 0.8));
          const idx = yy * W + xx;
          if (strength > mask[idx]) mask[idx] = strength;
        }
      }
    }
  }
}

function generateStoneTreadRgba(): Uint8Array {
  const W = 256;
  const H = 256;
  const rgba = new Uint8Array(W * H * 4);
  const crackMask = new Float32Array(W * H);

  // Branching stress cracks & spalled corner fractures
  drawCrackLine(crackMask, W, H, 18, 22, 118, 96, 1.5, 11);
  drawCrackLine(crackMask, W, H, 76, 65, 102, 145, 1.1, 22);
  drawCrackLine(crackMask, W, H, 145, 18, 198, 115, 1.4, 33);
  drawCrackLine(crackMask, W, H, 182, 82, 238, 102, 1.1, 44);
  drawCrackLine(crackMask, W, H, 35, 165, 148, 232, 1.5, 55);
  drawCrackLine(crackMask, W, H, 108, 195, 128, 250, 1.0, 66);
  drawCrackLine(crackMask, W, H, 175, 152, 240, 224, 1.3, 77);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const gx = fbm(x / 28, y / 28, 101, 4);
      const micro = fbm(x / 6, y / 6, 202, 3);
      const pit = hash2d(x, y, 303) > 0.965 ? -22 : 0;

      // Flagstone joint seams (horizontal + staggered vertical mortar)
      const row = Math.floor(y / 64);
      const yMod = y % 64;
      const xShift = (row % 2) * 64;
      const xMod = (x + xShift) % 128;
      const jointDist = Math.min(yMod, 64 - yMod, xMod, 128 - xMod);
      const isJoint = jointDist <= 2;

      // Warm-grey NYC weathered granite matching cliffnew_128
      let r = 122 + (gx - 0.5) * 44 + (micro - 0.5) * 26 + pit;
      let g = 119 + (gx - 0.5) * 42 + (micro - 0.5) * 24 + pit;
      let b = 112 + (gx - 0.5) * 38 + (micro - 0.5) * 22 + pit;

      // Moss / earthy lichen in pockets and seam edges
      const moss = fbm(x / 22, y / 22, 404, 3);
      if (moss > 0.62 || (jointDist <= 6 && moss > 0.48)) {
        const mAmt = Math.min(1, (moss - 0.45) * 1.4);
        r = r * (1 - 0.35 * mAmt) + 64 * (0.35 * mAmt);
        g = g * (1 - 0.35 * mAmt) + 78 * (0.35 * mAmt);
        b = b * (1 - 0.35 * mAmt) + 46 * (0.35 * mAmt);
      }

      if (isJoint) {
        r *= 0.42;
        g *= 0.44;
        b *= 0.40;
      }

      // Highlight chip lip just beside deep cracks + dark fissure inside
      const cm = crackMask[i];
      if (cm > 0.45) {
        const deep = Math.min(1, (cm - 0.45) / 0.55);
        r *= 1 - 0.68 * deep;
        g *= 1 - 0.68 * deep;
        b *= 1 - 0.66 * deep;
      } else if (cm > 0.1) {
        r += 22 * (1 - cm * 2);
        g += 20 * (1 - cm * 2);
        b += 16 * (1 - cm * 2);
      }

      const o = i * 4;
      rgba[o + 0] = clampByte(r);
      rgba[o + 1] = clampByte(g);
      rgba[o + 2] = clampByte(b);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

function generateStoneWallRgba(): Uint8Array {
  const W = 256;
  const H = 256;
  const rgba = new Uint8Array(W * H * 4);
  const crackMask = new Float32Array(W * H);

  drawCrackLine(crackMask, W, H, 42, 10, 58, 138, 1.4, 88);
  drawCrackLine(crackMask, W, H, 168, 44, 152, 186, 1.5, 99);
  drawCrackLine(crackMask, W, H, 92, 120, 126, 224, 1.2, 111);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const courseH = 32;
      const row = Math.floor(y / courseH);
      const yMod = y % courseH;
      const blockW = 64;
      const xShift = (row % 2) * 32;
      const col = Math.floor((x + xShift) / blockW);
      const xMod = (x + xShift) % blockW;

      const blockTint = (hash2d(col, row, 505) - 0.5) * 28;
      const grain = fbm(x / 18, y / 18, 606, 4);
      const seam = Math.min(yMod, courseH - yMod, xMod, blockW - xMod);
      const isMortar = seam <= 1.5;

      let r = 112 + blockTint + (grain - 0.5) * 34;
      let g = 109 + blockTint + (grain - 0.5) * 32;
      let b = 102 + blockTint + (grain - 0.5) * 28;

      // Subtle beveled top highlight / underside shadow per stone course
      if (yMod >= 2 && yMod <= 4) {
        r += 14;
        g += 14;
        b += 12;
      } else if (yMod >= courseH - 4 && yMod < courseH - 1) {
        r -= 16;
        g -= 16;
        b -= 15;
      }

      if (isMortar) {
        r = 52;
        g = 52;
        b = 48;
      }

      // Moss weathering streaks
      const moss = fbm(x / 20, y / 34, 707, 3);
      if (moss > 0.64) {
        const mAmt = (moss - 0.64) * 1.8;
        r = r * (1 - 0.4 * mAmt) + 56 * (0.4 * mAmt);
        g = g * (1 - 0.4 * mAmt) + 74 * (0.4 * mAmt);
        b = b * (1 - 0.4 * mAmt) + 42 * (0.4 * mAmt);
      }

      const cm = crackMask[i];
      if (cm > 0.35) {
        r *= 1 - 0.62 * cm;
        g *= 1 - 0.62 * cm;
        b *= 1 - 0.60 * cm;
      }

      const o = i * 4;
      rgba[o + 0] = clampByte(r);
      rgba[o + 1] = clampByte(g);
      rgba[o + 2] = clampByte(b);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

function generateStoneChipRgba(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const n = fbm(x / 10, y / 10, 808, 4);
      const flake = fbm(x / 3.5, y / 3.5, 909, 2);
      // Paler freshly-sheared stone interior with dark quartz flecks
      const shade = 152 + (n - 0.5) * 48 + (flake - 0.5) * 28;
      const o = i * 4;
      rgba[o + 0] = clampByte(shade + 4);
      rgba[o + 1] = clampByte(shade + 1);
      rgba[o + 2] = clampByte(shade - 6);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

// ============================================================================
// Coordinate Transform Along clif1 Rim Axis
// ============================================================================
// Front rock wall P_west(-1403.32, 573.13) -> P_lip(-1378.41, 572.09)
const WALL_TX = 0.9991303; // unit tangent East along cliff wall
const WALL_TY = -0.0417155;
const WALL_NX = -WALL_TY; // (+0.0417155) wait: East rotated -90 deg (South) = (WALL_TY, -WALL_TX)
// Let d > 0 move SOUTH away from cliff wall:
const SOUTH_X = WALL_TY; // -0.0417155
const SOUTH_Y = -WALL_TX; // -0.9991303

function toLocal(s: number, d: number, worldZ: number): [number, number, number] {
  const wx = CLIFFSTAIRS_ORIGIN[0] + s * WALL_TX + d * SOUTH_X;
  const wy = CLIFFSTAIRS_ORIGIN[1] + s * WALL_TY + d * SOUTH_Y;
  return [
    wx - CLIFFSTAIRS_ORIGIN[0],
    wy - CLIFFSTAIRS_ORIGIN[1],
    worldZ - CLIFFSTAIRS_ORIGIN[2],
  ];
}

// ============================================================================
// RW 3.2/3.3 Multi-Material DFF Mesh Builder
// ============================================================================
interface MeshBuilder {
  verts: [number, number, number][];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
}

function addTri(
  m: MeshBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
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
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  uv3: [number, number],
  mat: number,
  cTop: number,
  cBot = cTop,
) {
  const base = m.verts.length;
  m.verts.push(p0, p1, p2, p3);
  m.uvs.push(uv0, uv1, uv2, uv3);
  m.prelit.push(cTop, cTop, cBot, cBot);
  m.tris.push({ a: base, b: base + 1, c: base + 2, mat });
  m.tris.push({ a: base, b: base + 2, c: base + 3, mat });
}

// Local axis-aligned box in (s, d, worldZ) frame with outward normals!
// Note: cross(T_s, T_d) = (WALL_TX * SOUTH_Y - WALL_TY * SOUTH_X) = -1 (-Z)!
// So to keep outward normals right-handed:
// - Top (+Z): (s0,d0) -> (s0,d1) -> (s1,d1) -> (s1,d0)
//   ( (d1-d0)*SOUTH x (s1-s0)*T ) = (-Z)*(-1) = +Z! Let's check:
//   p1-p0 = +d (SOUTH), p2-p0 = +s +d -> (SOUTH x T).z = (-0.0417*-0.0417) - (-0.9991*0.9991) = +1.0! YES!
function addLocalBox(
  m: MeshBuilder,
  s0: number,
  s1: number,
  d0: number,
  d1: number,
  z0: number,
  z1: number,
  topMat: number,
  sideMat: number,
  uvScale = 1.8,
  colTop = 0xffdad6ce,
  colSide = 0xffb8b4ac,
  colBot = 0xff706e6a,
) {
  const p000 = toLocal(s0, d0, z0);
  const p100 = toLocal(s1, d0, z0);
  const p110 = toLocal(s1, d1, z0);
  const p010 = toLocal(s0, d1, z0);
  const p001 = toLocal(s0, d0, z1);
  const p101 = toLocal(s1, d0, z1);
  const p111 = toLocal(s1, d1, z1);
  const p011 = toLocal(s0, d1, z1);

  const du = (s1 - s0) / uvScale;
  const dv = (d1 - d0) / uvScale;
  const dz = (z1 - z0) / uvScale;

  // Top (+Z): p001 -> p011 -> p111 -> p101
  addQuad(m, p001, p011, p111, p101, [0, 0], [0, dv], [du, dv], [du, 0], topMat, colTop);
  // Bottom (-Z): p000 -> p100 -> p110 -> p010
  addQuad(m, p000, p100, p110, p010, [0, 0], [du, 0], [du, dv], [0, dv], sideMat, colBot);
  // South (+d): p011 -> p010 -> p110 -> p111
  addQuad(m, p011, p010, p110, p111, [0, 0], [0, dz], [du, dz], [du, 0], sideMat, colSide, colBot);
  // North (-d): p101 -> p100 -> p000 -> p001
  addQuad(m, p101, p100, p000, p001, [0, 0], [0, dz], [du, dz], [du, 0], sideMat, colSide, colBot);
  // West (-s): p001 -> p000 -> p010 -> p011
  addQuad(m, p001, p000, p010, p011, [0, 0], [0, dz], [dv, dz], [dv, 0], sideMat, colSide, colBot);
  // East (+s): p111 -> p110 -> p100 -> p101
  addQuad(m, p111, p110, p100, p101, [0, 0], [0, dz], [dv, dz], [dv, 0], sideMat, colSide, colBot);
}

/**
 * Adds a chipped & cracked stone stair tread slab.
 * Supports corner notches (exposing mat=2 sheared stone) and split cracks.
 */
function addChippedStepSlab(
  m: MeshBuilder,
  s0: number,
  s1: number,
  d0: number,
  d1: number,
  zBot: number,
  zTop: number,
  chipLeft: number, // d-cutout size on west-south corner
  chipRight: number, // d-cutout size on west-north corner
  midNotchPos: number, // >0 if front nosing has a chipped notch at d=midNotchPos
  midNotchSize: number,
  zTilt: number, // slight wear/settling tilt across width
) {
  const matTread = 0;
  const matWall = 1;
  const matChip = 2;

  const UV = 1.6;
  const du = (s1 - s0) / UV;
  const dv = (d1 - d0) / UV;
  const dz = (zTop - zBot) / UV;

  // Back edge along s1 (tucked under next step), front nosing along s0
  // Clamp bevel cuts cleanly
  const cL = Math.min(0.45, Math.max(0, chipLeft));
  const cR = Math.min(0.45, Math.max(0, chipRight));
  const sCutL = cL > 0.01 ? s0 + cL * 0.72 : s0;
  const dCutL = d1 - cL;
  const sCutR = cR > 0.01 ? s0 + cR * 0.72 : s0;
  const dCutR = d0 + cR;

  const zN = zTop + zTilt * 0.5;
  const zS = zTop - zTilt * 0.5;
  const zAt = (d: number) => zN + ((d - d0) / (d1 - d0)) * (zS - zN);

  // Build top surface + vertical front riser + chip bevels cleanly
  // Top vertices (split around optional mid-nosing notch)
  const bN = toLocal(s1, d0, zAt(d0));
  const bS = toLocal(s1, d1, zAt(d1));
  const fN_bevel = toLocal(s0, dCutR, zAt(dCutR));
  const fN_side = toLocal(sCutR, d0, zAt(d0));
  const fS_bevel = toLocal(s0, dCutL, zAt(dCutL));
  const fS_side = toLocal(sCutL, d1, zAt(d1));

  // Interior center split point at back helps keep convex/clean tris around notch
  const midD = midNotchSize > 0.02 ? midNotchPos : (d0 + d1) * 0.5;
  const notchHalf = midNotchSize > 0.02 ? midNotchSize * 0.65 : 0;
  const bMid = toLocal(s1, midD, zAt(midD));

  if (notchHalf > 0.02) {
    const nA = Math.max(dCutR + 0.08, midD - notchHalf);
    const nB = Math.min(dCutL - 0.08, midD + notchHalf);
    const nTip = toLocal(s0 + midNotchSize, midD, zAt(midD) - 0.025);
    const pA = toLocal(s0, nA, zAt(nA));
    const pB = toLocal(s0, nB, zAt(nB));

    // North half top
    addTri(m, fN_bevel, pA, bMid, [0, 0], [0, (nA - d0) / UV], [du, (midD - d0) / UV], matTread, 0xffdedad2);
    addTri(m, fN_bevel, bMid, bN, [0, 0], [du, (midD - d0) / UV], [du, 0], matTread, 0xffd6d2ca);
    if (cR > 0.01) {
      addTri(m, fN_side, fN_bevel, bN, [(sCutR - s0) / UV, 0], [0, cR / UV], [du, 0], matTread, 0xffd8d4cc);
    }
    // Notch floor depression (chipped stone core)
    addTri(m, pA, pB, nTip, [0, 0], [0.2, 0.25], [0.25, 0.1], matChip, 0xffebe6dc, 0xffebe6dc, 0xffb8b0a4);
    addTri(m, pA, nTip, bMid, [0, 0], [0.25, 0.1], [du, 0.2], matTread, 0xffccc6bc);
    addTri(m, nTip, pB, bMid, [0.25, 0.1], [0.2, 0.3], [du, 0.2], matTread, 0xffccc6bc);
    // South half top
    addTri(m, pB, fS_bevel, bS, [0, (nB - d0) / UV], [0, (dCutL - d0) / UV], [du, dv], matTread, 0xffdad6ce);
    addTri(m, pB, bS, bMid, [0, (nB - d0) / UV], [du, dv], [du, (midD - d0) / UV], matTread, 0xffdad6ce);
    if (cL > 0.01) {
      addTri(m, fS_bevel, fS_side, bS, [0, (dCutL - d0) / UV], [(sCutL - s0) / UV, dv], [du, dv], matTread, 0xffd2cec6);
    }

    // Front riser faces (split cleanly around the notch)
    const botN = toLocal(s0, dCutR, zBot);
    const botA = toLocal(s0, nA, zBot);
    const botTip = toLocal(s0 + midNotchSize * 0.45, midD, zBot);
    const botB = toLocal(s0, nB, zBot);
    const botS = toLocal(s0, dCutL, zBot);
    addQuad(m, fN_bevel, botN, botA, pA, [0, 0], [0, dz], [(nA - dCutR) / UV, dz], [(nA - dCutR) / UV, 0], matWall, 0xffc6c2ba, 0xff807c76);
    addQuad(m, pA, botA, botTip, nTip, [0, 0], [0, dz], [0.15, dz], [0.15, 0], matChip, 0xffe4dfd6, 0xffa6a096);
    addQuad(m, nTip, botTip, botB, pB, [0, 0], [0, dz], [0.15, dz], [0.15, 0], matChip, 0xffded8ce, 0xff9e988e);
    addQuad(m, pB, botB, botS, fS_bevel, [0, 0], [0, dz], [(dCutL - nB) / UV, dz], [(dCutL - nB) / UV, 0], matWall, 0xffc6c2ba, 0xff807c76);
  } else {
    // Un-notched step top + optional corner chips
    addTri(m, fN_bevel, fS_bevel, bS, [0, (dCutR - d0) / UV], [0, (dCutL - d0) / UV], [du, dv], matTread, 0xffdcd8d0);
    addTri(m, fN_bevel, bS, bN, [0, (dCutR - d0) / UV], [du, dv], [du, 0], matTread, 0xffdad6ce);
    if (cR > 0.01) {
      addTri(m, fN_side, fN_bevel, bN, [(sCutR - s0) / UV, 0], [0, cR / UV], [du, 0], matTread, 0xffd8d4cc);
    }
    if (cL > 0.01) {
      addTri(m, fS_bevel, fS_side, bS, [0, (dCutL - d0) / UV], [(sCutL - s0) / UV, dv], [du, dv], matTread, 0xffd4d0c8);
    }
    const botN = toLocal(s0, dCutR, zBot);
    const botS = toLocal(s0, dCutL, zBot);
    addQuad(m, fN_bevel, botN, botS, fS_bevel, [0, 0], [0, dz], [dv, dz], [dv, 0], matWall, 0xffc6c2ba, 0xff807c76);
  }

  // Exposed corner chip bevel faces (using pale fractured core matChip!)
  if (cR > 0.01) {
    const botNbevel = toLocal(s0, dCutR, zBot);
    const botNside = toLocal(sCutR, d0, zBot);
    addQuad(m, fN_side, botNside, botNbevel, fN_bevel, [0, 0], [0, dz], [0.25, dz], [0.25, 0], matChip, 0xffece6dc, 0xffaaa49a);
    const botBackN = toLocal(s1, d0, zBot);
    addQuad(m, bN, botBackN, botNside, fN_side, [0, 0], [0, dz], [du, dz], [du, 0], matWall, 0xffbab6ae, 0xff787470);
  } else {
    const botN = toLocal(s0, d0, zBot);
    const botBackN = toLocal(s1, d0, zBot);
    addQuad(m, bN, botBackN, botN, toLocal(s0, d0, zAt(d0)), [0, 0], [0, dz], [du, dz], [du, 0], matWall, 0xffbab6ae, 0xff787470);
  }

  if (cL > 0.01) {
    const botSbevel = toLocal(s0, dCutL, zBot);
    const botSside = toLocal(sCutL, d1, zBot);
    addQuad(m, fS_bevel, botSbevel, botSside, fS_side, [0, 0], [0, dz], [0.25, dz], [0.25, 0], matChip, 0xffebe5db, 0xffa8a298);
    const botBackS = toLocal(s1, d1, zBot);
    addQuad(m, fS_side, botSside, botBackS, bS, [0, 0], [0, dz], [du, dz], [du, 0], matWall, 0xffbab6ae, 0xff787470);
  } else {
    const botS = toLocal(s0, d1, zBot);
    const botBackS = toLocal(s1, d1, zBot);
    addQuad(m, toLocal(s0, d1, zAt(d1)), botS, botBackS, bS, [0, 0], [0, dz], [du, dz], [du, 0], matWall, 0xffbab6ae, 0xff787470);
  }
}

function buildMaterialChunk(texName: string): Uint8Array {
  const matStruct = new Uint8Array(28);
  const mdv = new DataView(matStruct.buffer);
  mdv.setUint32(0, 0, true);
  mdv.setUint32(4, 0xffffffff, true);
  mdv.setUint32(8, 0, true);
  mdv.setUint32(12, 1, true);
  mdv.setFloat32(16, 1.0, true);
  mdv.setFloat32(20, 0.03, true);
  mdv.setFloat32(24, 1.0, true);

  const texStruct = u32(0x1102);
  const texChunk = rwChunk(
    0x06,
    concat([
      rwChunk(0x01, texStruct),
      rwString(texName),
      rwString(""),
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

function buildCliffStairsMesh(): {
  dff: Uint8Array;
  verts: [number, number, number][];
} {
  const m: MeshBuilder = { verts: [], uvs: [], prelit: [], tris: [] };
  const rng = mulberry32(20260410);

  const N_STEPS = 26;
  const sStart = -16.2;
  const sEnd = -1.6;
  const stepRun = (sEnd - sStart) / N_STEPS; // 0.56154m
  const zFoot = 78.15;
  const zLanding = 85.15;
  const stepRise = (zLanding - zFoot) / N_STEPS; // 0.26923m
  const dWalk0 = 0.08;
  const dWalk1 = 2.60;

  // 1. Entry flagstone apron at bottom (s = -17.7 .. -16.1, flush into grass Z ~ 78.0m)
  addLocalBox(m, -17.7, -16.85, dWalk0, dWalk1, 75.5, 78.02, 0, 1, 1.6);
  addLocalBox(m, -16.90, -16.10, dWalk0, dWalk1, 75.5, 78.12, 0, 1, 1.6);

  // 2. 26 chipped, cracked, subtly settled stone step slabs (with stone core beneath)
  for (let i = 0; i < N_STEPS; i++) {
    const s0 = sStart + i * stepRun - 0.03; // 3cm bullnose overlap
    const s1 = sStart + (i + 1) * stepRun + 0.03;
    const zTop = zFoot + (i + 1) * stepRise;
    const zBot = zTop - 0.34;
    const r0 = rng();
    const r1 = rng();
    const r2 = rng();
    const r3 = rng();

    const chipL = r0 > 0.52 ? 0.10 + r0 * 0.18 : 0;
    const chipR = r1 > 0.58 ? 0.10 + r1 * 0.16 : 0;
    const hasNotch = r2 > 0.55;
    const notchPos = dWalk0 + 0.55 + r2 * 1.40;
    const notchSize = hasNotch ? 0.12 + r3 * 0.14 : 0;
    const tilt = (r3 - 0.5) * 0.025;

    // Split 30% of steps with a vertical crack fissure across the tread
    if (i > 1 && i < N_STEPS - 2 && i % 4 === 1) {
      const splitD = dWalk0 + 0.95 + (r1 - 0.5) * 0.45;
      addChippedStepSlab(
        m,
        s0,
        s1,
        dWalk0,
        splitD - 0.014,
        zBot,
        zTop + 0.012,
        0.07,
        chipR,
        0,
        0,
        tilt * 0.6,
      );
      addChippedStepSlab(
        m,
        s0,
        s1,
        splitD + 0.014,
        dWalk1,
        zBot,
        zTop - 0.010,
        chipL,
        0.07,
        notchPos > splitD + 0.3 ? notchPos : 0,
        notchPos > splitD + 0.3 ? notchSize : 0,
        -tilt * 0.6,
      );
      // Dark stone mortar fill inside split crack
      addLocalBox(m, s0 + 0.03, s1, splitD - 0.02, splitD + 0.02, zBot, zTop - 0.025, 1, 1, 1.5, 0xff62605c);
    } else {
      addChippedStepSlab(
        m,
        s0,
        s1,
        dWalk0,
        dWalk1,
        zBot,
        zTop,
        chipL,
        chipR,
        notchPos,
        notchSize,
        tilt,
      );
    }
  }

  // 3. Solid ashlar retaining substructure under the entire stairway & landing (anchored down to Z=72.5m)
  // Built as 4 stepped stone tiers matching the stair angle so nothing floats above descending terrain
  for (let seg = 0; seg < 6; seg++) {
    const t0 = seg / 6;
    const t1 = (seg + 1) / 6;
    const ss0 = sStart + t0 * (sEnd - sStart);
    const ss1 = sStart + t1 * (sEnd - sStart);
    const zzTop = zFoot + t0 * (zLanding - zFoot) - 0.05;
    addLocalBox(m, ss0 - 0.02, ss1 + 0.02, -0.22, 2.95, 72.5, zzTop, 1, 1, 2.2);
  }
  // Landing substructure pier
  addLocalBox(m, sEnd - 0.05, 2.35, -0.45, 2.95, 72.5, 85.05, 1, 1, 2.2);

  // 4. Inner north stone cheek curb hugging cliff wall (s = -17.5 .. -1.6)
  for (let i = 0; i < 6; i++) {
    const t0 = i / 6;
    const t1 = (i + 1) / 6;
    const ss0 = -16.8 + t0 * 15.2;
    const ss1 = -16.8 + t1 * 15.2;
    const zzTop = zFoot + t1 * (zLanding - zFoot) + 0.16;
    addLocalBox(m, ss0, ss1, -0.22, 0.10, 77.2, zzTop, 0, 1, 1.8);
  }

  // 5. Outer weathered/broken stone parapet wall along South edge (d = 2.60 .. 2.95)
  // Built in stone piers + broken coping caps with intentional ruined gaps
  for (let i = 0; i < 8; i++) {
    const t0 = i / 8;
    const t1 = (i + 1) / 8;
    const ss0 = sStart + t0 * (sEnd - sStart);
    const ss1 = sStart + t1 * (sEnd - sStart);
    const zBaseTop = zFoot + t1 * (zLanding - zFoot);
    const isDamagedGap = i === 2 || i === 5;
    const wallTop = isDamagedGap ? zBaseTop + 0.34 : zBaseTop + 0.72;
    const zStart = Math.max(76.5, zBaseTop - 1.2);
    addLocalBox(m, ss0 + 0.02, ss1 - 0.02, 2.60, 2.95, zStart, wallTop, 0, 1, 1.8);
    if (!isDamagedGap) {
      // Slightly wider chipped stone coping block
      addLocalBox(m, ss0, ss1, 2.57, 2.98, wallTop, wallTop + 0.10, 0, 2, 1.4);
    }
  }

  // 6. Top landing flagstones (s = -1.6 .. +2.05, d = -3.65 .. 2.62) & plateau apron tie-in
  // First 3 cracked stone flagstones across landing at Z = 85.20..85.24
  addLocalBox(m, -1.62, 0.25, 0.02, 2.62, 84.90, 85.20, 0, 1, 1.6);
  addLocalBox(m, 0.28, 2.04, 0.02, 2.62, 84.90, 85.22, 0, 1, 1.6);
  // Northward plateau bridge deck stepping cleanly over cliff lip (-1378.41, 572.09, 84.99)
  addLocalBox(m, -1.62, 2.04, -1.65, 0.02, 84.45, 85.28, 0, 1, 1.6);
  addLocalBox(m, -1.55, 1.98, -3.55, -1.63, 84.45, 85.36, 0, 1, 1.6);
  // Subtle chamfer stone threshold pavers dipping flush onto grass plateau
  addLocalBox(m, -1.45, 1.88, -4.15, -3.52, 84.60, 85.28, 0, 2, 1.5);

  // Outer South & East parapet around landing (East edge closes cliff drop, North exit stays wide open!)
  addLocalBox(m, sEnd, 2.35, 2.58, 2.96, 84.80, 85.94, 0, 1, 1.8);
  addLocalBox(m, 2.02, 2.35, -2.10, 2.96, 84.60, 85.94, 0, 1, 1.8);
  // Broken stepped end pier at north-east corner of landing
  addLocalBox(m, 2.02, 2.35, -3.55, -2.12, 84.60, 85.62, 0, 2, 1.6);

  // Pack RW 3.2/3.3 Clump Geometry Struct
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
    gdv.setUint32(q, m.prelit[i], true);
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

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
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
  let maxR = 0;
  for (const [x, y, z] of m.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > maxR) maxR = r;
  }
  gdv.setFloat32(q, cx, true);
  gdv.setFloat32(q + 4, cy, true);
  gdv.setFloat32(q + 8, cz, true);
  gdv.setFloat32(q + 12, maxR + 0.1, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, m.verts[i][0], true);
    gdv.setFloat32(q + 4, m.verts[i][1], true);
    gdv.setFloat32(q + 8, m.verts[i][2], true);
    q += 12;
  }

  // MaterialList (3 materials: ststone_tread, ststone_wall, ststone_chip)
  const matListStruct = new Uint8Array(16);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 3, true);
  mldv.setInt32(4, -1, true);
  mldv.setInt32(8, -1, true);
  mldv.setInt32(12, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([
      rwChunk(0x01, matListStruct),
      buildMaterialChunk("ststone_tread"),
      buildMaterialChunk("ststone_wall"),
      buildMaterialChunk("ststone_chip"),
    ]),
  );

  // BinMeshPLG
  const splits: [number, number[]][] = [
    [0, []],
    [1, []],
    [2, []],
  ];
  for (const t of m.tris) {
    splits[t.mat][1].push(t.a, t.b, t.c);
  }
  const nonEmptySplits = splits.filter(([, arr]) => arr.length > 0);
  const totalIdx = nonEmptySplits.reduce((acc, [, arr]) => acc + arr.length, 0);
  const binMeshBytes = new Uint8Array(
    12 + nonEmptySplits.reduce((acc, [, arr]) => acc + 8 + arr.length * 4, 0),
  );
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, nonEmptySplits.length, true);
  bdv.setUint32(8, totalIdx, true);
  let bo = 12;
  for (const [matIdx, indices] of nonEmptySplits) {
    bdv.setUint32(bo, indices.length, true);
    bdv.setUint32(bo + 4, matIdx, true);
    bo += 8;
    for (const idx of indices) {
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
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode("cliffstairs")));
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, frameStruct), frameExt]),
  );
  const atomicChunk = rwChunk(
    0x14,
    concat([
      rwChunk(0x01, concat([u32(0), u32(0), u32(5), u32(0)])),
      rwChunk(0x03, rwChunk(0x120, u32(0))),
    ]),
  );

  const dff = rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(1)),
      frameListChunk,
      geomListChunk,
      atomicChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );

  return { dff, verts: m.verts };
}

// ============================================================================
// COL v1 Builder Helpers (clockwise [a, c, b] winding per GTA III engine)
// ============================================================================
interface ColMeshFace {
  a: number;
  b: number;
  c: number;
  mat: number;
  flag: number;
}

function encodeColEntry(
  modelName: string,
  modelId: number,
  boxes: { min: [number, number, number]; max: [number, number, number]; mat: number }[],
  verts: [number, number, number][],
  faces: ColMeshFace[],
): Uint8Array {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const [x, y, z] of verts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  for (const bx of boxes) {
    for (const pt of [bx.min, bx.max]) {
      if (pt[0] < minX) minX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[2] < minZ) minZ = pt[2];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] > maxY) maxY = pt[1];
      if (pt[2] > maxZ) maxZ = pt[2];
    }
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let radius = 0;
  for (const [x, y, z] of verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > radius) radius = r;
  }
  for (const bx of boxes) {
    for (const x of [bx.min[0], bx.max[0]]) {
      for (const y of [bx.min[1], bx.max[1]]) {
        for (const z of [bx.min[2], bx.max[2]]) {
          const r = Math.hypot(x - cx, y - cy, z - cz);
          if (r > radius) radius = r;
        }
      }
    }
  }

  const bodySize =
    24 + 40 + 4 + 4 + 4 + boxes.length * 28 + 4 + verts.length * 12 + 4 + faces.length * 16;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);

  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  dv.setFloat32(32, radius + 0.25, true);
  dv.setFloat32(36, cx, true);
  dv.setFloat32(40, cy, true);
  dv.setFloat32(44, cz, true);
  dv.setFloat32(48, minX, true);
  dv.setFloat32(52, minY, true);
  dv.setFloat32(56, minZ, true);
  dv.setFloat32(60, maxX, true);
  dv.setFloat32(64, maxY, true);
  dv.setFloat32(68, maxZ, true);

  let q = 72;
  dv.setUint32(q, 0, true); // nSpheres
  dv.setUint32(q + 4, 0, true); // unknown
  dv.setUint32(q + 8, boxes.length, true); // nBoxes
  q += 12;

  for (const bx of boxes) {
    dv.setFloat32(q + 0, bx.min[0], true);
    dv.setFloat32(q + 4, bx.min[1], true);
    dv.setFloat32(q + 8, bx.min[2], true);
    dv.setFloat32(q + 12, bx.max[0], true);
    dv.setFloat32(q + 16, bx.max[1], true);
    dv.setFloat32(q + 20, bx.max[2], true);
    out[q + 24] = bx.mat;
    q += 28;
  }

  dv.setUint32(q, verts.length, true);
  q += 4;
  for (const [x, y, z] of verts) {
    dv.setFloat32(q + 0, x, true);
    dv.setFloat32(q + 4, y, true);
    dv.setFloat32(q + 8, z, true);
    q += 12;
  }

  dv.setUint32(q, faces.length, true);
  q += 4;
  for (const f of faces) {
    dv.setUint32(q + 0, f.a, true);
    dv.setUint32(q + 4, f.b, true);
    dv.setUint32(q + 8, f.c, true);
    out[q + 12] = f.mat;
    out[q + 13] = f.flag;
    out[q + 14] = 0;
    out[q + 15] = 0;
    q += 16;
  }

  return out;
}

function buildCliffStairsColEntry(): Uint8Array {
  const verts: [number, number, number][] = [];
  const faces: ColMeshFace[] = [];

  function addColQuad(
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    mat: number,
  ) {
    // Flip winding relative to CCW (p0 -> p1 -> p2 -> p3) -> store [p0, p2, p1] and [p0, p3, p2]
    // so (v1-v0)x(v2-v0) = -outwardNormal (matching GTA III COL convention).
    const base = verts.length;
    verts.push(p0, p1, p2, p3);
    faces.push({ a: base + 0, b: base + 2, c: base + 1, mat, flag: 0 });
    faces.push({ a: base + 0, b: base + 3, c: base + 2, mat, flag: 0 });
  }

  const d0 = 0.08;
  const d1 = 2.60;
  const SURF_STONE = 1; // Concrete/Stone

  // Smooth walkable sloped collision ramp matching the stone step nosing line:
  // Entry apron (-17.7..-16.2 @ 78.02->78.15) + Flight (-16.2..-1.6 @ 78.15->85.15)
  addColQuad(
    toLocal(-17.75, d0, 77.96),
    toLocal(-17.75, d1, 77.96),
    toLocal(-16.20, d1, 78.15),
    toLocal(-16.20, d0, 78.15),
    SURF_STONE,
  );
  addColQuad(
    toLocal(-16.20, d0, 78.15),
    toLocal(-16.20, d1, 78.15),
    toLocal(-1.60, d1, 85.15),
    toLocal(-1.60, d0, 85.15),
    SURF_STONE,
  );
  // Top landing deck (d=0.02..2.62, Z=85.20..85.22) & North plateau bridge (-3.55..0.02, Z=85.22..85.36)
  addColQuad(
    toLocal(-1.60, 0.02, 85.15),
    toLocal(-1.60, 2.62, 85.15),
    toLocal(2.04, 2.62, 85.22),
    toLocal(2.04, 0.02, 85.22),
    SURF_STONE,
  );
  addColQuad(
    toLocal(-1.60, -3.55, 85.36),
    toLocal(-1.60, 0.02, 85.22),
    toLocal(2.04, 0.02, 85.22),
    toLocal(2.04, -3.55, 85.36),
    SURF_STONE,
  );
  // North plateau flush lip ramp down onto clif1 grass (-4.15..-3.55, Z=85.36->85.12)
  addColQuad(
    toLocal(-1.45, -4.15, 85.12),
    toLocal(-1.60, -3.55, 85.36),
    toLocal(2.04, -3.55, 85.36),
    toLocal(1.88, -4.15, 85.12),
    SURF_STONE,
  );

  // Solid underside & retaining wall sides (prevents clipping underneath from uphill/downhill)
  // South cheek face along flight (-16.2..-1.6, d=2.95) down to Z=72.5
  addColQuad(
    toLocal(-16.20, 2.95, 78.85),
    toLocal(-16.20, 2.95, 72.50),
    toLocal(-1.60, 2.95, 72.50),
    toLocal(-1.60, 2.95, 85.90),
    SURF_STONE,
  );
  // South parapet top rail (+0.75m barrier above stairs & landing so player can't slip off cliff drop)
  addColQuad(
    toLocal(-16.20, 2.60, 78.85),
    toLocal(-16.20, 2.95, 78.85),
    toLocal(-1.60, 2.95, 85.90),
    toLocal(-1.60, 2.60, 85.90),
    SURF_STONE,
  );
  // Parapet inner face (faces north -d into stairs)
  addColQuad(
    toLocal(-1.60, 2.60, 85.90),
    toLocal(-1.60, 2.60, 85.05),
    toLocal(-16.20, 2.60, 78.05),
    toLocal(-16.20, 2.60, 78.85),
    SURF_STONE,
  );
  // Landing South & East parapet walls
  addColQuad(
    toLocal(-1.60, 2.60, 85.94),
    toLocal(-1.60, 2.95, 85.94),
    toLocal(2.35, 2.95, 85.94),
    toLocal(2.35, 2.60, 85.94),
    SURF_STONE,
  );
  addColQuad(
    toLocal(2.35, 2.60, 85.94),
    toLocal(2.35, 2.60, 84.90),
    toLocal(-1.60, 2.60, 84.90),
    toLocal(-1.60, 2.60, 85.94),
    SURF_STONE,
  );
  addColQuad(
    toLocal(-1.60, 2.95, 85.94),
    toLocal(-1.60, 2.95, 72.50),
    toLocal(2.35, 2.95, 72.50),
    toLocal(2.35, 2.95, 85.94),
    SURF_STONE,
  );
  // Landing East outer wall & parapet inner face
  addColQuad(
    toLocal(2.04, -3.55, 85.94),
    toLocal(2.04, 2.62, 85.94),
    toLocal(2.35, 2.95, 85.94),
    toLocal(2.35, -3.55, 85.94),
    SURF_STONE,
  );
  addColQuad(
    toLocal(2.04, -3.55, 85.94),
    toLocal(2.04, -3.55, 84.80),
    toLocal(2.04, 2.62, 84.80),
    toLocal(2.04, 2.62, 85.94),
    SURF_STONE,
  );
  addColQuad(
    toLocal(2.35, 2.95, 85.94),
    toLocal(2.35, 2.95, 72.50),
    toLocal(2.35, -3.55, 72.50),
    toLocal(2.35, -3.55, 85.94),
    SURF_STONE,
  );

  return encodeColEntry("cliffstairs", CLIFFSTAIRS_ID, [], verts, faces);
}

// ============================================================================
// Patch clif1 inside DATA/MAPS/LANDne/LANDne.col using clif1.dff top mesh
// ============================================================================
function extractClif1DffMesh(gta3Dir: string): {
  verts: [number, number, number][];
  tris: { a: number; b: number; c: number; mat: number }[];
} {
  const dir = Deno.readFileSync(join(gta3Dir, "models", "gta3.dir"));
  const ddv = new DataView(dir.buffer);
  let off = 0;
  let sz = 0;
  for (let p = 0; p + 32 <= dir.length; p += 32) {
    if (dec.decode(dir.subarray(p + 8, p + 32)).replace(/\0.*/, "").toLowerCase() === "clif1.dff") {
      off = ddv.getUint32(p, true) * 2048;
      sz = ddv.getUint32(p + 4, true) * 2048;
      break;
    }
  }
  if (!sz) throw new Error("clif1.dff not found in $GTA3/models/gta3.img");

  const f = Deno.openSync(join(gta3Dir, "models", "gta3.img"), { read: true });
  f.seekSync(off, Deno.SeekMode.Start);
  const dff = new Uint8Array(sz);
  f.readSync(dff);
  f.close();

  const dv = new DataView(dff.buffer);
  function findChunk(buf: Uint8Array, typeId: number, start = 0, end = buf.length): { off: number; len: number } | null {
    let q = start;
    while (q + 12 <= end) {
      const t = dv.getUint32(q, true);
      const l = dv.getUint32(q + 4, true);
      if (t === typeId) return { off: q + 12, len: l };
      if (t === 0x10 || t === 0x1a || t === 0x0f) {
        const hit = findChunk(buf, typeId, q + 12, q + 12 + l);
        if (hit) return hit;
      }
      q += 12 + l;
    }
    return null;
  }

  const clump = findChunk(dff, 0x1a)!;
  const geom = findChunk(dff, 0x0f, clump.off, clump.off + clump.len)!;
  const gs = findChunk(dff, 0x01, geom.off, geom.off + geom.len)!;
  const flags = dv.getUint32(gs.off, true);
  const nTri = dv.getUint32(gs.off + 4, true);
  const nVert = dv.getUint32(gs.off + 8, true);

  let q = gs.off + 28;
  if ((flags & 0x08) !== 0) q += nVert * 4;
  if ((flags & 0x04) !== 0) q += nVert * 8;
  if ((flags & 0x80) !== 0) q += nVert * 8;

  const tris: { a: number; b: number; c: number; mat: number }[] = [];
  for (let i = 0; i < nTri; i++) {
    const b = dv.getUint16(q, true);
    const a = dv.getUint16(q + 2, true);
    const mat = dv.getUint16(q + 4, true);
    const c = dv.getUint16(q + 6, true);
    tris.push({ a, b, c, mat });
    q += 8;
  }
  q += 24;
  const verts: [number, number, number][] = [];
  for (let i = 0; i < nVert; i++) {
    verts.push([
      dv.getFloat32(q, true),
      dv.getFloat32(q + 4, true),
      dv.getFloat32(q + 8, true),
    ]);
    q += 12;
  }
  return { verts, tris };
}

function buildPatchedLandneCol(gta3Dir: string): {
  colBytes: Uint8Array;
  keptFaces: number;
  removedWalls: number;
  addedUpperFaces: number;
} {
  const srcCol = Deno.readFileSync(join(gta3Dir, "data", "maps", "landne", "LANDne.col"));
  const dv = new DataView(srcCol.buffer);
  const dffMesh = extractClif1DffMesh(gta3Dir);

  const chunks: Uint8Array[] = [];
  let p = 0;
  let keptFacesCount = 0;
  let removedWallsCount = 0;
  let addedUpperFacesCount = 0;

  while (p + 8 <= srcCol.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    const name = dec.decode(srcCol.subarray(p + 8, p + 30)).replace(/\0.*/, "");
    if (name.toLowerCase() !== "clif1") {
      chunks.push(srcCol.subarray(p, p + total));
      p += total;
      continue;
    }

    const modelId = dv.getUint16(p + 30, true);
    const nSph = dv.getUint32(p + 72, true);
    const nBox = dv.getUint32(p + 80 + nSph * 20, true);
    if (nSph !== 0 || nBox !== 0) {
      throw new Error(`Unexpected clif1 spheres/boxes: ${nSph}/${nBox}`);
    }
    const vOff = p + 84;
    const nV = dv.getUint32(vOff, true);
    const fOff = vOff + 4 + nV * 12;
    const nF = dv.getUint32(fOff, true);

    const origVerts: [number, number, number][] = [];
    for (let i = 0; i < nV; i++) {
      const q = vOff + 4 + i * 12;
      origVerts.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
    }
    const origFaces: ColMeshFace[] = [];
    for (let i = 0; i < nF; i++) {
      const q = fOff + 4 + i * 16;
      origFaces.push({
        a: dv.getUint32(q, true),
        b: dv.getUint32(q + 4, true),
        c: dv.getUint32(q + 8, true),
        mat: srcCol[q + 12],
        flag: srcCol[q + 13],
      });
    }

    // Blocker-wall vertices sit above worldZ > 93.0 (localZ > 57.5)
    const maxAllowedLocalZ = 93.0 - CLIF1_ORIGIN[2];
    const keptFaces = origFaces.filter((f) => {
      const hasBlockerVert =
        origVerts[f.a][2] > maxAllowedLocalZ ||
        origVerts[f.b][2] > maxAllowedLocalZ ||
        origVerts[f.c][2] > maxAllowedLocalZ;
      if (hasBlockerVert) {
        removedWallsCount++;
        return false;
      }
      return true;
    });
    keptFacesCount = keptFaces.length;

    // Compact used vertices via spatial quantization map so DFF additions reuse shared rims
    const finalVerts: [number, number, number][] = [];
    const vertKeyMap = new Map<string, number>();
    const addVert = (pt: [number, number, number]): number => {
      const key = `${Math.round(pt[0] * 100)}|${Math.round(pt[1] * 100)}|${Math.round(pt[2] * 100)}`;
      const existing = vertKeyMap.get(key);
      if (existing !== undefined) return existing;
      const idx = finalVerts.length;
      finalVerts.push([pt[0], pt[1], pt[2]]);
      vertKeyMap.set(key, idx);
      return idx;
    };

    const finalFaces: ColMeshFace[] = keptFaces.map((f) => ({
      a: addVert(origVerts[f.a]),
      b: addVert(origVerts[f.b]),
      c: addVert(origVerts[f.c]),
      mat: f.mat,
      flag: f.flag,
    }));

    const existingCentroids = finalFaces.map((f) => {
      const va = finalVerts[f.a], vb = finalVerts[f.b], vc = finalVerts[f.c];
      return [(va[0] + vb[0] + vc[0]) / 3, (va[1] + vb[1] + vc[1]) / 3, (va[2] + vb[2] + vc[2]) / 3];
    });

    // Append every missing triangle from clif1.dff with GTA III COL winding [a, c, b]
    for (const dt of dffMesh.tris) {
      const va = dffMesh.verts[dt.a];
      const vb = dffMesh.verts[dt.b];
      const vc = dffMesh.verts[dt.c];
      const cx = (va[0] + vb[0] + vc[0]) / 3;
      const cy = (va[1] + vb[1] + vc[1]) / 3;
      const cz = (va[2] + vb[2] + vc[2]) / 3;
      const alreadyPresent = existingCentroids.some(
        (ec) => Math.hypot(ec[0] - cx, ec[1] - cy, ec[2] - cz) < 1.0,
      );
      if (alreadyPresent) continue;

      // DFF mat 0 = cliffnew_128 -> surf 26 (Rock); mat 1, 2 = grass -> surf 2 (Grass)
      const colMat = dt.mat === 0 ? 26 : 2;
      finalFaces.push({
        a: addVert(va),
        b: addVert(vc), // flipped for COL clockwise winding
        c: addVert(vb),
        mat: colMat,
        flag: 0,
      });
      addedUpperFacesCount++;
    }

    chunks.push(encodeColEntry(name, modelId, [], finalVerts, finalFaces));
    p += total;
  }

  return {
    colBytes: concat(chunks),
    keptFaces: keptFacesCount,
    removedWalls: removedWallsCount,
    addedUpperFaces: addedUpperFacesCount,
  };
}

// ============================================================================
// Shared Merge / Section Patch Helpers (idempotent alongside build-speed-signs)
// ============================================================================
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

export async function buildCliffAccess(repoDir: string): Promise<{
  keptFaces: number;
  removedWalls: number;
  addedUpperFaces: number;
}> {
  const gta3Dir = readGta3Dir(repoDir);
  const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
  const modelsCollDir = join(repoDir, "data", "models", "coll");
  const landneDir = join(repoDir, "data", "maps", "landne");
  await ensureDir(modelsImgDir);
  await ensureDir(modelsCollDir);
  await ensureDir(landneDir);

  // 1. Patch clif1 collision inside data/maps/landne/LANDne.col
  const landneColPath = join(landneDir, "LANDne.col");
  const { colBytes, keptFaces, removedWalls, addedUpperFaces } =
    buildPatchedLandneCol(gta3Dir);
  await Deno.writeFile(landneColPath, colBytes);

  // 2. Build cliffstairs.txd (RenderWare 3.3)
  const txdBytes = buildRw33Txd([
    {
      name: "ststone_tread",
      width: 256,
      height: 256,
      rgba: generateStoneTreadRgba(),
      opaque: true,
    },
    {
      name: "ststone_wall",
      width: 256,
      height: 256,
      rgba: generateStoneWallRgba(),
      opaque: true,
    },
    {
      name: "ststone_chip",
      width: 128,
      height: 128,
      rgba: generateStoneChipRgba(),
      opaque: true,
    },
  ]);
  await Deno.writeFile(join(modelsImgDir, "cliffstairs.txd"), txdBytes);

  // 3. Build cliffstairs.dff
  const { dff } = buildCliffStairsMesh();
  await Deno.writeFile(join(modelsImgDir, "cliffstairs.dff"), dff);

  // 4. Merge cliffstairs COLL into data/models/coll/generic.col
  const genericColPath = join(modelsCollDir, "generic.col");
  const baseCol = (await fileExists(genericColPath))
    ? await Deno.readFile(genericColPath)
    : await Deno.readFile(join(gta3Dir, "models", "coll", "generic.col"));
  const updatedCol = mergeIntoGenericCol(
    baseCol,
    new Map([["cliffstairs", buildCliffStairsColEntry()]]),
  );
  await Deno.writeFile(genericColPath, updatedCol);

  // 5. Register ID 1273 in data/maps/generic.IDE
  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  await ensureDir(dirname(idePath));
  const ideText = (await fileExists(idePath))
    ? await Deno.readTextFile(idePath)
    : await Deno.readTextFile(join(gta3Dir, "data", "maps", "generic.IDE"));
  const { updated: patchedIde, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    [`${CLIFFSTAIRS_ID}, cliffstairs, cliffstairs, 1, 160, 0`],
    (ln) => ln.split(",")[0]?.trim() ?? "",
  );
  if (ideChanged || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  // 6. Ensure cliffstairs placement exists in data/maps/landne/landne.ipl
  const iplPath = join(landneDir, "landne.ipl");
  const iplExisted = await fileExists(iplPath);
  const iplText = iplExisted
    ? await Deno.readTextFile(iplPath)
    : await Deno.readTextFile(join(gta3Dir, "data", "maps", "landne", "LANDne.ipl"));
  const instLine = `${CLIFFSTAIRS_ID}, cliffstairs, ${CLIFFSTAIRS_ORIGIN[0].toFixed(2)}, ${CLIFFSTAIRS_ORIGIN[1].toFixed(2)}, ${CLIFFSTAIRS_ORIGIN[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`;
  const { updated: patchedIpl, changed: iplChanged } = patchSectionLines(
    iplText,
    "inst",
    [instLine],
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) => ln.split(",")[0]?.trim() === String(CLIFFSTAIRS_ID),
  );
  if (!iplExisted || iplChanged) {
    await Deno.writeTextFile(iplPath, patchedIpl);
  }

  return { keptFaces, removedWalls, addedUpperFaces };
}

if (import.meta.main) {
  const res = await buildCliffAccess(Deno.cwd());
  console.log(
    `Built cliff access assets: clif1 kept=${res.keptFaces}, removedWalls=${res.removedWalls}, addedUpper=${res.addedUpperFaces}; plus cliffstairs (ID ${CLIFFSTAIRS_ID}).`,
  );
}
