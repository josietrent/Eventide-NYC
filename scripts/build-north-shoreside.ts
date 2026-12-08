/**
 * build-north-shoreside.ts
 *
 * Restores walkable collision, drivable upland terrain, tunnel highway, and
 * Westchester County Hospital across northern Shoreside Vale & Westchester
 * County (`X = -787.5..+838.4, Y <= ~1265`):
 *
 * 1. Patches 13 northern ridge/mountain chunks in data/maps/landne/LANDne.col
 *    (preserving any prior clif1 patch from build-cliff-access.ts).
 *
 * 2. Generates 13 seamless close-range ground tiles (nshore_gnd01..07, 08c/08n,
 *    09c/09n, 10c/10n, drawDist=299) + 1 valley/coast horizon LOD shell
 *    (LODnshorgnd, drawDist=2000), stitched 0.00m flush along all borders and
 *    lifted cleanly (+0.75m interior) above LODistancoast01 + rock cliff skirt,
 *    with a leveled Z=160.0m Westchester Hospital terrace and -0.45m roadbed trench.
 *
 * 3. Generates 4 close-range 2-lane highway + hospital spur segments
 *    (nshore_rd01..04, drawDist=299) + LODnshorrd (drawDist=2000) tracing the
 *    radar map black road from (-256, 680) above Cedar Grove tunnel out into
 *    Westchester County to (600, 1224), with T-junction spur at (276, 1037)
 *    and paved portico courtyard apron meeting Westchester Hospital flush at
 *    Z=160.00m, plus construction barriers capping both highway ends.
 *
 * 4. Copies Portland Hospital (Hospital_ind -> wchospital, LODpital_ind ->
 *    LODospital) + Hospital_ind COL into data/models/gta3.img & generic.col and
 *    places it at (316.0, 958.0, 154.266) so its portico apron sits flush at
 *    Z=160.00m just off the spur road.
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const HOSP_CENTER: Vec3 = [316.0, 958.0, 154.266]; // portico floor = 154.266 + 5.734 = 160.000
export const HOSP_RESTART: [number, number, number, number] = [
  300.07, // 316.0 - 15.93
  952.33, // 958.0 - 5.674
  161.05, // 154.266 + 6.784 (+1.05m above 160.00m floor)
  260.0,
];

const MANAGED_OBJ_SPECS = [
  { id: 3153, name: "nshore_gnd01", txd: "generic", drawDist: 299, lod: false },
  { id: 3154, name: "nshore_gnd02", txd: "generic", drawDist: 299, lod: false },
  { id: 3155, name: "nshore_gnd03", txd: "generic", drawDist: 299, lod: false },
  { id: 3156, name: "nshore_gnd04", txd: "generic", drawDist: 299, lod: false },
  { id: 3157, name: "nshore_gnd05", txd: "generic", drawDist: 299, lod: false },
  { id: 3158, name: "nshore_gnd06", txd: "generic", drawDist: 299, lod: false },
  { id: 3159, name: "LODnshorgnd", txd: "generic", drawDist: 2000, lod: true },
  { id: 3160, name: "nshore_gnd07", txd: "generic", drawDist: 299, lod: false },
  {
    id: 3161,
    name: "nshore_gnd08c",
    txd: "generic",
    drawDist: 299,
    lod: false,
  },
  {
    id: 3162,
    name: "nshore_gnd08n",
    txd: "generic",
    drawDist: 299,
    lod: false,
  },
  {
    id: 3163,
    name: "nshore_gnd09c",
    txd: "generic",
    drawDist: 299,
    lod: false,
  },
  {
    id: 3164,
    name: "nshore_gnd09n",
    txd: "generic",
    drawDist: 299,
    lod: false,
  },
  {
    id: 3165,
    name: "nshore_gnd10c",
    txd: "generic",
    drawDist: 299,
    lod: false,
  },
  {
    id: 3166,
    name: "nshore_gnd10n",
    txd: "generic",
    drawDist: 299,
    lod: false,
  },
  { id: 3167, name: "nshore_rd01", txd: "generic", drawDist: 299, lod: false },
  { id: 3168, name: "nshore_rd02", txd: "generic", drawDist: 299, lod: false },
  { id: 3169, name: "nshore_rd03", txd: "generic", drawDist: 299, lod: false },
  { id: 3170, name: "nshore_rd04", txd: "generic", drawDist: 299, lod: false },
  { id: 3171, name: "LODnshorrd", txd: "generic", drawDist: 2000, lod: true },
  { id: 3172, name: "wchospital", txd: "hospital2", drawDist: 150, lod: false },
  { id: 3173, name: "LODospital", txd: "indust1", drawDist: 1000, lod: true },
] as const;

const SPEC_BY_NAME = new Map<string, (typeof MANAGED_OBJ_SPECS)[number]>(
  MANAGED_OBJ_SPECS.map((s) => [s.name, s]),
);

const MANAGED_IDS = new Set<number>(MANAGED_OBJ_SPECS.map((s) => s.id));
const MANAGED_NAMES = new Set<string>(
  MANAGED_OBJ_SPECS.map((s) => s.name.toLowerCase()),
);
MANAGED_NAMES.add("wc_hospital");
MANAGED_NAMES.add("lodwc_hosp");

const NORTH_CHUNK_ORIGINS: Record<string, [number, number, number]> = {
  clif12_2: [-193.55, 606.283, 135.131],
  clif12_23: [-84.1682, 577.346, 45.6098],
  landpart_mount1: [-346.622, 489.76, 127.682],
  landpart_mount2: [-510.514, 422.028, 109.333],
  landpart_mount22: [-498.668, 542.678, 168.451],
  landpart_mount3: [-657.887, 531.833, 156.883],
  landpart_mount33: [-749.35, 433.823, 85.8731],
  landpart_mount4: [-836.183, 585.845, 111.907],
  landpart_mount44: [-857.095, 796.324, 69.3431],
  mount5: [-935.468, 919.214, 95.8364],
  mount6: [-1054.85, 1031.19, 58.6421],
  mount7: [-1185.6, 1070.75, 54.3259],
  mount8: [-1304.55, 941.559, 46.7677],
};

const RIDGE_RELIGHT_CHUNKS: [string, Vec3][] = [
  ["clif12_2", [-193.55, 606.283, 135.131]],
  ["LODf12_22", [-177.6, 482.2, 58.8]],
  ["clif12_23", [-84.1682, 577.346, 45.6098]],
  ["LODf12_23", [-84.0874, 577.247, 45.538]],
  ["landpart_mount1", [-346.622, 489.76, 127.682]],
  ["LODdpart_mount1", [-346.6, 489.8, 127.7]],
  ["landpart_mount2", [-510.5, 422.0, 109.3]],
  ["LODdpart_mount2", [-499.3, 548.2, 163.1]],
  ["landpart_mount22", [-498.668, 542.678, 168.451]],
  ["landpart_mount3", [-657.887, 531.833, 156.883]],
  ["LODdpart_mount3", [-657.7, 531.5, 156.7]],
  ["landpart_mount33", [-749.4, 433.8, 85.9]],
  ["LODdpart_mount33", [-748.7, 434.0, 85.7]],
  ["landpart_mount4", [-836.183, 585.845, 111.907]],
  ["LODdpart_mount4", [-836.2, 585.8, 111.7]],
  ["landpart_mount44", [-857.095, 796.324, 69.3431]],
  ["LODdpart_mount44", [-857.2, 795.7, 69.1]],
  ["mount5", [-935.468, 919.214, 95.8364]],
  ["LODnt5", [-935.5, 919.2, 95.8]],
  ["mount6", [-1054.85, 1031.19, 58.6421]],
  ["LODnt6", [-1054.8, 1031.2, 58.6]],
  ["mount7", [-1185.6, 1070.8, 54.3]],
  ["LODnt7", [-1185.6, 1070.8, 54.3]],
  ["mount8", [-1304.5, 941.6, 46.8]],
  ["LODnt8", [-1304.5, 941.6, 46.8]],
];

const LOD_COAST_ORIGIN: [number, number, number] = [680.336, 890.643, 77.899];

// Traced from radar19/radar20/radar12 black road pixel centerlines
const ROAD_KNOTS: Vec3[] = [
  [-256.0, 680.0, 171.5],
  [-244.0, 740.0, 171.2],
  [-222.0, 800.0, 167.5],
  [-192.0, 850.0, 164.2],
  [-150.0, 900.0, 161.8],
  [-100.0, 952.0, 160.5],
  [-42.16, 1000.0, 160.0],
  [31.51, 1020.0, 160.0],
  [150.0, 1032.0, 160.0],
  [240.0, 1033.0, 160.0],
  [276.0, 1037.0, 160.0],
  [316.0, 1042.0, 160.0],
  [390.0, 1060.0, 160.0],
  [475.0, 1098.0, 161.5],
  [541.66, 1148.0, 164.0],
  [600.0, 1224.0, 167.0],
];

type Vec3 = [number, number, number];

// ============================================================================
// Binary & File Helpers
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

class Gta3ImgReader {
  private entries = new Map<string, { off: number; size: number }>();
  private imgPath: string;

  constructor(gta3Dir: string) {
    this.imgPath = join(gta3Dir, "models", "gta3.img");
    const dir = Deno.readFileSync(join(gta3Dir, "models", "gta3.dir"));
    const dv = new DataView(dir.buffer);
    for (let p = 0; p + 32 <= dir.length; p += 32) {
      const n = dec
        .decode(dir.subarray(p + 8, p + 32))
        .replace(/\0.*/, "")
        .toLowerCase();
      this.entries.set(n, {
        off: dv.getUint32(p, true) * 2048,
        size: dv.getUint32(p + 4, true) * 2048,
      });
    }
  }

  read(name: string): Uint8Array {
    const e = this.entries.get(name.toLowerCase());
    if (!e) throw new Error(`Missing ${name} in $GTA3/models/gta3.img`);
    const f = Deno.openSync(this.imgPath, { read: true });
    const buf = new Uint8Array(e.size);
    f.seekSync(e.off, Deno.SeekMode.Start);
    let r = 0;
    while (r < e.size) {
      const n = f.readSync(buf.subarray(r));
      if (!n) break;
      r += n;
    }
    f.close();
    return buf;
  }
}

interface ParsedDff {
  verts: Vec3[];
  tris: { a: number; b: number; c: number; mat: number }[];
  mats: string[];
  matChunks: Uint8Array[];
}

function parseDff(buf: Uint8Array): ParsedDff {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x1a) {
      const gStart = p + 12 + 16;
      const gSize = dv.getUint32(gStart + 4, true);
      let gp = gStart + 12;
      const ge = gp + gSize;
      const tris: { a: number; b: number; c: number; mat: number }[] = [];
      const verts: Vec3[] = [];
      const mats: string[] = [];
      const matChunks: Uint8Array[] = [];
      while (gp + 12 <= ge) {
        const gt = dv.getUint32(gp, true);
        const gs = dv.getUint32(gp + 4, true);
        const gb = gp + 12;
        if (gt === 0x01) {
          const flags = dv.getUint32(gb, true);
          const nTri = dv.getUint32(gb + 4, true);
          const nVert = dv.getUint32(gb + 8, true);
          let q = gb + 28;
          if (flags & 0x08) q += nVert * 4;
          if (flags & (0x04 | 0x80)) q += nVert * 8;
          for (let i = 0; i < nTri; i++) {
            tris.push({
              b: dv.getUint16(q, true),
              a: dv.getUint16(q + 2, true),
              mat: dv.getUint16(q + 4, true),
              c: dv.getUint16(q + 6, true),
            });
            q += 8;
          }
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
          let mp = gb + 12 + dv.getUint32(gb + 4, true);
          while (mp + 12 <= gb + gs) {
            const mt = dv.getUint32(mp, true);
            const ms = dv.getUint32(mp + 4, true);
            if (mt === 0x07) {
              matChunks.push(buf.slice(mp, mp + 12 + ms));
              let sub = mp + 12;
              let texName = "";
              while (sub + 12 <= mp + 12 + ms) {
                const st = dv.getUint32(sub, true);
                const ss = dv.getUint32(sub + 4, true);
                if (st === 0x06) {
                  let tp = sub + 12;
                  while (tp + 12 <= sub + 12 + ss) {
                    const tt = dv.getUint32(tp, true);
                    const ts = dv.getUint32(tp + 4, true);
                    if (tt === 0x02 && !texName) {
                      texName = dec
                        .decode(buf.subarray(tp + 12, tp + 12 + ts))
                        .replace(/\0.*/, "");
                    }
                    tp += 12 + ts;
                  }
                }
                sub += 12 + ss;
              }
              mats.push(texName);
            }
            mp += 12 + ms;
          }
        }
        gp += 12 + gs;
      }
      return { verts, tris, mats, matChunks };
    }
    p += 12 + s;
  }
  throw new Error("GeometryList missing in DFF");
}

