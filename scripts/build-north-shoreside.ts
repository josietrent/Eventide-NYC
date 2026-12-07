/**
 * build-north-shoreside.ts
 *
 * Restores walkable collision and drivable upland terrain across northern
 * Shoreside Vale (Option A: X = -787.5..+239.0, Y <= ~918, keeping X > 239
 * free for the future Upstate Asylum):
 *
 * 1. Patches 9 northern ridge/mountain chunks in data/maps/landne/LANDne.col
 *    (preserving any prior clif1 patch from build-cliff-access.ts):
 *      clif12_2, clif12_23, landpart_mount1, landpart_mount22, landpart_mount3,
 *      landpart_mount4, landpart_mount44, mount5, mount6
 *    - Strips vertical invisible border curtains (colOnly faces with |upZ| < 0.25)
 *    - Appends missing close-range DFF ground/rock triangles with GTA III COL
 *      clockwise winding [a, c, b] and matched surface materials (2=Grass, 26=Rock).
 *
 * 2. Generates 6 seamless close-range ground tiles (nshore_gnd01..06, IDs 3153..3158,
 *    drawDist=299) + 1 valley horizon LOD shell (LODnshorgnd, ID 3159, drawDist=2000):
 *    - Stitched flush (0.00m seam) to landpart_mount44 (west) and
 *      landpart_mount4 -> mount3 -> mount22 -> mount1 -> clif12_2 -> clif12_23 (south).
 *    - Uses wide interior columns with X-monotone boundary zippers across the plateau
 *      (`nshore_gnd01..04`) plus a smooth grassy hillside pass ramp across `clif12_2`
 *      near `(-150.9, 785.4) -> (-130.6, 783.0)`.
 *    - Builds `nshore_gnd05..06` (`X = -42.16..+239.00`) by clipping `LODistancoast01`
 *      directly against the tile slabs and lifting cleanly (`>= +0.75m` interior),
 *      eliminating all cross-crease Z-fighting/poke-through, closed at the water edge
 *      by a solid `cliffnew_128` rock skirt plunging to `Z = -50.22m`.
 *
 * 3. Outputs:
 *    - data/maps/landne/LANDne.col
 *    - data/models/gta3.img/nshore_gnd01..06.dff + LODnshorgnd.dff
 *    - data/models/coll/generic.col
 *    - data/maps/generic.IDE
 *    - data/maps/landne/landne.ipl
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const enc = new TextEncoder();
const dec = new TextDecoder();

const TILE_SPECS = [
  { id: 3153, name: "nshore_gnd01", drawDist: 299, lod: false },
  { id: 3154, name: "nshore_gnd02", drawDist: 299, lod: false },
  { id: 3155, name: "nshore_gnd03", drawDist: 299, lod: false },
  { id: 3156, name: "nshore_gnd04", drawDist: 299, lod: false },
  { id: 3157, name: "nshore_gnd05", drawDist: 299, lod: false },
  { id: 3158, name: "nshore_gnd06", drawDist: 299, lod: false },
  { id: 3159, name: "LODnshorgnd", drawDist: 2000, lod: true },
] as const;

const MANAGED_IDS = new Set<number>(TILE_SPECS.map((s) => s.id));
const MANAGED_NAMES = new Set<string>(
  TILE_SPECS.map((s) => s.name.toLowerCase()),
);

const NORTH_CHUNK_ORIGINS: Record<string, [number, number, number]> = {
  clif12_2: [-193.55, 606.283, 135.131],
  clif12_23: [-84.1682, 577.346, 45.6098],
  landpart_mount1: [-346.622, 489.76, 127.682],
  landpart_mount22: [-498.668, 542.678, 168.451],
  landpart_mount3: [-657.887, 531.833, 156.883],
  landpart_mount4: [-836.183, 585.845, 111.907],
  landpart_mount44: [-857.095, 796.324, 69.3431],
  mount5: [-935.468, 919.214, 95.8364],
  mount6: [-1054.85, 1031.19, 58.6421],
};

const LOD_COAST_ORIGIN: [number, number, number] = [680.336, 890.643, 77.899];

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
  let cx = (minX + maxX) * 0.5;
  let cy = (minY + maxY) * 0.5;
  let cz = (minZ + maxZ) * 0.5;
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
  dv.setUint32(q, 0, true); // nSpheres
  dv.setUint32(q + 4, 0, true);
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
  let p = 0;
  let patchedChunks = 0;
  let removedWalls = 0;
  let restoredFaces = 0;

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
      const a = dff.verts[t.a];
      const b = dff.verts[t.b];
      const c = dff.verts[t.c];
      return [
        (a[0] + b[0] + c[0]) / 3,
        (a[1] + b[1] + c[1]) / 3,
        (a[2] + b[2] + c[2]) / 3,
      ] as Vec3;
    });

    const keptFaces = origFaces.filter((f) => {
      const va = origVerts[f.a];
      const vb = origVerts[f.b];
      const vc = origVerts[f.c];
      const cx = (va[0] + vb[0] + vc[0]) / 3;
      const cy = (va[1] + vb[1] + vc[1]) / 3;
      const cz = (va[2] + vb[2] + vc[2]) / 3;
      const matchesDff = dffCents.some(
        (dc) => Math.hypot(dc[0] - cx, dc[1] - cy, dc[2] - cz) < 1.5,
      );
      if (matchesDff) return true;

      const ux = vb[0] - va[0],
        uy = vb[1] - va[1],
        uz = vb[2] - va[2];
      const vx = vc[0] - va[0],
        vy = vc[1] - va[1],
        vz = vc[2] - va[2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      const absUpZ = Math.abs(nz / len);
      if (absUpZ < 0.25) {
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

    const finalFaces: ColMeshFace[] = keptFaces.map((f) => ({
      a: addVert(origVerts[f.a]),
      b: addVert(origVerts[f.b]),
      c: addVert(origVerts[f.c]),
      mat: f.mat,
      flag: f.flag,
    }));

    const keptCents = finalFaces.map((f) => {
      const a = finalVerts[f.a];
      const b = finalVerts[f.b];
      const c = finalVerts[f.c];
      return [
        (a[0] + b[0] + c[0]) / 3,
        (a[1] + b[1] + c[1]) / 3,
        (a[2] + b[2] + c[2]) / 3,
      ] as Vec3;
    });

    for (const dt of dff.tris) {
      const va = dff.verts[dt.a];
      const vb = dff.verts[dt.b];
      const vc = dff.verts[dt.c];
      const cx = (va[0] + vb[0] + vc[0]) / 3;
      const cy = (va[1] + vb[1] + vc[1]) / 3;
      const cz = (va[2] + vb[2] + vc[2]) / 3;
      if (
        keptCents.some(
          (kc) => Math.hypot(kc[0] - cx, kc[1] - cy, kc[2] - cz) < 1.5,
        )
      ) {
        continue;
      }
      const tex = (dff.mats[dt.mat] ?? "").toLowerCase();
      const colMat = tex.includes("cliff") && !tex.includes("grass") ? 26 : 2;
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
// Exact Rim Lookup, LODistancoast01 Clipping & Height Surface Definition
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

function distToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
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
  let best = Infinity;
  let bestZ = poly[0][2];
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1];
    const b = poly[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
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

function clipPolyAgainstXMin(poly: Vec3[], xMin: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a[0] >= xMin - 1e-5;
    const bIn = b[0] >= xMin - 1e-5;
    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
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
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a[0] <= xMax + 1e-5;
    const bIn = b[0] <= xMax + 1e-5;
    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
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
  lodNWStart: Vec3;
  lodNWPeak: Vec3;
  lodNEEnd: Vec3;
  clif12EastCorner: {
    pSW: Vec3;
    pS: Vec3;
    pSE: Vec3;
    pUW: Vec3;
    pUN: Vec3;
    pUE: Vec3;
  };
  northEdgeY(x: number): number;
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
    for (const v of parsed.verts) {
      worldPool.push([v[0] + org[0], v[1] + org[1], v[2] + org[2]]);
    }
  }

  const snapExact = (ax: number, ay: number, az: number): Vec3 => {
    let best = Infinity;
    let pick: Vec3 | null = null;
    for (const v of worldPool) {
      const d = Math.hypot(v[0] - ax, v[1] - ay, v[2] - az);
      if (d < best) {
        best = d;
        pick = v;
      }
    }
    if (!pick || best > 0.25) {
      throw new Error(
        `Rim vertex (${ax}, ${ay}, ${az}) failed exact vanilla lookup (best=${best.toFixed(3)})`,
      );
    }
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
    const a = lodDff.verts[t.a];
    const b = lodDff.verts[t.b];
    const c = lodDff.verts[t.c];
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

  const sampleLodGrass = (x: number, y: number): number | null => {
    for (const tri of lodGrassTris) {
      const [ax, ay, az] = tri.a;
      const [bx, by, bz] = tri.b;
      const [cx, cy, cz] = tri.c;
      const v0x = cx - ax,
        v0y = cy - ay;
      const v1x = bx - ax,
        v1y = by - ay;
      const v2x = x - ax,
        v2y = y - ay;
      const den = v0x * v1y - v1x * v0y;
      if (Math.abs(den) < 1e-8) continue;
      const u = (v2x * v1y - v1x * v2y) / den;
      const v = (v0x * v2y - v2x * v0y) / den;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
        return az + u * (cz - az) + v * (bz - az);
      }
    }
    return null;
  };

  const lodV80: Vec3 = [80.38, 781.21, 42.89];
  let best80 = Infinity;
  for (const t of lodGrassTris) {
    for (const p of [t.a, t.b, t.c]) {
      const d = Math.hypot(p[0] - 80.38, p[1] - 781.21);
      if (d < best80) {
        best80 = d;
        lodV80[0] = p[0];
        lodV80[1] = p[1];
        lodV80[2] = p[2] + 0.75;
      }
    }
  }
  const lodV288: Vec3 = [288.03, 757.89, 42.89];
  let best288 = Infinity;
  for (const t of lodGrassTris) {
    for (const p of [t.a, t.b, t.c]) {
      const d = Math.hypot(p[0] - 288.03, p[1] - 757.89);
      if (d < best288) {
        best288 = d;
        lodV288[0] = p[0];
        lodV288[1] = p[1];
        lodV288[2] = p[2];
      }
    }
  }
  const tCoast239 = (239.0 - lodV80[0]) / (lodV288[0] - lodV80[0]);
  const coastEnd239: Vec3 = [
    239.0,
    lerp(lodV80[1], lodV288[1], tCoast239),
    lerp(lodV80[2] - 0.75, lodV288[2], tCoast239) + 0.75,
  ];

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
    coastEnd239,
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
    if (x <= smoothSouthKnots[0][0]) {
      return [smoothSouthKnots[0][1], smoothSouthKnots[0][2]];
    }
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
    if (southRim[i][0] <= southRim[i - 1][0]) {
      throw new Error(
        `Non-monotonic X in southRim at i=${i}: ${southRim[i - 1][0]} -> ${southRim[i][0]}`,
      );
    }
  }

  const lodNWStart: Vec3 = [-167.45, 789.91, 159.92];
  const lodNWPeak: Vec3 = [31.51, 912.46, 169.41];
  const lodNEEnd: Vec3 = [239.17, 889.15, 160.4];
  for (const t of lodGrassTris) {
    for (const p of [t.a, t.b, t.c]) {
      if (Math.hypot(p[0] + 167.45, p[1] - 789.91) < 0.2) {
        lodNWStart[0] = p[0];
        lodNWStart[1] = p[1];
        lodNWStart[2] = p[2];
      }
      if (Math.hypot(p[0] - 31.51, p[1] - 912.46) < 0.2) {
        lodNWPeak[0] = p[0];
        lodNWPeak[1] = p[1];
        lodNWPeak[2] = p[2];
      }
      if (Math.hypot(p[0] - 239.17, p[1] - 889.15) < 0.2) {
        lodNEEnd[0] = p[0];
        lodNEEnd[1] = p[1];
        lodNEEnd[2] = p[2];
      }
    }
  }

  const northEdgeY = (x: number): number => {
    if (x <= -597.898) {
      const t = clamp(
        (x - westRim[westRim.length - 1][0]) /
          (-597.898 - westRim[westRim.length - 1][0]),
        0,
        1,
      );
      return lerp(westRim[westRim.length - 1][1], 915.0, t);
    }
    if (x <= -395.251) {
      const t = (x + 597.898) / (-395.251 + 597.898);
      return lerp(915.0, 914.0, t);
    }
    if (x <= -194.2) {
      const t = (x + 395.251) / (-194.2 + 395.251);
      return lerp(914.0, 913.0, t);
    }
    if (x <= lodNWPeak[0]) {
      const t = (x + 194.2) / (lodNWPeak[0] + 194.2);
      return lerp(913.0, lodNWPeak[1], t);
    }
    const t = clamp((x - lodNWPeak[0]) / (lodNEEnd[0] - lodNWPeak[0]), 0, 1);
    return lerp(lodNWPeak[1], lodNEEnd[1], t);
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

  const northTargetZ = (x: number): number => {
    const xW = westRim[westRim.length - 1][0];
    const zW = westRim[westRim.length - 1][2]; // 124.277m
    if (x <= lodNWPeak[0]) {
      const t = clamp((x - xW) / (lodNWPeak[0] - xW), 0, 1);
      const s = smoothstep(0, 1, t);
      return lerp(zW, lodNWPeak[2] + 0.75, s) - 3.5 * Math.sin(t * Math.PI);
    }
    const zLod = sampleLodGrass(x, northEdgeY(x));
    if (zLod !== null) return zLod + 0.75;
    const tLod = clamp((x - lodNWPeak[0]) / (lodNEEnd[0] - lodNWPeak[0]), 0, 1);
    return lerp(lodNWPeak[2], lodNEEnd[2], tLod) + 0.75;
  };

  const groundZ = (x: number, y: number, isLod = false): number => {
    const lodOffset = isLod ? -0.65 : 0.0;

    const lodZ = sampleLodGrass(x, y);
    if (lodZ !== null) {
      return lodZ + lodBias(x, y) + lodOffset;
    }

    const [yRef, zRef] = sampleSmoothSouth(x);
    const yN = northEdgeY(x);
    const zN = northTargetZ(x);
    const [xW, zW] = westRimXZ(y);

    const vSmooth = clamp((y - yRef) / Math.max(25.0, yN - yRef), 0, 1);
    const sV = smoothstep(0, 1, vSmooth);

    const nsZ =
      lerp(zRef, zN, sV) -
      2.5 * Math.sin(vSmooth * Math.PI) * smoothstep(0, 110, x - xW);

    const dWest = Math.max(0, x - xW);
    const wWest = 1 - smoothstep(0, 110, dWest);
    let z = lerp(nsZ, zW, wWest * 0.85);

    const edgeMask =
      Math.sin(vSmooth * Math.PI) *
      smoothstep(0, 35, dWest) *
      smoothstep(0, 35, Math.abs(lodNWPeak[0] - x) + 5);
    const dLodSeg = distToSegment2D(
      x,
      y,
      lodNWStart[0],
      lodNWStart[1],
      lodNWPeak[0],
      lodNWPeak[1],
    );
    const lodEdgeMask = smoothstep(0, 50, dLodSeg);
    const wave =
      2.0 * Math.sin(x / 58.0) * Math.cos(y / 52.0) +
      1.0 * Math.sin((x + y * 0.7) / 36.0);
    z += wave * edgeMask * lodEdgeMask;

    if (dLodSeg < 55) {
      const dx = lodNWPeak[0] - lodNWStart[0];
      const dy = lodNWPeak[1] - lodNWStart[1];
      const proj = clamp(
        ((x - lodNWStart[0]) * dx + (y - lodNWStart[1]) * dy) /
          (dx * dx + dy * dy),
        0,
        1,
      );
      const ex = lerp(lodNWStart[0], lodNWPeak[0], proj);
      const ey = lerp(lodNWStart[1], lodNWPeak[1], proj);
      const edgeLodZ =
        lerp(lodNWStart[2], lodNWPeak[2], proj) + lodBias(ex, ey);
      const wLod = 1 - smoothstep(0, 55, dLodSeg);
      z = lerp(z, edgeLodZ, wLod * smoothstep(0, 18, Math.max(0, y - yRef)));
    }

    const closest = closestOnPolyline2D(x, y, valleyRimPoly);
    const wRim = 1 - smoothstep(0, 82, closest.dist);
    z = lerp(z, closest.z, wRim);

    return z + lodOffset;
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
    const clifDist = distToSegment2D(x, y, -184, 755, -123, 749);
    const clifShadow = lerp(0x46, base + wave, smoothstep(0, 42, clifDist));
    const v = clamp(Math.round(clifShadow), 0x30, 0xaa);
    return (0xff << 24) | (v << 16) | (v << 8) | v;
  };

  return {
    westRim,
    southRim,
    lodGrassTris,
    lodNWStart,
    lodNWPeak,
    lodNEEnd,
    clif12EastCorner,
    northEdgeY,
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
// Mesh & RenderWare 3.3 Clump Serializer (2-material Terrain DFF)
// ============================================================================
interface MeshData {
  verts: Vec3[];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
}

function createMeshBuilder(origin: Vec3, field: TerrainField, isLod = false) {
  const verts: Vec3[] = [];
  const uvs: [number, number][] = [];
  const prelit: number[] = [];
  const tris: { a: number; b: number; c: number; mat: number }[] = [];
  const vMap = new Map<string, number>();

  const addVert = (
    wx: number,
    wy: number,
    wz: number,
    isCliff = false,
  ): number => {
    const key = `${Math.round(wx * 1000)}|${Math.round(wy * 1000)}|${Math.round(wz * 1000)}|${isCliff ? 1 : 0}`;
    const existing = vMap.get(key);
    if (existing !== undefined) return existing;
    const idx = verts.length;
    verts.push([wx - origin[0], wy - origin[1], wz - origin[2]]);
    uvs.push(isCliff ? [wx / 16.0, -wz / 16.0] : [wx / 16.0, wy / 16.0]);
    prelit.push(field.prelitAt(wx, wy, wz, isCliff));
    vMap.set(key, idx);
    return idx;
  };

  const addUpTri = (p0: Vec3, p1: Vec3, p2: Vec3, mat = 0) => {
    const ux = p1[0] - p0[0],
      uy = p1[1] - p0[1];
    const vx = p2[0] - p0[0],
      vy = p2[1] - p0[1];
    const crossZ = ux * vy - uy * vx;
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
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-4) return;
    const dot = nx * hint[0] + ny * hint[1] + nz * hint[2];
    const [a, b, c] = dot >= 0 ? [p0, p1, p2] : [p0, p2, p1];
    tris.push({
      a: addVert(a[0], a[1], a[2], isCliff),
      b: addVert(b[0], b[1], b[2], isCliff),
      c: addVert(c[0], c[1], c[2], isCliff),
      mat,
    });
  };

  const pt = (x: number, y: number): Vec3 => [x, y, field.groundZ(x, y, isLod)];

  return {
    mesh: { verts, uvs, prelit, tris } as MeshData,
    addUpTri,
    addOrientedTri,
    pt,
  };
}

function serializeTerrainDff(
  mesh: MeshData,
  frameName: string,
  donorMatChunks: Uint8Array[],
): { dff: Uint8Array; radius: number } {
  const nV = mesh.verts.length;
  const nT = mesh.tris.length;
  const flags = 0x0001002c;

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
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
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let rad = 0;
  for (const [x, y, z] of mesh.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > rad) rad = r;
  }

  const geomStructSize = 28 + nV * 4 + nV * 8 + nT * 8 + 24 + nV * 12;
  const geomStruct = new Uint8Array(geomStructSize);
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

  const usedMatMap = new Map<number, number>();
  const usedChunks: Uint8Array[] = [];
  const splits = new Map<number, number[]>();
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
    for (let i = 0; i < mesh.tris.length; i++) {
      gdv.setUint16(
        triStart + i * 8 + 4,
        usedMatMap.get(mesh.tris[i].mat)!,
        true,
      );
    }
  }

  const matListStruct = new Uint8Array(4 + usedChunks.length * 4);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, usedChunks.length, true);
  for (let i = 0; i < usedChunks.length; i++) {
    mldv.setInt32(4 + i * 4, -1, true);
  }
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
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode(frameName)));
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
  return { dff, radius: rad };
}

// ============================================================================
// Clean Grid Mesher, Boundary Zipper & Exact LODistancoast01 Slab Clipper
// ============================================================================
interface TileBuild {
  id: number;
  name: string;
  drawDist: number;
  lod: boolean;
  origin: Vec3;
  dff: Uint8Array;
  col: Uint8Array;
  mesh: MeshData;
}

const Y_FRACS = [0.0, 0.1, 0.22, 0.35, 0.5, 0.667, 0.833, 1.0];

function boundaryColYs(x: number, field: TerrainField): number[] {
  const [yS] = field.southRimYZ(x);
  const yN = field.northEdgeY(x);
  return Y_FRACS.map((f) => lerp(yS, yN, f));
}

function buildValleyTileGrid(
  mb: ReturnType<typeof createMeshBuilder>,
  rimSlice: Vec3[],
  gridXs: number[],
  field: TerrainField,
  row1ClearanceFn: (x: number) => number = () => 22.0,
  rightEdgeColYsOverride?: number[],
) {
  const cols: Vec3[][] = gridXs.map((x, idx) => {
    const isLeft = idx === 0;
    const isRight = idx === gridXs.length - 1;
    if (isRight && rightEdgeColYsOverride) {
      return rightEdgeColYsOverride.map((y, j) =>
        j === 0 ? rimSlice[rimSlice.length - 1] : mb.pt(x, y),
      );
    }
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
    const [yLocalRim] = field.southRimYZ(x);
    const yN = field.northEdgeY(x);
    const yRow1 = Math.min(
      yN - 22,
      Math.max(ys[1], yLocalRim + row1ClearanceFn(x)),
    );
    const pts: Vec3[] = [mb.pt(x, yLocalRim)];
    for (let j = 1; j < Y_FRACS.length; j++) {
      const f = (Y_FRACS[j] - Y_FRACS[1]) / (1.0 - Y_FRACS[1]);
      pts.push(mb.pt(x, lerp(yRow1, yN, f)));
    }
    return pts;
  });

  // Connect adjacent columns cleanly, supporting differing row counts on the rightmost seam if provided
  for (let c = 0; c < cols.length - 1; c++) {
    const leftUpper = cols[c].slice(1);
    const rightUpper = cols[c + 1].slice(1);
    if (leftUpper.length === rightUpper.length) {
      for (let j = 0; j < leftUpper.length - 1; j++) {
        mb.addUpTri(leftUpper[j], rightUpper[j], rightUpper[j + 1], 0);
        mb.addUpTri(leftUpper[j], rightUpper[j + 1], leftUpper[j + 1], 0);
      }
    } else {
      // Zipper differing Y counts on the final column boundary
      let li = 0;
      let ri = 0;
      while (li < leftUpper.length - 1 || ri < rightUpper.length - 1) {
        if (li === leftUpper.length - 1) {
          mb.addUpTri(leftUpper[li], rightUpper[ri], rightUpper[ri + 1], 0);
          ri++;
        } else if (ri === rightUpper.length - 1) {
          mb.addUpTri(leftUpper[li], rightUpper[ri], leftUpper[li + 1], 0);
          li++;
        } else {
          const fl = li / (leftUpper.length - 1);
          const fr = ri / (rightUpper.length - 1);
          if (fl <= fr) {
            mb.addUpTri(leftUpper[li], rightUpper[ri], leftUpper[li + 1], 0);
            li++;
          } else {
            mb.addUpTri(leftUpper[li], rightUpper[ri], rightUpper[ri + 1], 0);
            ri++;
          }
        }
      }
    }
  }

  // X-monotone zipper between rimSlice[0..M] and row1Pts[0..K]
  const row1Pts = cols.map((col) => col[1]);
  let bi = 0;
  let ti = 0;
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

function collectClippedLodPolys(
  field: TerrainField,
  x0: number,
  x1: number,
): Vec3[][] {
  const polys: Vec3[][] = [];
  for (const t of field.lodGrassTris) {
    let poly: Vec3[] = [t.a, t.b, t.c];
    poly = clipPolyAgainstXMin(poly, x0);
    if (poly.length < 3) continue;
    poly = clipPolyAgainstXMax(poly, x1);
    if (poly.length < 3) continue;

    // Dedupe near-identical adjacent polygon vertices
    const clean: Vec3[] = [];
    for (const v of poly) {
      const prev = clean[clean.length - 1];
      if (!prev || Math.hypot(v[0] - prev[0], v[1] - prev[1]) > 1e-3) {
        clean.push([v[0], v[1], v[2] + field.lodBias(v[0], v[1])]);
      }
    }
    if (
      clean.length >= 3 &&
      Math.hypot(
        clean[0][0] - clean[clean.length - 1][0],
        clean[0][1] - clean[clean.length - 1][1],
      ) < 1e-3
    ) {
      clean.pop();
    }
    if (clean.length >= 3) polys.push(clean);
  }
  return polys;
}

function generateAllTiles(
  field: TerrainField,
  donorMatChunks: Uint8Array[],
): TileBuild[] {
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

  const i754 = idxOf(-754.8);
  const i597 = idxOf(-597.9);
  const i395 = idxOf(-395.3);
  const i194 = idxOf(-194.2);
  const i42 = idxOf(-42.2);
  const i80 = idxOf(80.4);
  const i239 = idxOf(239.0);

  const makeTile = (
    spec: (typeof TILE_SPECS)[number],
    origin: Vec3,
    buildFn: (mb: ReturnType<typeof createMeshBuilder>) => void,
  ): TileBuild => {
    const mb = createMeshBuilder(origin, field, spec.lod);
    buildFn(mb);
    const { dff, radius } = serializeTerrainDff(
      mb.mesh,
      spec.name,
      donorMatChunks,
    );
    if (!spec.lod && radius > 280) {
      throw new Error(
        `${spec.name} bounding sphere radius ${radius.toFixed(1)}m exceeds safe drawDist=299`,
      );
    }
    let col: Uint8Array;
    if (spec.lod) {
      col = encodeColEntry(spec.name, spec.id, [], [], [], {
        min: [-1, -1, -1],
        max: [1, 1, 1],
        center: [0, 0, 0],
        radius: 2.0,
      });
    } else {
      const colFaces: ColMeshFace[] = mb.mesh.tris.map((t) => ({
        a: t.a,
        b: t.c,
        c: t.b,
        mat: t.mat === 1 ? 26 : 2,
        flag: 0,
      }));
      col = encodeColEntry(spec.name, spec.id, [], mb.mesh.verts, colFaces);
    }
    return {
      id: spec.id,
      name: spec.name,
      drawDist: spec.drawDist,
      lod: spec.lod,
      origin,
      dff,
      col,
      mesh: mb.mesh,
    };
  };

  const x42 = rim[i42][0];
  const x80 = rim[i80][0];
  const x239 = rim[i239][0];
  const polys5 = collectClippedLodPolys(field, x42, x80);
  const polys6 = collectClippedLodPolys(field, x80, x239);

  // Exact sorted Y coordinates on X = -42.16 seam (from rim bottom up to northEdgeY)
  const seam42YsSet = new Set<number>([rim[i42][1], field.northEdgeY(x42)]);
  for (const poly of polys5) {
    for (const v of poly) {
      if (Math.abs(v[0] - x42) < 0.02) seam42YsSet.add(v[1]);
    }
  }
  const seam42Ys = [...seam42YsSet].sort((a, b) => a - b);
  const seam42Dedup: number[] = [];
  for (const y of seam42Ys) {
    if (
      seam42Dedup.length === 0 ||
      y - seam42Dedup[seam42Dedup.length - 1] > 0.05
    ) {
      seam42Dedup.push(y);
    }
  }

  const builds: TileBuild[] = [];

  // Tile 1: nshore_gnd01 (X = -787.54..-597.90, exact mount44 west + mount4/3 south)
  builds.push(
    makeTile(TILE_SPECS[0], [-692.0, 778.0, 140.0], (mb) => {
      const wRim = field.westRim;
      const x0 = rim[i754][0];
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
    }),
  );

  // Tile 2: nshore_gnd02 (X = -597.90 .. -395.25)
  builds.push(
    makeTile(TILE_SPECS[1], [-496.0, 766.0, 150.0], (mb) => {
      buildValleyTileGrid(
        mb,
        rim.slice(i597, i395 + 1),
        [rim[i597][0], -527.01, -466.58, rim[i395][0]],
        field,
      );
    }),
  );

  // Tile 3: nshore_gnd03 (X = -395.25 .. -194.20)
  builds.push(
    makeTile(TILE_SPECS[2], [-295.0, 765.0, 155.0], (mb) => {
      buildValleyTileGrid(
        mb,
        rim.slice(i395, i194 + 1),
        [
          rim[i395][0],
          -362.0,
          -329.38,
          -296.0,
          -263.9,
          -236.0,
          -214.0,
          rim[i194][0],
        ],
        field,
      );
    }),
  );

  // Tile 4: nshore_gnd04 (X = -194.20 .. -42.16)
  // Includes smooth grassy hillside drive-up ramp across clif12_2 east corner!
  builds.push(
    makeTile(TILE_SPECS[3], [-118.0, 804.0, 130.0], (mb) => {
      buildValleyTileGrid(
        mb,
        rim.slice(i194, i42 + 1),
        [rim[i194][0], -172.0, -151.93, -130.57, -113.5, -92.41, -72.0, x42],
        field,
        (x) => (x < -140 ? 28.0 : x < -120 ? 18.0 : 12.0),
        seam42Dedup,
      );

      const { pSW, pS, pSE, pUW, pUN, pUE } = field.clif12EastCorner;
      const mW: Vec3 = [-161.0, 720.0, 151.0];
      const mE: Vec3 = [-138.0, 740.0, 146.5];
      mb.addUpTri(pSW, pS, mW, 0);
      mb.addUpTri(pS, mE, mW, 0);
      mb.addUpTri(pS, pSE, mE, 0);
      mb.addUpTri(pSW, mW, pUW, 0);
      mb.addUpTri(mW, mE, pUN, 0);
      mb.addUpTri(mW, pUN, pUW, 0);
      mb.addUpTri(mE, pUE, pUN, 0);
      mb.addUpTri(mE, pSE, pUE, 0);
    }),
  );

  // Tile 5: nshore_gnd05 (X = -42.16 .. +80.38)
  // Built directly from clipped LODistancoast01 polygons + upper NW plateau fill
  builds.push(
    makeTile(TILE_SPECS[4], [19.0, 803.0, 100.0], (mb) => {
      for (const poly of polys5) {
        for (let k = 1; k < poly.length - 1; k++) {
          mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        }
      }

      // Upper NW corner above LODistancoast01 crease (-42.16, lodNorthY) -> (31.51, 912.46)
      const lodTop42 = seam42Dedup[seam42Dedup.length - 2];
      const pBL = mb.pt(x42, lodTop42);
      const pTL = mb.pt(x42, field.northEdgeY(x42));
      const pPeak = mb.pt(field.lodNWPeak[0], field.lodNWPeak[1]);
      mb.addUpTri(pBL, pPeak, pTL, 0);

      // Coastal rock cliff skirt (cliffnew_128, mat=1 -> COL surf=26) down to Z=-50.22m below water
      const toeL: Vec3 = [3.31, 702.95, -50.22];
      const toeR: Vec3 = [80.38, 731.4, -50.22];
      const seaHint: Vec3 = [0.4, -0.9, 0.3];
      mb.addOrientedTri(rim[i42], toeL, toeR, seaHint, 1, true);
      mb.addOrientedTri(rim[i42], toeR, rim[i80], seaHint, 1, true);
    }),
  );

  // Tile 6: nshore_gnd06 (X = +80.38 .. +239.00, Option A Eastern Boundary)
  // Built directly from clipped LODistancoast01 polygons -> zero LOD poke-through!
  builds.push(
    makeTile(TILE_SPECS[5], [160.0, 825.0, 100.0], (mb) => {
      for (const poly of polys6) {
        for (let k = 1; k < poly.length - 1; k++) {
          mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
        }
      }

      // Coastal rock cliff skirt along (80.38, 781.21) -> (239.00, 763.39) down below water
      const toeL: Vec3 = [80.38, 731.4, -50.22];
      const toeM: Vec3 = [135.81, 751.86, -50.22];
      const toeR: Vec3 = [239.0, 740.28, -50.22];
      const seaHint: Vec3 = [0.2, -0.95, 0.3];
      mb.addOrientedTri(rim[i80], toeL, toeM, seaHint, 1, true);
      mb.addOrientedTri(rim[i80], toeM, rim[i239], seaHint, 1, true);
      mb.addOrientedTri(rim[i239], toeM, toeR, seaHint, 1, true);
    }),
  );

  // LODnshorgnd (ID 3159, drawDist=2000): Low-detail valley shell behind mountains
  builds.push(
    makeTile(TILE_SPECS[6], [-395.0, 770.0, 145.0], (mb) => {
      const lodXs = [
        rim[0][0],
        -754.812,
        -689.357,
        -597.898,
        -496.5,
        -395.251,
        -295.0,
        -194.2,
        -135.0,
        -60.0,
        31.509,
      ];
      const lodFracs = [0.0, 0.25, 0.5, 0.75, 1.0];
      const lodSouthY = (x: number): number => {
        if (x <= -167.45) return field.southRimYZ(x)[0];
        const t = clamp((x + 167.45) / (31.51 + 167.45), 0, 1);
        return lerp(789.91, 912.46, t);
      };
      for (let c = 0; c < lodXs.length - 1; c++) {
        const x0 = lodXs[c],
          x1 = lodXs[c + 1];
        const ys0 = lodSouthY(x0),
          yn0 = field.northEdgeY(x0);
        const ys1 = lodSouthY(x1),
          yn1 = field.northEdgeY(x1);
        for (let r = 0; r < lodFracs.length - 1; r++) {
          const p0 = mb.pt(x0, lerp(ys0, yn0, lodFracs[r]));
          const p1 = mb.pt(x1, lerp(ys1, yn1, lodFracs[r]));
          const p2 = mb.pt(x1, lerp(ys1, yn1, lodFracs[r + 1]));
          const p3 = mb.pt(x0, lerp(ys0, yn0, lodFracs[r + 1]));
          mb.addUpTri(p0, p1, p2, 0);
          mb.addUpTri(p0, p2, p3, 0);
        }
      }
    }),
  );

  return builds;
}

// ============================================================================
// Self-Verification & Shared File Merging Helpers
// ============================================================================
function verifySeamsAndGeometry(builds: TileBuild[]): void {
  const nonLod = builds.filter((b) => !b.lod);
  for (let i = 0; i < nonLod.length - 1; i++) {
    const a = nonLod[i];
    const b = nonLod[i + 1];
    const wA = a.mesh.verts.map((v) => [
      v[0] + a.origin[0],
      v[1] + a.origin[1],
      v[2] + a.origin[2],
    ]);
    const wB = b.mesh.verts.map((v) => [
      v[0] + b.origin[0],
      v[1] + b.origin[1],
      v[2] + b.origin[2],
    ]);
    const maxXA = Math.max(...wA.map((p) => p[0]));
    const borderA = wA.filter((p) => Math.abs(p[0] - maxXA) < 0.05 && p[2] > 0);
    for (const pa of borderA) {
      let best = Infinity;
      for (const pb of wB) {
        const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
        if (d < best) best = d;
      }
      if (best > 0.01) {
        throw new Error(
          `Seam mismatch between ${a.name} and ${b.name} near (${pa.map((n) => n.toFixed(2))}): dist=${best.toFixed(4)}m`,
        );
      }
    }
  }
  for (const t of builds) {
    for (const tri of t.mesh.tris) {
      if (tri.mat !== 0) continue;
      const va = t.mesh.verts[tri.a];
      const vb = t.mesh.verts[tri.b];
      const vc = t.mesh.verts[tri.c];
      const nz =
        (vb[0] - va[0]) * (vc[1] - va[1]) - (vb[1] - va[1]) * (vc[0] - va[0]);
      if (nz <= 0) {
        throw new Error(`Inverted grass triangle in ${t.name}: nz=${nz}`);
      }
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
    if (!entriesToReplace.has(name)) {
      kept.push(existingBytes.subarray(p, p + total));
    }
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
    if (additions.length === 0 && !changed) {
      return `${hdr}${nl}${body}${nl}end`;
    }
    if (additions.length > 0) changed = true;
    return `${hdr}${nl}${[...existingLines, ...additions].join(nl)}${nl}end`;
  });
  return { updated, changed };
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

  // 1. Patch northern ridge chunks inside data/maps/landne/LANDne.col
  const landneColPath = join(landneDir, "LANDne.col");
  const baseLandneCol = (await fileExists(landneColPath))
    ? await Deno.readFile(landneColPath)
    : await Deno.readFile(
        join(gta3Dir, "data", "maps", "landne", "LANDne.col"),
      );
  const colRes = patchNorthLandneCol(imgReader, baseLandneCol);
  await Deno.writeFile(landneColPath, colRes.colBytes);

  // 2. Clone Grass_128HV and cliffnew_128 Material chunks from vanilla clif12_2.dff
  const clif122 = parseDff(imgReader.read("clif12_2.dff"));
  const grassIdx = clif122.mats.findIndex(
    (m) => m.toLowerCase() === "grass_128hv",
  );
  const rockIdx = clif122.mats.findIndex(
    (m) => m.toLowerCase() === "cliffnew_128",
  );
  if (grassIdx < 0 || rockIdx < 0) {
    throw new Error("Missing Grass_128HV or cliffnew_128 in clif12_2.dff");
  }
  const donorMatChunks = [
    clif122.matChunks[grassIdx],
    clif122.matChunks[rockIdx],
  ];

  // 3. Build all 6 ground tiles + LODnshorgnd and verify seams/normals
  const field = buildTerrainField(imgReader);
  const builds = generateAllTiles(field, donorMatChunks);
  verifySeamsAndGeometry(builds);

  let totalTris = 0;
  let totalColFaces = 0;
  const colMap = new Map<string, Uint8Array>();
  for (const b of builds) {
    await Deno.writeFile(join(modelsImgDir, `${b.name}.dff`), b.dff);
    colMap.set(b.name.toLowerCase(), b.col);
    totalTris += b.mesh.tris.length;
    if (!b.lod) totalColFaces += b.mesh.tris.length;
  }

  // 4. Merge tile COL entries into data/models/coll/generic.col
  const genericColPath = join(modelsCollDir, "generic.col");
  const baseGenericCol = (await fileExists(genericColPath))
    ? await Deno.readFile(genericColPath)
    : await Deno.readFile(join(gta3Dir, "models", "coll", "generic.col"));
  const updatedGenericCol = mergeIntoGenericCol(baseGenericCol, colMap);
  await Deno.writeFile(genericColPath, updatedGenericCol);

  // 5. Register IDs 3153..3159 in data/maps/generic.IDE (txdName = "generic")
  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  await ensureDir(dirname(idePath));
  const ideText = (await fileExists(idePath))
    ? await Deno.readTextFile(idePath)
    : await Deno.readTextFile(join(gta3Dir, "data", "maps", "generic.IDE"));
  const ideLines = builds.map(
    (b) => `${b.id}, ${b.name}, generic, 1, ${b.drawDist}, 0`,
  );
  const { updated: patchedIde, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    ideLines,
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) => {
      const id = Number(ln.split(",")[0]?.trim());
      const nm = ln.split(",")[1]?.trim().toLowerCase() ?? "";
      return MANAGED_IDS.has(id) || MANAGED_NAMES.has(nm);
    },
  );
  if (ideChanged || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  // 6. Place instances in data/maps/landne/landne.ipl
  const iplPath = join(landneDir, "landne.ipl");
  const iplExisted = await fileExists(iplPath);
  const iplText = iplExisted
    ? await Deno.readTextFile(iplPath)
    : await Deno.readTextFile(
        join(gta3Dir, "data", "maps", "landne", "LANDne.ipl"),
      );
  const instLines = builds.map(
    (b) =>
      `${b.id}, ${b.name}, ${b.origin[0].toFixed(2)}, ${b.origin[1].toFixed(2)}, ${b.origin[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
  );
  const { updated: patchedIpl, changed: iplChanged } = patchSectionLines(
    iplText,
    "inst",
    instLines,
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) => {
      const id = Number(ln.split(",")[0]?.trim());
      const nm = ln.split(",")[1]?.trim().toLowerCase() ?? "";
      return MANAGED_IDS.has(id) || MANAGED_NAMES.has(nm);
    },
  );
  if (!iplExisted || iplChanged) {
    await Deno.writeTextFile(iplPath, patchedIpl);
  }

  return {
    patchedChunks: colRes.patchedChunks,
    removedWalls: colRes.removedWalls,
    restoredFaces: colRes.restoredFaces,
    tiles: builds.length,
    totalTris,
    totalColFaces,
  };
}

if (import.meta.main) {
  const res = await buildNorthShoreside(Deno.cwd());
  console.log(
    `Built northern Shoreside Vale terrain (Option A): ` +
      `patched ${res.patchedChunks} LANDne chunks (removedWalls=${res.removedWalls}, restoredFaces=${res.restoredFaces}), ` +
      `generated ${res.tiles} DFFs (${res.totalTris} tris, ${res.totalColFaces} COL faces).`,
  );
}
