/**
 * scripts/north-routes.ts
 *
 * Route, tunnel connector, viaduct, and Hospital spur generator for northern
 * Shoreside Vale & Westchester County. Bridges the cleaned vanilla tunnels
 * (hill_tunnel1 / hill_tunnel2) into the I-287 upland ribbon and provides the
 * terrain trench hook, grid densification, barrier stripping, and verification.
 */

import {
  lerp,
  MANAGED_OBJ_SPECS,
  registerSpec,
  ROUTE_ID_BASE,
  smoothstep,
  type Vec3,
} from "./ns/core.ts";
import {
  closestOnPolyline2D,
  type DensePath,
  densifyRoadPath,
  distToSegment2D,
  sampleAtX,
} from "./ns/geom.ts";
import type { RouteHooks, TerrainField } from "./ns/terrain.ts";
import type { CleanTunnel } from "./north-tunnels.ts";

export const DIRT_BRANCH_KNOTS: Vec3[] = [
  [-804.00, 586.50, 124.40],
  [-799.50, 595.00, 123.00],
  [-803.00, 608.00, 120.50],
  [-808.50, 625.00, 119.20],
  [-807.50, 645.00, 119.80],
  [-805.00, 662.77, 122.80],
  [-796.00, 686.00, 128.20],
  [-787.54, 706.00, 133.51],
  [-754.80, 728.00, 133.47],
  [-738.00, 754.00, 133.50],
  [-722.00, 788.00, 140.00],
  [-709.00, 820.00, 147.20],
  [-697.00, 845.00, 154.00],
  [-688.00, 860.50, 158.60],
  [-682.00, 869.00, 160.20],
  [-677.15, 874.39, 161.00],
  [-672.50, 879.50, 161.20],
];

// Upland I-287 control knots from above Cedar Grove tunnel into Westchester County
export const UPLAND_ROAD_KNOTS: Vec3[] = [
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
  [630.0, 1229.0, 174.5],
  [660.0, 1233.0, 182.5],
  [690.0, 1236.0, 189.5],
];

export interface RouteMeshBuilder {
  addTexturedTri(
    v0: { p: Vec3; uv: [number, number]; col: number },
    v1: { p: Vec3; uv: [number, number]; col: number },
    v2: { p: Vec3; uv: [number, number]; col: number },
    hint: Vec3,
    mat: number,
  ): void;
}

export interface RouteTileSpec {
  id: number;
  name: string;
  txd: string;
  drawDist: number;
  lod: boolean;
  origin: Vec3;
  build: (mb: RouteMeshBuilder, field: TerrainField) => void;
}

export interface NorthRoutesPlan {
  hooks: RouteHooks;
  roadPath: DensePath;
  westTunnelPath: DensePath;
  eastTunnelPath: DensePath;
  appendRoadBandYs(
    x: number,
    yLoBound: number,
    yHiBound: number,
    ys: number[],
  ): void;
  routeTileSpecs(): RouteTileSpec[];
  barrierPlacements(): string[];
  isStaleBarrier(id: number, x: number, y: number): boolean;
  isPortalCutout: (a: Vec3, b: Vec3, c: Vec3) => boolean;
  verifyRoutes(
    grassWorldTris: [Vec3, Vec3, Vec3][],
    field: TerrainField,
  ): void;
}

const ROAD_PRELIT = 0xffb8b8b8;