function relightRidgeDff(
  buf: Uint8Array,
  origin: Vec3,
  prelitAt: (x: number, y: number, z: number, isCliff?: boolean) => number,
): Uint8Array {
  const out = buf.slice();
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x1a) {
      let geomPtr = p + 12 + 16;
      const listEnd = p + 12 + s;
      while (geomPtr + 12 <= listEnd) {
        const gtOuter = dv.getUint32(geomPtr, true);
        const gsOuter = dv.getUint32(geomPtr + 4, true);
        if (gtOuter === 0x0f) {
          let gp = geomPtr + 12;
          const ge = gp + gsOuter;
          let prelitOff = -1;
          let nVert = 0;
          const verts: Vec3[] = [];
          const tris: { a: number; b: number; c: number; mat: number }[] = [];
          const mats: string[] = [];
          while (gp + 12 <= ge) {
            const gt = dv.getUint32(gp, true);
            const gs = dv.getUint32(gp + 4, true);
            const gb = gp + 12;
            if (gt === 0x01) {
              const flags = dv.getUint32(gb, true);
              const nTri = dv.getUint32(gb + 4, true);
              nVert = dv.getUint32(gb + 8, true);
              let q = gb + 28;
              if (flags & 0x08) {
                prelitOff = q;
                q += nVert * 4;
              }
              if (flags & (0x04 | 0x80)) q += nVert * 8;
              for (let i = 0; i < nTri; i++) {
                tris.push({
                  b: dv.getUint16(q, true),
                  a: dv.getUint16(q + 2, true),
                  mat: dv.getUint16(q + 4, true),
                  c: dv.getUint16(q + 6, true),
                });
                q += 8;
              }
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
              let mp = gb + 12 + dv.getUint32(gb + 4, true);
              while (mp + 12 <= gb + gs) {
                const mt = dv.getUint32(mp, true);
                const ms = dv.getUint32(mp + 4, true);
                if (mt === 0x07) {
                  let sub = mp + 12;
                  let texName = "";
                  while (sub + 12 <= mp + 12 + ms) {
                    const st = dv.getUint32(sub, true);
                    const ss = dv.getUint32(sub + 4, true);
                    if (st === 0x06) {
                      let tp = sub + 12;
                      while (tp + 12 <= sub + 12 + ss) {
                        const tt = dv.getUint32(tp, true);
                        const ts = dv.getUint32(tp + 4, true);
                        if (tt === 0x02 && !texName) {
                          texName = dec
                            .decode(out.subarray(tp + 12, tp + 12 + ts))
                            .replace(/\0.*/, "");
                        }
                        tp += 12 + ts;
                      }
                    }
                    sub += 12 + ss;
                  }
                  mats.push(texName);
                }
                mp += 12 + ms;
              }
            }
            gp += 12 + gs;
          }
          if (prelitOff >= 0 && nVert > 0) {
            const vTouchesGrass = new Uint8Array(nVert);
            const vTouchesNonCliff = new Uint8Array(nVert);
            const vSumNz = new Float64Array(nVert);
            const vCount = new Uint16Array(nVert);
            for (const tri of tris) {
              const va = verts[tri.a],
                vb = verts[tri.b],
                vc = verts[tri.c];
              const ux = vb[0] - va[0],
                uy = vb[1] - va[1],
                uz = vb[2] - va[2];
              const vx = vc[0] - va[0],
                vy = vc[1] - va[1],
                vz = vc[2] - va[2];
              const nx = uy * vz - uz * vy,
                ny = uz * vx - ux * vz,
                nz = ux * vy - uy * vx;
              const len = Math.hypot(nx, ny, nz) || 1;
              const unz = nz / len;
              const matNm = (mats[tri.mat] ?? "").toLowerCase();
              const isGrass = matNm.includes("grass");
              const isCliffOnly = matNm.includes("cliff") && !isGrass;
              for (const vi of [tri.a, tri.b, tri.c]) {
                if (isGrass) vTouchesGrass[vi] = 1;
                if (!isCliffOnly) vTouchesNonCliff[vi] = 1;
                vSumNz[vi] += unz;
                vCount[vi]++;
              }
            }
            for (let i = 0; i < nVert; i++) {
              const wx = verts[i][0] + origin[0];
              const wy = verts[i][1] + origin[1];
              const wz = verts[i][2] + origin[2];
              const r = out[prelitOff + i * 4];
              const g = out[prelitOff + i * 4 + 1];
              const b = out[prelitOff + i * 4 + 2];
              const origLum = Math.max(r, g, b);
              const avgNz = vCount[i] > 0 ? vSumNz[i] / vCount[i] : 1;
              const grassLum = prelitAt(wx, wy, wz, false) & 0xff;
              const cliffLum = prelitAt(wx, wy, wz, true) & 0xff;
              let targetLum = 0;
              if (vTouchesGrass[i] && (wy >= 500 || origLum < 25)) {
                targetLum = grassLum;
              } else if (origLum < 25) {
                targetLum =
                  vTouchesNonCliff[i] && avgNz > 0.35 ? grassLum : cliffLum;
              }
              if (targetLum > origLum) {
                if (origLum > 0) {
                  const scale = targetLum / origLum;
                  out[prelitOff + i * 4] = clamp(Math.round(r * scale), 0, 255);
                  out[prelitOff + i * 4 + 1] = clamp(
                    Math.round(g * scale),
                    0,
                    255,
                  );
                  out[prelitOff + i * 4 + 2] = clamp(
                    Math.round(b * scale),
                    0,
                    255,
                  );
                } else {
                  out[prelitOff + i * 4] = targetLum;
                  out[prelitOff + i * 4 + 1] = targetLum;
                  out[prelitOff + i * 4 + 2] = targetLum;
                }
              }
            }
          }
        }
        geomPtr += 12 + gsOuter;
      }
      break;
    }
    p += 12 + s;
  }
  return out;
}

// ============================================================================
// COL v1 Helpers & LANDne.col Patching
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
  boxes: { min: Vec3; max: Vec3; mat: number }[],
  verts: Vec3[],
  faces: ColMeshFace[],
  customBounds?: { min: Vec3; max: Vec3; radius: number; center: Vec3 },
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
  let cx = (minX + maxX) * 0.5,
    cy = (minY + maxY) * 0.5,
    cz = (minZ + maxZ) * 0.5;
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
  if (customBounds) {
    [minX, minY, minZ] = customBounds.min;
    [maxX, maxY, maxZ] = customBounds.max;
    [cx, cy, cz] = customBounds.center;
    radius = customBounds.radius;
  } else {
    radius += 0.25;
  }

  const bodySize =
    24 +
    40 +
    4 +
    4 +
    4 +
    boxes.length * 28 +
    4 +
    verts.length * 12 +
    4 +
    faces.length * 16;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);

  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  dv.setFloat32(32, radius, true);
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
  dv.setUint32(q, 0, true);
  dv.setUint32(q + 4, 0, true);
  dv.setUint32(q + 8, boxes.length, true);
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
    out[q + 14] = 0;
    out[q + 15] = 0;
    q += 16;
  }

  return out;
}

function extractRenamedColEntry(
  colArchive: Uint8Array,
  sourceModelName: string,
  newModelName: string,
  newModelId: number,
): Uint8Array {
  const dv = new DataView(
    colArchive.buffer,
    colArchive.byteOffset,
    colArchive.byteLength,
  );
  let p = 0;
  while (p + 8 <= colArchive.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    const nm = dec
      .decode(colArchive.subarray(p + 8, p + 30))
      .replace(/\0.*/, "");
    if (nm.toLowerCase() === sourceModelName.toLowerCase()) {
      const copy = colArchive.slice(p, p + total);
      copy.fill(0, 8, 30);
      copy.set(enc.encode(newModelName).subarray(0, 22), 8);
      new DataView(copy.buffer).setUint16(30, newModelId, true);
      return copy;
    }
    p += total;
  }
  throw new Error(`Missing COL entry ${sourceModelName}`);
}

function patchNorthLandneCol(
  imgReader: Gta3ImgReader,
  baseColBytes: Uint8Array,
): {
  colBytes: Uint8Array;
  patchedChunks: number;
  removedWalls: number;
  restoredFaces: number;
} {
  const dv = new DataView(
    baseColBytes.buffer,
    baseColBytes.byteOffset,
    baseColBytes.byteLength,
  );
  const chunks: Uint8Array[] = [];
  let p = 0,
    patchedChunks = 0,
    removedWalls = 0,
    restoredFaces = 0;

  while (p + 8 <= baseColBytes.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    const name = dec
      .decode(baseColBytes.subarray(p + 8, p + 30))
      .replace(/\0.*/, "");
    const key = name.toLowerCase();
    const origin = NORTH_CHUNK_ORIGINS[key];
    if (!origin) {
      chunks.push(baseColBytes.subarray(p, p + total));
      p += total;
      continue;
    }

    const modelId = dv.getUint16(p + 30, true);
    const nSph = dv.getUint32(p + 72, true);
    const nBox = dv.getUint32(p + 80 + nSph * 20, true);
    if (nSph !== 0 || nBox !== 0) {
      throw new Error(`Unexpected spheres/boxes in ${name}: ${nSph}/${nBox}`);
    }
    const vOff = p + 84;
    const nV = dv.getUint32(vOff, true);
    const fOff = vOff + 4 + nV * 12;
    const nF = dv.getUint32(fOff, true);

    const origVerts: Vec3[] = [];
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
        mat: baseColBytes[q + 12],
        flag: baseColBytes[q + 13],
      });
    }

    const dff = parseDff(imgReader.read(`${name}.dff`));
    const dffCents = dff.tris.map((t) => {
      const a = dff.verts[t.a],
        b = dff.verts[t.b],
        c = dff.verts[t.c];
      return {
        x: (a[0] + b[0] + c[0]) / 3,
        y: (a[1] + b[1] + c[1]) / 3,
        z: (a[2] + b[2] + c[2]) / 3,
        tex: (dff.mats[t.mat] ?? "").toLowerCase(),
      };
    });

    const triUpNz = (p0: Vec3, p1: Vec3, p2: Vec3): number => {
      const ux = p1[0] - p0[0],
        uy = p1[1] - p0[1],
        uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0],
        vy = p2[1] - p0[1],
        vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      return nz / (Math.hypot(nx, ny, nz) || 1);
    };

    const keptFaces = origFaces.filter((f) => {
      const va = origVerts[f.a],
        vb = origVerts[f.b],
        vc = origVerts[f.c];
      const cx = (va[0] + vb[0] + vc[0]) / 3,
        cy = (va[1] + vb[1] + vc[1]) / 3,
        cz = (va[2] + vb[2] + vc[2]) / 3;
      if (
        dffCents.some((dc) => Math.hypot(dc.x - cx, dc.y - cy, dc.z - cz) < 1.5)
      )
        return true;

      if (Math.abs(triUpNz(va, vc, vb)) < 0.25) {
        removedWalls++;
        return false;
      }
      return true;
    });

    const finalVerts: Vec3[] = [];
    const vertMap = new Map<string, number>();
    const addVert = (pt: Vec3): number => {
      const k = `${Math.round(pt[0] * 100)}|${Math.round(pt[1] * 100)}|${Math.round(pt[2] * 100)}`;
      const existing = vertMap.get(k);
      if (existing !== undefined) return existing;
      const idx = finalVerts.length;
      finalVerts.push([pt[0], pt[1], pt[2]]);
      vertMap.set(k, idx);
      return idx;
    };

    const finalFaces: ColMeshFace[] = keptFaces.map((f) => {
      const va = origVerts[f.a],
        vb = origVerts[f.b],
        vc = origVerts[f.c];
      // COL winding is [a, c, b]; replace artificial SURFACE_STEEPSLOPE (26) on climbable hillsides (unz >= 0.40) with Grass (2) or Gravel (3)
      let mat = f.mat;
      if (mat === 26 && triUpNz(va, vc, vb) >= 0.4) {
        const cx = (va[0] + vb[0] + vc[0]) / 3,
          cy = (va[1] + vb[1] + vc[1]) / 3,
          cz = (va[2] + vb[2] + vc[2]) / 3;
        let bestD = Infinity,
          bestTex = "";
        for (const dc of dffCents) {
          const d = Math.hypot(dc.x - cx, dc.y - cy, dc.z - cz);
          if (d < bestD) {
            bestD = d;
            bestTex = dc.tex;
          }
        }
        mat = bestD < 2.5 && bestTex.includes("grass") ? 2 : 3;
      }
      return {
        a: addVert(va),
        b: addVert(vb),
        c: addVert(vc),
        mat,
        flag: f.flag,
      };
    });

    const keptCents = finalFaces.map((f) => {
      const a = finalVerts[f.a],
        b = finalVerts[f.b],
        c = finalVerts[f.c];
      return [
        (a[0] + b[0] + c[0]) / 3,
        (a[1] + b[1] + c[1]) / 3,
        (a[2] + b[2] + c[2]) / 3,
      ] as Vec3;
    });

    for (const dt of dff.tris) {
      const va = dff.verts[dt.a],
        vb = dff.verts[dt.b],
        vc = dff.verts[dt.c];
      const cx = (va[0] + vb[0] + vc[0]) / 3,
        cy = (va[1] + vb[1] + vc[1]) / 3,
        cz = (va[2] + vb[2] + vc[2]) / 3;
      if (
        keptCents.some(
          (kc) => Math.hypot(kc[0] - cx, kc[1] - cy, kc[2] - cz) < 1.5,
        )
      )
        continue;
      const tex = (dff.mats[dt.mat] ?? "").toLowerCase();
      const unz = triUpNz(va, vb, vc);
      const colMat = tex.includes("grass") ? 2 : unz >= 0.4 ? 3 : 26;
      finalFaces.push({
        a: addVert(va),
        b: addVert(vc),
        c: addVert(vb),
        mat: colMat,
        flag: 0,
      });
      restoredFaces++;
    }

    patchedChunks++;
    chunks.push(encodeColEntry(name, modelId, [], finalVerts, finalFaces));
    p += total;
  }

  return {
    colBytes: concat(chunks),
    patchedChunks,
    removedWalls,
    restoredFaces,
  };
}

// ============================================================================
// Exact Rim, LODistancoast01 Crest, Road Geometry & Height Surface
// ============================================================================
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function densifyRoadPath(
  knots: Vec3[],
  maxStep = 10.0,
): { pts: Vec3[]; s: number[]; tangents: [number, number][] } {
  const dense: Vec3[] = [];
  for (let i = 0; i < knots.length - 1; i++) {
    const p0 = knots[Math.max(0, i - 1)],
      p1 = knots[i],
      p2 = knots[i + 1],
      p3 = knots[Math.min(knots.length - 1, i + 2)];
    const steps = Math.max(
      2,
      Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / maxStep),
    );
    const zMin = Math.min(p1[2], p2[2]),
      zMax = Math.max(p1[2], p2[2]);
    for (let k = 0; k < steps; k++) {
      const t = k / steps,
        t2 = t * t,
        t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3);
      dense.push([
        cr(p0[0], p1[0], p2[0], p3[0]),
        cr(p0[1], p1[1], p2[1], p3[1]),
        clamp(cr(p0[2], p1[2], p2[2], p3[2]), zMin, zMax),
      ]);
    }
  }
  dense.push([...knots[knots.length - 1]]);

  const s: number[] = [0];
  for (let i = 1; i < dense.length; i++)
    s.push(
      s[i - 1] +
        Math.hypot(
          dense[i][0] - dense[i - 1][0],
          dense[i][1] - dense[i - 1][1],
        ),
    );
  const tangents: [number, number][] = dense.map((_, i) => {
    const a = dense[Math.max(0, i - 1)],
      b = dense[Math.min(dense.length - 1, i + 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  });
  return { pts: dense, s, tangents };
}

const DENSE_ROAD = densifyRoadPath(ROAD_KNOTS, 10.0);

function distToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax,
    dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function closestOnPolyline2D(
  px: number,
  py: number,
  poly: Vec3[],
): { dist: number; z: number } {
  let best = Infinity,
    bestZ = poly[0][2];
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1],
      b = poly[i];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      lenSq = dx * dx + dy * dy;
    const t =
      lenSq <= 1e-9
        ? 0
        : clamp(((px - a[0]) * dx + (py - a[1]) * dy) / lenSq, 0, 1);
    const d = Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t));
    if (d < best) {
      best = d;
      bestZ = lerp(a[2], b[2], t);
    }
  }
  return { dist: best, z: bestZ };
}

