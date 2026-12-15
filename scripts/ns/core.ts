/**
 * ns/core.ts — shared constants, binary helpers, gta3.img reader and DFF
 * parser for build-north-shoreside.ts. See that file for the overview.
 */

import { join } from "@std/path";

export type Vec3 = [number, number, number];

export const RW_VER = 0x0800ffff;
export const enc = new TextEncoder();
export const dec = new TextDecoder();

export const HOSP_CENTER: Vec3 = [316.0, 958.0, 154.266]; // portico floor = 154.266 + 5.734 = 160.000
export const HOSP_RESTART: [number, number, number, number] = [
  300.07, // 316.0 - 15.93
  952.33, // 958.0 - 5.674
  161.05, // 154.266 + 6.784 (+1.05m above 160.00m floor)
  260.0,
];

export interface ObjSpec {
  id: number;
  name: string;
  txd: string;
  drawDist: number;
  lod: boolean;
}

const gndSpec = (id: number, name: string): ObjSpec => ({
  id,
  name,
  txd: "generic",
  drawDist: 299,
  lod: false,
});

export const MANAGED_OBJ_SPECS: ObjSpec[] = [
  gndSpec(3153, "nshore_gnd01"),
  gndSpec(3154, "nshore_gnd02"),
  gndSpec(3155, "nshore_gnd03"),
  gndSpec(3156, "nshore_gnd04"),
  gndSpec(3157, "nshore_gnd05"),
  gndSpec(3158, "nshore_gnd06"),
  { id: 3159, name: "LODnshorgnd", txd: "generic", drawDist: 2000, lod: true },
  gndSpec(3160, "nshore_gnd07"),
  gndSpec(3161, "nshore_gnd08c"),
  gndSpec(3162, "nshore_gnd08n"),
  gndSpec(3163, "nshore_gnd09c"),
  gndSpec(3164, "nshore_gnd09n"),
  gndSpec(3165, "nshore_gnd10c"),
  gndSpec(3166, "nshore_gnd10n"),
  gndSpec(3167, "nshore_rd01"),
  gndSpec(3168, "nshore_rd02"),
  gndSpec(3169, "nshore_rd03"),
  gndSpec(3170, "nshore_rd04"),
  { id: 3171, name: "LODnshorrd", txd: "generic", drawDist: 2000, lod: true },
  { id: 3172, name: "wchospital", txd: "hospital2", drawDist: 299, lod: false },
  { id: 3173, name: "LODospital", txd: "indust1", drawDist: 1000, lod: true },
  { id: 3177, name: "nshore_app01", txd: "generic", drawDist: 299, lod: false },
  { id: 3178, name: "nshore_plug", txd: "generic", drawDist: 150, lod: false },
  { id: 3180, name: "nshore_pylon", txd: "generic", drawDist: 299, lod: false },
  { id: 3181, name: "nshore_lines", txd: "generic", drawDist: 299, lod: false },
  { id: 3190, name: "nshore_linesb", txd: "generic", drawDist: 299, lod: false },
  { id: 3191, name: "nshore_linesc", txd: "generic", drawDist: 299, lod: false },
  { id: 3192, name: "nshore_linesd", txd: "generic", drawDist: 299, lod: false },
  { id: 3182, name: "nshore_sign18", txd: "nshoresigns", drawDist: 200, lod: false },
  { id: 3183, name: "nshore_signasy", txd: "nshoresigns", drawDist: 200, lod: false },
  { id: 3184, name: "nshore_dirt", txd: "generic", drawDist: 299, lod: false },
  { id: 3193, name: "nshore_asylum", txd: "generic", drawDist: 299, lod: false },
  { id: 3198, name: "nshore_signnw", txd: "nshoresigns", drawDist: 200, lod: false },
  { id: 3199, name: "nshore_signne", txd: "nshoresigns", drawDist: 200, lod: false },
  { id: 3200, name: "nshore_stubnw", txd: "generic", drawDist: 299, lod: false },
  { id: 3201, name: "nshore_stubne", txd: "generic", drawDist: 299, lod: false },
  { id: 3202, name: "nshore_beach1", txd: "generic", drawDist: 299, lod: false },
  { id: 3203, name: "nshore_beach2", txd: "generic", drawDist: 299, lod: false },
  { id: 3204, name: "nshore_beach3", txd: "generic", drawDist: 299, lod: false },
  { id: 3205, name: "nshore_dirt2", txd: "generic", drawDist: 299, lod: false },
  { id: 3206, name: "nshore_gnd03n", txd: "generic", drawDist: 299, lod: false },
  { id: 3207, name: "nshore_beach1n", txd: "generic", drawDist: 299, lod: false },
  { id: 3208, name: "nshore_dirt3", txd: "generic", drawDist: 299, lod: false },
];