function emitQuad(
  mb: RouteMeshBuilder,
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
): void {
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

/**
 * Builds a smooth swept connector from an open vanilla tunnel portal frame
 * up to a junction point on the upland highway.
 */
function buildTunnelConnectorKnots(
  tunnel: CleanTunnel,
  portalTarget: Vec3,
  approachDir: [number, number],
  isWest: boolean,
): Vec3[] {
  const [px, py, pz] = tunnel.frame.pos;
  const [hx, hy] = tunnel.frame.heading;
  const [tx, ty, tz] = portalTarget;

  if (isWest) {
    const p1: Vec3 = [px + hx * 28.0, py + hy * 28.0, pz + 2.5];
    const p2: Vec3 = [-815.0, 710.0, lerp(pz, 112.0, 0.45)];
    const p3: Vec3 = [-765.0, 815.0, 125.0];
    const p4: Vec3 = [-695.0, 875.0, 142.0];
    const p5: Vec3 = [-560.0, 880.0, 159.0];
    const p6: Vec3 = [-410.0, 820.0, 166.5];
    const p7: Vec3 = [-345.0, 775.0, 169.0];
    const p8: Vec3 = [-288.0, 744.0, 170.5];
    const p9: Vec3 = [-258.0, 736.0, 171.1];
    return [[px, py, pz], p1, p2, p3, p4, p5, p6, p7, p8, p9, [-254.0, 738.0, 171.2]];
  } else {
    const southStart: Vec3 = [-279.5, 374.5, 77.3];
      const southMid: Vec3 = [-279.6, 395.0, 80.5];
      const tunnelMouth: Vec3 = [-280.28, 456.11, 94.0];
      const p1: Vec3 = [px + hx * 26.0, py + hy * 26.0, pz + 2.5];
      const p2: Vec3 = [-365.0, 520.0, 108.0];
      const p3: Vec3 = [-395.0, 585.0, 132.0];
      const p4: Vec3 = [-355.0, 645.0, 154.0];
      const p5: Vec3 = [-274.0, 652.0, 164.5];
      const p5b: Vec3 = [-265.0, 657.0, 166.7];
      const p6: Vec3 = [
        tx - approachDir[0] * 14.0,
        ty - approachDir[1] * 14.0,
        169.3,
      ];
      return [
        [px, py, pz],
        p1,
        p2,
        p3,
        p4,
        p5,
        p5b,
        p6,
        [tx, ty, tz],
      ];
    }
}
export function buildNorthRoutesPlan(
  tunnels: Map<string, CleanTunnel>,
): NorthRoutesPlan {
  const tunnel1 = tunnels.get("hill_tunnel1");
  const tunnel2 = tunnels.get("hill_tunnel2");
  if (!tunnel1 || !tunnel2) {
    throw new Error("buildNorthRoutesPlan requires cleaned hill_tunnel1 and hill_tunnel2");
  }

  const uplandPath = densifyRoadPath(UPLAND_ROAD_KNOTS, 10.0);
  const westJoin = uplandPath.pts[0];
  const westTan = uplandPath.tangents[0];

  const westKnots = buildTunnelConnectorKnots(tunnel1, westJoin, westTan, true);
  const eastKnots = buildTunnelConnectorKnots(tunnel2, westJoin, westTan, false);

  const westTunnelPath = densifyRoadPath(westKnots, 10.0);
  const eastTunnelPath = densifyRoadPath(eastKnots, 10.0);

  // Monotonic-in-X I-287 centerline for terrain height hook
  const i287MonoKnots: Vec3[] = [
    [-765.0, 815.0, 134.0],
    [-695.0, 875.0, 148.0],
    [-560.0, 880.0, 159.0],
    [-410.0, 820.0, 166.5],
    ...UPLAND_ROAD_KNOTS,
  ];

  const isWestUnder = (p: Vec3): boolean => p[0] < -296.0;
  const isEastUnder = (p: Vec3): boolean => p[1] < 672.0;

  interface PortalMouth {
    p: Vec3;
    t: [number, number];
    nL: [number, number];
    borePts: DensePath["pts"];
  }

  const findUpperPortalMouth = (
    path: DensePath,
    enclosedFn: (p: Vec3) => boolean,
    minUnderFn: (p: Vec3) => boolean,
  ): PortalMouth => {
    let lastUnderIdx = 0;
    for (let i = 0; i < path.pts.length - 1; i++) {
      const a = path.pts[i];
      const b = path.pts[i + 1];
      const mid: Vec3 = [
        (a[0] + b[0]) * 0.5,
        (a[1] + b[1]) * 0.5,
        (a[2] + b[2]) * 0.5,
      ];
      if (enclosedFn(mid)) lastUnderIdx = i + 1;
    }
    const p = path.pts[lastUnderIdx];
    const t3 = path.tangents[lastUnderIdx];
    const tl = Math.hypot(t3[0], t3[1]) || 1;
    const t: [number, number] = [t3[0] / tl, t3[1] / tl];
    const nL: [number, number] = [-t[1], t[0]];
    const borePts = path.pts.filter((pt) => {
      if (!minUnderFn(pt)) return false;
      const along = (pt[0] - p[0]) * t[0] + (pt[1] - p[1]) * t[1];
      return along <= -1.0;
    });
    return { p, t, nL, borePts };
  };

  const westMouth = findUpperPortalMouth(
    westTunnelPath,
    isWestUnder,
    (p) => p[0] >= -845.0,
  );
  const eastMouth = findUpperPortalMouth(
    eastTunnelPath,
    isEastUnder,
    (p) => p[1] >= 497.0,
  );

  // Underground mountain tunnels must NOT trench the mountain down to roadZ;
  // only trench their open surface exits strictly in front of each mouth (along >= -0.25).
  const westExitPts = westTunnelPath.pts.filter(
    (p) => (p[0] - westMouth.p[0]) * westMouth.t[0] + (p[1] - westMouth.p[1]) * westMouth.t[1] >= -0.25,
  );
  const eastExitPts = eastTunnelPath.pts.filter(
    (p) => (p[0] - eastMouth.p[0]) * eastMouth.t[0] + (p[1] - eastMouth.p[1]) * eastMouth.t[1] >= -0.25,
  );
  const allCorridorPaths: DensePath[] = [
    uplandPath,
    ...(westExitPts.length >= 2
      ? [{ ...westTunnelPath, pts: westExitPts }]
      : []),
    ...(eastExitPts.length >= 2
      ? [{ ...eastTunnelPath, pts: eastExitPts }]
      : []),
  ];

  const isPortalCutout = (a: Vec3, b: Vec3, c: Vec3): boolean => {
    const minZ = Math.min(a[2], b[2], c[2]);
    const maxZ = Math.max(a[2], b[2], c[2]);
    for (const mouth of [westMouth, eastMouth]) {
      if (minZ >= mouth.p[2] + 13.5 || maxZ <= mouth.p[2] + 0.35) continue;
      const alA = (a[0] - mouth.p[0]) * mouth.t[0] + (a[1] - mouth.p[1]) * mouth.t[1];
      const alB = (b[0] - mouth.p[0]) * mouth.t[0] + (b[1] - mouth.p[1]) * mouth.t[1];
      const alC = (c[0] - mouth.p[0]) * mouth.t[0] + (c[1] - mouth.p[1]) * mouth.t[1];
      const minAl = Math.min(alA, alB, alC);
      const maxAl = Math.max(alA, alB, alC);
      const cAl = (alA + alB + alC) / 3;
      if (cAl <= -2.8 && !(maxAl > -0.2 && minAl < 2.5)) continue;
      if (cAl >= 3.5 && minAl >= 2.0) continue;
      const ltA = (a[0] - mouth.p[0]) * mouth.nL[0] + (a[1] - mouth.p[1]) * mouth.nL[1];
      const ltB = (b[0] - mouth.p[0]) * mouth.nL[0] + (b[1] - mouth.p[1]) * mouth.nL[1];
      const ltC = (c[0] - mouth.p[0]) * mouth.nL[0] + (c[1] - mouth.p[1]) * mouth.nL[1];
      const cLt = (ltA + ltB + ltC) / 3;
      const minAbsLt = Math.min(Math.abs(ltA), Math.abs(ltB), Math.abs(ltC));
      if (Math.abs(cLt) < 10.0 || (maxAl > -0.2 && minAl < 2.5 && minAbsLt < 8.5)) {
        return true;
      }
    }
    return false;
  };
  const dirtBranchNorthPts: Vec3[] = densifyRoadPath(
    DIRT_BRANCH_KNOTS.slice(6),
    6.0,
  ).pts;

  const trench = (x: number, y: number, z: number, isLod: boolean): number => {
    if (isLod) return z;

    const rampHit = closestOnPolyline2D(x, y, dirtBranchNorthPts);
    if (rampHit.dist < 13.0) {
      const w = 1.0 - smoothstep(5.0, 13.0, rampHit.dist);
      z = lerp(z, rampHit.z - 0.30, w);
    }

    let bestDist = Infinity;
    let bestTargetZ = z;

    for (const path of allCorridorPaths) {
      const hit = closestOnPolyline2D(x, y, path.pts);
      if (hit.dist < bestDist) {
        bestDist = hit.dist;
        bestTargetZ = hit.z;
      }
    }

    const dSpur = distToSegment2D(x, y, 276.0, 945.0, 276.0, 1037.0);
    if (dSpur < bestDist) {
      bestDist = dSpur;
      bestTargetZ = 160.0;
    }
    const dCourt = Math.hypot(
      Math.max(0, 276.0 - x, x - 291.5),
      Math.max(0, 945.0 - y, y - 974.0),
    );
    if (dCourt < bestDist) {
      bestDist = dCourt;
      bestTargetZ = 160.0;
    }

    // Asylum plateau & SW parking lot (690..825 x 1110..1269, Z_pad = 189.50 -> terrain = 189.00)
    const dAsylum = Math.hypot(
      Math.max(0, 690.0 - x, x - 825.0),
      Math.max(0, 1110.0 - y, y - 1269.0),
    );
    if (dAsylum < bestDist) {
      bestDist = dAsylum;
      bestTargetZ = 189.65;
    }

    if (bestDist < 22.0) {
      const w = 1.0 - smoothstep(12.0, 22.0, bestDist);
      z = lerp(z, bestTargetZ - 0.65, w);
    }

    // Apply mountain bore roof AFTER surface trenching so exit trenches never pull
    // underground terrain vertices down below the tunnel ceiling near portals.
    for (const mouth of [westMouth, eastMouth]) {
      if (mouth.borePts.length >= 2) {
        const along = (x - mouth.p[0]) * mouth.t[0] + (y - mouth.p[1]) * mouth.t[1];
        if (along <= -0.25) {
          const hit = closestOnPolyline2D(x, y, mouth.borePts);
          if (hit.dist < 22.0) {
            const w = 1.0 - smoothstep(12.0, 22.0, hit.dist);
            z = Math.max(z, lerp(z, hit.z + 16.0, w));
          }
        }
      }
    }
    return z;
  };

  const appendRoadBandYs = (
    x: number,
    yLoBound: number,
    yHiBound: number,
    ys: number[],
  ): void => {
    const r = sampleAtX(i287MonoKnots, x);
    if (r && r.y > yLoBound + 1.5 && r.y < yHiBound - 1.5) {
      for (const dy of [-13.0, -9.6, 0.0, 9.6, 13.0]) {
        const candidate = r.y + dy;
        if (candidate > yLoBound + 1.2 && candidate < yHiBound - 1.2) {
          ys.push(candidate);
        }
      }
    }

    let minRY = Infinity;
    let maxRY = -Infinity;
    for (const path of allCorridorPaths) {
      for (const p of path.pts) {
        if (p[0] >= x - 45 && p[0] <= x + 45) {
          if (p[1] < minRY) minRY = p[1];
          if (p[1] > maxRY) maxRY = p[1];
        }
      }
    }
    if (minRY <= maxRY) {
      const bandLo = Math.max(yLoBound + 1.5, minRY - 15.0);
      const bandHi = Math.min(yHiBound - 1.5, maxRY + 15.0);
      for (let by = Math.ceil(bandLo / 8.0) * 8.0; by <= bandHi; by += 8.0) {
        ys.push(by);
      }
    }

    let minDY = Infinity;
    let maxDY = -Infinity;
    for (const p of dirtBranchNorthPts) {
      if (Math.abs(p[0] - x) <= 28.0) {
        if (p[1] < minDY) minDY = p[1];
        if (p[1] > maxDY) maxDY = p[1];
      }
    }
    if (minDY <= maxDY) {
      const bandLo = Math.max(yLoBound + 1.5, minDY - 14.0);
      const bandHi = Math.min(yHiBound - 1.5, maxDY + 14.0);
      for (let by = Math.ceil(bandLo / 6.0) * 6.0; by <= bandHi; by += 6.0) {
        ys.push(by);
      }
    }
  };

  const renderRibbon = (
    mb: RouteMeshBuilder,
    field: TerrainField,
    path: DensePath,
    iStart: number,
    iEnd: number,
    opts: {
      skipLeftCurb?: (p: Vec3) => boolean;
      skipRightCurb?: (p: Vec3) => boolean;
      enclosedTube?: boolean;
      alwaysEnclosed?: boolean;
      enclosedFn?: (midP: Vec3) => boolean;
      halfRoadW?: number;
      isLod?: boolean;
    } = {},
  ): void => {
    const UP: Vec3 = [0, 0, 1];
    const hw = opts.halfRoadW ?? 6.0;
    const { pts, s: sArr, tangents } = path;
    const off = (
      p: Vec3,
      n: [number, number],
      distLeft: number,
      dz = 0,
    ): Vec3 => [p[0] + n[0] * distLeft, p[1] + n[1] * distLeft, p[2] + dz];

    for (let i = iStart; i < iEnd; i++) {
      const zBias = opts.isLod ? -0.5 : 0.0;
      const p0: Vec3 = [pts[i][0], pts[i][1], pts[i][2] + zBias];
      const p1: Vec3 = [pts[i + 1][0], pts[i + 1][1], pts[i + 1][2] + zBias];
      const s0 = sArr[i];
      const s1 = sArr[i + 1];
      const t0 = tangents[i];
      const t1 = tangents[i + 1];
      const n0L: [number, number] = [-t0[1], t0[0]];
      const n1L: [number, number] = [-t1[1], t1[0]];
      const vRoad0 = -s0 / 5.0;
      const vRoad1 = -s1 / 5.0;

      emitQuad(
        mb,
        p0,
        off(p0, n0L, hw),
        off(p1, n1L, hw),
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
      emitQuad(
        mb,
        off(p0, n0L, -hw),
        p0,
        p1,
        off(p1, n1L, -hw),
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
      const skipLeft = opts.skipLeftCurb?.(midP) ?? false;
      const skipRight = opts.skipRightCurb?.(midP) ?? false;
      const uCurb0 = s0 / 5.0;
      const uCurb1 = s1 / 5.0;
      const uPave0 = s0 / 6.25;
      const uPave1 = s1 / 6.25;

      const gZ = field.groundZ(midP[0], midP[1], false);
      const underground =
        opts.alwaysEnclosed ||
        (opts.enclosedFn?.(midP) ?? false) ||
        (opts.enclosedTube && gZ > midP[2] + 2.0);

      if (underground) {
        // Match vanilla hill_tunnel1 / hill_tunnel2 cross-section and BLOCK2 concrete wall texture
        const halfW = 10.35;
        const kneeHalfW = 8.96;
        const wallKneeH = 6.18;
        const crownHalfW = 5.18;
        const wallH = 10.22;
        const apexH = 12.23;

        const lKnee0 = off(p0, n0L, kneeHalfW, wallKneeH);
        const lKnee1 = off(p1, n1L, kneeHalfW, wallKneeH);
        const rKnee0 = off(p0, n0L, -kneeHalfW, wallKneeH);
        const rKnee1 = off(p1, n1L, -kneeHalfW, wallKneeH);

        const lCrown0 = off(p0, n0L, crownHalfW, wallH);
        const lCrown1 = off(p1, n1L, crownHalfW, wallH);
        const rCrown0 = off(p0, n0L, -crownHalfW, wallH);
        const rCrown1 = off(p1, n1L, -crownHalfW, wallH);

        const apex0: Vec3 = [p0[0], p0[1], p0[2] + apexH];
        const apex1: Vec3 = [p1[0], p1[1], p1[2] + apexH];

        // Shoulders
        emitQuad(
          mb,
          off(p0, n0L, hw),
          off(p0, n0L, halfW),
          off(p1, n1L, halfW),
          off(p1, n1L, hw),
          0,
          1,
          uPave0,
          uPave1,
          0xff888888,
          0xff888888,
          2,
          UP,
        );
        emitQuad(
          mb,
          off(p0, n0L, -halfW),
          off(p0, n0L, -hw),
          off(p1, n1L, -hw),
          off(p1, n1L, -halfW),
          0,
          1,
          uPave0,
          uPave1,
          0xff888888,
          0xff888888,
          2,
          UP,
        );
        // Lower walls (winding inward into tunnel)
        emitQuad(
          mb,
          off(p0, n0L, halfW),
          off(p1, n1L, halfW),
          lKnee1,
          lKnee0,
          0,
          1,
          uCurb0,
          uCurb1,
          0xff848484,
          0xff848484,
          4,
          [-n0L[0], -n0L[1], 0],
        );
        emitQuad(
          mb,
          rKnee0,
          rKnee1,
          off(p1, n1L, -halfW),
          off(p0, n0L, -halfW),
          0,
          1,
          uCurb0,
          uCurb1,
          0xff848484,
          0xff848484,
          4,
          [n0L[0], n0L[1], 0],
        );
        // Upper chamfered corner bevels (winding inward/downward into tunnel)
        emitQuad(
          mb,
          lKnee0,
          lKnee1,
          lCrown1,
          lCrown0,
          0,
          1,
          uCurb0,
          uCurb1,
          0xff7a7a7a,
          0xff7a7a7a,
          4,
          [-n0L[0] * 0.7, -n0L[1] * 0.7, -0.7],
        );
        emitQuad(
          mb,
          rCrown0,
          rCrown1,
          rKnee1,
          rKnee0,
          0,
          1,
          uCurb0,
          uCurb1,
          0xff7a7a7a,
          0xff7a7a7a,
          4,
          [n0L[0] * 0.7, n0L[1] * 0.7, -0.7],
        );
        // Peaked tunnel crown ceiling (winding downward into tunnel)
        emitQuad(
          mb,
          lCrown0,
          lCrown1,
          apex1,
          apex0,
          0,
          1,
          uPave0,
          uPave1,
          0xff6e6e6e,
          0xff6e6e6e,
          4,
          [-n0L[0] * 0.35, -n0L[1] * 0.35, -0.94],
        );
        emitQuad(
          mb,
          apex0,
          apex1,
          rCrown1,
          rCrown0,
          0,
          1,
          uPave0,
          uPave1,
          0xff6e6e6e,
          0xff6e6e6e,
          4,
          [n0L[0] * 0.35, n0L[1] * 0.35, -0.94],
        );
        const nextMidP: Vec3 | null =
          i + 1 < iEnd
            ? [
                (pts[i + 1][0] + pts[i + 2][0]) * 0.5,
                (pts[i + 1][1] + pts[i + 2][1]) * 0.5,
                (pts[i + 1][2] + pts[i + 2][2]) * 0.5,
              ]
            : null;
        if (nextMidP && !opts.enclosedFn(nextMidP)) {
          const tl = Math.hypot(t1[0], t1[1]) || 1;
          const tx = t1[0] / tl;
          const ty = t1[1] / tl;
          const nx = -ty;
          const ny = tx;
          const wingW = 15.0;
          const collarDepth = 6.0;
          const botZ = p1[2] - 3.5;
          const sideTopZ = p1[2] + 12.2;
          const apexTopZ = Math.max(apex1[2] + 3.8, p1[2] + 16.4);
          const bx = -tx * collarDepth;
          const by = -ty * collarDepth;

          const iRB: Vec3 = [rKnee1[0], rKnee1[1], p1[2] - 0.5];
          const iLB: Vec3 = [lKnee1[0], lKnee1[1], p1[2] - 0.5];
          const oRB: Vec3 = [p1[0] - nx * wingW, p1[1] - ny * wingW, botZ];
          const oRK: Vec3 = [oRB[0], oRB[1], rKnee1[2]];
          const oRT: Vec3 = [oRB[0], oRB[1], sideTopZ];
          const oLB: Vec3 = [p1[0] + nx * wingW, p1[1] + ny * wingW, botZ];
          const oLK: Vec3 = [oLB[0], oLB[1], lKnee1[2]];
          const oLT: Vec3 = [oLB[0], oLB[1], sideTopZ];
          const oCT: Vec3 = [p1[0], p1[1], apexTopZ];

          const bRB: Vec3 = [oRB[0] + bx, oRB[1] + by, oRB[2]];
          const bRT: Vec3 = [oRT[0] + bx, oRT[1] + by, oRT[2]];
          const bCT: Vec3 = [oCT[0] + bx, oCT[1] + by, oCT[2]];
          const bLT: Vec3 = [oLT[0] + bx, oLT[1] + by, oLT[2]];
          const bLB: Vec3 = [oLB[0] + bx, oLB[1] + by, oLB[2]];

          const fHint: Vec3 = [tx, ty, 0];
          const cCol = 0xff808080;
          // Front portal headwall & wings (6 watertight quads around arch doorway)
          emitQuad(mb, oRB, iRB, rKnee1, oRK, 0, 2, 0, 2, cCol, cCol, 4, fHint);
          emitQuad(mb, oRK, rKnee1, rCrown1, oRT, 0, 2, 0, 2, cCol, cCol, 4, fHint);
          emitQuad(mb, rCrown1, apex1, oCT, oRT, 0, 2, 0, 2, cCol, cCol, 4, fHint);
          emitQuad(mb, iLB, oLB, oLK, lKnee1, 0, 2, 0, 2, cCol, cCol, 4, fHint);
          emitQuad(mb, lKnee1, oLK, oLT, lCrown1, 0, 2, 0, 2, cCol, cCol, 4, fHint);
          emitQuad(mb, lCrown1, oLT, oCT, apex1, 0, 2, 0, 2, cCol, cCol, 4, fHint);
          // Extruded outer wing cheeks & sloped parapet roof tucked into hillside
          emitQuad(mb, bRB, oRB, oRT, bRT, 0, 2, 0, 3, cCol, cCol, 4, [-nx, -ny, 0]);
          emitQuad(mb, bRT, oRT, oCT, bCT, 0, 3, 0, 2, cCol, cCol, 4, [0, 0, 1]);
          emitQuad(mb, oCT, oLT, bLT, bCT, 0, 3, 0, 2, cCol, cCol, 4, [0, 0, 1]);
          emitQuad(mb, oLB, bLB, bLT, oLT, 0, 2, 0, 3, cCol, cCol, 4, [nx, ny, 0]);
          // Sidewalk-to-jamb apron slabs closing the +-9.2m..+-10.5m mouth transition
          const apZ = p1[2] + 0.14;
          for (const side of [-1, 1]) {
            const sIn = side * 8.8;
            const sOut = side * 10.6;
            const aF0: Vec3 = [p1[0] + tx * 0.5 + nx * sIn, p1[1] + ty * 0.5 + ny * sIn, apZ];
            const aF1: Vec3 = [p1[0] + tx * 0.5 + nx * sOut, p1[1] + ty * 0.5 + ny * sOut, apZ];
            const aB0: Vec3 = [p1[0] - tx * 0.6 + nx * sIn, p1[1] - ty * 0.6 + ny * sIn, apZ];
            const aB1: Vec3 = [p1[0] - tx * 0.6 + nx * sOut, p1[1] - ty * 0.6 + ny * sOut, apZ];
            emitQuad(mb, aB0, aF0, aF1, aB1, 0, 1, 0, 1, 0xff989898, 0xff989898, 1, [0, 0, 1]);
          }
        }
        continue;
      }

      if (!skipLeft) {
        const l6u0 = off(p0, n0L, hw, 0.16);
        const l6u1 = off(p1, n1L, hw, 0.16);
        const l64_0 = off(p0, n0L, hw + 0.4, 0.16);
        const l64_1 = off(p1, n1L, hw + 0.4, 0.16);
        const l92_0 = off(p0, n0L, hw + 3.2, 0.16);
        const l92_1 = off(p1, n1L, hw + 3.2, 0.16);
        const lOut0: Vec3 = [
          p0[0] + n0L[0] * (hw + 5.4),
          p0[1] + n0L[1] * (hw + 5.4),
          field.groundZ(p0[0] + n0L[0] * (hw + 5.4), p0[1] + n0L[1] * (hw + 5.4)) - 0.6,
        ];
        const lOut1: Vec3 = [
          p1[0] + n1L[0] * (hw + 5.4),
          p1[1] + n1L[1] * (hw + 5.4),
          field.groundZ(p1[0] + n1L[0] * (hw + 5.4), p1[1] + n1L[1] * (hw + 5.4)) - 0.6,
        ];
        emitQuad(
          mb,
          off(p0, n0L, hw),
          l6u0,
          l6u1,
          off(p1, n1L, hw),
          0,
          0.5,
          uCurb0,
          uCurb1,
          ROAD_PRELIT,
          ROAD_PRELIT,
          1,
          [-n0L[0], -n0L[1], 0.2],
        );
        emitQuad(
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
        emitQuad(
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
        const gc0 = field.prelitAt(lOut0[0], lOut0[1], lOut0[2], false);
        const gc1 = field.prelitAt(lOut1[0], lOut1[1], lOut1[2], false);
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
        const r6u0 = off(p0, n0L, -hw, 0.16);
        const r6u1 = off(p1, n1L, -hw, 0.16);
        const r64_0 = off(p0, n0L, -(hw + 0.4), 0.16);
        const r64_1 = off(p1, n1L, -(hw + 0.4), 0.16);
        const r92_0 = off(p0, n0L, -(hw + 3.2), 0.16);
        const r92_1 = off(p1, n1L, -(hw + 3.2), 0.16);
        const rOut0: Vec3 = [
          p0[0] - n0L[0] * (hw + 5.4),
          p0[1] - n0L[1] * (hw + 5.4),
          field.groundZ(p0[0] - n0L[0] * (hw + 5.4), p0[1] - n0L[1] * (hw + 5.4)) - 0.6,
        ];
        const rOut1: Vec3 = [
          p1[0] - n1L[0] * (hw + 5.4),
          p1[1] - n1L[1] * (hw + 5.4),
          field.groundZ(p1[0] - n1L[0] * (hw + 5.4), p1[1] - n1L[1] * (hw + 5.4)) - 0.6,
        ];
        emitQuad(
          mb,
          r6u0,
          off(p0, n0L, -hw),
          off(p1, n1L, -hw),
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
        emitQuad(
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
        emitQuad(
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
        const gc0 = field.prelitAt(rOut0[0], rOut0[1], rOut0[2], false);
        const gc1 = field.prelitAt(rOut1[0], rOut1[1], rOut1[2], false);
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
  };

  const existingIds = new Set(MANAGED_OBJ_SPECS.map((s) => s.id));
  let nextId = ROUTE_ID_BASE;
  const allocRouteSpec = (
    name: string,
    txd = "nshoretun",
    drawDist = 299,
  ) => {
    while (existingIds.has(nextId)) nextId++;
    const spec = { id: nextId++, name, txd, drawDist, lod: false };
    registerSpec(spec);
    return spec;
  };

  // Split long tunnels into ~80-115m sector-local chunks so GTA III's 40m-sector
  // CRenderer::ScanWorld never culls an entire tunnel from a portal entrance.
  const westSplitSpecs = [
    allocRouteSpec("nshore_tunw1"),
    allocRouteSpec("nshore_tunw1b"),
    allocRouteSpec("nshore_tunw1c"),
    allocRouteSpec("nshore_tunw1d"),
    allocRouteSpec("nshore_tunw2"),
    allocRouteSpec("nshore_tunw2b"),
  ];
  const eastSplitSpecs = [
    allocRouteSpec("nshore_tune"),
    allocRouteSpec("nshore_tuneb"),
    allocRouteSpec("nshore_tunec"),
  ];

  const routeTileSpecs = (): RouteTileSpec[] => {
    const { pts: rPts, s: rS } = uplandPath;
    const idxS = (targetS: number) => {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < rS.length; i++) {
        const d = Math.abs(rS[i] - targetS);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };
    const iCut1 = idxS(350);
    const iCut2 = idxS(640);
    const iCut3 = idxS(900);
    const iEnd = rPts.length - 1;

    const splitIndices = (len: number, parts: number): number[] => {
      const cuts = [0];
      for (let k = 1; k < parts; k++) {
        cuts.push(Math.round(((len - 1) * k) / parts));
      }
      cuts.push(len - 1);
      return cuts;
    };

    const segOrigin = (pts: Vec3[], a: number, b: number): Vec3 => {
      const mid = pts[Math.floor((a + b) / 2)];
      return [mid[0], mid[1], mid[2]];
    };

    const westCuts = splitIndices(westTunnelPath.pts.length, westSplitSpecs.length);
    const eastCuts = splitIndices(eastTunnelPath.pts.length, eastSplitSpecs.length);

    const westTiles: RouteTileSpec[] = westSplitSpecs.map((spec, idx) => {
      const i0 = westCuts[idx];
      const i1 = westCuts[idx + 1];
      const isLast = idx === westSplitSpecs.length - 1;
      return {
        id: spec.id,
        name: spec.name,
        txd: spec.txd,
        drawDist: spec.drawDist,
        lod: false,
        origin: segOrigin(westTunnelPath.pts, i0, i1),
        build: (mb, field) => {
          renderRibbon(mb, field, westTunnelPath, i0, i1, {
            enclosedFn: isWestUnder,
            skipLeftCurb: isLast ? (p) => p[0] >= -260.0 : undefined,
            skipRightCurb: isLast ? (p) => p[0] >= -260.0 : undefined,
          });
          if (!isLast) return;
          // Clean T-junction apron + mitered curbs/sidewalks joining nshore_tunw2 to 4-lane uplandPath
          const pe = westTunnelPath.pts[westTunnelPath.pts.length - 1];
          const te = westTunnelPath.tangents[westTunnelPath.pts.length - 1];
          const nL: [number, number] = [-te[1], te[0]];
          const findUpPt = (targetY: number): { p: Vec3; nL: [number, number] } => {
            for (let k = 0; k < uplandPath.pts.length - 1; k++) {
              const a = uplandPath.pts[k];
              const b = uplandPath.pts[k + 1];
              if ((a[1] <= targetY && b[1] >= targetY) || k === uplandPath.pts.length - 2) {
                const f = Math.max(0, Math.min(1, (targetY - a[1]) / Math.max(1e-4, b[1] - a[1])));
                const p: Vec3 = [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
                const t = uplandPath.tangents[k];
                return { p, nL: [-t[1], t[0]] };
              }
            }
            const a = uplandPath.pts[0];
            const t = uplandPath.tangents[0];
            return { p: a, nL: [-t[1], t[0]] };
          };
          const upS = findUpPt(726.0);
          const upN = findUpPt(754.0);
          const upSL: Vec3 = [upS.p[0] + upS.nL[0] * 10.0, upS.p[1] + upS.nL[1] * 10.0, upS.p[2]];
          const upNL: Vec3 = [upN.p[0] + upN.nL[0] * 10.0, upN.p[1] + upN.nL[1] * 10.0, upN.p[2]];
          const wS: Vec3 = [pe[0] - nL[0] * 6.0, pe[1] - nL[1] * 6.0, pe[2]];
          const wN: Vec3 = [pe[0] + nL[0] * 6.0, pe[1] + nL[1] * 6.0, pe[2]];
          emitQuad(mb, wS, wN, upNL, upSL, 0.5, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 0, [0, 0, 1]);
          const pPre = westTunnelPath.pts[westTunnelPath.pts.length - 2];
          const tPre = westTunnelPath.tangents[westTunnelPath.pts.length - 2];
          const nPreL: [number, number] = [-tPre[1], tPre[0]];
          const upSLu: Vec3 = [upSL[0], upSL[1], upSL[2] + 0.16];
          const upSL64: Vec3 = [upS.p[0] + upS.nL[0] * 10.4, upS.p[1] + upS.nL[1] * 10.4, upS.p[2] + 0.16];
          const upSL92: Vec3 = [upS.p[0] + upS.nL[0] * 13.2, upS.p[1] + upS.nL[1] * 13.2, upS.p[2] + 0.16];
          const wSu: Vec3 = [wS[0], wS[1], wS[2] + 0.16];
          const wS64: Vec3 = [pe[0] - nL[0] * 6.4, pe[1] - nL[1] * 6.4, pe[2] + 0.16];
          const wS92: Vec3 = [pe[0] - nL[0] * 9.2, pe[1] - nL[1] * 9.2, pe[2] + 0.16];
          const preR0: Vec3 = [pPre[0] - nPreL[0] * 6.0, pPre[1] - nPreL[1] * 6.0, pPre[2]];
          const preRu: Vec3 = [preR0[0], preR0[1], preR0[2] + 0.16];
          const preR64: Vec3 = [pPre[0] - nPreL[0] * 6.4, pPre[1] - nPreL[1] * 6.4, pPre[2] + 0.16];
          const preR92: Vec3 = [pPre[0] - nPreL[0] * 9.2, pPre[1] - nPreL[1] * 9.2, pPre[2] + 0.16];
          emitQuad(mb, preRu, preR0, wS, wSu, 0.5, 0, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, preR64, preRu, wSu, wS64, 1, 0.5, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, preR92, preR64, wS64, wS92, 0, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 2, [0, 0, 1]);
          emitQuad(mb, wSu, wS, upSL, upSLu, 0.5, 0, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, wS64, wSu, upSLu, upSL64, 1, 0.5, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, wS92, wS64, upSL64, upSL92, 0, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 2, [0, 0, 1]);
          const upNLu: Vec3 = [upNL[0], upNL[1], upNL[2] + 0.16];
          const upNL64: Vec3 = [upN.p[0] + upN.nL[0] * 10.4, upN.p[1] + upN.nL[1] * 10.4, upN.p[2] + 0.16];
          const upNL92: Vec3 = [upN.p[0] + upN.nL[0] * 13.2, upN.p[1] + upN.nL[1] * 13.2, upN.p[2] + 0.16];
          const wNu: Vec3 = [wN[0], wN[1], wN[2] + 0.16];
          const wN64: Vec3 = [pe[0] + nL[0] * 6.4, pe[1] + nL[1] * 6.4, pe[2] + 0.16];
          const wN92: Vec3 = [pe[0] + nL[0] * 9.2, pe[1] + nL[1] * 9.2, pe[2] + 0.16];
          const preL0: Vec3 = [pPre[0] + nPreL[0] * 6.0, pPre[1] + nPreL[1] * 6.0, pPre[2]];
          const preLu: Vec3 = [preL0[0], preL0[1], preL0[2] + 0.16];
          const preL64: Vec3 = [pPre[0] + nPreL[0] * 6.4, pPre[1] + nPreL[1] * 6.4, pPre[2] + 0.16];
          const preL92: Vec3 = [pPre[0] + nPreL[0] * 9.2, pPre[1] + nPreL[1] * 9.2, pPre[2] + 0.16];
          emitQuad(mb, preL0, preLu, wNu, wN, 0, 0.5, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, preLu, preL64, wN64, wNu, 0.5, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, preL64, preL92, wN92, wN64, 0, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 2, [0, 0, 1]);
          emitQuad(mb, wN, wNu, upNLu, upNL, 0, 0.5, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, wNu, wN64, upNL64, upNLu, 0.5, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 1, [0, 0, 1]);
          emitQuad(mb, wN64, wN92, upNL92, upNL64, 0, 1, 0, 1, ROAD_PRELIT, ROAD_PRELIT, 2, [0, 0, 1]);
        },
      };
    });

    const eastTiles: RouteTileSpec[] = eastSplitSpecs.map((spec, idx) => {
      const i0 = eastCuts[idx];
      const i1 = eastCuts[idx + 1];
      return {
        id: spec.id,
        name: spec.name,
        txd: spec.txd,
        drawDist: spec.drawDist,
        lod: false,
        origin: segOrigin(eastTunnelPath.pts, i0, i1),
        build: (mb, field) => {
          renderRibbon(mb, field, eastTunnelPath, i0, i1, {
            enclosedFn: isEastUnder,
          });
        },
      };
    });

    return [
      ...westTiles,
      ...eastTiles,
      {
        id: 3167,
        name: "nshore_rd01",
        txd: "generic",
        drawDist: 299,
        lod: false,
        origin: [-200.0, 840.0, 164.0],
        build: (mb, field) => {
          renderRibbon(mb, field, uplandPath, 0, iCut1, {
            halfRoadW: 10.0,
            skipLeftCurb: (p) => p[1] >= 726.0 && p[1] <= 754.0,
          });
        },
      },
      {
        id: 3168,
        name: "nshore_rd02",
        txd: "generic",
        drawDist: 299,
        lod: false,
        origin: [55.0, 1005.0, 160.0],
        build: (mb, field) => {
          renderRibbon(mb, field, uplandPath, iCut1, iCut2, {
            halfRoadW: 10.0,
          });
        },
      },
      {
        id: 3169,
        name: "nshore_rd03",
        txd: "generic",
        drawDist: 299,
        lod: false,
        origin: [305.0, 1005.0, 160.0],
        build: (mb, field) => {
          renderRibbon(mb, field, uplandPath, iCut2, iCut3, {
            halfRoadW: 10.0,
            skipRightCurb: (p) => p[0] >= 266.0 && p[0] <= 286.0,
          });
          const spPath = densifyRoadPath(
            [
              [276.0, 1027.0, 160.0],
              [276.0, 1000.0, 160.0],
              [276.0, 945.0, 160.0],
            ],
            12.0,
          );
          renderRibbon(mb, field, spPath, 0, spPath.pts.length - 1, {
            skipLeftCurb: (p) =>
              p[1] >= 1020.0 || (p[1] >= 945.0 && p[1] <= 974.0),
            skipRightCurb: (p) => p[1] >= 1020.0,
          });
          emitQuad(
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
          emitQuad(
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
      },
      {
        id: 3170,
        name: "nshore_rd04",
        txd: "generic",
        drawDist: 299,
        lod: false,
        origin: [575.0, 1185.0, 175.0],
        build: (mb, field) => {
          renderRibbon(mb, field, uplandPath, iCut3, iEnd, {
            halfRoadW: 10.0,
          });
        },
      },
      {
        id: 3193,
        name: "nshore_asylum",
        txd: "generic",
        drawDist: 299,
        lod: false,
        origin: [757.5, 1190.0, 189.5],
        build: (mb) => {
          const Z_PAD = 189.5;
          const Z_LOT = 189.54;
          const Z_SKIRT = 188.1;
          const X0 = 690.0, X1 = 825.0, Y0 = 1110.0, Y1 = 1269.0;
          const PAD_COL = 0xff808080;
          const LOT_COL = 0xff707070;
          const CURB_COL = 0xff888888;
          const UP: Vec3 = [0, 0, 1];
          const emitFlat = (
            xA: number, yA: number, xB: number, yB: number, z: number,
            u0: number, v0: number, u1: number, v1: number, col: number, mat: number,
          ) => {
            emitQuad(
              mb, [xA, yA, z], [xB, yA, z], [xB, yB, z], [xA, yB, z],
              u0, u1, v0, v1, col, col, mat, UP,
            );
          };
          // Concrete foundation pad (135m x 159m)
          emitFlat(X0, Y0, X1, Y1, Z_PAD, 0, 0, 27, 32, PAD_COL, 2);
          // 2.5m sloped concrete skirt around all 4 edges into terrain (Z = 189.0)
          emitQuad(mb, [X0 - 2.5, Y0 - 2.5, Z_SKIRT], [X1 + 2.5, Y0 - 2.5, Z_SKIRT], [X1, Y0, Z_PAD], [X0, Y0, Z_PAD], 0, 27, 0, 1, PAD_COL, PAD_COL, 2, [0, -0.5, 0.86]);
          emitQuad(mb, [X1, Y1, Z_PAD], [X1 + 2.5, Y1 + 2.5, Z_SKIRT], [X0 - 2.5, Y1 + 2.5, Z_SKIRT], [X0, Y1, Z_PAD], 0, 27, 0, 1, PAD_COL, PAD_COL, 2, [0, 0.5, 0.86]);
          emitQuad(mb, [X1, Y0, Z_PAD], [X1 + 2.5, Y0 - 2.5, Z_SKIRT], [X1 + 2.5, Y1 + 2.5, Z_SKIRT], [X1, Y1, Z_PAD], 0, 32, 0, 1, PAD_COL, PAD_COL, 2, [0.5, 0, 0.86]);
          emitQuad(mb, [X0 - 2.5, Y1 + 2.5, Z_SKIRT], [X0, Y1, Z_PAD], [X0, Y0, Z_PAD], [X0 - 2.5, Y0 - 2.5, Z_SKIRT], 0, 32, 0, 1, PAD_COL, PAD_COL, 2, [-0.5, 0, 0.86]);

          // SW quarter asphalt parking lot (60m x 90m = 5,400 m^2 ~ 25% of pad) + north entry drive
          emitFlat(693.0, 1113.0, 753.0, 1203.0, Z_LOT, 0.05, 0, 0.35, 18, LOT_COL, 0);
          emitFlat(690.0, 1203.0, 712.0, 1246.0, Z_LOT, 0.05, 0, 0.35, 9, LOT_COL, 0);

          // Parking lot median curb islands (separating 2 double-sided stall bays)
          emitFlat(710.6, 1122.0, 711.4, 1194.0, Z_LOT + 0.08, 0, 0, 1, 14, CURB_COL, 1);
          emitFlat(734.6, 1122.0, 735.4, 1194.0, Z_LOT + 0.08, 0, 0, 1, 14, CURB_COL, 1);
          // Outer lot curbs (south, east, west, and north east of entry)
          emitFlat(693.0, 1113.0, 753.0, 1113.8, Z_LOT + 0.08, 0, 0, 12, 1, CURB_COL, 1);
          emitFlat(752.2, 1113.0, 753.0, 1203.0, Z_LOT + 0.08, 0, 0, 1, 18, CURB_COL, 1);
          emitFlat(693.0, 1113.0, 693.8, 1203.0, Z_LOT + 0.08, 0, 0, 1, 18, CURB_COL, 1);
          emitFlat(712.0, 1202.2, 753.0, 1203.0, Z_LOT + 0.08, 0, 0, 8, 1, CURB_COL, 1);
        },
      },
      {
        id: 3171,
        name: "LODnshorrd",
        txd: "generic",
        drawDist: 2000,
        lod: true,
        origin: [175.0, 955.0, 162.0],
        build: (mb, field) => {
          renderRibbon(mb, field, uplandPath, 0, iEnd, { isLod: true });
          renderRibbon(
            mb,
            field,
            westTunnelPath,
            0,
            westTunnelPath.pts.length - 1,
            { isLod: true },
          );
          renderRibbon(
            mb,
            field,
            eastTunnelPath,
            0,
            eastTunnelPath.pts.length - 1,
            { isLod: true },
          );
          emitQuad(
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
          emitQuad(
            mb,
            [690.0, 1110.0, 189.5],
            [825.0, 1110.0, 189.5],
            [825.0, 1269.0, 189.5],
            [690.0, 1269.0, 189.5],
            0,
            27,
            0,
            32,
            0xff808080,
            0xff808080,
            2,
            [0, 0, 1],
          );
        },
      },
    ];
  };

  const barrierPlacements = (): string[] => {
    return [
      `1349, roadworkbarrier1, -283.60, 418.00, 84.85, 1, 1, 1, 0, 0, 0, 1`,
      `1349, roadworkbarrier1, -281.80, 418.00, 84.85, 1, 1, 1, 0, 0, 0, 1`,
      `1349, roadworkbarrier1, -276.60, 424.00, 85.95, 1, 1, 1, 0, 0, 0, 1`,
      `1349, roadworkbarrier1, -279.40, 438.28, 88.95, 1, 1, 1, 0, 0, 0, 1`,
      `1360, trafficcone, -280.29, 452.00, 90.76, 1, 1, 1, 0, 0, 0, 1`,
      `1360, trafficcone, -280.10, 424.00, 85.86, 1, 1, 1, 0, 0, 0, 1`,
    ];
  };

  const isStaleBarrier = (id: number, x: number, y: number): boolean => {
    // Only strip vanilla roadwork barriers/cones near the tunnel portals and upland joins;
    // leaving non-barrier IDs untouched preserves hill_tunnel1, landpart_mount1, and CTreadable roads.
    if (id !== 1349 && id !== 1359 && id !== 1360) return false;
    return (
      Math.hypot(x - -256.0, y - 680.0) < 20.0 ||
      Math.hypot(x - 600.0, y - 1224.0) < 20.0 ||
      Math.hypot(x - tunnel1.frame.pos[0], y - tunnel1.frame.pos[1]) < 45.0 ||
      Math.hypot(x - -895.0, y - 595.0) < 35.0 ||
      Math.hypot(x - tunnel2.frame.pos[0], y - tunnel2.frame.pos[1]) < 45.0 ||
      Math.hypot(x - -284.0, y - 428.0) < 35.0
    );
  };

  const pointInTri2D = (
    px: number,
    py: number,
    a: Vec3,
    b: Vec3,
    c: Vec3,
  ): number | null => {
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
  };

  const verifyRoutes = (
    grassWorldTris: [Vec3, Vec3, Vec3][],
    _field: TerrainField,
  ): void => {
    const checks: Vec3[] = [...uplandPath.pts];
    for (let y = 945; y <= 1037; y += 4) checks.push([276.0, y, 160.0]);
    for (let y = 946; y <= 973; y += 4) checks.push([287.0, y, 160.0]);

    for (const p of checks) {
      let topGrassZ: number | null = null;
      for (const [a, b, c] of grassWorldTris) {
        const z = pointInTri2D(p[0], p[1], a, b, c);
        if (z !== null && (topGrassZ === null || z > topGrassZ)) topGrassZ = z;
      }
      if (topGrassZ === null) {
        throw new Error(
          `Highway centerline (${p[0].toFixed(1)}, ${p[1].toFixed(1)}) lies outside grass terrain!`,
        );
      }
      if (topGrassZ > p[2] - 0.12) {
        throw new Error(
          `Grass pokes too close/above road at (${p[0].toFixed(1)}, ${p[1].toFixed(1)}): grassZ=${topGrassZ.toFixed(2)} vs roadZ=${p[2].toFixed(2)}`,
        );
      }
    }
  };

  return {
    hooks: {
      i287: i287MonoKnots,
      trench,
    },
    roadPath: uplandPath,
    westTunnelPath,
    eastTunnelPath,
    appendRoadBandYs,
    routeTileSpecs,
    barrierPlacements,
    isStaleBarrier,
    isPortalCutout,
    verifyRoutes,
  };
}