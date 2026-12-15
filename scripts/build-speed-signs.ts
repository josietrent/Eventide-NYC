/**
 * build-speed-signs.ts
 *
 * Generates custom physical 35 MPH & 55 MPH speed limit road sign assets:
 *  - data/models/gta3.img/speedsigns.txd  (speed25/35/40/50/55/70_64, signmetal)
 *  - data/models/gta3.img/speedsign35.dff (ID 1271)
 *  - data/models/gta3.img/speedsign55.dff (ID 1272)
 *  - data/models/gta3.img/speedsign25.dff (ID 3194)
 *  - data/models/gta3.img/speedsign40.dff (ID 3195)
 *  - data/models/gta3.img/speedsign50.dff (ID 3196)
 *  - data/models/gta3.img/speedsign70.dff (ID 3197)
 *  - data/models/coll/generic.col         (idempotent COLL entries for 1271 & 1272)
 *  - data/maps/generic.IDE                (cloned from $GTA3 if needed; registers 1271 & 1272)
 *  - 7 bridge/tunnel approach IPLs in data/maps/ (curb-side 55 / 35 signs)
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";

const RW_VER = 0x0800ffff;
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

// ============================================================================
// Procedural Sign Textures (speed35_64, speed55_64, signmetal)
// ============================================================================
const FONT_5X7: Record<string, string[]> = {
  S: ["01110", "10001", "10000", "01110", "00001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
};

const DIGIT_7X9: Record<string, string[]> = {
  "0": [
    "0111110",
    "1100011",
    "1100111",
    "1101011",
    "1110011",
    "1100011",
    "1100011",
    "0111110",
    "0000000",
  ],
  "2": [
    "0111110",
    "1100011",
    "0000011",
    "0000110",
    "0011100",
    "0110000",
    "1100000",
    "1111111",
    "0000000",
  ],
  "3": [
    "0111110",
    "1100011",
    "0000011",
    "0011110",
    "0000011",
    "0000011",
    "1100011",
    "0111110",
    "0000000",
  ],
  "4": [
    "0001110",
    "0011110",
    "0110110",
    "1100110",
    "1111111",
    "0000110",
    "0000110",
    "0000110",
    "0000000",
  ],
  "5": [
    "1111111",
    "1100000",
    "1100000",
    "1111110",
    "0000011",
    "0000011",
    "1100011",
    "0111110",
    "0000000",
  ],
  "6": [
    "0111110",
    "1100011",
    "1100000",
    "1111110",
    "1100011",
    "1100011",
    "1100011",
    "0111110",
    "0000000",
  ],
  "7": [
    "1111111",
    "0000011",
    "0000110",
    "0001100",
    "0011000",
    "0011000",
    "0011000",
    "0011000",
    "0000000",
  ],
};

function sdRoundedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
  r: number,
): number {
  const qx = Math.abs(px - cx) - hx + r;
  const qy = Math.abs(py - cy) - hy + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function drawBitmapWord(
  rgba: Uint8Array,
  W: number,
  H: number,
  text: string,
  centerX: number,
  topY: number,
  scaleX: number,
  scaleY: number,
  gap: number,
  r: number,
  g: number,
  b: number,
) {
  const gw = 5 * scaleX;
  const totalW = text.length * gw + (text.length - 1) * gap;
  let curX = Math.round(centerX - totalW / 2);
  for (const ch of text) {
    const bmp = FONT_5X7[ch];
    if (bmp) {
      for (let row = 0; row < bmp.length; row++) {
        for (let col = 0; col < 5; col++) {
          if (bmp[row][col] !== "1") continue;
          const x0 = curX + col * scaleX;
          const y0 = topY + row * scaleY;
          for (let yy = y0; yy < y0 + scaleY; yy++) {
            for (let xx = x0; xx < x0 + scaleX; xx++) {
              if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
              const idx = (yy * W + xx) * 4;
              rgba[idx + 0] = r;
              rgba[idx + 1] = g;
              rgba[idx + 2] = b;
              rgba[idx + 3] = 255;
            }
          }
        }
      }
    }
    curX += gw + gap;
  }
}

function drawBitmapDigits(
  rgba: Uint8Array,
  W: number,
  H: number,
  digits: string,
  centerX: number,
  topY: number,
  scaleX: number,
  scaleY: number,
  gap: number,
  r: number,
  g: number,
  b: number,
) {
  const dw = 7 * scaleX;
  const totalW = digits.length * dw + (digits.length - 1) * gap;
  let curX = Math.round(centerX - totalW / 2);
  for (const ch of digits) {
    const bmp = DIGIT_7X9[ch];
    if (bmp) {
      for (let row = 0; row < bmp.length; row++) {
        for (let col = 0; col < 7; col++) {
          if (bmp[row][col] !== "1") continue;
          const x0 = curX + col * scaleX;
          const y0 = topY + row * scaleY;
          for (let yy = y0; yy < y0 + scaleY; yy++) {
            for (let xx = x0; xx < x0 + scaleX; xx++) {
              if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
              const idx = (yy * W + xx) * 4;
              rgba[idx + 0] = r;
              rgba[idx + 1] = g;
              rgba[idx + 2] = b;
              rgba[idx + 3] = 255;
            }
          }
        }
      }
    }
    curX += dw + gap;
  }
}

function generateSpeedLimitSignRgba(digits: "35" | "55"): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const dx = x + 0.5 - 64;
      const dy = y + 0.5 - 64;
      const edgeNoise = ((x * 73856093) ^ (y * 19349663)) & 7;

      // Subtle off-white weathered plate
      let r = 230 - edgeNoise;
      let g = 229 - edgeNoise;
      let b = 221 - edgeNoise;

      // Slight vertical grime gradient
      const vig = Math.max(
        0,
        (Math.abs(dx) / 64) * 6 + (dy > 0 ? (dy / 64) * 8 : 0),
      );
      r = Math.max(0, Math.round(r - vig));
      g = Math.max(0, Math.round(g - vig));
      b = Math.max(0, Math.round(b - vig));

      const outerDist = sdRoundedBox(x + 0.5, y + 0.5, 64, 64, 59, 60, 8);
      if (outerDist > 0) {
        // Outer aluminum margin bevel
        r = 178 - edgeNoise;
        g = 180 - edgeNoise;
        b = 176 - edgeNoise;
      } else if (outerDist > -3.5) {
        // Crisp black MUTCD border
        r = 20;
        g = 22;
        b = 22;
      }

      rgba[idx + 0] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  // Top header text: "SPEED" / "LIMIT"
  drawBitmapWord(rgba, W, H, "SPEED", 64, 15, 3, 3, 3, 20, 22, 22);
  drawBitmapWord(rgba, W, H, "LIMIT", 64, 41, 3, 3, 3, 20, 22, 22);

  // Bold large speed limit digits: "35" or "55"
  drawBitmapDigits(rgba, W, H, digits, 64, 68, 5, 5, 10, 18, 20, 20);

  // Two subtle mounting bolts (top/bottom center margin)
  for (const [bx, by] of [
    [64, 11],
    [64, 116],
  ]) {
    for (let yy = by - 2; yy <= by + 2; yy++) {
      for (let xx = bx - 2; xx <= bx + 2; xx++) {
        if (Math.hypot(xx - bx, yy - by) <= 2.1) {
          const idx = (yy * W + xx) * 4;
          rgba[idx + 0] = 110;
          rgba[idx + 1] = 114;
          rgba[idx + 2] = 118;
        }
      }
    }
  }

  return rgba;
}

function generateSignMetalRgba(): Uint8Array {
  const W = 64;
  const H = 64;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const streak = ((x * 29 + (y >> 2) * 7) % 13) - 6;
      const shade = 104 + streak;
      rgba[idx + 0] = shade;
      rgba[idx + 1] = shade + 3;
      rgba[idx + 2] = shade + 7;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

// ============================================================================
// RenderWare DFF Builder (matches stock bussign1 / noparkingsign1 dimensions)
// ============================================================================
interface MeshBuilder {
  verts: [number, number, number][];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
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
  color: number,
) {
  const base = m.verts.length;
  m.verts.push(p0, p1, p2, p3);
  m.uvs.push(uv0, uv1, uv2, uv3);
  m.prelit.push(color, color, color, color);
  // Winding (p0 -> p1 -> p2) produces outward normal (p1 - p0) x (p2 - p0)
  m.tris.push({ a: base + 0, b: base + 1, c: base + 2, mat });
  m.tris.push({ a: base + 0, b: base + 2, c: base + 3, mat });
}

function addBox(
  m: MeshBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  frontMat: number,
  otherMat: number,
  frontColor: number,
  otherColor: number,
) {
  // -Y face (front)
  addQuad(
    m,
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y0, z1],
    [x0, y0, z1],
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
    frontMat,
    frontColor,
  );
  // +Y face (back)
  addQuad(
    m,
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y1, z1],
    [x1, y1, z1],
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
    otherMat,
    otherColor,
  );
  // -X face (left)
  addQuad(
    m,
    [x0, y1, z0],
    [x0, y0, z0],
    [x0, y0, z1],
    [x0, y1, z1],
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
    otherMat,
    otherColor,
  );
  // +X face (right)
  addQuad(
    m,
    [x1, y0, z0],
    [x1, y1, z0],
    [x1, y1, z1],
    [x1, y0, z1],
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
    otherMat,
    otherColor,
  );
  // +Z face (top)
  addQuad(
    m,
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
    otherMat,
    otherColor,
  );
  // -Z face (bottom)
  addQuad(
    m,
    [x0, y1, z0],
    [x1, y1, z0],
    [x1, y0, z0],
    [x0, y0, z0],
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
    otherMat,
    otherColor,
  );
}

function buildMaterialChunk(texName: string): Uint8Array {
  const matStruct = new Uint8Array(28);
  const mdv = new DataView(matStruct.buffer);
  mdv.setUint32(0, 0, true); // flags
  mdv.setUint32(4, 0xffffffff, true); // color RGBA
  mdv.setUint32(8, 0, true); // unused
  mdv.setUint32(12, 1, true); // isTextured
  mdv.setFloat32(16, 1.0, true); // ambient
  mdv.setFloat32(20, 0.05, true); // specular
  mdv.setFloat32(24, 1.0, true); // diffuse

  const texStruct = u32(0x1102); // filter=LINEAR, uAddressing=WRAP, vAddressing=WRAP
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

function buildSpeedSignDff(
  frameName: string,
  frontTexName: string,
): Uint8Array {
  const m: MeshBuilder = { verts: [], uvs: [], prelit: [], tris: [] };

  // Metal post: Z = [-1.560 .. +1.340], thin square profile centered at X=0, Y=0.004
  addBox(
    m,
    -0.025,
    -0.021,
    -1.56,
    0.025,
    0.029,
    1.34,
    1,
    1,
    0xff9e9e9e,
    0xff8a8a8a,
  );

  // Rectangular Speed Limit plate mounted on the -Y face: Z = [+0.620 .. +1.460], X = [-0.300 .. +0.300]
  addBox(
    m,
    -0.3,
    -0.042,
    0.62,
    0.3,
    -0.022,
    1.46,
    0,
    1,
    0xffe6e6e6,
    0xffa8a8a8,
  );

  // Geometry Struct (0x01) matching RW 3.2/3.3 flags = 0x1002C
  const nVert = m.verts.length;
  const nTri = m.tris.length;
  const geomStructSize =
    28 + nVert * 4 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12;
  const geomStruct = new Uint8Array(geomStructSize);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, 0x0001002c, true);
  gdv.setUint32(4, nTri, true);
  gdv.setUint32(8, nVert, true);
  gdv.setUint32(12, 1, true); // numMorphTargets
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
  // Bounding sphere covering Z=[-1.56..1.46], X=[-0.30..0.30]
  gdv.setFloat32(q, 0.0, true);
  gdv.setFloat32(q + 4, 0.0, true);
  gdv.setFloat32(q + 8, -0.05, true);
  gdv.setFloat32(q + 12, Math.hypot(0.3, 0.05, 1.52), true);
  gdv.setUint32(q + 16, 1, true); // hasPositions
  gdv.setUint32(q + 20, 0, true); // hasNormals
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, m.verts[i][0], true);
    gdv.setFloat32(q + 4, m.verts[i][1], true);
    gdv.setFloat32(q + 8, m.verts[i][2], true);
    q += 12;
  }

  // MaterialList (0x08): mat 0 = frontTexName, mat 1 = signmetal
  const matListStruct = new Uint8Array(12);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 2, true);
  mldv.setInt32(4, -1, true);
  mldv.setInt32(8, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([
      rwChunk(0x01, matListStruct),
      buildMaterialChunk(frontTexName),
      buildMaterialChunk("signmetal"),
    ]),
  );

  // BinMeshPLG (0x50E)
  const mat0Indices: number[] = [];
  const mat1Indices: number[] = [];
  for (const t of m.tris) {
    (t.mat === 0 ? mat0Indices : mat1Indices).push(t.a, t.b, t.c);
  }
  const binMeshBytes = new Uint8Array(
    12 + (8 + mat0Indices.length * 4) + (8 + mat1Indices.length * 4),
  );
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true); // tri list
  bdv.setUint32(4, 2, true); // numSplits
  bdv.setUint32(8, mat0Indices.length + mat1Indices.length, true);
  let bo = 12;
  for (const [matIdx, indices] of [
    [0, mat0Indices],
    [1, mat1Indices],
  ] as const) {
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
// COL v1 Entry Builder (matches bussign1 / noparkingsign1 in generic.col)
// ============================================================================
function buildSignColEntry(modelName: string, modelId: number): Uint8Array {
  const nSpheres = 2;
  const nBoxes = 1;
  const bodySize = 24 + 40 + 4 + nSpheres * 20 + 4 + 4 + nBoxes * 28 + 4 + 4;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);

  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  // TBounds: radius, center(3f), min(3f), max(3f)
  dv.setFloat32(32, 1.6, true);
  dv.setFloat32(36, 0.0, true);
  dv.setFloat32(40, 0.0, true);
  dv.setFloat32(44, -0.05, true);
  dv.setFloat32(48, -0.3, true);
  dv.setFloat32(52, -0.22, true);
  dv.setFloat32(56, -1.56, true);
  dv.setFloat32(60, 0.3, true);
  dv.setFloat32(64, 0.22, true);
  dv.setFloat32(68, 1.46, true);

  let q = 72;
  dv.setUint32(q, nSpheres, true);
  q += 4;
  // Spheres: radius(f32), center(3f), surface(u8, u8, u8, u8)
  for (const [r, cx, cy, cz, surf] of [
    [0.2, 0.0, 0.0, -1.18, 12],
    [0.24, 0.0, 0.0, 1.04, 12],
  ]) {
    dv.setFloat32(q, r, true);
    dv.setFloat32(q + 4, cx, true);
    dv.setFloat32(q + 8, cy, true);
    dv.setFloat32(q + 12, cz, true);
    out[q + 16] = surf;
    q += 20;
  }

  dv.setUint32(q, 0, true); // unknown
  dv.setUint32(q + 4, nBoxes, true);
  q += 8;

  // Box post: [-0.033, -0.033, -1.560]..[0.033, 0.033, 1.450]
  for (const [i, v] of [-0.033, -0.033, -1.56, 0.033, 0.033, 1.45].entries()) {
    dv.setFloat32(q + i * 4, v, true);
  }
  out[q + 24] = 12; // metal pole surface
  q += 28;

  dv.setUint32(q, 0, true); // nVerts
  dv.setUint32(q + 4, 0, true); // nFaces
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
// Portal IPL Placements (COL-verified ground Z + 1.56m sign center height)
// Two-lane / divided bridge approaches stay 55 MPH; genuine 35 <-> 55 portals
// keep paired speedsign35 / speedsign55 signs, while 55 <-> 55 portals post
// speedsign55 entering the bridge/tunnel without conflicting speedsign35 exits.
// ============================================================================
const PORTAL_IPL_PLACEMENTS: Record<string, string[]> = {
  "industse/industSE.ipl": [
    "3197, speedsign70, 1020.0, -913.0, 16.07, 1, 1, 1, 0, 0, 0.707107, 0.707107",
    "3196, speedsign50, 1358.0, -795.0, 16.53, 1, 1, 1, 0, 0, 0, 1",
  ],
  "industne/industNE.ipl": [
    "3194, speedsign25, 1335.3, -247.0, 51.19, 1, 1, 1, 0, 0, 1, 0",
  ],
  "comse/comSE.ipl": [
    "3197, speedsign70, 305.0, -946.2, 34.79, 1, 1, 1, 0, 0, -0.707107, 0.707107",
  ],
  "industnw/industNW.ipl": [
    "3196, speedsign50, 1033.5, 117.2, 9.84, 1, 1, 1, 0, 0, 0.991445, -0.130526",
  ],
  "comntop/comNtop.ipl": [
    "3196, speedsign50, 271.0, 35.0, 12.71, 1, 1, 1, 0, 0, -1, 0",
    "3195, speedsign40, 286.0, 35.0, 11.95, 1, 1, 1, 0, 0, 0, 1",
    "3196, speedsign50, 230.0, -400.0, 26.76, 1, 1, 1, 0, 0, 0, 1",
  ],
  "comnbtm/comNbtm.ipl": [
    "3197, speedsign70, -35.0, -615.4, 42.08, 1, 1, 1, 0, 0, 0.707107, 0.707107",
    "3196, speedsign50, 212.0, -685.0, 26.76, 1, 1, 1, 0, 0, 0.707107, 0.707107",
  ],
  "landsw/landsw.ipl": [
    "3197, speedsign70, -560.0, -647.2, 40.84, 1, 1, 1, 0, 0, -0.707107, 0.707107",
    "3196, speedsign50, -651.8, -480.0, 19.23, 1, 1, 1, 0, 0, 0, 1",
  ],
  "landne/landne.ipl": [
    "3194, speedsign25, -730.5, 59.0, 4.36, 1, 1, 1, 0, 0, 0.707107, 0.707107",
    "3196, speedsign50, -730.5, 36.0, 4.36, 1, 1, 1, 0, 0, -0.707107, 0.707107",
    // North Shoreside hill_tunnel2 south portal (25 <-> 70)
    "3197, speedsign70, -268.8, 406.8, 84.17, 1, 1, 1, 0, 0, 0, 1",
    "3194, speedsign25, -290.8, 407.5, 84.30, 1, 1, 1, 0, 0, 1, 0",
    // North Shoreside hill_tunnel1 west portal (40 <-> 70)
    "3195, speedsign40, -901.8, 581.0, 78.48, 1, 1, 1, 0, 0, 1, 0",
    "3197, speedsign70, -877.8, 534.14, 69.25, 1, 1, 1, 0, 0, 0, 1",
    // North Shoreside upper tunnel portals (70 <-> 70 Interstate, placed 0.7m behind curb on Pave04_128)
    "3197, speedsign70, -243.8, 684.0, 173.22, 1, 1, 1, 0, 0, 0, 1",
    "3197, speedsign70, -267.1, 684.0, 173.22, 1, 1, 1, 0, 0, 1, 0",
    "3197, speedsign70, -270.0, 745.0, 172.57, 1, 1, 1, 0, 0, 0.707107, 0.707107",
    "3197, speedsign70, -270.0, 730.0, 172.63, 1, 1, 1, 0, 0, -0.707107, 0.707107",
  ],
};

function readGta3Dir(repoDir: string): string {
  const envText = Deno.readTextFileSync(join(repoDir, ".env"));
  const m = envText.match(/^GTA3=(.+)$/m);
  if (!m) throw new Error("GTA3 missing from .env");
  return m[1].trim().replace(/^["']|["']$/g, "");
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
    if (existingLines.length !== rawLines.length) {
      changed = true;
    }
    const existingKeys = new Set(existingLines.map(dedupeKeyFn));
    const additions = linesToEnsure.filter(
      (l) => !existingKeys.has(dedupeKeyFn(l)),
    );
    if (additions.length === 0 && !changed) {
      return `${hdr}${nl}${body}${nl}end`;
    }
    if (additions.length > 0) {
      changed = true;
    }
    return `${hdr}${nl}${[...existingLines, ...additions].join(nl)}${nl}end`;
  });
  return { updated, changed };
}

export async function buildSpeedSigns(repoDir: string): Promise<void> {
  const gta3Dir = readGta3Dir(repoDir);
  const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
  const modelsCollDir = join(repoDir, "data", "models", "coll");
  await ensureDir(modelsImgDir);
  await ensureDir(modelsCollDir);

  // 1. speedsigns.txd (RenderWare 3.3, 32-bit opaque BGRA)
  const signSpecs = [
    { id: 1271, mph: "35", model: "speedsign35", tex: "speed35_64" },
    { id: 1272, mph: "55", model: "speedsign55", tex: "speed55_64" },
    { id: 3194, mph: "25", model: "speedsign25", tex: "speed25_64" },
    { id: 3195, mph: "40", model: "speedsign40", tex: "speed40_64" },
    { id: 3196, mph: "50", model: "speedsign50", tex: "speed50_64" },
    { id: 3197, mph: "65", model: "speedsign70", tex: "speed70_64" },
  ] as const;

  const txdBytes = buildRw33Txd([
    ...signSpecs.map((s) => ({
      name: s.tex,
      width: 128,
      height: 128,
      rgba: generateSpeedLimitSignRgba(s.mph),
      opaque: true,
    })),
    {
      name: "signmetal",
      width: 64,
      height: 64,
      rgba: generateSignMetalRgba(),
      opaque: true,
    },
  ]);
  await Deno.writeFile(join(modelsImgDir, "speedsigns.txd"), txdBytes);

  // 2. speedsign*.dff
  for (const s of signSpecs) {
    await Deno.writeFile(
      join(modelsImgDir, `${s.model}.dff`),
      buildSpeedSignDff(s.model, s.tex),
    );
  }

  // 3. Merge speedsign* COLL into data/models/coll/generic.col
  const genericColPath = join(modelsCollDir, "generic.col");
  let baseCol: Uint8Array;
  try {
    baseCol = await Deno.readFile(genericColPath);
  } catch {
    baseCol = await Deno.readFile(
      join(gta3Dir, "models", "coll", "generic.col"),
    );
  }
  const colReplacements = new Map<string, Uint8Array>(
    signSpecs.map((s) => [s.model, buildSignColEntry(s.model, s.id)]),
  );
  const updatedCol = mergeIntoGenericCol(baseCol, colReplacements);
  await Deno.writeFile(genericColPath, updatedCol);

  // 4. Register IDs in data/maps/generic.IDE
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
    signSpecs.map((s) => `${s.id}, ${s.model}, speedsigns, 1, 120, 0`),
    (ln) => ln.split(",")[0]?.trim() ?? "",
  );
  if (ideChanged || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  // 5. Ensure clean portal sign placements exist in data/maps/*/*.ipl
  for (const [relPath, signLines] of Object.entries(PORTAL_IPL_PLACEMENTS)) {
    const outPath = join(repoDir, "data", "maps", relPath);
    await ensureDir(dirname(outPath));
    let iplText: string;
    const existed = await fileExists(outPath);
    if (existed) {
      iplText = await Deno.readTextFile(outPath);
    } else {
      iplText = await Deno.readTextFile(join(gta3Dir, "data", "maps", relPath));
    }
    const { updated: patchedIpl, changed: iplChanged } = patchSectionLines(
      iplText,
      "inst",
      signLines,
      (ln) => {
        const parts = ln.split(",").map((s) => s.trim());
        if (parts.length < 5) return ln.trim();
        return `${parts[0]}|${Number(parts[2]).toFixed(1)}|${Number(parts[3]).toFixed(1)}`;
      },
      (ln) => {
        const id = ln.split(",")[0]?.trim();
        return (
          id === "1271" ||
          id === "1272" ||
          id === "3194" ||
          id === "3195" ||
          id === "3196" ||
          id === "3197"
        );
      },
    );
    if (!existed || iplChanged) {
      await Deno.writeTextFile(outPath, patchedIpl);
    }
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isFile;
  } catch {
    return false;
  }
}

if (import.meta.main) {
  await buildSpeedSigns(Deno.cwd());
  console.log(
    "Generated speedsigns.txd, speedsign35.dff, speedsign55.dff, generic.col entries, generic.IDE, and portal IPLs.",
  );
}
