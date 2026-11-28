import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const dec = new TextDecoder();
const enc = new TextEncoder();

function u32(val: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val >>> 0, true);
  return b;
}

function f32s(vals: number[]): Uint8Array {
  const b = new Uint8Array(vals.length * 4);
  const dv = new DataView(b.buffer);
  for (let i = 0; i < vals.length; i++) dv.setFloat32(i * 4, vals[i], true);
  return b;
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

function rwChunk(type: number, payload: Uint8Array, ver = RW_VER): Uint8Array {
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, ver >>> 0, true);
  return concat([hdr, payload]);
}

async function readGta3ImgEntry(
  gta3Dir: string,
  entryName: string,
): Promise<Uint8Array> {
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));
  const dirDv = new DataView(dirBytes.buffer);
  const target = entryName.toLowerCase();
  for (let i = 0; i < dirBytes.length; i += 32) {
    const rawName = dirBytes.subarray(i + 8, i + 32);
    const z = rawName.indexOf(0);
    const name = dec
      .decode(z >= 0 ? rawName.subarray(0, z) : rawName)
      .toLowerCase();
    if (name === target) {
      const off = dirDv.getUint32(i, true) * 2048;
      const size = dirDv.getUint32(i + 4, true) * 2048;
      const imgFile = await Deno.open(join(gta3Dir, "models", "gta3.img"), {
        read: true,
      });
      const buf = new Uint8Array(size);
      await imgFile.seek(off, Deno.SeekMode.Start);
      let readTotal = 0;
      while (readTotal < size) {
        const n = await imgFile.read(buf.subarray(readTotal));
        if (n === null) break;
        readTotal += n;
      }
      imgFile.close();
      return buf;
    }
  }
  throw new Error(`Missing ${entryName} in gta3.dir`);
}

