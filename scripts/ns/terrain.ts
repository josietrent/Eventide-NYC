/**
 * ns/terrain.ts — LOD-coast / vanilla-rim terrain height field for the northern
 * Shoreside Vale and Westchester upland. The route module supplies the road
 * surface (`i287`), the trench carve (`trench`) and the extra north-edge room.
 */

import {
  clamp,
  type Gta3ImgReader,
  LOD_COAST_ORIGIN,
  lerp,
  NORTH_CHUNK_ORIGINS,
  parseDff,
  smoothstep,
  type Vec3,
} from "./core.ts";
import { closestOnPolyline2D, distToSegment2D, sampleAtX } from "./geom.ts";

export interface LodTri {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  matName: string;
}

export interface RouteHooks {
  /** I-287 centreline, monotonic in X (surface route that sets terrain height). */
  i287: Vec3[];
  /** Carves a corridor trench into terrain height `z` at (x, y). */
  trench(x: number, y: number, z: number, isLod: boolean): number;
}

export interface TerrainField {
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

export function buildTerrainField(
  imgReader: Gta3ImgReader,
  routes: RouteHooks,
): TerrainField {
  const roadPts = routes.i287;
  const roadSampleAtX = (x: number) => sampleAtX(roadPts, x);
  const roadEnd = roadPts[roadPts.length - 1];

  const worldPool: Vec3[] = [];
  for (const [name, org] of Object.entries(NORTH_CHUNK_ORIGINS)) {
    const parsed = parseDff(imgReader.read(`${name}.dff`));
    for (const v of parsed.verts) {
      worldPool.push([v[0] + org[0], v[1] + org[1], v[2] + org[2]]);
    }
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
    const a = lodDff.verts[t.a],
      b = lodDff.verts[t.b],
      c = lodDff.verts[t.c];
    const w = (p: Vec3): Vec3 => [
      p[0] + LOD_COAST_ORIGIN[0],
      p[1] + LOD_COAST_ORIGIN[1],
      p[2] + LOD_COAST_ORIGIN[2],
    ];
    return { a: w(a), b: w(b), c: w(c), matName: lodDff.mats[t.mat] ?? "" };
  });
  const lodGrassTris = lodTris.filter((t) =>
    t.matName.toLowerCase().includes("grass")
  );
  const lodCliffTris = lodTris.filter((t) =>
    t.matName.toLowerCase().includes("cliff")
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
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
        return az + u * (cz - az) + v * (bz - az);
      }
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
    if (best > 0.3) throw new Error(`Missing LOD vertex near (${ax}, ${ay}, ${az})`);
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

  // Extended northern edge well clear of I-287 all the way east into Westchester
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

  const baseNorthEdgeY = (x: number): number => {
    if (x <= northKnots[0][0]) return northKnots[0][1];
    for (let i = 1; i < northKnots.length; i++) {
      if (x <= northKnots[i][0]) {
        return lerp(
          northKnots[i - 1][1],
          northKnots[i][1],
          (x - northKnots[i - 1][0]) / (northKnots[i][0] - northKnots[i - 1][0]),
        );
      }
    }
    return northKnots[northKnots.length - 1][1];
  };

  // The terrain must extend ~46 m north of the highway centreline everywhere.
  const northEdgeY = (x: number): number => {
    const base = baseNorthEdgeY(x);
    const r = roadSampleAtX(clamp(x, roadPts[0][0], roadEnd[0]));
    return r ? Math.max(base, r.y + 46) : base;
  };

  const southRimYZ = (x: number): [number, number] => {
    if (x <= southRim[0][0]) return [southRim[0][1], southRim[0][2]];
    for (let i = 1; i < southRim.length; i++) {
      if (x <= southRim[i][0]) {
        const t = (x - southRim[i - 1][0]) / (southRim[i][0] - southRim[i - 1][0]);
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
    if (r) return r.z;
    const xW = westRim[westRim.length - 1][0],
      zW = westRim[westRim.length - 1][2];
    if (x <= -150) {
      const t = clamp((x - xW) / (-150 - xW), 0, 1);
      const fb = lerp(zW, 161.5, smoothstep(0, 1, t)) - 3.5 * Math.sin(t * Math.PI);
      // Blend into the highway start height so there is no step at its west end.
      return lerp(fb, roadPts[0][2], smoothstep(-790, roadPts[0][0], x));
    }
    return 160.0;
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
        : lerp(roadEnd[2], 186.0, clamp((x - roadEnd[0]) / 80.0, 0, 1));
      const hill =
        x <= 390.0
          ? 0
          : 4.0 * smoothstep(390.0, 750.0, x) * Math.sin((y - crest[1]) / 120.0);
      let zUpland = tRoadZ + hill;

      // Level Westchester Hospital Terrace at exact Z = 160.0m around (268..352, 906..1040)
      const dHosp = Math.hypot(
        Math.max(0, 268.0 - x, x - 352.0),
        Math.max(0, 906.0 - y, y - 1040.0),
      );
      if (dHosp < 18.0) {
        zUpland = lerp(zUpland, 160.0, 1 - smoothstep(0.0, 18.0, dHosp));
      }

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
      return routes.trench(x, y, z, isLod) + lodOffset;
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
        ((x - lodNWStart[0]) * dx + (y - lodNWStart[1]) * dy) / (dx * dx + dy * dy),
        0,
        1,
      );
      const ex = lerp(lodNWStart[0], lodNWPeak[0], proj),
        ey = lerp(lodNWStart[1], lodNWPeak[1], proj);
      const edgeLodZ = lerp(lodNWStart[2], lodNWPeak[2], proj) + lodBias(ex, ey);
      z = lerp(
        z,
        edgeLodZ,
        (1 - smoothstep(0, 55, dLodSeg)) * smoothstep(0, 18, Math.max(0, y - yRef)),
      );
    }

    const closest = closestOnPolyline2D(x, y, valleyRimPoly);
    z = lerp(z, closest.z, 1 - smoothstep(0, 82, closest.dist));
    return routes.trench(x, y, z, isLod) + lodOffset;
  };

  const prelitAt = (x: number, y: number, z: number, isCliff = false): number => {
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
