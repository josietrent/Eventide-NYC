/**
 * gen-portland-buildings.ts
 *
 * Extracts real building and retaining-wall AABBs across Portland from
 * docs/map_references/portland/*.{ipl,col.jsonl} + generic.col into
 * plugins/Radio/PortlandBuildings.hpp for per-ray diffraction shadowing.
 */

import { join } from "jsr:@std/path@1";

const REPO = "C:/Users/josie/Documents/GTA Modding/GTA III/Eventide III";
const GTA3 = "C:/Users/josie/Documents/GTA Modding/GTA III";

interface ColData {
  name: string;
  min: [number, number, number];
  max: [number, number, number];
  boxes: { min: [number, number, number]; max: [number, number, number] }[];
  verts: [number, number, number][];
  faces: [number, number, number, number, number][];
}

function parseGenericCol(bytes: Uint8Array): Map<string, ColData> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const map = new Map<string, ColData>();
  let off = 0;
  while (off + 8 <= bytes.length) {
    const fourcc = dec.decode(bytes.subarray(off, off + 4));
    if (fourcc !== "COLL") break;
    const size = dv.getUint32(off + 4, true);
    const body = off + 8;
    const rawName = bytes.subarray(body, body + 22);
    const nul = rawName.indexOf(0);
    const name = dec.decode(nul >= 0 ? rawName.subarray(0, nul) : rawName).trim();
    const bOff = body + 24;
    const min: [number, number, number] = [
      dv.getFloat32(bOff + 16, true),
      dv.getFloat32(bOff + 20, true),
      dv.getFloat32(bOff + 24, true),
    ];
    const max: [number, number, number] = [
      dv.getFloat32(bOff + 28, true),
      dv.getFloat32(bOff + 32, true),
      dv.getFloat32(bOff + 36, true),
    ];
    let p = bOff + 40;
    const nSph = dv.getUint32(p, true);
    p += 4 + nSph * 20;
    p += 4; // numUnknown
    const nBox = dv.getUint32(p, true);
    p += 4;
    const boxes: ColData["boxes"] = [];
    for (let i = 0; i < nBox; i++) {
      boxes.push({
        min: [dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true)],
        max: [dv.getFloat32(p + 12, true), dv.getFloat32(p + 16, true), dv.getFloat32(p + 20, true)],
      });
      p += 28;
    }
    map.set(name.toLowerCase(), { name, min, max, boxes, verts: [], faces: [] });
    off = body + size;
  }
  return map;
}

function loadSharedCols(): Map<string, ColData> {
  const merged = new Map<string, ColData>();
  const paths = [
    join(GTA3, "models", "coll", "generic.col"),
    join(REPO, "data", "models", "coll", "generic.col"),
    join(GTA3, "models", "coll", "indust.col"),
    join(REPO, "data", "models", "coll", "indust.col"),
  ];
  for (const p of paths) {
    try {
      const m = parseGenericCol(Deno.readFileSync(p));
      for (const [k, v] of m) merged.set(k, v);
    } catch {
      // try next
    }
  }
  return merged;
}

interface OutBox {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
}

const genericCols = loadSharedCols();
const packs = ["INDUSTNE", "INDUSTNW", "INDUSTSE", "INDUSTSW"];
const outBoxes: OutBox[] = [];

const SKIP_RE =
  /^(LOD|rail|road|rd_|treepatch|veg_|street|traffic|bill|sign|tele|bin|lamp|bollard|fence|hydrant|post|cone|bench|barrel|crate|garbage|dump|bush)|shad|water|tunnel|bridge/i;

