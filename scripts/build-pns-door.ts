import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const dec = new TextDecoder();

// Recess door4_garage +0.18m (+X) inside the Newport Pay 'n' Spray bay (behind front wall X=376.02 & sign box X=376.10)
// and square the north top edge Y from +3.7709 to +3.8249 so it meets the north bay jamb with no corner gap.
const DOOR_X = 0.18;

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

function patchDoor4GarageDff(src: Uint8Array): Uint8Array {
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
    let hasPos = 1;
    let hasNorm = 0;
    const prelit: number[] = [];
    const uvs: [number, number][] = [];
    const verts: [number, number, number][] = [];

    let matListRaw: Uint8Array | null = null;
    const extOther: Uint8Array[] = [];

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
        // Skip original triangles (rebuilt below as double-sided quad)
        q += nTri * 8;
        // Skip original sphere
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
          if (et !== 0x50e) {
            extOther.push(src.subarray(ep, ep + 12 + es));
          }
          ep += 12 + es;
        }
      }
      gp = ge;
    }

    if (nVert !== 4 || !matListRaw) {
      throw new Error(`Unexpected door4_garage topology: nVert=${nVert}`);
    }

    // Recess door into +X bay and align top north Y (v3) with bottom north Y (v0)
    const newVerts: [number, number, number][] = verts.map((vtx, idx) => [
      DOOR_X,
      idx === 3 ? verts[0][1] : vtx[1],
      vtx[2],
    ]);

    // Front faces (-X, toward street) + back faces (+X, visible from inside bay)
    const newTris = [
      { v2: 1, v1: 0, mat: 0, v3: 2 },
      { v2: 3, v1: 2, mat: 0, v3: 0 },
      { v2: 2, v1: 0, mat: 0, v3: 1 },
      { v2: 0, v1: 2, mat: 0, v3: 3 },
    ];
    const binIndices = [2, 3, 0, 0, 1, 2, 3, 2, 0, 1, 0, 2];

    const ys = newVerts.map((vtx) => vtx[1]);
    const zs = newVerts.map((vtx) => vtx[2]);
    const cy = (Math.min(...ys) + Math.max(...ys)) * 0.5;
    const cz = (Math.min(...zs) + Math.max(...zs)) * 0.5;
    let maxR = 0;
    for (const vtx of newVerts) {
      const r = Math.hypot(vtx[0] - DOOR_X, vtx[1] - cy, vtx[2] - cz);
      if (r > maxR) maxR = r;
    }

    const structLen =
      28 +
      prelit.length * 4 +
      uvs.length * 8 +
      newTris.length * 8 +
      24 +
      newVerts.length * 12;
    const geomStruct = new Uint8Array(structLen);
    const gdv = new DataView(geomStruct.buffer);
    gdv.setUint32(0, flags >>> 0, true);
    gdv.setUint32(4, newTris.length, true);
    gdv.setUint32(8, newVerts.length, true);
    gdv.setUint32(12, nMorph, true);
    gdv.setFloat32(16, morphFloats[0], true);
    gdv.setFloat32(20, morphFloats[1], true);
    gdv.setFloat32(24, morphFloats[2], true);

    let w = 28;
    for (const c of prelit) {
      gdv.setUint32(w, c >>> 0, true);
      w += 4;
    }
    for (const [u, vCoord] of uvs) {
      gdv.setFloat32(w, u, true);
      gdv.setFloat32(w + 4, vCoord, true);
      w += 8;
    }
    for (const tri of newTris) {
      gdv.setUint16(w, tri.v2, true);
      gdv.setUint16(w + 2, tri.v1, true);
      gdv.setUint16(w + 4, tri.mat, true);
      gdv.setUint16(w + 6, tri.v3, true);
      w += 8;
    }
    gdv.setFloat32(w, DOOR_X, true);
    gdv.setFloat32(w + 4, cy, true);
    gdv.setFloat32(w + 8, cz, true);
    gdv.setFloat32(w + 12, maxR + 0.01, true);
    gdv.setUint32(w + 16, hasPos, true);
    gdv.setUint32(w + 20, hasNorm, true);
    w += 24;
    for (const vtx of newVerts) {
      gdv.setFloat32(w, vtx[0], true);
      gdv.setFloat32(w + 4, vtx[1], true);
      gdv.setFloat32(w + 8, vtx[2], true);
      w += 12;
    }

    const binBuf = new Uint8Array(12 + 8 + binIndices.length * 4);
    const bdv = new DataView(binBuf.buffer);
    bdv.setUint32(0, 0, true); // tri list
    bdv.setUint32(4, 1, true); // 1 material split
    bdv.setUint32(8, binIndices.length, true);
    bdv.setUint32(12, binIndices.length, true);
    bdv.setUint32(16, 0, true); // material 0
    for (let i = 0; i < binIndices.length; i++) {
      bdv.setUint32(20 + i * 4, binIndices[i], true);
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

const repoDir = Deno.cwd();
const envText = await Deno.readTextFile(join(repoDir, ".env"));
const gta3Match = envText.match(/^GTA3=(.+)$/m);
if (!gta3Match) throw new Error("GTA3 missing from .env");
const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

const vanillaDff = await readGta3ImgEntry(gta3Dir, "door4_garage.dff");
const patchedDff = patchDoor4GarageDff(vanillaDff);

const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
await ensureDir(modelsImgDir);
await Deno.writeFile(join(modelsImgDir, "door4_garage.dff"), patchedDff);

console.log(
  `Generated door4_garage.dff (${patchedDff.length}B) recessed to X=+${DOOR_X} (double-sided)`,
);