/** First id available for generated route tiles (3174..3250 reserved). */
export const ROUTE_ID_BASE = 3174;
export const ROUTE_ID_MAX = 3250;

export const SPEC_BY_NAME = new Map<string, ObjSpec>(
  MANAGED_OBJ_SPECS.map((s) => [s.name, s]),
);
export const MANAGED_IDS = new Set<number>(MANAGED_OBJ_SPECS.map((s) => s.id));
export const MANAGED_NAMES = new Set<string>(
  MANAGED_OBJ_SPECS.map((s) => s.name.toLowerCase()),
);
MANAGED_NAMES.add("wc_hospital");
MANAGED_NAMES.add("lodwc_hosp");
// Reserved id range: any stale object using an id in it is stripped from the IPL.
for (let id = ROUTE_ID_BASE; id <= ROUTE_ID_MAX; id++) MANAGED_IDS.add(id);
// Preserve speedsign25/40/50/70 (3194..3197), owned by build-speed-signs.ts
for (const id of [3194, 3195, 3196, 3197]) MANAGED_IDS.delete(id);

/** Registers a generated tile (route tiles get ids from ROUTE_ID_BASE up). */
export function registerSpec(spec: ObjSpec): void {
  if (spec.id > ROUTE_ID_MAX) throw new Error(`id ${spec.id} out of range`);
  MANAGED_OBJ_SPECS.push(spec);
  SPEC_BY_NAME.set(spec.name, spec);
  MANAGED_NAMES.add(spec.name.toLowerCase());
}

export const NORTH_CHUNK_ORIGINS: Record<string, [number, number, number]> = {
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

export const RIDGE_RELIGHT_CHUNKS: [string, Vec3][] = [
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

export const LOD_COAST_ORIGIN: [number, number, number] = [
  680.336, 890.643, 77.899,
];

// ============================================================================
// Binary & File Helpers
// ============================================================================
export function u32(val: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val >>> 0, true);
  return b;
}

export function f32s(vals: number[]): Uint8Array {
  const b = new Uint8Array(vals.length * 4);
  const dv = new DataView(b.buffer);
  for (let i = 0; i < vals.length; i++) dv.setFloat32(i * 4, vals[i], true);
  return b;
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function rwChunk(
  type: number,
  payload: Uint8Array,
  ver = RW_VER,
): Uint8Array {
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, ver >>> 0, true);
  return concat([hdr, payload]);
}

export function readGta3Dir(repoDir: string): string {
  const envText = Deno.readTextFileSync(join(repoDir, ".env"));
  const m = envText.match(/^GTA3=(.+)$/m);
  if (!m) throw new Error("GTA3 missing from .env");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

export async function fileExists(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isFile;
  } catch {
    return false;
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class Gta3ImgReader {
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

  has(name: string): boolean {
    return this.entries.has(name.toLowerCase());
  }
}

export interface ParsedDff {
  verts: Vec3[];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
  mats: string[];
  matChunks: Uint8Array[];
}

export function parseDff(buf: Uint8Array): ParsedDff {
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
      const uvs: [number, number][] = [];
      const prelit: number[] = [];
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
          if (flags & 0x08) {
            for (let i = 0; i < nVert; i++)
              prelit.push(dv.getUint32(q + i * 4, true));
            q += nVert * 4;
          }
          // rpGEOMETRYTEXTURED2 (0x80) stores 2 UV sets (16B/vert); rpGEOMETRYTEXTURED (0x04) stores 1 UV set (8B/vert)
          if (flags & 0x80) {
            for (let i = 0; i < nVert; i++) {
              uvs.push([
                dv.getFloat32(q + i * 8, true),
                dv.getFloat32(q + i * 8 + 4, true),
              ]);
            }
            q += nVert * 16;
          } else if (flags & 0x04) {
            for (let i = 0; i < nVert; i++) {
              uvs.push([
                dv.getFloat32(q + i * 8, true),
                dv.getFloat32(q + i * 8 + 4, true),
              ]);
            }
            q += nVert * 8;
          }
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
      return { verts, uvs, prelit, tris, mats, matChunks };
    }
    p += 12 + s;
  }
  throw new Error("GeometryList missing in DFF");
}
