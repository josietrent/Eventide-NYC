/**
 * build-savecd-assets.ts
 *
 * Generates the custom rotating CD save-pickup model:
 *  - data/models/gta3.img/savecd.txd  (128x128 BGRA32 iridescent CD texture w/ alpha cutout)
 *  - data/models/gta3.img/savecd.dff  (double-sided vertical quad, 0.85m x 0.85m)
 *  - data/maps/generic.IDE            (registers ID 3264: savecd)
 */

import { join } from "https://deno.land/std@0.224.0/path/mod.ts";

export const SAVECD_MODEL_ID = 3264;
const RW_VERSION_GTA3 = 0x0800ffff;

function rwChunk(type: number, payload: Uint8Array, version = RW_VERSION_GTA3): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, type, true);
  dv.setUint32(4, payload.length, true);
  dv.setUint32(8, version, true);
  out.set(payload, 12);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function str32(s: string): Uint8Array {
  const b = new Uint8Array(32);
  const enc = new TextEncoder().encode(s);
  b.set(enc.subarray(0, 31));
  return b;
}

function buildSaveCdPixels(size = 128): Uint8Array {
  const px = new Uint8Array(size * size * 4); // BGRA
  const cx = (size - 1) * 0.5;
  const cy = (size - 1) * 0.5;
  const outerR = size * 0.46;
  const innerHubR = size * 0.145;
  const holeR = size * 0.085;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const off = (y * size + x) * 4;

      if (r > outerR || r < holeR) {
        px[off] = 0;
        px[off + 1] = 0;
        px[off + 2] = 0;
        px[off + 3] = 0;
        continue;
      }

      // Edge anti-aliasing
      let alpha = 255;
      if (r > outerR - 1.5) alpha = Math.max(0, Math.round(255 * (outerR - r) / 1.5));
      if (r < holeR + 1.5) alpha = Math.min(alpha, Math.max(0, Math.round(255 * (r - holeR) / 1.5)));

      if (r < innerHubR) {
        // Clear/silver inner clamping ring
        px[off] = 210;
        px[off + 1] = 205;
        px[off + 2] = 195;
        px[off + 3] = alpha;
        continue;
      }

      // Iridescent silver-cyan-magenta compact disc sheen
      const angle = Math.atan2(dy, dx);
      const sheen = 0.5 + 0.5 * Math.sin(angle * 2.0 + 0.6);
      const trackRing = 0.92 + 0.08 * Math.sin(r * 0.9);
      const rim = (r > outerR - 3.0 || r < innerHubR + 2.0) ? 0.78 : 1.0;

      const rCol = Math.min(255, Math.round((175 + 65 * sheen) * trackRing * rim));
      const gCol = Math.min(255, Math.round((205 + 45 * Math.cos(angle * 2.0)) * trackRing * rim));
      const bCol = Math.min(255, Math.round((225 + 30 * (1.0 - sheen)) * trackRing * rim));

      px[off] = bCol;
      px[off + 1] = gCol;
      px[off + 2] = rCol;
      px[off + 3] = alpha;
    }
  }
  return px;
}

function buildSaveCdTxd(texName = "savecd"): Uint8Array {
  const size = 128;
  const pixels = buildSaveCdPixels(size);

  const texStruct = new Uint8Array(88 + 4 + pixels.length);
  const dv = new DataView(texStruct.buffer);
  dv.setUint32(0, 8, true); // platformId = D3D8
  dv.setUint32(4, 0x1102, true); // filter=LINEAR, uAddressing=WRAP, vAddressing=WRAP
  texStruct.set(str32(texName), 8);
  texStruct.set(new Uint8Array(32), 40);
  dv.setUint32(72, 0x00000500, true); // RASTER_8888
  dv.setUint32(76, 1, true);          // hasAlpha = 1
  dv.setUint16(80, size, true);
  dv.setUint16(82, size, true);
  texStruct[84] = 32;
  texStruct[85] = 1;
  texStruct[86] = 4;
  texStruct[87] = 0;
  dv.setUint32(88, pixels.length, true);
  texStruct.set(pixels, 92);

  const texNative = rwChunk(0x15, concat([rwChunk(0x01, texStruct), rwChunk(0x03, new Uint8Array(0))]));
  const dictStruct = new Uint8Array(4);
  new DataView(dictStruct.buffer).setUint32(0, 1, true);
  return rwChunk(0x16, concat([rwChunk(0x01, dictStruct), texNative, rwChunk(0x03, new Uint8Array(0))]));
}

