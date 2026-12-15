/**
 * build-north-shoreside.ts
 *
 * Modularized orchestrator wiring scripts/ns/*, scripts/north-tunnels.ts,
 * and scripts/north-routes.ts to build northern Shoreside Vale & Westchester
 * County terrain, cleaned tunnels, I-287 + spur roads, and Westchester Hospital.
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";
import { patchNorthRadarTiles } from "./build-radar.ts";
import {
  concat,
  dec,
  enc,
  f32s,
  fileExists,
  Gta3ImgReader,
  HOSP_CENTER,
  lerp,
  MANAGED_IDS,
  MANAGED_NAMES,
  MANAGED_OBJ_SPECS,
  parseDff,
  readGta3Dir,
  RIDGE_RELIGHT_CHUNKS,
  RW_VER,
  rwChunk,
  smoothstep,
  SPEC_BY_NAME,
  u32,
  type Vec3,
} from "./ns/core.ts";
import {
  clipPolyAgainstXMax,
  clipPolyAgainstXMin,
  densifyRoadPath,
} from "./ns/geom.ts";
import {
  encodeColEntry,
  extractRenamedColEntry,
  patchNorthLandneCol,
  relightRidgeDff,
} from "./ns/ridge.ts";
import {
  buildTerrainField,
  type LodTri,
  type TerrainField,
} from "./ns/terrain.ts";
import {
  cleanTunnel,
  type CleanTunnel,
  TUNNEL_SPECS,
} from "./north-tunnels.ts";
import {
  buildNorthRoutesPlan,
  DIRT_BRANCH_KNOTS,
  type NorthRoutesPlan,
} from "./north-routes.ts";
import { generateShoresideHillTrees } from "./ns/trees.ts";

export { HOSP_CENTER, HOSP_RESTART } from "./ns/core.ts";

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
  const verts: Vec3[] = [];
  const uvs: [number, number][] = [];
  const prelit: number[] = [];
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
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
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
    const ux = v1.p[0] - v0.p[0];
    const uy = v1.p[1] - v0.p[1];
    const uz = v1.p[2] - v0.p[2];
    const vx = v2.p[0] - v0.p[0];
    const vy = v2.p[1] - v0.p[1];
    const vz = v2.p[2] - v0.p[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-5) return;
    const [a, b, c] =
      nx * hint[0] + ny * hint[1] + nz * hint[2] >= 0
        ? [v0, v1, v2]
        : [v0, v2, v1];
    tris.push({
      a: addCustomVert(a.p[0], a.p[1], a.p[2], a.uv[0], a.uv[1], a.col, mat + 10),
      b: addCustomVert(b.p[0], b.p[1], b.p[2], b.uv[0], b.uv[1], b.col, mat + 10),
      c: addCustomVert(c.p[0], c.p[1], c.p[2], c.uv[0], c.uv[1], c.col, mat + 10),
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
  const nV = mesh.verts.length;
  const nT = mesh.tris.length;
  const flags = 0x0001002c;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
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
      gdv.setUint16(triStart + i * 8 + 4, usedMatMap.get(mesh.tris[i].mat)!, true);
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
// Grid Meshing, Boundary Zippering & LODistancoast01 Clipping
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
const ROAD_COL_MAT = [1, 4, 4, 2] as const;

function mergeSortedYs(ys: number[]): number[] {
  const s = [...ys].sort((a, b) => a - b);
  const out: number[] = [];
  for (const y of s) {
    if (!out.length || y - out[out.length - 1] > 1.2) out.push(y);
  }
  return out;
}

function uplandColYs(
  x: number,
  yBottom: number,
  yTop: number,
  routes: NorthRoutesPlan,
  extraYs: number[] = [],
): number[] {
  const ys = [
    yBottom,
    lerp(yBottom, yTop, 0.35),
    lerp(yBottom, yTop, 0.7),
    yTop,
  ];
  routes.appendRoadBandYs(x, yBottom, yTop, ys);
  for (const ey of extraYs) {
    if (ey > yBottom + 1.5 && ey < yTop - 1.5) ys.push(ey);
  }
  return mergeSortedYs([
    yBottom,
    ...ys.filter((v) => v > yBottom + 0.5 && v < yTop - 0.5),
    yTop,
  ]);
}

function boundaryColYs(
  x: number,
  field: TerrainField,
  routes: NorthRoutesPlan,
): number[] {
  const [yS] = field.southRimYZ(x);
  const yN = field.northEdgeY(x);
  const ys = Y_FRACS.map((f) => lerp(yS, yN, f));
  routes.appendRoadBandYs(x, yS + 2.0, yN, ys);
  return mergeSortedYs(ys.filter((v) => v >= yS - 0.01 && v <= yN + 0.01));
}

function zipperColumns(
  mb: ReturnType<typeof createMeshBuilder>,
  leftUpper: Vec3[],
  rightUpper: Vec3[],
  skipTri?: (a: Vec3, b: Vec3, c: Vec3) => boolean,
) {
  const y0L = leftUpper[0][1];
  const y1L = leftUpper[leftUpper.length - 1][1];
  const y0R = rightUpper[0][1];
  const y1R = rightUpper[rightUpper.length - 1][1];
  const fracL = (i: number) =>
    (leftUpper[i][1] - y0L) / Math.max(1e-3, y1L - y0L);
  const fracR = (i: number) =>
    (rightUpper[i][1] - y0R) / Math.max(1e-3, y1R - y0R);
  const emit = (a: Vec3, b: Vec3, c: Vec3) => {
    if (!skipTri || !skipTri(a, b, c)) mb.addUpTri(a, b, c, 0);
  };
  let li = 0, ri = 0;
  while (li < leftUpper.length - 1 || ri < rightUpper.length - 1) {
    if (li === leftUpper.length - 1) {
      emit(leftUpper[li], rightUpper[ri], rightUpper[ri + 1]);
      ri++;
    } else if (ri === rightUpper.length - 1) {
      emit(leftUpper[li], rightUpper[ri], leftUpper[li + 1]);
      li++;
    } else if (fracL(li + 1) <= fracR(ri + 1)) {
      emit(leftUpper[li], rightUpper[ri], leftUpper[li + 1]);
      li++;
    } else {
      emit(leftUpper[li], rightUpper[ri], rightUpper[ri + 1]);
      ri++;
    }
  }
}


function zipperRimToRow1(
  mb: ReturnType<typeof createMeshBuilder>,
  rimSlice: Vec3[],
  row1Pts: Vec3[],
  skipTri?: (a: Vec3, b: Vec3, c: Vec3) => boolean,
) {
  const emit = (a: Vec3, b: Vec3, c: Vec3) => {
    if (!skipTri || !skipTri(a, b, c)) mb.addUpTri(a, b, c, 0);
  };
  let bi = 0, ti = 0;
  while (bi < rimSlice.length - 1 || ti < row1Pts.length - 1) {
    if (bi === rimSlice.length - 1) {
      emit(rimSlice[bi], row1Pts[ti + 1], row1Pts[ti]);
      ti++;
    } else if (ti === row1Pts.length - 1) {
      emit(rimSlice[bi], rimSlice[bi + 1], row1Pts[ti]);
      bi++;
    } else if (rimSlice[bi + 1][0] < row1Pts[ti + 1][0] - 1e-3) {
      emit(rimSlice[bi], rimSlice[bi + 1], row1Pts[ti]);
      bi++;
    } else if (row1Pts[ti + 1][0] < rimSlice[bi + 1][0] - 1e-3) {
      emit(rimSlice[bi], row1Pts[ti + 1], row1Pts[ti]);
      ti++;
    } else {
      emit(rimSlice[bi], rimSlice[bi + 1], row1Pts[ti + 1]);
      emit(rimSlice[bi], row1Pts[ti + 1], row1Pts[ti]);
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
  routes: NorthRoutesPlan,
  row1ClearanceFn: (x: number) => number = () => 22.0,
) {
  const corridorPts: Vec3[] = [
    [-280.28, 456.11, 87.5],
    [-295.5, 471.8, 88.0],
    [-310.7, 487.5, 88.5],
    [-325.0, 493.0, 88.0],
    [-343.0, 501.0, 93.5],
    [-355.0, 511.0, 100.5],
    // South approach + underground mountain tunnel (y < 666)
    ...routes.eastTunnelPath.pts.filter((p) => p[1] < 666.0),
  ];
  const pt = (px: number, py: number): Vec3 => {
    const p = mb.pt(px, py);
    return [p[0], p[1], clampCorridorEnvelopeZ(p[0], p[1], p[2], corridorPts)];
  };
  const clampedRimSlice: Vec3[] = [];
  for (let i = 0; i < rimSlice.length; i++) {
    const r = rimSlice[i];
    clampedRimSlice.push([
      r[0],
      r[1],
      clampCorridorEnvelopeZ(r[0], r[1], r[2], corridorPts),
    ]);
    // Subdivide the long straight rim span across eastTunnelPath (-395.3..-329.4)
    // so the rim chord doesn't bridge above the curved tunnel around x=-383.
    if (i < rimSlice.length - 1 && r[0] < -394.0 && rimSlice[i + 1][0] > -331.0) {
      for (const sx of [-384.0, -374.0, -362.0, -351.0, -346.0]) {
        const [sy, sz] = field.southRimYZ(sx);
        clampedRimSlice.push([
          sx,
          sy,
          clampCorridorEnvelopeZ(sx, sy, sz, corridorPts),
        ]);
      }
    }
    // Subdivide the steep Y-step rim span (-263.9 -> -261.9, dY = 46.2m) across the
    // upper tunnel exit bend so no rim chord cuts above (-262, 652.6).
    if (
      i < rimSlice.length - 1 &&
      Math.abs(r[0] - -263.9) < 0.2 &&
      Math.abs(rimSlice[i + 1][0] - -261.9) < 0.2
    ) {
      for (const sx of [-263.5, -263.1, -262.7, -262.3]) {
        const [sy, sz] = field.southRimYZ(sx);
        clampedRimSlice.push([
          sx,
          sy,
          clampCorridorEnvelopeZ(sx, sy, sz, corridorPts),
        ]);
      }
    }
  }

  const cols: Vec3[][] = gridXs.map((x, idx) => {
    const isLeft = idx === 0;
    const isRight = idx === gridXs.length - 1;
    const ys = boundaryColYs(x, field, routes);
    if (isLeft || isRight) {
      return ys.map((y, j) =>
        j === 0
          ? isLeft
            ? clampedRimSlice[0]
            : clampedRimSlice[clampedRimSlice.length - 1]
          : pt(x, y),
      );
    }
    const [yLocalRim] = field.southRimYZ(x);
    const yN = field.northEdgeY(x);
    const clearance = row1ClearanceFn(x);
    const yRow1 = Math.min(
      yN - 22,
      x >= -264 ? yLocalRim + clearance : Math.max(ys[1], yLocalRim + clearance),
    );
    const innerYs = Y_FRACS.slice(1).map((f) =>
      lerp(yRow1, yN, (f - Y_FRACS[1]) / (1.0 - Y_FRACS[1])),
    );
    innerYs[0] = yRow1;
    if (x > -394.0 && x < -240.0) {
      innerYs.push(yLocalRim + 6.0, yLocalRim + 13.0);
    }
    if (x >= -332.0 && x <= -280.0) {
      for (let py = 732.0; py <= 772.0; py += 3.0) {
        if (py > yRow1 + 1.2 && py < yN - 1.2) innerYs.push(py);
      }
    }
    if (x >= -276.0 && x <= -242.0) {
      for (let py = 658.0; py <= 690.0; py += 3.0) {
        if (py > yRow1 + 1.2 && py < yN - 1.2) innerYs.push(py);
      }
    }
    routes.appendRoadBandYs(x, yRow1 + 1.5, yN, innerYs);
    const sorted = mergeSortedYs(innerYs.filter((v) => v >= yLocalRim + 2.0));
    return [pt(x, yLocalRim), ...sorted.map((y) => pt(x, y))];
  });
  for (let c = 0; c < cols.length - 1; c++) {
    zipperColumns(
      mb,
      cols[c].slice(1),
      cols[c + 1].slice(1),
      routes.isPortalCutout,
    );
  }
  zipperRimToRow1(
    mb,
    clampedRimSlice,
    cols.map((col) => col[1]),
    routes.isPortalCutout,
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
      if (!prev || Math.hypot(v[0] - prev[0], v[1] - prev[1]) > 1e-3) {
        clean.push(adjustVert(v));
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
    const toeMask = Math.max(0, Math.min(1, (20.0 - v[2]) / 70.0));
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
  routes: NorthRoutesPlan,
  xs: number[],
  crestPts: Vec3[],
  extraYsPerCol: Map<number, number[]> = new Map(),
) {
  const cols: Vec3[][] = xs.map((x, idx) => {
    const crest = crestPts[idx];
    const yN = field.northEdgeY(x);
    const ys = uplandColYs(x, crest[1], yN, routes, extraYsPerCol.get(idx) ?? []);
    return ys.map((y, j) => (j === 0 ? crest : mb.pt(x, y)));
  });
  for (let c = 0; c < cols.length - 1; c++) {
    zipperColumns(mb, cols[c], cols[c + 1]);
  }
}

// ============================================================================
// Tile Generation
// ============================================================================
const clampCorridorEnvelopeZ = (
  x: number,
  y: number,
  z: number,
  pts: readonly Vec3[],
): number => {
  if (x < -870.0 || x > -235.0 || y < 430.0 || y > 900.0) return z;

  const closestSegZ = (segPts: readonly Vec3[]) => {
    let bestDistSq = Infinity;
    let bestZ = segPts[0][2];
    for (let i = 0; i < segPts.length - 1; i++) {
      const [ax, ay, az] = segPts[i];
      const [bx, by, bz] = segPts[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq > 0
          ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq))
          : 0;
      const px = ax + dx * t;
      const py = ay + dy * t;
      const distSq = (x - px) * (x - px) + (y - py) * (y - py);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestZ = az + (bz - az) * t;
      }
    }
    return { dist: Math.sqrt(bestDistSq), bestZ };
  };

  // South portal approach (y < 492): keep terrain below tunnel mouth roadbed
  const approachPts = pts.filter((p) => p[1] < 492.0);
  let outZ = z;
  if (approachPts.length >= 2) {
    const { dist, bestZ } = closestSegZ(approachPts);
    if (dist <= 30.0) {
      const target = lerp(bestZ - 4.5, outZ, smoothstep(18.0, 30.0, dist));
      outZ = Math.min(outZ, target);
    }
  }

  // Underground mountain tunnel (y >= 496): keep mountain grass ABOVE
  // the +8.5m tunnel ceiling from mouth to mouth, strictly behind the east mouth plane.
  const eastAlong = (x - -256.86) * 0.181 + (y - 673.69) * 0.984;
  if (y >= 496.0 && x <= -252.0 && y <= 676.0 && eastAlong <= -0.25) {
    const roofPts = pts.filter((p) => p[1] >= 494.0 && p[1] <= 668.0);
    if (roofPts.length >= 2) {
      const { dist, bestZ } = closestSegZ(roofPts);
      if (dist <= 24.0) {
        const target = lerp(bestZ + 12.7, outZ, smoothstep(14.0, 24.0, dist));
        outZ = Math.max(outZ, target);
      }
    }
  }

  return outZ;
};

function generateAllTiles(
  field: TerrainField,
  routes: NorthRoutesPlan,
  terrainDonorMatChunks: Uint8Array[],
  roadDonorMatChunks: Uint8Array[],
  dirtRoadPolys: Vec3[][] = [],
): TileBuild[] {
  const rim = field.southRim;
  const idxOf = (approxX: number): number => {
    let best = Infinity, bestI = -1;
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

  const pCrest42 = field.lodCrestPt(x42);
  const pCrestPeak = field.lodCrestPt(field.lodNWPeak[0]);
  const pCrest80 = field.lodCrestPt(x80);
  const pCrest239 = field.lodCrestPt(x239);
  const pCrest390 = field.lodCrestPt(x390);
  const pCrest541 = field.lodCrestPt(x541);
  const pCrest690 = field.lodCrestPt(x690);
  const pCrest825 = field.lodCrestPt(x825);
  const corridorPts: Vec3[] = [
    [-280.28, 456.11, 87.5],
    [-295.5, 471.8, 88.0],
    [-310.7, 487.5, 88.5],
    [-325.0, 493.0, 88.0],
    [-343.0, 501.0, 93.5],
    [-355.0, 511.0, 100.5],
    // South approach + underground mountain tunnel (y < 666)
    ...routes.eastTunnelPath.pts.filter((p) => p[1] < 666.0),
  ];
  const builds: TileBuild[] = [];

  const PLUG_ORIGIN: Vec3 = [-286.0, 650.9, 163.0];
  builds.push(
    makeTile(
      "nshore_plug",
      PLUG_ORIGIN,
      terrainDonorMatChunks,
      false,
      (mb) => {
        // Grass earthslide blocking vehicles inside the upper tunnel while leaving
        // a 1.8m walkable overgrown footpath along the south shoulder (Y_local in [-9.6, -7.8]).
        const w = (lx: number, ly: number, lz: number): Vec3 => [
          PLUG_ORIGIN[0] + lx,
          PLUG_ORIGIN[1] + ly,
          PLUG_ORIGIN[2] + lz,
        ];
        const quad = (
          a: Vec3,
          b: Vec3,
          c: Vec3,
          d: Vec3,
          hint: Vec3,
          up = false,
        ) => {
          if (up) {
            mb.addUpTri(a, b, c, 0);
            mb.addUpTri(a, c, d, 0);
          } else {
            mb.addOrientedTri(a, b, c, hint, 0, false);
            mb.addOrientedTri(a, c, d, hint, 0, false);
          }
        };

        // Match tunnel grade (+0.111 Z per +1 X from 162.43 at lx=-6 to 164.09 at lx=+9)
        const slopeZ = (lx: number): number => 0.111 * lx;

        // Main car-blocking grass mound across Y_local in [-7.8, +9.6]
        const xs = [-6.0, -3.8, -0.8, 2.2, 4.2, 9.0];
        const zs = [
          slopeZ(-6.0) - 0.35,
          slopeZ(-3.8) + 3.6,
          slopeZ(-0.8) + 3.9,
          slopeZ(2.2) + 3.6,
          slopeZ(4.2) + 3.3,
          slopeZ(9.0) - 0.35,
        ];
        const hints: Vec3[] = [
          [-1, 0, 0.5],
          [0, 0, 1],
          [0, 0, 1],
          [0, 0, 1],
          [1, 0, 0.5],
        ];
        for (let i = 0; i < xs.length - 1; i++) {
          quad(
            w(xs[i], -7.8, zs[i]),
            w(xs[i], 9.6, zs[i]),
            w(xs[i + 1], 9.6, zs[i + 1]),
            w(xs[i + 1], -7.8, zs[i + 1]),
            hints[i],
            i >= 1 && i <= 3,
          );
        }

        // Gentle walkable footpath along south wall (Y_local in [-9.6, -7.8])
        const fxs = [-6.0, -1.0, 4.0, 9.0];
        const fzs = [
          slopeZ(-6.0) - 0.35,
          slopeZ(-1.0) + 0.85,
          slopeZ(4.0) + 0.55,
          slopeZ(9.0) - 0.35,
        ];
        for (let i = 0; i < fxs.length - 1; i++) {
          quad(
            w(fxs[i], -9.6, fzs[i]),
            w(fxs[i], -7.8, fzs[i]),
            w(fxs[i + 1], -7.8, fzs[i + 1]),
            w(fxs[i + 1], -9.6, fzs[i + 1]),
            [0, 0, 1],
            true,
          );
        }

        // Steep inner grass wall at Y_local = -7.8 separating footpath from mound
        const fzAt = (x: number): number => {
          for (let i = 0; i < fxs.length - 1; i++) {
            if (x <= fxs[i + 1]) {
              const t = Math.max(0, Math.min(1, (x - fxs[i]) / (fxs[i + 1] - fxs[i])));
              return lerp(fzs[i], fzs[i + 1], t);
            }
          }
          return fzs[fzs.length - 1];
        };
        for (let i = 0; i < xs.length - 1; i++) {
          quad(
            w(xs[i], -7.8, fzAt(xs[i])),
            w(xs[i], -7.8, zs[i]),
            w(xs[i + 1], -7.8, zs[i + 1]),
            w(xs[i + 1], -7.8, fzAt(xs[i + 1])),
            [0, -1, 0.2],
          );
        }
      },
    ),
  );
  // Tile 1..10c/n close-range ground tiles
  builds.push(
    makeTile(
      "nshore_gnd01",
      [-692.0, 778.0, 140.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const dirtBranchPts = densifyRoadPath(DIRT_BRANCH_KNOTS.slice(6), 6.0).pts;
        const wRim = field.westRim.map((pt): Vec3 => {
          let mz = pt[2];
          for (const rp of routes.westTunnelPath.pts) {
            const d = Math.hypot(pt[0] - rp[0], pt[1] - rp[1]);
            if (d < 22.0) {
              const w = 1.0 - Math.max(0, Math.min(1, (d - 12.0) / 10.0));
              mz = Math.max(mz, lerp(mz, rp[2] + 15.5, w));
            }
          }
          // Match dirt-road trench elevation along the west rim seam
          let bestD = Infinity;
          let bestZ = mz;
          for (let k = 0; k < dirtBranchPts.length - 1; k++) {
            const a = dirtBranchPts[k], b = dirtBranchPts[k + 1];
            const dx = b[0] - a[0], dy = b[1] - a[1];
            const lenSq = dx * dx + dy * dy;
            const t = lenSq > 0 ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq)) : 0;
            const d = Math.hypot(pt[0] - (a[0] + dx * t), pt[1] - (a[1] + dy * t));
            if (d < bestD) { bestD = d; bestZ = a[2] + (b[2] - a[2]) * t; }
          }
          if (bestD < 13.0) {
            const w = 1.0 - smoothstep(5.0, 13.0, bestD);
            mz = lerp(mz, bestZ - 0.30, w);
          }
          return [pt[0], pt[1], mz];
        });
        // Westward skirt tucked 8m into landpart_mount44 to seal any seam gaps
        const wRimSkirt = wRim.map((pt): Vec3 => [pt[0] - 8.0, pt[1], pt[2] - 8.0]);
        for (let i = 0; i < wRim.length - 1; i++) {
          mb.addUpTri(wRimSkirt[i], wRim[i], wRim[i + 1], 0);
          mb.addUpTri(wRimSkirt[i], wRim[i + 1], wRimSkirt[i + 1], 0);
        }
        const x0 = rim[i754][0];
        const col0Pts: Vec3[] = boundaryColYs(x0, field, routes).map((y, j) => {
          const pt = j === 0 ? rim[i754] : mb.pt(x0, y);
          return [
            pt[0],
            pt[1],
            clampCorridorEnvelopeZ(pt[0], pt[1], pt[2], corridorPts),
          ];
        });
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
        const gnd01BaseXs = [
          rim[i754][0],
          -746.0,
          -738.0,
          -730.0,
          -725.0,
          -719.0,
          -713.0,
          -706.0,
          rim[i754 + 1][0],
          -697.0,
          -688.0,
          -677.0,
          rim[i754 + 2][0],
          rim[i597][0],
        ].sort((a, b) => a - b);
        const gnd01GridXs = gnd01BaseXs.filter(
          (x, idx) => idx === 0 || x - gnd01BaseXs[idx - 1] > 1.0,
        );
        buildValleyTileGrid(
          mb,
          rim.slice(i754, i597 + 1),
          gnd01GridXs,
          field,
          routes,
        );
      },
    ),
  );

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
          routes,
        );
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_gnd03",
      [-320.0, 560.0, 120.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const approachXs = [
          rim[i395][0],
          -384.0,
          -374.0,
          -362.0,
          -351.0,
          -346.0,
          -329.38,
          -312.0,
          -300.0,
          -298.0,
          -296.0,
          -294.0,
          -280.0,
          -263.9,
          -260.0,
          -256.0,
          -253.0,
        ];
        const approachYs = [
          445.0, 480.0, 493.0, 502.0, 510.0, 520.0, 535.0, 550.0, 565.0, 580.0,
          595.0, 610.0, 622.0, 631.0, 636.0, 652.0, 662.0, 668.0, 671.0, 674.0,
          677.0, 680.0,
        ];
        const clampPt = (pt: Vec3): Vec3 => [
          pt[0],
          pt[1],
          clampCorridorEnvelopeZ(pt[0], pt[1], pt[2], corridorPts),
        ];
        const appCols: Vec3[][] = approachXs.map((x) => {
          const [yRimX] = field.southRimYZ(x);
          const ys = approachYs.filter((y) => y < yRimX - 1.5);
          return [
            ...ys.map((y) => clampPt(mb.pt(x, y))),
            clampPt(mb.pt(x, yRimX)),
          ];
        });
        const skipSouthPortalWall = (a: Vec3, b: Vec3, c: Vec3) => {
          const cx = (a[0] + b[0] + c[0]) / 3;
          const cy = (a[1] + b[1] + c[1]) / 3;
          const minY = Math.min(a[1], b[1], c[1]);
          const maxY = Math.max(a[1], b[1], c[1]);
          // Cut out the transition strip right across the open south tunnel mouth
          return minY < 494.0 && maxY >= 494.0 && cx >= -332.0 && cx <= -294.0 && cy >= 480.0 && cy <= 502.0;
        };
        for (let c = 0; c < appCols.length - 1; c++) {
          zipperColumns(
            mb,
            appCols[c],
            appCols[c + 1],
            (a, b, cPt) =>
              skipSouthPortalWall(a, b, cPt) ||
              routes.isPortalCutout(a, b, cPt),
          );
        }
      }),
    );

  builds.push(
    makeTile(
      "nshore_gnd03n",
      [-295.0, 770.0, 155.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        buildValleyTileGrid(
          mb,
          rim.slice(i395, i194 + 1),
          [
            rim[i395][0],
            -384.0,
            -374.0,
            -362.0,
            -351.0,
            -346.0,
            -329.38,
            -312.0,
            -304.0,
            -300.0,
            -298.0,
            -296.0,
            -294.0,
            -292.0,
            -288.0,
            -280.0,
            -272.0,
            -267.5,
            -263.9,
            -263.1,
            -262.5,
            -261.9,
            -260.0,
            -259.5,
            -256.0,
            -253.0,
            -249.5,
            -247.0,
            -245.3,
            -244.0,
            -236.0,
            -214.0,
            -204.0,
            rim[i194][0],
          ],
          field,
          routes,
          (x) => (x >= -264 ? 2.5 : 22.0),
        );
      }),
    );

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
            for (let k = 0; k < nwPts.length - 1; k++) {
              mb.addUpTri(pB, nwPts[k + 1], nwPts[k], 0);
            }
            if (!pC) {
              throw new Error(
                "Missing SE boundary vertex on clipped lodGrass in nshore_gnd04",
              );
            }
            mb.addUpTri(pB, pC, pCrest42, 0);
          } else {
            for (let k = 1; k < poly.length - 1; k++) {
              mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
            }
          }
        }

        const nwCols: Vec3[][] = nwXs.map((x, idx) =>
          uplandColYs(x, nwPts[idx][1], field.northEdgeY(x), routes).map(
            (y, j) => (j === 0 ? nwPts[idx] : mb.pt(x, y)),
          ),
        );
        for (let c = 0; c < nwCols.length - 1; c++) {
          zipperColumns(mb, nwCols[c], nwCols[c + 1]);
        }

        const [yRimNW, zRimNW] = field.southRimYZ(field.lodNWStart[0]);
        const pRimNW: Vec3 = [field.lodNWStart[0], yRimNW, zRimNW];
        const colWest = boundaryColYs(x194, field, routes).map((y, j) =>
          j === 0 ? rim[i194] : mb.pt(x194, y),
        );
        const colMid179: Vec3[] = [
          rim[i179],
          ...uplandColYs(
            rim[i179][0],
            rim[i179][1] + 12.0,
            field.northEdgeY(rim[i179][0]),
            routes,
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
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_gnd05",
      [19.0, 880.0, 100.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x42, x80)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }
        for (const poly of collectClippedCliffPolys(field, x42, x80)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.4, -0.9, 0.3],
              1,
              true,
            );
          }
        }
        buildUplandStrip(
          mb,
          field,
          routes,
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

  builds.push(
    makeTile(
      "nshore_gnd06",
      [160.0, 910.0, 100.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x80, x239)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }
        for (const poly of collectClippedCliffPolys(field, x80, x239)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.2, -0.95, 0.3],
              1,
              true,
            );
          }
        }
        buildUplandStrip(
          mb,
          field,
          routes,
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

  builds.push(
    makeTile(
      "nshore_gnd07",
      [315.0, 930.0, 100.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x239, x390)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }
        for (const poly of collectClippedCliffPolys(field, x239, x390)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.1, -0.95, 0.3],
              1,
              true,
            );
          }
        }
        const xs7 = [x239, 266.0, 276.0, 288.0, 316.0, 348.0, x390];
        const crest7 = xs7.map((x, idx) =>
          idx === 0
            ? pCrest239
            : idx === xs7.length - 1
              ? pCrest390
              : field.lodCrestPt(x),
        );
        const extra7 = new Map<number, number[]>();
        for (let i = 1; i <= 5; i++) {
          extra7.set(i, [908.0, 944.0, 960.0, 974.0, 1020.0]);
        }
        buildUplandStrip(mb, field, routes, xs7, crest7, extra7);
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_gnd08c",
      [465.0, 825.0, 85.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x390, x541)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }
        for (const poly of collectClippedCliffPolys(field, x390, x541)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [0.0, -0.95, 0.3],
              1,
              true,
            );
          }
        }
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
          routes,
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

  builds.push(
    makeTile(
      "nshore_gnd09c",
      [615.0, 850.0, 85.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x541, x690)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }
        for (const poly of collectClippedCliffPolys(field, x541, x690)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [-0.2, -0.95, 0.3],
              1,
              true,
            );
          }
        }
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
        const xs9 = [x541, 560.0, 580.0, 600.0, 615.0, 630.0, 645.0, 660.0, 675.0, x690];
        buildUplandStrip(
          mb,
          field,
          routes,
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

  builds.push(
    makeTile(
      "nshore_gnd10c",
      [764.0, 895.0, 85.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        for (const poly of collectClippedLodPolys(field, x690, x838)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addUpTri(poly[0], poly[k], poly[k + 1], 0);
          }
        }
        for (const poly of collectClippedCliffPolys(field, x690, x838)) {
          for (let k = 1; k < poly.length - 1; k++) {
            mb.addOrientedTri(
              poly[0],
              poly[k],
              poly[k + 1],
              [-0.4, -0.9, 0.3],
              1,
              true,
            );
          }
        }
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
        const xs10 = [x690, 705.0, 725.0, 745.0, 758.0, 780.0, 805.0, x825];
        buildUplandStrip(
          mb,
          field,
          routes,
          xs10,
          xs10.map((x, idx) =>
            idx === 0
              ? pCrest690
              : idx === xs10.length - 1
                ? pCrest825
                : field.lodCrestPt(x),
          ),
        );
      },
    ),
  );

  const emitStub = (
    mb: MeshBuilder,
    start: Vec3,
    dir: [number, number],
    len: number,
  ) => {
    const dl = Math.hypot(dir[0], dir[1]) || 1;
    const tx = dir[0] / dl, ty = dir[1] / dl;
    const lx = -ty, ly = tx;
    const hwRoad = 10.8;
    const hwWalk = 13.0;
    const col = 0xffb8b8b8;
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const s0 = (i / steps) * len;
      const s1 = ((i + 1) / steps) * len;
      const p0x = start[0] + tx * s0, p0y = start[1] + ty * s0, z0 = start[2];
      const p1x = start[0] + tx * s1, p1y = start[1] + ty * s1, z1 = start[2];
      const quad = (w0: number, w1: number, dz: number, mat: number) => {
        const a0: Vec3 = [p0x + lx * w0, p0y + ly * w0, z0 + dz];
        const b0: Vec3 = [p0x + lx * w1, p0y + ly * w1, z0 + dz];
        const b1: Vec3 = [p1x + lx * w1, p1y + ly * w1, z1 + dz];
        const a1: Vec3 = [p1x + lx * w0, p1y + ly * w0, z1 + dz];
        mb.addTexturedTri({ p: a0, uv: [0, 0], col }, { p: b0, uv: [1, 0], col }, { p: b1, uv: [1, 1], col }, [0, 0, 1], mat);
        mb.addTexturedTri({ p: a0, uv: [0, 0], col }, { p: b1, uv: [1, 1], col }, { p: a1, uv: [0, 1], col }, [0, 0, 1], mat);
      };
      quad(-hwRoad, hwRoad, 0.0, 0);
      quad(-hwWalk, -hwRoad, 0.16, 2);
      quad(hwRoad, hwWalk, 0.16, 2);
    }
  };

  // Northwest mainland stub (toward Newark / Philadelphia, branching clear north of westTunnelPath)
  builds.push(
    makeTile("nshore_stubnw", [-246.0, 820.0, 167.5], roadDonorMatChunks, false, (mb) => {
      emitStub(mb, [-230.5, 807.0, 167.5], [-0.768, 0.640], 40.0);
    }),
  );

  // Northeast mainland stub (toward Albany / Boston, seated on solid nshore_gnd10n east of Asylum)
  builds.push(
    makeTile("nshore_stubne", [892.0, 1252.0, 189.54], roadDonorMatChunks, false, (mb) => {
      emitStub(mb, [865.0, 1236.0, 189.54], [0.857, 0.514], 62.0);
    }),
  );

  const emitBeachQuad = (mb: MeshBuilder, a0: Vec3, b0: Vec3, b1: Vec3, a1: Vec3, mat: number) => {
    const col = 0xffb8b8b8;
    mb.addTexturedTri({ p: a0, uv: [0, 0], col }, { p: b0, uv: [1, 0], col }, { p: b1, uv: [1, 1], col }, [0, 0, 1], mat);
    mb.addTexturedTri({ p: a0, uv: [0, 0], col }, { p: b1, uv: [1, 1], col }, { p: a1, uv: [0, 1], col }, [0, 0, 1], mat);
  };

  // Asylum east/north coastal bluffs + shoreline beaches (outside nshore_gnd10n X=934.6, Y=1285.0)
  builds.push(
    makeTile("nshore_beach1", [970.0, 1120.0, 95.0], roadDonorMatChunks, false, (mb) => {
      const yRows = [960.0, 1040.0, 1120.0, 1200.0, 1285.0];
      for (let i = 0; i < yRows.length - 1; i++) {
        const y0 = yRows[i], y1 = yRows[i + 1];
        emitBeachQuad(mb, [934.6, y0, 189.0], [975.0, y0, 4.0], [975.0, y1, 4.0], [934.6, y1, 189.0], 6);
        emitBeachQuad(mb, [975.0, y0, 4.0], [1008.0, y0, -1.8], [1008.0, y1, -1.8], [975.0, y1, 4.0], 5);
      }
    }),
  );
  builds.push(
    makeTile("nshore_beach1n", [812.0, 1320.0, 95.0], roadDonorMatChunks, false, (mb) => {
      const xCols = [690.0, 770.0, 850.0, 934.6];
      for (let i = 0; i < xCols.length - 1; i++) {
        const x0 = xCols[i], x1 = xCols[i + 1];
        emitBeachQuad(mb, [x0, 1285.0, 189.0], [x1, 1285.0, 189.0], [x1, 1325.0, 4.0], [x0, 1325.0, 4.0], 6);
        emitBeachQuad(mb, [x0, 1325.0, 4.0], [x1, 1325.0, 4.0], [x1, 1355.0, -1.8], [x0, 1355.0, -1.8], 5);
      }
    }),
  );

  // Eastern shore bay beaches following exact cliff-base contour (Z = 4.2 -> -1.8 into bay)
  const bayPts: [number, number][] = [
    [240.0, 748.0],
    [360.0, 735.0],
    [480.0, 725.0],
    [600.0, 720.0],
    [720.0, 760.0],
    [840.0, 825.0],
  ];
  builds.push(
    makeTile("nshore_beach2", [360.0, 715.0, 1.0], roadDonorMatChunks, false, (mb) => {
      for (let i = 0; i < 3; i++) {
        const [x0, y0] = bayPts[i];
        const [x1, y1] = bayPts[i + 1];
        emitBeachQuad(mb, [x0, y0, 4.2], [x1, y1, 4.2], [x1, y1 - 40.0, -1.8], [x0, y0 - 40.0, -1.8], 5);
      }
    }),
  );
  builds.push(
    makeTile("nshore_beach3", [720.0, 750.0, 1.0], roadDonorMatChunks, false, (mb) => {
      for (let i = 3; i < bayPts.length - 1; i++) {
        const [x0, y0] = bayPts[i];
        const [x1, y1] = bayPts[i + 1];
        emitBeachQuad(mb, [x0, y0, 4.2], [x1, y1, 4.2], [x1, y1 - 40.0, -1.8], [x0, y0 - 40.0, -1.8], 5);
      }
    }),
  );

  builds.push(
    makeTile(
      "nshore_app01",
      [-345.0, 425.0, 95.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const appXs = [
          -430.0, -420.0, -410.0, -390.0, -370.0, -360.0,
          -350.0, -330.0, -320.0, -310.0, -295.0,
        ];
        const curbKnots: [number, number, number][] = [
          [-430.0, 364.88, 88.41],
          [-420.0, 363.63, 89.12],
          [-410.0, 362.65, 89.26],
          [-390.0, 362.24, 88.28],
          [-370.0, 363.62, 86.80],
          [-360.0, 365.90, 85.14],
          [-350.0, 368.97, 82.97],
          [-330.0, 372.43, 80.84],
          [-320.0, 375.15, 79.10],
          [-310.0, 377.26, 78.16],
          [-295.0, 377.70, 77.82],
        ];
        const southEdgeYZ = (x: number): [number, number] => {
          for (let i = 0; i < curbKnots.length - 1; i++) {
            const [x0, y0, z0] = curbKnots[i];
            const [x1, y1, z1] = curbKnots[i + 1];
            if (x <= x1) {
              const t = Math.max(0, Math.min(1, (x - x0) / (x1 - x0)));
              return [lerp(y0, y1, t), lerp(z0, z1, t)];
            }
          }
          const last = curbKnots[curbKnots.length - 1];
          return [last[1], last[2]];
        };

        const rowFracs = [0.0, 0.04, 0.08, 0.14, 0.22, 0.35, 0.5, 0.7, 0.85, 1.0];
        const grid: Vec3[][] = appXs.map((x) => {
          const [yS, zS] = southEdgeYZ(x);
          const [yRim, zRim] = field.southRimYZ(x);
          const blend = Math.max(
            0,
            Math.min(1, (x - -375.0) / (-317.0 - -375.0)),
          );
          const yN = lerp(yRim, 432.45, blend);
          const zN = lerp(Math.min(zRim, 122.0), 87.67, blend);
          return rowFracs.map((f) => {
            const wy = lerp(yS, yN, f);
            // Keep x=-295 flush with t_junction_4x4_2 + rd_Road2C50 west sidewalk outer edge
            const wz =
              x >= -295.1
                ? wy <= 382.45
                  ? 77.82
                  : lerp(77.82, 87.67, (wy - 382.45) / (432.45 - 382.45))
                : lerp(zS, zN, f);
            return [x, wy, clampCorridorEnvelopeZ(x, wy, wz, corridorPts)];
          });
        });

        const skipAppPortal = (a: Vec3, b: Vec3, c: Vec3) => {
          const cx = (a[0] + b[0] + c[0]) / 3;
          const cy = (a[1] + b[1] + c[1]) / 3;
          const minY = Math.min(a[1], b[1], c[1]);
          const maxY = Math.max(a[1], b[1], c[1]);
          return minY < 496.0 && maxY >= 494.0 && cx >= -350.0 && cx <= -330.0 && cy >= 486.0 && cy <= 510.0;
        };
        for (let c = 0; c < grid.length - 1; c++) {
          for (let r = 0; r < rowFracs.length - 1; r++) {
            const p00 = grid[c][r];
            const p10 = grid[c + 1][r];
            const p11 = grid[c + 1][r + 1];
            const p01 = grid[c][r + 1];
            if (!skipAppPortal(p00, p10, p11)) mb.addUpTri(p00, p10, p11, 0);
            if (!skipAppPortal(p00, p11, p01)) mb.addUpTri(p00, p11, p01, 0);
          }
        }
        // See: https://youtu.be/7o4EI_-5reA
        // East flank of southern tunnel approach (-265.0 to -263.9, outside rd_Road2C50 east sidewalk)
        const eastXs = [-265.0, -263.9];
        const eastGrid: Vec3[][] = eastXs.map((x) =>
          rowFracs.map((f) => [x, lerp(382.45, 432.45, f), lerp(77.82, 87.67, f)]),
        );
        for (let r = 0; r < rowFracs.length - 1; r++) {
          mb.addUpTri(eastGrid[0][r], eastGrid[1][r], eastGrid[1][r + 1], 0);
          mb.addUpTri(
            eastGrid[0][r],
            eastGrid[1][r + 1],
            eastGrid[0][r + 1],
            0,
          );
        }
      },
    ),
  );

  // Denser LODnshorgnd grid (drawDist=2000)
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
          -384.0,
          -374.0,
          -362.0,
          -351.0,
          -346.0,
          -329.38,
          -295.0,
          -280.0,
          -263.9,
          -263.1,
          -262.5,
          -261.9,
          -259.5,
          -244.0,
          -236.0,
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
        const lodFracs = [0.0, 0.03, 0.08, 0.16, 0.33, 0.5, 0.67, 0.84, 1.0];
        const lodSouthY = (x: number): number =>
          x <= -167.45 ? field.southRimYZ(x)[0] : field.lodCrestPt(x)[1];
        const clampPt = (pt: Vec3): Vec3 => [
          pt[0],
          pt[1],
          clampCorridorEnvelopeZ(pt[0], pt[1], pt[2] - 1.5, corridorPts),
        ];

        for (let c = 0; c < lodXs.length - 1; c++) {
          const x0 = lodXs[c];
          const x1 = lodXs[c + 1];
          const ys0 = lodSouthY(x0);
          const yn0 = field.northEdgeY(x0);
          const ys1 = lodSouthY(x1);
          const yn1 = field.northEdgeY(x1);

          for (let r = 0; r < lodFracs.length - 1; r++) {
            const p0 = clampPt(mb.pt(x0, lerp(ys0, yn0, lodFracs[r])));
            const p1 = clampPt(mb.pt(x1, lerp(ys1, yn1, lodFracs[r])));
            const p2 = clampPt(mb.pt(x1, lerp(ys1, yn1, lodFracs[r + 1])));
            const p3 = clampPt(mb.pt(x0, lerp(ys0, yn0, lodFracs[r + 1])));
            if (!routes.isPortalCutout(p0, p1, p2)) mb.addUpTri(p0, p1, p2, 0);
            if (!routes.isPortalCutout(p0, p2, p3)) mb.addUpTri(p0, p2, p3, 0);
          }
        }
      },
    ),
  );

  // Route & tunnel connector tiles from north-routes.ts
  for (const rSpec of routes.routeTileSpecs()) {
    builds.push(
      makeTile(rSpec.name, rSpec.origin, roadDonorMatChunks, true, (mb) => {
        rSpec.build(mb, field);
      }),
    );
  }

  // Dirt access road from Cochrane Dam service road up to telepole03 + north branch
  if (dirtRoadPolys.length > 0) {
    const samplePolyZ = (poly: Vec3[], wx: number, wy: number): number => {
      let bestDist = Infinity;
      let bestZ = 0;
      for (let k = 0; k < poly.length - 1; k++) {
        const a = poly[k];
        const b = poly[k + 1];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const lenSq = dx * dx + dy * dy;
        const t = lenSq > 0 ? Math.max(0, Math.min(1, ((wx - a[0]) * dx + (wy - a[1]) * dy) / lenSq)) : 0;
        const px = a[0] + dx * t;
        const py = a[1] + dy * t;
        const d = Math.hypot(wx - px, wy - py);
        if (d < bestDist) {
          bestDist = d;
          bestZ = a[2] + (b[2] - a[2]) * t;
        }
      }
      return bestZ;
    };

    const emitDirtRibbon = (
      mb: ReturnType<typeof createMeshBuilder>,
      pts: Vec3[],
      isBranch: boolean,
    ) => {
      if (pts.length < 2) return;
      const W_DIRT = 2.5;
      const W_EDGE = 4.2;
      const UP: Vec3 = [0, 0, 1];
      const COL_DIRT = 0xff686868;
      const COL_SKIRT = 0xff585858;
      let accS = 0;
      const tangents: [number, number][] = pts.map((_, i) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy) || 1;
        return [dx / len, dy / len];
      });
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const seg = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const v0 = accS / 4.0;
        const v1 = (accS + seg) / 4.0;
        accS += seg;
        const n0L: [number, number] = [-tangents[i][1], tangents[i][0]];
        const n1L: [number, number] = [-tangents[i + 1][1], tangents[i + 1][0]];

        // Taper branch start/end slightly so junctions feather cleanly without protruding edges
        const dz0 = isBranch && i === 0 ? 0.03 : (isBranch && i === pts.length - 2 ? 0.04 : 0.06);
        const dz1 = isBranch && i === pts.length - 2 ? -0.08 : 0.06;

        const branchZ = (wx: number, wy: number, baseZ: number, idx: number): number => {
          if (!isBranch || idx >= 3) return baseZ;
          const mainZ = samplePolyZ(dirtRoadPolys[0], wx, wy) + 0.03;
          const w = idx === 0 ? 0.0 : idx === 1 ? 0.5 : 0.85;
          return lerp(mainZ, baseZ, w);
        };

        const mainEndBlendZ = (wx: number, wy: number, baseZ: number): number => {
          if (isBranch || wx <= -304.0) return baseZ;
          const t = Math.max(0, Math.min(1, (wx - -304.0) / (-292.5 - -304.0)));
          const swZ = 78.32 + (wy - 385.0) * 0.197 + 0.015;
          return lerp(baseZ, swZ, t * t * (3 - 2 * t));
        };

        const c0: Vec3 = [p0[0], p0[1], mainEndBlendZ(p0[0], p0[1], branchZ(p0[0], p0[1], p0[2] + dz0 + 0.02, i))];
        const c1: Vec3 = [p1[0], p1[1], mainEndBlendZ(p1[0], p1[1], branchZ(p1[0], p1[1], p1[2] + dz1 + 0.02, i + 1))];
        const lD0x = p0[0] + n0L[0] * W_DIRT;
        const lD0y = p0[1] + n0L[1] * W_DIRT;
        const rD0x = p0[0] - n0L[0] * W_DIRT;
        const rD0y = p0[1] - n0L[1] * W_DIRT;
        const lD1x = p1[0] + n1L[0] * W_DIRT;
        const lD1y = p1[1] + n1L[1] * W_DIRT;
        const rD1x = p1[0] - n1L[0] * W_DIRT;
        const rD1y = p1[1] - n1L[1] * W_DIRT;
        const lD0: Vec3 = [lD0x, lD0y, mainEndBlendZ(lD0x, lD0y, branchZ(lD0x, lD0y, p0[2] + dz0, i))];
        const lD1: Vec3 = [lD1x, lD1y, mainEndBlendZ(lD1x, lD1y, branchZ(lD1x, lD1y, p1[2] + dz1, i + 1))];
        const rD0: Vec3 = [rD0x, rD0y, mainEndBlendZ(rD0x, rD0y, branchZ(rD0x, rD0y, p0[2] + dz0, i))];
        const rD1: Vec3 = [rD1x, rD1y, mainEndBlendZ(rD1x, rD1y, branchZ(rD1x, rD1y, p1[2] + dz1, i + 1))];
        const skirtDrop0 = !isBranch && p0[0] > -312.0 && p0[0] < -296.0 ? 6.0 : 0.35;
        const skirtDrop1 = !isBranch && p1[0] > -312.0 && p1[0] < -296.0 ? 6.0 : 0.35;
        const lE0x = p0[0] + n0L[0] * W_EDGE, lE0y = p0[1] + n0L[1] * W_EDGE;
        const lE1x = p1[0] + n1L[0] * W_EDGE, lE1y = p1[1] + n1L[1] * W_EDGE;
        const rE0x = p0[0] - n0L[0] * W_EDGE, rE0y = p0[1] - n0L[1] * W_EDGE;
        const rE1x = p1[0] - n1L[0] * W_EDGE, rE1y = p1[1] - n1L[1] * W_EDGE;
        const lE0: Vec3 = [lE0x, lE0y, mainEndBlendZ(lE0x, lE0y, p0[2]) - skirtDrop0];
        const lE1: Vec3 = [lE1x, lE1y, mainEndBlendZ(lE1x, lE1y, p1[2]) - skirtDrop1];
        const rE0: Vec3 = [rE0x, rE0y, mainEndBlendZ(rE0x, rE0y, p0[2]) - skirtDrop0];
        const rE1: Vec3 = [rE1x, rE1y, mainEndBlendZ(rE1x, rE1y, p1[2]) - skirtDrop1];

        const addQuad = (a0: Vec3, b0: Vec3, b1: Vec3, a1: Vec3, u0: number, u1: number, col: number, mat: number) => {
          mb.addTexturedTri({ p: a0, uv: [v0, u0], col }, { p: b0, uv: [v0, u1], col }, { p: b1, uv: [v1, u1], col }, UP, mat);
          mb.addTexturedTri({ p: a0, uv: [v0, u0], col }, { p: b1, uv: [v1, u1], col }, { p: a1, uv: [v1, u0], col }, UP, mat);
        };
        addQuad(lD0, c0, c1, lD1, 0, 0.5, COL_DIRT, 5);
        addQuad(c0, rD0, rD1, c1, 0.5, 1.0, COL_DIRT, 5);
        if (!(isBranch && i < 2)) {
          addQuad(lE0, lD0, lD1, lE1, 1.0, 0.0, COL_SKIRT, 6);
          addQuad(rD0, rE0, rE1, rD1, 0.0, 1.0, COL_SKIRT, 6);
        }
      }
    };

    const mainPts = dirtRoadPolys[0] ?? [];
    const branchPts = dirtRoadPolys.slice(1);
    const splitIdx = mainPts.findIndex((p) => p[0] >= -650.0);
    const westMain = splitIdx > 1 ? mainPts.slice(0, splitIdx + 1) : mainPts;
    const eastMain = splitIdx > 1 ? mainPts.slice(splitIdx) : [];

    builds.push(
      makeTile("nshore_dirt", [-820.0, 565.0, 110.0], roadDonorMatChunks, true, (mb) => {
        if (westMain.length >= 2) emitDirtRibbon(mb, westMain, false);
      }),
    );
    if (eastMain.length >= 2) {
      builds.push(
        makeTile("nshore_dirt3", [-465.0, 445.0, 110.0], roadDonorMatChunks, true, (mb) => {
          emitDirtRibbon(mb, eastMain, false);
        }),
      );
    }
    if (branchPts.length > 0) {
      builds.push(
        makeTile("nshore_dirt2", [-855.0, 720.0, 125.0], roadDonorMatChunks, true, (mb) => {
          branchPts.forEach((poly) => emitDirtRibbon(mb, poly, true));
        }),
      );
    }
  }

  return builds;
}

// ============================================================================
// Verification & File Merging
// ============================================================================
function pointInTri2D(
  px: number,
  py: number,
  a: Vec3,
  b: Vec3,
  c: Vec3,
): number | null {
  const v0x = c[0] - a[0];
  const v0y = c[1] - a[1];
  const v1x = b[0] - a[0];
  const v1y = b[1] - a[1];
  const v2x = px - a[0];
  const v2y = py - a[1];
  const den = v0x * v1y - v1x * v0y;
  if (Math.abs(den) < 1e-8) return null;
  const u = (v2x * v1y - v1x * v2y) / den;
  const v = (v0x * v2y - v2x * v0y) / den;
  if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
    return a[2] + u * (c[2] - a[2]) + v * (b[2] - a[2]);
  }
  return null;
}

function verifySeamsAndGeometry(
  builds: TileBuild[],
  field: TerrainField,
  routes: NorthRoutesPlan,
): void {
  const nonLodGnd = builds.filter((b) => !b.lod && !b.isRoad && b.name !== "nshore_plug");
  const seamPairs: [string, string[]][] = [
    ["nshore_gnd01", ["nshore_gnd02"]],
    ["nshore_gnd02", ["nshore_gnd03", "nshore_gnd03n"]],
    ["nshore_gnd03n", ["nshore_gnd04"]],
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
    for (const pa of wA.filter((p) => Math.abs(p[0] - maxXA) < 0.05 && p[2] > 0)) {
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

  routes.verifyRoutes(grassWorldTris, field);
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
    if (additions.length === 0 && !changed) return `${hdr}${nl}${body}${nl}end`;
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

  // 1. Clean vanilla tunnels (hill_tunnel1 & hill_tunnel2) in-place
  const cleanedTunnels = new Map<string, CleanTunnel>();
  const tunnelReplacements = new Map<string, (modelId: number) => Uint8Array>();

  for (const spec of TUNNEL_SPECS) {
    const rawBytes = imgReader.read(`${spec.name}.dff`);
    const rawDff = parseDff(rawBytes);
    const cleaned = cleanTunnel(
      spec,
      rawDff,
      {
        serializeDff: (mesh, frameName, donorMatChunks) =>
          serializeTerrainDff(mesh, frameName, donorMatChunks),
        encodeCol: (name, id, verts, faces) =>
          encodeColEntry(name, id, [], verts, faces),
      },
      rawBytes,
    );
    cleanedTunnels.set(spec.name, cleaned);
    await Deno.writeFile(join(modelsImgDir, `${spec.name}.dff`), cleaned.dff);
    tunnelReplacements.set(spec.name.toLowerCase(), (modelId) =>
      encodeColEntry(spec.name, modelId, [], cleaned.colVerts, cleaned.colFaces),
    );
    console.log(cleaned.stats);
  }

  // 1b. Give vanilla Shoreside telepole..telepole04 solid trunk collision in LANDne.col,
  // and lift telepole04's eastward wire UP instead of drooping into the mountain.
  const extractPoleTrunkCol = (
    name: string,
    dffBytes: Uint8Array,
    modelId: number,
  ): Uint8Array => {
    const parsed = parseDff(dffBytes);
    // Find vertical pole cluster (zSpan > 5m) by 2m XY cell
    const bins = new Map<
      string,
      { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
    >();
    for (const [vx, vy, vz] of parsed.verts) {
      const key = `${Math.round(vx / 2)}|${Math.round(vy / 2)}`;
      const b = bins.get(key) ?? {
        minX: vx,
        maxX: vx,
        minY: vy,
        maxY: vy,
        minZ: vz,
        maxZ: vz,
      };
      if (vx < b.minX) b.minX = vx;
      if (vx > b.maxX) b.maxX = vx;
      if (vy < b.minY) b.minY = vy;
      if (vy > b.maxY) b.maxY = vy;
      if (vz < b.minZ) b.minZ = vz;
      if (vz > b.maxZ) b.maxZ = vz;
      bins.set(key, b);
    }
    let best = { minX: -0.4, maxX: 0.4, minY: -0.4, maxY: 0.4, minZ: -12.0, maxZ: 12.0 };
    let bestSpan = 0;
    for (const b of bins.values()) {
      const span = b.maxZ - b.minZ;
      if (span > bestSpan) {
        bestSpan = span;
        best = b;
      }
    }
    const cx = (best.minX + best.maxX) * 0.5;
    const cy = (best.minY + best.maxY) * 0.5;
    return encodeColEntry(
      name,
      modelId,
      [{ min: [cx - 0.4, cy - 0.4, best.minZ], max: [cx + 0.4, cy + 0.4, best.maxZ] }],
      [],
      [],
      {
        min: [cx - 0.6, cy - 0.6, best.minZ - 0.5],
        max: [cx + 0.6, cy + 0.6, best.maxZ + 0.5],
        center: [cx, cy, (best.minZ + best.maxZ) * 0.5],
        radius: Math.max(4.0, (best.maxZ - best.minZ) * 0.6),
      },
    );
  };

  for (const poleName of [
    "telepole",
    "telepole01",
    "telepole02",
    "telepole03",
    "telepole04",
  ]) {
    const rawPole = imgReader.read(`${poleName}.dff`);
    if (poleName === "telepole04") {
      // Lift telepole04's eastward drooping wire vertices (x > 2.5) upward instead of downward
      const outPole = new Uint8Array(rawPole);
      const dv = new DataView(outPole.buffer, outPole.byteOffset, outPole.byteLength);
      let p = 12;
      const end = 12 + dv.getUint32(4, true);
      while (p + 12 <= end) {
        if (dv.getUint32(p, true) === 0x1a) {
          let gp = p + 28 + 12;
          const ge = p + 28 + dv.getUint32(p + 28 + 4, true);
          while (gp + 12 <= ge) {
            const gt = dv.getUint32(gp, true);
            const gs = dv.getUint32(gp + 4, true);
            const gb = gp + 12;
            if (gt === 0x01) {
              const flags = dv.getUint32(gb, true);
              const nT = dv.getUint32(gb + 4, true);
              const nV = dv.getUint32(gb + 8, true);
              let q =
                gb +
                28 +
                (flags & 0x08 ? nV * 4 : 0) +
                (flags & (0x04 | 0x80) ? nV * 8 : 0) +
                nT * 8 +
                24;
              for (let i = 0; i < nV; i++) {
                const vx = dv.getFloat32(q, true);
                const vz = dv.getFloat32(q + 8, true);
                if (vx > 2.5 && vz < 10.5) {
                  const t = Math.min(1, (vx - 2.5) / 66.0);
                  dv.setFloat32(q + 8, 9.8 + t * 14.0 - 4 * t * (1 - t) * 1.8, true);
                }
                q += 12;
              }
            }
            gp += 12 + gs;
          }
        }
        p += 12 + dv.getUint32(p + 4, true);
      }
      await Deno.writeFile(join(modelsImgDir, "telepole04.dff"), outPole);
    }
    tunnelReplacements.set(poleName.toLowerCase(), (modelId) =>
      extractPoleTrunkCol(poleName, rawPole, modelId),
    );
  }

  // 1c. Carve dirt access road trench into golf13 + landpart_mount3/4/44 (DFF + LANDne.col)
  const DIRT_PATH_KNOTS: Vec3[] = [
    [-978.02, 536.45, 67.21],
    [-993.50, 560.00, 72.80],
    [-994.00, 585.00, 78.60],
    [-992.50, 605.00, 83.40],
    [-988.13, 621.85, 87.50],
    [-955.00, 624.50, 97.00],
    [-922.00, 627.00, 106.50],
    [-889.23, 629.72, 115.76],
    [-855.00, 612.00, 115.20],
    [-820.00, 595.00, 120.50],
    [-785.99, 577.25, 128.80],
    [-767.00, 571.00, 135.20],
    [-748.00, 565.00, 141.60],
    [-729.35, 559.38, 147.40],
    [-723.91, 551.14, 148.50],
    [-695.00, 525.00, 141.00],
    [-660.00, 500.00, 137.50],
    [-620.00, 480.00, 134.30],
    [-575.00, 455.00, 133.90],
    [-530.00, 435.00, 134.10],
    [-485.00, 425.00, 120.50],
    [-440.00, 420.00, 112.00],
    [-395.00, 395.00, 108.50],
    [-350.00, 395.00, 104.10],
    [-330.00, 391.00, 92.77],
    [-315.00, 388.00, 84.43],
    [-304.00, 385.50, 81.29],
    [-292.50, 385.00, 78.32],
  ];
  const DIRT_TRENCH_CHUNKS: [string, Vec3][] = [
    ["golf13", [-1001.33, 621.149, 71.969]],
    ["landpart_mount4", [-836.183, 585.845, 111.907]],
    ["landpart_mount3", [-657.887, 531.833, 156.883]],
    ["landpart_mount22", [-498.668, 542.678, 168.451]],
    ["landpart_mount2", [-510.514, 422.028, 109.333]],
    ["landpart_mount1", [-346.622, 489.76, 127.682]],
    ["landpart_mount44", [-857.095, 796.324, 69.3431]],
  ];
  const rawDirtChunkDffs = new Map<string, Uint8Array>();
  for (const [nm] of DIRT_TRENCH_CHUNKS) {
    rawDirtChunkDffs.set(nm, imgReader.read(`${nm}.dff`));
  }

  // Build smooth Catmull-Rom centerlines matching north-routes.ts densifyRoadPath(knots, 6.0)
  // so DFF/COL trenching and the road surface follow one smooth, drivable grade.
  const DIRT_MAIN_PTS = densifyRoadPath(DIRT_PATH_KNOTS, 6.0).pts;
  const DIRT_BRANCH_PTS = densifyRoadPath(DIRT_BRANCH_KNOTS, 6.0).pts;

  const closestDirtTrenchHit = (wx: number, wy: number): { dist: number; z: number } => {
    let bestDist = Infinity;
    let bestZ = 0;
    for (const poly of [DIRT_MAIN_PTS, DIRT_BRANCH_PTS]) {
      for (let i = 0; i < poly.length - 1; i++) {
        const ax = poly[i][0], ay = poly[i][1], az = poly[i][2];
        const bx = poly[i + 1][0], by = poly[i + 1][1], bz = poly[i + 1][2];
        const dx = bx - ax, dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        const t = lenSq > 0 ? Math.max(0, Math.min(1, ((wx - ax) * dx + (wy - ay) * dy) / lenSq)) : 0;
        const px = ax + dx * t, py = ay + dy * t;
        const d = Math.hypot(wx - px, wy - py);
        if (d < bestDist) {
          bestDist = d;
          bestZ = lerp(az, bz, t);
        }
      }
    }
    return { dist: bestDist, z: bestZ };
  };
  // Collect edge counts across all DIRT_TRENCH_CHUNKS in world space so
  // external seams (e.g. golf13 <-> custm_rd32) stay locked and gap-free.
  const qPt = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const qEdge = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const globalEdgeCount = new Map<string, number>();
  for (const [nm, orig] of DIRT_TRENCH_CHUNKS) {
    const p = parseDff(rawDirtChunkDffs.get(nm)!);
    for (const t of p.tris) {
      const ka = qPt(p.verts[t.a][0] + orig[0], p.verts[t.a][1] + orig[1]);
      const kb = qPt(p.verts[t.b][0] + orig[0], p.verts[t.b][1] + orig[1]);
      const kc = qPt(p.verts[t.c][0] + orig[0], p.verts[t.c][1] + orig[1]);
      for (const ek of [qEdge(ka, kb), qEdge(kb, kc), qEdge(kc, ka)]) {
        globalEdgeCount.set(ek, (globalEdgeCount.get(ek) ?? 0) + 1);
      }
    }
  }

  const carveDirtTrenchDff = (
    dffBytes: Uint8Array,
    origin: Vec3,
    name: string,
  ) => {
    const parsed = parseDff(dffBytes);
    const verts = parsed.verts.map((v) => [...v] as Vec3);
    const uvs = parsed.uvs.map((u) => [...u] as [number, number]);
    const prelit = [...parsed.prelit];
    let tris = parsed.tris.map((t) => ({ ...t }));

    const lockedVerts = new Uint8Array(verts.length);
    for (const t of tris) {
      const ka = qPt(verts[t.a][0] + origin[0], verts[t.a][1] + origin[1]);
      const kb = qPt(verts[t.b][0] + origin[0], verts[t.b][1] + origin[1]);
      const kc = qPt(verts[t.c][0] + origin[0], verts[t.c][1] + origin[1]);
      if ((globalEdgeCount.get(qEdge(ka, kb)) ?? 0) === 1) {
        lockedVerts[t.a] = 1;
        lockedVerts[t.b] = 1;
      }
      if ((globalEdgeCount.get(qEdge(kb, kc)) ?? 0) === 1) {
        lockedVerts[t.b] = 1;
        lockedVerts[t.c] = 1;
      }
      if ((globalEdgeCount.get(qEdge(kc, ka)) ?? 0) === 1) {
        lockedVerts[t.c] = 1;
        lockedVerts[t.a] = 1;
      }
    }

    const lerpColor = (c0: number, c1: number): number => {
      const a = Math.round((((c0 >>> 24) & 0xff) + ((c1 >>> 24) & 0xff)) * 0.5);
      const r = Math.round((((c0 >>> 16) & 0xff) + ((c1 >>> 16) & 0xff)) * 0.5);
      const g = Math.round((((c0 >>> 8) & 0xff) + ((c1 >>> 8) & 0xff)) * 0.5);
      const b = Math.round(((c0 & 0xff) + (c1 & 0xff)) * 0.5);
      return ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
    };

    const qPos = (v: Vec3) => `${Math.round(v[0] * 20)},${Math.round(v[1] * 20)},${Math.round(v[2] * 20)}`;
    const qPosEdge = (a: Vec3, b: Vec3) => {
      const ka = qPos(a), kb = qPos(b);
      return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    };

    for (let pass = 0; pass < 3; pass++) {
      const edgeMid = new Map<string, number>();
      const splitPosEdges = new Set<string>();
      const getMid = (i0: number, i1: number): number => {
        const key = i0 < i1 ? `${i0}|${i1}` : `${i1}|${i0}`;
        const existing = edgeMid.get(key);
        if (existing !== undefined) return existing;
        const idx = verts.length;
        verts.push([
          (verts[i0][0] + verts[i1][0]) * 0.5,
          (verts[i0][1] + verts[i1][1]) * 0.5,
          (verts[i0][2] + verts[i1][2]) * 0.5,
        ]);
        uvs.push([
          (uvs[i0][0] + uvs[i1][0]) * 0.5,
          (uvs[i0][1] + uvs[i1][1]) * 0.5,
        ]);
        prelit.push(lerpColor(prelit[i0] ?? 0xffffffff, prelit[i1] ?? 0xffffffff));
        edgeMid.set(key, idx);
        return idx;
      };
      const isExtEdge = (i0: number, i1: number): boolean => {
        const k0 = qPt(verts[i0][0] + origin[0], verts[i0][1] + origin[1]);
        const k1 = qPt(verts[i1][0] + origin[0], verts[i1][1] + origin[1]);
        return (globalEdgeCount.get(qEdge(k0, k1)) ?? 0) === 1;
      };
      for (let ti = 0; ti < tris.length; ti++) {
        const t = tris[ti];
        if (isExtEdge(t.a, t.b) || isExtEdge(t.b, t.c) || isExtEdge(t.c, t.a)) {
          continue;
        }
        const cx = (verts[t.a][0] + verts[t.b][0] + verts[t.c][0]) / 3 + origin[0];
        const cy = (verts[t.a][1] + verts[t.b][1] + verts[t.c][1]) / 3 + origin[1];
        const maxEdge = Math.max(
          Math.hypot(verts[t.a][0] - verts[t.b][0], verts[t.a][1] - verts[t.b][1]),
          Math.hypot(verts[t.b][0] - verts[t.c][0], verts[t.b][1] - verts[t.c][1]),
          Math.hypot(verts[t.c][0] - verts[t.a][0], verts[t.c][1] - verts[t.a][1]),
        );
        const nearTJunc = Math.hypot(cx - -800.0, cy - 590.0) < 22.0;
        if ((maxEdge > 4.0 && closestDirtTrenchHit(cx, cy).dist < 14.0 + maxEdge * 0.6) ||
            (nearTJunc && maxEdge > 3.0)) {
          splitPosEdges.add(qPosEdge(verts[t.a], verts[t.b]));
          splitPosEdges.add(qPosEdge(verts[t.b], verts[t.c]));
          splitPosEdges.add(qPosEdge(verts[t.c], verts[t.a]));
        }
      }
      const nextTris: typeof tris = [];
      for (let ti = 0; ti < tris.length; ti++) {
        const t = tris[ti];
        const mab = !isExtEdge(t.a, t.b) && splitPosEdges.has(qPosEdge(verts[t.a], verts[t.b])) ? getMid(t.a, t.b) : undefined;
        const mbc = !isExtEdge(t.b, t.c) && splitPosEdges.has(qPosEdge(verts[t.b], verts[t.c])) ? getMid(t.b, t.c) : undefined;
        const mca = !isExtEdge(t.c, t.a) && splitPosEdges.has(qPosEdge(verts[t.c], verts[t.a])) ? getMid(t.c, t.a) : undefined;
        if (mab !== undefined && mbc !== undefined && mca !== undefined) {
          nextTris.push(
            { a: t.a, b: mab, c: mca, mat: t.mat },
            { a: mab, b: t.b, c: mbc, mat: t.mat },
            { a: mca, b: mbc, c: t.c, mat: t.mat },
            { a: mab, b: mbc, c: mca, mat: t.mat },
          );
        } else if (mab !== undefined || mbc !== undefined || mca !== undefined) {
          // Conformal 1-to-2 / 1-to-3 split to prevent internal T-junctions
          const pts = [t.a, t.b, t.c];
          const mids = [mab, mbc, mca];
          const cnt = (mab !== undefined ? 1 : 0) + (mbc !== undefined ? 1 : 0) + (mca !== undefined ? 1 : 0);
          if (cnt === 1) {
            const k = mids[0] !== undefined ? 0 : mids[1] !== undefined ? 1 : 2;
            const v0 = pts[k], v1 = pts[(k + 1) % 3], v2 = pts[(k + 2) % 3], m = mids[k]!;
            nextTris.push({ a: v0, b: m, c: v2, mat: t.mat }, { a: m, b: v1, c: v2, mat: t.mat });
          } else {
            const k = mids[0] === undefined ? 0 : mids[1] === undefined ? 1 : 2;
            const v0 = pts[k], v1 = pts[(k + 1) % 3], v2 = pts[(k + 2) % 3];
            const m1 = mids[(k + 1) % 3]!, m2 = mids[(k + 2) % 3]!;
            nextTris.push(
              { a: v0, b: v1, c: m1, mat: t.mat },
              { a: v0, b: m1, c: m2, mat: t.mat },
              { a: m2, b: m1, c: v2, mat: t.mat },
            );
          }
        } else {
          nextTris.push(t);
        }
      }
      tris = nextTris;
    }

    for (let i = 0; i < verts.length; i++) {
      if (i < lockedVerts.length && lockedVerts[i]) continue;
      const wx = verts[i][0] + origin[0];
      const wy = verts[i][1] + origin[1];
      const wz = verts[i][2] + origin[2];
      const hit = closestDirtTrenchHit(wx, wy);
      const nearTJunc = Math.hypot(wx - -800.0, wy - 590.0) < 22.0;
      const shoulderDrop = nearTJunc && hit.dist >= 2.5 ? 0.02 : 0.30;
      if (hit.dist < 5.0) {
        verts[i][2] = (hit.z - shoulderDrop) - origin[2];
      } else if (hit.dist < 13.0) {
        const s = (hit.dist - 5.0) / 8.0;
        const w = s * s * (3.0 - 2.0 * s);
        verts[i][2] = lerp(hit.z - shoulderDrop, wz, w) - origin[2];
      }
    }

    const rebuilt = serializeTerrainDff({ verts, uvs, prelit, tris }, name, parsed.matChunks);
    return {
      dff: rebuilt.dff,
      verts,
      // COL v1 uses opposite winding [a, c, b] relative to DFF [a, b, c] so normals face +Z
      faces: tris.map((t) => {
        const va = verts[t.a], vb = verts[t.b], vc = verts[t.c];
        const ax = vb[0] - va[0], ay = vb[1] - va[1], az = vb[2] - va[2];
        const bx = vc[0] - va[0], by = vc[1] - va[1], bz = vc[2] - va[2];
        const nz = ax * by - ay * bx;
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const len = Math.hypot(nx, ny, nz) || 1;
        const unz = nz / len;
        const tex = (parsed.mats[t.mat] ?? "").toLowerCase();
        const colMat = tex.includes("grass") ? 2 : unz >= 0.4 ? 3 : 26;
        return { a: t.a, b: t.c, c: t.b, mat: colMat, flag: 0 };
      }),
    };
  };

  const carvedDirtChunks = new Map<string, ReturnType<typeof carveDirtTrenchDff>>();
  for (const [nm, orig] of DIRT_TRENCH_CHUNKS) {
    const carved = carveDirtTrenchDff(rawDirtChunkDffs.get(nm)!, orig, nm);
    carvedDirtChunks.set(nm, carved);
    tunnelReplacements.set(nm.toLowerCase(), (modelId) =>
      encodeColEntry(nm, modelId, [], carved.verts, carved.faces),
    );
  }
  const carvedGolf13 = carvedDirtChunks.get("golf13");
  if (carvedGolf13) {
    await Deno.writeFile(join(modelsImgDir, "golf13.dff"), carvedGolf13.dff);
  }

  // 2. Patch LANDne.col (ridge chunks + cleaned tunnel collisions)
  const landneColPath = join(landneDir, "LANDne.col");
  const baseLandneCol = (await fileExists(landneColPath))
    ? await Deno.readFile(landneColPath)
    : await Deno.readFile(join(gta3Dir, "data", "maps", "landne", "LANDne.col"));
  const colRes = patchNorthLandneCol(imgReader, baseLandneCol, tunnelReplacements);
  await Deno.writeFile(landneColPath, colRes.colBytes);

  // 3. Build routes & terrain height field
  const routes = buildNorthRoutesPlan(cleanedTunnels);
  const field = buildTerrainField(imgReader, routes.hooks);

  const clif122 = parseDff(imgReader.read("clif12_2.dff"));
  const grassIdx = clif122.mats.findIndex((m) => m.toLowerCase() === "grass_128hv");
  const rockIdx = clif122.mats.findIndex((m) => m.toLowerCase() === "cliffnew_128");
  if (grassIdx < 0 || rockIdx < 0) {
    throw new Error("Missing Grass_128HV or cliffnew_128 in clif12_2.dff");
  }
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
  const ht2Donor = parseDff(imgReader.read("hill_tunnel2.dff"));
  const tunWallIdx = ht2Donor.mats.findIndex(
    (m) => m.toLowerCase() === "block2",
  );
  if (tunWallIdx < 0) {
    throw new Error("Missing BLOCK2 in hill_tunnel2.dff");
  }
  const lp96Donor = parseDff(imgReader.read("landpart96.dff"));
  const findLp96Mat = (nm: string) => {
    const idx = lp96Donor.mats.findIndex((m) => m.toLowerCase() === nm);
    if (idx < 0) throw new Error(`Missing ${nm} in landpart96.dff`);
    return lp96Donor.matChunks[idx];
  };
  const roadDonorMatChunks = [
    findRdMat("road_yellowline256hv"),
    findRdMat("curb_64h"),
    findRdMat("pave04_128"),
    clif122.matChunks[grassIdx],
    ht2Donor.matChunks[tunWallIdx],
    findLp96Mat("dirt64b"),
    findLp96Mat("dirt64b_grass"),
  ];

  const tiles = generateAllTiles(
    field,
    routes,
    terrainDonorMatChunks,
    roadDonorMatChunks,
    [DIRT_MAIN_PTS, DIRT_BRANCH_PTS],
  );
  verifySeamsAndGeometry(tiles, field, routes);

  let totalTris = 0;
  let totalColFaces = 0;
  const colMap = new Map<string, Uint8Array>();
  for (const b of tiles) {
    await Deno.writeFile(join(modelsImgDir, `${b.name}.dff`), b.dff);
    colMap.set(b.name.toLowerCase(), b.col);
    totalTris += b.mesh.tris.length;
    if (!b.lod) totalColFaces += b.mesh.tris.length;
  }
  const blocksSouthPortal = (wa: Vec3, wb: Vec3, wc: Vec3): boolean => {
    const minX = Math.min(wa[0], wb[0], wc[0]);
    const maxX = Math.max(wa[0], wb[0], wc[0]);
    const minY = Math.min(wa[1], wb[1], wc[1]);
    const maxY = Math.max(wa[1], wb[1], wc[1]);
    const minZ = Math.min(wa[2], wb[2], wc[2]);
    // South tunnel bore box around (-339, 500, 93..97)
    return (
      maxX >= -370.0 &&
      minX <= -315.0 &&
      maxY >= 482.0 &&
      minY <= 530.0 &&
      minZ < 106.0
    );
  };

  for (const [name, origin] of RIDGE_RELIGHT_CHUNKS) {
    const baseDff = carvedDirtChunks.get(name)?.dff ?? imgReader.read(`${name}.dff`);
    const relit = relightRidgeDff(
      baseDff,
      origin,
      field.prelitAt,
    );
    if (name === "landpart_mount1" || name === "LODdpart_mount1") {
      const parsed = parseDff(relit);
      const keptTris = parsed.tris.filter((t) => {
        const wa: Vec3 = [
          parsed.verts[t.a][0] + origin[0],
          parsed.verts[t.a][1] + origin[1],
          parsed.verts[t.a][2] + origin[2],
        ];
        const wb: Vec3 = [
          parsed.verts[t.b][0] + origin[0],
          parsed.verts[t.b][1] + origin[1],
          parsed.verts[t.b][2] + origin[2],
        ];
        const wc: Vec3 = [
          parsed.verts[t.c][0] + origin[0],
          parsed.verts[t.c][1] + origin[1],
          parsed.verts[t.c][2] + origin[2],
        ];
        return !blocksSouthPortal(wa, wb, wc);
      });
      const rebuilt = serializeTerrainDff(
        {
          verts: parsed.verts,
          uvs: parsed.uvs,
          prelit: parsed.prelit,
          tris: keptTris,
        },
        name,
        parsed.matChunks,
      );
      await Deno.writeFile(join(modelsImgDir, `${name}.dff`), rebuilt.dff);
    } else {
      await Deno.writeFile(join(modelsImgDir, `${name}.dff`), relit);
    }
  }

  for (const [name, origin] of RIDGE_RELIGHT_CHUNKS) {
    const baseDff = carvedDirtChunks.get(name)?.dff ?? imgReader.read(`${name}.dff`);
    const relit = relightRidgeDff(
      baseDff,
      origin,
      field.prelitAt,
    );
    await Deno.writeFile(join(modelsImgDir, `${name}.dff`), relit);
  }

  // Build nshoretun.txd combining generic road textures + vanilla BLOCK2 tunnel wall texture
  const findTxdTexChunk = (txdBuf: Uint8Array, name: string): Uint8Array => {
    const dv = new DataView(txdBuf.buffer, txdBuf.byteOffset, txdBuf.byteLength);
    let p = 12;
    const end = 12 + dv.getUint32(4, true);
    while (p + 12 <= end) {
      const t = dv.getUint32(p, true);
      const sz = dv.getUint32(p + 4, true);
      if (t === 0x15) {
        const texName = dec
          .decode(txdBuf.subarray(p + 32, p + 64))
          .replace(/\0.*/, "")
          .toLowerCase();
        if (texName === name.toLowerCase()) {
          return txdBuf.subarray(p, p + 12 + sz);
        }
      }
      p += 12 + sz;
    }
    throw new Error(`Texture ${name} not found in TXD`);
  };
  const genericTxdBytes = await Deno.readFile(
    join(gta3Dir, "models", "generic.txd"),
  );
  const tunnelsTxdBytes = imgReader.read("tunnels.txd");
  // Build nshoretun.txd by extending vanilla tunnels.txd with generic road textures
  const tdv = new DataView(tunnelsTxdBytes.buffer, tunnelsTxdBytes.byteOffset, tunnelsTxdBytes.byteLength);
  const tunTexCount = tdv.getUint16(24, true);
  const tunDictEnd = 12 + tdv.getUint32(4, true);
  const tunExistingChunks: Uint8Array[] = [];
  let tp = 28;
  while (tp + 12 <= tunDictEnd) {
    const t = tdv.getUint32(tp, true);
    const sz = tdv.getUint32(tp + 4, true);
    if (t === 0x15) {
      tunExistingChunks.push(tunnelsTxdBytes.subarray(tp, tp + 12 + sz));
    }
    tp += 12 + sz;
  }
  const extraRoadChunks = [
    findTxdTexChunk(genericTxdBytes, "curb_64h"),
    findTxdTexChunk(genericTxdBytes, "pave04_128"),
    findTxdTexChunk(genericTxdBytes, "grass_128hv"),
  ];
  const totalTunTex = tunTexCount + extraRoadChunks.length;
  const txdHeaderStruct = rwChunk(
    0x01,
    new Uint8Array([totalTunTex & 0xff, (totalTunTex >> 8) & 0xff, 0, 0]),
  );
  const nshoreTunTxd = rwChunk(
    0x16,
    concat([
      txdHeaderStruct,
      ...tunExistingChunks,
      ...extraRoadChunks,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
  await Deno.writeFile(join(modelsImgDir, "nshoretun.txd"), nshoreTunTxd);

  // 4. Copy Westchester Hospital DFFs & generous COL bounding sphere (fixes edge frustum culling)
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
      min: [-60, -60, -20],
      max: [60, 60, 60],
      center: [0, 0, 15],
      radius: 75.0,
    }),
  );

  // 4b. Build transmission pylons (3180, solid COL) & overhead catenary power lines (3181/3190/3191)
  // converging at dam_base powerhouse near pistol pickup (-1142.08, 336.33, 3.41)
  // and extending eastward UP from telepole04 (-721.4, 595.2, 167.25).
  const pylonXYs: [number, number][] = [
    [-620.0, 625.0], // 0: East ridge above telepole04 (vanilla landpart_mount3 Z~178.33)
    [-455.0, 635.0], // 1: Mountain crest above nshore_tune
    [-274.0, 759.0], // 2: Overlooking Interstate T-junction (clear of NW curb/skirt)
    [-65.0, 1016.0], // 3: North Interstate ridge (~24m off road centerline, clear of skirt)
    [175.0, 1015.0], // 4: East Interstate
    [365.0, 1020.0], // 5: Near Westchester Hospital
    [-850.0, 555.0], // 6: West ridge above hill_tunnel1 (vanilla landpart_mount4 Z~100.74)
    [-985.0, 475.0], // 7: Bluff overlooking Cochrane Dam (vanilla landpart7 Z~47.12)
  ];
  const raycastSurfaceZ = (
    verts: Vec3[],
    faces: { a: number; b: number; c: number }[],
    ox: number,
    oy: number,
    oz: number,
    px: number,
    py: number,
  ): number => {
    let best = -Infinity;
    for (const f of faces) {
      const a = verts[f.a], b = verts[f.b], c = verts[f.c];
      const ax = a[0] + ox, ay = a[1] + oy, az = a[2] + oz;
      const bx = b[0] + ox, by = b[1] + oy, bz = b[2] + oz;
      const cx = c[0] + ox, cy = c[1] + oy, cz = c[2] + oz;
      const d0 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
      const d1 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
      const d2 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
      if (!((d0 < -1e-4 || d1 < -1e-4 || d2 < -1e-4) && (d0 > 1e-4 || d1 > 1e-4 || d2 > 1e-4))) {
        const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (Math.abs(det) < 1e-6) continue;
        const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det;
        const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det;
        const z = l1 * az + l2 * bz + (1 - l1 - l2) * cz;
        if (z > best) best = z;
      }
    }
    return best;
  };
  const vanillaTerrainIpl = await Deno.readTextFile(
    join(gta3Dir, "data", "maps", "landne", "LANDne.ipl"),
  );
  const vanillaTerrainSources: {
    name: string;
    origin: Vec3;
    verts: Vec3[];
    faces: { a: number; b: number; c: number }[];
  }[] = [];
  for (const ln of vanillaTerrainIpl.split(/\r?\n/)) {
    const p = ln.trim().split(",").map((s) => s.trim());
    if (p.length < 12) continue;
    const nm = p[1];
    if (!/^(landpart|golf|mount)/i.test(nm) || nm.startsWith("LOD")) continue;
    const origin: Vec3 = [Number(p[2]), Number(p[3]), Number(p[4])];
    const carved = carvedDirtChunks.get(nm);
    if (carved) {
      vanillaTerrainSources.push({ name: nm, origin, verts: carved.verts, faces: carved.faces });
    } else if (imgReader.has(`${nm}.dff`)) {
      const parsed = parseDff(imgReader.read(`${nm}.dff`));
      vanillaTerrainSources.push({ name: nm, origin, verts: parsed.verts, faces: parsed.tris });
    }
  }
  const tileWorldCache = new Map<string, { verts: Vec3[]; faces: { a: number; b: number; c: number }[]; origin: Vec3 }>();
  for (const t of tiles) {
    if (!t.name.startsWith("nshore_gnd")) continue;
    const parsed = parseDff(await Deno.readFile(join(modelsImgDir, `${t.name}.dff`)));
    tileWorldCache.set(t.name, { verts: parsed.verts, faces: parsed.tris, origin: t.origin });
  }
  const sampleMeshTerrainZ = (px: number, py: number): number => {
    let best = -Infinity;
    for (const src of tileWorldCache.values()) {
      if (Math.hypot(src.origin[0] - px, src.origin[1] - py) > 280) continue;
      best = Math.max(best, raycastSurfaceZ(src.verts, src.faces, src.origin[0], src.origin[1], src.origin[2], px, py));
    }
    for (const src of vanillaTerrainSources) {
      if (Math.hypot(src.origin[0] - px, src.origin[1] - py) > 280) continue;
      best = Math.max(best, raycastSurfaceZ(src.verts, src.faces, src.origin[0], src.origin[1], src.origin[2], px, py));
    }
    return best;
  };
  const sampleWorldTerrainZ = (px: number, py: number): number => {
    const best = sampleMeshTerrainZ(px, py);
    return best > -1e8 ? best : field.groundZ(px, py, false);
  };
  const tele4Base: Vec3 = [-721.417, 595.184, 167.25];
  const pumphouseRoofBase: Vec3 = [-1150.0, 345.0, 30.0];
  const pylonPts: Vec3[] = pylonXYs.map(([px, py]) => [
    px,
    py,
    sampleWorldTerrainZ(px, py),
  ]);
  const pylonBuilds: { origin: Vec3; yaw: number; armDir: [number, number] }[] = pylonPts.map((pt, idx) => {
    const prev =
      idx === 0 || idx === 6 ? tele4Base : pylonPts[idx - 1];
    const next =
      idx === 5 ? pt : idx === 7 ? pumphouseRoofBase : pylonPts[idx + 1];
    const yaw = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
    return { origin: pt, yaw, armDir: [-Math.sin(yaw), Math.cos(yaw)] };
  });

  // Build reusable nshore_pylon.dff (24m tall wooden/steel H-frame tower, origin at ground base)
  {
    const mb = createMeshBuilder([0, 0, 0], field, false);
    const addBox = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      mat: number,
      col = 0xff909090,
    ) => {
      const p000: Vec3 = [x0, y0, z0],
        p100: Vec3 = [x1, y0, z0],
        p110: Vec3 = [x1, y1, z0],
        p010: Vec3 = [x0, y1, z0];
      const p001: Vec3 = [x0, y0, z1],
        p101: Vec3 = [x1, y0, z1],
        p111: Vec3 = [x1, y1, z1],
        p011: Vec3 = [x0, y1, z1];
      const q = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3) => {
        mb.addTexturedTri({ p: a, uv: [0, 0], col }, { p: b, uv: [1, 0], col }, { p: c, uv: [1, 1], col }, n, mat);
        mb.addTexturedTri({ p: a, uv: [0, 0], col }, { p: c, uv: [1, 1], col }, { p: d, uv: [0, 1], col }, n, mat);
      };
      q(p000, p100, p101, p001, [0, -1, 0]);
      q(p100, p110, p111, p101, [1, 0, 0]);
      q(p110, p010, p011, p111, [0, 1, 0]);
      q(p010, p000, p001, p011, [-1, 0, 0]);
      q(p001, p101, p111, p011, [0, 0, 1]);
    };
    addBox(-0.35, -0.35, -1.5, 0.35, 0.35, 24.0, 1, 0xff706050); // Main pole
    addBox(-0.18, -3.2, 20.5, 0.18, 3.2, 21.0, 1, 0xff786858);  // Lower crossarm
    addBox(-0.18, -2.4, 23.0, 0.18, 2.4, 23.5, 1, 0xff786858);  // Upper crossarm
    const pylonDff = serializeTerrainDff(mb.mesh, "nshore_pylon", roadDonorMatChunks).dff;
    await Deno.writeFile(join(modelsImgDir, "nshore_pylon.dff"), pylonDff);
    colMap.set(
      "nshore_pylon",
      encodeColEntry(
        "nshore_pylon",
        3180,
        [{ min: [-0.55, -0.55, -1.5], max: [0.55, 0.55, 24.0] }],
        [],
        [],
        { min: [-1, -3.5, -2], max: [1, 3.5, 24.5], center: [0, 0, 11], radius: 14.0 },
      ),
    );
  }

  // Build nshore_lines / b / c / d (split overhead power line spans + Pumphouse rooftop dead-end frame)
  type LineNode = { pt: Vec3; armDir: [number, number] };
  const lineChunks: { id: number; name: string; origin: Vec3; chain: LineNode[]; addRoofGantry?: boolean }[] = [];
  {
    const tele4Node: LineNode = { pt: [-721.417, 595.184, 177.25], armDir: [0, 1] };
    const damYaw = Math.atan2(pumphouseRoofBase[1] - pylonPts[7][1], pumphouseRoofBase[0] - pylonPts[7][0]);
    const damArmDir: [number, number] = [-Math.sin(damYaw), Math.cos(damYaw)];
    const pumphouseNode: LineNode = {
      pt: [pumphouseRoofBase[0], pumphouseRoofBase[1], pumphouseRoofBase[2] + 4.5],
      armDir: damArmDir,
    };
    const pylonNode = (idx: number): LineNode => ({
      pt: [pylonPts[idx][0], pylonPts[idx][1], pylonPts[idx][2] + 23.2],
      armDir: pylonBuilds[idx].armDir,
    });
    lineChunks.push(
      {
        id: 3181,
        name: "nshore_lines",
        origin: [-855.0, 535.0, 115.0],
        chain: [tele4Node, pylonNode(6), pylonNode(7)],
      },
      {
        id: 3192,
        name: "nshore_linesd",
        origin: [-1068.0, 410.0, 50.0],
        chain: [pylonNode(7), pumphouseNode],
        addRoofGantry: true,
      },
      {
        id: 3190,
        name: "nshore_linesb",
        origin: [-495.0, 675.0, 185.0],
        chain: [tele4Node, pylonNode(0), pylonNode(1), pylonNode(2)],
      },
      {
        id: 3191,
        name: "nshore_linesc",
        origin: [50.0, 925.0, 175.0],
        chain: [pylonNode(2), pylonNode(3), pylonNode(4), pylonNode(5)],
      },
    );
    for (const lc of lineChunks) {
      const mb = createMeshBuilder(lc.origin, field, false);
      const addWireSpan = (a: Vec3, b: Vec3, sag: number) => {
        const segs = 6;
        const w = 0.08;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const p0: Vec3 = [
            lerp(a[0], b[0], t0),
            lerp(a[1], b[1], t0),
            lerp(a[2], b[2], t0) - 4 * t0 * (1 - t0) * sag,
          ];
          const p1: Vec3 = [
            lerp(a[0], b[0], t1),
            lerp(a[1], b[1], t1),
            lerp(a[2], b[2], t1) - 4 * t1 * (1 - t1) * sag,
          ];
          const col = 0xff222222;
          mb.addTexturedTri(
            { p: [p0[0], p0[1] - w, p0[2]], uv: [0, 0], col },
            { p: [p0[0], p0[1] + w, p0[2]], uv: [1, 0], col },
            { p: [p1[0], p1[1] + w, p1[2]], uv: [1, 1], col },
            [0, 0, 1],
            1,
          );
          mb.addTexturedTri(
            { p: [p0[0], p0[1] - w, p0[2]], uv: [0, 0], col },
            { p: [p1[0], p1[1] + w, p1[2]], uv: [1, 1], col },
            { p: [p1[0], p1[1] - w, p1[2]], uv: [0, 1], col },
            [0, 0, 1],
            1,
          );
        }
      };
      for (let i = 0; i < lc.chain.length - 1; i++) {
        const na = lc.chain[i], nb = lc.chain[i + 1];
        for (const off of [-1.8, 0.0, 1.8]) {
          addWireSpan(
            [na.pt[0] + na.armDir[0] * off, na.pt[1] + na.armDir[1] * off, na.pt[2]],
            [nb.pt[0] + nb.armDir[0] * off, nb.pt[1] + nb.armDir[1] * off, nb.pt[2]],
            3.5,
          );
        }
      }
      if (lc.addRoofGantry) {
        // Steel rooftop dead-end H-frame + vertical bus drops anchored onto Pumphouse steel roof (Z=30.0)
        const [rx, ry, rz] = pumphouseRoofBase;
        const [ax, ay] = damArmDir;
        const [fx, fy] = [Math.cos(damYaw), Math.sin(damYaw)];
        const addBeam = (cx: number, cy: number, z0: number, z1: number, hw: number, col = 0xff4a4e54) => {
          const corners: Vec3[] = [
            [cx - fx * hw - ax * hw, cy - fy * hw - ay * hw, z0],
            [cx + fx * hw - ax * hw, cy + fy * hw - ay * hw, z0],
            [cx + fx * hw + ax * hw, cy + fy * hw + ay * hw, z0],
            [cx - fx * hw + ax * hw, cy - fy * hw + ay * hw, z0],
            [cx - fx * hw - ax * hw, cy - fy * hw - ay * hw, z1],
            [cx + fx * hw - ax * hw, cy + fy * hw - ay * hw, z1],
            [cx + fx * hw + ax * hw, cy + fy * hw + ay * hw, z1],
            [cx - fx * hw + ax * hw, cy - fy * hw + ay * hw, z1],
          ];
          const q = (i0: number, i1: number, i2: number, i3: number, n: Vec3) => {
            mb.addTexturedTri({ p: corners[i0], uv: [0, 0], col }, { p: corners[i1], uv: [1, 0], col }, { p: corners[i2], uv: [1, 1], col }, n, 1);
            mb.addTexturedTri({ p: corners[i0], uv: [0, 0], col }, { p: corners[i2], uv: [1, 1], col }, { p: corners[i3], uv: [0, 1], col }, n, 1);
          };
          q(0, 1, 5, 4, [-ax, -ay, 0]); q(1, 2, 6, 5, [fx, fy, 0]);
          q(2, 3, 7, 6, [ax, ay, 0]); q(3, 0, 4, 7, [-fx, -fy, 0]);
          q(4, 5, 6, 7, [0, 0, 1]);
        };
        for (const pOff of [-2.0, 2.0]) {
          addBeam(rx + ax * pOff, ry + ay * pOff, rz - 0.3, rz + 5.0, 0.22);
        }
        // Horizontal crossarm along damArmDir at Z=rz+4.4..4.8
        const cw = 2.4, th = 0.16;
        const cPts: Vec3[] = [
          [rx - ax * cw - fx * th, ry - ay * cw - fy * th, rz + 4.35],
          [rx + ax * cw - fx * th, ry + ay * cw - fy * th, rz + 4.35],
          [rx + ax * cw + fx * th, ry + ay * cw + fy * th, rz + 4.35],
          [rx - ax * cw + fx * th, ry - ay * cw + fy * th, rz + 4.35],
          [rx - ax * cw - fx * th, ry - ay * cw - fy * th, rz + 4.70],
          [rx + ax * cw - fx * th, ry + ay * cw - fy * th, rz + 4.70],
          [rx + ax * cw + fx * th, ry + ay * cw + fy * th, rz + 4.70],
          [rx - ax * cw + fx * th, ry - ay * cw + fy * th, rz + 4.70],
        ];
        const cq = (i0: number, i1: number, i2: number, i3: number, n: Vec3) => {
          const col = 0xff5a5e64;
          mb.addTexturedTri({ p: cPts[i0], uv: [0, 0], col }, { p: cPts[i1], uv: [1, 0], col }, { p: cPts[i2], uv: [1, 1], col }, n, 1);
          mb.addTexturedTri({ p: cPts[i0], uv: [0, 0], col }, { p: cPts[i2], uv: [1, 1], col }, { p: cPts[i3], uv: [0, 1], col }, n, 1);
        };
        cq(0, 1, 5, 4, [-fx, -fy, 0]); cq(2, 3, 7, 6, [fx, fy, 0]);
        cq(4, 5, 6, 7, [0, 0, 1]); cq(0, 3, 2, 1, [0, 0, -1]);
        // Vertical feeder drops into Pumphouse roof transformer bushings
        for (const off of [-1.8, 0.0, 1.8]) {
          addBeam(rx + ax * off, ry + ay * off, rz - 0.1, rz + 4.4, 0.06, 0xff222222);
        }
      }
      const linesDff = serializeTerrainDff(mb.mesh, lc.name, roadDonorMatChunks).dff;
      await Deno.writeFile(join(modelsImgDir, `${lc.name}.dff`), linesDff);
      colMap.set(
        lc.name,
        encodeColEntry(lc.name, lc.id, [], [], [], {
          min: [-1, -1, -1],
          max: [1, 1, 1],
          center: [0, 0, 0],
          radius: 2.0,
        }),
      );
    }
  }

  // 4c. Build highway guide signs: Exit 18 Westchester (3182) & State Asylum (3183)
  {
    const FONT: Record<string, string[]> = {
      A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
      C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
      D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
      E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
      G: ["01111", "10000", "10000", "10111", "10001", "10001", "01110"],
      H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
      I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
      L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
      M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
      N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
      O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
      R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
      S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
      T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
      U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
      V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
      W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
      X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
      Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
      "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
      "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
      "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
      "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
      ">": ["10000", "01000", "00100", "11111", "00100", "01000", "10000"],
      "^": ["00100", "01110", "10101", "00100", "00100", "00100", "00100"],
      " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    };
    const renderGuideSign = (
      bg: [number, number, number],
      lines: { text: string; scale: number; y: number }[],
      W = 256,
      H = 128,
    ): Uint8Array => {
      const rgba = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const border = x < 4 || x >= W - 4 || y < 4 || y >= H - 4;
          const idx = (y * W + x) * 4;
          rgba[idx] = border ? 240 : bg[0];
          rgba[idx + 1] = border ? 240 : bg[1];
          rgba[idx + 2] = border ? 240 : bg[2];
          rgba[idx + 3] = 255;
        }
      }
      for (const ln of lines) {
        const s = ln.scale;
        const totalW = ln.text.length * 6 * s - s;
        let cx = Math.floor((W - totalW) * 0.5);
        for (const ch of ln.text) {
          const g = FONT[ch] ?? FONT[" "];
          for (let r = 0; r < 7; r++) {
            for (let c = 0; c < 5; c++) {
              if (g[r][c] !== "1") continue;
              for (let dy = 0; dy < s; dy++) {
                for (let dx = 0; dx < s; dx++) {
                  const px = cx + c * s + dx;
                  const py = ln.y + r * s + dy;
                  if (px >= 0 && px < W && py >= 0 && py < H) {
                    const idx = (py * W + px) * 4;
                    rgba[idx] = 245;
                    rgba[idx + 1] = 245;
                    rgba[idx + 2] = 245;
                  }
                }
              }
            }
          }
          cx += 6 * s;
        }
      }
      return rgba;
    };
    const postRgba = new Uint8Array(32 * 32 * 4);
    for (let i = 0; i < 32 * 32; i++) {
      postRgba[i * 4] = 90;
      postRgba[i * 4 + 1] = 95;
      postRgba[i * 4 + 2] = 100;
      postRgba[i * 4 + 3] = 255;
    }
    const signsTxd = buildRw33Txd([
      {
        name: "sign_exit18",
        width: 256,
        height: 128,
        rgba: renderGuideSign([14, 91, 45], [
          { text: "EXIT 18", scale: 3, y: 14 },
          { text: "WESTCHESTER", scale: 3, y: 48 },
          { text: "1/2 MILE >", scale: 3, y: 84 },
        ]),
        opaque: true,
      },
      {
        name: "sign_asylum",
        width: 256,
        height: 128,
        rgba: renderGuideSign([91, 58, 30], [
          { text: "STATE ASYLUM", scale: 3, y: 24 },
          { text: "AHEAD  ^", scale: 3, y: 74 },
        ]),
        opaque: true,
      },
      {
        name: "sign_newark",
        width: 256,
        height: 128,
        rgba: renderGuideSign([14, 91, 45], [
          { text: "I-287 NORTHWEST", scale: 2, y: 16 },
          { text: "NEWARK   24 MI", scale: 2, y: 52 },
          { text: "PHILADELPHIA 98", scale: 2, y: 88 },
        ]),
        opaque: true,
      },
      {
        name: "sign_albany",
        width: 256,
        height: 128,
        rgba: renderGuideSign([14, 91, 45], [
          { text: "I-87 NORTHEAST", scale: 2, y: 16 },
          { text: "ALBANY  135 MI", scale: 2, y: 52 },
          { text: "BOSTON  215 MI", scale: 2, y: 88 },
        ]),
        opaque: true,
      },
      {
        name: "sign_post",
        width: 32,
        height: 32,
        rgba: postRgba,
        opaque: true,
      },
    ]);
    await Deno.writeFile(join(modelsImgDir, "nshoresigns.txd"), signsTxd);

    // Patch sr_6 in localsignsub.txd (Cochrane Dam / Cedar Grove / Wichita Gardens + Westchester ^)
    // suburbansigns6.dff maps V=[0.147..0.849] (y=38..217 on 256x256) onto the sign face.
    {
      const localTxd = imgReader.read("localsignsub.txd");
      const ldv = new DataView(localTxd.buffer, localTxd.byteOffset, localTxd.byteLength);
      const texDictEnd = 12 + ldv.getUint32(4, true);
      const sr6Rgba = renderGuideSign(
        [24, 92, 56],
        [
          { text: "^  WESTCHESTER  ^", scale: 2, y: 54 },
          { text: "COCHRANE DAM", scale: 2, y: 96 },
          { text: "CEDAR GROVE", scale: 2, y: 138 },
          { text: "WITCHITA GARDENS", scale: 2, y: 180 },
        ],
        256,
        256,
      );
      // Draw top/bottom white border inside the mapped V=[0.147..0.849] (y=38..217) region
      for (let y = 0; y < 256; y++) {
        const inMapped = y >= 38 && y <= 217;
        const hBorder = y >= 38 && y <= 41 || y >= 214 && y <= 217;
        for (let x = 0; x < 256; x++) {
          if (!inMapped) continue;
          if (hBorder) {
            const idx = (y * 256 + x) * 4;
            sr6Rgba[idx] = 245;
            sr6Rgba[idx + 1] = 245;
            sr6Rgba[idx + 2] = 245;
          }
        }
      }
      const sr6SingleTxd = buildRw33Txd([
        {
          name: "sr_6",
          width: 256,
          height: 256,
          rgba: sr6Rgba,
          opaque: true,
        },
      ]);
      const newSr6Chunk = sr6SingleTxd.subarray(28, sr6SingleTxd.length - 12);
      const outParts: Uint8Array[] = [];
      let p = 28;
      outParts.push(localTxd.subarray(12, 28));
      while (p + 12 <= texDictEnd) {
        const t = ldv.getUint32(p, true);
        const s = ldv.getUint32(p + 4, true);
        const chunk = localTxd.subarray(p, p + 12 + s);
        if (t === 0x15) {
          const nm = dec
            .decode(localTxd.subarray(p + 32, p + 64))
            .replace(/\0.*/, "")
            .toLowerCase();
          outParts.push(nm === "sr_6" ? newSr6Chunk : chunk);
        } else {
          outParts.push(chunk);
        }
        p += 12 + s;
      }
      await Deno.writeFile(
        join(modelsImgDir, "localsignsub.txd"),
        rwChunk(0x16, concat(outParts)),
      );
    }

    const makeGuideSignDff = async (name: string, texName: string, modelId: number) => {
      const mb = createMeshBuilder([0, 0, 0], field, false);
      const col = 0xffffffff;
      const hw = 2.4, z0 = 2.6, z1 = 5.0;
      // Front face (facing -Y) & Back face
      mb.addTexturedTri({ p: [-hw, -0.06, z0], uv: [0, 1], col }, { p: [hw, -0.06, z0], uv: [1, 1], col }, { p: [hw, -0.06, z1], uv: [1, 0], col }, [0, -1, 0], 0);
      mb.addTexturedTri({ p: [-hw, -0.06, z0], uv: [0, 1], col }, { p: [hw, -0.06, z1], uv: [1, 0], col }, { p: [-hw, -0.06, z1], uv: [0, 0], col }, [0, -1, 0], 0);
      mb.addTexturedTri({ p: [hw, 0.06, z0], uv: [0, 1], col }, { p: [-hw, 0.06, z0], uv: [1, 1], col }, { p: [-hw, 0.06, z1], uv: [1, 0], col }, [0, 1, 0], 1);
      mb.addTexturedTri({ p: [hw, 0.06, z0], uv: [0, 1], col }, { p: [-hw, 0.06, z1], uv: [1, 0], col }, { p: [hw, 0.06, z1], uv: [0, 0], col }, [0, 1, 0], 1);
      // Twin steel posts (grounded -1.2m below origin so sloped highway shoulders never float)
      for (const px of [-1.4, 1.4]) {
        mb.addTexturedTri({ p: [px - 0.08, -0.05, -1.2], uv: [0, 0], col }, { p: [px + 0.08, -0.05, -1.2], uv: [1, 0], col }, { p: [px + 0.08, -0.05, z0], uv: [1, 1], col }, [0, -1, 0], 1);
        mb.addTexturedTri({ p: [px - 0.08, -0.05, -1.2], uv: [0, 0], col }, { p: [px + 0.08, -0.05, z0], uv: [1, 1], col }, { p: [px - 0.08, -0.05, z0], uv: [0, 1], col }, [0, -1, 0], 1);
      }
      // Patch texName into cloned matChunk[0] and sign_post into matChunk[1]
      const patchMatTex = (chunk: Uint8Array, nm: string): Uint8Array => {
        const copy = new Uint8Array(chunk);
        const dv = new DataView(copy.buffer);
        // Find 0x06 Texture -> 0x02 String
        let p = 12 + 12 + dv.getUint32(16, true);
        if (p + 12 < copy.length && dv.getUint32(p, true) === 0x06) {
          const strChunk = p + 12 + 12 + dv.getUint32(p + 16, true);
          const raw = enc.encode(nm);
          const strLen = dv.getUint32(strChunk + 4, true);
          copy.fill(0, strChunk + 12, strChunk + 12 + strLen);
          copy.set(raw.subarray(0, strLen - 1), strChunk + 12);
        }
        return copy;
      };
      const signMats = [
        patchMatTex(roadDonorMatChunks[0], texName),
        patchMatTex(roadDonorMatChunks[1], "sign_post"),
      ];
      const dff = serializeTerrainDff(mb.mesh, name, signMats).dff;
      await Deno.writeFile(join(modelsImgDir, `${name}.dff`), dff);
      colMap.set(
        name.toLowerCase(),
        encodeColEntry(
          name,
          modelId,
          [{ min: [-1.5, -0.15, -1.0], max: [1.5, 0.15, 5.0] }],
          [],
          [],
          { min: [-2.6, -0.3, -1.2], max: [2.6, 0.3, 5.2], center: [0, 0, 2.5], radius: 4.5 },
        ),
      );
    };
    await makeGuideSignDff("nshore_sign18", "sign_exit18", 3182);
    await makeGuideSignDff("nshore_signasy", "sign_asylum", 3183);
    await makeGuideSignDff("nshore_signnw", "sign_newark", 3198);
    await makeGuideSignDff("nshore_signne", "sign_albany", 3199);
  }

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
    const sz = dvTmp.getUint32(cp + 4, true);
    const total = 8 + sz;
    const nm = dec
      .decode(baseGenericCol.subarray(cp + 8, cp + 30))
      .replace(/\0.*/, "")
      .toLowerCase();
    if (nm !== "wc_hospital" && nm !== "lodwc_hosp") {
      keptClean.push(baseGenericCol.subarray(cp, cp + total));
    }
    cp += total;
  }
  await Deno.writeFile(
    genericColPath,
    mergeIntoGenericCol(concat(keptClean), colMap),
  );

  // 5. Patch generic.IDE (bump wchospital drawDist to 299)
  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  await ensureDir(dirname(idePath));
  const ideText = (await fileExists(idePath))
    ? await Deno.readTextFile(idePath)
    : await Deno.readTextFile(join(gta3Dir, "data", "maps", "generic.IDE"));
  const ideLines = MANAGED_OBJ_SPECS.map((s) => {
    const drawDist = s.name === "wchospital" ? 299 : s.drawDist;
    return `${s.id}, ${s.name}, ${s.txd}, 1, ${drawDist}, 0`;
  });
  const { updated: patchedIdeObjs, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    ideLines,
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) =>
      MANAGED_IDS.has(Number(ln.split(",")[0]?.trim())) ||
      MANAGED_NAMES.has(ln.split(",")[1]?.trim().toLowerCase() ?? ""),
  );

  // 5b. Generate ped & car path blocks in generic.IDE for 4-lane Interstate & tunnels
  const buildPathBlock = (
    kind: "car" | "ped",
    id: number,
    name: string,
    origin: Vec3,
    worldPts: Vec3[],
    leftLanes: number,
    rightLanes: number,
    extStart: boolean,
    extEnd: boolean,
  ): string[] => {
    // GTA III path blocks must contain up to 12 nodes
    const sampled: Vec3[] = [];
    if (worldPts.length <= 12) {
      sampled.push(...worldPts);
    } else {
      for (let i = 0; i < 12; i++) {
        const idx = Math.round((i / 11) * (worldPts.length - 1));
        sampled.push(worldPts[idx]);
      }
    }
    // GTA III requires type=2 (internal) nodes FIRST, then type=1 (external) nodes, then type=0 (unused).
    const ordered: { pt: Vec3; type: number; next: number }[] = [];
    const n = sampled.length;
    if (n >= 3) {
      const iStart = extStart ? 1 : 0;
      const iEndIdx = extEnd ? n - 2 : n - 1;
      for (let i = iStart; i <= iEndIdx; i++) {
        ordered.push({ pt: sampled[i], type: 2, next: i === iStart ? -1 : ordered.length - 1 });
      }
      if (extStart) ordered.push({ pt: sampled[0], type: 1, next: 0 });
      if (extEnd) ordered.push({ pt: sampled[n - 1], type: 1, next: iEndIdx - iStart });
    } else {
      for (let i = 0; i < n; i++) {
        ordered.push({ pt: sampled[i], type: 2, next: i === 0 ? -1 : i - 1 });
      }
    }
    const out: string[] = [`${kind}, ${id}, ${name}`];
    for (let i = 0; i < 12; i++) {
      if (i < ordered.length) {
        const { pt, type, next } = ordered[i];
        const lx = Math.round((pt[0] - origin[0]) * 16);
        const ly = Math.round((pt[1] - origin[1]) * 16);
        const lz = Math.round((pt[2] - origin[2]) * 16);
        const med = kind === "car" && leftLanes > 1 ? 32 : 0;
        out.push(`\t${type}, ${next}, 0, ${lx}, ${ly}, ${lz}, ${med}, ${leftLanes}, ${rightLanes}`);
      } else {
        out.push(`\t0, -1, 0, 0, 0, 0, 0, ${leftLanes}, ${rightLanes}`);
      }
    }
    return out;
  };

  const rPts = routes.roadPath.pts;
  const iEnd = rPts.length - 1;
  const cutIdx = (targetX: number) => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < rPts.length; i++) {
      const d = Math.abs(rPts[i][0] - targetX);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };
  const iC1 = cutIdx(-70.0), iC2 = cutIdx(180.0), iC3 = cutIdx(420.0);
  const offsetSidewalk = (pts: Vec3[], dist: number): Vec3[] =>
    pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.max(1e-4, Math.hypot(dx, dy));
      return [p[0] + (-dy / len) * dist, p[1] + (dx / len) * dist, p[2] + 0.16];
    });

  // Disabled custom path blocks in generic.IDE pending 0x00429CAA PreparePathDataForType fix.
  const pathLines: string[] = [];

  // Strip any existing managed path blocks (3167..3176) before appending updated ones
  const nlIde = patchedIdeObjs.includes("\r\n") ? "\r\n" : "\n";
  const patchedIde = patchedIdeObjs.replace(
    /^(path\r?\n)([\s\S]*?)(\r?\nend)/m,
    (_m, hdr: string, body: string, end: string) => {
      const kept: string[] = [];
      let skipping = false;
      for (const ln of body.split(/\r?\n/)) {
        if (/^(car|ped),/i.test(ln)) {
          const pid = Number(ln.split(",")[1]?.trim());
          skipping = MANAGED_IDS.has(pid);
        }
        if (!skipping) kept.push(ln);
      }
      return `${hdr}${[...kept, ...pathLines].join(nlIde)}${end}`;
    },
  );
  if (ideChanged || patchedIde !== ideText || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  // 6. Patch landne.ipl (seed from vanilla LANDne.ipl so prior broken runs don't persist,
  // while preserving custom placements from sibling builders such as stairs and speed signs)
    const HILL_TUNNEL2_INST =
      "2614, hill_tunnel2, -280.278, 456.105, 93.9979, 1, 1, 1, 0, 0, 0, 1";
    const iplPath = join(landneDir, "landne.ipl");
    const vanillaIplPath = join(gta3Dir, "data", "maps", "landne", "LANDne.ipl");
    const iplText = await Deno.readTextFile(vanillaIplPath);

    const PRESERVED_SIBLING_IDS = new Set([1271, 1272, 1273, 1274, 3194, 3195, 3196, 3197]);
    const siblingLines: string[] = [];
    if (await fileExists(iplPath)) {
      const existingIpl = await Deno.readTextFile(iplPath);
      const instMatch = existingIpl.match(/^inst\r?\n([\s\S]*?)\r?\nend/m);
      if (instMatch) {
        for (const ln of instMatch[1].split(/\r?\n/)) {
          const id = Number(ln.split(",")[0]?.trim());
          if (PRESERVED_SIBLING_IDS.has(id)) siblingLines.push(ln.trim());
        }
      }
    }

    const existingTreeXYs: [number, number][] = [];
    for (const ln of iplText.split(/\r?\n/)) {
      const p = ln.trim().split(",").map((s) => s.trim());
      if (p.length >= 4 && /^(veg|treepatch)/i.test(p[1])) {
        existingTreeXYs.push([Number(p[2]), Number(p[3])]);
      }
    }
    const hillTreeLines = generateShoresideHillTrees({
      sampleTerrainZ: sampleMeshTerrainZ,
      dirtRoadPolys: [DIRT_MAIN_PTS, DIRT_BRANCH_PTS],
      roadPath: routes.roadPath,
      westTunnelPath: routes.westTunnelPath,
      eastTunnelPath: routes.eastTunnelPath,
      pylonPts,
      hospitalCenter: HOSP_CENTER,
      existingTreeXYs,
    });

    const instLines = [
      ...tiles
        .filter((b) => b.name !== "nshore_plug")
        .map(
          (b) =>
            `${b.id}, ${b.name}, ${b.origin[0].toFixed(2)}, ${b.origin[1].toFixed(2)}, ${b.origin[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
        ),
      `3172, wchospital, ${HOSP_CENTER[0].toFixed(2)}, ${HOSP_CENTER[1].toFixed(2)}, ${HOSP_CENTER[2].toFixed(3)}, 1, 1, 1, 0, 0, 0, 1`,
      `3173, LODospital, ${HOSP_CENTER[0].toFixed(2)}, ${HOSP_CENTER[1].toFixed(2)}, ${HOSP_CENTER[2].toFixed(3)}, 1, 1, 1, 0, 0, 0, 1`,
      ...pylonBuilds.map(({ origin, yaw }) => {
        const sz = Math.sin(-yaw * 0.5);
        const cz = Math.cos(-yaw * 0.5);
        return `3180, nshore_pylon, ${origin[0].toFixed(2)}, ${origin[1].toFixed(2)}, ${origin[2].toFixed(2)}, 1, 1, 1, 0, 0, ${sz.toFixed(6)}, ${cz.toFixed(6)}`;
      }),
      ...lineChunks.map(
        (lc) =>
          `${lc.id}, ${lc.name}, ${lc.origin[0].toFixed(2)}, ${lc.origin[1].toFixed(2)}, ${lc.origin[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
      ),
      // Traffic Signals at T-junction (-244, 740) and Hospital junction (276, 1037)
      // Base @ local [+3.00, +0.15, -3.27], arm @ -X, seated 0.5..1.1m behind curb on Pave04_128
      `1405, trafficlight1, -256.23, 722.05, 174.93, 1, 1, 1, 0, 0, -0.994938, 0.100489`,
      `1405, trafficlight1, -256.91, 741.33, 174.49, 1, 1, 1, 0, 0, -0.790435, 0.612545`,
      `1405, trafficlight1, -236.82, 737.70, 174.63, 1, 1, 1, 0, 0, 0.141421, 0.989949`,
      `1405, trafficlight1, 271.90, 1024.65, 163.43, 1, 1, 1, 0, 0, 1.000000, 0.000000`,
      `1405, trafficlight1, 285.05, 1029.50, 163.43, 1, 1, 1, 0, 0, 0.707107, 0.707107`,
      // Highway Guide Signs: Exit 18 Westchester (1/2 mile) & State Asylum (past Hospital), seated on right shoulder off sidewalk
      ...[
        { id: 3182, name: "nshore_sign18", xTarget: -237.7 },
        { id: 3183, name: "nshore_signasy", xTarget: 325.0 },
        { id: 3183, name: "nshore_signasy", xTarget: 485.0 },
      ].map(({ id, name, xTarget }) => {
        const i = cutIdx(xTarget);
        const cp = rPts[i];
        const ct = routes.roadPath.tangents[i];
        const wx = cp[0] + ct[1] * 13.7;
        const wy = cp[1] - ct[0] * 13.7;
        const a = Math.atan2(-ct[0], ct[1]);
        const qz = Math.sin(-a * 0.5);
        const qw = Math.cos(-a * 0.5);
        const ca = Math.cos(a), sa = Math.sin(a);
        const zL = sampleWorldTerrainZ(wx - 1.4 * ca, wy - 1.4 * sa);
        const zR = sampleWorldTerrainZ(wx + 1.4 * ca, wy + 1.4 * sa);
        const wz = Math.max(zL, zR, cp[2] + 0.16);
        return `${id}, ${name}, ${wx.toFixed(2)}, ${wy.toFixed(2)}, ${wz.toFixed(2)}, 1, 1, 1, 0, 0, ${qz.toFixed(6)}, ${qw.toFixed(6)}`;
      }),
      // Northwest (Newark/Philadelphia) & Northeast (Albany/Boston) mainland stub guide signs + barricades
      `3198, nshore_signnw, -236.00, 812.00, 167.50, 1, 1, 1, 0, 0, 0.350000, 0.936750`,
      `3199, nshore_signne, 882.00, 1246.00, 189.54, 1, 1, 1, 0, 0, -0.529919, 0.848048`,
      `1349, roadworkbarrier1, -252.00, 825.00, 167.50, 1, 1, 1, 0, 0, 0.350000, 0.936750`,
      `1349, roadworkbarrier1, -257.00, 820.00, 167.50, 1, 1, 1, 0, 0, 0.350000, 0.936750`,
      `1360, trafficcone, -249.00, 822.00, 167.50, 1, 1, 1, 0, 0, 0, 1`,
      `1349, roadworkbarrier1, 908.00, 1262.00, 189.54, 1, 1, 1, 0, 0, -0.529919, 0.848048`,
      `1349, roadworkbarrier1, 912.00, 1256.00, 189.54, 1, 1, 1, 0, 0, -0.529919, 0.848048`,
      `1360, trafficcone, 904.00, 1259.00, 189.54, 1, 1, 1, 0, 0, 0, 1`,
      ...routes.barrierPlacements(),
      ...hillTreeLines,
      ...siblingLines,
    ];

    const { updated: patchedIpl } = patchSectionLines(
      iplText,
      "inst",
      instLines,
      (ln) => {
        const p = ln.split(",").map((s) => s.trim());
        return `${p[0]}|${p[2]}|${p[3]}`;
      },
      (ln) => {
        const parts = ln.split(",").map((s) => s.trim());
        const id = Number(parts[0]);
        const nm = parts[1]?.toLowerCase() ?? "";
        if (id === 2614 || nm === "hill_tunnel2") return false;
        if (MANAGED_IDS.has(id) || MANAGED_NAMES.has(nm)) return true;
        return routes.isStaleBarrier(id, Number(parts[2]), Number(parts[3]));
      },
    );

    // Guarantee vanilla hill_tunnel2 placement is present inside the `inst` block
    const finalIpl = patchedIpl.includes("hill_tunnel2")
      ? patchedIpl
      : patchedIpl.replace(
          /^(inst\r?\n)([\s\S]*?)(\r?\nend)/m,
          (_m, hdr: string, body: string, end: string) =>
            `${hdr}${body}${body.endsWith("\n") ? "" : "\n"}${HILL_TUNNEL2_INST}${end}`,
        );

    await Deno.writeTextFile(iplPath, finalIpl);

    // 7. Patch HUD radar & MenuMapIII pause-menu map tiles (radar10..13, 18..21, 27)
    await patchNorthRadarTiles(gta3Dir, repoDir, field, routes);

  return {
    patchedChunks: colRes.patchedChunks,
    removedWalls: colRes.removedWalls,
    restoredFaces: colRes.restoredFaces,
    tiles: tiles.length + 2,
    hillTrees: hillTreeLines.length,
    totalTris,
    totalColFaces,
  };
}

if (import.meta.main) {
  const res = await buildNorthShoreside(Deno.cwd());
  console.log(
    `Built northern Shoreside Vale & Westchester County: ` +
      `patched ${res.patchedChunks} LANDne chunks (removedWalls=${res.removedWalls}, restoredFaces=${res.restoredFaces}), ` +
      `generated/copied ${res.tiles} DFFs (${res.totalTris} custom tris, ${res.totalColFaces} COL faces), ` +
      `placed ${res.hillTrees} hill pine trees.`,
  );
}
