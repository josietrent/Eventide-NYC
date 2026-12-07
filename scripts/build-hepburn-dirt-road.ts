/**
 * build-hepburn-dirt-road.ts
 *
 * Carves & builds a drivable Wichita Gardens-style dirt road (`dirt64b` +
 * `dirt64b_grass` + `Grass_128HV` cut-bank slopes) through the Hepburn Heights
 * hillside connecting:
 *   - Top (sidewalk edge):    (781.772, -63.100, +2.514)  [ped z ~ +3.55]
 *   - Bottom (curb/sidewalk): (827.342, -96.746, -5.760) -> (828.502, -97.893, -5.960)
 *
 * Outputs (sourced idempotently from vanilla $GTA3 archives):
 *   - data/models/gta3.img/ind_land149.dff
 *   - data/models/gta3.img/ind_land052.dff
 *   - data/models/gta3.img/ind_customroad118.dff
 *   - data/models/gta3.img/treepatchindnew.dff
 *   - data/models/gta3.img/LODepatchindnew.dff
 *   - data/models/gta3.img/treepatch2.dff
 *   - data/models/gta3.img/LODepatch2.dff
 *   - data/maps/industnw/industNW.col   (patched ind_land149 & ind_land052)
 *   - data/maps/indroads/indroads.col   (patched ind_customroad118)
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const dec = new TextDecoder();
const enc = new TextEncoder();

// World origins (translating DFF/COL local <-> world space; zero rotation on all these chunks)
const ORIG_149: [number, number, number] = [807.985, -111.356, -1.73853];
const ORIG_052: [number, number, number] = [823.149, 31.2188, 4.39167];
const ORIG_118: [number, number, number] = [842.604, -111.993, -5.81639];
const ORIG_TP_INDNEW: [number, number, number] = [836.889, -99.6412, 11.438];
const ORIG_TP_2: [number, number, number] = [855.644, -45.4969, 6.55812];

// Road dimensions matching Shoreside landpart96.dff
const W_DIRT = 2.5; // half-width of dirt64b track -> 5.0m drivable dirt bed
const W_EDGE = 4.2; // outer edge of dirt64b_grass feather skirt (1.7m skirt each side)
const N_STATIONS = 24;

// Cubic Bezier centerline P0 (sidewalk edge) -> P3 (ind_customroad118 back curb corner)
const BZ_P0: [number, number] = [781.772, -63.1];
const BZ_P1: [number, number] = [798.5, -61.8];
const BZ_P2: [number, number] = [815.5, -77.5];
const BZ_P3: [number, number] = [827.342, -96.746];

const Z_TOP = 2.514;
const Z_CURB_BACK = -5.76;

// Untouched 21-vertex outer boundary polygon (CCW in world XY) of the removed vanilla tris:
//   - ind_land149 removed tris (26): [38,39,40,41,50,51,62,63,74,75,86,87,91,130,132,133,135,211..219]
//   - ind_land052 removed tris (6):  [15,149,259,265,269,270]
const REMOVED_149_TRIS = new Set([
  38, 39, 40, 41, 50, 51, 62, 63, 74, 75, 86, 87, 91, 130, 132, 133, 135, 211,
  212, 213, 214, 215, 216, 217, 218, 219,
]);
const REMOVED_052_TRIS = new Set([15, 149, 259, 265, 269, 270]);

interface RimVertex {
  xyz: [number, number, number];
  prelit: number;
}

const LOOP0: RimVertex[] = [
  { xyz: [814.416, -105.282, -4.171], prelit: 0xffd5d5d5 }, // 0
  { xyz: [818.184, -107.895, -5.309], prelit: 0xff383838 }, // 1 (curb SW)
  { xyz: [827.342, -96.746, Z_CURB_BACK], prelit: 0xff3b3b3b }, // 2 (curb center - lowered)
  { xyz: [838.475, -87.604, -5.103], prelit: 0xff383838 }, // 3 (curb NE)
  { xyz: [836.968, -84.771, -3.885], prelit: 0xffa9a9a9 }, // 4
  { xyz: [833.013, -77.39, 1.818], prelit: 0xffc8c8c8 }, // 5
  { xyz: [827.009, -82.858, 1.148], prelit: 0xffd1d1d1 }, // 6
  { xyz: [821.605, -73.996, 3.71], prelit: 0xff686868 }, // 7
  { xyz: [816.7, -67.088, 4.082], prelit: 0xff585858 }, // 8
  { xyz: [812.218, -61.147, 4.082], prelit: 0xff585858 }, // 9
  { xyz: [808.941, -57.222, 3.982], prelit: 0xff585858 }, // 10 (ind_land052 / ind_land149 seam East)
  { xyz: [812.18, -41.33, 5.35], prelit: 0xff606060 }, // 11
  { xyz: [801.3, -42.75, 5.44], prelit: 0xff707070 }, // 12
  { xyz: [790.45, -42.98, 3.9], prelit: 0xff808080 }, // 13
  { xyz: [781.772, -55.06, 2.514], prelit: 0xffc2c2c2 }, // 14 (top sidewalk NE)
  { xyz: [781.772, -72.0, 2.514], prelit: 0xffc2c2c2 }, // 15 (top sidewalk SW / seam West)
  { xyz: [789.34, -76.5, 3.27], prelit: 0xff585858 }, // 16
  { xyz: [797.448, -81.309, 4.082], prelit: 0xff525252 }, // 17
  { xyz: [802.187, -86.47, 4.082], prelit: 0xff484848 }, // 18
  { xyz: [807.748, -90.644, 2.521], prelit: 0xff484848 }, // 19
  { xyz: [815.142, -95.484, -0.719], prelit: 0xffc6c6c6 }, // 20
];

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

function readGta3Dir(repoDir: string): string {
  const envText = Deno.readTextFileSync(join(repoDir, ".env"));
  const m = envText.match(/^GTA3=(.+)$/m);
  if (!m) throw new Error("GTA3 missing from .env");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

function readGta3ImgEntry(gta3Dir: string, entryName: string): Uint8Array {
  const dirBytes = Deno.readFileSync(join(gta3Dir, "models", "gta3.dir"));
  const dirDv = new DataView(dirBytes.buffer);
  const target = entryName.toLowerCase();
  for (let i = 0; i + 32 <= dirBytes.length; i += 32) {
    const rawName = dirBytes.subarray(i + 8, i + 32);
    const z = rawName.indexOf(0);
    const name = dec
      .decode(z >= 0 ? rawName.subarray(0, z) : rawName)
      .toLowerCase();
    if (name === target) {
      const off = dirDv.getUint32(i, true) * 2048;
      const size = dirDv.getUint32(i + 4, true) * 2048;
      const f = Deno.openSync(join(gta3Dir, "models", "gta3.img"), {
        read: true,
      });
      const buf = new Uint8Array(size);
      f.seekSync(off, Deno.SeekMode.Start);
      let readTotal = 0;
      while (readTotal < size) {
        const n = f.readSync(buf.subarray(readTotal));
        if (n === null) break;
        readTotal += n;
      }
      f.close();
      return buf;
    }
  }
  throw new Error(`Missing ${entryName} in gta3.dir`);
}

interface ParsedDff {
  clumpChildren: { type: number; raw: Uint8Array; ver: number }[];
  glHdrChunk: Uint8Array;
  geomVer: number;
  glVer: number;
  flags: number;
  nMorph: number;
  morphFloats: [number, number, number];
  hasPos: number;
  hasNorm: number;
  prelit: number[];
  uvs: [number, number][];
  tris: { a: number; b: number; c: number; mat: number }[];
  verts: [number, number, number][];
  matChunks: Uint8Array[];
  extOther: Uint8Array[];
}

function parseSingleGeomDff(src: Uint8Array): ParsedDff {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const clumpLen = dv.getUint32(4, true);
  const clumpEnd = 12 + clumpLen;

  const clumpChildren: { type: number; raw: Uint8Array; ver: number }[] = [];
  let p = 12;
  let glHdrChunk: Uint8Array | null = null;
  let glVer = RW_VER;
  let geomVer = RW_VER;
  let flags = 0;
  let nMorph = 1;
  let morphFloats: [number, number, number] = [1, 1, 1];
  let hasPos = 1;
  let hasNorm = 0;
  const prelit: number[] = [];
  const uvs: [number, number][] = [];
  const tris: { a: number; b: number; c: number; mat: number }[] = [];
  const verts: [number, number, number][] = [];
  const matChunks: Uint8Array[] = [];
  const extOther: Uint8Array[] = [];

  while (p + 12 <= clumpEnd) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    const v = dv.getUint32(p + 8, true);
    clumpChildren.push({ type: t, raw: src.slice(p, p + 12 + s), ver: v });

    if (t === 0x1a) {
      glVer = v;
      const glStart = p + 12;
      glHdrChunk = src.slice(glStart, glStart + 16);
      const gStart = glStart + 16;
      const gSize = dv.getUint32(gStart + 4, true);
      geomVer = dv.getUint32(gStart + 8, true);

      let gp = gStart + 12;
      const gEnd = gp + gSize;
      while (gp + 12 <= gEnd) {
        const gt = dv.getUint32(gp, true);
        const gs = dv.getUint32(gp + 4, true);
        const gb = gp + 12;
        const ge = gb + gs;
        if (gt === 0x01) {
          flags = dv.getUint32(gb, true);
          const nTri = dv.getUint32(gb + 4, true);
          const nVert = dv.getUint32(gb + 8, true);
          nMorph = dv.getUint32(gb + 12, true);
          morphFloats = [
            dv.getFloat32(gb + 16, true),
            dv.getFloat32(gb + 20, true),
            dv.getFloat32(gb + 24, true),
          ];
          let q = gb + 28;
          if (flags & 0x08) {
            for (let i = 0; i < nVert; i++) {
              prelit.push(dv.getUint32(q, true));
              q += 4;
            }
          }
          if (flags & (0x04 | 0x80)) {
            for (let i = 0; i < nVert; i++) {
              uvs.push([dv.getFloat32(q, true), dv.getFloat32(q + 4, true)]);
              q += 8;
            }
          }
          // RenderWare RpTriangle on-disk: [v2 (+0), v1 (+2), mat (+4), v3 (+6)]
          for (let i = 0; i < nTri; i++) {
            const b = dv.getUint16(q, true);
            const a = dv.getUint16(q + 2, true);
            const mat = dv.getUint16(q + 4, true);
            const c = dv.getUint16(q + 6, true);
            tris.push({ a, b, c, mat });
            q += 8;
          }
          hasPos = dv.getUint32(q + 16, true);
          hasNorm = dv.getUint32(q + 20, true);
          q += 24;
          for (let i = 0; i < nVert; i++) {
            verts.push([
              dv.getFloat32(q, true),
              dv.getFloat32(q + 4, true),
              dv.getFloat32(q + 8, true),
            ]);
            q += 12;
          }
        } else if (gt === 0x08) {
          let mp = gb;
          while (mp + 12 <= ge) {
            const mt = dv.getUint32(mp, true);
            const ms = dv.getUint32(mp + 4, true);
            if (mt === 0x07) matChunks.push(src.slice(mp, mp + 12 + ms));
            mp += 12 + ms;
          }
        } else if (gt === 0x03) {
          let ep = gb;
          while (ep + 12 <= ge) {
            const et = dv.getUint32(ep, true);
            const es = dv.getUint32(ep + 4, true);
            if (et !== 0x50e) extOther.push(src.slice(ep, ep + 12 + es));
            ep += 12 + es;
          }
        }
        gp = ge;
      }
    }
    p += 12 + s;
  }

  if (!glHdrChunk) throw new Error("GeometryList missing in DFF");
  if (hasNorm !== 0) throw new Error("Unexpected normals in static world DFF");
  return {
    clumpChildren,
    glHdrChunk,
    geomVer,
    glVer,
    flags,
    nMorph,
    morphFloats,
    hasPos,
    hasNorm,
    prelit,
    uvs,
    tris,
    verts,
    matChunks,
    extOther,
  };
}

function serializeDff(d: ParsedDff): Uint8Array {
  const nV = d.verts.length;
  const nT = d.tris.length;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of d.verts) {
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
  let rad = 0;
  for (const [x, y, z] of d.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > rad) rad = r;
  }

  const hasPrelit = (d.flags & 0x08) !== 0;
  const hasUv = (d.flags & (0x04 | 0x80)) !== 0;
  const geomStructSize =
    28 +
    (hasPrelit ? nV * 4 : 0) +
    (hasUv ? nV * 8 : 0) +
    nT * 8 +
    24 +
    nV * 12;

  const geomStruct = new Uint8Array(geomStructSize);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, d.flags, true);
  gdv.setUint32(4, nT, true);
  gdv.setUint32(8, nV, true);
  gdv.setUint32(12, d.nMorph, true);
  gdv.setFloat32(16, d.morphFloats[0], true);
  gdv.setFloat32(20, d.morphFloats[1], true);
  gdv.setFloat32(24, d.morphFloats[2], true);

  let q = 28;
  if (hasPrelit) {
    for (let i = 0; i < nV; i++) {
      gdv.setUint32(q, d.prelit[i] >>> 0, true);
      q += 4;
    }
  }
  if (hasUv) {
    for (let i = 0; i < nV; i++) {
      gdv.setFloat32(q, d.uvs[i][0], true);
      gdv.setFloat32(q + 4, d.uvs[i][1], true);
      q += 8;
    }
  }
  for (const t of d.tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }
  gdv.setFloat32(q, cx, true);
  gdv.setFloat32(q + 4, cy, true);
  gdv.setFloat32(q + 8, cz, true);
  gdv.setFloat32(q + 12, rad + 0.1, true);
  gdv.setUint32(q + 16, d.hasPos, true);
  gdv.setUint32(q + 20, d.hasNorm, true);
  q += 24;
  for (const [x, y, z] of d.verts) {
    gdv.setFloat32(q, x, true);
    gdv.setFloat32(q + 4, y, true);
    gdv.setFloat32(q + 8, z, true);
    q += 12;
  }

  const mlStruct = new Uint8Array(4 + d.matChunks.length * 4);
  const mlDv = new DataView(mlStruct.buffer);
  mlDv.setUint32(0, d.matChunks.length, true);
  for (let i = 0; i < d.matChunks.length; i++)
    mlDv.setInt32(4 + i * 4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, mlStruct, d.geomVer), ...d.matChunks]),
    d.geomVer,
  );

  const splitMap = new Map<number, number[]>();
  for (const t of d.tris) {
    let arr = splitMap.get(t.mat);
    if (!arr) {
      arr = [];
      splitMap.set(t.mat, arr);
    }
    arr.push(t.a, t.b, t.c);
  }
  const splits = [...splitMap.entries()].sort((a, b) => a[0] - b[0]);
  const totIdx = splits.reduce((acc, s) => acc + s[1].length, 0);
  const binSize = 12 + splits.reduce((acc, s) => acc + 8 + s[1].length * 4, 0);
  const binBuf = new Uint8Array(binSize);
  const bdv = new DataView(binBuf.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, splits.length, true);
  bdv.setUint32(8, totIdx, true);
  let bo = 12;
  for (const [matIdx, idxs] of splits) {
    bdv.setUint32(bo, idxs.length, true);
    bdv.setUint32(bo + 4, matIdx, true);
    bo += 8;
    for (const idx of idxs) {
      bdv.setUint32(bo, idx, true);
      bo += 4;
    }
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binBuf, d.geomVer), ...d.extOther]),
    d.geomVer,
  );
  const geomChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct, d.geomVer), matListChunk, geomExtChunk]),
    d.geomVer,
  );
  const glChunk = rwChunk(0x1a, concat([d.glHdrChunk, geomChunk]), d.glVer);

  const outChildren = d.clumpChildren.map((ch) =>
    ch.type === 0x1a ? glChunk : ch.raw,
  );
  return rwChunk(0x10, concat(outChildren), RW_VER);
}

interface WorldTri {
  pts: [
    { xyz: [number, number, number]; uv: [number, number]; prelit: number },
    { xyz: [number, number, number]; uv: [number, number]; prelit: number },
    { xyz: [number, number, number]; uv: [number, number]; prelit: number },
  ];
  tex: "dirt64b" | "dirt64b_grass" | "Grass_128HV";
  colMat: number;
}

function bzPos(t: number): [number, number] {
  const mt = 1 - t;
  return [
    mt * mt * mt * BZ_P0[0] +
      3 * mt * mt * t * BZ_P1[0] +
      3 * mt * t * t * BZ_P2[0] +
      t * t * t * BZ_P3[0],
    mt * mt * mt * BZ_P0[1] +
      3 * mt * mt * t * BZ_P1[1] +
      3 * mt * t * t * BZ_P2[1] +
      t * t * t * BZ_P3[1],
  ];
}

function bzTan(t: number): [number, number] {
  const mt = 1 - t;
  return [
    3 * mt * mt * (BZ_P1[0] - BZ_P0[0]) +
      6 * mt * t * (BZ_P2[0] - BZ_P1[0]) +
      3 * t * t * (BZ_P3[0] - BZ_P2[0]),
    3 * mt * mt * (BZ_P1[1] - BZ_P0[1]) +
      6 * mt * t * (BZ_P2[1] - BZ_P1[1]) +
      3 * t * t * (BZ_P3[1] - BZ_P2[1]),
  ];
}

function cross2D(
  a: [number, number],
  b: [number, number],
  c: [number, number],
): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function signedArea2D(poly: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function pointInTri2D(
  p: [number, number],
  a: [number, number],
  b: [number, number],
  c: [number, number],
): boolean {
  return (
    cross2D(a, b, p) >= -1e-6 &&
    cross2D(b, c, p) >= -1e-6 &&
    cross2D(c, a, p) >= -1e-6
  );
}

function triMinAngle(
  a: [number, number],
  b: [number, number],
  c: [number, number],
): number {
  const l0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const l1 = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const l2 = Math.hypot(a[0] - c[0], a[1] - c[1]);
  if (l0 < 1e-6 || l1 < 1e-6 || l2 < 1e-6) return 0;
  const A0 = Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        ((b[0] - a[0]) * (c[0] - a[0]) + (b[1] - a[1]) * (c[1] - a[1])) /
          (l0 * l2),
      ),
    ),
  );
  const A1 = Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        ((c[0] - b[0]) * (a[0] - b[0]) + (c[1] - b[1]) * (a[1] - b[1])) /
          (l1 * l0),
      ),
    ),
  );
  return Math.min(A0, A1, Math.PI - A0 - A1);
}

function triangulateSimpleCCW<T extends { xyz: [number, number, number] }>(
  poly: T[],
): [T, T, T][] {
  const pts2 = poly.map((v): [number, number] => [v.xyz[0], v.xyz[1]]);
  const area = signedArea2D(pts2);
  if (area <= 0)
    throw new Error(`Expected CCW polygon, got signedArea=${area.toFixed(3)}`);

  const remaining = poly.map((_, i) => i);
  const tris: [number, number, number][] = [];
  let guard = 0;

  while (remaining.length > 3) {
    if (++guard > poly.length * poly.length + 100) {
      throw new Error("Ear clipping stalled");
    }
    let clipped = false;
    const m = remaining.length;
    for (let k = 0; k < m; k++) {
      const iPrev = remaining[(k - 1 + m) % m];
      const iCurr = remaining[k];
      const iNext = remaining[(k + 1) % m];
      const A = pts2[iPrev],
        B = pts2[iCurr],
        C = pts2[iNext];
      if (cross2D(A, B, C) <= 1e-5) continue;

      let containsAny = false;
      for (let j = 0; j < m; j++) {
        const idx = remaining[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTri2D(pts2[idx], A, B, C)) {
          containsAny = true;
          break;
        }
      }
      if (!containsAny) {
        tris.push([iPrev, iCurr, iNext]);
        remaining.splice(k, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped)
      throw new Error(`No valid ear found (${remaining.length} vertices left)`);
  }
  tris.push([remaining[0], remaining[1], remaining[2]]);

  for (let pass = 0; pass < 40; pass++) {
    let flippedAny = false;
    for (let i = 0; i < tris.length; i++) {
      for (let j = i + 1; j < tris.length; j++) {
        const ti = tris[i],
          tj = tris[j];
        let shared: [number, number, number, number] | null = null;
        for (let ei = 0; ei < 3 && !shared; ei++) {
          const u = ti[ei],
            v = ti[(ei + 1) % 3],
            w1 = ti[(ei + 2) % 3];
          for (let ej = 0; ej < 3; ej++) {
            if (tj[ej] === v && tj[(ej + 1) % 3] === u) {
              shared = [u, v, w1, tj[(ej + 2) % 3]];
              break;
            }
          }
        }
        if (!shared) continue;
        const [u, v, w1, w2] = shared;
        if (
          cross2D(pts2[w1], pts2[u], pts2[w2]) <= 1e-5 ||
          cross2D(pts2[w2], pts2[v], pts2[w1]) <= 1e-5
        ) {
          continue;
        }
        const beforeMin = Math.min(
          triMinAngle(pts2[u], pts2[v], pts2[w1]),
          triMinAngle(pts2[v], pts2[u], pts2[w2]),
        );
        const afterMin = Math.min(
          triMinAngle(pts2[w1], pts2[u], pts2[w2]),
          triMinAngle(pts2[w2], pts2[v], pts2[w1]),
        );
        if (afterMin > beforeMin + 1e-4) {
          tris[i] = [w1, u, w2];
          tris[j] = [w2, v, w1];
          flippedAny = true;
        }
      }
    }
    if (!flippedAny) break;
  }

  let triArea = 0;
  for (const [a, b, c] of tris)
    triArea += cross2D(pts2[a], pts2[b], pts2[c]) * 0.5;
  if (Math.abs(triArea - area) > 0.05) {
    throw new Error(
      `Triangulated area mismatch: poly=${area.toFixed(3)}, tris=${triArea.toFixed(3)}`,
    );
  }
  return tris.map(([a, b, c]) => [poly[a], poly[b], poly[c]]);
}

function grassUv(xyz: [number, number, number]): [number, number] {
  return [(xyz[0] - 781.772) * 0.532, (-xyz[1] - 72.0) * 0.532];
}

function interpolatePrelit(x: number, y: number): number {
  let wSum = 0;
  let lumSum = 0;
  for (const rv of LOOP0) {
    const d2 = (x - rv.xyz[0]) ** 2 + (y - rv.xyz[1]) ** 2 + 12.0;
    const w = 1 / d2;
    wSum += w;
    lumSum += w * (rv.prelit & 0xff);
  }
  const b = Math.max(0x52, Math.min(0xc0, Math.round(lumSum / wSum)));
  return (0xff000000 | (b << 16) | (b << 8) | b) >>> 0;
}

function lerpColor(c0: number, c1: number, t: number): number {
  let out = 0;
  for (let sh = 0; sh < 32; sh += 8) {
    const a = (c0 >>> sh) & 0xff;
    const b = (c1 >>> sh) & 0xff;
    const v = Math.max(0, Math.min(255, Math.round(a + (b - a) * t)));
    out |= (v << sh) >>> 0;
  }
  return out >>> 0;
}

function generateRoadAndBankMesh() {
  const FINE = 400;
  const fineT: number[] = [];
  const fineS: number[] = [0];
  let prev = bzPos(0);
  fineT.push(0);
  for (let i = 1; i <= FINE; i++) {
    const t = i / FINE;
    const p = bzPos(t);
    fineS.push(fineS[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    fineT.push(t);
    prev = p;
  }
  const totalLen = fineS[FINE];

  const tForS = (targetS: number): number => {
    if (targetS <= 0) return 0;
    if (targetS >= totalLen) return 1;
    for (let i = 1; i <= FINE; i++) {
      if (fineS[i] >= targetS) {
        const f = (targetS - fineS[i - 1]) / (fineS[i] - fineS[i - 1]);
        return fineT[i - 1] + (fineT[i] - fineT[i - 1]) * f;
      }
    }
    return 1;
  };

  const P1_curb = LOOP0[1].xyz;
  const P2_curb = LOOP0[2].xyz;
  const P3_curb = LOOP0[3].xyz;
  const len12 = Math.hypot(P1_curb[0] - P2_curb[0], P1_curb[1] - P2_curb[1]);
  const len23 = Math.hypot(P3_curb[0] - P2_curb[0], P3_curb[1] - P2_curb[1]);
  const dir2to1: [number, number] = [
    (P1_curb[0] - P2_curb[0]) / len12,
    (P1_curb[1] - P2_curb[1]) / len12,
  ];
  const dir2to3: [number, number] = [
    (P3_curb[0] - P2_curb[0]) / len23,
    (P3_curb[1] - P2_curb[1]) / len23,
  ];
  const [txEnd, tyEnd] = bzTan(1);
  const tlEnd = Math.hypot(txEnd, tyEnd);
  const normEnd: [number, number] = [-tyEnd / tlEnd, txEnd / tlEnd];
  const cosSw = Math.max(
    0.75,
    -(dir2to1[0] * normEnd[0] + dir2to1[1] * normEnd[1]),
  );
  const cosNe = Math.max(
    0.75,
    dir2to3[0] * normEnd[0] + dir2to3[1] * normEnd[1],
  );

  const dZ1 = -0.125 * totalLen;
  const zAtU = (u: number): number =>
    (2 * u ** 3 - 3 * u ** 2 + 1) * Z_TOP +
    (-2 * u ** 3 + 3 * u ** 2) * Z_CURB_BACK +
    (u ** 3 - u ** 2) * dZ1;

  const rows: {
    s: number;
    uTex: number;
    pts: [number, number, number][];
    prelit: number[];
  }[] = [];
  for (let i = 0; i <= N_STATIONS; i++) {
    const frac = i / N_STATIONS;
    const s = frac * totalLen;
    const t = tForS(s);
    const [cx, cy] = bzPos(t);
    const [tx, ty] = bzTan(t);
    const tl = Math.hypot(tx, ty);
    let nx = -ty / tl;
    let ny = tx / tl;

    if (frac < 0.12) {
      const k = frac / 0.12;
      const sm = k * k * (3 - 2 * k);
      const bx = nx * sm;
      const by = 1 * (1 - sm) + ny * sm;
      const bl = Math.hypot(bx, by);
      nx = bx / bl;
      ny = by / bl;
    }

    const cz = zAtU(frac);
    const crownLift =
      frac === 0 ? 0 : 0.06 * Math.sin(Math.min(1, frac * 6) * (Math.PI * 0.5));

    let pGsw: [number, number, number];
    let pDsw: [number, number, number];
    let pC: [number, number, number];
    let pDne: [number, number, number];
    let pGne: [number, number, number];

    if (i === N_STATIONS) {
      const offDsw = W_DIRT / cosSw;
      const offGsw = W_EDGE / cosSw;
      const offDne = W_DIRT / cosNe;
      const offGne = W_EDGE / cosNe;
      const zG = Z_CURB_BACK + 0.06;
      pC = [P2_curb[0], P2_curb[1], Z_CURB_BACK];
      pDsw = [
        P2_curb[0] + dir2to1[0] * offDsw,
        P2_curb[1] + dir2to1[1] * offDsw,
        Z_CURB_BACK,
      ];
      pGsw = [
        P2_curb[0] + dir2to1[0] * offGsw,
        P2_curb[1] + dir2to1[1] * offGsw,
        zG,
      ];
      pDne = [
        P2_curb[0] + dir2to3[0] * offDne,
        P2_curb[1] + dir2to3[1] * offDne,
        Z_CURB_BACK,
      ];
      pGne = [
        P2_curb[0] + dir2to3[0] * offGne,
        P2_curb[1] + dir2to3[1] * offGne,
        zG,
      ];
    } else {
      pC = [cx, cy, cz];
      pDsw = [cx - nx * W_DIRT, cy - ny * W_DIRT, cz];
      pGsw = [cx - nx * W_EDGE, cy - ny * W_EDGE, cz + crownLift];
      pDne = [cx + nx * W_DIRT, cy + ny * W_DIRT, cz];
      pGne = [cx + nx * W_EDGE, cy + ny * W_EDGE, cz + crownLift];
    }

    const pts = [pGsw, pDsw, pC, pDne, pGne];
    const prelit = pts.map(([x, y]) => {
      const base = i === 0 ? 0xffc2c2c2 : interpolatePrelit(x, y);
      return frac > 0.85
        ? lerpColor(base, 0xff3b3b3b, (frac - 0.85) / 0.15)
        : base;
    });
    rows.push({ s, uTex: s / 4.0, pts, prelit });
  }

  const allTris: WorldTri[] = [];
  const pushQuad = (
    p0: WorldTri["pts"][0],
    p1: WorldTri["pts"][0],
    p2: WorldTri["pts"][0],
    p3: WorldTri["pts"][0],
    tex: WorldTri["tex"],
    colMat: number,
  ) => {
    allTris.push({ pts: [p0, p1, p2], tex, colMat });
    allTris.push({ pts: [p0, p2, p3], tex, colMat });
  };

  for (let i = 0; i < N_STATIONS; i++) {
    const r0 = rows[i];
    const r1 = rows[i + 1];
    pushQuad(
      { xyz: r0.pts[0], uv: [r0.uTex, 1.0], prelit: r0.prelit[0] },
      { xyz: r1.pts[0], uv: [r1.uTex, 1.0], prelit: r1.prelit[0] },
      { xyz: r1.pts[1], uv: [r1.uTex, 0.0], prelit: r1.prelit[1] },
      { xyz: r0.pts[1], uv: [r0.uTex, 0.0], prelit: r0.prelit[1] },
      "dirt64b_grass",
      3,
    );
    pushQuad(
      { xyz: r0.pts[1], uv: [r0.uTex, 0.0], prelit: r0.prelit[1] },
      { xyz: r1.pts[1], uv: [r1.uTex, 0.0], prelit: r1.prelit[1] },
      { xyz: r1.pts[2], uv: [r1.uTex, 0.5], prelit: r1.prelit[2] },
      { xyz: r0.pts[2], uv: [r0.uTex, 0.5], prelit: r0.prelit[2] },
      "dirt64b",
      3,
    );
    pushQuad(
      { xyz: r0.pts[2], uv: [r0.uTex, 0.5], prelit: r0.prelit[2] },
      { xyz: r1.pts[2], uv: [r1.uTex, 0.5], prelit: r1.prelit[2] },
      { xyz: r1.pts[3], uv: [r1.uTex, 1.0], prelit: r1.prelit[3] },
      { xyz: r0.pts[3], uv: [r0.uTex, 1.0], prelit: r0.prelit[3] },
      "dirt64b",
      3,
    );
    pushQuad(
      { xyz: r0.pts[3], uv: [r0.uTex, 0.0], prelit: r0.prelit[3] },
      { xyz: r1.pts[3], uv: [r1.uTex, 0.0], prelit: r1.prelit[3] },
      { xyz: r1.pts[4], uv: [r1.uTex, 1.0], prelit: r1.prelit[4] },
      { xyz: r0.pts[4], uv: [r0.uTex, 1.0], prelit: r0.prelit[4] },
      "dirt64b_grass",
      3,
    );
  }

  const nePoly = [
    ...rows.map((r) => ({ xyz: r.pts[4], prelit: r.prelit[4] })),
    ...LOOP0.slice(3, 15).map((rv) => ({ xyz: rv.xyz, prelit: rv.prelit })),
  ];
  for (const [a, b, c] of triangulateSimpleCCW(nePoly)) {
    allTris.push({
      pts: [
        { xyz: a.xyz, uv: grassUv(a.xyz), prelit: a.prelit },
        { xyz: b.xyz, uv: grassUv(b.xyz), prelit: b.prelit },
        { xyz: c.xyz, uv: grassUv(c.xyz), prelit: c.prelit },
      ],
      tex: "Grass_128HV",
      colMat: 2,
    });
  }

  const swPoly = [
    ...[...rows].reverse().map((r) => ({ xyz: r.pts[0], prelit: r.prelit[0] })),
    ...LOOP0.slice(15).map((rv) => ({ xyz: rv.xyz, prelit: rv.prelit })),
    { xyz: LOOP0[0].xyz, prelit: LOOP0[0].prelit },
    { xyz: LOOP0[1].xyz, prelit: LOOP0[1].prelit },
  ];
  for (const [a, b, c] of triangulateSimpleCCW(swPoly)) {
    allTris.push({
      pts: [
        { xyz: a.xyz, uv: grassUv(a.xyz), prelit: a.prelit },
        { xyz: b.xyz, uv: grassUv(b.xyz), prelit: b.prelit },
        { xyz: c.xyz, uv: grassUv(c.xyz), prelit: c.prelit },
      ],
      tex: "Grass_128HV",
      colMat: 2,
    });
  }

  const last = rows[N_STATIONS];
  return {
    allTris,
    stationCenters: rows.map((r) => ({ xyz: r.pts[2], s: r.s })),
    bottomSeamPts: {
      P_sw1: P1_curb,
      P_Gsw: last.pts[0],
      P_Dsw: last.pts[1],
      P_C: last.pts[2],
      P_Dne: last.pts[3],
      P_Gne: last.pts[4],
      P_ne3: P3_curb,
      len12,
      len23,
      uEnd: last.uTex,
    },
  };
}

function splitTrianglesNorthSouth(tris: WorldTri[]): {
  north: WorldTri[];
  south: WorldTri[];
} {
  const [xA, yA] = LOOP0[15].xyz;
  const [xB, yB] = LOOP0[10].xyz;
  const dx = xB - xA;
  const dy = yB - yA;
  const sideOf = (xyz: [number, number, number]): number => {
    const s = (xyz[0] - xA) * dy - (xyz[1] - yA) * dx;
    return Math.abs(s) < 1e-4 ? 0 : s;
  };

  type Vtx = WorldTri["pts"][0];
  const lerpVtx = (a: Vtx, b: Vtx, t: number): Vtx => ({
    xyz: [
      a.xyz[0] + (b.xyz[0] - a.xyz[0]) * t,
      a.xyz[1] + (b.xyz[1] - a.xyz[1]) * t,
      a.xyz[2] + (b.xyz[2] - a.xyz[2]) * t,
    ],
    uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t],
    prelit: lerpColor(a.prelit, b.prelit, t),
  });

  const clipHalf = (
    pts: [Vtx, Vtx, Vtx],
    wantNorth: boolean,
  ): [Vtx, Vtx, Vtx][] => {
    const keep = (s: number) => (wantNorth ? s <= 0 : s >= 0);
    const out: Vtx[] = [];
    for (let i = 0; i < 3; i++) {
      const a = pts[i],
        b = pts[(i + 1) % 3];
      const sa = sideOf(a.xyz),
        sb = sideOf(b.xyz);
      if (keep(sa)) out.push(a);
      if ((sa < 0 && sb > 0) || (sa > 0 && sb < 0))
        out.push(lerpVtx(a, b, sa / (sa - sb)));
    }
    if (out.length < 3) return [];
    const res: [Vtx, Vtx, Vtx][] = [];
    for (let i = 1; i + 1 < out.length; i++) {
      const area = cross2D(
        [out[0].xyz[0], out[0].xyz[1]],
        [out[i].xyz[0], out[i].xyz[1]],
        [out[i + 1].xyz[0], out[i + 1].xyz[1]],
      );
      if (area > 1e-5) res.push([out[0], out[i], out[i + 1]]);
    }
    return res;
  };

  const north: WorldTri[] = [];
  const south: WorldTri[] = [];
  for (const t of tris) {
    for (const sub of clipHalf(t.pts, true))
      north.push({ pts: sub, tex: t.tex, colMat: t.colMat });
    for (const sub of clipHalf(t.pts, false))
      south.push({ pts: sub, tex: t.tex, colMat: t.colMat });
  }
  return { north, south };
}

function patchTerrainDff(
  srcDff: Uint8Array,
  origin: [number, number, number],
  removeTriSet: Set<number>,
  addWorldTris: WorldTri[],
  matChunksDirt: { dirt: Uint8Array; dirtGrass: Uint8Array },
): Uint8Array {
  const d = parseSingleGeomDff(srcDff);
  const idxGrass = 0;
  const idxDirtGrass = d.matChunks.length;
  d.matChunks.push(matChunksDirt.dirtGrass);
  const idxDirt = d.matChunks.length;
  d.matChunks.push(matChunksDirt.dirt);

  const keptTris = d.tris.filter((_, i) => !removeTriSet.has(i));
  for (const wt of addWorldTris) {
    const matIdx =
      wt.tex === "dirt64b"
        ? idxDirt
        : wt.tex === "dirt64b_grass"
          ? idxDirtGrass
          : idxGrass;
    const vi = wt.pts.map((p) => {
      const idx = d.verts.length;
      d.verts.push([
        p.xyz[0] - origin[0],
        p.xyz[1] - origin[1],
        p.xyz[2] - origin[2],
      ]);
      d.uvs.push(p.uv);
      d.prelit.push(p.prelit);
      return idx;
    });
    keptTris.push({ a: vi[0], b: vi[1], c: vi[2], mat: matIdx });
  }
  d.tris = keptTris;
  return serializeDff(d);
}

function patchCurbRamp118Dff(
  srcDff: Uint8Array,
  seam: ReturnType<typeof generateRoadAndBankMesh>["bottomSeamPts"],
  matChunksDirt: { dirt: Uint8Array; dirtGrass: Uint8Array },
): { dff: Uint8Array; newR118Tris: WorldTri[] } {
  const d = parseSingleGeomDff(srcDff);
  const idxGrass = 2;
  const idxDirtGrass = d.matChunks.length;
  d.matChunks.push(matChunksDirt.dirtGrass);
  const idxDirt = d.matChunks.length;
  d.matChunks.push(matChunksDirt.dirt);

  const wPos = (vi: number): [number, number, number] => [
    d.verts[vi][0] + ORIG_118[0],
    d.verts[vi][1] + ORIG_118[1],
    d.verts[vi][2] + ORIG_118[2],
  ];
  const v122 = wPos(122);
  const v124 = wPos(124);
  const v137 = wPos(137);
  const v147 = wPos(147);
  const v145 = wPos(145);
  if (
    Math.hypot(v122[0] - seam.P_sw1[0], v122[1] - seam.P_sw1[1]) > 0.05 ||
    Math.hypot(v145[0] - seam.P_ne3[0], v145[1] - seam.P_ne3[1]) > 0.05
  ) {
    throw new Error("Unexpected vertex layout in ind_customroad118.dff");
  }

  const fracSwG =
    Math.hypot(seam.P_Gsw[0] - v122[0], seam.P_Gsw[1] - v122[1]) / seam.len12;
  const fracSwD =
    Math.hypot(seam.P_Dsw[0] - v122[0], seam.P_Dsw[1] - v122[1]) / seam.len12;
  const fracNeD =
    Math.hypot(seam.P_Dne[0] - seam.P_C[0], seam.P_Dne[1] - seam.P_C[1]) /
    seam.len23;
  const fracNeG =
    Math.hypot(seam.P_Gne[0] - seam.P_C[0], seam.P_Gne[1] - seam.P_C[1]) /
    seam.len23;

  const lerp3 = (
    a: [number, number, number],
    b: [number, number, number],
    t: number,
  ): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  const F_Gsw = lerp3(v124, v137, fracSwG);
  const F_Dsw = lerp3(v124, v137, fracSwD);
  const F_Dne = lerp3(v137, v147, fracNeD);
  const F_Gne = lerp3(v137, v147, fracNeG);

  const uFront = seam.uEnd + 0.4;
  const P = 0xff3b3b3b;
  const newR118Tris: WorldTri[] = [];
  const pushQuad = (
    bL: [number, number, number],
    bR: [number, number, number],
    fR: [number, number, number],
    fL: [number, number, number],
    uvBL: [number, number],
    uvBR: [number, number],
    uvFR: [number, number],
    uvFL: [number, number],
    tex: WorldTri["tex"],
    colMat: number,
  ) => {
    const pBL = { xyz: bL, uv: uvBL, prelit: P };
    const pBR = { xyz: bR, uv: uvBR, prelit: P };
    const pFR = { xyz: fR, uv: uvFR, prelit: P };
    const pFL = { xyz: fL, uv: uvFL, prelit: P };
    if (cross2D([bL[0], bL[1]], [bR[0], bR[1]], [fR[0], fR[1]]) > 0) {
      newR118Tris.push({ pts: [pBL, pBR, pFR], tex, colMat });
      newR118Tris.push({ pts: [pBL, pFR, pFL], tex, colMat });
    } else {
      newR118Tris.push({ pts: [pBL, pFR, pBR], tex, colMat });
      newR118Tris.push({ pts: [pBL, pFL, pFR], tex, colMat });
    }
  };

  pushQuad(
    seam.P_Gsw,
    v122,
    v124,
    F_Gsw,
    grassUv(seam.P_Gsw),
    grassUv(v122),
    grassUv(v124),
    grassUv(F_Gsw),
    "Grass_128HV",
    2,
  );
  pushQuad(
    seam.P_Dsw,
    seam.P_Gsw,
    F_Gsw,
    F_Dsw,
    [seam.uEnd, 0.0],
    [seam.uEnd, 1.0],
    [uFront, 1.0],
    [uFront, 0.0],
    "dirt64b_grass",
    3,
  );
  pushQuad(
    seam.P_C,
    seam.P_Dsw,
    F_Dsw,
    v137,
    [seam.uEnd, 0.5],
    [seam.uEnd, 0.0],
    [uFront, 0.0],
    [uFront, 0.5],
    "dirt64b",
    3,
  );
  pushQuad(
    seam.P_Dne,
    seam.P_C,
    v137,
    F_Dne,
    [seam.uEnd, 1.0],
    [seam.uEnd, 0.5],
    [uFront, 0.5],
    [uFront, 1.0],
    "dirt64b",
    3,
  );
  pushQuad(
    seam.P_Gne,
    seam.P_Dne,
    F_Dne,
    F_Gne,
    [seam.uEnd, 1.0],
    [seam.uEnd, 0.0],
    [uFront, 0.0],
    [uFront, 1.0],
    "dirt64b_grass",
    3,
  );
  pushQuad(
    v145,
    seam.P_Gne,
    F_Gne,
    v147,
    grassUv(v145),
    grassUv(seam.P_Gne),
    grassUv(F_Gne),
    grassUv(v147),
    "Grass_128HV",
    2,
  );

  const remove118 = new Set([46, 47, 58, 59]);
  d.tris = d.tris.filter((_, idx) => !remove118.has(idx));
  for (const wt of newR118Tris) {
    const matIdx =
      wt.tex === "dirt64b"
        ? idxDirt
        : wt.tex === "dirt64b_grass"
          ? idxDirtGrass
          : idxGrass;
    const vi = wt.pts.map((p) => {
      const idx = d.verts.length;
      d.verts.push([
        p.xyz[0] - ORIG_118[0],
        p.xyz[1] - ORIG_118[1],
        p.xyz[2] - ORIG_118[2],
      ]);
      d.uvs.push(p.uv);
      d.prelit.push(p.prelit);
      return idx;
    });
    d.tris.push({ a: vi[0], b: vi[1], c: vi[2], mat: matIdx });
  }
  return { dff: serializeDff(d), newR118Tris };
}

function stripTreeTrianglesDff(
  srcDff: Uint8Array,
  origin: [number, number, number],
  removeTriSet: Set<number>,
  expectedCenter: [number, number],
): Uint8Array {
  const d = parseSingleGeomDff(srcDff);
  for (const idx of removeTriSet) {
    const t = d.tris[idx];
    const cx =
      (d.verts[t.a][0] + d.verts[t.b][0] + d.verts[t.c][0]) / 3 + origin[0];
    const cy =
      (d.verts[t.a][1] + d.verts[t.b][1] + d.verts[t.c][1]) / 3 + origin[1];
    if (Math.hypot(cx - expectedCenter[0], cy - expectedCenter[1]) > 22) {
      throw new Error(
        `Tree tri #${idx} far from expected corridor (${cx.toFixed(1)}, ${cy.toFixed(1)})`,
      );
    }
  }
  d.tris = d.tris.filter((_, idx) => !removeTriSet.has(idx));
  return serializeDff(d);
}

interface ColFace {
  a: number;
  b: number;
  c: number;
  mat: number;
  flag: number;
}

function encodeColEntry(
  name: string,
  modelId: number,
  rawSpheres: Uint8Array,
  rawBoxes: Uint8Array,
  verts: [number, number, number][],
  faces: ColFace[],
): Uint8Array {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of verts) {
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
  let radius = 0;
  for (const [x, y, z] of verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > radius) radius = r;
  }

  const bodySize =
    24 +
    40 +
    4 +
    rawSpheres.length +
    4 +
    4 +
    rawBoxes.length +
    4 +
    verts.length * 12 +
    4 +
    faces.length * 16;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);
  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(name).subarray(0, 22), 8);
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
  dv.setUint32(q, rawSpheres.length / 20, true);
  q += 4;
  out.set(rawSpheres, q);
  q += rawSpheres.length;
  dv.setUint32(q, 0, true);
  q += 4;
  dv.setUint32(q, rawBoxes.length / 28, true);
  q += 4;
  out.set(rawBoxes, q);
  q += rawBoxes.length;

  dv.setUint32(q, verts.length, true);
  q += 4;
  for (const [x, y, z] of verts) {
    dv.setFloat32(q, x, true);
    dv.setFloat32(q + 4, y, true);
    dv.setFloat32(q + 8, z, true);
    q += 12;
  }
  dv.setUint32(q, faces.length, true);
  q += 4;
  for (const f of faces) {
    dv.setUint32(q, f.a, true);
    dv.setUint32(q + 4, f.b, true);
    dv.setUint32(q + 8, f.c, true);
    out[q + 12] = f.mat;
    out[q + 13] = f.flag;
    q += 16;
  }
  return out;
}

function patchColEntry(
  colBuf: Uint8Array,
  patches: Map<
    string,
    (parsed: {
      name: string;
      modelId: number;
      rawSpheres: Uint8Array;
      rawBoxes: Uint8Array;
      verts: [number, number, number][];
      faces: ColFace[];
    }) => { verts: [number, number, number][]; faces: ColFace[] }
  >,
): Uint8Array {
  const dv = new DataView(colBuf.buffer, colBuf.byteOffset, colBuf.byteLength);
  const chunks: Uint8Array[] = [];
  const hit = new Set<string>();
  let p = 0;

  while (p + 8 <= colBuf.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    const rawName = colBuf.subarray(p + 8, p + 30);
    const z = rawName.indexOf(0);
    const name = dec.decode(z >= 0 ? rawName.subarray(0, z) : rawName);
    const fn = patches.get(name);
    if (!fn) {
      chunks.push(colBuf.subarray(p, p + total));
      p += total;
      continue;
    }

    hit.add(name);
    const modelId = dv.getUint16(p + 30, true);
    let q = p + 72;
    const nSph = dv.getUint32(q, true);
    q += 4;
    const rawSpheres = colBuf.slice(q, q + nSph * 20);
    q += nSph * 20 + 4;
    const nBox = dv.getUint32(q, true);
    q += 4;
    const rawBoxes = colBuf.slice(q, q + nBox * 28);
    q += nBox * 28;
    const nV = dv.getUint32(q, true);
    q += 4;
    const verts: [number, number, number][] = [];
    for (let i = 0; i < nV; i++) {
      verts.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
      q += 12;
    }
    const nF = dv.getUint32(q, true);
    q += 4;
    const faces: ColFace[] = [];
    for (let i = 0; i < nF; i++) {
      faces.push({
        a: dv.getUint32(q, true),
        b: dv.getUint32(q + 4, true),
        c: dv.getUint32(q + 8, true),
        mat: colBuf[q + 12],
        flag: colBuf[q + 13],
      });
      q += 16;
    }

    const updated = fn({ name, modelId, rawSpheres, rawBoxes, verts, faces });
    chunks.push(
      encodeColEntry(
        name,
        modelId,
        rawSpheres,
        rawBoxes,
        updated.verts,
        updated.faces,
      ),
    );
    p += total;
  }

  for (const k of patches.keys()) {
    if (!hit.has(k)) throw new Error(`COL entry ${k} not found`);
  }
  return concat(chunks);
}

function appendWorldTrisToCol(
  keptVerts: [number, number, number][],
  keptFaces: ColFace[],
  origin: [number, number, number],
  addWorldTris: WorldTri[],
): { verts: [number, number, number][]; faces: ColFace[] } {
  const finalVerts: [number, number, number][] = [];
  const vMap = new Map<string, number>();
  const addV = (p: [number, number, number]): number => {
    const key = `${Math.round(p[0] * 200)}|${Math.round(p[1] * 200)}|${Math.round(p[2] * 200)}`;
    const ex = vMap.get(key);
    if (ex !== undefined) return ex;
    const idx = finalVerts.length;
    finalVerts.push([p[0], p[1], p[2]]);
    vMap.set(key, idx);
    return idx;
  };

  const finalFaces: ColFace[] = keptFaces.map((f) => ({
    a: addV(keptVerts[f.a]),
    b: addV(keptVerts[f.b]),
    c: addV(keptVerts[f.c]),
    mat: f.mat,
    flag: f.flag,
  }));

  for (const wt of addWorldTris) {
    const a = addV([
      wt.pts[0].xyz[0] - origin[0],
      wt.pts[0].xyz[1] - origin[1],
      wt.pts[0].xyz[2] - origin[2],
    ]);
    const b = addV([
      wt.pts[1].xyz[0] - origin[0],
      wt.pts[1].xyz[1] - origin[1],
      wt.pts[1].xyz[2] - origin[2],
    ]);
    const c = addV([
      wt.pts[2].xyz[0] - origin[0],
      wt.pts[2].xyz[1] - origin[1],
      wt.pts[2].xyz[2] - origin[2],
    ]);
    finalFaces.push({ a, b: c, c: b, mat: wt.colMat, flag: 0 });
  }
  return { verts: finalVerts, faces: finalFaces };
}

export async function buildHepburnDirtRoad(repoDir: string): Promise<{
  northTris: number;
  southTris: number;
  roadLength: number;
}> {
  const gta3Dir = readGta3Dir(repoDir);

  const lp96 = parseSingleGeomDff(readGta3ImgEntry(gta3Dir, "landpart96.dff"));
  const matChunksDirt = {
    dirtGrass: lp96.matChunks[1],
    dirt: lp96.matChunks[4],
  };

  const { allTris, stationCenters, bottomSeamPts } = generateRoadAndBankMesh();
  const { north: northTris, south: southTris } =
    splitTrianglesNorthSouth(allTris);

  const dff149Vanilla = readGta3ImgEntry(gta3Dir, "ind_land149.dff");
  const dff052Vanilla = readGta3ImgEntry(gta3Dir, "ind_land052.dff");
  const dff118Vanilla = readGta3ImgEntry(gta3Dir, "ind_customroad118.dff");

  const patched149Dff = patchTerrainDff(
    dff149Vanilla,
    ORIG_149,
    REMOVED_149_TRIS,
    southTris,
    matChunksDirt,
  );
  const patched052Dff = patchTerrainDff(
    dff052Vanilla,
    ORIG_052,
    REMOVED_052_TRIS,
    northTris,
    matChunksDirt,
  );
  const { dff: patched118Dff, newR118Tris } = patchCurbRamp118Dff(
    dff118Vanilla,
    bottomSeamPts,
    matChunksDirt,
  );

  const rmTpInd = new Set([56, 57, 58, 59, 64, 65, 66, 67, 72, 73, 74, 75]);
  const patchedTpInd = stripTreeTrianglesDff(
    readGta3ImgEntry(gta3Dir, "treepatchindnew.dff"),
    ORIG_TP_INDNEW,
    rmTpInd,
    [825, -92],
  );
  const patchedLodTpInd = stripTreeTrianglesDff(
    readGta3ImgEntry(gta3Dir, "LODepatchindnew.dff"),
    ORIG_TP_INDNEW,
    rmTpInd,
    [825, -92],
  );
  const rmTp2 = new Set([160, 161, 162, 163]);
  const patchedTp2 = stripTreeTrianglesDff(
    readGta3ImgEntry(gta3Dir, "treepatch2.dff"),
    ORIG_TP_2,
    rmTp2,
    [811.5, -76.6],
  );
  const patchedLodTp2 = stripTreeTrianglesDff(
    readGta3ImgEntry(gta3Dir, "LODepatch2.dff"),
    ORIG_TP_2,
    rmTp2,
    [811.5, -76.6],
  );

  // Zone B for ind_land052 COL: replaces coarse COL faces #{75,76,77,78,110} cleanly without overlap
  const zoneBPoly: { xyz: [number, number, number] }[] = [
    { xyz: LOOP0[14].xyz }, // (781.772, -55.060, 2.514)
    { xyz: LOOP0[13].xyz }, // (790.450, -42.980, 3.900)
    { xyz: LOOP0[12].xyz }, // (801.300, -42.750, 5.440)
    { xyz: LOOP0[11].xyz }, // (812.180, -41.330, 5.350)
    { xyz: LOOP0[10].xyz }, // (808.941, -57.222, 3.982)
    { xyz: [819.86, -51.4, 3.98] },
    { xyz: [827.76, -28.82, 6.43] },
    { xyz: [803.93, -28.82, 6.43] },
    { xyz: [779.52, -28.87, 2.514] },
  ];
  const zoneBColTris: WorldTri[] = triangulateSimpleCCW(zoneBPoly).map(
    ([a, b, c]) => ({
      pts: [
        { xyz: a.xyz, uv: [0, 0], prelit: 0 },
        { xyz: b.xyz, uv: [0, 0], prelit: 0 },
        { xyz: c.xyz, uv: [0, 0], prelit: 0 },
      ],
      tex: "Grass_128HV",
      colMat: 2,
    }),
  );

  const matchColByDffTris = (
    dffSrc: Uint8Array,
    origin: [number, number, number],
    triIndices: Set<number>,
    verts: [number, number, number][],
    faces: ColFace[],
  ): Set<number> => {
    const dff = parseSingleGeomDff(dffSrc);
    const centroids: [number, number, number][] = [];
    for (const idx of triIndices) {
      const t = dff.tris[idx];
      const va = dff.verts[t.a],
        vb = dff.verts[t.b],
        vc = dff.verts[t.c];
      centroids.push([
        (va[0] + vb[0] + vc[0]) / 3 + origin[0],
        (va[1] + vb[1] + vc[1]) / 3 + origin[1],
        (va[2] + vb[2] + vc[2]) / 3 + origin[2],
      ]);
    }
    const rm = new Set<number>();
    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi];
      const va = verts[f.a],
        vb = verts[f.b],
        vc = verts[f.c];
      const fx = (va[0] + vb[0] + vc[0]) / 3 + origin[0];
      const fy = (va[1] + vb[1] + vc[1]) / 3 + origin[1];
      const fz = (va[2] + vb[2] + vc[2]) / 3 + origin[2];
      if (
        centroids.some(
          (c) => Math.hypot(c[0] - fx, c[1] - fy, c[2] - fz) < 0.05,
        )
      )
        rm.add(fi);
    }
    if (rm.size !== triIndices.size)
      throw new Error(
        `Matched ${rm.size}/${triIndices.size} COL faces against DFF`,
      );
    return rm;
  };

  const industNwColSrc = await Deno.readFile(
    join(gta3Dir, "data", "maps", "industnw", "industNW.col"),
  );
  const patchedIndustNwCol = patchColEntry(
    industNwColSrc,
    new Map([
      [
        "ind_land149",
        ({ verts, faces }) => {
          const rm = matchColByDffTris(
            dff149Vanilla,
            ORIG_149,
            REMOVED_149_TRIS,
            verts,
            faces,
          );
          return appendWorldTrisToCol(
            verts,
            faces.filter((_, idx) => !rm.has(idx)),
            ORIG_149,
            southTris,
          );
        },
      ],
      [
        "ind_land052",
        ({ verts, faces }) => {
          const hasVert = (f: ColFace, tx: number, ty: number) =>
            [f.a, f.b, f.c].some(
              (vi) =>
                Math.hypot(
                  verts[vi][0] + ORIG_052[0] - tx,
                  verts[vi][1] + ORIG_052[1] - ty,
                ) < 0.1,
            );
          const rm = new Set<number>();
          for (let fi = 0; fi < faces.length; fi++) {
            const f = faces[fi];
            const touchesCrest = hasVert(f, 797.39, -63.378);
            const isFace75 =
              hasVert(f, 779.52, -28.87) &&
              hasVert(f, 803.93, -28.82) &&
              hasVert(f, 781.77, -55.06);
            if (touchesCrest || isFace75) rm.add(fi);
          }
          if (rm.size !== 5)
            throw new Error(
              `Expected 5 c052 COL faces (#75,76,77,78,110), got ${rm.size}`,
            );
          return appendWorldTrisToCol(
            verts,
            faces.filter((_, idx) => !rm.has(idx)),
            ORIG_052,
            [...northTris, ...zoneBColTris],
          );
        },
      ],
    ]),
  );

  const indroadsColSrc = await Deno.readFile(
    join(gta3Dir, "data", "maps", "indroads", "indroads.col"),
  );
  const patchedIndroadsCol = patchColEntry(
    indroadsColSrc,
    new Map([
      [
        "ind_customroad118",
        ({ verts, faces }) => {
          const rm = matchColByDffTris(
            dff118Vanilla,
            ORIG_118,
            new Set([46, 47, 58, 59]),
            verts,
            faces,
          );
          return appendWorldTrisToCol(
            verts,
            faces.filter((_, idx) => !rm.has(idx)),
            ORIG_118,
            newR118Tris,
          );
        },
      ],
    ]),
  );

  const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
  const industNwDir = join(repoDir, "data", "maps", "industnw");
  const indroadsDir = join(repoDir, "data", "maps", "indroads");
  await ensureDir(modelsImgDir);
  await ensureDir(industNwDir);
  await ensureDir(indroadsDir);

  await Deno.writeFile(join(modelsImgDir, "ind_land149.dff"), patched149Dff);
  await Deno.writeFile(join(modelsImgDir, "ind_land052.dff"), patched052Dff);
  await Deno.writeFile(
    join(modelsImgDir, "ind_customroad118.dff"),
    patched118Dff,
  );
  await Deno.writeFile(join(modelsImgDir, "treepatchindnew.dff"), patchedTpInd);
  await Deno.writeFile(
    join(modelsImgDir, "LODepatchindnew.dff"),
    patchedLodTpInd,
  );
  await Deno.writeFile(join(modelsImgDir, "treepatch2.dff"), patchedTp2);
  await Deno.writeFile(join(modelsImgDir, "LODepatch2.dff"), patchedLodTp2);
  await Deno.writeFile(join(industNwDir, "industNW.col"), patchedIndustNwCol);
  await Deno.writeFile(join(indroadsDir, "indroads.col"), patchedIndroadsCol);

  return {
    northTris: northTris.length,
    southTris: southTris.length,
    roadLength: stationCenters[stationCenters.length - 1].s,
  };
}

if (import.meta.main) {
  const res = await buildHepburnDirtRoad(Deno.cwd());
  console.log(
    `Built Hepburn dirt road: len=${res.roadLength.toFixed(1)}m, ind_land052(+${res.northTris} tris), ind_land149(+${res.southTris} tris).`,
  );
}
