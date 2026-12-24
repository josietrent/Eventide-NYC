/**
 * build-asylum-castle.ts
 *
 * Builds the North Shoreside Asylum plateau Mind Palace Climax set:
 *  - Miniaturized Eventide Castle (`evt_minicastle.dff`, ID 3270) + LOD (`LODminicastle.dff`, ID 3271)
 *  - Descending Castle Spires (`evt_spires.dff`, ID 3272) for the Act 3 closing shot
 *  - Western Forest Path (`evt_westpath.dff`, ID 3273) leading West into the Tipua-mirror forest
 *  - Collision (`data/maps/evt_asylum_castle.col`)
 *  - Extra trees on the western side of LANDNE flanking the path
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { concat, type Vec3 } from "./ns/core.ts";
import { closestOnPolyline2D } from "./ns/geom.ts";
import { encodeColEntry, type ColMeshFace } from "./ns/ridge.ts";
import {
  RoomMesh,
  serializeRoomDff,
  upsertGenericColEntries,
  type BuiltAsset,
} from "./build-eventide-castle.ts";

export const ASYLUM_CASTLE_ORIGIN: Vec3 = [757.5, 1190.0, 189.5];

export const WESTERN_PATH_KNOTS: Vec3[] = [
  [690.0, 1190.0, 189.5],
  [655.0, 1188.0, 189.2],
  [620.0, 1194.0, 188.6],
  [585.0, 1202.0, 187.8],
  [545.0, 1196.0, 187.0],
];

export interface AsylumObjectSpec {
  id: number;
  name: string;
  txd: string;
  drawDist: number;
  x: number;
  y: number;
  z: number;
}

export const ASYLUM_OBJECTS: AsylumObjectSpec[] = [
  { id: 3270, name: "evt_minicastle", txd: "evt_castle", drawDist: 299, x: 757.5, y: 1190.0, z: 189.5 },
  { id: 3271, name: "LODminicastle", txd: "evt_castle", drawDist: 1600, x: 757.5, y: 1190.0, z: 189.5 },
  { id: 3272, name: "evt_spires", txd: "evt_castle", drawDist: 600, x: 757.5, y: 1190.0, z: 189.5 },
  { id: 3273, name: "evt_westpath", txd: "evt_castle", drawDist: 299, x: 617.5, y: 1194.0, z: 188.5 },
];

export interface TreePlacement {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  rzCos: number;
  rzSin: number;
}

const WESTERN_TREE_SPECIES = [
  { id: 1436, name: "vegclubtree02", zOffset: -0.15 },
  { id: 1437, name: "vegpathtree", zOffset: -0.15 },
  { id: 1433, name: "pinetree_wide", zOffset: 4.6 },
  { id: 1434, name: "pinetree_narrow", zOffset: 6.3 },
  { id: 1419, name: "veg_treea3", zOffset: -0.5 },
  { id: 1427, name: "veg_treenew03", zOffset: -0.5 },
] as const;

function hash01(ix: number, iy: number, salt: number): number {
  let h = (ix * 374761393 + iy * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function rwColor(r: number, g: number, b: number, a = 255): number {
  return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

const GRANITE_DARK = rwColor(78, 82, 88);
const GRANITE_MID = rwColor(96, 100, 108);
const MARBLE_LIGHT = rwColor(214, 218, 224);
const MARBLE_TRIM = rwColor(186, 192, 200);
const SLATE_ROOF = rwColor(46, 50, 58);
const WINDOW_DARK = rwColor(24, 26, 32);
const BANNER_CRIMSON = rwColor(110, 26, 36);
const ICHOR_BLACK = rwColor(20, 18, 26);

function addCrenellations(
  m: RoomMesh,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  color: number,
  step = 3.2,
) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const n = Math.max(2, Math.floor(len / step));
  for (let i = 0; i < n; i++) {
    if (i % 2 === 1) continue;
    const t0 = i / n;
    const t1 = Math.min(1, (i + 0.7) / n);
    const mx0 = x0 + dx * t0;
    const my0 = y0 + dy * t0;
    const mx1 = x0 + dx * t1;
    const my1 = y0 + dy * t1;
    m.addBox(
      Math.min(mx0, mx1) - 0.55,
      Math.min(my0, my1) - 0.55,
      z,
      Math.max(mx0, mx1) + 0.55,
      Math.max(my0, my1) + 0.55,
      z + 1.15,
      0,
      color,
    );
  }
}

function buildMiniaturizedCastleMesh(): RoomMesh {
  const m = new RoomMesh();

  // --- LOWER LEVEL: GRANITE (Main Hall / Dining Hall tier, Z = 0..9.5m) ---
  // Outer granite curtain walls with western gatehouse opening (Y = -4..4 on X = -28..-25)
  m.addBox(-28, -24, 0, 28, -21, 7.2, 0, GRANITE_DARK); // south wall
  m.addBox(-28, 21, 0, 28, 24, 7.2, 0, GRANITE_DARK); // north wall
  m.addBox(25, -21, 0, 28, 21, 7.2, 0, GRANITE_DARK); // east wall
  m.addBox(-28, -21, 0, -25, -4, 7.2, 0, GRANITE_DARK); // west wall south wing
  m.addBox(-28, 4, 0, -25, 21, 7.2, 0, GRANITE_DARK); // west wall north wing
  m.addBox(-28, -4, 5.2, -25, 4, 7.6, 0, GRANITE_MID); // west gate lintel

  // Twin western gatehouse towers flanking the path to the forest
  m.addBox(-30, -7.2, 0, -24, -3.5, 11.8, 0, GRANITE_MID);
  m.addBox(-30, 3.5, 0, -24, 7.2, 11.8, 0, GRANITE_MID);
  m.addPyramid(-27, -5.35, 11.8, 3.3, 5.5, 0, SLATE_ROOF);
  m.addPyramid(-27, 5.35, 11.8, 3.3, 5.5, 0, SLATE_ROOF);

  // Curtain wall battlements
  addCrenellations(m, -24, -22.5, 24, -22.5, 7.2, GRANITE_MID);
  addCrenellations(m, -24, 22.5, 24, 22.5, 7.2, GRANITE_MID);
  addCrenellations(m, 26.5, -20, 26.5, 20, 7.2, GRANITE_MID);

  // 4 outer granite corner bastions + pointed slate roofs
  for (const sx of [-26.5, 26.5]) {
    for (const sy of [-22.5, 22.5]) {
      m.addBox(sx - 3.6, sy - 3.6, 0, sx + 3.6, sy + 3.6, 11.5, 0, GRANITE_MID);
      m.addPyramid(sx, sy, 11.5, 3.9, 6.2, 0, SLATE_ROOF);
    }
  }

  // Lower Keep (Floor 1 — Granite, Z = 0..9.5m)
  m.addBox(-18, -16, 0, 18, 16, 9.5, 0, GRANITE_MID);
  // Granite buttresses & recessed ground-floor windows
  for (const bx of [-13, -4.5, 4.5, 13]) {
    m.addBox(bx - 0.9, -16.6, 0, bx + 0.9, -15.8, 9.5, 0, GRANITE_DARK);
    m.addBox(bx - 0.9, 15.8, 0, bx + 0.9, 16.6, 9.5, 0, GRANITE_DARK);
  }
  for (const wx of [-8.8, 0, 8.8]) {
    m.addBox(wx - 1.1, -16.2, 2.2, wx + 1.1, -15.9, 7.0, 0, WINDOW_DARK);
  }

  // --- UPPER LEVEL: MARBLE (Bedchambers / Upper Court tier, Z = 9.5..18.5m) ---
  // Marble cornice / stringcourse separating granite lower floor from marble upper floor
  m.addBox(-18.6, -16.6, 9.2, 18.6, 16.6, 9.8, 0, MARBLE_TRIM);
  // Stepped-back Marble Keep (Floor 2, Z = 9.5..18.5m)
  m.addBox(-14, -12, 9.5, 14, 12, 18.5, 0, MARBLE_LIGHT);
  // Marble upper-floor pilasters & lancet windows
  for (const wx of [-9, -3, 3, 9]) {
    m.addBox(wx - 0.8, -12.2, 11.4, wx + 0.8, -11.9, 16.2, 0, WINDOW_DARK);
    m.addBox(wx - 0.8, 11.9, 11.4, wx + 0.8, 12.2, 16.2, 0, WINDOW_DARK);
  }
  // Marble parapet battlements around upper keep roof
  addCrenellations(m, -13.2, -11.4, 13.2, -11.4, 18.5, MARBLE_TRIM, 2.8);
  addCrenellations(m, -13.2, 11.4, 13.2, 11.4, 18.5, MARBLE_TRIM, 2.8);
  addCrenellations(m, -13.4, -11.2, -13.4, 11.2, 18.5, MARBLE_TRIM, 2.8);
  addCrenellations(m, 13.4, -11.2, 13.4, 11.2, 18.5, MARBLE_TRIM, 2.8);

  // Korvus crimson banner & creeping courtyard Ichor
  m.addBox(-3.5, -16.3, 1.5, 3.5, -16.0, 8.2, 2, BANNER_CRIMSON);
  m.addBox(-16, -12, 0.04, 16, 12, 0.16, 1, ICHOR_BLACK);
  return m;
}

function buildDescendingSpiresMesh(): RoomMesh {
  const m = new RoomMesh();
  // 4 upper marble corner turrets + pointed slate spires, plus tall central crown spire
  const spireOffsets: [number, number, number, number, number][] = [
    [-12.5, -10.5, 18.5, 2.4, 11.5],
    [12.5, -10.5, 18.5, 2.4, 11.5],
    [-12.5, 10.5, 18.5, 2.4, 11.5],
    [12.5, 10.5, 18.5, 2.4, 11.5],
    [0, 0, 18.5, 3.6, 18.0],
  ];
  for (const [sx, sy, baseZ, halfW, spireH] of spireOffsets) {
    // Marble turret drum
    m.addBox(sx - halfW, sy - halfW, baseZ, sx + halfW, sy + halfW, baseZ + 4.5, 0, MARBLE_LIGHT);
    // Marble cornice collar
    m.addBox(sx - halfW - 0.3, sy - halfW - 0.3, baseZ + 4.3, sx + halfW + 0.3, sy + halfW + 0.3, baseZ + 4.8, 0, MARBLE_TRIM);
    // Pointed slate gothic spire roof
    m.addPyramid(sx, sy, baseZ + 4.8, halfW + 0.35, spireH, 0, SLATE_ROOF);
  }
  return m;
}

function buildWesternPathMesh(): RoomMesh {
  const m = new RoomMesh();
  const originX = 617.5;
  const originY = 1194.0;
  const originZ = 188.5;
  for (let i = 0; i < WESTERN_PATH_KNOTS.length - 1; i++) {
    const [x0, y0, z0] = WESTERN_PATH_KNOTS[i];
    const [x1, y1, z1] = WESTERN_PATH_KNOTS[i + 1];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 2.8;
    const ny = (dx / len) * 2.8;
    const base = m.verts.length;
    const pts: Vec3[] = [
      [x0 - nx - originX, y0 - ny - originY, z0 - originZ + 0.06],
      [x0 + nx - originX, y0 + ny - originY, z0 - originZ + 0.06],
      [x1 + nx - originX, y1 + ny - originY, z1 - originZ + 0.06],
      [x1 - nx - originX, y1 - ny - originY, z1 - originZ + 0.06],
    ];
    const uvs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let k = 0; k < 4; k++) {
      m.verts.push(pts[k]);
      m.uvs.push(uvs[k]);
      m.prelit.push(0xff4c4650);
    }
    m.tris.push({ a: base, b: base + 1, c: base + 2, mat: 0 });
    m.tris.push({ a: base, b: base + 2, c: base + 3, mat: 0 });
  }
  return m;
}

/**
 * Generates additional pine and deciduous trees along the western forest
 * corridor of LANDNE (X = 510..680, Y = 1110..1270), mirroring Tipua Forest.
 */
