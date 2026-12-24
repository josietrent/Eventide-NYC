/**
 * build-clothes-pickup.ts
 *
 * Generates the custom folded T-shirt / clothes pickup model (ID 3275):
 *  - data/models/gta3.img/clothespick.txd
 *  - data/models/gta3.img/clothespick.dff
 *  - data/maps/generic.IDE (3275, clothespick)
 *  - data/models/coll/generic.col (no-collision pickup entry)
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";
import { concat, dec, enc, f32s, rwChunk, u32 } from "./ns/core.ts";

export const CLOTHES_PICKUP_MODEL_ID = 3275;
export const TONI_PICKUP_MODEL_ID = 3276;

function createClothesPickupRgba(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      // Burgundy-crimson jogging jacket with black collar & center zip (matching female01)
      let r = 132;
      let g = 26;
      let b = 28;
      if (Math.abs(x - 64) < 5) {
        r = 24; g = 24; b = 28;
      } else if (y < 24 && Math.abs(x - 64) < 22) {
        r = 24; g = 24; b = 28;
      } else if (y > 114) {
        r = 32; g = 32; b = 36;
      }
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function createToniPickupRgba(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const isStripe = Math.floor(y / 14) % 2 === 1;
      let r = isStripe ? 104 : 235;
      let g = isStripe ? 196 : 238;
      let b = isStripe ? 74 : 232;
      if (y < 24 && Math.abs(x - 64) < 22) {
        r = 38; g = 42; b = 44;
      }
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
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

export function buildClothesPickupDff(texName = "clothespick"): Uint8Array {
  // Stylized T-shirt pickup silhouette (~0.64m wide with sleeves, ~0.58m tall)
  const verts: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const tris: [number, number, number][] = [];

  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
  ) => {
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    const pushQ = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number],
      p3: [number, number, number],
    ) => {
      const b = verts.length;
      verts.push(p0, p1, p2, p3);
      uvs.push([0, 0], [1, 0], [1, 1], [0, 1]);
      tris.push([b, b + 1, b + 2], [b, b + 2, b + 3]);
    };
    pushQ([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    pushQ([x1, y0, z1], [x0, y0, z1], [x0, y0, z0], [x1, y0, z0]);
    pushQ([x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]);
    pushQ([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]);
    pushQ([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    pushQ([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]);
  };

  addBox(0, 0, 0.0, 0.18, 0.06, 0.26);   // Shirt torso
  addBox(-0.24, 0, 0.16, 0.10, 0.055, 0.09); // Left sleeve
  addBox(0.24, 0, 0.16, 0.10, 0.055, 0.09);  // Right sleeve

  const nV = verts.length;
  const nT = tris.length;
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
  gdv.setFloat32(q + 8, 0, true);
  gdv.setFloat32(q + 12, 0.45, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (const [x, y, z] of verts) {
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
  for (const [a, b, c] of tris) {
    bdv.setUint32(bo, a, true);
    bdv.setUint32(bo + 4, b, true);
    bdv.setUint32(bo + 8, c, true);
    bo += 12;
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );
  const geometryChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]),
  );
  const geomListChunk = rwChunk(0x1a, concat([rwChunk(0x01, u32(1)), geometryChunk]));
  const frameStruct = concat([
    u32(1),
    f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    u32(0xffffffff),
    u32(0),
  ]);
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode(texName)));
  const frameListChunk = rwChunk(0x0e, concat([rwChunk(0x01, frameStruct), frameExt]));
  const atomicStruct = concat([u32(0), u32(0), u32(5), u32(0)]);
  const atomicChunk = rwChunk(
    0x14,
    concat([rwChunk(0x01, atomicStruct), rwChunk(0x03, rwChunk(0x120, u32(0)))]),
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

function buildClothesColEntry(modelName: string, modelId: number): Uint8Array {
  const bodySize = 24 + 40 + 4 + 4 + 4 + 4 + 4;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);
  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);
  dv.setFloat32(32, 0.45, true);
  dv.setFloat32(48, -0.35, true);
  dv.setFloat32(52, -0.1, true);
  dv.setFloat32(56, -0.3, true);
  dv.setFloat32(60, 0.35, true);
  dv.setFloat32(64, 0.1, true);
  dv.setFloat32(68, 0.3, true);
  return out;
}

const PICKUP_MODELS = [
  { id: CLOTHES_PICKUP_MODEL_ID, name: "clothespick" },
  { id: TONI_PICKUP_MODEL_ID, name: "tonipick" },
];

async function ensureGenericIdeAndCol(cwd: string) {
  const idePath = join(cwd, "data", "maps", "generic.IDE");
  const text = await Deno.readTextFile(idePath);
  const lines = text.split(/\r?\n/);
  const objsEnd = lines.findIndex((l) => l.trim() === "end");
  if (objsEnd < 0) throw new Error("Missing 'end' in generic.IDE");
  let insertAt = objsEnd;
  let ideChanged = false;
  for (const m of PICKUP_MODELS) {
    if (!text.includes(`${m.id}, ${m.name}`)) {
      lines.splice(insertAt, 0, `${m.id}, ${m.name}, ${m.name}, 1, 160, 4`);
      insertAt++;
      ideChanged = true;
    }
  }
  if (ideChanged) {
    await Deno.writeTextFile(idePath, lines.join("\r\n"));
  }

  const colPath = join(cwd, "data", "models", "coll", "generic.col");
  const raw = await Deno.readFile(colPath);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const names = new Set(PICKUP_MODELS.map((m) => m.name));
  const kept: Uint8Array[] = [];
  let off = 0;
  while (off + 8 <= raw.length) {
    const fourcc = dec.decode(raw.subarray(off, off + 4));
    const size = dv.getUint32(off + 4, true);
    const total = 8 + size;
    if (fourcc !== "COLL" || off + total > raw.length) break;
    const nameBytes = raw.subarray(off + 8, off + 30);
    const nul = nameBytes.indexOf(0);
    const name = dec.decode(nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes).toLowerCase();
    if (!names.has(name)) {
      kept.push(raw.subarray(off, off + total));
    }
    off += total;
  }
  for (const m of PICKUP_MODELS) {
    kept.push(buildClothesColEntry(m.name, m.id));
  }
  await Deno.writeFile(colPath, concat(kept));
}

export async function buildClothesPickupAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await ensureDir(imgDir);
  const txd = buildRw33Txd([
    { name: "clothespick", width: 128, height: 128, rgba: createClothesPickupRgba() },
  ]);
  await Deno.writeFile(join(imgDir, "clothespick.txd"), txd);
  await Deno.writeFile(join(imgDir, "clothespick.dff"), buildClothesPickupDff("clothespick"));

  const toniTxd = buildRw33Txd([
    { name: "tonipick", width: 128, height: 128, rgba: createToniPickupRgba() },
  ]);
  await Deno.writeFile(join(imgDir, "tonipick.txd"), toniTxd);
  await Deno.writeFile(join(imgDir, "tonipick.dff"), buildClothesPickupDff("tonipick"));
  await ensureGenericIdeAndCol(cwd);
}
