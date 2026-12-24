/**
 * build-skeleton-peds.ts
 *
 * Generates a GTA III RwFrame-rigged walking skeleton pedestrian model
 * (taxi_d.dff + taxi_d.txd) in data/models/gta3.img/:
 *  - Clean white bone, no rotting flesh, no clothing
 *  - Skull with dark eye sockets, nasal cavity, and toothy jaw
 *  - Segmented spine, open ribcage bars, pelvic girdle, and slender limb bones
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";
import { concat, enc, f32s, RW_VER, rwChunk, u32 } from "./ns/core.ts";

export const SKELETON_PEDS = ["taxi_d"] as const;

interface PedFrameDef {
  name: string;
  parent: number;
  pos: [number, number, number];
  rot: [number, number, number, number, number, number, number, number, number];
}

const PED_FRAMES: PedFrameDef[] = [
  { name: "player", parent: -1, pos: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
  { name: "Swaist", parent: 0, pos: [0, 0.034, -0.001], rot: [0, -0.01, 1, 0, 1, 0.01, -1, 0, 0] },
  { name: "Smid", parent: 1, pos: [0.103, -0.029, 0], rot: [1, 0.01, 0, -0.01, 1, 0, 0, 0, 1] },
  { name: "Supperlegl", parent: 1, pos: [-0.001, 0, 0.098], rot: [-1, -0.07, 0.02, -0.07, 1, 0.05, -0.03, 0.05, -1] },
  { name: "Supperlegr", parent: 1, pos: [0, 0, -0.109], rot: [-1, -0.07, -0.05, -0.06, 1, -0.05, 0.05, -0.05, -1] },
  { name: "Slowerlegr", parent: 4, pos: [0.475, 0, 0], rot: [0.99, -0.13, 0, 0.13, 0.99, 0, 0, 0, 1] },
  { name: "Sfootr", parent: 5, pos: [0.417, 0, 0], rot: [0.98, 0.20, -0.05, -0.20, 0.98, 0.01, 0.05, 0, 1] },
  { name: "Slowerlegl", parent: 3, pos: [0.475, 0, -0.007], rot: [0.99, -0.13, 0, 0.13, 0.99, 0, 0, 0, 1] },
  { name: "Sfootl", parent: 7, pos: [0.417, 0, -0.006], rot: [0.98, 0.20, 0.04, -0.19, 0.98, -0.01, -0.04, 0, 1] },
  { name: "Storso", parent: 2, pos: [0.184, 0, 0], rot: [1, 0.04, 0, -0.04, 1, 0, 0, 0, 1] },
  { name: "Supperarml", parent: 9, pos: [0.120, -0.021, 0.168], rot: [-0.96, -0.16, 0.24, 0.24, -0.90, 0.36, 0.16, 0.41, 0.90] },
  { name: "Supperarmr", parent: 9, pos: [0.125, -0.017, -0.181], rot: [-0.99, -0.13, -0.08, 0.15, -0.91, -0.40, -0.02, -0.40, 0.91] },
  { name: "Shead", parent: 9, pos: [0.243, 0.057, -0.004], rot: [0.97, 0.24, 0, -0.24, 0.97, 0, 0, 0, 1] },
  { name: "Slowerarmr", parent: 11, pos: [0.239, 0.013, -0.039], rot: [0.84, -0.47, -0.28, 0.44, 0.88, -0.15, 0.32, 0, 0.95] },
  { name: "SRhand", parent: 13, pos: [0.266, -0.011, -0.008], rot: [0.91, -0.12, 0.39, -0.41, -0.31, 0.86, 0.02, -0.94, -0.33] },
  { name: "Slowerarml", parent: 10, pos: [0.239, -0.010, 0.016], rot: [0.87, -0.46, 0.16, 0.45, 0.89, 0.08, -0.18, 0, 0.98] },
  { name: "SLhand", parent: 15, pos: [0.263, -0.039, 0.008], rot: [0.93, -0.27, -0.26, -0.37, -0.55, -0.75, 0.06, 0.79, -0.61] },
];

const ATOMIC_FRAME_ORDER = [16, 15, 10, 14, 13, 11, 12, 9, 2, 8, 7, 3, 6, 5, 4, 1];

// UV atlas regions in 128x128 texture:
//   [0.02..0.48, 0.02..0.48] = Skull face (dark eye sockets, nasal cavity, toothy grin)
//   [0.52..0.98, 0.02..0.48] = Clean white bone
//   [0.02..0.48, 0.52..0.98] = Bone joint / shadowed ivory
type UvRegion = "skull" | "bone" | "joint";

function uvRect(region: UvRegion): [number, number, number, number] {
  switch (region) {
    case "skull":
      return [0.02, 0.02, 0.48, 0.48];
    case "bone":
      return [0.52, 0.02, 0.98, 0.48];
    case "joint":
      return [0.02, 0.52, 0.48, 0.98];
  }
}

export function createSkeletonTextureRgba(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  let s = 0x534b454c;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s >>> 8) / 16777216;
  };
  const setPx = (x: number, y: number, r: number, g: number, b: number) => {
    const idx = (y * W + x) * 4;
    rgba[idx] = Math.max(0, Math.min(255, Math.round(r)));
    rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
    rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
    rgba[idx + 3] = 255;
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const grain = (rand() - 0.5) * 6;
      if (x < 64 && y < 64) {
        // Skull front: crisp white bone
        let r = 240 + grain;
        let g = 238 + grain;
        let b = 230 + grain;

        // Hollow eye sockets (left ~21,24, right ~43,24)
        const dL = Math.hypot((x - 21) * 0.95, (y - 24) * 1.15);
        const dR = Math.hypot((x - 43) * 0.95, (y - 24) * 1.15);
        if (dL < 7.2 || dR < 7.2) {
          r = 16; g = 16; b = 18;
        } else if (dL < 9.2 || dR < 9.2) {
          r -= 28; g -= 28; b -= 26;
        }

        // Inverted-V nasal cavity (~32, 34)
        if (y >= 31 && y <= 38 && Math.abs(x - 32) <= (y - 30) * 0.55) {
          r = 20; g = 20; b = 22;
        }

        // Cheekbone contour lines
        if (y >= 36 && y <= 40 && (Math.abs(x - 16) < 4 || Math.abs(x - 48) < 4)) {
          r -= 20; g -= 20; b -= 20;
        }

        // Jaw & teeth (y = 43..52, x = 16..48)
        if (x >= 16 && x <= 48 && y >= 43 && y <= 52) {
          const isGap = Math.abs(y - 47.5) < 0.9 || (x % 5 === 0);
          if (isGap) {
            r = 26; g = 26; b = 28;
          } else {
            r = 248; g = 247; b = 240;
          }
        }
        setPx(x, y, r, g, b);
      } else if (x >= 64 && y < 64) {
        // Clean white bone
        setPx(x, y, 240 + grain, 238 + grain, 230 + grain);
      } else {
        // Slightly shaded bone joint / inner shadow
        setPx(x, y, 212 + grain, 209 + grain, 200 + grain);
      }
    }
  }
  return rgba;
}

interface MeshBuilder {
  verts: [number, number, number][];
  uvs: [number, number][];
  tris: [number, number, number][];
  addBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    region: UvRegion,
    frontFaceRegion?: UvRegion,
  ): void;
}

function createMeshBuilder(): MeshBuilder {
  const verts: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const tris: [number, number, number][] = [];

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    region: UvRegion,
    rotateUvs = false,
  ) => {
    const [u0, v0, u1, v1] = uvRect(region);
    const base = verts.length;
    verts.push(p0, p1, p2, p3);
    if (rotateUvs) {
      uvs.push([u0, v1], [u0, v0], [u1, v0], [u1, v1]);
    } else {
      uvs.push([u0, v0], [u1, v0], [u1, v1], [u0, v1]);
    }
    tris.push([base, base + 1, base + 2], [base, base + 2, base + 3]);
  };

  return {
    verts,
    uvs,
    tris,
    addBox(cx, cy, cz, hx, hy, hz, region, frontFaceRegion) {
      const x0 = cx - hx, x1 = cx + hx;
      const y0 = cy - hy, y1 = cy + hy;
      const z0 = cz - hz, z1 = cz + hz;
      pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], frontFaceRegion ?? region, true);
      pushQuad([x1, y0, z1], [x0, y0, z1], [x0, y0, z0], [x1, y0, z0], region);
      pushQuad([x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], region);
      pushQuad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], region);
      pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], region);
      pushQuad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], region);
    },
  };
}

function buildSkeletonGeometry(frameIdx: number): MeshBuilder {
  const m = createMeshBuilder();
  switch (frameIdx) {
    case 1: // Swaist (pelvis: sacrum + left/right iliac wings)
      m.addBox(0.02, -0.01, 0.0, 0.055, 0.045, 0.04, "joint");
      m.addBox(0.02, 0.01, 0.085, 0.06, 0.055, 0.032, "bone");
      m.addBox(0.02, 0.01, -0.085, 0.06, 0.055, 0.032, "bone");
      break;
    case 2: // Smid (lumbar vertebrae)
      m.addBox(0.03, -0.02, 0.0, 0.024, 0.026, 0.026, "bone");
      m.addBox(0.09, -0.02, 0.0, 0.024, 0.026, 0.026, "joint");
      m.addBox(0.15, -0.02, 0.0, 0.024, 0.026, 0.026, "bone");
      break;
    case 9: // Storso (spine + sternum + open ribcage bars + collarbones)
      // Thoracic spine
      m.addBox(0.11, -0.055, 0.0, 0.12, 0.024, 0.026, "joint");
      // Sternum
      m.addBox(0.12, 0.065, 0.0, 0.09, 0.018, 0.022, "bone");
      // 4 pairs of open ribs
      for (const rx of [0.04, 0.09, 0.14, 0.19]) {
        m.addBox(rx, 0.005, 0.105, 0.014, 0.065, 0.018, "bone");
        m.addBox(rx, 0.005, -0.105, 0.014, 0.065, 0.018, "bone");
        // Front rib arches
        m.addBox(rx, 0.062, 0.055, 0.014, 0.016, 0.048, "bone");
        m.addBox(rx, 0.062, -0.055, 0.014, 0.016, 0.048, "bone");
      }
      // Clavicles
      m.addBox(0.22, 0.03, 0.09, 0.016, 0.02, 0.085, "bone");
      m.addBox(0.22, 0.03, -0.09, 0.016, 0.02, 0.085, "bone");
      // Cervical neck spine
      m.addBox(0.24, -0.01, 0.0, 0.04, 0.02, 0.02, "joint");
      break;
    case 12: // Shead (skull cranium + jaw)
      m.addBox(0.105, 0.0, 0.0, 0.085, 0.09, 0.075, "bone", "skull");
      m.addBox(0.025, 0.025, 0.0, 0.03, 0.062, 0.055, "bone");
      break;
    case 10: // Supperarml (humerus + shoulder joint)
    case 11: // Supperarmr
      m.addBox(0.015, 0.0, 0.0, 0.03, 0.03, 0.03, "joint");
      m.addBox(0.12, 0.0, 0.0, 0.11, 0.02, 0.02, "bone");
      break;
    case 13: // Slowerarmr (radius + ulna paired forearm bones)
    case 15: // Slowerarml
      m.addBox(0.13, 0.014, 0.0, 0.13, 0.013, 0.013, "bone");
      m.addBox(0.13, -0.014, 0.0, 0.13, 0.013, 0.013, "bone");
      break;
    case 14: // SRhand (skeletal hand & finger bones)
    case 16: // SLhand
      m.addBox(0.045, 0.0, 0.0, 0.048, 0.024, 0.012, "bone");
      break;
    case 3: // Supperlegl (femur + hip ball joint)
    case 4: // Supperlegr
      m.addBox(0.02, 0.0, 0.0, 0.032, 0.032, 0.032, "joint");
      m.addBox(0.23, 0.0, 0.0, 0.22, 0.024, 0.024, "bone");
      break;
    case 5: // Slowerlegr (tibia + fibula + knee joint)
    case 7: // Slowerlegl
      m.addBox(0.015, 0.0, 0.0, 0.028, 0.028, 0.028, "joint");
      m.addBox(0.20, 0.008, 0.0, 0.20, 0.018, 0.018, "bone");
      m.addBox(0.20, -0.012, 0.012, 0.19, 0.01, 0.01, "bone");
      break;
    case 6: // Sfootr (skeletal foot)
    case 8: // Sfootl
      m.addBox(0.025, 0.045, 0.0, 0.02, 0.085, 0.03, "bone");
      break;
    default:
      m.addBox(0.0, 0.0, 0.0, 0.02, 0.02, 0.02, "bone");
      break;
  }
  return m;
}

function buildMaterialChunk(texName: string): Uint8Array {
  const matStruct = concat([
    u32(0),
    u32(0xffffffff),
    u32(0),
    u32(1),
    f32s([1.0, 1.0, 1.0]),
  ]);
  const texStruct = u32(0x1102);
  const nameBytes = concat([enc.encode(texName), new Uint8Array([0])]);
  const padLen = (4 - (nameBytes.length % 4)) % 4;
  const paddedName = concat([nameBytes, new Uint8Array(padLen)]);
  const emptyStr = new Uint8Array([0, 0, 0, 0]);
  const texChunk = rwChunk(
    0x06,
    concat([
      rwChunk(0x01, texStruct),
      rwChunk(0x02, paddedName),
      rwChunk(0x02, emptyStr),
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
  return rwChunk(
    0x07,
    concat([
      rwChunk(0x01, matStruct),
      texChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

function buildGeometryChunk(mesh: MeshBuilder, texName: string): Uint8Array {
  const nV = mesh.verts.length;
  const nT = mesh.tris.length;
  const geomStruct = new Uint8Array(28 + nV * 4 + nV * 8 + nT * 8 + 24 + nV * 12);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, 0x0001002c, true);
  gdv.setUint32(4, nT, true);
  gdv.setUint32(8, nV, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nV; i++) {
    gdv.setUint32(q, 0xffffffff, true);
    q += 4;
  }
  for (let i = 0; i < nV; i++) {
    gdv.setFloat32(q, mesh.uvs[i][0], true);
    gdv.setFloat32(q + 4, mesh.uvs[i][1], true);
    q += 8;
  }
  for (const [a, b, c] of mesh.tris) {
    gdv.setUint16(q, b, true);
    gdv.setUint16(q + 2, a, true);
    gdv.setUint16(q + 4, 0, true);
    gdv.setUint16(q + 6, c, true);
    q += 8;
  }
  gdv.setFloat32(q, 0, true);
  gdv.setFloat32(q + 4, 0, true);
  gdv.setFloat32(q + 8, 0, true);
  gdv.setFloat32(q + 12, 0.35, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (const [x, y, z] of mesh.verts) {
    gdv.setFloat32(q, x, true);
    gdv.setFloat32(q + 4, y, true);
    gdv.setFloat32(q + 8, z, true);
    q += 12;
  }

  const matListStruct = new Uint8Array(8);
  new DataView(matListStruct.buffer).setUint32(0, 1, true);
  new DataView(matListStruct.buffer).setInt32(4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, matListStruct), buildMaterialChunk(texName)]),
  );

  const binMeshBytes = new Uint8Array(12 + 8 + nT * 3 * 4);
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, 1, true);
  bdv.setUint32(8, nT * 3, true);
  bdv.setUint32(12, nT * 3, true);
  bdv.setUint32(16, 0, true);
  let bo = 20;
  for (const [a, b, c] of mesh.tris) {
    bdv.setUint32(bo, a, true);
    bdv.setUint32(bo + 4, b, true);
    bdv.setUint32(bo + 8, c, true);
    bo += 12;
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );
  return rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]),
  );
}

export function buildSkeletonPedDff(texName = "taxi_d"): Uint8Array {
  const frameStructParts: Uint8Array[] = [u32(PED_FRAMES.length)];
  for (const f of PED_FRAMES) {
    frameStructParts.push(
      f32s([...f.rot, f.pos[0], f.pos[1], f.pos[2]]),
      u32(f.parent >>> 0),
      u32(0),
    );
  }
  const frameExts = PED_FRAMES.map((f) =>
    rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode(f.name))),
  );
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, concat(frameStructParts)), ...frameExts]),
  );

  const geoms: Uint8Array[] = [];
  const atomics: Uint8Array[] = [];
  for (let i = 0; i < ATOMIC_FRAME_ORDER.length; i++) {
    const frameIdx = ATOMIC_FRAME_ORDER[i];
    geoms.push(buildGeometryChunk(buildSkeletonGeometry(frameIdx), texName));
    const atomicStruct = concat([u32(frameIdx), u32(i), u32(5), u32(0)]);
    const atomicExt = rwChunk(0x03, rwChunk(0x120, u32(0)));
    atomics.push(rwChunk(0x14, concat([rwChunk(0x01, atomicStruct), atomicExt])));
  }

  const geomListChunk = rwChunk(
    0x1a,
    concat([rwChunk(0x01, u32(geoms.length)), ...geoms]),
  );

  void RW_VER;
  return rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(atomics.length)),
      frameListChunk,
      geomListChunk,
      ...atomics,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

export async function buildSkeletonPedAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await ensureDir(imgDir);

  for (const name of SKELETON_PEDS) {
    const txd = buildRw33Txd([
      { name, width: 128, height: 128, rgba: createSkeletonTextureRgba() },
    ]);
    await Deno.writeFile(join(imgDir, `${name}.txd`), txd);
    await Deno.writeFile(join(imgDir, `${name}.dff`), buildSkeletonPedDff(name));
  }
}

if (import.meta.main) {
  await buildSkeletonPedAssets(Deno.cwd());
  console.log(`Built skeleton ped model(s): ${SKELETON_PEDS.join(", ")}`);
}
