/**
 * tools/viz_col.ts
 *
 * Parses `ind_land131` from `data/maps/INDUSTNE/INDUSTNE.col` and
 * `data/models/gta3.img/ind_land131.dff`, prints diagnostic info around the
 * reported stuck position, and generates a self-contained interactive 3D
 * WebGL/Canvas visualizer at `tools/lighthouse_col_viz.html`.
 */

import { join } from "@std/path";

const ORIG_131: [number, number, number] = [1638.39, -361.21, 9.21061];
const STUCK_POS: [number, number, number] = [1630.78, -345.53, 12.61];
const dec = new TextDecoder();

interface ColData {
  name: string;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  boxes: { min: [number, number, number]; max: [number, number, number] }[];
  verts: [number, number, number][];
  faces: { a: number; b: number; c: number; mat: number }[];
}

function parseColEntry(colBytes: Uint8Array, targetName: string): ColData {
  const dv = new DataView(colBytes.buffer, colBytes.byteOffset, colBytes.byteLength);
  let off = 0;
  while (off + 8 <= colBytes.length) {
    const fourcc = dec.decode(colBytes.subarray(off, off + 4));
    if (fourcc !== "COLL") break;
    const sz = dv.getUint32(off + 4, true);
    const name = dec.decode(colBytes.subarray(off + 8, off + 30)).split("\0")[0];
    if (name.toLowerCase() === targetName.toLowerCase()) {
      let p = off + 8 + 24;
      // bounds: radius(4), center(12), min(12), max(12)
      const min: [number, number, number] = [
        dv.getFloat32(p + 16, true),
        dv.getFloat32(p + 20, true),
        dv.getFloat32(p + 24, true),
      ];
      const max: [number, number, number] = [
        dv.getFloat32(p + 28, true),
        dv.getFloat32(p + 32, true),
        dv.getFloat32(p + 36, true),
      ];
      p += 40;
      const ns = dv.getUint32(p, true); p += 4 + ns * 20;
      const nl = dv.getUint32(p, true); p += 4 + nl * 24;
      const nb = dv.getUint32(p, true); p += 4;
      const boxes: ColData["boxes"] = [];
      for (let i = 0; i < nb; i++) {
        boxes.push({
          min: [dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true)],
          max: [dv.getFloat32(p + 12, true), dv.getFloat32(p + 16, true), dv.getFloat32(p + 20, true)],
        });
        p += 28;
      }
      const nv = dv.getUint32(p, true); p += 4;
      const verts: [number, number, number][] = [];
      for (let i = 0; i < nv; i++) {
        verts.push([
          dv.getFloat32(p, true) + ORIG_131[0],
          dv.getFloat32(p + 4, true) + ORIG_131[1],
          dv.getFloat32(p + 8, true) + ORIG_131[2],
        ]);
        p += 12;
      }
      const nf = dv.getUint32(p, true); p += 4;
      const faces: ColData["faces"] = [];
      for (let i = 0; i < nf; i++) {
        faces.push({
          a: dv.getUint32(p, true),
          b: dv.getUint32(p + 4, true),
          c: dv.getUint32(p + 8, true),
          mat: colBytes[p + 12],
        });
        p += 16;
      }
      return { name, bounds: { min, max }, boxes, verts, faces };
    }
    off += 8 + sz;
  }
  throw new Error(`${targetName} not found in COL`);
}