function buildAntennaDff(
  indRadioDff: Uint8Array,
  frameName: string,
): Uint8Array {
  const dv = new DataView(
    indRadioDff.buffer,
    indRadioDff.byteOffset,
    indRadioDff.byteLength,
  );

  // Locate Geometry (0x0F) inside GeometryList (0x1A)
  let p = 12;
  let geomStart = -1;
  let geomEnd = -1;
  while (p + 12 <= indRadioDff.length) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x1a) {
      const gp = p + 12 + 16; // after GeometryList Struct (count)
      geomStart = gp + 12;
      geomEnd = geomStart + dv.getUint32(gp + 4, true);
      break;
    }
    p += 12 + s;
  }
  if (geomStart < 0) throw new Error("Geometry not found in ind_newradio.dff");

  let flags = 0;
  let nTri = 0;
  let nVert = 0;
  const prelit: number[] = [];
  const uvs: [number, number][] = [];
  const tris: { a: number; b: number; c: number; mat: number }[] = [];
  const verts: [number, number, number][] = [];
  const matChunks: Uint8Array[] = [];

  let gp = geomStart;
  while (gp + 12 <= geomEnd) {
    const gt = dv.getUint32(gp, true);
    const gs = dv.getUint32(gp + 4, true);
    const gb = gp + 12;
    const ge = gb + gs;
    if (gt === 0x01) {
      flags = dv.getUint32(gb, true);
      nTri = dv.getUint32(gb + 4, true);
      nVert = dv.getUint32(gb + 8, true);
      let q = gb + 28;
      if (flags & 0x08) {
        for (let i = 0; i < nVert; i++) {
          prelit.push(dv.getUint32(q, true));
          q += 4;
        }
      }
      if (flags & (0x04 | 0x80)) {
        for (let i = 0; i < nVert; i++) {
          uvs.push([dv.getFloat32(q, true), dv.getFloat32(q + 4, true)]);
          q += 8;
        }
      }
      for (let i = 0; i < nTri; i++) {
        tris.push({
          b: dv.getUint16(q, true),
          a: dv.getUint16(q + 2, true),
          mat: dv.getUint16(q + 4, true),
          c: dv.getUint16(q + 6, true),
        });
        q += 8;
      }
      q += 16 + 8; // bounding sphere + hasPos/hasNorm
      for (let i = 0; i < nVert; i++) {
        verts.push([
          dv.getFloat32(q, true),
          dv.getFloat32(q + 4, true),
          dv.getFloat32(q + 8, true),
        ]);
        q += 12;
      }
    } else if (gt === 0x08) {
      let mp = gb + 12 + dv.getUint32(gb + 4, true);
      while (mp + 12 <= ge) {
        const mt = dv.getUint32(mp, true);
        const ms = dv.getUint32(mp + 4, true);
        if (mt === 0x07) {
          matChunks.push(indRadioDff.slice(mp, mp + 12 + ms));
        }
        mp += 12 + ms;
      }
    }
    gp = ge;
  }

  // Extract mat 6 (central mast) near (8.66, 0.34) and mat 10 (lattice pyramid)
  const ox = 8.66;
  const oy = 0.34;
  const oz = 1.71;

  const pickedTris = tris.filter((t) => {
    if (t.mat === 10) return true;
    if (t.mat === 6) {
      return [t.a, t.b, t.c].some((i) => {
        const v = verts[i];
        return v[0] > 3 && v[0] < 14 && v[1] > -5 && v[1] < 6 && v[2] >= 0;
      });
    }
    return false;
  });

  if (pickedTris.length !== 12) {
    throw new Error(`Expected 12 antenna tris, found ${pickedTris.length}`);
  }

  // Remap vertices cleanly preserving exact UVs & prelit vertex colors
  const newVerts: [number, number, number][] = [];
  const newUvs: [number, number][] = [];
  const newPrelit: number[] = [];
  const vertRemap = new Map<number, number>();
  const newTris: { a: number; b: number; c: number; mat: number }[] = [];

  for (const t of pickedTris) {
    const newMat = t.mat === 6 ? 0 : 1;
    const mapIdx = (oldIdx: number) => {
      const existing = vertRemap.get(oldIdx);
      if (existing !== undefined) return existing;
      const v = verts[oldIdx];
      const nx = v[0] - ox;
      const ny = v[1] - oy;
      let nz = v[2] - oz;
      if (nz < 0) nz = 0.0; // Clamp lower end of central mast flush with base Z=0
      const idx = newVerts.length;
      newVerts.push([nx, ny, nz]);
      newUvs.push(uvs[oldIdx]);
      newPrelit.push(prelit[oldIdx]);
      vertRemap.set(oldIdx, idx);
      return idx;
    };
    newTris.push({
      a: mapIdx(t.a),
      b: mapIdx(t.b),
      c: mapIdx(t.c),
      mat: newMat,
    });
  }

  // Build Geometry Struct (0x01)
  const outVertCount = newVerts.length;
  const outTriCount = newTris.length;
  const geomStructSize =
    28 +
    outVertCount * 4 +
    outVertCount * 8 +
    outTriCount * 8 +
    16 +
    8 +
    outVertCount * 12;
  const geomStruct = new Uint8Array(geomStructSize);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, flags, true); // 0x1002c
  gdv.setUint32(4, outTriCount, true);
  gdv.setUint32(8, outVertCount, true);
  gdv.setUint32(12, 1, true); // numMorphTargets
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);
  let q = 28;
  for (let i = 0; i < outVertCount; i++) {
    gdv.setUint32(q, newPrelit[i], true);
    q += 4;
  }
  for (let i = 0; i < outVertCount; i++) {
    gdv.setFloat32(q, newUvs[i][0], true);
    gdv.setFloat32(q + 4, newUvs[i][1], true);
    q += 8;
  }
  for (const t of newTris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }
  // Bounding sphere: center=(0,0,20), radius=20.44505
  gdv.setFloat32(q, 0.0, true);
  gdv.setFloat32(q + 4, 0.0, true);
  gdv.setFloat32(q + 8, 20.0, true);
  gdv.setFloat32(q + 12, Math.hypot(3, 3, 20), true);
  gdv.setUint32(q + 16, 1, true); // hasPositions
  gdv.setUint32(q + 20, 0, true); // hasNormals
  q += 24;
  for (let i = 0; i < outVertCount; i++) {
    gdv.setFloat32(q, newVerts[i][0], true);
    gdv.setFloat32(q + 4, newVerts[i][1], true);
    gdv.setFloat32(q + 8, newVerts[i][2], true);
    q += 12;
  }

  // MaterialList (0x08): mat 6 & mat 10
  const matListStruct = new Uint8Array(12);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 2, true);
  mldv.setInt32(4, -1, true);
  mldv.setInt32(8, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, matListStruct), matChunks[6], matChunks[10]]),
  );

  // BinMeshPLG (0x50e)
  const mat0Indices: number[] = [];
  const mat1Indices: number[] = [];
  for (const t of newTris) {
    const arr = t.mat === 0 ? mat0Indices : mat1Indices;
    arr.push(t.a, t.b, t.c);
  }
  const binMeshBytes = new Uint8Array(
    12 + (8 + mat0Indices.length * 4) + (8 + mat1Indices.length * 4),
  );
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true); // tri list
  bdv.setUint32(4, 2, true); // numSplits
  bdv.setUint32(8, mat0Indices.length + mat1Indices.length, true);
  let bo = 12;
  for (const [matIdx, indices] of [
    [0, mat0Indices],
    [1, mat1Indices],
  ] as const) {
    bdv.setUint32(bo, indices.length, true);
    bdv.setUint32(bo + 4, matIdx, true);
    bo += 8;
    for (const idx of indices) {
      bdv.setUint32(bo, idx, true);
      bo += 4;
    }
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );

  const geometryChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]),
  );

  const geomListChunk = rwChunk(
    0x1a,
    concat([rwChunk(0x01, u32(1)), geometryChunk]),
  );

  // FrameList (0x0E)
  const frameStruct = concat([
    u32(1),
    f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    u32(0xffffffff),
    u32(0),
  ]);
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode(frameName)));
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, frameStruct), frameExt]),
  );

  // Atomic (0x14)
  const atomicStruct = concat([u32(0), u32(0), u32(5), u32(0)]);
  const atomicExt = rwChunk(0x03, rwChunk(0x120, u32(0)));
  const atomicChunk = rwChunk(
    0x14,
    concat([rwChunk(0x01, atomicStruct), atomicExt]),
  );

  // Clump (0x10)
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