function roadSampleAtX(x: number): { y: number; z: number } | null {
  const pts = DENSE_ROAD.pts;
  if (x < pts[0][0] || x > pts[pts.length - 1][0]) return null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    if (x >= a[0] && x <= b[0]) {
      const den = b[0] - a[0];
      const t = Math.abs(den) < 1e-9 ? 0 : (x - a[0]) / den;
      return { y: lerp(a[1], b[1], t), z: lerp(a[2], b[2], t) };
    }
  }
  const last = pts[pts.length - 1];
  return { y: last[1], z: last[2] };
}

function clipPolyAgainstXMin(poly: Vec3[], xMin: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const aIn = a[0] >= xMin - 1e-5,
      bIn = b[0] >= xMin - 1e-5;
    if (aIn && bIn) out.push(b);
    else if (aIn && !bIn) {
      const t = (xMin - a[0]) / (b[0] - a[0]);
      out.push([xMin, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    } else if (!aIn && bIn) {
      const t = (xMin - a[0]) / (b[0] - a[0]);
      out.push([xMin, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
      out.push(b);
    }
  }
  return out;
}

function clipPolyAgainstXMax(poly: Vec3[], xMax: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const aIn = a[0] <= xMax + 1e-5,
      bIn = b[0] <= xMax + 1e-5;
    if (aIn && bIn) out.push(b);
    else if (aIn && !bIn) {
      const t = (xMax - a[0]) / (b[0] - a[0]);
      out.push([xMax, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    } else if (!aIn && bIn) {
      const t = (xMax - a[0]) / (b[0] - a[0]);
      out.push([xMax, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
      out.push(b);
    }
  }
  return out;
}

interface LodTri {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  matName: string;
}

interface TerrainField {
  westRim: Vec3[];
  southRim: Vec3[];
  lodGrassTris: LodTri[];
  lodCliffTris: LodTri[];
  lodNWStart: Vec3;
  lodNWPeak: Vec3;
  lodNEEnd: Vec3;
  lodMidPeak: Vec3;
  lodEastTop: Vec3;
  lodEastTip: Vec3;
  clif12EastCorner: {
    pSW: Vec3;
    pS: Vec3;
    pSE: Vec3;
    pUW: Vec3;
    pUN: Vec3;
    pUE: Vec3;
  };
  northEdgeY(x: number): number;
  lodCrestPt(x: number): Vec3;
  southRimYZ(x: number): [number, number];
  westRimXZ(y: number): [number, number];
  distToVanillaClifRim(x: number, y: number): number;
  lodBias(x: number, y: number): number;
  sampleLodGrass(x: number, y: number): number | null;
  groundZ(x: number, y: number, isLod?: boolean): number;
  prelitAt(x: number, y: number, z: number, isCliff?: boolean): number;
}

function buildTerrainField(imgReader: Gta3ImgReader): TerrainField {
  const worldPool: Vec3[] = [];
  for (const [name, org] of Object.entries(NORTH_CHUNK_ORIGINS)) {
    const parsed = parseDff(imgReader.read(`${name}.dff`));
    for (const v of parsed.verts)
      worldPool.push([v[0] + org[0], v[1] + org[1], v[2] + org[2]]);
  }

  const snapExact = (ax: number, ay: number, az: number): Vec3 => {
    let best = Infinity,
      pick: Vec3 | null = null;
    for (const v of worldPool) {
      const d = Math.hypot(v[0] - ax, v[1] - ay, v[2] - az);
      if (d < best) {
        best = d;
        pick = v;
      }
    }
    if (!pick || best > 0.25)
      throw new Error(
        `Rim vertex (${ax}, ${ay}, ${az}) failed exact vanilla lookup (best=${best.toFixed(3)})`,
      );
    return [pick[0], pick[1], pick[2]];
  };

  const westRim: Vec3[] = [
    snapExact(-787.5, 654.8, 151.4),
    snapExact(-787.5, 674.0, 141.7),
    snapExact(-787.5, 693.3, 134.4),
    snapExact(-787.5, 731.8, 131.7),
    snapExact(-787.5, 751.1, 127.3),
    snapExact(-787.5, 770.3, 123.0),
    snapExact(-784.5, 792.8, 124.6),
    snapExact(-781.5, 815.2, 126.3),
    snapExact(-780.1, 833.9, 125.8),
    snapExact(-778.7, 852.5, 125.3),
    snapExact(-771.7, 885.4, 124.8),
    snapExact(-764.8, 918.4, 124.3),
  ];

  const lodDff = parseDff(imgReader.read("LODistancoast01.dff"));
  const lodTris: LodTri[] = lodDff.tris.map((t) => {
    const a = lodDff.verts[t.a],
      b = lodDff.verts[t.b],
      c = lodDff.verts[t.c];
    return {
      a: [
        a[0] + LOD_COAST_ORIGIN[0],
        a[1] + LOD_COAST_ORIGIN[1],
        a[2] + LOD_COAST_ORIGIN[2],
      ],
      b: [
        b[0] + LOD_COAST_ORIGIN[0],
        b[1] + LOD_COAST_ORIGIN[1],
        b[2] + LOD_COAST_ORIGIN[2],
      ],
      c: [
        c[0] + LOD_COAST_ORIGIN[0],
        c[1] + LOD_COAST_ORIGIN[1],
        c[2] + LOD_COAST_ORIGIN[2],
      ],
      matName: lodDff.mats[t.mat] ?? "",
    };
  });
  const lodGrassTris = lodTris.filter((t) =>
    t.matName.toLowerCase().includes("grass"),
  );
  const lodCliffTris = lodTris.filter((t) =>
    t.matName.toLowerCase().includes("cliff"),
  );

  const sampleLodGrass = (x: number, y: number): number | null => {
    for (const tri of lodGrassTris) {
      const [ax, ay, az] = tri.a,
        [bx, by, bz] = tri.b,
        [cx, cy, cz] = tri.c;
      const v0x = cx - ax,
        v0y = cy - ay,
        v1x = bx - ax,
        v1y = by - ay,
        v2x = x - ax,
        v2y = y - ay;
      const den = v0x * v1y - v1x * v0y;
      if (Math.abs(den) < 1e-8) continue;
      const u = (v2x * v1y - v1x * v2y) / den,
        v = (v0x * v2y - v2x * v0y) / den;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4)
        return az + u * (cz - az) + v * (bz - az);
    }
    return null;
  };

  const snapLodVert = (
    tris: LodTri[],
    ax: number,
    ay: number,
    az: number,
  ): Vec3 => {
    let best = Infinity,
      pick: Vec3 = [ax, ay, az];
    for (const t of tris) {
      for (const p of [t.a, t.b, t.c]) {
        const d = Math.hypot(p[0] - ax, p[1] - ay, p[2] - az);
        if (d < best) {
          best = d;
          pick = [p[0], p[1], p[2]];
        }
      }
    }
    if (best > 0.3)
      throw new Error(`Missing LOD vertex near (${ax}, ${ay}, ${az})`);
    return pick;
  };

  const lodNWStart = snapLodVert(lodGrassTris, -167.45, 789.91, 159.92);
  const lodNWPeak = snapLodVert(lodGrassTris, 31.51, 912.46, 169.41);
  const lodNEEnd = snapLodVert(lodGrassTris, 239.17, 889.15, 160.4);
  const lodMidPeak = snapLodVert(lodGrassTris, 541.66, 895.61, 218.77);
  const lodEastTop = snapLodVert(lodGrassTris, 825.18, 1018.5, 208.14);
  const lodEastTip = snapLodVert(lodGrassTris, 838.41, 879.07, 79.26);

  const lodV80 = snapLodVert(lodGrassTris, 80.38, 781.21, 42.89);
  lodV80[2] += 0.75;
  const lodV288 = snapLodVert(lodGrassTris, 288.03, 757.89, 42.89);
  lodV288[2] += 0.75;

  const southRim: Vec3[] = [
    westRim[0],
    snapExact(-754.8, 654.8, 152.1),
    snapExact(-722.1, 654.8, 152.7),
    snapExact(-656.6, 654.8, 141.7),
    snapExact(-597.9, 637.7, 161.0),
    snapExact(-527.0, 633.3, 159.4),
    snapExact(-466.6, 630.7, 162.7),
    snapExact(-395.3, 617.3, 184.6),
    snapExact(-329.4, 616.2, 175.3),
    snapExact(-263.9, 616.2, 169.3),
    snapExact(-261.9, 662.4, 169.8),
    snapExact(-245.3, 674.1, 170.3),
    snapExact(-236.0, 679.4, 170.8),
    snapExact(-224.6, 694.6, 171.7),
    snapExact(-207.3, 703.2, 172.3),
    snapExact(-201.8, 721.8, 172.3),
    snapExact(-194.2, 735.4, 172.3),
    snapExact(-184.3, 758.9, 172.3),
    snapExact(-179.5, 783.1, 172.3),
    snapExact(-151.9, 786.2, 160.4),
    snapExact(-130.6, 783.0, 151.8),
    snapExact(-123.5, 749.2, 141.0),
    snapExact(-120.0, 734.7, 132.0),
    snapExact(-115.7, 723.8, 125.1),
    snapExact(-113.5, 714.8, 112.4),
    snapExact(-92.4, 695.7, 80.9),
    snapExact(-80.1, 695.7, 71.0),
    snapExact(-42.2, 694.6, 29.9),
    lodV80,
    lodV288,
  ];

  const valleyRimPoly: Vec3[] = [
    ...[...westRim].reverse().slice(0, -1),
    ...southRim.slice(0, 28),
  ];

  const smoothSouthKnots: Vec3[] = [
    [-787.54, 654.8, 151.4],
    [-656.6, 654.8, 141.7],
    [-527.0, 633.3, 159.4],
    [-395.3, 617.3, 184.6],
    [-263.9, 635.0, 169.5],
    [-194.2, 735.4, 172.3],
    [-151.9, 786.2, 160.4],
    [-113.5, 714.8, 112.4],
    [-42.2, 694.6, 29.9],
    [80.4, 781.2, 43.6],
  ];
  const sampleSmoothSouth = (x: number): [number, number] => {
    if (x <= smoothSouthKnots[0][0])
      return [smoothSouthKnots[0][1], smoothSouthKnots[0][2]];
    for (let i = 1; i < smoothSouthKnots.length; i++) {
      if (x <= smoothSouthKnots[i][0]) {
        const t =
          (x - smoothSouthKnots[i - 1][0]) /
          (smoothSouthKnots[i][0] - smoothSouthKnots[i - 1][0]);
        return [
          lerp(smoothSouthKnots[i - 1][1], smoothSouthKnots[i][1], t),
          lerp(smoothSouthKnots[i - 1][2], smoothSouthKnots[i][2], t),
        ];
      }
    }
    const last = smoothSouthKnots[smoothSouthKnots.length - 1];
    return [last[1], last[2]];
  };

  const clif12EastCorner = {
    pSW: snapExact(-175.65, 732.98, 145.03),
    pS: snapExact(-153.88, 659.93, 141.44),
    pSE: snapExact(-123.47, 749.17, 141.03),
    pUW: snapExact(-163.98, 761.28, 160.4),
    pUN: snapExact(-151.93, 786.21, 160.4),
    pUE: snapExact(-130.57, 782.98, 151.78),
  };

  for (let i = 1; i < southRim.length; i++) {
    if (southRim[i][0] <= southRim[i - 1][0])
      throw new Error(
        `Non-monotonic X in southRim at i=${i}: ${southRim[i - 1][0]} -> ${southRim[i][0]}`,
      );
  }

  const distToVanillaClifRim = (x: number, y: number): number => {
    let best = Infinity;
    for (let i = 10; i <= 27; i++) {
      const d = distToSegment2D(
        x,
        y,
        southRim[i - 1][0],
        southRim[i - 1][1],
        southRim[i][0],
        southRim[i][1],
      );
      if (d < best) best = d;
    }
    return best;
  };

  const lodBias = (x: number, y: number): number =>
    0.75 * smoothstep(0, 8, distToVanillaClifRim(x, y));

  const lodCrestKnots: Vec3[] = [
    lodNWStart,
    lodNWPeak,
    lodNEEnd,
    lodMidPeak,
    lodEastTop,
  ];

  const lodCrestPt = (x: number): Vec3 => {
    if (x <= lodCrestKnots[0][0]) {
      const p = lodCrestKnots[0];
      return [p[0], p[1], p[2] + lodBias(p[0], p[1])];
    }
    for (let i = 1; i < lodCrestKnots.length; i++) {
      const a = lodCrestKnots[i - 1],
        b = lodCrestKnots[i];
      if (x <= b[0]) {
        const t = (x - a[0]) / (b[0] - a[0]);
        const cx = lerp(a[0], b[0], t),
          cy = lerp(a[1], b[1], t);
        return [cx, cy, lerp(a[2], b[2], t) + lodBias(cx, cy)];
      }
    }
    const last = lodCrestKnots[lodCrestKnots.length - 1];
    return [last[0], last[1], last[2] + lodBias(last[0], last[1])];
  };

  // Extended northern edge well clear of the radar highway curve all the way east into Westchester
  const northKnots: [number, number][] = [
    [westRim[westRim.length - 1][0], westRim[westRim.length - 1][1]],
    [-597.898, 915.0],
    [-395.251, 914.0],
    [-194.2, 940.0],
    [-42.16, 1045.0],
    [80.38, 1068.0],
    [lodNEEnd[0], 1080.0],
    [390.0, 1110.0],
    [lodMidPeak[0], 1210.0],
    [620.0, 1265.0],
    [690.0, 1255.0],
    [lodEastTop[0], 1230.0],
  ];

  const northEdgeY = (x: number): number => {
    if (x <= northKnots[0][0]) return northKnots[0][1];
    for (let i = 1; i < northKnots.length; i++) {
      if (x <= northKnots[i][0]) {
        return lerp(
          northKnots[i - 1][1],
          northKnots[i][1],
          (x - northKnots[i - 1][0]) /
            (northKnots[i][0] - northKnots[i - 1][0]),
        );
      }
    }
    return northKnots[northKnots.length - 1][1];
  };

  const southRimYZ = (x: number): [number, number] => {
    if (x <= southRim[0][0]) return [southRim[0][1], southRim[0][2]];
    for (let i = 1; i < southRim.length; i++) {
      if (x <= southRim[i][0]) {
        const t =
          (x - southRim[i - 1][0]) / (southRim[i][0] - southRim[i - 1][0]);
        return [
          lerp(southRim[i - 1][1], southRim[i][1], t),
          lerp(southRim[i - 1][2], southRim[i][2], t),
        ];
      }
    }
    const last = southRim[southRim.length - 1];
    return [last[1], last[2]];
  };

  const westRimXZ = (y: number): [number, number] => {
    if (y <= westRim[0][1]) return [westRim[0][0], westRim[0][2]];
    for (let i = 1; i < westRim.length; i++) {
      if (y <= westRim[i][1]) {
        const t = (y - westRim[i - 1][1]) / (westRim[i][1] - westRim[i - 1][1]);
        return [
          lerp(westRim[i - 1][0], westRim[i][0], t),
          lerp(westRim[i - 1][2], westRim[i][2], t),
        ];
      }
    }
    const last = westRim[westRim.length - 1];
    return [last[0], last[2]];
  };

  const northTargetZ = (x: number): number => {
    const r = roadSampleAtX(x);
    if (r && x >= -150) return r.z;
    const xW = westRim[westRim.length - 1][0],
      zW = westRim[westRim.length - 1][2];
    if (x <= -150) {
      const t = clamp((x - xW) / (-150 - xW), 0, 1);
      return lerp(zW, 161.5, smoothstep(0, 1, t)) - 3.5 * Math.sin(t * Math.PI);
    }
    return 160.0;
  };

  const applyRoadTrench = (
    x: number,
    y: number,
    z: number,
    isLod: boolean,
  ): number => {
    if (isLod) return z;
    const roadHit = closestOnPolyline2D(x, y, DENSE_ROAD.pts);
    let dRoad = roadHit.dist;
    const dSpur = distToSegment2D(x, y, 276.0, 945.0, 276.0, 1037.0);
    if (dSpur < dRoad) dRoad = dSpur;
    const dCourt = Math.hypot(
      Math.max(0, 276.0 - x, x - 291.0),
      Math.max(0, 945.0 - y, y - 974.0),
    );
    if (dCourt < dRoad) dRoad = dCourt;

    if (dRoad < 14.0) {
      const w = 1 - smoothstep(9.0, 14.0, dRoad);
      const targetRoadZ = dSpur < 12 || dCourt < 12 ? 160.0 : roadHit.z;
      return lerp(z, targetRoadZ - 0.45, w);
    }
    return z;
  };

  const groundZ = (x: number, y: number, isLod = false): number => {
    const lodOffset = isLod ? -0.65 : 0.0;
    const lodZ = sampleLodGrass(x, y);
    if (lodZ !== null) return lodZ + lodBias(x, y) + lodOffset;

    if (x >= lodNWPeak[0] - 1e-4) {
      const crest = lodCrestPt(x);
      const yN = northEdgeY(x);
      const rs = roadSampleAtX(x);
      const tRoadZ = rs
        ? rs.z
        : lerp(167.0, 186.0, clamp((x - 600.0) / 225.0, 0, 1));
      const hill =
        x <= 390.0
          ? 0
          : 4.0 *
            smoothstep(390.0, 750.0, x) *
            Math.sin((y - crest[1]) / 120.0);
      let zUpland = tRoadZ + hill;

      // Level Westchester Hospital Terrace at exact Z = 160.0m around (268..352, 906..1040)
      const dHosp = Math.hypot(
        Math.max(0, 268.0 - x, x - 352.0),
        Math.max(0, 906.0 - y, y - 1040.0),
      );
      if (dHosp < 18.0)
        zUpland = lerp(zUpland, 160.0, 1 - smoothstep(0.0, 18.0, dHosp));

      // Pin seamlessly to LODistancoast01 crest along y = crest[1] (tighter 16m blend behind Hospital south wall)
      const dyCrest = Math.max(0, y - crest[1]);
      const blendSpan = x >= 255.0 && x <= 365.0 ? 16.0 : 58.0;
      let z = lerp(zUpland, crest[2], 1 - smoothstep(0.0, blendSpan, dyCrest));

      if (x < 60.0) {
        const rx = smoothstep(lodNWPeak[0], 60.0, x);
        const crestW = lodCrestPt(lodNWPeak[0]);
        const zBoundary31 = lerp(
          crestW[2],
          northTargetZ(lodNWPeak[0]),
          smoothstep(crest[1], yN, y),
        );
        z = lerp(zBoundary31, z, rx);
      }
      return applyRoadTrench(x, y, z, isLod) + lodOffset;
    }

    const [yRef, zRef] = sampleSmoothSouth(x);
    const yN = northEdgeY(x),
      zN = northTargetZ(x);
    const [xW, zW] = westRimXZ(y);
    const vSmooth = clamp((y - yRef) / Math.max(25.0, yN - yRef), 0, 1);
    const nsZ =
      lerp(zRef, zN, smoothstep(0, 1, vSmooth)) -
      2.5 * Math.sin(vSmooth * Math.PI) * smoothstep(0, 110, x - xW);
    const dWest = Math.max(0, x - xW);
    let z = lerp(nsZ, zW, (1 - smoothstep(0, 110, dWest)) * 0.85);

    const rs = roadSampleAtX(x);
    const dRoadCurve = rs ? Math.abs(y - rs.y) : 999;
    const edgeMask =
      Math.sin(vSmooth * Math.PI) *
      smoothstep(0, 35, dWest) *
      smoothstep(0, 35, Math.abs(lodNWPeak[0] - x) + 5) *
      smoothstep(8.0, 32.0, dRoadCurve);
    const dLodSeg = distToSegment2D(
      x,
      y,
      lodNWStart[0],
      lodNWStart[1],
      lodNWPeak[0],
      lodNWPeak[1],
    );
    const wave =
      2.0 * Math.sin(x / 58.0) * Math.cos(y / 52.0) +
      1.0 * Math.sin((x + y * 0.7) / 36.0);
    z += wave * edgeMask * smoothstep(0, 50, dLodSeg);

    if (rs && dRoadCurve < 36.0 && y > yRef + 12.0) {
      const wR =
        (1 - smoothstep(10.0, 36.0, dRoadCurve)) *
        smoothstep(yRef + 10.0, yRef + 28.0, y);
      z = lerp(z, rs.z, wR);
    }

    if (dLodSeg < 55) {
      const dx = lodNWPeak[0] - lodNWStart[0],
        dy = lodNWPeak[1] - lodNWStart[1];
      const proj = clamp(
        ((x - lodNWStart[0]) * dx + (y - lodNWStart[1]) * dy) /
          (dx * dx + dy * dy),
        0,
        1,
      );
      const ex = lerp(lodNWStart[0], lodNWPeak[0], proj),
        ey = lerp(lodNWStart[1], lodNWPeak[1], proj);
      const edgeLodZ =
        lerp(lodNWStart[2], lodNWPeak[2], proj) + lodBias(ex, ey);
      z = lerp(
        z,
        edgeLodZ,
        (1 - smoothstep(0, 55, dLodSeg)) *
          smoothstep(0, 18, Math.max(0, y - yRef)),
      );
    }

    const closest = closestOnPolyline2D(x, y, valleyRimPoly);
    z = lerp(z, closest.z, 1 - smoothstep(0, 82, closest.dist));
    return applyRoadTrench(x, y, z, isLod) + lodOffset;
  };

  const prelitAt = (
    x: number,
    y: number,
    z: number,
    isCliff = false,
  ): number => {
    if (isCliff) {
      const shade = z < 0 ? 0x36 : 0x52;
      return (0xff << 24) | (shade << 16) | (shade << 8) | shade;
    }
    const base = 136 + clamp((z - 130) * 0.45, -24, 22);
    const wave = 8 * Math.sin(x / 65) * Math.cos(y / 65);
    const v = clamp(Math.round(base + wave), 0x30, 0xaa);
    return (0xff << 24) | (v << 16) | (v << 8) | v;
  };

  return {
    westRim,
    southRim,
    lodGrassTris,
    lodCliffTris,
    lodNWStart,
    lodNWPeak,
    lodNEEnd,
    lodMidPeak,
    lodEastTop,
    lodEastTip,
    clif12EastCorner,
    northEdgeY,
    lodCrestPt,
    southRimYZ,
    westRimXZ,
    distToVanillaClifRim,
    lodBias,
    sampleLodGrass,
    groundZ,
    prelitAt,
  };
}

// ============================================================================
// Multi-Material RenderWare 3.3 Mesh Builder & Serializer
// ============================================================================
interface MeshData {
  verts: Vec3[];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
}

function createMeshBuilder(origin: Vec3, field: TerrainField, isLod = false) {
  const verts: Vec3[] = [],
    uvs: [number, number][] = [],
    prelit: number[] = [];
  const tris: { a: number; b: number; c: number; mat: number }[] = [];
  const vMap = new Map<string, number>();

  const addCustomVert = (
    wx: number,
    wy: number,
    wz: number,
    u: number,
    v: number,
    color: number,
    dedupeGroup: number,
  ): number => {
    const key = `${Math.round(wx * 1000)}|${Math.round(wy * 1000)}|${Math.round(wz * 1000)}|${Math.round(u * 1000)}|${Math.round(v * 1000)}|${color >>> 0}|${dedupeGroup}`;
    const existing = vMap.get(key);
    if (existing !== undefined) return existing;
    const idx = verts.length;
    verts.push([wx - origin[0], wy - origin[1], wz - origin[2]]);
    uvs.push([u, v]);
    prelit.push(color >>> 0);
    vMap.set(key, idx);
    return idx;
  };

  const addVert = (
    wx: number,
    wy: number,
    wz: number,
    isCliff = false,
  ): number =>
    addCustomVert(
      wx,
      wy,
      wz,
      wx / 16.0,
      isCliff ? -wz / 16.0 : wy / 16.0,
      field.prelitAt(wx, wy, wz, isCliff),
      isCliff ? 1 : 0,
    );

  const addUpTri = (p0: Vec3, p1: Vec3, p2: Vec3, mat = 0) => {
    const crossZ =
      (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    if (Math.abs(crossZ) < 1e-4) return;
    const [a, b, c] = crossZ > 0 ? [p0, p1, p2] : [p0, p2, p1];
    tris.push({
      a: addVert(a[0], a[1], a[2], false),
      b: addVert(b[0], b[1], b[2], false),
      c: addVert(c[0], c[1], c[2], false),
      mat,
    });
  };

  const addOrientedTri = (
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    hint: Vec3,
    mat = 1,
    isCliff = true,
  ) => {
    const ux = p1[0] - p0[0],
      uy = p1[1] - p0[1],
      uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0],
      vy = p2[1] - p0[1],
      vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-4) return;
    const [a, b, c] =
      nx * hint[0] + ny * hint[1] + nz * hint[2] >= 0
        ? [p0, p1, p2]
        : [p0, p2, p1];
    tris.push({
      a: addVert(a[0], a[1], a[2], isCliff),
      b: addVert(b[0], b[1], b[2], isCliff),
      c: addVert(c[0], c[1], c[2], isCliff),
      mat,
    });
  };

  const addTexturedTri = (
    v0: { p: Vec3; uv: [number, number]; col: number },
    v1: { p: Vec3; uv: [number, number]; col: number },
    v2: { p: Vec3; uv: [number, number]; col: number },
    hint: Vec3,
    mat: number,
  ) => {
    const ux = v1.p[0] - v0.p[0],
      uy = v1.p[1] - v0.p[1],
      uz = v1.p[2] - v0.p[2];
    const vx = v2.p[0] - v0.p[0],
      vy = v2.p[1] - v0.p[1],
      vz = v2.p[2] - v0.p[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-5) return;
    const [a, b, c] =
      nx * hint[0] + ny * hint[1] + nz * hint[2] >= 0
        ? [v0, v1, v2]
        : [v0, v2, v1];
    tris.push({
      a: addCustomVert(
        a.p[0],
        a.p[1],
        a.p[2],
        a.uv[0],
        a.uv[1],
        a.col,
        mat + 10,
      ),
      b: addCustomVert(
        b.p[0],
        b.p[1],
        b.p[2],
        b.uv[0],
        b.uv[1],
        b.col,
        mat + 10,
      ),
      c: addCustomVert(
        c.p[0],
        c.p[1],
        c.p[2],
        c.uv[0],
        c.uv[1],
        c.col,
        mat + 10,
      ),
      mat,
    });
  };

  const pt = (x: number, y: number): Vec3 => [x, y, field.groundZ(x, y, isLod)];
  return {
    mesh: { verts, uvs, prelit, tris } as MeshData,
    addUpTri,
    addOrientedTri,
    addTexturedTri,
    pt,
  };
}

function serializeTerrainDff(
  mesh: MeshData,
  frameName: string,
  donorMatChunks: Uint8Array[],
): { dff: Uint8Array; radius: number } {
  const nV = mesh.verts.length,
    nT = mesh.tris.length,
    flags = 0x0001002c;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of mesh.verts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5,
    cy = (minY + maxY) * 0.5,
    cz = (minZ + maxZ) * 0.5;
  let rad = 0;
  for (const [x, y, z] of mesh.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > rad) rad = r;
  }

  const geomStruct = new Uint8Array(
    28 + nV * 4 + nV * 8 + nT * 8 + 24 + nV * 12,
  );
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, flags, true);
  gdv.setUint32(4, nT, true);
  gdv.setUint32(8, nV, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nV; i++) {
    gdv.setUint32(q, mesh.prelit[i] >>> 0, true);
    q += 4;
  }
  for (let i = 0; i < nV; i++) {
    gdv.setFloat32(q, mesh.uvs[i][0], true);
    gdv.setFloat32(q + 4, mesh.uvs[i][1], true);
    q += 8;
  }
  for (const t of mesh.tris) {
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
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (const [x, y, z] of mesh.verts) {
    gdv.setFloat32(q, x, true);
    gdv.setFloat32(q + 4, y, true);
    gdv.setFloat32(q + 8, z, true);
    q += 12;
  }

  const usedMatMap = new Map<number, number>(),
    usedChunks: Uint8Array[] = [],
    splits = new Map<number, number[]>();
  for (const t of mesh.tris) {
    let remapped = usedMatMap.get(t.mat);
    if (remapped === undefined) {
      remapped = usedChunks.length;
      usedMatMap.set(t.mat, remapped);
      usedChunks.push(donorMatChunks[t.mat]);
      splits.set(remapped, []);
    }
    splits.get(remapped)!.push(t.a, t.b, t.c);
  }
  if (usedMatMap.size > 0) {
    const triStart = 28 + nV * 4 + nV * 8;
    for (let i = 0; i < mesh.tris.length; i++)
      gdv.setUint16(
        triStart + i * 8 + 4,
        usedMatMap.get(mesh.tris[i].mat)!,
        true,
      );
  }

  const matListStruct = new Uint8Array(4 + usedChunks.length * 4);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, usedChunks.length, true);
  for (let i = 0; i < usedChunks.length; i++)
    mldv.setInt32(4 + i * 4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, matListStruct), ...usedChunks]),
  );

  const splitEntries = [...splits.entries()];
  const totalIdx = splitEntries.reduce((a, [, arr]) => a + arr.length, 0);
  const binMeshBytes = new Uint8Array(
    12 + splitEntries.reduce((a, [, arr]) => a + 8 + arr.length * 4, 0),
  );
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, splitEntries.length, true);
  bdv.setUint32(8, totalIdx, true);
  let bo = 12;
  for (const [mIdx, arr] of splitEntries) {
    bdv.setUint32(bo, arr.length, true);
    bdv.setUint32(bo + 4, mIdx, true);
    bo += 8;
    for (const idx of arr) {
      bdv.setUint32(bo, idx, true);
      bo += 4;
    }
  }

  const geomExt = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );
  const geometryChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExt]),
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
  const frameListChunk = rwChunk(
    0x0e,
    concat([
      rwChunk(0x01, frameStruct),
      rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode(frameName))),
    ]),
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
  return { dff, radius: rad };
}