function buildMaterialChunk(texName: string): Uint8Array {
  const matStruct = new Uint8Array(28);
  const mdv = new DataView(matStruct.buffer);
  mdv.setUint32(4, 0xffffffff, true);
  mdv.setUint32(12, 1, true);
  mdv.setFloat32(16, 1.0, true);
  mdv.setFloat32(20, 1.0, true);
  mdv.setFloat32(24, 1.0, true);

  const texHeader = new Uint8Array(4);
  new DataView(texHeader.buffer).setUint32(0, 0x00001102, true);
  const nameRaw = new TextEncoder().encode(texName + "\0");
  const padLen = (4 - (nameRaw.length % 4)) % 4;
  const paddedName = concat([nameRaw, new Uint8Array(padLen)]);
  const emptyStr = new Uint8Array([0, 0, 0, 0]);
  const texChunk = rwChunk(
    0x06,
    concat([
      rwChunk(0x01, texHeader),
      rwChunk(0x02, paddedName),
      rwChunk(0x02, emptyStr),
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
  return rwChunk(0x07, concat([rwChunk(0x01, matStruct), texChunk, rwChunk(0x03, new Uint8Array(0))]));
}

function buildSaveCdDff(texName = "savecd"): Uint8Array {
  const r = 0.42;
  const verts: [number, number, number][] = [
    [-r, 0.0, r],
    [r, 0.0, r],
    [r, 0.0, -r],
    [-r, 0.0, -r],
  ];
  const uvs: [number, number][] = [
    [0.0, 0.0],
    [1.0, 0.0],
    [1.0, 1.0],
    [0.0, 1.0],
  ];
  const tris = [
    { a: 0, b: 3, c: 2, mat: 0 },
    { a: 0, b: 2, c: 1, mat: 0 },
    { a: 0, b: 2, c: 3, mat: 0 },
    { a: 0, b: 1, c: 2, mat: 0 },
  ];

  const nVert = verts.length;
  const nTri = tris.length;
  const geomStruct = new Uint8Array(28 + nVert * 4 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, 0x0001002c, true);
  gdv.setUint32(4, nTri, true);
  gdv.setUint32(8, nVert, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nVert; i++) {
    gdv.setUint32(q, 0xffffffff, true);
    q += 4;
  }
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, uvs[i][0], true);
    gdv.setFloat32(q + 4, uvs[i][1], true);
    q += 8;
  }
  for (const t of tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }
  gdv.setFloat32(q + 12, Math.hypot(r, r), true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, verts[i][0], true);
    gdv.setFloat32(q + 4, verts[i][1], true);
    gdv.setFloat32(q + 8, verts[i][2], true);
    q += 12;
  }

  const indices = [
    tris[0].a, tris[0].b, tris[0].c,
    tris[1].a, tris[1].b, tris[1].c,
    tris[2].a, tris[2].b, tris[2].c,
    tris[3].a, tris[3].b, tris[3].c,
  ];
  const binMeshBytes = new Uint8Array(12 + 8 + indices.length * 4);
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true); // flags: triList
  bdv.setUint32(4, 1, true); // numMeshes
  bdv.setUint32(8, indices.length, true); // totalIndices
  bdv.setUint32(12, indices.length, true); // mesh[0].numIndices
  bdv.setUint32(16, 0, true); // mesh[0].matIndex
  for (let i = 0; i < indices.length; i++) {
    bdv.setUint32(20 + i * 4, indices[i], true);
  }
  const u32Zero = new Uint8Array(4);
  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32Zero)]),
  );

  const matListStruct = new Uint8Array(8);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 1, true);
  mldv.setInt32(4, -1, true);
  const matListChunk = rwChunk(0x08, concat([rwChunk(0x01, matListStruct), buildMaterialChunk(texName)]));
  const geomChunk = rwChunk(0x0f, concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]));
  const geomListChunk = rwChunk(0x1a, concat([rwChunk(0x01, new Uint8Array(new Uint32Array([1]).buffer)), geomChunk]));

  const flStruct = new Uint8Array(4 + 56);
  const fdv = new DataView(flStruct.buffer);
  fdv.setUint32(0, 1, true);
  fdv.setFloat32(4, 1.0, true);
  fdv.setFloat32(20, 1.0, true);
  fdv.setFloat32(36, 1.0, true);
  fdv.setInt32(52, -1, true);
  const frameNameRaw = new TextEncoder().encode("savecd\0");
  const framePadLen = (4 - (frameNameRaw.length % 4)) % 4;
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, concat([frameNameRaw, new Uint8Array(framePadLen)])));
  const frameListChunk = rwChunk(0x0e, concat([rwChunk(0x01, flStruct), frameExt]));

  const atomicStruct = new Uint8Array(16);
  const adv = new DataView(atomicStruct.buffer);
  adv.setUint32(0, 0, true);
  adv.setUint32(4, 0, true);
  adv.setUint32(8, 5, true);
  adv.setUint32(12, 0, true);
  const atomicExt = rwChunk(0x03, rwChunk(0x120, u32Zero));
  const atomicChunk = rwChunk(0x14, concat([rwChunk(0x01, atomicStruct), atomicExt]));

  const clumpStruct = new Uint8Array(4);
  new DataView(clumpStruct.buffer).setUint32(0, 1, true);
  return rwChunk(0x10, concat([rwChunk(0x01, clumpStruct), frameListChunk, geomListChunk, atomicChunk, rwChunk(0x03, new Uint8Array(0))]));
}