function parseDffMesh(dffBytes: Uint8Array): {
  verts: [number, number, number][];
  tris: [number, number, number, number][];
} {
  const dv = new DataView(dffBytes.buffer, dffBytes.byteOffset, dffBytes.byteLength);
  const readHdr = (off: number) => ({
    type: dv.getUint32(off, true),
    size: dv.getUint32(off + 4, true),
    start: off + 12,
    end: off + 12 + dv.getUint32(off + 4, true),
  });
  const children = (s: number, e: number) => {
    const out = [];
    let o = s;
    while (o + 12 <= e) {
      const c = readHdr(o);
      if (c.end > e) break;
      out.push(c);
      o = c.end;
    }
    return out;
  };
  const clump = readHdr(0);
  const geomList = children(clump.start, clump.end).find((c) => c.type === 0x1a)!;
  const geom = children(geomList.start, geomList.end).find((c) => c.type === 0x0f)!;
  const gStruct = children(geom.start, geom.end).find((c) => c.type === 0x01)!;

  let p = gStruct.start;
  const flags = dv.getUint32(p, true); p += 4;
  const numTris = dv.getUint32(p, true); p += 4;
  const numVerts = dv.getUint32(p, true); p += 4;
  p += 4; // numMorphTargets
  p += 12; // surfaceProps (ambient, specular, diffuse)
  const hasColors = (flags & 0x08) !== 0;
  const hasUv = (flags & 0x04) !== 0;
  const hasUv2 = (flags & 0x80) !== 0;
  if (hasColors) p += numVerts * 4;
  if (hasUv) p += numVerts * 8;
  if (hasUv2) p += numVerts * 8;

  const tris: [number, number, number, number][] = [];
  for (let i = 0; i < numTris; i++) {
    const v2 = dv.getUint16(p, true);
    const v1 = dv.getUint16(p + 2, true);
    const mat = dv.getUint16(p + 4, true);
    const v3 = dv.getUint16(p + 6, true);
    tris.push([v1, v2, v3, mat]);
    p += 8;
  }
  p += 16; // bounding sphere
  p += 8; // hasVerts, hasNorms
  const verts: [number, number, number][] = [];
  for (let i = 0; i < numVerts; i++) {
    verts.push([
      dv.getFloat32(p, true) + ORIG_131[0],
      dv.getFloat32(p + 4, true) + ORIG_131[1],
      dv.getFloat32(p + 8, true) + ORIG_131[2],
    ]);
    p += 12;
  }
  return { verts, tris };
}

function triNormal(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
): [number, number, number] {
  // GTA III COL triangles are CW when viewed from outside, so (b-a)x(c-a) points inward; negate for outward normal
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = -(uy * vz - uz * vy);
  const ny = -(uz * vx - ux * vz);
  const nz = -(ux * vy - uy * vx);
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

const repoDir = Deno.cwd();
const repoCol = await Deno.readFile(join(repoDir, "data", "maps", "INDUSTNE", "INDUSTNE.col"));
const colData = parseColEntry(repoCol, "ind_land131");
const dffBytes = await Deno.readFile(join(repoDir, "data", "models", "gta3.img", "ind_land131.dff"));
const dffData = parseDffMesh(dffBytes);

console.log(`ind_land131 COL: ${colData.verts.length} verts, ${colData.faces.length} faces, ${colData.boxes.length} boxes`);
for (let i = 0; i < colData.boxes.length; i++) {
  const b = colData.boxes[i];
  console.log(
    `  box ${i}: X[${(b.min[0] + ORIG_131[0]).toFixed(2)}..${(b.max[0] + ORIG_131[0]).toFixed(2)}] ` +
    `Y[${(b.min[1] + ORIG_131[1]).toFixed(2)}..${(b.max[1] + ORIG_131[1]).toFixed(2)}] ` +
    `Z[${(b.min[2] + ORIG_131[2]).toFixed(2)}..${(b.max[2] + ORIG_131[2]).toFixed(2)}]`,
  );
}
console.log(`ind_land131 DFF: ${dffData.verts.length} verts, ${dffData.tris.length} tris`);
console.log(`\nCOL faces whose bbox is within 5m of stuck pos (${STUCK_POS.join(", ")}):`);

for (let i = 0; i < colData.faces.length; i++) {
  const f = colData.faces[i];
  const a = colData.verts[f.a], b = colData.verts[f.b], c = colData.verts[f.c];
  const minX = Math.min(a[0], b[0], c[0]), maxX = Math.max(a[0], b[0], c[0]);
  const minY = Math.min(a[1], b[1], c[1]), maxY = Math.max(a[1], b[1], c[1]);
  const minZ = Math.min(a[2], b[2], c[2]), maxZ = Math.max(a[2], b[2], c[2]);
  if (
    maxX >= STUCK_POS[0] - 5 && minX <= STUCK_POS[0] + 5 &&
    maxY >= STUCK_POS[1] - 5 && minY <= STUCK_POS[1] + 5 &&
    maxZ >= 8 && minZ <= 20
  ) {
    const n = triNormal(a, b, c);
    console.log(
      `  face ${String(i).padStart(3)} | X[${minX.toFixed(1)}..${maxX.toFixed(1)}] Y[${minY.toFixed(1)}..${maxY.toFixed(1)}] Z[${minZ.toFixed(1)}..${maxZ.toFixed(1)}] | n=(${n[0].toFixed(2)}, ${n[1].toFixed(2)}, ${n[2].toFixed(2)}) | mat=${f.mat}`,
    );
    if (i < 38) {
      console.log(`           v0=(${a.map(v=>v.toFixed(2)).join(", ")}) v1=(${b.map(v=>v.toFixed(2)).join(", ")}) v2=(${c.map(v=>v.toFixed(2)).join(", ")})`);
    }
  }
}

const payload = {
  stuckPos: STUCK_POS,
  origin: ORIG_131,
  col: colData,
  dff: dffData,
};

// Check all vanilla faces (before index 30, i.e., original faces) that stick above the path
function pointInTri2D(px: number, py: number, a: number[], b: number[], c: number[]) {
  const d1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
  const d2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
  const d3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
  const hasNeg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const hasPos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(hasNeg && hasPos);
}

function triZAt(px: number, py: number, a: number[], b: number[], c: number[]): number | null {
  if (!pointInTri2D(px, py, a, b, c)) return null;
  const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(det) < 1e-6) return null;
  const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det;
  const l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det;
  const l3 = 1 - l1 - l2;
  return l1 * a[2] + l2 * b[2] + l3 * c[2];
}