// ============================================================================
// Clean Grid Mesher, Boundary Zipper & Exact LODistancoast01 Slab Clipper
// ============================================================================
interface TileBuild {
  id: number;
  name: string;
  txd: string;
  drawDist: number;
  lod: boolean;
  isRoad?: boolean;
  origin: Vec3;
  dff: Uint8Array;
  col: Uint8Array;
  mesh: MeshData;
}

const Y_FRACS = [0.0, 0.1, 0.22, 0.35, 0.5, 0.667, 0.833, 1.0];

function mergeSortedYs(ys: number[]): number[] {
  const s = [...ys].sort((a, b) => a - b);
  const out: number[] = [];
  for (const y of s)
    if (!out.length || y - out[out.length - 1] > 1.2) out.push(y);
  return out;
}

function appendRoadBandYs(
  x: number,
  yLoBound: number,
  yHiBound: number,
  ys: number[],
): void {
  const r = roadSampleAtX(x);
  if (r && r.y > yLoBound + 1.5 && r.y < yHiBound - 1.5) {
    if (r.y - 8.0 > yLoBound + 1.5) ys.push(r.y - 8.0);
    ys.push(r.y);
    if (r.y + 8.0 < yHiBound - 1.5) ys.push(r.y + 8.0);
  }
  let minRY = Infinity,
    maxRY = -Infinity;
  for (const p of DENSE_ROAD.pts) {
    if (p[0] >= x - 45 && p[0] <= x + 45) {
      if (p[1] < minRY) minRY = p[1];
      if (p[1] > maxRY) maxRY = p[1];
    }
  }
  if (minRY <= maxRY) {
    const bandLo = Math.max(yLoBound + 1.5, minRY - 14.0);
    const bandHi = Math.min(yHiBound - 1.5, maxRY + 14.0);
    for (let by = Math.ceil(bandLo / 10.0) * 10.0; by <= bandHi; by += 10.0) {
      ys.push(by);
    }
  }
}

