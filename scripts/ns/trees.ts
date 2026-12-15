import type { Vec3 } from "./core.ts";
import { closestOnPolyline2D, type DensePath } from "./geom.ts";

export interface HillTreeInput {
  sampleTerrainZ: (x: number, y: number) => number;
  dirtRoadPolys: Vec3[][];
  roadPath: DensePath;
  westTunnelPath: DensePath;
  eastTunnelPath: DensePath;
  pylonPts: Vec3[];
  hospitalCenter: Vec3;
  existingTreeXYs: [number, number][];
}

function hash01(ix: number, iy: number, salt: number): number {
  let h = (ix * 374761393 + iy * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

interface TreeSpecies {
  id: number;
  name: string;
  zOffset: number;
}

const HILL_TREE_SPECIES: TreeSpecies[] = [
  // Pines (~55%)
  { id: 1436, name: "vegclubtree02", zOffset: -0.15 },
  { id: 1436, name: "vegclubtree02", zOffset: -0.15 },
  { id: 1437, name: "vegpathtree", zOffset: -0.15 },
  { id: 1435, name: "vegclubtree03", zOffset: -0.25 },
  { id: 1433, name: "pinetree_wide", zOffset: 4.6 },
  { id: 1434, name: "pinetree_narrow", zOffset: 6.3 },
  // Deciduous (~45%)
  { id: 1418, name: "veg_treeb1", zOffset: -0.5 },
  { id: 1416, name: "veg_tree3", zOffset: -0.5 },
  { id: 1417, name: "veg_treea1", zOffset: -0.5 },
  { id: 1426, name: "veg_treenew08", zOffset: -0.5 },
  { id: 1419, name: "veg_treea3", zOffset: -0.5 },
  { id: 1427, name: "veg_treenew03", zOffset: -0.5 },
];

/**
 * Generates dense pine and deciduous tree IPL placements across Shoreside Vale
 * and Westchester County hillsides/plateaus while keeping roads, dirt paths,
 * tunnels, the Hospital, the Asylum pad, power pylons, and sheer cliffs clear.
 */
export function generateShoresideHillTrees(input: HillTreeInput): string[] {
  const {
    sampleTerrainZ,
    dirtRoadPolys,
    roadPath,
    westTunnelPath,
    eastTunnelPath,
    pylonPts,
    hospitalCenter,
    existingTreeXYs,
  } = input;

  const CELL = 5.5;
  const JITTER = 1.8;
  const lines: string[] = [];

  const xMin = -1220;
  const xMax = 840;
  const yMin = 340;
  const yMax = 1290;

  const ixMin = Math.floor(xMin / CELL);
  const ixMax = Math.ceil(xMax / CELL);
  const iyMin = Math.floor(yMin / CELL);
  const iyMax = Math.ceil(yMax / CELL);

  for (let ix = ixMin; ix <= ixMax; ix++) {
    for (let iy = iyMin; iy <= iyMax; iy++) {
      // ~90% fill for dense forest canopy while keeping off-road driving blocked
      if (hash01(ix, iy, 1) > 0.90) continue;

      const x = ix * CELL + (hash01(ix, iy, 2) * 2 - 1) * JITTER;
      const y = iy * CELL + (hash01(ix, iy, 3) * 2 - 1) * JITTER;

      // Exclude Cochrane Dam, substation, and western cliff/water apron
      if (x < -830 && y < 570) continue;
      if (x < -1100 && y < 650) continue;

      // Exclude Hospital spur, portico, and surrounding pad
      if (
        Math.hypot(x - hospitalCenter[0], y - hospitalCenter[1]) < 48.0 ||
        (x >= 255 && x <= 345 && y >= 930 && y <= 1045)
      ) {
        continue;
      }

      // Exclude Asylum plateau & parking lot (690..825 x 1110..1269 + 3.5m skirt)
      if (x >= 686.5 && x <= 828.5 && y >= 1106.5 && y <= 1272.5) continue;

      // Exclude west & east tunnel portal aprons + Cedar Grove tunnel approach
      if (x >= -835 && x <= -765 && y >= 530 && y <= 600) continue;
      if (x >= -310 && x <= -230 && y >= 340 && y <= 705) continue;

      // Exclude all dirt road segments (with shoulders/trench slopes) and dirt-road Maverick clearing
      let nearDirt = false;
      for (const poly of dirtRoadPolys) {
        if (closestOnPolyline2D(x, y, poly).dist < 13.5) {
          nearDirt = true;
          break;
        }
      }
      if (nearDirt) continue;
      if (Math.hypot(x - -834.96, y - 644.66) < 14.0) continue;

      // Exclude I-287 upland highway and tunnel approaches
      if (closestOnPolyline2D(x, y, roadPath.pts).dist < 18.0) continue;
      if (
        westTunnelPath.pts.length >= 2 &&
        closestOnPolyline2D(x, y, westTunnelPath.pts).dist < 18.0
      ) {
        continue;
      }
      if (
        eastTunnelPath.pts.length >= 2 &&
        closestOnPolyline2D(x, y, eastTunnelPath.pts).dist < 18.0
      ) {
        continue;
      }

      // Exclude power pylons
      let nearPylon = false;
      for (const p of pylonPts) {
        if (Math.hypot(x - p[0], y - p[1]) < 11.0) {
          nearPylon = true;
          break;
        }
      }
      if (nearPylon) continue;

      // Avoid overlapping vanilla LANDne trees
      let nearVanilla = false;
      for (const [tx, ty] of existingTreeXYs) {
        if (Math.hypot(x - tx, y - ty) < 5.5) {
          nearVanilla = true;
          break;
        }
      }
      if (nearVanilla) continue;

      const zC = sampleTerrainZ(x, y);
      if (!Number.isFinite(zC) || zC < 48.0) continue;

      // Check local slope so trees don't perch on sheer cliff faces
      const zE = sampleTerrainZ(x + 2.0, y);
      const zW = sampleTerrainZ(x - 2.0, y);
      const zN = sampleTerrainZ(x, y + 2.0);
      const zS = sampleTerrainZ(x, y - 2.0);
      if (
        !Number.isFinite(zE) ||
        !Number.isFinite(zW) ||
        !Number.isFinite(zN) ||
        !Number.isFinite(zS)
      ) {
        continue;
      }
      const minZ = Math.min(zC, zE, zW, zN, zS);
      const maxZ = Math.max(zC, zE, zW, zN, zS);
      if (minZ < 10.0 || maxZ - minZ > 2.2 || zC - minZ > 1.6) continue;
      const slope = Math.max(Math.abs(zE - zW), Math.abs(zN - zS)) / 4.0;
      if (slope > 0.78) continue;

      const species =
        HILL_TREE_SPECIES[
          Math.floor(hash01(ix, iy, 5) * HILL_TREE_SPECIES.length)
        ];
      const z = zC + species.zOffset;
      const yaw = hash01(ix, iy, 4) * Math.PI * 2;
      const qz = Math.sin(-yaw * 0.5);
      const qw = Math.cos(-yaw * 0.5);
      lines.push(
        `${species.id}, ${species.name}, ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}, 1, 1, 1, 0, 0, ${qz.toFixed(6)}, ${qw.toFixed(6)}`,
      );
    }
  }

  return lines;
}
