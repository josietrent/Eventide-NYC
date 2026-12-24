/**
 * build-cutscene-rigs.ts
 *
 * Generates custom-boned HAnim (0x011E) + SkinPLG (0x0116) cutscene rigs,
 * IFP animation pack, and .dat camera track for the Act 3 "The Package" finale:
 *  - data/anim/cuts_act3/CS_MERAN.dff
 *  - data/anim/cuts_act3/CS_ZOEY.dff
 *  - data/anim/cuts_act3/CS_MARIE.dff
 *  - data/anim/cuts_act3/CS_REINHARDT.dff
 *  - data/anim/cuts_act3/CS_YURI.dff
 *  - data/anim/cuts_act3/CS_GOBLIN.dff
 *  - data/anim/cuts_act3/CS_ZOEYTHING.dff
 *  - data/anim/cuts_act3/THEPKG.ifp
 *  - data/anim/cuts_act3/THEPKG.dat
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { concat, dec, enc, f32s, RW_VER, rwChunk, u32, type Vec3 } from "./ns/core.ts";
import type { BuiltAsset } from "./build-eventide-castle.ts";

export interface CutsceneActorSpec {
  name: string;
  heightM: number;
  extraBones: string[];
  bodyColor: [number, number, number];
  accentColor: [number, number, number];
}

export const CUTSCENE_ACTORS: CutsceneActorSpec[] = [
  {
    name: "CS_MERAN",
    heightM: 1.84,
    extraBones: ["Coat_Tail_L", "Coat_Tail_R", "Hair_Silver"],
    bodyColor: [24, 24, 28], // opulent black leather coat
    accentColor: [215, 222, 232], // moon-silver hair & white linen shirt
  },
  {
    name: "CS_ZOEY",
    heightM: 1.72,
    extraBones: ["Hair_Auburn", "Ear_Elf_L", "Ear_Elf_R"],
    bodyColor: [32, 68, 46], // forest green satin
    accentColor: [110, 175, 225], // sky blue corduroy / cerulean eyes
  },
  {
    name: "CS_MARIE",
    heightM: 1.68,
    extraBones: ["Gown_Skirt_F", "Gown_Skirt_B"],
    bodyColor: [228, 168, 192], // light pink crinoline gown
    accentColor: [240, 212, 130], // honey-golden blonde hair
  },
  {
    name: "CS_REINHARDT",
    heightM: 1.37,
    extraBones: ["Red_Cap", "Hair_Grisly"],
    bodyColor: [52, 50, 54], // tattered charcoal Border coat
    accentColor: [165, 22, 28], // blood-soaked crimson cap
  },
  {
    name: "CS_YURI",
    heightM: 1.78,
    extraBones: ["Collar_Mantle"],
    bodyColor: [42, 40, 52],
    accentColor: [140, 130, 160],
  },
  {
    name: "CS_GOBLIN",
    heightM: 1.32,
    extraBones: ["Ear_Goblin_L", "Ear_Goblin_R"],
    bodyColor: [64, 78, 56],
    accentColor: [28, 24, 34], // Ichor-soaked
  },
  {
    name: "CS_ZOEYTHING",
    heightM: 1.72,
    extraBones: ["Shadow_Tendril_L", "Shadow_Tendril_R"],
    bodyColor: [22, 16, 28],
    accentColor: [165, 82, 240], // Persephone violet current
  },
];

interface BoneDef {
  id: number;
  parent: number;
  name: string;
  pos: Vec3;
  flags: number; // HAnim hierarchy flags: 1=push, 2=pop, 3=push+pop
}

const BASE_BONES: Omit<BoneDef, "id">[] = [
  { parent: -1, name: "Root", pos: [0, 0, 0], flags: 0 },
  { parent: 0, name: "Pelvis", pos: [0, 0, 0.95], flags: 1 },
  { parent: 1, name: "Spine", pos: [0, 0, 0.18], flags: 1 },
  { parent: 2, name: "Chest", pos: [0, 0, 0.22], flags: 1 },
  { parent: 3, name: "Neck", pos: [0, 0, 0.20], flags: 1 },
  { parent: 4, name: "Head", pos: [0, 0, 0.12], flags: 2 },
  { parent: 3, name: "L_Clavicle", pos: [-0.08, 0, 0.16], flags: 1 },
  { parent: 6, name: "L_UpperArm", pos: [-0.14, 0, 0], flags: 1 },
  { parent: 7, name: "L_Forearm", pos: [0, 0, -0.26], flags: 1 },
  { parent: 8, name: "L_Hand", pos: [0, 0, -0.24], flags: 1 },
  { parent: 9, name: "L_Fingers", pos: [0, 0, -0.08], flags: 2 },
  { parent: 3, name: "R_Clavicle", pos: [0.08, 0, 0.16], flags: 1 },
  { parent: 11, name: "R_UpperArm", pos: [0.14, 0, 0], flags: 1 },
  { parent: 12, name: "R_Forearm", pos: [0, 0, -0.26], flags: 1 },
  { parent: 13, name: "R_Hand", pos: [0, 0, -0.24], flags: 1 },
  { parent: 14, name: "R_Fingers", pos: [0, 0, -0.08], flags: 2 },
  { parent: 1, name: "L_Thigh", pos: [-0.10, 0, -0.05], flags: 1 },
  { parent: 16, name: "L_Calf", pos: [0, 0, -0.42], flags: 1 },
  { parent: 17, name: "L_Foot", pos: [0, 0, -0.42], flags: 2 },
  { parent: 1, name: "R_Thigh", pos: [0.10, 0, -0.05], flags: 1 },
  { parent: 19, name: "R_Calf", pos: [0, 0, -0.42], flags: 1 },
  { parent: 20, name: "R_Foot", pos: [0, 0, -0.42], flags: 2 },
];

function buildSkeleton(actor: CutsceneActorSpec): BoneDef[] {
  const scale = actor.heightM / 1.75;
  const bones: BoneDef[] = BASE_BONES.map((b, idx) => ({
    id: idx,
    parent: b.parent,
    name: b.name,
    pos: [b.pos[0] * scale, b.pos[1] * scale, b.pos[2] * scale],
    flags: b.flags,
  }));
  for (const extra of actor.extraBones) {
    bones.push({
      id: bones.length,
      parent: 3, // attach custom coat/hair/ear/tendril bones to Chest/upper rig
      name: extra,
      pos: [0, -0.08 * scale, 0.05 * scale],
      flags: 3,
    });
  }
  return bones;
}

function buildHAnimExtension(bones: BoneDef[]): Uint8Array {
  const header = new Uint8Array(20);
  const hdv = new DataView(header.buffer);
  hdv.setUint32(0, 0x100, true); // HAnim version
  hdv.setUint32(4, 0, true); // root nodeID
  hdv.setUint32(8, bones.length, true); // numNodes
  hdv.setUint32(12, 0, true); // flags
  hdv.setUint32(16, 36, true); // keyFrameSize

  const nodes = new Uint8Array(bones.length * 12);
  const ndv = new DataView(nodes.buffer);
  for (let i = 0; i < bones.length; i++) {
    ndv.setUint32(i * 12, bones[i].id, true);
    ndv.setUint32(i * 12 + 4, i, true);
    ndv.setUint32(i * 12 + 8, bones[i].flags, true);
  }
  return rwChunk(0x011e, concat([header, nodes]));
}

function buildSkinnedActorDff(actor: CutsceneActorSpec): Uint8Array {
  const bones = buildSkeleton(actor);
  const nBones = bones.length;

  // Build simple articulated capsule/box body segments weighted to key bones
  const verts: Vec3[] = [];
  const boneIdx: [number, number, number, number][] = [];
  const prelit: number[] = [];
  const uvs: [number, number][] = [];
  const tris: [number, number, number][] = [];

  const packRgba = (rgb: [number, number, number]) =>
    ((255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;

  const addLimbBox = (
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    hw: number,
    boneId: number,
    rgb: [number, number, number],
  ) => {
    const corners: Vec3[] = [
      [cx - hw, cy - hw, z0],
      [cx + hw, cy - hw, z0],
      [cx + hw, cy + hw, z0],
      [cx - hw, cy + hw, z0],
      [cx - hw, cy - hw, z1],
      [cx + hw, cy - hw, z1],
      [cx + hw, cy + hw, z1],
      [cx - hw, cy + hw, z1],
    ];
    const base = verts.length;
    const col = packRgba(rgb);
    for (const c of corners) {
      verts.push(c);
      boneIdx.push([boneId, 0, 0, 0]);
      prelit.push(col);
      uvs.push([0.5, 0.5]);
    }
    const faces: [number, number, number][] = [
      [0, 1, 2], [0, 2, 3],
      [4, 6, 5], [4, 7, 6],
      [0, 4, 5], [0, 5, 1],
      [1, 5, 6], [1, 6, 2],
      [2, 6, 7], [2, 7, 3],
      [3, 7, 4], [3, 4, 0],
    ];
    for (const [a, b, c] of faces) tris.push([base + a, base + b, base + c]);
  };

  const s = actor.heightM / 1.75;
  addLimbBox(0, 0, 0.90 * s, 1.48 * s, 0.18 * s, 3, actor.bodyColor); // torso -> Chest
  addLimbBox(0, 0, 1.50 * s, 1.74 * s, 0.11 * s, 5, actor.accentColor); // head -> Head
  addLimbBox(-0.26 * s, 0, 0.90 * s, 1.44 * s, 0.06 * s, 7, actor.bodyColor); // L arm
  addLimbBox(0.26 * s, 0, 0.90 * s, 1.44 * s, 0.06 * s, 12, actor.bodyColor); // R arm
  addLimbBox(-0.10 * s, 0, 0.0, 0.88 * s, 0.07 * s, 16, actor.bodyColor); // L leg
  addLimbBox(0.10 * s, 0, 0.0, 0.88 * s, 0.07 * s, 19, actor.bodyColor); // R leg

  const nV = verts.length;
  const nT = tris.length;

  // Frame List with HAnim PLG on root frame
  const frameStructParts: Uint8Array[] = [u32(nBones)];
  for (const b of bones) {
    frameStructParts.push(
      f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, b.pos[0], b.pos[1], b.pos[2]]),
      u32(b.parent >>> 0),
      u32(0),
    );
  }
  const frameExts = bones.map((b, idx) => {
    const nameChunk = rwChunk(0x0253f2fe, enc.encode(b.name));
    return rwChunk(
      0x03,
      idx === 0 ? concat([buildHAnimExtension(bones), nameChunk]) : nameChunk,
    );
  });
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, concat(frameStructParts)), ...frameExts]),
  );

  // Geometry Struct
  const geomFlags = 0x04 | 0x08 | 0x40;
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
    gdv.setUint32(q, prelit[i], true);
    q += 4;
  }
  for (let i = 0; i < nV; i++) {
    gdv.setFloat32(q, uvs[i][0], true);
    gdv.setFloat32(q + 4, uvs[i][1], true);
    q += 8;
  }
  for (const [a, b, c] of tris) {
    gdv.setUint16(q, b, true);
    gdv.setUint16(q + 2, a, true);
    gdv.setUint16(q + 4, 0, true);
    gdv.setUint16(q + 6, c, true);
    q += 8;
  }
  gdv.setFloat32(q, 0, true);
  gdv.setFloat32(q + 4, 0, true);
  gdv.setFloat32(q + 8, 0.9 * s, true);
  gdv.setFloat32(q + 12, 1.2 * s, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (const [x, y, z] of verts) {
    gdv.setFloat32(q, x, true);
    gdv.setFloat32(q + 4, y, true);
    gdv.setFloat32(q + 8, z, true);
    q += 12;
  }

  // Material List (1 untextured/vertex-lit material)
  const matStruct = new Uint8Array(28);
  matStruct.set([255, 255, 255, 255], 4);
  const mdv = new DataView(matStruct.buffer);
  mdv.setFloat32(16, 1.0, true);
  mdv.setFloat32(20, 1.0, true);
  mdv.setFloat32(24, 1.0, true);
  const matChunk = rwChunk(0x07, concat([rwChunk(0x01, matStruct), rwChunk(0x03, new Uint8Array(0))]));
  const matListStruct = new Uint8Array(8);
  new DataView(matListStruct.buffer).setUint32(0, 1, true);
  new DataView(matListStruct.buffer).setInt32(4, -1, true);
  const matListChunk = rwChunk(0x08, concat([rwChunk(0x01, matListStruct), matChunk]));

  // BinMesh PLG
  const binMeshBytes = new Uint8Array(12 + 8 + nT * 3 * 4);
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, 1, true);
  bdv.setUint32(8, nT * 3, true);
  bdv.setUint32(12, nT * 3, true);
  bdv.setUint32(16, 0, true);
  let bo = 20;
  for (const [a, b, c] of tris) {
    bdv.setUint32(bo, a, true);
    bdv.setUint32(bo + 4, b, true);
    bdv.setUint32(bo + 8, c, true);
    bo += 12;
  }

  // Skin PLG (0x0116)
  const usedBones = new Uint8Array(nBones);
  for (let i = 0; i < nBones; i++) usedBones[i] = i;
  const skinBuf = new Uint8Array(4 + nBones + nV * 4 + nV * 16 + nBones * 64);
  skinBuf[0] = nBones;
  skinBuf[1] = nBones;
  skinBuf[2] = 4;
  skinBuf[3] = 0;
  let so = 4;
  skinBuf.set(usedBones, so);
  so += nBones;
  for (let i = 0; i < nV; i++) {
    skinBuf.set(boneIdx[i], so);
    so += 4;
  }
  const sdv = new DataView(skinBuf.buffer);
  for (let i = 0; i < nV; i++) {
    sdv.setFloat32(so, 1.0, true);
    so += 16;
  }
  for (let b = 0; b < nBones; b++) {
    sdv.setFloat32(so + 0, 1, true);
    sdv.setFloat32(so + 20, 1, true);
    sdv.setFloat32(so + 40, 1, true);
    sdv.setFloat32(so + 60, 1, true);
    so += 64;
  }

  const geomExt = rwChunk(
    0x03,
    concat([rwChunk(0x050e, binMeshBytes), rwChunk(0x0116, skinBuf)]),
  );
  const geometryChunk = rwChunk(0x0f, concat([rwChunk(0x01, geomStruct), matListChunk, geomExt]));
  const geomListChunk = rwChunk(0x1a, concat([rwChunk(0x01, u32(1)), geometryChunk]));
  const atomicChunk = rwChunk(
    0x14,
    concat([rwChunk(0x01, concat([u32(0), u32(0), u32(5), u32(0)])), rwChunk(0x03, new Uint8Array(0))]),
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

/**
 * Validates that a cutscene .dff contains a RW 3.3 Clump with HAnim PLG (0x011E)
 * and Skin PLG (0x0116) whose bone counts match.
 */