function uplandColYs(
  x: number,
  yBottom: number,
  yTop: number,
  extraYs: number[] = [],
): number[] {
  const ys = [
    yBottom,
    lerp(yBottom, yTop, 0.35),
    lerp(yBottom, yTop, 0.7),
    yTop,
  ];
  appendRoadBandYs(x, yBottom, yTop, ys);
  for (const ey of extraYs)
    if (ey > yBottom + 1.5 && ey < yTop - 1.5) ys.push(ey);
  return mergeSortedYs([
    yBottom,
    ...ys.filter((v) => v > yBottom + 0.5 && v < yTop - 0.5),
    yTop,
  ]);
}

function boundaryColYs(x: number, field: TerrainField): number[] {
  const [yS] = field.southRimYZ(x),
    yN = field.northEdgeY(x);
  const base = Y_FRACS.map((f) => lerp(yS, yN, f));
  const ys = [...base];
  appendRoadBandYs(x, yS + 2.0, yN, ys);
  return mergeSortedYs(ys.filter((v) => v >= yS - 0.01 && v <= yN + 0.01));
}

function zipperColumns(
  mb: ReturnType<typeof createMeshBuilder>,
  leftUpper: Vec3[],
  rightUpper: Vec3[],
) {
  const y0L = leftUpper[0][1],
    y1L = leftUpper[leftUpper.length - 1][1];
  const y0R = rightUpper[0][1],
    y1R = rightUpper[rightUpper.length - 1][1];
  const fracL = (i: number) =>
    (leftUpper[i][1] - y0L) / Math.max(1e-3, y1L - y0L);
  const fracR = (i: number) =>
    (rightUpper[i][1] - y0R) / Math.max(1e-3, y1R - y0R);
  let li = 0,
    ri = 0;
  while (li < leftUpper.length - 1 || ri < rightUpper.length - 1) {
    if (li === leftUpper.length - 1) {
      mb.addUpTri(leftUpper[li], rightUpper[ri], rightUpper[ri + 1], 0);
      ri++;
    } else if (ri === rightUpper.length - 1) {
      mb.addUpTri(leftUpper[li], rightUpper[ri], leftUpper[li + 1], 0);
      li++;
    } else if (fracL(li + 1) <= fracR(ri + 1)) {
      mb.addUpTri(leftUpper[li], rightUpper[ri], leftUpper[li + 1], 0);
      li++;
    } else {
      mb.addUpTri(leftUpper[li], rightUpper[ri], rightUpper[ri + 1], 0);
      ri++;
    }
  }
}

function zipperRimToRow1(
  mb: ReturnType<typeof createMeshBuilder>,
  rimSlice: Vec3[],
  row1Pts: Vec3[],
) {
  let bi = 0,
    ti = 0;
  while (bi < rimSlice.length - 1 || ti < row1Pts.length - 1) {
    if (bi === rimSlice.length - 1) {
      mb.addUpTri(rimSlice[bi], row1Pts[ti + 1], row1Pts[ti], 0);
      ti++;
    } else if (ti === row1Pts.length - 1) {
      mb.addUpTri(rimSlice[bi], rimSlice[bi + 1], row1Pts[ti], 0);
      bi++;
    } else if (rimSlice[bi + 1][0] < row1Pts[ti + 1][0] - 1e-3) {
      mb.addUpTri(rimSlice[bi], rimSlice[bi + 1], row1Pts[ti], 0);
      bi++;
    } else if (row1Pts[ti + 1][0] < rimSlice[bi + 1][0] - 1e-3) {
      mb.addUpTri(rimSlice[bi], row1Pts[ti + 1], row1Pts[ti], 0);
      ti++;
    } else {
      mb.addUpTri(rimSlice[bi], rimSlice[bi + 1], row1Pts[ti + 1], 0);
      mb.addUpTri(rimSlice[bi], row1Pts[ti + 1], row1Pts[ti], 0);
      bi++;
      ti++;
    }
  }
}

function buildValleyTileGrid(
  mb: ReturnType<typeof createMeshBuilder>,
  rimSlice: Vec3[],
  gridXs: number[],
  field: TerrainField,
  row1ClearanceFn: (x: number) => number = () => 22.0,
) {
  const cols: Vec3[][] = gridXs.map((x, idx) => {
    const isLeft = idx === 0,
      isRight = idx === gridXs.length - 1;
    const ys = boundaryColYs(x, field);
    if (isLeft || isRight) {
      return ys.map((y, j) =>
        j === 0
          ? isLeft
            ? rimSlice[0]
            : rimSlice[rimSlice.length - 1]
          : mb.pt(x, y),
      );
    }
    const [yLocalRim] = field.southRimYZ(x),
      yN = field.northEdgeY(x);
    const clearance = row1ClearanceFn(x);
    const yRow1 = Math.min(
      yN - 22,
      x >= -264
        ? yLocalRim + clearance
        : Math.max(ys[1], yLocalRim + clearance),
    );
    const innerYs = Y_FRACS.slice(1).map((f) =>
      lerp(yRow1, yN, (f - Y_FRACS[1]) / (1.0 - Y_FRACS[1])),
    );
    innerYs[0] = yRow1;
    appendRoadBandYs(x, yRow1 + 1.5, yN, innerYs);
    const sorted = mergeSortedYs(innerYs.filter((v) => v >= yRow1 - 0.01));
    return [mb.pt(x, yLocalRim), ...sorted.map((y) => mb.pt(x, y))];
  });
  for (let c = 0; c < cols.length - 1; c++)
    zipperColumns(mb, cols[c].slice(1), cols[c + 1].slice(1));
  zipperRimToRow1(
    mb,
    rimSlice,
    cols.map((col) => col[1]),
  );
}

function clipLodTris(
  tris: LodTri[],
  x0: number,
  x1: number,
  adjustVert: (v: Vec3) => Vec3,
): Vec3[][] {
  const polys: Vec3[][] = [];
  for (const t of tris) {
    let poly = clipPolyAgainstXMin([t.a, t.b, t.c], x0);
    if (poly.length < 3) continue;
    poly = clipPolyAgainstXMax(poly, x1);
    if (poly.length < 3) continue;
    const clean: Vec3[] = [];
    for (const v of poly) {
      const prev = clean[clean.length - 1];
      if (!prev || Math.hypot(v[0] - prev[0], v[1] - prev[1]) > 1e-3)
        clean.push(adjustVert(v));
    }
    if (
      clean.length >= 3 &&
      Math.hypot(
        clean[0][0] - clean[clean.length - 1][0],
        clean[0][1] - clean[clean.length - 1][1],
      ) < 1e-3
    )
      clean.pop();
    if (clean.length >= 3) polys.push(clean);
  }
  return polys;
}

function collectClippedLodPolys(
  field: TerrainField,
  x0: number,
  x1: number,
): Vec3[][] {
  return clipLodTris(field.lodGrassTris, x0, x1, (v) => [
    v[0],
    v[1],
    v[2] + field.lodBias(v[0], v[1]),
  ]);
}

function collectClippedCliffPolys(
  field: TerrainField,
  x0: number,
  x1: number,
): Vec3[][] {
  return clipLodTris(field.lodCliffTris, x0, x1, (v) => {
    const toeMask = clamp((20.0 - v[2]) / 70.0, 0, 1);
    return [
      v[0],
      v[1] - 2.0 * toeMask,
      v[2] + (v[2] > 20 ? field.lodBias(v[0], v[1]) : 0),
    ];
  });
}

function buildUplandStrip(
  mb: ReturnType<typeof createMeshBuilder>,
  field: TerrainField,
  xs: number[],
  crestPts: Vec3[],
  extraYsPerCol: Map<number, number[]> = new Map(),
) {
  const cols: Vec3[][] = xs.map((x, idx) => {
    const crest = crestPts[idx],
      yN = field.northEdgeY(x);
    const ys = uplandColYs(x, crest[1], yN, extraYsPerCol.get(idx) ?? []);
    return ys.map((y, j) => (j === 0 ? crest : mb.pt(x, y)));
  });
  for (let c = 0; c < cols.length - 1; c++)
    zipperColumns(mb, cols[c], cols[c + 1]);
}

// ============================================================================
// Highway, Spur & Hospital Courtyard Builder (cloned from rd_Road2C50.dff)
// ============================================================================
const ROAD_COL_MAT = [1, 4, 4, 2] as const;
const ROAD_PRELIT = 0xffb8b8b8;

function emitRoadCrossQuad(
  mb: ReturnType<typeof createMeshBuilder>,
  a0: Vec3,
  b0: Vec3,
  b1: Vec3,
  a1: Vec3,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  col0: number,
  col1: number,
  mat: number,
  hint: Vec3 = [0, 0, 1],
) {
  mb.addTexturedTri(
    { p: a0, uv: [u0, v0], col: col0 },
    { p: b0, uv: [u1, v0], col: col0 },
    { p: b1, uv: [u1, v1], col: col1 },
    hint,
    mat,
  );
  mb.addTexturedTri(
    { p: a0, uv: [u0, v0], col: col0 },
    { p: b1, uv: [u1, v1], col: col1 },
    { p: a1, uv: [u0, v1], col: col1 },
    hint,
    mat,
  );
}

