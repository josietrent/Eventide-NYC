/**
 * build-eventide-castle.ts
 *
 * Generates the 4 unreachable off-map Eventide Castle interiors (Ghost-Town style)
 * and the busted-up King of the Frosties set for the Act 3 "The Package" cutscene:
 *  - data/models/gta3.img/evt_castle.txd
 *  - data/models/gta3.img/evt_zoeybed.dff   (ID 3265)
 *  - data/models/gta3.img/evt_throne.dff    (ID 3266)
 *  - data/models/gta3.img/evt_dining.dff    (ID 3267)
 *  - data/models/gta3.img/evt_meranbed.dff  (ID 3268)
 *  - data/models/gta3.img/evt_frosties.dff  (ID 3269)
 *  - data/maps/evt_castle.col
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd, type TxdTextureInput } from "./build-menu-txd.ts";
import { concat, enc, f32s, RW_VER, rwChunk, u32, type Vec3 } from "./ns/core.ts";
import { encodeColEntry, type ColMeshFace } from "./ns/ridge.ts";

export interface CastleSetAnchor {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  cameraPos: Vec3;
  targetPos: Vec3;
}

export const CASTLE_SET_ANCHORS: Record<string, CastleSetAnchor> = {
  zoey_bedchamber: {
    id: 3265,
    name: "evt_zoeybed",
    x: -640.0,
    y: 1120.0,
    z: -80.0,
    cameraPos: [-644.5, 1115.5, -77.2],
    targetPos: [-639.0, 1121.0, -78.6],
  },
  throne_room: {
    id: 3266,
    name: "evt_throne",
    x: -560.0,
    y: 1200.0,
    z: -80.0,
    cameraPos: [-560.0, 1186.0, -76.5],
    targetPos: [-560.0, 1211.0, -77.8],
  },
  dining_hall: {
    id: 3267,
    name: "evt_dining",
    x: -480.0,
    y: 1280.0,
    z: -80.0,
    cameraPos: [-480.0, 1270.0, -77.4],
    targetPos: [-480.0, 1286.0, -78.5],
  },
  meran_bedroom: {
    id: 3268,
    name: "evt_meranbed",
    x: -400.0,
    y: 1360.0,
    z: -80.0,
    cameraPos: [-404.2, 1355.0, -77.6],
    targetPos: [-398.5, 1362.0, -78.4],
  },
  busted_frosties: {
    id: 3269,
    name: "evt_frosties",
    x: -320.0,
    y: 1440.0,
    z: -80.0,
    cameraPos: [-324.5, 1433.5, -77.8],
    targetPos: [-319.0, 1442.0, -78.6],
  },
};

export interface BuiltAsset {
  filename: string;
  bytes: Uint8Array;
}

// ============================================================================
// Procedural RGBA Textures (128x128)
// ============================================================================
function makeSolidNoiseTex(
  name: string,
  baseRgb: [number, number, number],
  veinRgb: [number, number, number],
  pattern: "stone" | "ichor" | "tapestry" | "wood" | "violet" | "frosties",
): TxdTextureInput {
  const size = 128;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const off = (y * size + x) * 4;
      let t = 0;
      if (pattern === "stone") {
        const brick = (x % 32 === 0 || y % 16 === 0) ? 0.35 : 0.0;
        const vein = Math.sin(x * 0.14 + y * 0.22) > 0.86 ? 0.75 : 0.0;
        t = Math.min(1, brick + vein);
      } else if (pattern === "ichor") {
        t = 0.5 + 0.5 * Math.sin(x * 0.18 + Math.cos(y * 0.15) * 2.0);
      } else if (pattern === "tapestry") {
        const border = x < 10 || x > 117 ? 0.6 : 0.0;
        const rot = Math.sin(y * 0.1 + x * 0.08) > 0.75 ? 0.55 : 0.0;
        t = Math.min(1, border + rot);
      } else if (pattern === "wood") {
        t = 0.3 + 0.3 * Math.sin(y * 0.35 + Math.sin(x * 0.07) * 2.0);
      } else if (pattern === "violet") {
        const r = Math.hypot(x - 64, y - 64) / 64;
        t = Math.max(0, 1 - r);
      } else {
        const tile = (x % 16 === 0 || y % 16 === 0) ? 0.4 : 0.0;
        const crack = Math.abs(x - y) < 2 || Math.abs(x + y - 128) < 2 ? 0.85 : 0.0;
        t = Math.min(1, tile + crack);
      }
      rgba[off] = Math.round(baseRgb[0] * (1 - t) + veinRgb[0] * t);
      rgba[off + 1] = Math.round(baseRgb[1] * (1 - t) + veinRgb[1] * t);
      rgba[off + 2] = Math.round(baseRgb[2] * (1 - t) + veinRgb[2] * t);
      rgba[off + 3] = 255;
    }
  }
  return { name, width: size, height: size, rgba };
}

function buildCastleTxd(): Uint8Array {
  return buildRw33Txd([
    makeSolidNoiseTex("evt_stone", [58, 56, 62], [14, 10, 18], "stone"),
    makeSolidNoiseTex("evt_ichor", [12, 10, 16], [34, 24, 44], "ichor"),
    makeSolidNoiseTex("evt_tapestry", [74, 18, 28], [16, 12, 18], "tapestry"),
    makeSolidNoiseTex("evt_wood", [54, 36, 26], [22, 14, 10], "wood"),
    makeSolidNoiseTex("evt_violet", [36, 22, 48], [156, 78, 235], "violet"),
    makeSolidNoiseTex("evt_frosties", [175, 178, 182], [28, 24, 26], "frosties"),
  ]);
}

// ============================================================================
// RW 3.3 Mesh & Material Builder
// ============================================================================
interface Tri {
  a: number;
  b: number;
  c: number;
  mat: number;
}

export class RoomMesh {
  verts: Vec3[] = [];
  uvs: [number, number][] = [];
  prelit: number[] = [];
  tris: Tri[] = [];

  addBox(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    mat: number,
    color: number,
    inward = false,
  ) {
    const corners: Vec3[] = [
      [minX, minY, minZ],
      [maxX, minY, minZ],
      [maxX, maxY, minZ],
      [minX, maxY, minZ],
      [minX, minY, maxZ],
      [maxX, minY, maxZ],
      [maxX, maxY, maxZ],
      [minX, maxY, maxZ],
    ];
    const quads: [number, number, number, number][] = [
      [0, 1, 2, 3], // bottom
      [7, 6, 5, 4], // top
      [0, 4, 5, 1], // south
      [1, 5, 6, 2], // east
      [2, 6, 7, 3], // north
      [3, 7, 4, 0], // west
    ];
    for (const [i0, i1, i2, i3] of quads) {
      const base = this.verts.length;
      const pts = [corners[i0], corners[i1], corners[i2], corners[i3]];
      const qUvs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (let k = 0; k < 4; k++) {
        this.verts.push(pts[k]);
        this.uvs.push(qUvs[k]);
        this.prelit.push(color >>> 0);
      }
      if (inward) {
        this.tris.push({ a: base, b: base + 2, c: base + 1, mat });
        this.tris.push({ a: base, b: base + 3, c: base + 2, mat });
      } else {
        this.tris.push({ a: base, b: base + 1, c: base + 2, mat });
        this.tris.push({ a: base, b: base + 2, c: base + 3, mat });
      }
    }
  }

  /** Adds a tapered 4-sided pointed spire/pyramid roof. */
  addPyramid(
    cx: number,
    cy: number,
    baseZ: number,
    halfW: number,
    height: number,
    mat: number,
    color: number,
  ) {
    const corners: Vec3[] = [
      [cx - halfW, cy - halfW, baseZ],
      [cx + halfW, cy - halfW, baseZ],
      [cx + halfW, cy + halfW, baseZ],
      [cx - halfW, cy + halfW, baseZ],
    ];
    const apex: Vec3 = [cx, cy, baseZ + height];
    for (let i = 0; i < 4; i++) {
      const c0 = corners[i];
      const c1 = corners[(i + 1) % 4];
      const base = this.verts.length;
      this.verts.push(c0, c1, apex);
      this.uvs.push([0, 0], [1, 0], [0.5, 1]);
      this.prelit.push(color >>> 0, color >>> 0, color >>> 0);
      this.tris.push({ a: base, b: base + 1, c: base + 2, mat });
    }
  }
}

