/**
 * ns/ridge.ts — ridge DFF relighting, COL v1 encoding and LANDne.col patching.
 */

import {
  clamp,
  concat,
  dec,
  enc,
  Gta3ImgReader,
  NORTH_CHUNK_ORIGINS,
  parseDff,
  type Vec3,
} from "./core.ts";

export function relightRidgeDff(
  buf: Uint8Array,
  origin: Vec3,
  prelitAt: (x: number, y: number, z: number, isCliff?: boolean) => number,
): Uint8Array {
  const out = buf.slice();
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x1a) {
      let geomPtr = p + 12 + 16;
      const listEnd = p + 12 + s;
      while (geomPtr + 12 <= listEnd) {
        const gtOuter = dv.getUint32(geomPtr, true);
        const gsOuter = dv.getUint32(geomPtr + 4, true);
        if (gtOuter === 0x0f) {
          let gp = geomPtr + 12;
          const ge = gp + gsOuter;
          let prelitOff = -1;
          let nVert = 0;
          const verts: Vec3[] = [];
          const tris: { a: number; b: number; c: number; mat: number }[] = [];
          const mats: string[] = [];
          while (gp + 12 <= ge) {
            const gt = dv.getUint32(gp, true);
            const gs = dv.getUint32(gp + 4, true);
            const gb = gp + 12;
            if (gt === 0x01) {
              const flags = dv.getUint32(gb, true);
              const nTri = dv.getUint32(gb + 4, true);
              nVert = dv.getUint32(gb + 8, true);
              let q = gb + 28;
              if (flags & 0x08) {
                prelitOff = q;
                q += nVert * 4;
              }
              if (flags & (0x04 | 0x80)) q += nVert * 8;
              for (let i = 0; i < nTri; i++) {
                tris.push({
                  b: dv.getUint16(q, true),
                  a: dv.getUint16(q + 2, true),
                  mat: dv.getUint16(q + 4, true),
                  c: dv.getUint16(q + 6, true),
                });
                q += 8;
              }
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
              let mp = gb + 12 + dv.getUint32(gb + 4, true);
              while (mp + 12 <= gb + gs) {
                const mt = dv.getUint32(mp, true);
                const ms = dv.getUint32(mp + 4, true);
                if (mt === 0x07) {
                  let sub = mp + 12;
                  let texName = "";
                  while (sub + 12 <= mp + 12 + ms) {
                    const st = dv.getUint32(sub, true);
                    const ss = dv.getUint32(sub + 4, true);
                    if (st === 0x06) {
                      let tp = sub + 12;
                      while (tp + 12 <= sub + 12 + ss) {
                        const tt = dv.getUint32(tp, true);
                        const ts = dv.getUint32(tp + 4, true);
                        if (tt === 0x02 && !texName) {
                          texName = dec
                            .decode(out.subarray(tp + 12, tp + 12 + ts))
                            .replace(/\0.*/, "");
                        }
                        tp += 12 + ts;
                      }
                    }
                    sub += 12 + ss;
                  }
                  mats.push(texName);
                }
                mp += 12 + ms;
              }
            }
            gp += 12 + gs;
          }
          if (prelitOff >= 0 && nVert > 0) {
            const vTouchesGrass = new Uint8Array(nVert);
            const vTouchesNonCliff = new Uint8Array(nVert);
            const vSumNz = new Float64Array(nVert);
            const vCount = new Uint16Array(nVert);
            for (const tri of tris) {
              const va = verts[tri.a], vb = verts[tri.b], vc = verts[tri.c];
              const ux = vb[0] - va[0], uy = vb[1] - va[1], uz = vb[2] - va[2];
              const vx = vc[0] - va[0], vy = vc[1] - va[1], vz = vc[2] - va[2];
              const nx = uy * vz - uz * vy,
                ny = uz * vx - ux * vz,
                nz = ux * vy - uy * vx;
              const len = Math.hypot(nx, ny, nz) || 1;
              const unz = nz / len;
              const matNm = (mats[tri.mat] ?? "").toLowerCase();
              const isGrass = matNm.includes("grass");
              const isCliffOnly = matNm.includes("cliff") && !isGrass;
              for (const vi of [tri.a, tri.b, tri.c]) {
                if (isGrass) vTouchesGrass[vi] = 1;
                if (!isCliffOnly) vTouchesNonCliff[vi] = 1;
                vSumNz[vi] += unz;
                vCount[vi]++;
              }
            }
            for (let i = 0; i < nVert; i++) {
              const wx = verts[i][0] + origin[0];
              const wy = verts[i][1] + origin[1];
              const wz = verts[i][2] + origin[2];
              const r = out[prelitOff + i * 4];
              const g = out[prelitOff + i * 4 + 1];
              const b = out[prelitOff + i * 4 + 2];
              const origLum = Math.max(r, g, b);
              const avgNz = vCount[i] > 0 ? vSumNz[i] / vCount[i] : 1;
              const grassLum = prelitAt(wx, wy, wz, false) & 0xff;
              const cliffLum = prelitAt(wx, wy, wz, true) & 0xff;
              let targetLum = 0;
              if (vTouchesGrass[i] && (wy >= 500 || origLum < 25)) {
                targetLum = grassLum;
              } else if (origLum < 25) {
                targetLum =
                  vTouchesNonCliff[i] && avgNz > 0.35 ? grassLum : cliffLum;
              }
              if (targetLum > origLum) {
                if (origLum > 0) {
                  const scale = targetLum / origLum;
                  out[prelitOff + i * 4] = clamp(Math.round(r * scale), 0, 255);
                  out[prelitOff + i * 4 + 1] = clamp(Math.round(g * scale), 0, 255);
                  out[prelitOff + i * 4 + 2] = clamp(Math.round(b * scale), 0, 255);
                } else {
                  out[prelitOff + i * 4] = targetLum;
                  out[prelitOff + i * 4 + 1] = targetLum;
                  out[prelitOff + i * 4 + 2] = targetLum;
                }
              }
            }
          }
        }
        geomPtr += 12 + gsOuter;
      }
      break;
    }
    p += 12 + s;
  }
  return out;
}