function buildRoadRibbonSegment(
  mb: ReturnType<typeof createMeshBuilder>,
  field: TerrainField,
  pts: Vec3[],
  sArr: number[],
  tangents: [number, number][],
  iStart: number,
  iEnd: number,
  opts: {
    skipRightCurbPredicate?: (p: Vec3) => boolean;
    skipLeftCurbPredicate?: (p: Vec3) => boolean;
    isLod?: boolean;
  } = {},
) {
  const UP: Vec3 = [0, 0, 1];
  const off = (
    p: Vec3,
    n: [number, number],
    distLeft: number,
    dz = 0,
  ): Vec3 => [p[0] + n[0] * distLeft, p[1] + n[1] * distLeft, p[2] + dz];

  for (let i = iStart; i < iEnd; i++) {
    const p0 = pts[i],
      p1 = pts[i + 1],
      s0 = sArr[i],
      s1 = sArr[i + 1],
      t0 = tangents[i],
      t1 = tangents[i + 1];
    const n0L: [number, number] = [-t0[1], t0[0]],
      n1L: [number, number] = [-t1[1], t1[0]];
    const vRoad0 = -s0 / 5.0,
      vRoad1 = -s1 / 5.0;

    emitRoadCrossQuad(
      mb,
      p0,
      off(p0, n0L, 6.0),
      off(p1, n1L, 6.0),
      p1,
      0,
      1,
      vRoad0,
      vRoad1,
      ROAD_PRELIT,
      ROAD_PRELIT,
      0,
      UP,
    );
    emitRoadCrossQuad(
      mb,
      off(p0, n0L, -6.0),
      p0,
      p1,
      off(p1, n1L, -6.0),
      1,
      0,
      vRoad0,
      vRoad1,
      ROAD_PRELIT,
      ROAD_PRELIT,
      0,
      UP,
    );
    if (opts.isLod) continue;

    const midP: Vec3 = [
      (p0[0] + p1[0]) * 0.5,
      (p0[1] + p1[1]) * 0.5,
      (p0[2] + p1[2]) * 0.5,
    ];
    const skipLeft = opts.skipLeftCurbPredicate?.(midP) ?? false;
    const skipRight = opts.skipRightCurbPredicate?.(midP) ?? false;
    const uCurb0 = s0 / 5.0,
      uCurb1 = s1 / 5.0,
      uPave0 = s0 / 6.25,
      uPave1 = s1 / 6.25;

    if (!skipLeft) {
      const l6u0 = off(p0, n0L, 6.0, 0.16),
        l6u1 = off(p1, n1L, 6.0, 0.16);
      const l64_0 = off(p0, n0L, 6.4, 0.16),
        l64_1 = off(p1, n1L, 6.4, 0.16);
      const l92_0 = off(p0, n0L, 9.2, 0.16),
        l92_1 = off(p1, n1L, 9.2, 0.16);
      const lOut0: Vec3 = [
        p0[0] + n0L[0] * 11.4,
        p0[1] + n0L[1] * 11.4,
        field.groundZ(p0[0] + n0L[0] * 11.4, p0[1] + n0L[1] * 11.4) - 0.6,
      ];
      const lOut1: Vec3 = [
        p1[0] + n1L[0] * 11.4,
        p1[1] + n1L[1] * 11.4,
        field.groundZ(p1[0] + n1L[0] * 11.4, p1[1] + n1L[1] * 11.4) - 0.6,
      ];
      emitRoadCrossQuad(
        mb,
        off(p0, n0L, 6.0),
        l6u0,
        l6u1,
        off(p1, n1L, 6.0),
        0,
        0.5,
        uCurb0,
        uCurb1,
        ROAD_PRELIT,
        ROAD_PRELIT,
        1,
        [-n0L[0], -n0L[1], 0.2],
      );
      emitRoadCrossQuad(
        mb,
        l6u0,
        l64_0,
        l64_1,
        l6u1,
        0.5,
        1.0,
        uCurb0,
        uCurb1,
        ROAD_PRELIT,
        ROAD_PRELIT,
        1,
        UP,
      );
      emitRoadCrossQuad(
        mb,
        l64_0,
        l92_0,
        l92_1,
        l64_1,
        0,
        1,
        uPave0,
        uPave1,
        ROAD_PRELIT,
        ROAD_PRELIT,
        2,
        UP,
      );
      const gc0 = field.prelitAt(lOut0[0], lOut0[1], lOut0[2], false),
        gc1 = field.prelitAt(lOut1[0], lOut1[1], lOut1[2], false);
      mb.addTexturedTri(
        { p: l92_0, uv: [l92_0[0] / 16, l92_0[1] / 16], col: gc0 },
        { p: lOut0, uv: [lOut0[0] / 16, lOut0[1] / 16], col: gc0 },
        { p: lOut1, uv: [lOut1[0] / 16, lOut1[1] / 16], col: gc1 },
        [n0L[0], n0L[1], 0.6],
        3,
      );
      mb.addTexturedTri(
        { p: l92_0, uv: [l92_0[0] / 16, l92_0[1] / 16], col: gc0 },
        { p: lOut1, uv: [lOut1[0] / 16, lOut1[1] / 16], col: gc1 },
        { p: l92_1, uv: [l92_1[0] / 16, l92_1[1] / 16], col: gc1 },
        [n0L[0], n0L[1], 0.6],
        3,
      );
    }

    if (!skipRight) {
      const r6u0 = off(p0, n0L, -6.0, 0.16),
        r6u1 = off(p1, n1L, -6.0, 0.16);
      const r64_0 = off(p0, n0L, -6.4, 0.16),
        r64_1 = off(p1, n1L, -6.4, 0.16);
      const r92_0 = off(p0, n0L, -9.2, 0.16),
        r92_1 = off(p1, n1L, -9.2, 0.16);
      const rOut0: Vec3 = [
        p0[0] - n0L[0] * 11.4,
        p0[1] - n0L[1] * 11.4,
        field.groundZ(p0[0] - n0L[0] * 11.4, p0[1] - n0L[1] * 11.4) - 0.6,
      ];
      const rOut1: Vec3 = [
        p1[0] - n1L[0] * 11.4,
        p1[1] - n1L[1] * 11.4,
        field.groundZ(p1[0] - n1L[0] * 11.4, p1[1] - n1L[1] * 11.4) - 0.6,
      ];
      emitRoadCrossQuad(
        mb,
        r6u0,
        off(p0, n0L, -6.0),
        off(p1, n1L, -6.0),
        r6u1,
        0.5,
        0,
        uCurb0,
        uCurb1,
        ROAD_PRELIT,
        ROAD_PRELIT,
        1,
        [n0L[0], n0L[1], 0.2],
      );
      emitRoadCrossQuad(
        mb,
        r64_0,
        r6u0,
        r6u1,
        r64_1,
        1.0,
        0.5,
        uCurb0,
        uCurb1,
        ROAD_PRELIT,
        ROAD_PRELIT,
        1,
        UP,
      );
      emitRoadCrossQuad(
        mb,
        r92_0,
        r64_0,
        r64_1,
        r92_1,
        1,
        0,
        uPave0,
        uPave1,
        ROAD_PRELIT,
        ROAD_PRELIT,
        2,
        UP,
      );
      const gc0 = field.prelitAt(rOut0[0], rOut0[1], rOut0[2], false),
        gc1 = field.prelitAt(rOut1[0], rOut1[1], rOut1[2], false);
      mb.addTexturedTri(
        { p: rOut0, uv: [rOut0[0] / 16, rOut0[1] / 16], col: gc0 },
        { p: r92_0, uv: [r92_0[0] / 16, r92_0[1] / 16], col: gc0 },
        { p: r92_1, uv: [r92_1[0] / 16, r92_1[1] / 16], col: gc1 },
        [-n0L[0], -n0L[1], 0.6],
        3,
      );
      mb.addTexturedTri(
        { p: rOut0, uv: [rOut0[0] / 16, rOut0[1] / 16], col: gc0 },
        { p: r92_1, uv: [r92_1[0] / 16, r92_1[1] / 16], col: gc1 },
        { p: rOut1, uv: [rOut1[0] / 16, rOut1[1] / 16], col: gc1 },
        [-n0L[0], -n0L[1], 0.6],
        3,
      );
    }
  }
}