export function verifyHAnimRig(dffBytes: Uint8Array): {
  valid: boolean;
  boneCount: number;
  errors: string[];
} {
  const errors: string[] = [];
  if (dffBytes.length < 24) return { valid: false, boneCount: 0, errors: ["File too short"] };
  const dv = new DataView(dffBytes.buffer, dffBytes.byteOffset, dffBytes.byteLength);
  if (dv.getUint32(0, true) !== 0x10) {
    return { valid: false, boneCount: 0, errors: ["Root chunk is not Clump (0x10)"] };
  }

  let hAnimBones = 0;
  let skinBones = 0;
  let p = 12;
  const end = 12 + dv.getUint32(4, true);

  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x0e) {
      let fp = p + 12;
      const fe = fp + s;
      while (fp + 12 <= fe) {
        const ft = dv.getUint32(fp, true);
        const fs = dv.getUint32(fp + 4, true);
        if (ft === 0x03) {
          let ep = fp + 12;
          while (ep + 12 <= fp + 12 + fs) {
            const et = dv.getUint32(ep, true);
            const es = dv.getUint32(ep + 4, true);
            if (et === 0x011e && es >= 20) {
              hAnimBones = dv.getUint32(ep + 12 + 8, true);
            }
            ep += 12 + es;
          }
        }
        fp += 12 + fs;
      }
    } else if (t === 0x1a) {
      let gp = p + 12 + 16;
      const ge = p + 12 + s;
      while (gp + 12 <= ge) {
        const gt = dv.getUint32(gp, true);
        const gs = dv.getUint32(gp + 4, true);
        if (gt === 0x0f) {
          let sp = gp + 12;
          while (sp + 12 <= gp + 12 + gs) {
            const st = dv.getUint32(sp, true);
            const ss = dv.getUint32(sp + 4, true);
            if (st === 0x03) {
              let ep = sp + 12;
              while (ep + 12 <= sp + 12 + ss) {
                const et = dv.getUint32(ep, true);
                const es = dv.getUint32(ep + 4, true);
                if (et === 0x0116 && es >= 4) {
                  skinBones = dffBytes[ep + 12];
                }
                ep += 12 + es;
              }
            }
            sp += 12 + ss;
          }
        }
        gp += 12 + gs;
      }
    }
    p += 12 + s;
  }

  if (hAnimBones === 0) errors.push("Missing HAnim PLG (0x011E)");
  if (skinBones === 0) errors.push("Missing Skin PLG (0x0116)");
  if (hAnimBones > 0 && skinBones > 0 && hAnimBones !== skinBones) {
    errors.push(`Bone mismatch: HAnim=${hAnimBones} vs Skin=${skinBones}`);
  }
  void dec;
  void RW_VER;
  return { valid: errors.length === 0, boneCount: hAnimBones, errors };
}

