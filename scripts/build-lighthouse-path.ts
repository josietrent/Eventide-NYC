/**
 * build-lighthouse-path.ts
 *
 * Extends the concrete path on the Portland Lighthouse island (`ind_land131`
 * at (1638.39, -361.21, 9.21061)) from the existing lower landing (~1623, -347,
 * Z=11.85) down around the North-East, East, and South-East sides of the island
 * to water level (1674.0, -382.5, Z=-0.35), so the player can walk up from the
 * ocean/beach all the way to the base of the lighthouse.
 *
 * Also fixes the vanilla `ind_land131` COL faces over the lower concrete landing
 * and stairs (where vanilla `cf29`/`cf31` sat ~3.5m above the visual floor).
 *
 * Outputs (sourced idempotently from $GTA3):
 *   - data/models/gta3.img/ind_land131.dff
 *   - data/models/gta3.img/LOD_land131.dff
 *   - data/maps/INDUSTNE/INDUSTNE.col (patches `ind_land131` entry)
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const enc = new TextEncoder();
const dec = new TextDecoder();

const ORIG_131: [number, number, number] = [1638.39, -361.21, 9.21061];
const PATH_HALF_W = 1.85;
const N_STATIONS = 28;

// Catmull-Rom control points in world coordinates (hugging the N -> NE -> E -> SE contour)
const CTRL_PTS: [number, number, number][] = [
  [1623.0, -347.0, 11.85], // blends onto existing lower concrete landing
  [1632.0, -346.5, 11.75], // East along North shelf
  [1642.5, -347.5, 10.20], // NE slope
  [1653.0, -350.0, 8.60],  // NE curve
  [1663.5, -354.5, 7.00],  // NE shoulder
  [1674.0, -360.0, 5.40],  // E shoulder
  [1686.0, -366.0, 3.80],  // E cliff
  [1686.5, -372.5, 2.20],  // E-SE rock spit
  [1682.5, -378.5, 0.70],  // SE shoreline
  [1675.5, -383.5, 0.25],  // SE dock approach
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
    const nul = rawName.indexOf(0);
    const name = dec.decode(nul >= 0 ? rawName.subarray(0, nul) : rawName).toLowerCase();
    if (name === target) {
      const offset = dirDv.getUint32(i, true) * 2048;
      const size = dirDv.getUint32(i + 4, true) * 2048;
      const f = Deno.openSync(join(gta3Dir, "models", "gta3.img"), { read: true });
      f.seekSync(offset, Deno.SeekMode.Start);
      const buf = new Uint8Array(size);
      f.readSync(buf);
      f.close();
      return buf;
    }
  }
  throw new Error(`Entry ${entryName} not found in gta3.dir`);
}

interface Chunk {
  type: number;
  size: number;
  ver: number;
  start: number;
  payloadStart: number;
  payloadEnd: number;
  end: number;
}

function readHeader(buf: Uint8Array, off: number): Chunk {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const type = dv.getUint32(off, true);
  const size = dv.getUint32(off + 4, true);
  const ver = dv.getUint32(off + 8, true);
  return {
    type,
    size,
    ver,
    start: off,
    payloadStart: off + 12,
    payloadEnd: off + 12 + size,
    end: off + 12 + size,
  };
}

function parseChildren(buf: Uint8Array, start: number, end: number): Chunk[] {
  const out: Chunk[] = [];
  let off = start;
  while (off + 12 <= end) {
    const c = readHeader(buf, off);
    if (c.end > end) break;
    out.push(c);
    off = c.end;
  }
  return out;
}

function catmullRom(
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  t: number,
): [number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const interp = (a: number, b: number, c: number, d: number) =>
    0.5 * (
      (2 * b) +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t2 +
      (-a + 3 * b - 3 * c + d) * t3
    );
  return [
    interp(p0[0], p1[0], p2[0], p3[0]),
    interp(p0[1], p1[1], p2[1], p3[1]),
    interp(p0[2], p1[2], p2[2], p3[2]),
  ];
}

interface NewTri {
  pts: { xyz: [number, number, number]; uv: [number, number]; prelit: number }[];
  matId: number;
}

function sampleCenterline(): { pos: [number, number, number]; s: number }[] {
  const fine: [number, number, number][] = [];
  const nSegs = CTRL_PTS.length - 1;
  const sub = 32;
  for (let i = 0; i < nSegs; i++) {
    const p0 = CTRL_PTS[Math.max(0, i - 1)];
    const p1 = CTRL_PTS[i];
    const p2 = CTRL_PTS[i + 1];
    const p3 = CTRL_PTS[Math.min(nSegs, i + 2)];
    for (let k = 0; k < sub; k++) {
      fine.push(catmullRom(p0, p1, p2, p3, k / sub));
    }
  }
  fine.push(CTRL_PTS[nSegs]);

  const cumS = [0];
  for (let i = 1; i < fine.length; i++) {
    const dx = fine[i][0] - fine[i - 1][0];
    const dy = fine[i][1] - fine[i - 1][1];
    const dz = fine[i][2] - fine[i - 1][2];
    cumS.push(cumS[i - 1] + Math.hypot(dx, dy, dz));
  }
  const totalS = cumS[cumS.length - 1];

  const out: { pos: [number, number, number]; s: number }[] = [];
  for (let i = 0; i <= N_STATIONS; i++) {
    const target = (i / N_STATIONS) * totalS;
    let idx = 1;
    while (idx < cumS.length - 1 && cumS[idx] < target) idx++;
    const s0 = cumS[idx - 1], s1 = cumS[idx];
    const f = s1 > s0 ? (target - s0) / (s1 - s0) : 0;
    const a = fine[idx - 1], b = fine[idx];
    out.push({
      pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f],
      s: target,
    });
  }
  return out;
}

function buildPathMesh(
  concreteMatId: number,
  rockMatId: number,
  isLod: boolean,
): {
  tris: NewTri[];
  colTris: { pts: [number, number, number][]; mat: number }[];
  rows: {
    s: number;
    innerTop: [number, number, number];
    innerDeck: [number, number, number];
    outerDeck: [number, number, number];
    outerCurb: [number, number, number];
    outerToe: [number, number, number];
  }[];
} {
  const stations = sampleCenterline();
  const rows: {
    s: number;
    innerTop: [number, number, number];
    innerDeck: [number, number, number];
    outerDeck: [number, number, number];
    outerCurb: [number, number, number];
    outerToe: [number, number, number];
  }[] = [];

  for (let i = 0; i < stations.length; i++) {
    const prev = stations[Math.max(0, i - 1)].pos;
    const next = stations[Math.min(stations.length - 1, i + 1)].pos;
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    // Left-hand normal of forward direction (points inward toward island center when going clockwise E->S)
    // Forward is roughly +X then -Y: (-ty, tx) points +Y (North/outer) at P0, +X (outer) at P5, -Y (outer) at P8!
    const ox = -ty / len;
    const oy = tx / len;
    const [cx, cy, cz] = stations[i].pos;
    rows.push({
      s: stations[i].s,
      innerTop: [cx - ox * (PATH_HALF_W + 2.2), cy - oy * (PATH_HALF_W + 2.2), cz + 3.2],
      innerDeck: [cx - ox * PATH_HALF_W, cy - oy * PATH_HALF_W, cz],
      outerDeck: [cx + ox * PATH_HALF_W, cy + oy * PATH_HALF_W, cz],
      outerCurb: [cx + ox * (PATH_HALF_W + 0.25), cy + oy * (PATH_HALF_W + 0.25), cz - 0.4],
      outerToe: [cx + ox * (PATH_HALF_W + 4.0), cy + oy * (PATH_HALF_W + 4.0), -3.5],
    });
  }

  const tris: NewTri[] = [];
  const colTris: { pts: [number, number, number][]; mat: number }[] = [];
  const PRELIT = 0xff000000;

  const pushQuad = (
    p0: [number, number, number], uv0: [number, number],
    p1: [number, number, number], uv1: [number, number],
    p2: [number, number, number], uv2: [number, number],
    p3: [number, number, number], uv3: [number, number],
    matId: number,
    colMat: number | null,
  ) => {
    // Pass p0->p1->p2->p3 in CCW order when viewed from above (n.z > 0 for DFF)
    tris.push({
      pts: [
        { xyz: p0, uv: uv0, prelit: PRELIT },
        { xyz: p1, uv: uv1, prelit: PRELIT },
        { xyz: p2, uv: uv2, prelit: PRELIT },
      ],
      matId,
    });
    tris.push({
      pts: [
        { xyz: p0, uv: uv0, prelit: PRELIT },
        { xyz: p2, uv: uv2, prelit: PRELIT },
        { xyz: p3, uv: uv3, prelit: PRELIT },
      ],
      matId,
    });
    if (colMat !== null) {
      // GTA III COL uses CW winding when viewed from above (n.z < 0 for upward faces)
      colTris.push({ pts: [p0, p2, p1], mat: colMat });
      colTris.push({ pts: [p0, p3, p2], mat: colMat });
    }
  };

  for (let i = 0; i < rows.length - 1; i++) {
    const r0 = rows[i];
    const r1 = rows[i + 1];
    const u0 = r0.s / 3.2;
    const u1 = r1.s / 3.2;

    // 1. Walkable concrete deck (CCW from above: inner0 -> inner1 -> outer1 -> outer0)
    pushQuad(
      r0.innerDeck, [u0, 0.0],
      r1.innerDeck, [u1, 0.0],
      r1.outerDeck, [u1, 1.0],
      r0.outerDeck, [u0, 1.0],
      concreteMatId,
      1,
    );

    if (!isLod) {
      // 2. Outer concrete fascia (CCW outward: outerDeck0 -> outerDeck1 -> outerCurb1 -> outerCurb0)
      pushQuad(
        r0.outerDeck, [u0, 0.0],
        r1.outerDeck, [u1, 0.0],
        r1.outerCurb, [u1, 0.25],
        r0.outerCurb, [u0, 0.25],
        concreteMatId,
        null,
      );
    }

    // 3. Outer rock embankment down to -3.5m
    pushQuad(
      r0.outerCurb, [u0 * 0.4, 0.0],
      r1.outerCurb, [u1 * 0.4, 0.0],
      r1.outerToe, [u1 * 0.4, 1.5],
      r0.outerToe, [u0 * 0.4, 1.5],
      rockMatId,
      isLod ? null : 26,
    );

    if (!isLod) {
      // 4. Inner rock skirt blending into cliff (include in COL so inner cliff stays solid)
      pushQuad(
        r0.innerTop, [u0 * 0.4, 1.0],
        r1.innerTop, [u1 * 0.4, 1.0],
        r1.innerDeck, [u1 * 0.4, 0.0],
        r0.innerDeck, [u0 * 0.4, 0.0],
        rockMatId,
        26,
      );
    }
  }

  // 5. South-extending concrete dock at the bottom of the New Path
  const xMin = 1673.50;
  const xMax = 1677.50;
  const yRampN = -382.50;
  const yDockN = -385.00;
  const yDockS = -405.00;
  const zRampN = 0.15;
  const zDeck = 0.85;
  const zBot = 0.40;
  const zRampBot = -0.30;

  // Approach ramp top (+Z)
  pushQuad(
    [xMin, yRampN, zRampN], [0, 0],
    [xMin, yDockN, zDeck], [0, 1],
    [xMax, yDockN, zDeck], [1.2, 1],
    [xMax, yRampN, zRampN], [1.2, 0],
    concreteMatId,
    1,
  );
  // Main dock top deck (+Z)
  pushQuad(
    [xMin, yDockN, zDeck], [0, 0],
    [xMin, yDockS, zDeck], [0, 6.25],
    [xMax, yDockS, zDeck], [1.2, 6.25],
    [xMax, yDockN, zDeck], [1.2, 0],
    concreteMatId,
    1,
  );

  if (!isLod) {
    // Approach ramp East (+X) and West (-X) fascia
    pushQuad(
      [xMax, yRampN, zRampN], [0, 0],
      [xMax, yDockN, zDeck], [1, 0],
      [xMax, yDockN, zBot], [1, 0.25],
      [xMax, yRampN, zRampBot], [0, 0.25],
      concreteMatId,
      1,
    );
    pushQuad(
      [xMin, yDockN, zDeck], [0, 0],
      [xMin, yRampN, zRampN], [1, 0],
      [xMin, yRampN, zRampBot], [1, 0.25],
      [xMin, yDockN, zBot], [0, 0.25],
      concreteMatId,
      1,
    );
    // Main dock East (+X), West (-X), South (-Y), and bottom (-Z) faces
    pushQuad(
      [xMax, yDockN, zDeck], [0, 0],
      [xMax, yDockS, zDeck], [6.25, 0],
      [xMax, yDockS, zBot], [6.25, 0.25],
      [xMax, yDockN, zBot], [0, 0.25],
      concreteMatId,
      1,
    );
    pushQuad(
      [xMin, yDockS, zDeck], [0, 0],
      [xMin, yDockN, zDeck], [6.25, 0],
      [xMin, yDockN, zBot], [6.25, 0.25],
      [xMin, yDockS, zBot], [0, 0.25],
      concreteMatId,
      1,
    );
    pushQuad(
      [xMax, yDockS, zDeck], [0, 0],
      [xMin, yDockS, zDeck], [1.2, 0],
      [xMin, yDockS, zBot], [1.2, 0.25],
      [xMax, yDockS, zBot], [0, 0.25],
      concreteMatId,
      1,
    );
    pushQuad(
      [xMax, yDockN, zBot], [0, 0],
      [xMax, yDockS, zBot], [6.25, 0],
      [xMin, yDockS, zBot], [6.25, 1.2],
      [xMin, yDockN, zBot], [0, 1.2],
      concreteMatId,
      null,
    );

    // Concrete support pilings along East & West sides down to Z = -3.5
    const halfP = 0.225;
    const zPileTop = zBot + 0.05;
    const zPileBot = -3.50;
    for (const py of [-386.0, -392.0, -398.0, -404.0]) {
      for (const px of [xMin + halfP + 0.05, xMax - halfP - 0.05]) {
        const px0 = px - halfP, px1 = px + halfP;
        const py0 = py - halfP, py1 = py + halfP;
        // East (+X), West (-X), North (+Y), South (-Y)
        pushQuad([px1, py1, zPileTop], [0, 0], [px1, py0, zPileTop], [0.2, 0], [px1, py0, zPileBot], [0.2, 1.5], [px1, py1, zPileBot], [0, 1.5], concreteMatId, 1);
        pushQuad([px0, py0, zPileTop], [0, 0], [px0, py1, zPileTop], [0.2, 0], [px0, py1, zPileBot], [0.2, 1.5], [px0, py0, zPileBot], [0, 1.5], concreteMatId, 1);
        pushQuad([px0, py1, zPileTop], [0, 0], [px1, py1, zPileTop], [0.2, 0], [px1, py1, zPileBot], [0.2, 1.5], [px0, py1, zPileBot], [0, 1.5], concreteMatId, 1);
        pushQuad([px1, py0, zPileTop], [0, 0], [px0, py0, zPileTop], [0.2, 0], [px0, py0, zPileBot], [0.2, 1.5], [px1, py0, zPileBot], [0, 1.5], concreteMatId, 1);
      }
    }
  }

  return { tris, colTris, rows };
}

function appendTrisToDff(
  dffBytes: Uint8Array,
  newTris: NewTri[],
): Uint8Array {
  const dv = new DataView(dffBytes.buffer, dffBytes.byteOffset, dffBytes.byteLength);
  const clump = readHeader(dffBytes, 0);
  const clumpChildren = parseChildren(dffBytes, clump.payloadStart, clump.payloadEnd);
  const structClump = clumpChildren.find((c) => c.type === 0x01)!;
  const frameList = clumpChildren.find((c) => c.type === 0x0e)!;
  const geomList = clumpChildren.find((c) => c.type === 0x1a)!;
  const restAfterGeomList = clumpChildren.filter(
    (c) => c.start > geomList.start,
  );

  const glChildren = parseChildren(dffBytes, geomList.payloadStart, geomList.payloadEnd);
  const glStruct = glChildren.find((c) => c.type === 0x01)!;
  const geom = glChildren.find((c) => c.type === 0x0f)!;
  const geomChildren = parseChildren(dffBytes, geom.payloadStart, geom.payloadEnd);
  const gStruct = geomChildren.find((c) => c.type === 0x01)!;
  const matList = geomChildren.find((c) => c.type === 0x08)!;
  const gExt = geomChildren.find((c) => c.type === 0x03)!;

  let p = gStruct.payloadStart;
  const flags = dv.getUint32(p, true); p += 4;
  const oldNumTris = dv.getUint32(p, true); p += 4;
  const oldNumVerts = dv.getUint32(p, true); p += 4;
  const numFrames = dv.getUint32(p, true); p += 4;
  const surfaceProps = dffBytes.subarray(p, p + 12); p += 12;

  const hasPrelit = (flags & 0x08) !== 0;
  const hasUv1 = (flags & 0x04) !== 0;
  const hasUv2 = (flags & 0x80) !== 0;
  const hasNorm = (flags & 0x10) !== 0;

  const oldPrelit = hasPrelit ? dffBytes.subarray(p, p + oldNumVerts * 4) : new Uint8Array(0);
  if (hasPrelit) p += oldNumVerts * 4;
  const oldUv1 = hasUv1 ? dffBytes.subarray(p, p + oldNumVerts * 8) : new Uint8Array(0);
  if (hasUv1) p += oldNumVerts * 8;
  const oldUv2 = hasUv2 ? dffBytes.subarray(p, p + oldNumVerts * 8) : new Uint8Array(0);
  if (hasUv2) p += oldNumVerts * 8;

  const oldTrisBytes = dffBytes.subarray(p, p + oldNumTris * 8);
  p += oldNumTris * 8;
  p += 16; // old bounding sphere
  const hasPos = dv.getUint32(p, true); p += 4;
  const hasNormFlag = dv.getUint32(p, true); p += 4;
  const oldVertsBytes = dffBytes.subarray(p, p + oldNumVerts * 12);
  p += oldNumVerts * 12;
  const oldNormsBytes = hasNorm ? dffBytes.subarray(p, p + oldNumVerts * 12) : new Uint8Array(0);

  // Build new vertices & tris (world -> local)
  const addVertCount = newTris.length * 3;
  const totalVerts = oldNumVerts + addVertCount;
  const totalTris = oldNumTris + newTris.length;

  const newPrelit = new Uint8Array(addVertCount * 4);
  const newPrelitDv = new DataView(newPrelit.buffer);
  const newUv1 = new Uint8Array(addVertCount * 8);
  const newUv1Dv = new DataView(newUv1.buffer);
  const newVerts = new Uint8Array(addVertCount * 12);
  const newVertsDv = new DataView(newVerts.buffer);
  const newNorms = hasNorm ? new Uint8Array(addVertCount * 12) : new Uint8Array(0);
  const newNormsDv = hasNorm ? new DataView(newNorms.buffer) : null;
  const newTrisBuf = new Uint8Array(newTris.length * 8);
  const newTrisDv = new DataView(newTrisBuf.buffer);

  for (let t = 0; t < newTris.length; t++) {
    const tri = newTris[t];
    const baseVi = oldNumVerts + t * 3;
    const a = tri.pts[0].xyz, b = tri.pts[1].xyz, c = tri.pts[2].xyz;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nlen = Math.hypot(nx, ny, nz) || 1;
    nx /= nlen; ny /= nlen; nz /= nlen;

    for (let k = 0; k < 3; k++) {
      const vi = t * 3 + k;
      const pt = tri.pts[k];
      newPrelitDv.setUint32(vi * 4, pt.prelit >>> 0, true);
      newUv1Dv.setFloat32(vi * 8, pt.uv[0], true);
      newUv1Dv.setFloat32(vi * 8 + 4, pt.uv[1], true);
      newVertsDv.setFloat32(vi * 12, pt.xyz[0] - ORIG_131[0], true);
      newVertsDv.setFloat32(vi * 12 + 4, pt.xyz[1] - ORIG_131[1], true);
      newVertsDv.setFloat32(vi * 12 + 8, pt.xyz[2] - ORIG_131[2], true);
      if (newNormsDv) {
        newNormsDv.setFloat32(vi * 12, nx, true);
        newNormsDv.setFloat32(vi * 12 + 4, ny, true);
        newNormsDv.setFloat32(vi * 12 + 8, nz, true);
      }
    }
    // RW RpTriangle order: v2 (uint16), v1 (uint16), matId (uint16), v3 (uint16)
    newTrisDv.setUint16(t * 8, baseVi + 1, true);
    newTrisDv.setUint16(t * 8 + 2, baseVi + 0, true);
    newTrisDv.setUint16(t * 8 + 4, tri.matId, true);
    newTrisDv.setUint16(t * 8 + 6, baseVi + 2, true);
  }

  const allVerts = concat([oldVertsBytes, newVerts]);
  const allTris = concat([oldTrisBytes, newTrisBuf]);

  // Compute bounding sphere across all vertices
  const avDv = new DataView(allVerts.buffer, allVerts.byteOffset, allVerts.byteLength);
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < totalVerts; i++) {
    const x = avDv.getFloat32(i * 12, true);
    const y = avDv.getFloat32(i * 12 + 4, true);
    const z = avDv.getFloat32(i * 12 + 8, true);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let rad = 0;
  for (let i = 0; i < totalVerts; i++) {
    const x = avDv.getFloat32(i * 12, true) - cx;
    const y = avDv.getFloat32(i * 12 + 4, true) - cy;
    const z = avDv.getFloat32(i * 12 + 8, true) - cz;
    const d = Math.hypot(x, y, z);
    if (d > rad) rad = d;
  }

  const hdrBuf = new Uint8Array(16);
  const hdrDv = new DataView(hdrBuf.buffer);
  hdrDv.setUint32(0, flags, true);
  hdrDv.setUint32(4, totalTris, true);
  hdrDv.setUint32(8, totalVerts, true);
  hdrDv.setUint32(12, numFrames, true);

  const bsBuf = new Uint8Array(24);
  const bsDv = new DataView(bsBuf.buffer);
  bsDv.setFloat32(0, cx, true);
  bsDv.setFloat32(4, cy, true);
  bsDv.setFloat32(8, cz, true);
  bsDv.setFloat32(12, rad, true);
  bsDv.setUint32(16, hasPos, true);
  bsDv.setUint32(20, hasNormFlag, true);

  const uv2Pad = hasUv2 ? new Uint8Array(addVertCount * 8) : new Uint8Array(0);
  const newGStructPayload = concat([
    hdrBuf,
    surfaceProps,
    hasPrelit ? concat([oldPrelit, newPrelit]) : new Uint8Array(0),
    hasUv1 ? concat([oldUv1, newUv1]) : new Uint8Array(0),
    hasUv2 ? concat([oldUv2, uv2Pad]) : new Uint8Array(0),
    allTris,
    bsBuf,
    allVerts,
    hasNorm ? concat([oldNormsBytes, newNorms]) : new Uint8Array(0),
  ]);

  // Rebuild BinMeshPLG (0x50e) grouped by matId, preserving other extensions (0x105)
  const atDv = new DataView(allTris.buffer, allTris.byteOffset, allTris.byteLength);
  const byMat = new Map<number, number[]>();
  for (let t = 0; t < totalTris; t++) {
    const v2 = atDv.getUint16(t * 8, true);
    const v1 = atDv.getUint16(t * 8 + 2, true);
    const matId = atDv.getUint16(t * 8 + 4, true);
    const v3 = atDv.getUint16(t * 8 + 6, true);
    let arr = byMat.get(matId);
    if (!arr) { arr = []; byMat.set(matId, arr); }
    arr.push(v1, v2, v3);
  }
  const meshCount = byMat.size;
  let totalIdx = 0;
  for (const arr of byMat.values()) totalIdx += arr.length;

  const binBuf = new Uint8Array(12 + meshCount * 8 + totalIdx * 4);
  const binDv = new DataView(binBuf.buffer);
  binDv.setUint32(0, 0, true); // flags = 0 (triangle list)
  binDv.setUint32(4, meshCount, true);
  binDv.setUint32(8, totalIdx, true);
  let bp = 12;
  for (const [matId, indices] of byMat) {
    binDv.setUint32(bp, indices.length, true); bp += 4;
    binDv.setUint32(bp, matId, true); bp += 4;
    for (const idx of indices) {
      binDv.setUint32(bp, idx, true); bp += 4;
    }
  }

  const otherExts = parseChildren(dffBytes, gExt.payloadStart, gExt.payloadEnd)
    .filter((e) => e.type !== 0x50e)
    .map((e) => dffBytes.subarray(e.start, e.end));
  const newGExt = rwChunk(0x03, concat([rwChunk(0x50e, binBuf), ...otherExts]), gExt.ver);

  const newGeom = rwChunk(
    0x0f,
    concat([
      rwChunk(0x01, newGStructPayload, gStruct.ver),
      dffBytes.subarray(matList.start, matList.end),
      newGExt,
    ]),
    geom.ver,
  );
  const newGeomList = rwChunk(
    0x1a,
    concat([dffBytes.subarray(glStruct.start, glStruct.end), newGeom]),
    geomList.ver,
  );
  return rwChunk(
    0x10,
    concat([
      dffBytes.subarray(structClump.start, structClump.end),
      dffBytes.subarray(frameList.start, frameList.end),
      newGeomList,
      ...restAfterGeomList.map((c) => dffBytes.subarray(c.start, c.end)),
    ]),
    clump.ver,
  );
}

function extractDffBaseGeometry(dffBytes: Uint8Array): {
  verts: [number, number, number][];
  tris: [number, number, number, number][];
} {
  const dv = new DataView(dffBytes.buffer, dffBytes.byteOffset, dffBytes.byteLength);
  const clump = readHeader(dffBytes, 0);
  const geomList = parseChildren(dffBytes, clump.payloadStart, clump.payloadEnd).find((c) => c.type === 0x1a)!;
  const geom = parseChildren(dffBytes, geomList.payloadStart, geomList.payloadEnd).find((c) => c.type === 0x0f)!;
  const gStruct = parseChildren(dffBytes, geom.payloadStart, geom.payloadEnd).find((c) => c.type === 0x01)!;

  let p = gStruct.payloadStart;
  const flags = dv.getUint32(p, true); p += 4;
  const numTris = dv.getUint32(p, true); p += 4;
  const numVerts = dv.getUint32(p, true); p += 4;
  p += 4 + 12; // numFrames + surfaceProps
  if (flags & 0x08) p += numVerts * 4;
  if (flags & 0x04) p += numVerts * 8;
  if (flags & 0x80) p += numVerts * 8;

  const tris: [number, number, number, number][] = [];
  for (let i = 0; i < numTris; i++) {
    const v2 = dv.getUint16(p, true);
    const v1 = dv.getUint16(p + 2, true);
    const mat = dv.getUint16(p + 4, true);
    const v3 = dv.getUint16(p + 6, true);
    // Materials 0..6 are terrain, concrete walkways, steps, landings, walls, and lighthouse plinth.
    // Materials 7+ are the lighthouse tower itself, already covered by vanilla COL box 0.
    if (mat <= 6) {
      tris.push([v1, v2, v3, mat]);
    }
    p += 8;
  }
  p += 16 + 8; // bounding sphere + hasPos/hasNorm
  const verts: [number, number, number][] = [];
  for (let i = 0; i < numVerts; i++) {
    verts.push([
      dv.getFloat32(p, true),
      dv.getFloat32(p + 4, true),
      dv.getFloat32(p + 8, true),
    ]);
    p += 12;
  }
  return { verts, tris };
}

function patchIndLand131Col(
  baseEntry: Uint8Array,
  vanillaLandDff: Uint8Array,
  newPathColTris: { pts: [number, number, number][]; mat: number }[],
  rows: {
    s: number;
    innerTop: [number, number, number];
    innerDeck: [number, number, number];
    outerDeck: [number, number, number];
    outerCurb: [number, number, number];
    outerToe: [number, number, number];
  }[],
): Uint8Array {
  const dv = new DataView(baseEntry.buffer, baseEntry.byteOffset, baseEntry.byteLength);
  // Header: 'COLL' (4) + size (4) + name (22) + modelId (2) + bounds (40)
  let p = 8 + 24 + 40;
  const numSpheres = dv.getUint32(p, true); p += 4;
  const spheresBytes = baseEntry.subarray(p, p + numSpheres * 20); p += numSpheres * 20;
  const numLines = dv.getUint32(p, true); p += 4;
  const linesBytes = baseEntry.subarray(p, p + numLines * 24); p += numLines * 24;
  const numBoxes = dv.getUint32(p, true); p += 4;
  const boxesBytes = baseEntry.subarray(p, p + numBoxes * 28); p += numBoxes * 28;

  // Build collision mesh directly from vanilla DFF mat 0..6 (terrain, steps, landings,
  // summit terrace, and lighthouse plinth) so every step and walkway is 100% solid.
  const dffBase = extractDffBaseGeometry(vanillaLandDff);
  const verts: [number, number, number][] = dffBase.verts.map((v) => [v[0], v[1], v[2]]);
  const keptFaces: [number, number, number, number, number][] = [];

  const pointInTri2D = (px: number, py: number, a: number[], b: number[], c: number[]) => {
    const d1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
    const d2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
    const d3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
    return !(((d1 < 0) || (d2 < 0) || (d3 < 0)) && ((d1 > 0) || (d2 > 0) || (d3 > 0)));
  };
  const triZAt = (px: number, py: number, a: number[], b: number[], c: number[]): number | null => {
    if (!pointInTri2D(px, py, a, b, c)) return null;
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(det) < 1e-6) return null;
    const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det;
    const l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det;
    return l1 * a[2] + l2 * b[2] + (1 - l1 - l2) * c[2];
  };
  const toWorld = (v: [number, number, number]): [number, number, number] => [
    v[0] + ORIG_131[0],
    v[1] + ORIG_131[1],
    v[2] + ORIG_131[2],
  ];
  const nearestInnerTop = (wx: number, wy: number): [number, number, number] => {
    let best = rows[0].innerTop;
    let bestD = Infinity;
    for (const r of rows) {
      const d = Math.hypot(wx - r.innerTop[0], wy - r.innerTop[1]);
      if (d < bestD) {
        bestD = d;
        best = r.innerTop;
      }
    }
    return best;
  };

  for (const [i0, i1, i2, dffMat] of dffBase.tris) {
    const colMat = dffMat === 2 ? 26 : 1; // 26 = rock/cliff, 1 = concrete/stone
    const wa = toWorld(verts[i0]);
    const wb = toWorld(verts[i1]);
    const wc = toWorld(verts[i2]);

    let protrudes = false;
    if (dffMat === 2) {
      for (let i = 0; i < rows.length - 1 && !protrudes; i++) {
        const r0 = rows[i], r1 = rows[i + 1];
        for (const frac of [0, 0.5, 1]) {
          const ix = r0.innerDeck[0] + (r1.innerDeck[0] - r0.innerDeck[0]) * frac;
          const iy = r0.innerDeck[1] + (r1.innerDeck[1] - r0.innerDeck[1]) * frac;
          const iz = r0.innerDeck[2] + (r1.innerDeck[2] - r0.innerDeck[2]) * frac;
          const ox = r0.outerDeck[0] + (r1.outerDeck[0] - r0.outerDeck[0]) * frac;
          const oy = r0.outerDeck[1] + (r1.outerDeck[1] - r0.outerDeck[1]) * frac;
          const oz = r0.outerDeck[2] + (r1.outerDeck[2] - r0.outerDeck[2]) * frac;
          for (const w of [0, 0.25, 0.5, 0.75, 1]) {
            const px = ix + (ox - ix) * w;
            const py = iy + (oy - iy) * w;
            const pz = iz + (oz - iz) * w;
            const z = triZAt(px, py, wa, wb, wc);
            if (z !== null && z > pz + 0.15) {
              protrudes = true;
              break;
            }
          }
          if (protrudes) break;
        }
      }
    }

    // DFF is CCW outward; GTA III COL is CW outward => reverse winding (i0, i2, i1)
    if (!protrudes) {
      keptFaces.push([i0, i2, i1, colMat, 0]);
      continue;
    }

    // Tall cliff face crossing the new path: snap lower/outer vertices to innerTop so the
    // upper cliff stays solid while the path corridor remains clear (and never delete low
    // North-shoreline faces so boats cannot wedge into gaps).
    const maxZ = Math.max(wa[2], wb[2], wc[2]);
    if (maxZ <= 12.5) {
      keptFaces.push([i0, i2, i1, colMat, 0]);
      continue;
    }

    const snapVert = (idx: number, wv: [number, number, number]): number => {
      const it = nearestInnerTop(wv[0], wv[1]);
      if (wv[2] < it[2] + 0.5) {
        const ni = verts.length;
        verts.push([it[0] - ORIG_131[0], it[1] - ORIG_131[1], it[2] - ORIG_131[2]]);
        return ni;
      }
      return idx;
    };
    const na = snapVert(i0, wa);
    const nb = snapVert(i1, wb);
    const nc = snapVert(i2, wc);
    const pA = verts[na], pB = verts[nb], pC = verts[nc];
    const ux = pB[0] - pA[0], uy = pB[1] - pA[1], uz = pB[2] - pA[2];
    const vx = pC[0] - pA[0], vy = pC[1] - pA[1], vz = pC[2] - pA[2];
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (area2 > 1e-3) {
      keptFaces.push([na, nc, nb, colMat, 0]);
    }
  }

  const addLocalTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    mat: number,
  ) => {
    const i0 = verts.length;
    verts.push([a[0] - ORIG_131[0], a[1] - ORIG_131[1], a[2] - ORIG_131[2]]);
    verts.push([b[0] - ORIG_131[0], b[1] - ORIG_131[1], b[2] - ORIG_131[2]]);
    verts.push([c[0] - ORIG_131[0], c[1] - ORIG_131[1], c[2] - ORIG_131[2]]);
    keptFaces.push([i0, i0 + 1, i0 + 2, mat, 0]);
  };

  for (const { pts: [a, b, c], mat } of newPathColTris) {
    addLocalTri(a, b, c, mat);
  }

  // Recompute AABB across verts + boxes
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const [x, y, z] of verts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const bDv = new DataView(boxesBytes.buffer, boxesBytes.byteOffset, boxesBytes.byteLength);
  for (let i = 0; i < numBoxes; i++) {
    const bx0 = bDv.getFloat32(i * 28, true), by0 = bDv.getFloat32(i * 28 + 4, true), bz0 = bDv.getFloat32(i * 28 + 8, true);
    const bx1 = bDv.getFloat32(i * 28 + 12, true), by1 = bDv.getFloat32(i * 28 + 16, true), bz1 = bDv.getFloat32(i * 28 + 20, true);
    if (bx0 < minX) minX = bx0; if (bx1 > maxX) maxX = bx1;
    if (by0 < minY) minY = by0; if (by1 > maxY) maxY = by1;
    if (bz0 < minZ) minZ = bz0; if (bz1 > maxZ) maxZ = bz1;
  }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  const rad = Math.hypot(maxX - cx, maxY - cy, maxZ - cz);

  const vertsBuf = new Uint8Array(4 + verts.length * 12);
  const vDv = new DataView(vertsBuf.buffer);
  vDv.setUint32(0, verts.length, true);
  for (let i = 0; i < verts.length; i++) {
    vDv.setFloat32(4 + i * 12, verts[i][0], true);
    vDv.setFloat32(4 + i * 12 + 4, verts[i][1], true);
    vDv.setFloat32(4 + i * 12 + 8, verts[i][2], true);
  }

  const facesBuf = new Uint8Array(4 + keptFaces.length * 16);
  const fDv = new DataView(facesBuf.buffer);
  fDv.setUint32(0, keptFaces.length, true);
  for (let i = 0; i < keptFaces.length; i++) {
    const f = keptFaces[i];
    fDv.setUint32(4 + i * 16, f[0], true);
    fDv.setUint32(4 + i * 16 + 4, f[1], true);
    fDv.setUint32(4 + i * 16 + 8, f[2], true);
    facesBuf[4 + i * 16 + 12] = f[3];
    facesBuf[4 + i * 16 + 13] = f[4];
    facesBuf[4 + i * 16 + 14] = 0;
    facesBuf[4 + i * 16 + 15] = 0;
  }

  const u32 = (n: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n, true);
    return b;
  };

  const body = concat([
    baseEntry.subarray(8, 32), // name + modelId
    new Uint8Array(40), // bounds placeholder
    u32(numSpheres), spheresBytes,
    u32(numLines), linesBytes,
    u32(numBoxes), boxesBytes,
    vertsBuf,
    facesBuf,
  ]);
  const bodyDv = new DataView(body.buffer);
  bodyDv.setFloat32(24, rad, true);
  bodyDv.setFloat32(28, cx, true);
  bodyDv.setFloat32(32, cy, true);
  bodyDv.setFloat32(36, cz, true);
  bodyDv.setFloat32(40, minX, true);
  bodyDv.setFloat32(44, minY, true);
  bodyDv.setFloat32(48, minZ, true);
  bodyDv.setFloat32(52, maxX, true);
  bodyDv.setFloat32(56, maxY, true);
  bodyDv.setFloat32(60, maxZ, true);

  return concat([enc.encode("COLL"), u32(body.length), body]);
}

export async function buildLighthousePath(repoDir = Deno.cwd()) {
  const gta3Dir = readGta3Dir(repoDir);

  // 1. High-detail ind_land131.dff (mat 0 = concrete_64HV, mat 2 = cliffnew_128)
  const vanillaLand = readGta3ImgEntry(gta3Dir, "ind_land131.dff");
  const { tris: hiTris, colTris, rows } = buildPathMesh(0, 2, false);
  const patchedLand = appendTrisToDff(vanillaLand, hiTris);
  const imgOutDir = join(repoDir, "data", "models", "gta3.img");
  await ensureDir(imgOutDir);
  await Deno.writeFile(join(imgOutDir, "ind_land131.dff"), patchedLand);

  // 2. LOD_land131.dff (mat 0 = indust2 LOD atlas)
  const vanillaLod = readGta3ImgEntry(gta3Dir, "LOD_land131.dff");
  const { tris: lodTris } = buildPathMesh(0, 0, true);
  const patchedLod = appendTrisToDff(vanillaLod, lodTris);
  await Deno.writeFile(join(imgOutDir, "LOD_land131.dff"), patchedLod);

  // 3. Patch ind_land131 inside data/maps/INDUSTNE/INDUSTNE.col (sourcing clean ind_land131 from $GTA3)
  const vanillaColPath = join(gta3Dir, "data", "maps", "INDUSTNE", "INDUSTNE.col");
  const repoColPath = join(repoDir, "data", "maps", "INDUSTNE", "INDUSTNE.col");
  const vanillaCol = await Deno.readFile(vanillaColPath);
  const currentRepoCol = await Deno.readFile(repoColPath);

  let vanillaEntry: Uint8Array | null = null;
  {
    const dv = new DataView(vanillaCol.buffer, vanillaCol.byteOffset, vanillaCol.byteLength);
    let off = 0;
    while (off + 8 <= vanillaCol.length) {
      const sz = dv.getUint32(off + 4, true);
      const name = dec.decode(vanillaCol.subarray(off + 8, off + 30)).split("\0")[0].toLowerCase();
      if (name === "ind_land131") {
        vanillaEntry = vanillaCol.subarray(off, off + 8 + sz);
        break;
      }
      off += 8 + sz;
    }
  }
  if (!vanillaEntry) throw new Error("ind_land131 not found in vanilla INDUSTNE.col");
  const patchedEntry = patchIndLand131Col(vanillaEntry, vanillaLand, colTris, rows);

  const colChunks: Uint8Array[] = [];
  {
    const dv = new DataView(currentRepoCol.buffer, currentRepoCol.byteOffset, currentRepoCol.byteLength);
    let off = 0;
    let replaced = false;
    while (off + 8 <= currentRepoCol.length) {
      const sz = dv.getUint32(off + 4, true);
      const name = dec.decode(currentRepoCol.subarray(off + 8, off + 30)).split("\0")[0].toLowerCase();
      if (name === "ind_land131") {
        colChunks.push(patchedEntry);
        replaced = true;
      } else {
        colChunks.push(currentRepoCol.subarray(off, off + 8 + sz));
      }
      off += 8 + sz;
    }
    if (!replaced) throw new Error("ind_land131 not found in repo INDUSTNE.col");
  }
  await Deno.writeFile(repoColPath, concat(colChunks));

  return { hiTris: hiTris.length, lodTris: lodTris.length, colTris: colTris.length };
}

if (import.meta.main) {
  const res = await buildLighthousePath();
  console.log(
    `✅ Built lighthouse path: ind_land131.dff (+${res.hiTris} tris), LOD_land131.dff (+${res.lodTris} tris), INDUSTNE.col (+${res.colTris} path COL faces)`,
  );
}