// ============================================================================
// Main Tile Generation
// ============================================================================
function generateAllTiles(
  field: TerrainField,
  terrainDonorMatChunks: Uint8Array[],
  roadDonorMatChunks: Uint8Array[],
): {
  tiles: TileBuild[];
  roadPath: { pts: Vec3[]; s: number[]; tangents: [number, number][] };
} {
  const rim = field.southRim;
  const idxOf = (approxX: number): number => {
    let best = Infinity,
      bestI = -1;
    for (let i = 0; i < rim.length; i++) {
      const d = Math.abs(rim[i][0] - approxX);
      if (d < best) {
        best = d;
        bestI = i;
      }
    }
    return bestI;
  };

  const i754 = idxOf(-754.8),
    i597 = idxOf(-597.9),
    i395 = idxOf(-395.3),
    i194 = idxOf(-194.2);
  const i179 = idxOf(-179.5),
    i151 = idxOf(-151.9),
    i130 = idxOf(-130.6),
    i42 = idxOf(-42.2),
    i80 = idxOf(80.4);

  const makeTile = (
    name: string,
    origin: Vec3,
    donorMats: Uint8Array[],
    isRoad: boolean,
    buildFn: (mb: ReturnType<typeof createMeshBuilder>) => void,
  ): TileBuild => {
    const spec = SPEC_BY_NAME.get(name)!;
    const mb = createMeshBuilder(origin, field, spec.lod);
    buildFn(mb);
    const { dff, radius } = serializeTerrainDff(mb.mesh, spec.name, donorMats);
    if (!spec.lod && radius > 280) {
      throw new Error(
        `${spec.name} bounding sphere radius ${radius.toFixed(1)}m exceeds safe drawDist=299`,
      );
    }
    const col = spec.lod
      ? encodeColEntry(spec.name, spec.id, [], [], [], {
          min: [-1, -1, -1],
          max: [1, 1, 1],
          center: [0, 0, 0],
          radius: 2.0,
        })
      : encodeColEntry(
          spec.name,
          spec.id,
          [],
          mb.mesh.verts,
          mb.mesh.tris.map((t) => ({
            a: t.a,
            b: t.c,
            c: t.b,
            mat: isRoad ? ROAD_COL_MAT[t.mat] : t.mat === 1 ? 26 : 2,
            flag: 0,
          })),
        );
    return {
      id: spec.id,
      name: spec.name,
      txd: spec.txd,
      drawDist: spec.drawDist,
      lod: spec.lod,
      isRoad,
      origin,
      dff,
      col,
      mesh: mb.mesh,
    };
  };

  const x194 = rim[i194][0],
    x42 = rim[i42][0],
    x80 = rim[i80][0];
  const x239 = field.lodNEEnd[0],
    x390 = 390.0,
    x541 = field.lodMidPeak[0],
    x690 = 690.0,
    x825 = field.lodEastTop[0],
    x838 = field.lodEastTip[0];

  const pCrestNWStart = field.lodCrestPt(field.lodNWStart[0]);
  const pCrest42 = field.lodCrestPt(x42);
  const pCrestPeak = field.lodCrestPt(field.lodNWPeak[0]);
  const pCrest80 = field.lodCrestPt(x80);
  const pCrest239 = field.lodCrestPt(x239);
  const pCrest390 = field.lodCrestPt(x390);
  const pCrest541 = field.lodCrestPt(x541);
  const pCrest690 = field.lodCrestPt(x690);
  const pCrest825 = field.lodCrestPt(x825);

  const builds: TileBuild[] = [];

  // Tile 1: nshore_gnd01 (X = -787.54..-597.90)
  builds.push(
    makeTile(
      "nshore_gnd01",
      [-692.0, 778.0, 140.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const wRim = field.westRim,
          x0 = rim[i754][0];
        const col0Pts = boundaryColYs(x0, field).map((y, j) =>
          j === 0 ? rim[i754] : mb.pt(x0, y),
        );
        let wi = 0,
          ci = 0;
        while (wi < wRim.length - 1 || ci < col0Pts.length - 1) {
          if (wi === wRim.length - 1) {
            mb.addUpTri(wRim[wi], col0Pts[ci], col0Pts[ci + 1], 0);
            ci++;
          } else if (ci === col0Pts.length - 1) {
            mb.addUpTri(wRim[wi], col0Pts[ci], wRim[wi + 1], 0);
            wi++;
          } else if (wRim[wi + 1][1] <= col0Pts[ci + 1][1]) {
            mb.addUpTri(wRim[wi], col0Pts[ci], wRim[wi + 1], 0);
            wi++;
          } else {
            mb.addUpTri(wRim[wi], col0Pts[ci], col0Pts[ci + 1], 0);
            ci++;
          }
        }
        buildValleyTileGrid(
          mb,
          rim.slice(i754, i597 + 1),
          [rim[i754][0], rim[i754 + 1][0], rim[i754 + 2][0], rim[i597][0]],
          field,
        );
      },
    ),
  );

  // Tile 2: nshore_gnd02 (X = -597.90..-395.25)
  builds.push(
    makeTile(
      "nshore_gnd02",
      [-496.0, 766.0, 150.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        buildValleyTileGrid(
          mb,
          rim.slice(i597, i395 + 1),
          [rim[i597][0], -527.01, -466.58, rim[i395][0]],
          field,
        );
      },
    ),
  );

  // Tile 3: nshore_gnd03 (X = -395.25..-194.20)
  builds.push(
    makeTile(
      "nshore_gnd03",
      [-295.0, 775.0, 155.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        buildValleyTileGrid(
          mb,
          rim.slice(i395, i194 + 1),
          [
            rim[i395][0],
            -362.0,
            -329.38,
            -296.0,
            -263.9,
            -256.0,
            -244.0,
            -236.0,
            -214.0,
            -204.0,
            rim[i194][0],
          ],
          field,
          (x) => (x >= -264 ? 10.0 : 22.0),
        );
      },
    ),
  );

  // Tile 4: nshore_gnd04 (X = -194.20..-42.16)
  builds.push(
    makeTile(
      "nshore_gnd04",
      [-118.0, 860.0, 130.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const polys4 = collectClippedLodPolys(field, x194, x42);
        const nwXs = [field.lodNWStart[0], -142.0, -115.0, -80.0, x42];
        const nwPts: Vec3[] = nwXs.map((x) => field.lodCrestPt(x));

        for (const poly of polys4) {
          if (
            poly.some(
              (v) =>
                Math.hypot(
                  v[0] - field.lodNWStart[0],
                  v[1] - field.lodNWStart[1],
                ) < 0.25,
            )
          ) {
            const pB = rim[i130];
            const pC = poly.find(
              (v) => Math.abs(v[0] - x42) < 0.05 && v[1] < pCrest42[1] - 0.5,
            );
            for (let k = 0; k < nwPts.length - 1; k++)
              mb.addUpTri(pB, nwPts[k + 1], nwPts[k], 0);
            if (!pC)
              throw new Error(
                "Missing SE boundary vertex on clipped lodGrass[18] in nshore_gnd04",
              );
            mb.addUpTri(pB, pC, pCrest42, 0);
          } else {
            for (let k = 1; k < poly.length - 1; k++)
              mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }

        const nwCols: Vec3[][] = nwXs.map((x, idx) =>
          uplandColYs(x, nwPts[idx][1], field.northEdgeY(x)).map((y, j) =>
            j === 0 ? nwPts[idx] : mb.pt(x, y),
          ),
        );
        for (let c = 0; c < nwCols.length - 1; c++)
          zipperColumns(mb, nwCols[c], nwCols[c + 1]);

        const [yRimNW, zRimNW] = field.southRimYZ(field.lodNWStart[0]);
        const pRimNW: Vec3 = [field.lodNWStart[0], yRimNW, zRimNW];
        const colWest = boundaryColYs(x194, field).map((y, j) =>
          j === 0 ? rim[i194] : mb.pt(x194, y),
        );
        const colMid179: Vec3[] = [
          rim[i179],
          ...uplandColYs(
            rim[i179][0],
            rim[i179][1] + 12.0,
            field.northEdgeY(rim[i179][0]),
          ).map((y) => mb.pt(rim[i179][0], y)),
        ];
        zipperColumns(mb, colWest.slice(1), colMid179.slice(1));
        zipperColumns(mb, colMid179.slice(1), nwCols[0]);
        zipperRimToRow1(
          mb,
          [...rim.slice(i194, i179 + 1), pRimNW],
          [colWest[1], colMid179[1], nwCols[0][0]],
        );

        mb.addUpTri(pRimNW, rim[i151], nwPts[0], 0);
        mb.addUpTri(nwPts[0], rim[i151], rim[i130], 0);

        const { pSW, pS, pSE, pUW, pUN, pUE } = field.clif12EastCorner;
        const mW: Vec3 = [-161.0, 720.0, 151.0],
          mE: Vec3 = [-138.0, 740.0, 146.5];
        mb.addUpTri(pSW, pS, mW, 0);
        mb.addUpTri(pS, mE, mW, 0);
        mb.addUpTri(pS, pSE, mE, 0);
        mb.addUpTri(pSW, mW, pUW, 0);
        mb.addUpTri(mW, mE, pUN, 0);
        mb.addUpTri(mW, pUN, pUW, 0);
        mb.addUpTri(mE, pUE, pUN, 0);
        mb.addUpTri(mE, pSE, pUE, 0);
      },
    ),
  );

  // Tile 5: nshore_gnd05 (X = -42.16 .. +80.38)
  builds.push(
    makeTile(
      "nshore_gnd05",
      [19.0, 880.0, 100.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x42, x80))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        for (const poly of collectClippedCliffPolys(field, x42, x80))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.4, -0.9, 0.3],
              1,
              true,
            );
        buildUplandStrip(
          mb,
          field,
          [x42, -5.0, field.lodNWPeak[0], 56.0, x80],
          [
            pCrest42,
            field.lodCrestPt(-5.0),
            pCrestPeak,
            field.lodCrestPt(56.0),
            pCrest80,
          ],
        );
      },
    ),
  );

  // Tile 6: nshore_gnd06 (X = +80.38 .. +239.17)
  builds.push(
    makeTile(
      "nshore_gnd06",
      [160.0, 910.0, 100.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x80, x239))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        for (const poly of collectClippedCliffPolys(field, x80, x239))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.2, -0.95, 0.3],
              1,
              true,
            );
        buildUplandStrip(
          mb,
          field,
          [x80, 130.0, 185.0, x239],
          [
            pCrest80,
            field.lodCrestPt(130.0),
            field.lodCrestPt(185.0),
            pCrest239,
          ],
        );
      },
    ),
  );

  // Tile 7 (Westchester West): nshore_gnd07 (X = +239.17 .. +390.00)
  builds.push(
    makeTile(
      "nshore_gnd07",
      [315.0, 930.0, 100.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x239, x390))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        for (const poly of collectClippedCliffPolys(field, x239, x390))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.1, -0.95, 0.3],
              1,
              true,
            );
        const xs7 = [x239, 266.0, 276.0, 288.0, 316.0, 348.0, x390];
        const crest7 = xs7.map((x, idx) =>
          idx === 0
            ? pCrest239
            : idx === xs7.length - 1
              ? pCrest390
              : field.lodCrestPt(x),
        );
        const extra7 = new Map<number, number[]>();
        for (let i = 1; i <= 5; i++)
          extra7.set(i, [908.0, 944.0, 960.0, 974.0, 1020.0]);
        buildUplandStrip(mb, field, xs7, crest7, extra7);
      },
    ),
  );

  // Tile 8c / 8n (Westchester Mid-West): X = 390.00 .. 541.66
  builds.push(
    makeTile(
      "nshore_gnd08c",
      [465.0, 825.0, 85.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x390, x541))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        for (const poly of collectClippedCliffPolys(field, x390, x541))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.0, -0.95, 0.3],
              1,
              true,
            );
      },
    ),
  );
  builds.push(
    makeTile(
      "nshore_gnd08n",
      [465.0, 1050.0, 175.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const xs8 = [x390, 415.0, 440.0, 465.0, 490.0, 515.0, x541];
        buildUplandStrip(
          mb,
          field,
          xs8,
          xs8.map((x, idx) =>
            idx === 0
              ? pCrest390
              : idx === xs8.length - 1
                ? pCrest541
                : field.lodCrestPt(x),
          ),
        );
      },
    ),
  );

  // Tile 9c / 9n (Westchester Mid-East): X = 541.66 .. 690.00
  builds.push(
    makeTile(
      "nshore_gnd09c",
      [615.0, 850.0, 85.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x541, x690))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        for (const poly of collectClippedCliffPolys(field, x541, x690))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [-0.2, -0.95, 0.3],
              1,
              true,
            );
      },
    ),
  );
  builds.push(
    makeTile(
      "nshore_gnd09n",
      [615.0, 1080.0, 180.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const xs9 = [x541, 560.0, 580.0, 600.0, 645.0, x690];
        buildUplandStrip(
          mb,
          field,
          xs9,
          xs9.map((x, idx) =>
            idx === 0
              ? pCrest541
              : idx === xs9.length - 1
                ? pCrest690
                : field.lodCrestPt(x),
          ),
        );
      },
    ),
  );

  // Tile 10c / 10n (Westchester East Cape): X = 690.00 .. 838.41
  builds.push(
    makeTile(
      "nshore_gnd10c",
      [764.0, 895.0, 85.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x690, x838))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        for (const poly of collectClippedCliffPolys(field, x690, x838))
          for (let k = 1; k < poly.length - 1; k++)
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [-0.4, -0.9, 0.3],
              1,
              true,
            );
      },
    ),
  );
  builds.push(
    makeTile(
      "nshore_gnd10n",
      [758.0, 1105.0, 185.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        buildUplandStrip(
          mb,
          field,
          [x690, 758.0, x825],
          [pCrest690, field.lodCrestPt(758.0), pCrest825],
        );
      },
    ),
  );

  // LODnshorgnd (drawDist=2000)
  builds.push(
    makeTile(
      "LODnshorgnd",
      [0.0, 930.0, 150.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const lodXs = [
          rim[0][0],
          -689.357,
          -597.898,
          -496.5,
          -395.251,
          -295.0,
          -194.2,
          -115.0,
          -42.16,
          31.51,
          130.0,
          239.17,
          316.0,
          390.0,
          541.66,
          690.0,
          825.18,
        ];
        const lodFracs = [0.0, 0.25, 0.5, 0.75, 1.0];
        const lodSouthY = (x: number): number =>
          x <= -167.45 ? field.southRimYZ(x)[0] : field.lodCrestPt(x)[1];
        for (let c = 0; c < lodXs.length - 1; c++) {
          const x0 = lodXs[c],
            x1 = lodXs[c + 1];
          const ys0 = lodSouthY(x0),
            yn0 = field.northEdgeY(x0),
            ys1 = lodSouthY(x1),
            yn1 = field.northEdgeY(x1);
          for (let r = 0; r < lodFracs.length - 1; r++) {
            const p0 = mb.pt(x0, lerp(ys0, yn0, lodFracs[r])),
              p1 = mb.pt(x1, lerp(ys1, yn1, lodFracs[r]));
            const p2 = mb.pt(x1, lerp(ys1, yn1, lodFracs[r + 1])),
              p3 = mb.pt(x0, lerp(ys0, yn0, lodFracs[r + 1]));
            mb.addUpTri(p0, p1, p2, 0);
            mb.addUpTri(p0, p2, p3, 0);
          }
        }
      },
    ),
  );

  // Build tunnel highway + Westchester Hospital spur & portico courtyard
  const roadPath = DENSE_ROAD;
  const { pts: rPts, s: rS, tangents: rTan } = roadPath;
  const idxS = (targetS: number) => {
    let best = 0,
      bestD = Infinity;
    for (let i = 0; i < rS.length; i++) {
      const d = Math.abs(rS[i] - targetS);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const iCut1 = idxS(350),
    iCut2 = idxS(640),
    iCut3 = idxS(900),
    iEnd = rPts.length - 1;

  builds.push(
    makeTile(
      "nshore_rd01",
      [-200.0, 840.0, 164.0],
      roadDonorMatChunks,
      true,
      (mb) => {
        buildRoadRibbonSegment(mb, field, rPts, rS, rTan, 0, iCut1);
        const p0 = rPts[0],
          nL: [number, number] = [-rTan[0][1], rTan[0][0]];
        emitRoadCrossQuad(
          mb,
          [p0[0] + nL[0] * 6.4, p0[1] + nL[1] * 6.4, p0[2] + 0.16],
          [p0[0] - nL[0] * 6.4, p0[1] - nL[1] * 6.4, p0[2] + 0.16],
          [p0[0] - nL[0] * 6.4, p0[1] - nL[1] * 6.4, p0[2] - 0.5],
          [p0[0] + nL[0] * 6.4, p0[1] + nL[1] * 6.4, p0[2] - 0.5],
          0,
          2,
          0,
          1,
          ROAD_PRELIT,
          ROAD_PRELIT,
          1,
          [0, -1, 0],
        );
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_rd02",
      [55.0, 1005.0, 160.0],
      roadDonorMatChunks,
      true,
      (mb) => {
        buildRoadRibbonSegment(mb, field, rPts, rS, rTan, iCut1, iCut2);
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_rd03",
      [305.0, 1005.0, 160.0],
      roadDonorMatChunks,
      true,
      (mb) => {
        buildRoadRibbonSegment(mb, field, rPts, rS, rTan, iCut2, iCut3, {
          skipRightCurbPredicate: (p) => p[0] >= 269.5 && p[0] <= 282.5,
        });
        const spPts: Vec3[] = [
          [276.0, 1037.0, 160.0],
          [276.0, 1028.0, 160.0],
          [276.0, 1020.0, 160.0],
          [276.0, 1000.0, 160.0],
          [276.0, 974.0, 160.0],
          [276.0, 960.0, 160.0],
          [276.0, 945.0, 160.0],
        ];
        const spS = [0, 9, 17, 37, 63, 77, 92];
        const spTan: [number, number][] = spPts.map(() => [0, -1]);
        buildRoadRibbonSegment(
          mb,
          field,
          spPts,
          spS,
          spTan,
          0,
          spPts.length - 1,
          {
            skipLeftCurbPredicate: (p) =>
              p[1] >= 1028.0 || (p[1] >= 945.0 && p[1] <= 974.0),
            skipRightCurbPredicate: (p) => p[1] >= 1028.0,
          },
        );
        // Paved Hospital Courtyard Apron (X = 282.0 .. 291.5, Y = 945.0 .. 974.0, Z = 160.00m) flush with Hospital portico
        emitRoadCrossQuad(
          mb,
          [282.0, 945.0, 160.0],
          [291.5, 945.0, 160.0],
          [291.5, 974.0, 160.0],
          [282.0, 974.0, 160.0],
          0,
          1.5,
          0,
          4.6,
          ROAD_PRELIT,
          ROAD_PRELIT,
          2,
          [0, 0, 1],
        );
        // South dead-end sidewalk cap closing spur Y = 945.0
        emitRoadCrossQuad(
          mb,
          [266.8, 945.0, 160.16],
          [285.2, 945.0, 160.16],
          [285.2, 942.0, 160.16],
          [266.8, 942.0, 160.16],
          0,
          3,
          0,
          0.5,
          ROAD_PRELIT,
          ROAD_PRELIT,
          2,
          [0, 0, 1],
        );
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_rd04",
      [520.0, 1145.0, 164.0],
      roadDonorMatChunks,
      true,
      (mb) => {
        buildRoadRibbonSegment(mb, field, rPts, rS, rTan, iCut3, iEnd);
        const pe = rPts[iEnd],
          te = rTan[iEnd],
          nL: [number, number] = [-te[1], te[0]];
        emitRoadCrossQuad(
          mb,
          [pe[0] - nL[0] * 6.4, pe[1] - nL[1] * 6.4, pe[2] + 0.16],
          [pe[0] + nL[0] * 6.4, pe[1] + nL[1] * 6.4, pe[2] + 0.16],
          [pe[0] + nL[0] * 6.4, pe[1] + nL[1] * 6.4, pe[2] - 0.5],
          [pe[0] - nL[0] * 6.4, pe[1] - nL[1] * 6.4, pe[2] - 0.5],
          0,
          2,
          0,
          1,
          ROAD_PRELIT,
          ROAD_PRELIT,
          1,
          [te[0], te[1], 0],
        );
      },
    ),
  );

  builds.push(
    makeTile(
      "LODnshorrd",
      [175.0, 955.0, 162.0],
      roadDonorMatChunks,
      true,
      (mb) => {
        buildRoadRibbonSegment(mb, field, rPts, rS, rTan, 0, iEnd, {
          isLod: true,
        });
        emitRoadCrossQuad(
          mb,
          [270.0, 945.0, 160.0],
          [282.0, 945.0, 160.0],
          [282.0, 1037.0, 160.0],
          [270.0, 1037.0, 160.0],
          1,
          0,
          0,
          18,
          ROAD_PRELIT,
          ROAD_PRELIT,
          0,
          [0, 0, 1],
        );
      },
    ),
  );

  return { tiles: builds, roadPath };
}

// ============================================================================
// Self-Verification & Shared File Merging Helpers
// ============================================================================
function pointInTri2D(
  px: number,
  py: number,
  a: Vec3,
  b: Vec3,
  c: Vec3,
): number | null {
  const v0x = c[0] - a[0],
    v0y = c[1] - a[1],
    v1x = b[0] - a[0],
    v1y = b[1] - a[1],
    v2x = px - a[0],
    v2y = py - a[1];
  const den = v0x * v1y - v1x * v0y;
  if (Math.abs(den) < 1e-8) return null;
  const u = (v2x * v1y - v1x * v2y) / den,
    v = (v0x * v2y - v2x * v0y) / den;
  if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4)
    return a[2] + u * (c[2] - a[2]) + v * (b[2] - a[2]);
  return null;
}

function verifySeamsAndGeometry(
  builds: TileBuild[],
  field: TerrainField,
  roadPath: { pts: Vec3[]; s: number[]; tangents: [number, number][] },
): void {
  const nonLodGnd = builds.filter((b) => !b.lod && !b.isRoad);
  const seamPairs: [string, string[]][] = [
    ["nshore_gnd01", ["nshore_gnd02"]],
    ["nshore_gnd02", ["nshore_gnd03"]],
    ["nshore_gnd03", ["nshore_gnd04"]],
    ["nshore_gnd04", ["nshore_gnd05"]],
    ["nshore_gnd05", ["nshore_gnd06"]],
    ["nshore_gnd06", ["nshore_gnd07"]],
    ["nshore_gnd07", ["nshore_gnd08c", "nshore_gnd08n"]],
    ["nshore_gnd08c", ["nshore_gnd09c"]],
    ["nshore_gnd08n", ["nshore_gnd09n"]],
    ["nshore_gnd09c", ["nshore_gnd10c"]],
    ["nshore_gnd09n", ["nshore_gnd10n"]],
  ];
  const byName = new Map(builds.map((b) => [b.name, b]));
  const worldVertsOf = (b: TileBuild): Vec3[] =>
    b.mesh.verts.map((v) => [
      v[0] + b.origin[0],
      v[1] + b.origin[1],
      v[2] + b.origin[2],
    ]);

  for (const [na, nbs] of seamPairs) {
    const wA = worldVertsOf(byName.get(na)!);
    const wB = nbs.flatMap((nb) => worldVertsOf(byName.get(nb)!));
    const maxXA = Math.max(...wA.map((p) => p[0]));
    for (const pa of wA.filter(
      (p) => Math.abs(p[0] - maxXA) < 0.05 && p[2] > 0,
    )) {
      let best = Infinity;
      for (const pb of wB) {
        const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
        if (d < best) best = d;
      }
      if (best > 0.02) {
        throw new Error(
          `Seam mismatch between ${na} and ${nbs.join("+")} near (${pa.map((n) => n.toFixed(2))}): dist=${best.toFixed(4)}m`,
        );
      }
    }
    for (const pb of wB.filter(
      (p) => Math.abs(p[0] - maxXA) < 0.05 && p[2] > 0,
    )) {
      let best = Infinity;
      for (const pa of wA) {
        const d = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
        if (d < best) best = d;
      }
      if (best > 0.02) {
        throw new Error(
          `Reverse seam mismatch between ${nbs.join("+")} and ${na} near (${pb.map((n) => n.toFixed(2))}): dist=${best.toFixed(4)}m`,
        );
      }
    }
  }

  for (const t of nonLodGnd) {
    for (const tri of t.mesh.tris) {
      if (tri.mat !== 0) continue;
      const va = t.mesh.verts[tri.a],
        vb = t.mesh.verts[tri.b],
        vc = t.mesh.verts[tri.c];
      const nz =
        (vb[0] - va[0]) * (vc[1] - va[1]) - (vb[1] - va[1]) * (vc[0] - va[0]);
      if (nz <= 0)
        throw new Error(`Inverted grass triangle in ${t.name}: nz=${nz}`);
    }
  }

  const grassWorldTris: [Vec3, Vec3, Vec3][] = [];
  for (const tile of nonLodGnd) {
    for (const tri of tile.mesh.tris) {
      if (tri.mat !== 0) continue;
      const w = (i: number): Vec3 => [
        tile.mesh.verts[i][0] + tile.origin[0],
        tile.mesh.verts[i][1] + tile.origin[1],
        tile.mesh.verts[i][2] + tile.origin[2],
      ];
      grassWorldTris.push([w(tri.a), w(tri.b), w(tri.c)]);
    }
  }
  for (let x = -170; x <= 838; x += 4) {
    for (let y = 694; y <= 1020; y += 4) {
      const lodZ = field.sampleLodGrass(x, y);
      if (lodZ === null) continue;
      let topGrassZ: number | null = null;
      for (const [a, b, c] of grassWorldTris) {
        const z = pointInTri2D(x, y, a, b, c);
        if (z !== null && (topGrassZ === null || z > topGrassZ)) topGrassZ = z;
      }
      if (topGrassZ !== null && lodZ > topGrassZ + 0.02) {
        throw new Error(
          `LODistancoast01 poke-through at (${x}, ${y}): tileZ=${topGrassZ.toFixed(2)} < lodZ=${lodZ.toFixed(2)}`,
        );
      }
    }
  }

  const roadChecks: Vec3[] = [...roadPath.pts];
  for (let y = 945; y <= 1037; y += 4) roadChecks.push([276.0, y, 160.0]);
  for (let y = 946; y <= 973; y += 4) roadChecks.push([287.0, y, 160.0]);
  for (const p of roadChecks) {
    let topGrassZ: number | null = null;
    for (const [a, b, c] of grassWorldTris) {
      const z = pointInTri2D(p[0], p[1], a, b, c);
      if (z !== null && (topGrassZ === null || z > topGrassZ)) topGrassZ = z;
    }
    if (topGrassZ === null)
      throw new Error(
        `Highway centerline (${p[0].toFixed(1)}, ${p[1].toFixed(1)}) lies outside grass terrain!`,
      );
    if (topGrassZ > p[2] - 0.12) {
      throw new Error(
        `Grass pokes too close/above road at (${p[0].toFixed(1)}, ${p[1].toFixed(1)}): grassZ=${topGrassZ.toFixed(2)} vs roadZ=${p[2].toFixed(2)}`,
      );
    }
  }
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
    if (!entriesToReplace.has(name))
      kept.push(existingBytes.subarray(p, p + total));
    p += total;
  }
  for (const entry of entriesToReplace.values()) kept.push(entry);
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
    if (additions.length === 0 && !changed) return `${hdr}${nl}${body}${nl}end`;
    if (additions.length > 0) changed = true;
    return `${hdr}${nl}${[...existingLines, ...additions].join(nl)}${nl}end`;
  });
  return { updated, changed };
}