function buildCutsceneDat(): Uint8Array {
  const lines = [
    "; THEPKG.dat — Act 3 'The Package' Cutscene Camera & Realm Cuts",
    "0.0,-644.5,1115.5,-77.2,-639.0,1121.0,-78.6 ; Phase 1: Zoey's Bedchamber",
    "32.0,-560.0,1186.0,-76.5,-560.0,1211.0,-77.8 ; Throne Room assembly",
    "45.0,715.0,1150.0,225.0,757.5,1190.0,196.0 ; Lightning storm & Toni Earth/Eventide merge",
    "70.0,-480.0,1270.0,-77.4,-480.0,1286.0,-78.5 ; Phase 2: Dining Hall",
    "95.0,-404.2,1355.0,-77.6,-398.5,1362.0,-78.4 ; Meran's Bedroom",
    "117.0,-324.5,1433.5,-77.8,-319.0,1442.0,-78.6 ; Busted King of the Frosties",
    "150.25,-560.0,1196.0,-76.8,-560.0,1213.0,-77.5 ; Phase 3: Throne Room rupture",
    "289.5,-400.0,1356.0,-77.5,-400.0,1362.0,-78.0 ; Phase 4: Meran exit & decay montage",
    "335.0,705.0,1160.0,228.0,757.5,1190.0,192.0 ; Descending Castle spires toward Asylum",
  ];
  return enc.encode(lines.join("\n") + "\n");
}

