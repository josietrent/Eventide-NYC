/**
 * build-north-shoreside.ts
 *
 * Modularized orchestrator wiring scripts/ns/*, scripts/north-tunnels.ts,
 * and scripts/north-routes.ts to build northern Shoreside Vale & Westchester
 * County terrain, cleaned tunnels, I-287 + spur roads, and Westchester Hospital.
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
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
  type NorthRoutesPlan,
} from "./north-routes.ts";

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

const isEastPortalOpening = (a: Vec3, b: Vec3, c: Vec3): boolean => {
  const cx = (a[0] + b[0] + c[0]) / 3;
  const cy = (a[1] + b[1] + c[1]) / 3;
  return cx >= -263.5 && cx <= -248.5 && cy >= 666.0 && cy <= 684.0;
};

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
    routes.appendRoadBandYs(x, yRow1 + 1.5, yN, innerYs);
    const sorted = mergeSortedYs(innerYs.filter((v) => v >= yLocalRim + 2.0));
    return [pt(x, yLocalRim), ...sorted.map((y) => pt(x, y))];
  });
  for (let c = 0; c < cols.length - 1; c++) {
    zipperColumns(mb, cols[c].slice(1), cols[c + 1].slice(1), isEastPortalOpening);
  }
  zipperRimToRow1(
    mb,
    clampedRimSlice,
    cols.map((col) => col[1]),
    isEastPortalOpening,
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
  // the +8.5m tunnel ceiling from mouth to mouth.
  if (y >= 496.0 && x <= -252.0 && y <= 676.0) {
    const roofPts = pts.filter((p) => p[1] >= 494.0 && p[1] <= 668.0);
    if (roofPts.length >= 2) {
      const { dist, bestZ } = closestSegZ(roofPts);
      if (dist <= 24.0) {
        const target = lerp(bestZ + 9.2, outZ, smoothstep(14.0, 24.0, dist));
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
        const wRim = field.westRim;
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
        buildValleyTileGrid(
          mb,
          rim.slice(i754, i597 + 1),
          [rim[i754][0], rim[i754 + 1][0], rim[i754 + 2][0], rim[i597][0]],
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
      [-295.0, 650.0, 130.0],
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
          -296.0,
          -280.0,
          -263.9,
          -256.0,
        ];
        const approachYs = [
          445.0, 480.0, 493.0, 502.0, 510.0, 520.0, 535.0, 550.0, 565.0, 580.0,
          595.0, 610.0, 622.0, 631.0, 636.0, 652.0, 662.0, 674.0,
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
              skipSouthPortalWall(a, b, cPt) || isEastPortalOpening(a, b, cPt),
          );
        }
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
            -296.0,
            -280.0,
            -263.9,
            -263.1,
            -262.5,
            -261.9,
            -259.5,
            -256.0,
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
        const xs9 = [x541, 560.0, 580.0, 600.0, 645.0, x690];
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
        buildUplandStrip(
          mb,
          field,
          routes,
          [x690, 758.0, x825],
          [pCrest690, field.lodCrestPt(758.0), pCrest825],
        );
      },
    ),
  );

  builds.push(
    makeTile(
      "nshore_app01",
      [-345.0, 425.0, 95.0],
      terrainDonorMatChunks,
      false,
      (mb) => {
        const appXs = [
          -429.4, -424.4, -408.0, -399.0, -390.8, -384.0, -377.9, -365.0,
          -355.2, -345.0, -335.0, -325.5, -308.0, -293.1, -290.5,
        ];
        const curbKnots: [number, number, number][] = [
          [-429.4, 364.55, 89.15],
          [-424.4, 363.6, 89.35],
          [-390.8, 361.9, 89.25],
          [-377.9, 362.9, 88.15],
          [-355.2, 366.4, 85.45],
          [-325.5, 373.2, 81.2],
          [-308.0, 376.3, 79.15],
          [-293.1, 381.6, 77.35],
          [-290.5, 382.4, 77.25],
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

        const rowFracs = [0.0, 0.25, 0.5, 0.65, 0.75, 0.82, 0.88, 0.94, 1.0];
        const grid: Vec3[][] = appXs.map((x) => {
          const [yS, zS] = southEdgeYZ(x);
          const [yRim, zRim] = field.southRimYZ(x);
          const blend = Math.max(
            0,
            Math.min(1, (x - -375.0) / (-317.0 - -375.0)),
          );
          const yN = lerp(yRim, 434.5, blend);
          const zN = lerp(Math.min(zRim, 114.0), 87.55, blend);
          return rowFracs.map((f) => {
            const wy = lerp(yS, yN, f);
            const wz = lerp(zS, zN, f);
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
        // East flank of southern tunnel approach (-269.0 to -263.9)
        const eastXs = [-269.7, -263.9];
        const eastGrid: Vec3[][] = eastXs.map((x) =>
          rowFracs.map((f) => [x, lerp(382.4, 432.5, f), lerp(77.5, 88.0, f)]),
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
            if (!isEastPortalOpening(p0, p1, p2)) mb.addUpTri(p0, p1, p2, 0);
            if (!isEastPortalOpening(p0, p2, p3)) mb.addUpTri(p0, p2, p3, 0);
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
  const roadDonorMatChunks = [
    findRdMat("road_yellowline256hv"),
    findRdMat("curb_64h"),
    findRdMat("pave04_128"),
    clif122.matChunks[grassIdx],
  ];

  const tiles = generateAllTiles(
    field,
    routes,
    terrainDonorMatChunks,
    roadDonorMatChunks,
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
    const relit = relightRidgeDff(
      imgReader.read(`${name}.dff`),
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
    const relit = relightRidgeDff(
      imgReader.read(`${name}.dff`),
      origin,
      field.prelitAt,
    );
    await Deno.writeFile(join(modelsImgDir, `${name}.dff`), relit);
  }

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
  const { updated: patchedIde, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    ideLines,
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) =>
      MANAGED_IDS.has(Number(ln.split(",")[0]?.trim())) ||
      MANAGED_NAMES.has(ln.split(",")[1]?.trim().toLowerCase() ?? ""),
  );
  if (ideChanged || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  // 6. Patch landne.ipl (seed from vanilla LANDne.ipl so prior broken runs don't persist,
  // while preserving custom placements from sibling builders such as stairs and speed signs)
    const HILL_TUNNEL2_INST =
      "2614, hill_tunnel2, -280.278, 456.105, 93.9979, 1, 1, 1, 0, 0, 0, 1";
    const iplPath = join(landneDir, "landne.ipl");
    const vanillaIplPath = join(gta3Dir, "data", "maps", "landne", "LANDne.ipl");
    const iplText = await Deno.readTextFile(vanillaIplPath);

    const PRESERVED_SIBLING_IDS = new Set([1271, 1272, 1273, 1274]);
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

    const instLines = [
      ...tiles
        .filter((b) => b.name !== "nshore_plug")
        .map(
          (b) =>
            `${b.id}, ${b.name}, ${b.origin[0].toFixed(2)}, ${b.origin[1].toFixed(2)}, ${b.origin[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
        ),
      `3172, wchospital, ${HOSP_CENTER[0].toFixed(2)}, ${HOSP_CENTER[1].toFixed(2)}, ${HOSP_CENTER[2].toFixed(3)}, 1, 1, 1, 0, 0, 0, 1`,
      `3173, LODospital, ${HOSP_CENTER[0].toFixed(2)}, ${HOSP_CENTER[1].toFixed(2)}, ${HOSP_CENTER[2].toFixed(3)}, 1, 1, 1, 0, 0, 0, 1`,
      ...routes.barrierPlacements(),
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