function barrierPlacements(roadPath: {
  pts: Vec3[];
  tangents: [number, number][];
}): string[] {
  const lines: string[] = [];
  const addEndBlock = (idx: number, outwardSign: number) => {
    const p = roadPath.pts[idx],
      t = roadPath.tangents[idx];
    const nL: [number, number] = [-t[1], t[0]];
    const angle = Math.atan2(-t[1], t[0]);
    const qz = (-Math.sin(angle / 2)).toFixed(6),
      qw = Math.cos(angle / 2).toFixed(6);
    for (const d of [-4.6, -2.8, -1.0, 1.0, 2.8, 4.6]) {
      const bx = (p[0] + nL[0] * d - t[0] * outwardSign * 1.5).toFixed(2);
      const by = (p[1] + nL[1] * d - t[1] * outwardSign * 1.5).toFixed(2);
      lines.push(
        `1349, roadworkbarrier1, ${bx}, ${by}, ${(p[2] + 0.41).toFixed(3)}, 1, 1, 1, 0, 0, ${qz}, ${qw} ; wc_end_barrier`,
      );
    }
    for (const d of [-3.7, 0.0, 3.7]) {
      const cx = (p[0] + nL[0] * d - t[0] * outwardSign * 3.0).toFixed(2);
      const cy = (p[1] + nL[1] * d - t[1] * outwardSign * 3.0).toFixed(2);
      lines.push(
        `1360, trafficcone, ${cx}, ${cy}, ${(p[2] + 0.32).toFixed(3)}, 1, 1, 1, 0, 0, ${qz}, ${qw} ; wc_end_barrier`,
      );
    }
  };
  addEndBlock(0, -1);
  addEndBlock(roadPath.pts.length - 1, 1);
  return lines;
}

// ============================================================================
// Main Entrypoint
// ============================================================================
export async function buildNorthShoreside(repoDir: string): Promise<{
  patchedChunks: number;
  removedWalls: number;
  restoredFaces: number;
  tiles: number;
  totalTris: number;
  totalColFaces: number;
}> {
  const gta3Dir = readGta3Dir(repoDir);
  const imgReader = new Gta3ImgReader(gta3Dir);
  const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
  const modelsCollDir = join(repoDir, "data", "models", "coll");
  const landneDir = join(repoDir, "data", "maps", "landne");
  await ensureDir(modelsImgDir);
  await ensureDir(modelsCollDir);
  await ensureDir(landneDir);

  const landneColPath = join(landneDir, "LANDne.col");
  const baseLandneCol = (await fileExists(landneColPath))
    ? await Deno.readFile(landneColPath)
    : await Deno.readFile(
        join(gta3Dir, "data", "maps", "landne", "LANDne.col"),
      );
  const colRes = patchNorthLandneCol(imgReader, baseLandneCol);
  await Deno.writeFile(landneColPath, colRes.colBytes);

  const clif122 = parseDff(imgReader.read("clif12_2.dff"));
  const grassIdx = clif122.mats.findIndex(
    (m) => m.toLowerCase() === "grass_128hv",
  );
  const rockIdx = clif122.mats.findIndex(
    (m) => m.toLowerCase() === "cliffnew_128",
  );
  if (grassIdx < 0 || rockIdx < 0)
    throw new Error("Missing Grass_128HV or cliffnew_128 in clif12_2.dff");
  const terrainDonorMatChunks = [
    clif122.matChunks[grassIdx],
    clif122.matChunks[rockIdx],
  ];

  const rdDonor = parseDff(imgReader.read("rd_Road2C50.dff"));
  const findRdMat = (nm: string) => {
    const idx = rdDonor.mats.findIndex((m) => m.toLowerCase() === nm);
    if (idx < 0) throw new Error(`Missing ${nm} in rd_Road2C50.dff`);
    return rdDonor.matChunks[idx];
  };
  const roadDonorMatChunks = [
    findRdMat("road_yellowline256hv"),
    findRdMat("curb_64h"),
    findRdMat("pave04_128"),
    clif122.matChunks[grassIdx],
  ];

  const field = buildTerrainField(imgReader);
  const { tiles, roadPath } = generateAllTiles(
    field,
    terrainDonorMatChunks,
    roadDonorMatChunks,
  );
  verifySeamsAndGeometry(tiles, field, roadPath);

  let totalTris = 0,
    totalColFaces = 0;
  const colMap = new Map<string, Uint8Array>();
  for (const b of tiles) {
    await Deno.writeFile(join(modelsImgDir, `${b.name}.dff`), b.dff);
    colMap.set(b.name.toLowerCase(), b.col);
    totalTris += b.mesh.tris.length;
    if (!b.lod) totalColFaces += b.mesh.tris.length;
  }

  for (const [name, origin] of RIDGE_RELIGHT_CHUNKS) {
    const relit = relightRidgeDff(
      imgReader.read(`${name}.dff`),
      origin,
      field.prelitAt,
    );
    await Deno.writeFile(join(modelsImgDir, `${name}.dff`), relit);
  }

  await Deno.writeFile(
    join(modelsImgDir, "wchospital.dff"),
    imgReader.read("Hospital_ind.dff"),
  );
  await Deno.writeFile(
    join(modelsImgDir, "LODospital.dff"),
    imgReader.read("LODpital_ind.dff"),
  );
  const industSeCol = await Deno.readFile(
    join(gta3Dir, "data", "maps", "industse", "industSE.col"),
  );
  colMap.set(
    "wchospital",
    extractRenamedColEntry(industSeCol, "Hospital_ind", "wchospital", 3172),
  );
  colMap.set(
    "lodospital",
    encodeColEntry("LODospital", 3173, [], [], [], {
      min: [-1, -1, -1],
      max: [1, 1, 1],
      center: [0, 0, 0],
      radius: 2.0,
    }),
  );

  const genericColPath = join(modelsCollDir, "generic.col");
  const baseGenericCol = (await fileExists(genericColPath))
    ? await Deno.readFile(genericColPath)
    : await Deno.readFile(join(gta3Dir, "models", "coll", "generic.col"));
  const dvTmp = new DataView(
    baseGenericCol.buffer,
    baseGenericCol.byteOffset,
    baseGenericCol.byteLength,
  );
  const keptClean: Uint8Array[] = [];
  let cp = 0;
  while (cp + 8 <= baseGenericCol.length) {
    const sz = dvTmp.getUint32(cp + 4, true),
      total = 8 + sz;
    const nm = dec
      .decode(baseGenericCol.subarray(cp + 8, cp + 30))
      .replace(/\0.*/, "")
      .toLowerCase();
    if (nm !== "wc_hospital" && nm !== "lodwc_hosp")
      keptClean.push(baseGenericCol.subarray(cp, cp + total));
    cp += total;
  }
  await Deno.writeFile(
    genericColPath,
    mergeIntoGenericCol(concat(keptClean), colMap),
  );

  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  await ensureDir(dirname(idePath));
  const ideText = (await fileExists(idePath))
    ? await Deno.readTextFile(idePath)
    : await Deno.readTextFile(join(gta3Dir, "data", "maps", "generic.IDE"));
  const ideLines = MANAGED_OBJ_SPECS.map(
    (s) => `${s.id}, ${s.name}, ${s.txd}, 1, ${s.drawDist}, 0`,
  );
  const { updated: patchedIde, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    ideLines,
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) =>
      MANAGED_IDS.has(Number(ln.split(",")[0]?.trim())) ||
      MANAGED_NAMES.has(ln.split(",")[1]?.trim().toLowerCase() ?? ""),
  );
  if (ideChanged || !(await fileExists(idePath)))
    await Deno.writeTextFile(idePath, patchedIde);

  const iplPath = join(landneDir, "landne.ipl");
  const iplExisted = await fileExists(iplPath);
  const iplText = iplExisted
    ? await Deno.readTextFile(iplPath)
    : await Deno.readTextFile(
        join(gta3Dir, "data", "maps", "landne", "LANDne.ipl"),
      );
  const instLines = [
    ...tiles.map(
      (b) =>
        `${b.id}, ${b.name}, ${b.origin[0].toFixed(2)}, ${b.origin[1].toFixed(2)}, ${b.origin[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
    ),
    `3172, wchospital, ${HOSP_CENTER[0].toFixed(2)}, ${HOSP_CENTER[1].toFixed(2)}, ${HOSP_CENTER[2].toFixed(3)}, 1, 1, 1, 0, 0, 0, 1`,
    `3173, LODospital, ${HOSP_CENTER[0].toFixed(2)}, ${HOSP_CENTER[1].toFixed(2)}, ${HOSP_CENTER[2].toFixed(3)}, 1, 1, 1, 0, 0, 0, 1`,
    ...barrierPlacements(roadPath).map((l) =>
      l.replace(/ ; wc_end_barrier$/, ""),
    ),
  ];
  const { updated: patchedIpl, changed: iplChanged } = patchSectionLines(
    iplText,
    "inst",
    instLines,
    (ln) => {
      const p = ln.split(",").map((s) => s.trim());
      return `${p[0]}|${p[2]}|${p[3]}`;
    },
    (ln) => {
      const parts = ln.split(",").map((s) => s.trim());
      const id = Number(parts[0]),
        nm = parts[1]?.toLowerCase() ?? "";
      if (MANAGED_IDS.has(id) || MANAGED_NAMES.has(nm)) return true;
      if (id === 1349 || id === 1360) {
        const px = Number(parts[2]),
          py = Number(parts[3]);
        if (
          Math.hypot(px - -256, py - 680) < 12 ||
          Math.hypot(px - 600, py - 1224) < 12
        )
          return true;
      }
      return false;
    },
  );
  if (!iplExisted || iplChanged) await Deno.writeTextFile(iplPath, patchedIpl);

  return {
    patchedChunks: colRes.patchedChunks,
    removedWalls: colRes.removedWalls,
    restoredFaces: colRes.restoredFaces,
    tiles: tiles.length + 2,
    totalTris,
    totalColFaces,
  };
}

if (import.meta.main) {
  const res = await buildNorthShoreside(Deno.cwd());
  console.log(
    `Built northern Shoreside Vale & Westchester County: ` +
      `patched ${res.patchedChunks} LANDne chunks (removedWalls=${res.removedWalls}, restoredFaces=${res.restoredFaces}), ` +
      `generated/copied ${res.tiles} DFFs (${res.totalTris} custom tris, ${res.totalColFaces} COL faces).`,
  );
}