// ============================================================================
// COL v1 Helpers & LANDne.col Patching
// ============================================================================
export interface ColMeshFace {
  a: number;
  b: number;
  c: number;
  mat: number;
  flag: number;
}

export function encodeColEntry(
  modelName: string,
  modelId: number,
  boxes: { min: Vec3; max: Vec3; mat: number }[],
  verts: Vec3[],
  faces: ColMeshFace[],
  customBounds?: { min: Vec3; max: Vec3; radius: number; center: Vec3 },
): Uint8Array {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const [x, y, z] of verts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  for (const bx of boxes) {
    for (const pt of [bx.min, bx.max]) {
      if (pt[0] < minX) minX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[2] < minZ) minZ = pt[2];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] > maxY) maxY = pt[1];
      if (pt[2] > maxZ) maxZ = pt[2];
    }
  }
  let cx = (minX + maxX) * 0.5,
    cy = (minY + maxY) * 0.5,
    cz = (minZ + maxZ) * 0.5;
  let radius = 0;
  for (const [x, y, z] of verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > radius) radius = r;
  }
  for (const bx of boxes) {
    for (const x of [bx.min[0], bx.max[0]]) {
      for (const y of [bx.min[1], bx.max[1]]) {
        for (const z of [bx.min[2], bx.max[2]]) {
          const r = Math.hypot(x - cx, y - cy, z - cz);
          if (r > radius) radius = r;
        }
      }
    }
  }
  if (customBounds) {
    [minX, minY, minZ] = customBounds.min;
    [maxX, maxY, maxZ] = customBounds.max;
    [cx, cy, cz] = customBounds.center;
    radius = customBounds.radius;
  } else {
    radius += 0.25;
  }

  const bodySize =
    24 + 40 + 4 + 4 + 4 + boxes.length * 28 + 4 + verts.length * 12 + 4 +
    faces.length * 16;
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);

  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  dv.setFloat32(32, radius, true);
  dv.setFloat32(36, cx, true);
  dv.setFloat32(40, cy, true);
  dv.setFloat32(44, cz, true);
  dv.setFloat32(48, minX, true);
  dv.setFloat32(52, minY, true);
  dv.setFloat32(56, minZ, true);
  dv.setFloat32(60, maxX, true);
  dv.setFloat32(64, maxY, true);
  dv.setFloat32(68, maxZ, true);

  let q = 72;
  dv.setUint32(q, 0, true);
  dv.setUint32(q + 4, 0, true);
  dv.setUint32(q + 8, boxes.length, true);
  q += 12;

  for (const bx of boxes) {
    dv.setFloat32(q + 0, bx.min[0], true);
    dv.setFloat32(q + 4, bx.min[1], true);
    dv.setFloat32(q + 8, bx.min[2], true);
    dv.setFloat32(q + 12, bx.max[0], true);
    dv.setFloat32(q + 16, bx.max[1], true);
    dv.setFloat32(q + 20, bx.max[2], true);
    out[q + 24] = bx.mat;
    q += 28;
  }

  dv.setUint32(q, verts.length, true);
  q += 4;
  for (const [x, y, z] of verts) {
    dv.setFloat32(q, x, true);
    dv.setFloat32(q + 4, y, true);
    dv.setFloat32(q + 8, z, true);
    q += 12;
  }

  dv.setUint32(q, faces.length, true);
  q += 4;
  for (const f of faces) {
    dv.setUint32(q, f.a, true);
    dv.setUint32(q + 4, f.b, true);
    dv.setUint32(q + 8, f.c, true);
    out[q + 12] = f.mat;
    out[q + 13] = f.flag;
    out[q + 14] = 0;
    out[q + 15] = 0;
    q += 16;
  }

  return out;
}