export function generateWesternLandneTrees(
  sampleTerrainZ: (x: number, y: number) => number,
): TreePlacement[] {
  const trees: TreePlacement[] = [];
  const CELL = 8.5;
  for (let ix = Math.floor(510 / CELL); ix <= Math.floor(680 / CELL); ix++) {
    for (let iy = Math.floor(1110 / CELL); iy <= Math.floor(1270 / CELL); iy++) {
      if (hash01(ix, iy, 11) > 0.72) continue;
      const x = ix * CELL + (hash01(ix, iy, 12) * 2 - 1) * 2.5;
      const y = iy * CELL + (hash01(ix, iy, 13) * 2 - 1) * 2.5;
      if (x >= 686.5 || x < 500) continue;
      if (closestOnPolyline2D(x, y, WESTERN_PATH_KNOTS).dist < 6.0) continue;

      const sp = WESTERN_TREE_SPECIES[
        Math.floor(hash01(ix, iy, 14) * WESTERN_TREE_SPECIES.length) % WESTERN_TREE_SPECIES.length
      ];
      const ang = hash01(ix, iy, 15) * Math.PI * 2;
      trees.push({
        id: sp.id,
        name: sp.name,
        x,
        y,
        z: sampleTerrainZ(x, y) + sp.zOffset,
        rzCos: Math.cos(ang * 0.5),
        rzSin: Math.sin(ang * 0.5),
      });
    }
  }
  return trees;
}