function buildCutsceneIfpHeader(): Uint8Array {
  // Minimal ANPK container header for THEPKG.ifp staging
  const infoPayload = concat([u32(0), enc.encode("THEPKG\0\0")]);
  const infoChunk = concat([enc.encode("INFO"), u32(infoPayload.length), infoPayload]);
  return concat([enc.encode("ANPK"), u32(infoChunk.length), infoChunk]);
}

export async function buildCutsceneRigAssets(opts: {
  writeFiles?: boolean;
  repoDir?: string;
} = {}): Promise<BuiltAsset[]> {
  const assets: BuiltAsset[] = CUTSCENE_ACTORS.map((actor) => ({
    filename: `${actor.name}.dff`,
    bytes: buildSkinnedActorDff(actor),
  }));
  assets.push({ filename: "THEPKG.dat", bytes: buildCutsceneDat() });
  assets.push({ filename: "THEPKG.ifp", bytes: buildCutsceneIfpHeader() });

  if (opts.writeFiles) {
    const repoDir = opts.repoDir ?? Deno.cwd();
    const outDir = join(repoDir, "data", "anim", "cuts_act3");
    await ensureDir(outDir);
    for (const asset of assets) {
      await Deno.writeFile(join(outDir, asset.filename), asset.bytes);
    }
  }
  return assets;
}

if (import.meta.main) {
  const built = await buildCutsceneRigAssets({ writeFiles: true, repoDir: Deno.cwd() });
  console.log(`Built ${built.length} Act 3 HAnim cutscene rigs & track assets.`);
}