console.log("\nChecking COL faces above stuckPos or path:");
for (let i = 0; i < 31; i++) {
  const f = colData.faces[i];
  const a = colData.verts[f.a], b = colData.verts[f.b], c = colData.verts[f.c];
  const zAtStuck = triZAt(STUCK_POS[0], STUCK_POS[1], a, b, c);
  if (zAtStuck !== null) {
    console.log(`  AT STUCK POS: face ${i} has Z=${zAtStuck.toFixed(2)} (player feet ~11.57)`);
  }
}

// Sample the Catmull-Rom path and check all vanilla faces 0..30 for protrusions above pathZ
const CTRL_PTS: [number, number, number][] = [
  [1623.0, -347.0, 11.85],
  [1632.0, -346.5, 11.50],
  [1642.5, -347.5, 10.20],
  [1653.0, -350.0, 8.60],
  [1663.5, -354.5, 7.00],
  [1674.0, -360.0, 5.40],
  [1686.0, -366.0, 3.80],
  [1686.5, -372.5, 2.20],
  [1682.5, -378.5, 0.70],
  [1675.5, -383.5, -0.35],
];
function catmullRom(p0: number[], p1: number[], p2: number[], p3: number[], t: number): [number, number, number] {
  const t2 = t * t, t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])];
}
const blockers = new Map<number, { count: number; maxExcess: number; firstT: number }>();
for (let s = 0; s <= 56; s++) {
  const u = (s / 56) * (CTRL_PTS.length - 1);
  const seg = Math.min(CTRL_PTS.length - 2, Math.floor(u));
  const t = u - seg;
  const p0 = CTRL_PTS[Math.max(0, seg - 1)];
  const p1 = CTRL_PTS[seg];
  const p2 = CTRL_PTS[seg + 1];
  const p3 = CTRL_PTS[Math.min(CTRL_PTS.length - 1, seg + 2)];
  const pt = catmullRom(p0, p1, p2, p3, t);
  const ptNext = catmullRom(p0, p1, p2, p3, Math.min(1, t + 0.01));
  const tx = ptNext[0] - pt[0], ty = ptNext[1] - pt[1];
  const len = Math.hypot(tx, ty) || 1;
  const nx = -ty / len, ny = tx / len;
  for (const w of [-1.8, -0.9, 0, 0.9, 1.8]) {
    const px = pt[0] + nx * w, py = pt[1] + ny * w;
    for (let i = 0; i < 31; i++) {
      const f = colData.faces[i];
      const z = triZAt(px, py, colData.verts[f.a], colData.verts[f.b], colData.verts[f.c]);
      if (z !== null && z > pt[2] + 0.15) {
        const cur = blockers.get(i) ?? { count: 0, maxExcess: 0, firstT: s };
        cur.count++;
        cur.maxExcess = Math.max(cur.maxExcess, z - pt[2]);
        blockers.set(i, cur);
      }
    }
  }
}
console.log("\nVanilla faces protruding >0.15m above path:");
for (const [idx, info] of blockers) {
  const f = colData.faces[idx];
  const a = colData.verts[f.a], b = colData.verts[f.b], c = colData.verts[f.c];
  console.log(
    `  face ${idx}: hits=${info.count}, maxExcess=+${info.maxExcess.toFixed(2)}m (first at ${info.firstT}/56) ` +
    `Z=[${Math.min(a[2],b[2],c[2]).toFixed(1)}..${Math.max(a[2],b[2],c[2]).toFixed(1)}]`,
  );
}