function makeMaterialChunk(texName: string): Uint8Array {
  const matStruct = new Uint8Array(28);
  const mdv = new DataView(matStruct.buffer);
  mdv.setUint32(0, 0, true); // flags
  matStruct.set([255, 255, 255, 255], 4); // RGBA
  mdv.setUint32(8, 0, true); // unused
  mdv.setUint32(12, 1, true); // textured = 1
  mdv.setFloat32(16, 1.0, true); // ambient
  mdv.setFloat32(20, 1.0, true); // specular
  mdv.setFloat32(24, 1.0, true); // diffuse

  const texStruct = new Uint8Array(4);
  new DataView(texStruct.buffer).setUint32(0, 0x1102, true);
  const texNameBytes = enc.encode(texName + "\0");
  const maskBytes = enc.encode("\0");
  const texChunk = rwChunk(
    0x06,
    concat([
      rwChunk(0x01, texStruct),
      rwChunk(0x02, texNameBytes),
      rwChunk(0x02, maskBytes),
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
  return rwChunk(
    0x07,
    concat([rwChunk(0x01, matStruct), texChunk, rwChunk(0x03, new Uint8Array(0))]),
  );
}

const MAT_NAMES = [
  "evt_stone",
  "evt_ichor",
  "evt_tapestry",
  "evt_wood",
  "evt_violet",
  "evt_frosties",
] as const;

export function serializeRoomDff(mesh: RoomMesh, frameName: string): Uint8Array {
  const nV = mesh.verts.length;
  const nT = mesh.tris.length;
  const flags = 0x01 | 0x04 | 0x08 | 0x10; // tristrip=0, textured, prelit, normals=0 -> 0x04|0x08|0x40
  const geomFlags = 0x04 | 0x08 | 0x40; // rpGEOMETRYTEXTURED | rpGEOMETRYPRELIT | rpGEOMETRYMODULATEMATERIALCOLOR
  void flags;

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

  const geomStruct = new Uint8Array(28 + nV * 4 + nV * 8 + nT * 8 + 24 + nV * 12);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, geomFlags, true);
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
  gdv.setFloat32(q + 12, rad + 0.2, true);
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
  const usedMatChunks: Uint8Array[] = [];
  const splits = new Map<number, number[]>();
  for (const t of mesh.tris) {
    let remapped = usedMatMap.get(t.mat);
    if (remapped === undefined) {
      remapped = usedMatChunks.length;
      usedMatMap.set(t.mat, remapped);
      usedMatChunks.push(makeMaterialChunk(MAT_NAMES[t.mat]));
      splits.set(remapped, []);
    }
    splits.get(remapped)!.push(t.a, t.b, t.c);
  }
  const triStart = 28 + nV * 4 + nV * 8;
  for (let i = 0; i < mesh.tris.length; i++) {
    gdv.setUint16(triStart + i * 8 + 4, usedMatMap.get(mesh.tris[i].mat)!, true);
  }

  const matListStruct = new Uint8Array(4 + usedMatChunks.length * 4);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, usedMatChunks.length, true);
  for (let i = 0; i < usedMatChunks.length; i++) {
    mldv.setInt32(4 + i * 4, -1, true);
  }
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, matListStruct), ...usedMatChunks]),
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
  const geomListChunk = rwChunk(0x1a, concat([rwChunk(0x01, u32(1)), geometryChunk]));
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
  return rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(1)),
      frameListChunk,
      geomListChunk,
      atomicChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