for (const pack of packs) {
  const ipl = await Deno.readTextFile(join(REPO, "docs", "map_references", "portland", `${pack}.ipl`));
  const cols = new Map<string, ColData>(genericCols);
  const colLines = (
    await Deno.readTextFile(join(REPO, "docs", "map_references", "portland", `${pack}.col.jsonl`))
  )
    .trim()
    .split("\n");
  for (const l of colLines) {
    const o = JSON.parse(l) as ColData;
    cols.set(o.name.toLowerCase(), o);
  }

  for (const l of ipl.split(/\r?\n/)) {
    const a = l.split(",").map((s) => s.trim());
    if (a.length < 12 || isNaN(Number(a[0]))) continue;
    const name = a[1];
    if (SKIP_RE.test(name)) continue;
    const c = cols.get(name.toLowerCase());
    if (!c) continue;

    const x = Number(a[2]);
    const y = Number(a[3]);
    const z = Number(a[4]);
    const qz = Number(a[10]);
    const qw = Number(a[11]);
    const yaw = Math.atan2(2 * qw * qz, 1 - 2 * qz * qz);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const ca = Math.abs(cosY);
    const sa = Math.abs(sinY);

    const pushLocalBox = (mn: [number, number, number], mx: [number, number, number], minH: number) => {
      const h = mx[2] - mn[2];
      const w = mx[0] - mn[0];
      const d = mx[1] - mn[1];
      if (h < minH || Math.max(w, d) < 3.5) return;
      const cx = x + 0.5 * (mn[0] + mx[0]) * cosY - 0.5 * (mn[1] + mx[1]) * sinY;
      const cy = y + 0.5 * (mn[0] + mx[0]) * sinY + 0.5 * (mn[1] + mx[1]) * cosY;
      const hw = 0.5 * (w * ca + d * sa);
      const hd = 0.5 * (w * sa + d * ca);
      outBoxes.push({
        x1: Math.round((cx - hw) * 100) / 100,
        x2: Math.round((cx + hw) * 100) / 100,
        y1: Math.round((cy - hd) * 100) / 100,
        y2: Math.round((cy + hd) * 100) / 100,
        z1: Math.round((z + mn[2]) * 100) / 100,
        z2: Math.round((z + mx[2]) * 100) / 100,
      });
    };

    if (/^ind_land|diortpass|ground|dock/i.test(name)) {
      for (const b of c.boxes) {
        pushLocalBox(b.min, b.max, 4.0);
      }
      // Extract steep retaining-wall segments from face geometry (e.g. diortpass)
      if (c.faces.length > 0 && c.verts.length > 0) {
        const wallGrid = new Map<string, OutBox>();
        for (const f of c.faces) {
          const v0 = c.verts[f[0]];
          const v1 = c.verts[f[1]];
          const v2 = c.verts[f[2]];
          if (!v0 || !v1 || !v2) continue;
          const ax = v1[0] - v0[0], ay = v1[1] - v0[1], az = v1[2] - v0[2];
          const bx = v2[0] - v0[0], by = v2[1] - v0[1], bz = v2[2] - v0[2];
          const nx = ay * bz - az * by;
          const ny = az * bx - ax * bz;
          const nz = ax * by - ay * bx;
          const nLen = Math.hypot(nx, ny, nz);
          if (nLen < 1e-4) continue;
          if (Math.abs(nz / nLen) > 0.35) continue; // only near-vertical walls
          const zMin = Math.min(v0[2], v1[2], v2[2]);
          const zMax = Math.max(v0[2], v1[2], v2[2]);
          if (zMax - zMin < 3.5) continue;
          const mx = (v0[0] + v1[0] + v2[0]) / 3;
          const my = (v0[1] + v1[1] + v2[1]) / 3;
          const key = `${Math.round(mx / 16)},${Math.round(my / 16)}`;
          const xMin = Math.min(v0[0], v1[0], v2[0]);
          const xMax = Math.max(v0[0], v1[0], v2[0]);
          const yMin = Math.min(v0[1], v1[1], v2[1]);
          const yMax = Math.max(v0[1], v1[1], v2[1]);
          const cur = wallGrid.get(key);
          if (!cur) {
            wallGrid.set(key, { x1: xMin, x2: xMax, y1: yMin, y2: yMax, z1: zMin, z2: zMax });
          } else {
            cur.x1 = Math.min(cur.x1, xMin);
            cur.x2 = Math.max(cur.x2, xMax);
            cur.y1 = Math.min(cur.y1, yMin);
            cur.y2 = Math.max(cur.y2, yMax);
            cur.z1 = Math.min(cur.z1, zMin);
            cur.z2 = Math.max(cur.z2, zMax);
          }
        }
        for (const wb of wallGrid.values()) {
          if (wb.z2 - wb.z1 >= 4.0) {
            pushLocalBox([wb.x1, wb.y1, wb.z1], [wb.x2, wb.y2, wb.z2], 4.0);
          }
        }
      }
    } else {
      pushLocalBox(c.min, c.max, 5.5);
    }
  }
}

const fmtF = (v: number) => `${v.toFixed(2)}f`;
const hpp = [
  "#pragma once",
  "// Auto-generated from docs/map_references/portland + generic.col + indust.col",
  "// Do not edit by hand; run: deno run --allow-read --allow-write scripts/gen-portland-buildings.ts",
  "",
  "struct PortlandBuildingBox {",
  "  float x1, x2, y1, y2, z1, z2;",
  "};",
  "",
  "static constexpr PortlandBuildingBox kPortlandBuildings[] = {",
  ...outBoxes.map((b) => `    {${fmtF(b.x1)}, ${fmtF(b.x2)}, ${fmtF(b.y1)}, ${fmtF(b.y2)}, ${fmtF(b.z1)}, ${fmtF(b.z2)}},`),
  "};",
  "",
].join("\n");

const outPath = join(REPO, "plugins", "Radio", "PortlandBuildings.hpp");
await Deno.writeTextFile(outPath, hpp);
console.log(`Generated ${outPath} with ${outBoxes.length} building/wall boxes.`);
for (const pt of [
  [1154.84, -107.49, 7.47],
  [974.41, -127.55, 4.87],
  [1061.84, -530.61, 14.6],
]) {
  const hits = outBoxes.filter(
    (b) => pt[0] >= b.x1 - 15 && pt[0] <= b.x2 + 15 && pt[1] >= b.y1 - 15 && pt[1] <= b.y2 + 15 && b.z2 > pt[2] + 1.5,
  );
  console.log(`Near (${pt.join(", ")}): ${hits.length} boxes`, hits.slice(0, 4));
}