function buildAntennaTxd(indRadioTxd: Uint8Array): Uint8Array {
  const dv = new DataView(
    indRadioTxd.buffer,
    indRadioTxd.byteOffset,
    indRadioTxd.byteLength,
  );
  const needed = new Set(["alumox64c", "alumox64b"]);
  const chunks: Uint8Array[] = [];

  let p = 12;
  p += 12 + dv.getUint32(p + 4, true); // skip TexDict Struct
  while (p + 12 <= indRadioTxd.length) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      const structOff = p + 24;
      const n1 = dec
        .decode(indRadioTxd.subarray(structOff + 8, structOff + 40))
        .replace(/\0.*/, "")
        .toLowerCase();
      if (needed.has(n1)) {
        chunks.push(indRadioTxd.slice(p, p + 12 + s));
      }
    }
    p += 12 + s;
  }
  if (chunks.length !== 2) {
    throw new Error(`Expected 2 TXD textures, got ${chunks.length}`);
  }

  const hdrStruct = new Uint8Array(4);
  new DataView(hdrStruct.buffer).setUint16(0, 2, true);
  return rwChunk(
    0x16,
    concat([
      rwChunk(0x01, hdrStruct),
      ...chunks,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

function writeAntennaColBounds(
  out: Uint8Array,
  dv: DataView,
  modelName: string,
  modelId: number,
  bodySize: number,
): void {
  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  // TBounds: radius, center(3f), min(3f), max(3f)
  dv.setFloat32(32, Math.hypot(3, 3, 20), true);
  dv.setFloat32(36, 0.0, true);
  dv.setFloat32(40, 0.0, true);
  dv.setFloat32(44, 20.0, true);
  dv.setFloat32(48, -3.0, true);
  dv.setFloat32(52, -3.0, true);
  dv.setFloat32(56, 0.0, true);
  dv.setFloat32(60, 3.0, true);
  dv.setFloat32(64, 3.0, true);
  dv.setFloat32(68, 40.0, true);
}

function buildAntennaColEntry(modelName: string, modelId: number): Uint8Array {
  // COL v1 entry:
  // 22B name + 2B modelId + 40B bounds + 4B nSpheres + 4B unknown + 4B nBoxes + 28B*1 + 4B nVerts + 12B*5 + 4B nFaces + 16B*4
  const nBoxes = 1;
  const nVerts = 5;
  const nFaces = 4;
  const bodySize =
    24 + 40 + 4 + 4 + 4 + nBoxes * 28 + 4 + nVerts * 12 + 4 + nFaces * 16;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);
  writeAntennaColBounds(out, dv, modelName, modelId, bodySize);

  let q = 72;
  dv.setUint32(q, 0, true); // nSpheres
  dv.setUint32(q + 4, 0, true); // unknown
  dv.setUint32(q + 8, nBoxes, true);
  q += 12;

  // Central mast box [-0.25, -0.25, 0]..[0.25, 0.25, 15.36]
  const boxVals = [-0.25, -0.25, 0.0, 0.25, 0.25, 15.36];
  for (let i = 0; i < 6; i++) {
    dv.setFloat32(q + i * 4, boxVals[i], true);
  }
  out[q + 24] = 16; // metal surface
  q += 28;

  // 5 vertices of 40m pyramid
  const verts = [
    [-3.0, -3.0, 0.0],
    [3.0, -3.0, 0.0],
    [3.0, 3.0, 0.0],
    [-3.0, 3.0, 0.0],
    [0.0, 0.0, 40.0],
  ];
  dv.setUint32(q, nVerts, true);
  q += 4;
  for (const [x, y, z] of verts) {
    dv.setFloat32(q, x, true);
    dv.setFloat32(q + 4, y, true);
    dv.setFloat32(q + 8, z, true);
    q += 12;
  }

  // 4 triangle faces
  const faces = [
    [0, 1, 4],
    [1, 2, 4],
    [2, 3, 4],
    [3, 0, 4],
  ];
  dv.setUint32(q, nFaces, true);
  q += 4;
  for (const [a, b, c] of faces) {
    dv.setUint32(q, a, true);
    dv.setUint32(q + 4, b, true);
    dv.setUint32(q + 8, c, true);
    out[q + 12] = 16; // metal surface
    q += 16;
  }
  return out;
}

function buildAntennaLodColEntry(
  modelName: string,
  modelId: number,
): Uint8Array {
  // Bounds-only COL v1 entry (84-byte body, matching vanilla LOD* entries in comntop.col)
  const bodySize = 24 + 40 + 4 + 4 + 4 + 4 + 4;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);
  writeAntennaColBounds(out, dv, modelName, modelId, bodySize);
  return out;
}

function lerpPolylineX(pts: [number, number][], y: number): number {
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [y0, x0] = pts[i];
    const [y1, x1] = pts[i + 1];
    if (y <= y1) {
      const t = (y - y0) / (y1 - y0);
      return x0 + (x1 - x0) * t;
    }
  }
  return pts[pts.length - 1][1];
}