// ============================================================================
// Room Builders
// ============================================================================
function buildZoeyBedchamber(): RoomMesh {
  const m = new RoomMesh();
  m.addBox(-6, -6, 0, 6, 6, 5, 0, 0xff5a4a6a, true); // enclosed stone shell w/ violet tint
  m.addBox(-2.2, 1.5, 0, 2.2, 4.8, 0.85, 3, 0xff6e5a78); // canopy bed base
  m.addBox(-2.2, 1.5, 0.85, -2.0, 1.7, 3.2, 3, 0xff6e5a78); // bedpost SW
  m.addBox(2.0, 1.5, 0.85, 2.2, 1.7, 3.2, 3, 0xff6e5a78); // bedpost SE
  m.addBox(-2.2, 4.6, 0.85, -2.0, 4.8, 3.2, 3, 0xff6e5a78); // bedpost NW
  m.addBox(2.0, 4.6, 0.85, 2.2, 4.8, 3.2, 3, 0xff6e5a78); // bedpost NE
  m.addBox(-2.5, -5.8, 0.02, 2.5, -3.0, 0.12, 4, 0xffd278ff); // violet ash/shadow stain
  return m;
}

function buildThroneRoom(): RoomMesh {
  const m = new RoomMesh();
  m.addBox(-12, -18, 0, 12, 18, 9, 0, 0xff56525e, true); // Great Hall shell
  m.addBox(-6, 8, 0, 6, 16, 1.1, 0, 0xff6c6874); // raised stone dais
  m.addBox(-1.4, 12.2, 1.1, 1.4, 14.5, 3.6, 3, 0xff4c3832); // Meran's throne
  m.addBox(-9, -10, 0, -4, 4, 0.9, 3, 0xff443834); // left council pews
  m.addBox(4, -10, 0, 9, 4, 0.9, 3, 0xff443834); // right council pews
  m.addBox(-11.8, -4, 1.5, -11.6, -1, 7.2, 2, 0xff783842); // Korvus tapestry W1
  m.addBox(11.6, -4, 1.5, 11.8, -1, 7.2, 2, 0xff783842); // Korvus tapestry E1
  m.addBox(-3.5, 1.0, 0.02, 3.5, 7.5, 0.08, 1, 0xff2a2432); // pooling black Ichor
  m.addBox(-7.0, 10.0, 2.4, -6.4, 10.6, 4.6, 4, 0xffb878ff); // sconce L
  m.addBox(6.4, 10.0, 2.4, 7.0, 10.6, 4.6, 4, 0xffb878ff); // sconce R
  return m;
}