export async function buildAsylumCastleAssets(opts: {
  writeFiles?: boolean;
  repoDir?: string;
} = {}): Promise<BuiltAsset[]> {
  const castleMesh = buildMiniaturizedCastleMesh();
  const spiresMesh = buildDescendingSpiresMesh();
  const pathMesh = buildWesternPathMesh();

  const meshes: { spec: AsylumObjectSpec; mesh: RoomMesh }[] = [
    { spec: ASYLUM_OBJECTS[0], mesh: castleMesh },
    { spec: ASYLUM_OBJECTS[1], mesh: castleMesh },
    { spec: ASYLUM_OBJECTS[2], mesh: spiresMesh },
    { spec: ASYLUM_OBJECTS[3], mesh: pathMesh },
  ];

  const assets: BuiltAsset[] = [];
  const colChunks: Uint8Array[] = [];

  for (const { spec, mesh } of meshes) {
    assets.push({ filename: `${spec.name}.dff`, bytes: serializeRoomDff(mesh, spec.name) });
    const faces: ColMeshFace[] = mesh.tris.map((t) => ({
      a: t.a,
      b: t.b,
      c: t.c,
      mat: 0,
      flag: 0,
    }));
    colChunks.push(encodeColEntry(spec.name, spec.id, [], mesh.verts, faces));
  }
  assets.push({ filename: "evt_asylum_castle.col", bytes: concat(colChunks) });

  if (opts.writeFiles) {
    const repoDir = opts.repoDir ?? Deno.cwd();
    const imgDir = join(repoDir, "data", "models", "gta3.img");
    await ensureDir(imgDir);

    for (const asset of assets) {
      if (asset.filename.endsWith(".col")) continue;
      await Deno.writeFile(join(imgDir, asset.filename), asset.bytes);
    }
    await upsertGenericColEntries(
      repoDir,
      ASYLUM_OBJECTS.map((o) => o.name),
      colChunks,
    );
    await registerAsylumCastleIdeAndIpl(repoDir);
  }

  return assets;
}