function patchNewUniRoofDff(src: Uint8Array): Uint8Array {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const clumpLen = dv.getUint32(4, true);
  const clumpEnd = 12 + clumpLen;

  const clumpChildren: Uint8Array[] = [];
  let p = 12;
  let patchedGeomList = false;

  while (p + 12 <= clumpEnd) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    const v = dv.getUint32(p + 8, true);
    if (t !== 0x1a) {
      clumpChildren.push(src.subarray(p, p + 12 + s));
      p += 12 + s;
      continue;
    }

    // GeometryList (0x1A)
    const glStart = p + 12;
    const glHdrChunk = src.subarray(glStart, glStart + 16);
    const gStart = glStart + 16;
    const gSize = dv.getUint32(gStart + 4, true);
    const gVer = dv.getUint32(gStart + 8, true);

    let gp = gStart + 12;
    const gEnd = gp + gSize;

    let flags = 0;
    let nTri = 0;
    let nVert = 0;
    let nMorph = 1;
    let morphFloats: [number, number, number] = [1, 1, 1];
    let sphere: [number, number, number, number] = [0, 0, 0, 0];
    let hasPos = 1;
    let hasNorm = 0;
    const prelit: number[] = [];
    const uvs: [number, number][] = [];
    const tris: { v1: number; v2: number; mat: number; v3: number }[] = [];
    const verts: [number, number, number][] = [];

    let matListRaw: Uint8Array | null = null;
    const extOther: Uint8Array[] = [];
    const binSplits: { matIdx: number; indices: number[] }[] = [];

    while (gp + 12 <= gEnd) {
      const gt = dv.getUint32(gp, true);
      const gs = dv.getUint32(gp + 4, true);
      const gb = gp + 12;
      const ge = gb + gs;
      if (gt === 0x01) {
        flags = dv.getUint32(gb, true);
        nTri = dv.getUint32(gb + 4, true);
        nVert = dv.getUint32(gb + 8, true);
        nMorph = dv.getUint32(gb + 12, true);
        morphFloats = [
          dv.getFloat32(gb + 16, true),
          dv.getFloat32(gb + 20, true),
          dv.getFloat32(gb + 24, true),
        ];
        let q = gb + 28;
        if (flags & 0x08) {
          for (let i = 0; i < nVert; i++) {
            prelit.push(dv.getUint32(q, true));
            q += 4;
          }
        }
        if (flags & (0x04 | 0x80)) {
          for (let i = 0; i < nVert; i++) {
            uvs.push([dv.getFloat32(q, true), dv.getFloat32(q + 4, true)]);
            q += 8;
          }
        }
        for (let i = 0; i < nTri; i++) {
          tris.push({
            v2: dv.getUint16(q, true),
            v1: dv.getUint16(q + 2, true),
            mat: dv.getUint16(q + 4, true),
            v3: dv.getUint16(q + 6, true),
          });
          q += 8;
        }
        sphere = [
          dv.getFloat32(q, true),
          dv.getFloat32(q + 4, true),
          dv.getFloat32(q + 8, true),
          dv.getFloat32(q + 12, true),
        ];
        hasPos = dv.getUint32(q + 16, true);
        hasNorm = dv.getUint32(q + 20, true);
        q += 24;
        for (let i = 0; i < nVert; i++) {
          verts.push([
            dv.getFloat32(q, true),
            dv.getFloat32(q + 4, true),
            dv.getFloat32(q + 8, true),
          ]);
          q += 12;
        }
      } else if (gt === 0x08) {
        matListRaw = src.subarray(gp, ge);
      } else if (gt === 0x03) {
        let ep = gb;
        while (ep + 12 <= ge) {
          const et = dv.getUint32(ep, true);
          const es = dv.getUint32(ep + 4, true);
          if (et === 0x50e) {
            const numSplits = dv.getUint32(ep + 16, true);
            let bo = ep + 24;
            for (let sIdx = 0; sIdx < numSplits; sIdx++) {
              const cnt = dv.getUint32(bo, true);
              const matIdx = dv.getUint32(bo + 4, true);
              bo += 8;
              const indices: number[] = [];
              for (let k = 0; k < cnt; k++) {
                indices.push(dv.getUint32(bo, true));
                bo += 4;
              }
              binSplits.push({ matIdx, indices });
            }
          } else {
            extOther.push(src.subarray(ep, ep + 12 + es));
          }
          ep += 12 + es;
        }
      }
      gp = ge;
    }

    if (!matListRaw) throw new Error("MaterialList not found in newuni_gz.dff");
    const ROOF_MAT = 5; // stonhotel_1_128 (matches flat roofs & ledges on newuni_gz)
    const roofSplit = binSplits.find((sp) => sp.matIdx === ROOF_MAT);
    if (!roofSplit) {
      throw new Error(
        `BinMesh split for mat ${ROOF_MAT} missing in newuni_gz.dff`,
      );
    }

    // Top perimeter of newuni_gz outer walls sits at exact local Z = 20.4477 (world Z = 56.024).
    // Match exact West/East perimeter X breakpoints across the Y segments so there are zero edge gaps.
    const ROOF_Z = 20.4477;
    const UV_SCALE = 0.2; // 5m per 128x128 tile
    const PRELIT = 0xff000000; // matches top wall vertices & Z=30.53 skybridge roof

    const westEdge: [number, number][] = [
      [-47.1484, -14.165],
      [-37.8214, -14.168],
      [-6.1574, -14.178],
      [12.8516, -14.165],
    ];
    const eastEdge: [number, number][] = [
      [-47.1484, 14.363],
      [-28.1394, 14.375],
      [3.5236, 14.366],
      [12.8516, 14.363],
    ];
    const yRows = [
      -47.1484, -37.8214, -28.1394, -17.0, -6.1574, 3.5236, 12.8516,
    ];
    const NX = 3;

    const gridIdx: number[][] = [];
    for (let r = 0; r < yRows.length; r++) {
      const y = yRows[r];
      const x0 = lerpPolylineX(westEdge, y);
      const x1 = lerpPolylineX(eastEdge, y);
      const row: number[] = [];
      for (let c = 0; c <= NX; c++) {
        const x = x0 + ((x1 - x0) * c) / NX;
        const idx = verts.length;
        verts.push([x, y, ROOF_Z]);
        uvs.push([(x + 14.165) * UV_SCALE, (y + 47.1484) * UV_SCALE]);
        prelit.push(PRELIT);
        row.push(idx);
      }
      gridIdx.push(row);
    }

    for (let r = 0; r < yRows.length - 1; r++) {
      for (let c = 0; c < NX; c++) {
        const v00 = gridIdx[r][c];
        const v10 = gridIdx[r][c + 1];
        const v01 = gridIdx[r + 1][c];
        const v11 = gridIdx[r + 1][c + 1];
        // Upward-facing (+Z normal): (v2 - v1) x (v3 - v1) -> +Z
        tris.push({ v1: v11, v2: v01, v3: v00, mat: ROOF_MAT });
        tris.push({ v1: v00, v2: v10, v3: v11, mat: ROOF_MAT });
        roofSplit.indices.push(v11, v01, v00, v00, v10, v11);
      }
    }

    // Rebuild Geometry Struct (0x01)
    const outVertCount = verts.length;
    const outTriCount = tris.length;
    const geomStructSize =
      28 +
      outVertCount * 4 +
      outVertCount * 8 +
      outTriCount * 8 +
      16 +
      8 +
      outVertCount * 12;
    const geomStruct = new Uint8Array(geomStructSize);
    const gdv = new DataView(geomStruct.buffer);
    gdv.setUint32(0, flags, true);
    gdv.setUint32(4, outTriCount, true);
    gdv.setUint32(8, outVertCount, true);
    gdv.setUint32(12, nMorph, true);
    gdv.setFloat32(16, morphFloats[0], true);
    gdv.setFloat32(20, morphFloats[1], true);
    gdv.setFloat32(24, morphFloats[2], true);

    let q = 28;
    for (let i = 0; i < outVertCount; i++) {
      gdv.setUint32(q, prelit[i], true);
      q += 4;
    }
    for (let i = 0; i < outVertCount; i++) {
      gdv.setFloat32(q, uvs[i][0], true);
      gdv.setFloat32(q + 4, uvs[i][1], true);
      q += 8;
    }
    for (const tr of tris) {
      gdv.setUint16(q, tr.v2, true);
      gdv.setUint16(q + 2, tr.v1, true);
      gdv.setUint16(q + 4, tr.mat, true);
      gdv.setUint16(q + 6, tr.v3, true);
      q += 8;
    }
    gdv.setFloat32(q, sphere[0], true);
    gdv.setFloat32(q + 4, sphere[1], true);
    gdv.setFloat32(q + 8, sphere[2], true);
    gdv.setFloat32(q + 12, sphere[3], true);
    gdv.setUint32(q + 16, hasPos, true);
    gdv.setUint32(q + 20, hasNorm, true);
    q += 24;
    for (let i = 0; i < outVertCount; i++) {
      gdv.setFloat32(q, verts[i][0], true);
      gdv.setFloat32(q + 4, verts[i][1], true);
      gdv.setFloat32(q + 8, verts[i][2], true);
      q += 12;
    }

    // Rebuild BinMeshPLG (0x50e)
    const totIdx = binSplits.reduce((acc, sp) => acc + sp.indices.length, 0);
    const binSize =
      12 + binSplits.reduce((acc, sp) => acc + 8 + sp.indices.length * 4, 0);
    const binBuf = new Uint8Array(binSize);
    const bdv = new DataView(binBuf.buffer);
    bdv.setUint32(0, 0, true); // tri list
    bdv.setUint32(4, binSplits.length, true);
    bdv.setUint32(8, totIdx, true);
    let bo = 12;
    for (const sp of binSplits) {
      bdv.setUint32(bo, sp.indices.length, true);
      bdv.setUint32(bo + 4, sp.matIdx, true);
      bo += 8;
      for (const idx of sp.indices) {
        bdv.setUint32(bo, idx, true);
        bo += 4;
      }
    }

    const geomExtChunk = rwChunk(
      0x03,
      concat([rwChunk(0x50e, binBuf), ...extOther]),
      gVer,
    );
    const geomChunk = rwChunk(
      0x0f,
      concat([rwChunk(0x01, geomStruct, gVer), matListRaw, geomExtChunk]),
      gVer,
    );
    const geomListChunk = rwChunk(0x1a, concat([glHdrChunk, geomChunk]), v);

    clumpChildren.push(geomListChunk);
    patchedGeomList = true;
    p += 12 + s;
  }

  if (!patchedGeomList) {
    throw new Error("GeometryList not found in newuni_gz.dff");
  }
  return rwChunk(0x10, concat(clumpChildren), dv.getUint32(8, true));
}