function buildDiningHall(): RoomMesh {
  const m = new RoomMesh();
  m.addBox(-8, -12, 0, 8, 12, 6, 0, 0xff545058, true); // Dining Hall shell
  m.addBox(-1.6, -7.5, 0, 1.6, 7.5, 0.95, 3, 0xff5e4234); // long banquet table
  m.addBox(-0.4, -1.0, 0.95, 0.4, 1.0, 1.45, 1, 0xff362830); // tarnished centerpiece & Ichor
  m.addBox(-7.8, -6.0, 0.02, -5.0, 6.0, 0.12, 1, 0xff241e28); // Ichor wainscoting drip
  return m;
}

function buildMeranBedroom(): RoomMesh {
  const m = new RoomMesh();
  m.addBox(-6, -7, 0, 6, 7, 5, 0, 0xff525868, true); // Meran's bedroom shell
  m.addBox(-2.0, 2.5, 0, 2.0, 6.0, 0.9, 3, 0xff4c3832); // bed
  m.addBox(3.5, -2.5, 0, 5.6, 1.5, 1.0, 3, 0xff584238); // desk / pack surface
  m.addBox(-5.8, -1.5, 0.5, -5.4, 1.5, 3.8, 1, 0xff2a2434); // cracked hearth/mirror weeping Ichor
  return m;
}

function buildBustedFrosties(): RoomMesh {
  const m = new RoomMesh();
  m.addBox(-7, -7, 0, 7, 7, 4.5, 5, 0xff707478, true); // ruined Frosties interior
  m.addBox(-4.5, 1.5, 0, 4.5, 2.6, 1.05, 5, 0xff82868a); // front counter
  m.addBox(-4.0, 3.8, 0, 4.0, 5.6, 1.15, 3, 0xff48484c); // fryer bank
  m.addBox(-6.5, -6.9, 0.8, 6.5, -6.7, 3.2, 1, 0xff222228); // shattered storefront frame
  return m;
}