export async function registerAsylumCastleIdeAndIpl(repoDir: string): Promise<void> {
  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  const ideTxt = await Deno.readTextFile(idePath);
  const missingIde = ASYLUM_OBJECTS.filter((o) => !ideTxt.includes(`${o.id}, ${o.name}`));
  if (missingIde.length > 0) {
    const lines = missingIde
      .map((o) => `${o.id}, ${o.name}, ${o.txd}, 1, ${o.drawDist}, 0`)
      .join("\n");
    await Deno.writeTextFile(idePath, ideTxt.replace(/\nend\r?\ntobj/, `\n${lines}\nend\ntobj`));
  }

  const iplPath = join(repoDir, "data", "maps", "landne", "landne.ipl");
  const iplTxt = await Deno.readTextFile(iplPath);
  const instLines: string[] = [];

  for (const o of ASYLUM_OBJECTS) {
    if (!iplTxt.includes(`${o.id}, ${o.name}`)) {
      instLines.push(
        `${o.id}, ${o.name}, ${o.x.toFixed(2)}, ${o.y.toFixed(2)}, ${o.z.toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
      );
    }
  }

  if (!iplTxt.includes("evt_westpath")) {
    const trees = generateWesternLandneTrees(() => 188.5);
    for (const t of trees) {
      instLines.push(
        `${t.id}, ${t.name}, ${t.x.toFixed(2)}, ${t.y.toFixed(2)}, ${t.z.toFixed(2)}, 1, 1, 1, 0, 0, ${t.rzSin.toFixed(6)}, ${t.rzCos.toFixed(6)}`,
      );
    }
  }

  if (instLines.length > 0) {
    await Deno.writeTextFile(
      iplPath,
      iplTxt.replace(/\nend[ \t]*\r?\ncull/, `\n${instLines.join("\n")}\nend\ncull`),
    );
  }
}

if (import.meta.main) {
  const built = await buildAsylumCastleAssets({ writeFiles: true, repoDir: Deno.cwd() });
  console.log(`Built ${built.length} Asylum plateau Castle & western forest assets.`);
}