const repoDir = Deno.cwd();
const envText = await Deno.readTextFile(join(repoDir, ".env"));
const gta3Match = envText.match(/^GTA3=(.+)$/m);
if (!gta3Match) throw new Error("GTA3 missing from .env");
const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

const indRadioDff = await readGta3ImgEntry(gta3Dir, "ind_newradio.dff");
const indRadioTxd = await readGta3ImgEntry(gta3Dir, "indradio.txd");
const newUniDff = await readGta3ImgEntry(gta3Dir, "newuni_gz.dff");

const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
await ensureDir(modelsImgDir);
await Deno.writeFile(
  join(modelsImgDir, "com_antenna.dff"),
  buildAntennaDff(indRadioDff, "com_antenna"),
);
await Deno.writeFile(
  join(modelsImgDir, "LOD_antenna.dff"),
  buildAntennaDff(indRadioDff, "LOD_antenna"),
);
await Deno.writeFile(
  join(modelsImgDir, "com_antenna.txd"),
  buildAntennaTxd(indRadioTxd),
);
await Deno.writeFile(
  join(modelsImgDir, "newuni_gz.dff"),
  patchNewUniRoofDff(newUniDff),
);

const comntopOutDir = join(repoDir, "data", "maps", "comntop");
await ensureDir(comntopOutDir);