export function extractRenamedColEntry(
  colArchive: Uint8Array,
  sourceModelName: string,
  newModelName: string,
  newModelId: number,
): Uint8Array {
  const dv = new DataView(
    colArchive.buffer,
    colArchive.byteOffset,
    colArchive.byteLength,
  );
  let p = 0;
  while (p + 8 <= colArchive.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    const nm = dec.decode(colArchive.subarray(p + 8, p + 30)).replace(/\0.*/, "");
    if (nm.toLowerCase() === sourceModelName.toLowerCase()) {
      const copy = colArchive.slice(p, p + total);
      copy.fill(0, 8, 30);
      copy.set(enc.encode(newModelName).subarray(0, 22), 8);
      new DataView(copy.buffer).setUint16(30, newModelId, true);
      return copy;
    }
    p += total;
  }
  throw new Error(`Missing COL entry ${sourceModelName}`);
}

/**
 * `replacements` maps a lowercase model name to a function that returns a full
 * replacement COL entry (given the entry's existing model id); used for the
 * cleaned hill_tunnel1/2 collision.
 */
export function patchNorthLandneCol(
  imgReader: Gta3ImgReader,
  baseColBytes: Uint8Array,
  replacements: Map<string, (modelId: number) => Uint8Array> = new Map(),
): {
  colBytes: Uint8Array;
  patchedChunks: number;
  removedWalls: number;
  restoredFaces: number;
  replaced: number;
} {
  const dv = new DataView(
    baseColBytes.buffer,
    baseColBytes.byteOffset,
    baseColBytes.byteLength,
  );
  const chunks: Uint8Array[] = [];
  let p = 0, patchedChunks = 0, removedWalls = 0, restoredFaces = 0, replaced = 0;

  while (p + 8 <= baseColBytes.length) {
    const sz = dv.getUint32(p + 4, true);
    const total = 8 + sz;
    const name = dec.decode(baseColBytes.subarray(p + 8, p + 30)).replace(/\0.*/, "");
    const key = name.toLowerCase();
    const replacement = replacements.get(key);
    if (replacement) {
      chunks.push(replacement(dv.getUint16(p + 30, true)));
      replaced++;
      p += total;
      continue;
    }
    const origin = NORTH_CHUNK_ORIGINS[key];
    if (!origin) {
      chunks.push(baseColBytes.subarray(p, p + total));
      p += total;
      continue;
    }

    const modelId = dv.getUint16(p + 30, true);
    const nSph = dv.getUint32(p + 72, true);
    const nBox = dv.getUint32(p + 80 + nSph * 20, true);
    if (nSph !== 0 || nBox !== 0) {
      throw new Error(`Unexpected spheres/boxes in ${name}: ${nSph}/${nBox}`);
    }
    const vOff = p + 84;
    const nV = dv.getUint32(vOff, true);
    const fOff = vOff + 4 + nV * 12;
    const nF = dv.getUint32(fOff, true);

    const origVerts: Vec3[] = [];
    for (let i = 0; i < nV; i++) {
      const q = vOff + 4 + i * 12;
      origVerts.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
    }
    const origFaces: ColMeshFace[] = [];
    for (let i = 0; i < nF; i++) {
      const q = fOff + 4 + i * 16;
      origFaces.push({
        a: dv.getUint32(q, true),
        b: dv.getUint32(q + 4, true),
        c: dv.getUint32(q + 8, true),
        mat: baseColBytes[q + 12],
        flag: baseColBytes[q + 13],
      });
    }

    const blocksMount1Portal = (va: Vec3, vb: Vec3, vc: Vec3): boolean => {
      if (key !== "landpart_mount1") return false;
      const minX = Math.min(va[0], vb[0], vc[0]) + origin[0];
      const maxX = Math.max(va[0], vb[0], vc[0]) + origin[0];
      const minY = Math.min(va[1], vb[1], vc[1]) + origin[1];
      const maxY = Math.max(va[1], vb[1], vc[1]) + origin[1];
      const minZ = Math.min(va[2], vb[2], vc[2]) + origin[2];
      return (
        maxX >= -370.0 &&
        minX <= -315.0 &&
        maxY >= 482.0 &&
        minY <= 530.0 &&
        minZ < 106.0
      );
    };

    const dff = parseDff(imgReader.read(`${name}.dff`));
    const dffCents = dff.tris
      .filter(
        (t) =>
          !blocksMount1Portal(dff.verts[t.a], dff.verts[t.b], dff.verts[t.c]),
      )
      .map((t) => {
        const a = dff.verts[t.a],
          b = dff.verts[t.b],
          c = dff.verts[t.c];
        return {
          x: (a[0] + b[0] + c[0]) / 3,
          y: (a[1] + b[1] + c[1]) / 3,
          z: (a[2] + b[2] + c[2]) / 3,
          tex: (dff.mats[t.mat] ?? "").toLowerCase(),
        };
      });

    const triUpNz = (p0: Vec3, p1: Vec3, p2: Vec3): number => {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      return nz / (Math.hypot(nx, ny, nz) || 1);
    };

    const keptFaces = origFaces.filter((f) => {
      const va = origVerts[f.a], vb = origVerts[f.b], vc = origVerts[f.c];
      if (blocksMount1Portal(va, vb, vc)) {
        removedWalls++;
        return false;
      }
      const cx = (va[0] + vb[0] + vc[0]) / 3,
        cy = (va[1] + vb[1] + vc[1]) / 3,
        cz = (va[2] + vb[2] + vc[2]) / 3;
      if (dffCents.some((dc) => Math.hypot(dc.x - cx, dc.y - cy, dc.z - cz) < 1.5)) {
        return true;
      }
      if (Math.abs(triUpNz(va, vc, vb)) < 0.25) {
        removedWalls++;
        return false;
      }
      return true;
    });

    const finalVerts: Vec3[] = [];
    const vertMap = new Map<string, number>();
    const addVert = (pt: Vec3): number => {
      const k = `${Math.round(pt[0] * 100)}|${Math.round(pt[1] * 100)}|${Math.round(pt[2] * 100)}`;
      const existing = vertMap.get(k);
      if (existing !== undefined) return existing;
      const idx = finalVerts.length;
      finalVerts.push([pt[0], pt[1], pt[2]]);
      vertMap.set(k, idx);
      return idx;
    };

    const finalFaces: ColMeshFace[] = keptFaces.map((f) => {
      const va = origVerts[f.a], vb = origVerts[f.b], vc = origVerts[f.c];
      // COL winding is [a, c, b]; replace artificial SURFACE_STEEPSLOPE (26) on climbable hillsides (unz >= 0.40) with Grass (2) or Gravel (3)
      let mat = f.mat;
      if (mat === 26 && triUpNz(va, vc, vb) >= 0.4) {
        const cx = (va[0] + vb[0] + vc[0]) / 3,
          cy = (va[1] + vb[1] + vc[1]) / 3,
          cz = (va[2] + vb[2] + vc[2]) / 3;
        let bestD = Infinity, bestTex = "";
        for (const dc of dffCents) {
          const d = Math.hypot(dc.x - cx, dc.y - cy, dc.z - cz);
          if (d < bestD) {
            bestD = d;
            bestTex = dc.tex;
          }
        }
        mat = bestD < 2.5 && bestTex.includes("grass") ? 2 : 3;
      }
      return { a: addVert(va), b: addVert(vb), c: addVert(vc), mat, flag: f.flag };
    });

    const keptCents = finalFaces.map((f) => {
      const a = finalVerts[f.a], b = finalVerts[f.b], c = finalVerts[f.c];
      return [
        (a[0] + b[0] + c[0]) / 3,
        (a[1] + b[1] + c[1]) / 3,
        (a[2] + b[2] + c[2]) / 3,
      ] as Vec3;
    });

    for (const dt of dff.tris) {
      const va = dff.verts[dt.a], vb = dff.verts[dt.b], vc = dff.verts[dt.c];
      if (blocksMount1Portal(va, vb, vc)) continue;
      const cx = (va[0] + vb[0] + vc[0]) / 3,
        cy = (va[1] + vb[1] + vc[1]) / 3,
        cz = (va[2] + vb[2] + vc[2]) / 3;
      if (keptCents.some((kc) => Math.hypot(kc[0] - cx, kc[1] - cy, kc[2] - cz) < 1.5)) {
        continue;
      }
      const tex = (dff.mats[dt.mat] ?? "").toLowerCase();
      const unz = triUpNz(va, vb, vc);
      const colMat = tex.includes("grass") ? 2 : unz >= 0.4 ? 3 : 26;
      finalFaces.push({
        a: addVert(va),
        b: addVert(vc),
        c: addVert(vb),
        mat: colMat,
        flag: 0,
      });
      restoredFaces++;
    }

    patchedChunks++;
    chunks.push(encodeColEntry(name, modelId, [], finalVerts, finalFaces));
    p += total;
  }

  return {
    colBytes: concat(chunks),
    patchedChunks,
    removedWalls,
    restoredFaces,
    replaced,
  };
}