export async function buildCastleRoomAssets(opts: {
  writeFiles?: boolean;
  repoDir?: string;
} = {}): Promise<BuiltAsset[]> {
  const rooms: { anchor: CastleSetAnchor; mesh: RoomMesh }[] = [
    { anchor: CASTLE_SET_ANCHORS.zoey_bedchamber, mesh: buildZoeyBedchamber() },
    { anchor: CASTLE_SET_ANCHORS.throne_room, mesh: buildThroneRoom() },
    { anchor: CASTLE_SET_ANCHORS.dining_hall, mesh: buildDiningHall() },
    { anchor: CASTLE_SET_ANCHORS.meran_bedroom, mesh: buildMeranBedroom() },
    { anchor: CASTLE_SET_ANCHORS.busted_frosties, mesh: buildBustedFrosties() },
  ];

  const assets: BuiltAsset[] = [];
  const colChunks: Uint8Array[] = [];

  for (const { anchor, mesh } of rooms) {
    const dffBytes = serializeRoomDff(mesh, anchor.name);
    assets.push({ filename: `${anchor.name}.dff`, bytes: dffBytes });

    const faces: ColMeshFace[] = mesh.tris.map((t) => ({
      a: t.a,
      b: t.b,
      c: t.c,
      mat: 0,
      flag: 0,
    }));
    colChunks.push(encodeColEntry(anchor.name, anchor.id, [], mesh.verts, faces));
  }

  assets.push({ filename: "evt_castle.txd", bytes: buildCastleTxd() });
  assets.push({ filename: "evt_castle.col", bytes: concat(colChunks) });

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
      Object.values(CASTLE_SET_ANCHORS).map((a) => a.name),
      colChunks,
    );
    await registerCastleIdeAndIpl(repoDir);
  }

  return assets;
}

/**
 * Strips any existing COL entries matching `namesToReplace` from
 * `data/models/coll/generic.col` and appends `newColChunks`.
 */
export async function upsertGenericColEntries(
  repoDir: string,
  namesToReplace: string[],
  newColChunks: Uint8Array[],
): Promise<void> {
  const genericColPath = join(repoDir, "data", "models", "coll", "generic.col");
  const baseCol = await Deno.readFile(genericColPath);
  const dv = new DataView(baseCol.buffer, baseCol.byteOffset, baseCol.byteLength);
  const dec = new TextDecoder();
  const replaceSet = new Set(namesToReplace.map((n) => n.toLowerCase()));
  const kept: Uint8Array[] = [];
  let p = 0;
  while (p + 8 <= baseCol.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    if (p + total > baseCol.length) break;
    const name = dec.decode(baseCol.subarray(p + 8, p + 30)).replace(/\0.*/, "").toLowerCase();
    if (!replaceSet.has(name)) {
      kept.push(baseCol.subarray(p, p + total));
    }
    p += total;
  }
  await ensureDir(join(repoDir, "data", "models", "coll"));
  await Deno.writeFile(genericColPath, concat([...kept, ...newColChunks]));
}

export async function registerCastleIdeAndIpl(repoDir: string): Promise<void> {
  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  const ideTxt = await Deno.readTextFile(idePath);
  const missingIde = Object.values(CASTLE_SET_ANCHORS).filter(
    (a) => !ideTxt.includes(`${a.id}, ${a.name}`),
  );
  if (missingIde.length > 0) {
    const insertLines = missingIde
      .map((a) => `${a.id}, ${a.name}, evt_castle, 1, 299, 0`)
      .join("\n");
    const updatedIde = ideTxt.replace(/\nend\r?\ntobj/, `\n${insertLines}\nend\ntobj`);
    await Deno.writeTextFile(idePath, updatedIde);
  }

  const iplPath = join(repoDir, "data", "maps", "landne", "landne.ipl");
  const iplTxt = await Deno.readTextFile(iplPath);
  const missingIpl = Object.values(CASTLE_SET_ANCHORS).filter(
    (a) => !iplTxt.includes(`${a.id}, ${a.name}`),
  );
  if (missingIpl.length > 0) {
    const insertLines = missingIpl
      .map(
        (a) =>
          `${a.id}, ${a.name}, ${a.x.toFixed(2)}, ${a.y.toFixed(2)}, ${a.z.toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`,
      )
      .join("\n");
    const updatedIpl = iplTxt.replace(/\nend[ \t]*\r?\ncull/, `\n${insertLines}\nend\ncull`);
    await Deno.writeTextFile(iplPath, updatedIpl);
  }
}

if (import.meta.main) {
  const built = await buildCastleRoomAssets({ writeFiles: true, repoDir: Deno.cwd() });
  console.log(`Built ${built.length} Eventide Castle / Frosties assets.`);
}