const vanillaCol = await Deno.readFile(
  join(gta3Dir, "data", "maps", "comntop", "comntop.col"),
);
await Deno.writeFile(
  join(comntopOutDir, "comntop.col"),
  concat([
    vanillaCol,
    buildAntennaColEntry("com_antenna", 2072),
    buildAntennaLodColEntry("LOD_antenna", 2073),
  ]),
);

const vanillaIde = await Deno.readTextFile(
  join(gta3Dir, "data", "maps", "comntop", "comntop.ide"),
);
const ideInsertion =
  "2072, com_antenna, com_antenna, 1, 299, 4\r\n" +
  "2073, LOD_antenna, com_antenna, 1, 1500, 4\r\n";
const patchedIde = vanillaIde.replace(
  /^objs\r?\n([\s\S]*?)\r?\nend\r?\n/m,
  (m, body) => {
    if (body.includes("com_antenna")) return m;
    return `objs\r\n${body}\r\n${ideInsertion}end\r\n`;
  },
);
if (patchedIde === vanillaIde) throw new Error("Failed to patch comntop.ide");
await Deno.writeTextFile(join(comntopOutDir, "comntop.ide"), patchedIde);

const vanillaIpl = await Deno.readTextFile(
  join(gta3Dir, "data", "maps", "comntop", "comNtop.ipl"),
);
const iplInsertion =
  "2072, com_antenna, 179.6, -300, 55.45, 1, 1, 1, 0, 0, 0, 1\r\n" +
  "2073, LOD_antenna, 179.6, -300, 55.45, 1, 1, 1, 0, 0, 0, 1\r\n";
const patchedIpl = vanillaIpl.replace(
  /^inst\r?\n([\s\S]*?)\r?\nend\r?\n/m,
  (m, body) => {
    if (body.includes("com_antenna")) return m;
    return `inst\r\n${body}\r\n${iplInsertion}end\r\n`;
  },
);
if (patchedIpl === vanillaIpl) throw new Error("Failed to patch comNtop.ipl");
await Deno.writeTextFile(join(comntopOutDir, "comNtop.ipl"), patchedIpl);

console.log(
  "Generated com_antenna.dff, LOD_antenna.dff, com_antenna.txd, newuni_gz.dff, comntop.col, comntop.ide, comNtop.ipl",
);