// Also check if any vanilla DFF tris (before the appended path tris) protrude >0.15m above path
const dffBlockers = new Set<number>();
for (let s = 0; s <= 56; s++) {
  const u = (s / 56) * (CTRL_PTS.length - 1);
  const seg = Math.min(CTRL_PTS.length - 2, Math.floor(u));
  const t = u - seg;
  const p0 = CTRL_PTS[Math.max(0, seg - 1)];
  const p1 = CTRL_PTS[seg];
  const p2 = CTRL_PTS[seg + 1];
  const p3 = CTRL_PTS[Math.min(CTRL_PTS.length - 1, seg + 2)];
  const pt = catmullRom(p0, p1, p2, p3, t);
  const ptNext = catmullRom(p0, p1, p2, p3, Math.min(1, t + 0.01));
  const tx = ptNext[0] - pt[0], ty = ptNext[1] - pt[1];
  const len = Math.hypot(tx, ty) || 1;
  const nx = -ty / len, ny = tx / len;
  for (const w of [-1.5, 0, 1.5]) {
    const px = pt[0] + nx * w, py = pt[1] + ny * w;
    // Only check original DFF tris (excluding last 4*28=112? Actually check all with matId != 0 or z > pt[2]+0.2)
    for (let i = 0; i < dffData.tris.length - 28 * 8; i++) {
      const tr = dffData.tris[i];
      const z = triZAt(px, py, dffData.verts[tr[0]], dffData.verts[tr[1]], dffData.verts[tr[2]]);
      if (z !== null && z > pt[2] + 0.2) dffBlockers.add(i);
    }
  }
}
console.log(`Vanilla DFF tris protruding >0.2m above path: ${dffBlockers.size}`);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ind_land131 Collision & Mesh Visualizer</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #11161f; color: #e6edf3; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
  canvas { display: block; width: 100vw; height: 100vh; cursor: grab; }
  canvas:active { cursor: grabbing; }
  #hud {
    position: fixed; top: 12px; left: 12px; z-index: 10;
    background: rgba(17, 22, 31, 0.88); border: 1px solid #30363d; border-radius: 8px;
    padding: 12px 14px; font-size: 13px; max-width: 340px; backdrop-filter: blur(6px);
  }
  #hud h1 { font-size: 14px; margin-bottom: 8px; color: #58a6ff; }
  .row { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
  .row label { cursor: pointer; user-select: none; }
  .btn {
    background: #21262d; color: #e6edf3; border: 1px solid #30363d; border-radius: 5px;
    padding: 4px 8px; cursor: pointer; font-size: 12px; margin-top: 6px; margin-right: 4px;
  }
  .btn:hover { background: #30363d; }
  #info {
    position: fixed; bottom: 12px; left: 12px; z-index: 10;
    background: rgba(17, 22, 31, 0.88); border: 1px solid #30363d; border-radius: 8px;
    padding: 10px 12px; font-size: 12px; font-family: ui-monospace, monospace;
    max-width: 560px; white-space: pre-wrap;
  }
  .legend { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; font-size: 11px; color: #8b949e; }
  .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: middle; }
</style>
</head>
<body>
<div id="hud">
  <h1>ind_land131 Collision Visualizer</h1>
  <div class="row"><input type="checkbox" id="showDff" checked /><label for="showDff">Visual Mesh (DFF wireframe)</label></div>
  <div class="row"><input type="checkbox" id="showCol" checked /><label for="showCol">Collision Faces (COL)</label></div>
  <div class="row"><input type="checkbox" id="showColWire" checked /><label for="showColWire">COL Wireframe + Face IDs</label></div>
  <div class="row"><input type="checkbox" id="showNormals" /><label for="showNormals">COL Face Normals</label></div>
  <div class="row"><input type="checkbox" id="showBoxes" checked /><label for="showBoxes">COL Boxes</label></div>
  <div class="row"><input type="checkbox" id="onlyNear" /><label for="onlyNear">Only within 25m of stuck pos</label></div>
  <div>
    <button class="btn" id="focusStuck">Focus Stuck Pos</button>
    <button class="btn" id="topView">Top View</button>
    <button class="btn" id="resetView">Full Island</button>
  </div>
  <div class="legend">
    <span><i class="swatch" style="background:#3fb950"></i>Floor (nz &gt; 0.5)</span>
    <span><i class="swatch" style="background:#f85149"></i>Wall/Steep</span>
    <span><i class="swatch" style="background:#d29922"></i>Downward (nz &lt; -0.1)</span>
    <span><i class="swatch" style="background:#ff00ff"></i>Stuck Pos</span>
  </div>
</div>
<div id="info">Drag: orbit | Right-drag/Shift-drag: pan | Wheel: zoom | Click face: inspect</div>
<canvas id="c"></canvas>
<script>
const DATA = ${JSON.stringify(payload)};

const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
const info = document.getElementById("info");

let width = 0, height = 0, dpr = 1;
function resize() {
  dpr = window.devicePixelRatio || 1;
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
}
window.addEventListener("resize", resize);
resize();

let target = [...DATA.stuckPos];
let yaw = 0.65;
let pitch = 0.45;
let dist = 35;
let selectedFace = -1;

const ui = {
  showDff: document.getElementById("showDff"),
  showCol: document.getElementById("showCol"),
  showColWire: document.getElementById("showColWire"),
  showNormals: document.getElementById("showNormals"),
  showBoxes: document.getElementById("showBoxes"),
  onlyNear: document.getElementById("onlyNear"),
};
Object.values(ui).forEach(el => el.addEventListener("change", draw));

document.getElementById("focusStuck").onclick = () => {
  target = [...DATA.stuckPos]; dist = 28; yaw = 0.65; pitch = 0.45; draw();
};
document.getElementById("topView").onclick = () => {
  target = [...DATA.stuckPos]; dist = 40; yaw = 0; pitch = 1.55; draw();
};
document.getElementById("resetView").onclick = () => {
  target = [...DATA.origin]; dist = 95; yaw = 0.65; pitch = 0.45; draw();
};

let dragging = false, panning = false, lx = 0, ly = 0, moved = 0;
canvas.addEventListener("contextmenu", e => e.preventDefault());
canvas.addEventListener("mousedown", e => {
  dragging = true;
  panning = e.button === 2 || e.shiftKey;
  lx = e.clientX; ly = e.clientY; moved = 0;
});
window.addEventListener("mouseup", e => {
  if (dragging && moved < 4 && e.button === 0) pickFace(e.clientX, e.clientY);
  dragging = false;
});
window.addEventListener("mousemove", e => {
  if (!dragging) return;
  const dx = e.clientX - lx, dy = e.clientY - ly;
  moved += Math.hypot(dx, dy);
  lx = e.clientX; ly = e.clientY;
  if (panning) {
    const scale = dist * 0.0018;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    target[0] -= (dx * cy - dy * sy * Math.sin(pitch)) * scale;
    target[1] -= (-dx * sy - dy * cy * Math.sin(pitch)) * scale;
    target[2] += dy * Math.cos(pitch) * scale;
  } else {
    yaw -= dx * 0.007;
    pitch = Math.max(-1.55, Math.min(1.55, pitch + dy * 0.007));
  }
  draw();
});
canvas.addEventListener("wheel", e => {
  e.preventDefault();
  dist = Math.max(3, Math.min(250, dist * Math.exp(e.deltaY * 0.001)));
  draw();
}, { passive: false });

function project(p) {
  const dx = p[0] - target[0], dy = p[1] - target[1], dz = p[2] - target[2];
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Camera looking from (yaw, pitch, dist) toward target
  const rx = dx * cy - dy * sy;
  const ry0 = dx * sy + dy * cy;
  const ry = ry0 * sp - dz * cp;
  const rz = ry0 * cp + dz * sp + dist;
  if (rz <= 0.2) return null;
  const f = Math.min(width, height) * 0.95;
  return [width * 0.5 + (rx / rz) * f, height * 0.5 + (ry / rz) * f, rz];
}

let renderedColTris = [];

function pickFace(mx, my) {
  let best = -1, bestZ = Infinity;
  for (const item of renderedColTris) {
    const [p0, p1, p2] = item.pts;
    const area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    if (Math.abs(area) < 1e-3) continue;
    const w0 = ((p1[0] - mx) * (p2[1] - my) - (p1[1] - my) * (p2[0] - mx)) / area;
    const w1 = ((p2[0] - mx) * (p0[1] - my) - (p2[1] - my) * (p0[0] - mx)) / area;
    const w2 = 1 - w0 - w1;
    if (w0 >= 0 && w1 >= 0 && w2 >= 0 && item.depth < bestZ) {
      bestZ = item.depth;
      best = item.idx;
    }
  }
  selectedFace = best;
  if (best >= 0) {
    const f = DATA.col.faces[best];
    const a = DATA.col.verts[f.a], b = DATA.col.verts[f.b], c = DATA.col.verts[f.c];
    const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2];
    const vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
    let nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    info.textContent =
      \`COL Face #\${best} (mat=\${f.mat})\\n\` +
      \`normal: (\${nx.toFixed(3)}, \${ny.toFixed(3)}, \${nz.toFixed(3)})\\n\` +
      \`v0: (\${a.map(n=>n.toFixed(2)).join(", ")})\\n\` +
      \`v1: (\${b.map(n=>n.toFixed(2)).join(", ")})\\n\` +
      \`v2: (\${c.map(n=>n.toFixed(2)).join(", ")})\`;
  }
  draw();
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#11161f";
  ctx.fillRect(0, 0, width, height);

  const onlyNear = ui.onlyNear.checked;
  const nearCheck = (p) => !onlyNear || Math.hypot(p[0] - DATA.stuckPos[0], p[1] - DATA.stuckPos[1]) < 25;

  // 1. DFF wireframe
  if (ui.showDff.checked) {
    ctx.strokeStyle = "rgba(130, 170, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of DATA.dff.tris) {
      const a = DATA.dff.verts[t[0]], b = DATA.dff.verts[t[1]], c = DATA.dff.verts[t[2]];
      if (!nearCheck(a) && !nearCheck(b) && !nearCheck(c)) continue;
      const pa = project(a), pb = project(b), pc = project(c);
      if (!pa || !pb || !pc) continue;
      ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]);
      ctx.lineTo(pc[0], pc[1]); ctx.lineTo(pa[0], pa[1]);
    }
    ctx.stroke();
  }

  // 2. COL faces (painter's algorithm)
  renderedColTris = [];
  if (ui.showCol.checked || ui.showColWire.checked) {
    for (let i = 0; i < DATA.col.faces.length; i++) {
      const f = DATA.col.faces[i];
      const a = DATA.col.verts[f.a], b = DATA.col.verts[f.b], c = DATA.col.verts[f.c];
      if (!nearCheck(a) && !nearCheck(b) && !nearCheck(c)) continue;
      const pa = project(a), pb = project(b), pc = project(c);
      if (!pa || !pb || !pc) continue;
      const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2];
      const vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
      let nx = -(uy*vz - uz*vy), ny = -(uz*vx - ux*vz), nz = -(ux*vy - uy*vx);
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      renderedColTris.push({
        idx: i,
        pts: [pa, pb, pc],
        depth: (pa[2] + pb[2] + pc[2]) / 3,
        normal: [nx, ny, nz],
        center: [(a[0]+b[0]+c[0])/3, (a[1]+b[1]+c[1])/3, (a[2]+b[2]+c[2])/3],
      });
    }
    renderedColTris.sort((x, y) => y.depth - x.depth);

    for (const item of renderedColTris) {
      const [pa, pb, pc] = item.pts;
      const nz = item.normal[2];
      const isSel = item.idx === selectedFace;
      if (ui.showCol.checked) {
        ctx.beginPath();
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
        ctx.lineTo(pc[0], pc[1]);
        ctx.closePath();
        if (isSel) ctx.fillStyle = "rgba(255, 255, 0, 0.55)";
        else if (nz > 0.5) ctx.fillStyle = "rgba(63, 185, 80, 0.38)";
        else if (nz < -0.1) ctx.fillStyle = "rgba(210, 153, 34, 0.42)";
        else ctx.fillStyle = "rgba(248, 81, 73, 0.42)";
        ctx.fill();
      }
      if (ui.showColWire.checked) {
        ctx.strokeStyle = isSel ? "#ffff00" : (nz > 0.5 ? "rgba(63, 185, 80, 0.85)" : "rgba(248, 81, 73, 0.85)");
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]);
        ctx.lineTo(pc[0], pc[1]); ctx.closePath();
        ctx.stroke();
        if (dist < 45) {
          const pc0 = project(item.center);
          if (pc0) {
            ctx.fillStyle = "#e6edf3";
            ctx.font = "10px monospace";
            ctx.fillText(String(item.idx), pc0[0] - 6, pc0[1] + 3);
          }
        }
      }
      if (ui.showNormals.checked) {
        const c = item.center;
        const tip = [c[0] + item.normal[0] * 1.5, c[1] + item.normal[1] * 1.5, c[2] + item.normal[2] * 1.5];
        const p0 = project(c), p1 = project(tip);
        if (p0 && p1) {
          ctx.strokeStyle = "#79c0ff";
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
        }
      }
    }
  }

  // 3. COL Boxes
  if (ui.showBoxes.checked) {
    ctx.strokeStyle = "#ffa657";
    ctx.lineWidth = 1.5;
    for (const box of DATA.col.boxes) {
      const [x0, y0, z0] = box.min.map((v, i) => v + DATA.origin[i]);
      const [x1, y1, z1] = box.max.map((v, i) => v + DATA.origin[i]);
      const corners = [
        [x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],
        [x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],
      ].map(project);
      if (corners.some(c => !c)) continue;
      const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
      ctx.beginPath();
      for (const [a, b] of edges) {
        ctx.moveTo(corners[a][0], corners[a][1]);
        ctx.lineTo(corners[b][0], corners[b][1]);
      }
      ctx.stroke();
    }
  }

  // 4. Stuck player position marker
  const ps = project(DATA.stuckPos);
  const pf = project([DATA.stuckPos[0], DATA.stuckPos[1], DATA.stuckPos[2] - 1.04]);
  if (ps && pf) {
    ctx.strokeStyle = "#ff00ff";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pf[0], pf[1]); ctx.lineTo(ps[0], ps[1]); ctx.stroke();
    ctx.fillStyle = "#ff00ff";
    ctx.beginPath(); ctx.arc(ps[0], ps[1], 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText("STUCK (1630.78, -345.53, 12.61)", ps[0] + 8, ps[1] - 6);
  }
}

draw();
</script>
</body>
</html>
`;

await Deno.writeTextFile(join(repoDir, "tools", "lighthouse_col_viz.html"), html);
console.log("\n✅ Wrote tools/lighthouse_col_viz.html");