function buildSaveCdColEntry(modelName = "savecd", modelId = SAVECD_MODEL_ID): Uint8Array {
  const bodySize = 24 + 40 + 4 + 4 + 4 + 4 + 4; // 84 bytes (bounds only, no solid geometry)
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);
  const enc = new TextEncoder();
  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  // TBounds matching savecd.dff (0.85m x 0.85m vertical quad, r = 0.425m)
  const r = 0.425;
  dv.setFloat32(32, Math.hypot(r, r), true);
  dv.setFloat32(36, 0.0, true);
  dv.setFloat32(40, 0.0, true);
  dv.setFloat32(44, 0.0, true);
  dv.setFloat32(48, -r, true);
  dv.setFloat32(52, -0.02, true);
  dv.setFloat32(56, -r, true);
  dv.setFloat32(60, r, true);
  dv.setFloat32(64, 0.02, true);
  dv.setFloat32(68, r, true);
  return out;
}

async function ensureGenericColEntry(cwd: string) {
  const colPath = join(cwd, "data", "models", "coll", "generic.col");
  const raw = await Deno.readFile(colPath);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const dec = new TextDecoder();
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
    if (name !== "savecd") {
      kept.push(raw.subarray(off, off + total));
    }
    off += total;
  }
  kept.push(buildSaveCdColEntry("savecd", SAVECD_MODEL_ID));
  await Deno.writeFile(colPath, concat(kept));
}

export async function buildSaveCdAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await Deno.mkdir(imgDir, { recursive: true });
  await Deno.writeFile(join(imgDir, "savecd.txd"), buildSaveCdTxd("savecd"));
  await Deno.writeFile(join(imgDir, "savecd.dff"), buildSaveCdDff("savecd"));
  await ensureGenericColEntry(cwd);

  const idePath = join(cwd, "data", "maps", "generic.IDE");
  let ide = await Deno.readTextFile(idePath);
  const entry = `${SAVECD_MODEL_ID}, savecd, savecd, 1, 100, 0`;
  if (!ide.includes("savecd")) {
    ide = ide.replace(
      /(3263, forsalesign_ind,[^\r\n]+\r?\n)/,
      `$1${entry}\r\n`,
    );
    await Deno.writeTextFile(idePath, ide);
  }
}

if (import.meta.main) {
  await buildSaveCdAssets(Deno.cwd());
  console.log("✅ Built savecd.txd, savecd.dff & generic.IDE entry (3264)");
}
