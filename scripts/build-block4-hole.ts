import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const dec = new TextDecoder();

// World-space doorway cutout on block4_ten1 south wall (Y = -807.939)
const OX = 283.799;
const OY = -795.75;
const OZ = 46.0248;

const HOLE_X0 = 269.5;
const HOLE_X1 = 272.5;
const HOLE_Z1 = 30.38;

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

function lerpColor(c0: number, c1: number, t: number): number {
  let out = 0;
  for (let shift = 0; shift < 32; shift += 8) {
    const a = (c0 >>> shift) & 0xff;
    const b = (c1 >>> shift) & 0xff;
    const v = Math.max(0, Math.min(255, Math.round(a + (b - a) * t)));
    out |= (v << shift) >>> 0;
  }
  return out >>> 0;
}

function patchBlock4Ten1Dff(src: Uint8Array): Uint8Array {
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
        // RenderWare RpTriangle on-disk layout: [v2 (+0), v1 (+2), mat (+4), v3 (+6)]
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

    if (!matListRaw)
      throw new Error("MaterialList not found in block4_ten1.dff");

    // Verify target quad tri#436 (894,907,908) & tri#437 (908,896,894)
    const BL = 894;
    const BR = 907;
    const TR = 908;
    const TL = 896;
    const t436 = tris[436];
    const t437 = tris[437];
    if (
      t436.v1 !== BL ||
      t436.v2 !== BR ||
      t436.v3 !== TR ||
      t436.mat !== 3 ||
      t437.v1 !== TR ||
      t437.v2 !== TL ||
      t437.v3 !== BL ||
      t437.mat !== 3
    ) {
      throw new Error(
        `Unexpected tri#436/437 layout in block4_ten1.dff: t436=${JSON.stringify(t436)} t437=${JSON.stringify(t437)}`,
      );
    }

    const xBL = verts[BL][0] + OX;
    const xBR = verts[BR][0] + OX;
    const zBL = verts[BL][2] + OZ;
    const zTL = verts[TL][2] + OZ;
    if (HOLE_X0 <= xBL || HOLE_X1 >= xBR || HOLE_Z1 >= zTL || HOLE_Z1 <= zBL) {
      throw new Error(
        `Hole bounds out of quad range: x=[${xBL.toFixed(2)}..${xBR.toFixed(2)}], z=[${zBL.toFixed(2)}..${zTL.toFixed(2)}]`,
      );
    }

    const u0 = (HOLE_X0 - xBL) / (xBR - xBL);
    const u1 = (HOLE_X1 - xBL) / (xBR - xBL);
    const vz = (HOLE_Z1 - zBL) / (zTL - zBL);

    const addBilinearVert = (u: number, w: number): number => {
      // Bilinear interpolation across quad [BL, BR] (bottom) and [TL, TR] (top)
      const pBot: [number, number, number] = [
        verts[BL][0] + (verts[BR][0] - verts[BL][0]) * u,
        verts[BL][1] + (verts[BR][1] - verts[BL][1]) * u,
        verts[BL][2] + (verts[BR][2] - verts[BL][2]) * u,
      ];
      const pTop: [number, number, number] = [
        verts[TL][0] + (verts[TR][0] - verts[TL][0]) * u,
        verts[TL][1] + (verts[TR][1] - verts[TL][1]) * u,
        verts[TL][2] + (verts[TR][2] - verts[TL][2]) * u,
      ];
      const pos: [number, number, number] = [
        pBot[0] + (pTop[0] - pBot[0]) * w,
        pBot[1] + (pTop[1] - pBot[1]) * w,
        pBot[2] + (pTop[2] - pBot[2]) * w,
      ];

      const uvBot: [number, number] = [
        uvs[BL][0] + (uvs[BR][0] - uvs[BL][0]) * u,
        uvs[BL][1] + (uvs[BR][1] - uvs[BL][1]) * u,
      ];
      const uvTop: [number, number] = [
        uvs[TL][0] + (uvs[TR][0] - uvs[TL][0]) * u,
        uvs[TL][1] + (uvs[TR][1] - uvs[TL][1]) * u,
      ];
      const uv: [number, number] = [
        uvBot[0] + (uvTop[0] - uvBot[0]) * w,
        uvBot[1] + (uvTop[1] - uvBot[1]) * w,
      ];

      const cBot = lerpColor(prelit[BL], prelit[BR], u);
      const cTop = lerpColor(prelit[TL], prelit[TR], u);
      const col = lerpColor(cBot, cTop, w);

      const idx = verts.length;
      verts.push(pos);
      uvs.push(uv);
      prelit.push(col);
      return idx;
    };

    const B0 = addBilinearVert(u0, 0);
    const M0 = addBilinearVert(u0, vz);
    const T0 = addBilinearVert(u0, 1);
    const B1 = addBilinearVert(u1, 0);
    const M1 = addBilinearVert(u1, vz);
    const T1 = addBilinearVert(u1, 1);

    const newWallTris = [
      // West jamb
      { v1: BL, v2: B0, mat: 3, v3: T0 },
      { v1: T0, v2: TL, mat: 3, v3: BL },
      // Top lintel
      { v1: M0, v2: M1, mat: 3, v3: T1 },
      { v1: T1, v2: T0, mat: 3, v3: M0 },
      // East pillar
      { v1: B1, v2: BR, mat: 3, v3: TR },
      { v1: TR, v2: T1, mat: 3, v3: B1 },
    ];

    // Replace tri#436 & tri#437 in Geometry Struct triangle list
    const outTris = [...tris.slice(0, 436), ...newWallTris, ...tris.slice(438)];

    // Update BinMeshPLG split mat=3: remove (BL,BR,TR) & (TR,TL,BL), append the 6 new tris
    const split3 = binSplits.find((sp) => sp.matIdx === 3);
    if (!split3) throw new Error("BinMesh split 3 not found");
    const filtered3: number[] = [];
    let removedCount = 0;
    for (let i = 0; i < split3.indices.length; i += 3) {
      const a = split3.indices[i];
      const b = split3.indices[i + 1];
      const c = split3.indices[i + 2];
      const is436 = a === BL && b === BR && c === TR;
      const is437 = a === TR && b === TL && c === BL;
      if (is436 || is437) {
        removedCount++;
        continue;
      }
      filtered3.push(a, b, c);
    }
    if (removedCount !== 2) {
      throw new Error(
        `Expected 2 removed tris in BinMesh, got ${removedCount}`,
      );
    }
    for (const nt of newWallTris) {
      filtered3.push(nt.v1, nt.v2, nt.v3);
    }
    split3.indices = filtered3;

    // Rebuild Geometry Struct (0x01)
    const outVertCount = verts.length;
    const outTriCount = outTris.length;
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
    // Preserve RenderWare RpTriangle on-disk byte order: [v2 (+0), v1 (+2), mat (+4), v3 (+6)]
    for (const tr of outTris) {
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

  if (!patchedGeomList) throw new Error("GeometryList not patched");
  return rwChunk(0x10, concat(clumpChildren), RW_VER);
}

function patchComNbtmCol(src: Uint8Array): Uint8Array {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const parts: Uint8Array[] = [];
  let p = 0;
  let patched = false;

  while (p + 8 <= src.length) {
    const fourcc = dec.decode(src.subarray(p, p + 4));
    if (fourcc !== "COLL") {
      throw new Error(`Unexpected COL fourcc ${fourcc} at ${p}`);
    }
    const size = dv.getUint32(p + 4, true);
    const body = p + 8;
    const end = body + size;
    const rawName = src.subarray(body, body + 22);
    const z = rawName.indexOf(0);
    const name = dec.decode(z >= 0 ? rawName.subarray(0, z) : rawName);

    if (name !== "block4_ten1") {
      parts.push(src.subarray(p, end));
      p = end;
      continue;
    }

    // Parse block4_ten1 COL v1 entry
    let q = body + 24 + 40;
    const nSpheres = dv.getUint32(q, true);
    q += 4 + nSpheres * 20;
    q += 4; // nUnk
    const nBoxes = dv.getUint32(q, true);
    q += 4 + nBoxes * 28;
    if (nSpheres !== 0 || nBoxes !== 0) {
      throw new Error("Expected 0 spheres/boxes in block4_ten1");
    }

    const prefixHeader = src.subarray(body, q); // 24B name+id + 40B bounds + 12B counts(0,0,0)

    const nVerts = dv.getUint32(q, true);
    q += 4;
    const verts: [number, number, number][] = [];
    for (let i = 0; i < nVerts; i++) {
      verts.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
      q += 12;
    }
    const nFaces = dv.getUint32(q, true);
    q += 4;
    const faces: Uint8Array[] = [];
    for (let i = 0; i < nFaces; i++) {
      faces.push(src.slice(q, q + 16));
      q += 16;
    }

    // Verify face#176 (140,142,141) & face#177 (143,141,142)
    const f176dv = new DataView(faces[176].buffer);
    const f177dv = new DataView(faces[177].buffer);
    if (
      f176dv.getUint32(0, true) !== 140 ||
      f176dv.getUint32(4, true) !== 142 ||
      f176dv.getUint32(8, true) !== 141 ||
      f177dv.getUint32(0, true) !== 143 ||
      f177dv.getUint32(4, true) !== 141 ||
      f177dv.getUint32(8, true) !== 142
    ) {
      throw new Error("Unexpected face#176/177 layout in block4_ten1 COL");
    }

    const v140 = verts[140];
    const v141 = verts[141];
    const v142 = verts[142];
    const v143 = verts[143];

    const yWall = v143[1];
    const zBot = v143[2];
    const zTop = v141[2];
    const zMid = HOLE_Z1 - OZ;
    const x0 = HOLE_X0 - OX;
    const x1 = HOLE_X1 - OX;

    const addV = (x: number, y: number, zVal: number): number => {
      const idx = verts.length;
      verts.push([x, y, zVal]);
      return idx;
    };

    const B0 = addV(x0, yWall, zBot);
    const M0 = addV(x0, yWall, zMid);
    const T0 = addV(x0, yWall, zTop);
    const B1 = addV(x1, yWall, zBot);
    const M1 = addV(x1, yWall, zMid);
    const T1 = addV(x1, yWall, zTop);

    const makeFace = (a: number, b: number, c: number): Uint8Array => {
      const buf = new Uint8Array(16);
      const fdv = new DataView(buf.buffer);
      fdv.setUint32(0, a, true);
      fdv.setUint32(4, b, true);
      fdv.setUint32(8, c, true);
      buf[12] = 0; // surface 0 matching vanilla wall
      return buf;
    };

    const newWallFaces = [
      // West jamb [143..B0] x [zBot..zTop]
      makeFace(T0, B0, 141),
      makeFace(143, 141, B0),
      // Top lintel [M0..M1] x [zMid..zTop]
      makeFace(T1, M1, T0),
      makeFace(M0, T0, M1),
      // East wall [B1..142] x [zBot..zTop]
      makeFace(140, 142, T1),
      makeFace(B1, T1, 142),
    ];

    const outFaces = [
      ...faces.slice(0, 176),
      ...newWallFaces,
      ...faces.slice(178),
    ];

    // Check v140/v142 unused check just for type safety
    void v140;
    void v142;

    const bodySize =
      prefixHeader.length + 4 + verts.length * 12 + 4 + outFaces.length * 16;
    const out = new Uint8Array(8 + bodySize);
    const odv = new DataView(out.buffer);
    out.set(new TextEncoder().encode("COLL"), 0);
    odv.setUint32(4, bodySize, true);
    out.set(prefixHeader, 8);
    let w = 8 + prefixHeader.length;
    odv.setUint32(w, verts.length, true);
    w += 4;
    for (const vtx of verts) {
      odv.setFloat32(w, vtx[0], true);
      odv.setFloat32(w + 4, vtx[1], true);
      odv.setFloat32(w + 8, vtx[2], true);
      w += 12;
    }
    odv.setUint32(w, outFaces.length, true);
    w += 4;
    for (const fBytes of outFaces) {
      out.set(fBytes, w);
      w += 16;
    }

    parts.push(out);
    patched = true;
    p = end;
  }

  if (!patched) throw new Error("block4_ten1 entry not found in comNbtm.col");
  return concat(parts);
}

const repoDir = Deno.cwd();
const envText = await Deno.readTextFile(join(repoDir, ".env"));
const gta3Match = envText.match(/^GTA3=(.+)$/m);
if (!gta3Match) throw new Error("GTA3 missing from .env");
const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

const vanillaDff = await readGta3ImgEntry(gta3Dir, "block4_ten1.dff");
const patchedDff = patchBlock4Ten1Dff(vanillaDff);

const vanillaCol = await Deno.readFile(
  join(gta3Dir, "data", "maps", "comnbtm", "comNbtm.col"),
);
const patchedCol = patchComNbtmCol(vanillaCol);

const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
await ensureDir(modelsImgDir);
await Deno.writeFile(join(modelsImgDir, "block4_ten1.dff"), patchedDff);

const comnbtmOutDir = join(repoDir, "data", "maps", "comnbtm");
await ensureDir(comnbtmOutDir);
await Deno.writeFile(join(comnbtmOutDir, "comNbtm.col"), patchedCol);

console.log(
  `Generated block4_ten1.dff (${patchedDff.length}B) & comNbtm.col (${patchedCol.length}B) with wall doorway X=[${HOLE_X0}..${HOLE_X1}], Z=[27.88..${HOLE_Z1}] at Y=-807.94`,
);
