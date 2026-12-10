/**
 * north-tunnels.ts
 *
 * Cleans the vanilla hill_tunnel1 / hill_tunnel2 DFFs IN-PLACE (zeroing out
 * rubble skirts, "road closed" signs and the rear cap that seals the far end
 * without altering the vanilla RW chunk structure), and regenerates matching
 * collision. Also reports the exact open-end frame so the swept tube in
 * north-routes.ts joins flush.
 */
import { dec } from "./ns/core.ts";

export type Vec3 = [number, number, number];

export interface DffLike {
  verts: Vec3[];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
  mats: string[];
  matChunks: Uint8Array[];
}

export interface TunnelDeps {
  serializeDff(
    mesh: {
      verts: Vec3[];
      uvs: [number, number][];
      prelit: number[];
      tris: { a: number; b: number; c: number; mat: number }[];
    },
    frameName: string,
    donorMatChunks: Uint8Array[],
  ): { dff: Uint8Array; radius: number };
  encodeCol(
    name: string,
    id: number,
    verts: Vec3[],
    faces: { a: number; b: number; c: number; mat: number; flag: number }[],
  ): Uint8Array;
}

export interface TunnelSpec {
  name: string;
  origin: Vec3;
  /** Nominal centre of the open end plane (XY) and outward heading. */
  center: [number, number];
  heading: [number, number];
}

export const TUNNEL_SPECS: TunnelSpec[] = [
  {
    name: "hill_tunnel2",
    origin: [-280.278, 456.105, 93.9979],
    center: [-310.7, 487.5],
    heading: [-0.923, 0.385],
  },
  {
    name: "hill_tunnel1",
    origin: [-890.191, 606.105, 83.548],
    center: [-861.7, 632.8],
    heading: [0.853, 0.522],
  },
];

const STRIP_MATS = new Set(["alumox64", "tunnel_128", "rubble128hv"]);

export interface CleanTunnel {
  name: string;
  dff: Uint8Array;
  /** Local-space vertices / faces for COL regeneration. */
  colVerts: Vec3[];
  colFaces: { a: number; b: number; c: number; mat: number; flag: number }[];
  frame: { pos: Vec3; heading: [number, number] };
  colors: { road: number; wall: number };
  block2Chunk: Uint8Array;
  stats: string;
}

function avgColor(vals: number[]): number {
  if (!vals.length) return 0xff808080;
  let r = 0,
    g = 0,
    b = 0;
  for (const c of vals) {
    r += c & 0xff;
    g += (c >>> 8) & 0xff;
    b += (c >>> 16) & 0xff;
  }
  const n = vals.length;
  return (
    ((0xff << 24) |
      (Math.round(b / n) << 16) |
      (Math.round(g / n) << 8) |
      Math.round(r / n)) >>>
    0
  );
}

/**
 * Patches a vanilla DFF binary buffer in-place: updates vertex Z coordinates
 * and collapses stripped triangles to degenerate (0,0,0) in both Geometry and
 * BinMeshPLG so RenderWare renders the exact original DFF structure cleanly.
 */
function patchVanillaDffInPlace(
  rawBuf: Uint8Array,
  newVerts: Vec3[],
  keepTriMask: Uint8Array,
): Uint8Array {
  const out = rawBuf.slice();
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
          const oldTris: { a: number; b: number; c: number; mat: number }[] =
            [];

          while (gp + 12 <= ge) {
            const gt = dv.getUint32(gp, true);
            const gs = dv.getUint32(gp + 4, true);
            const gb = gp + 12;
            if (gt === 0x01) {
              const flags = dv.getUint32(gb, true);
              const nTri = dv.getUint32(gb + 4, true);
              const nVert = dv.getUint32(gb + 8, true);
              let q = gb + 28;
              if (flags & 0x08) q += nVert * 4;
              if (flags & 0x80) q += nVert * 16;
              else if (flags & 0x04) q += nVert * 8;

              for (let i = 0; i < nTri; i++) {
                const b = dv.getUint16(q, true);
                const a = dv.getUint16(q + 2, true);
                const mat = dv.getUint16(q + 4, true);
                const c = dv.getUint16(q + 6, true);
                oldTris.push({ a, b, c, mat });
                if (!keepTriMask[i]) {
                  dv.setUint16(q, 0, true);
                  dv.setUint16(q + 2, 0, true);
                  dv.setUint16(q + 6, 0, true);
                }
                q += 8;
              }
              q += 24; // bounding sphere + hasVerts + hasNorms
              for (let i = 0; i < nVert; i++) {
                dv.setFloat32(q, newVerts[i][0], true);
                dv.setFloat32(q + 4, newVerts[i][1], true);
                dv.setFloat32(q + 8, newVerts[i][2], true);
                q += 12;
              }
            } else if (gt === 0x03) {
              // Extension chunk -> look for BinMeshPLG (0x50e) and collapse stripped triangles
              let ep = gb;
              const ee = gb + gs;
              while (ep + 12 <= ee) {
                const et = dv.getUint32(ep, true);
                const es = dv.getUint32(ep + 4, true);
                if (et === 0x50e) {
                  const binFlags = dv.getUint32(ep + 12, true);
                  const numSplits = dv.getUint32(ep + 16, true);
                  let bp = ep + 24;
                  // Build a lookup from (a,b,c,mat) -> whether it was stripped
                  const strippedTriSet = new Set<string>();
                  for (let i = 0; i < oldTris.length; i++) {
                    if (!keepTriMask[i]) {
                      const tr = oldTris[i];
                      strippedTriSet.add(`${tr.a}|${tr.b}|${tr.c}|${tr.mat}`);
                    }
                  }
                  for (let sp = 0; sp < numSplits; sp++) {
                    const idxCount = dv.getUint32(bp, true);
                    const matIdx = dv.getUint32(bp + 4, true);
                    bp += 8;
                    if (binFlags === 0) {
                      // Triangle list: groups of 3 uint32 indices
                      for (let k = 0; k + 2 < idxCount; k += 3) {
                        const ia = dv.getUint32(bp + k * 4, true);
                        const ib = dv.getUint32(bp + (k + 1) * 4, true);
                        const ic = dv.getUint32(bp + (k + 2) * 4, true);
                        if (strippedTriSet.has(`${ia}|${ib}|${ic}|${matIdx}`)) {
                          dv.setUint32(bp + k * 4, 0, true);
                          dv.setUint32(bp + (k + 1) * 4, 0, true);
                          dv.setUint32(bp + (k + 2) * 4, 0, true);
                        }
                      }
                    }
                    bp += idxCount * 4;
                  }
                }
                ep += 12 + es;
              }
            }
            gp += 12 + gs;
          }
          break;
        }
        geomPtr += 12 + gsOuter;
      }
      break;
    }
    p += 12 + s;
  }
  return out;
}

export function cleanTunnel(
  spec: TunnelSpec,
  dff: DffLike,
  _deps: TunnelDeps,
  rawDffBytes?: Uint8Array,
): CleanTunnel {
  const hl = Math.hypot(spec.heading[0], spec.heading[1]);
  const hn: [number, number] = [spec.heading[0] / hl, spec.heading[1] / hl];
  const o = spec.origin;
  const w: Vec3[] = dff.verts.map((v) => [
    v[0] + o[0],
    v[1] + o[1],
    v[2] + o[2],
  ]);
  const planeD = (i: number) =>
    (w[i][0] - spec.center[0]) * hn[0] + (w[i][1] - spec.center[1]) * hn[1];
  const triN = (t: { a: number; b: number; c: number }): Vec3 => {
    const A = w[t.a],
      B = w[t.b],
      C = w[t.c];
    const ux = B[0] - A[0],
      uy = B[1] - A[1],
      uz = B[2] - A[2];
    const vx = C[0] - A[0],
      vy = C[1] - A[1],
      vz = C[2] - A[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1;
    return [nx / L, ny / L, nz / L];
  };
  const matOf = (t: { mat: number }) => (dff.mats[t.mat] ?? "").toLowerCase();

  let signs = 0,
    caps = 0;
  const keepTriMask = new Uint8Array(dff.tris.length);
  const kept = dff.tris.filter((t, ti) => {
    const m = matOf(t);
    const n = triN(t);
    if (STRIP_MATS.has(m)) {
      if ((m === "tunnel_128" || m === "rubble128hv") && n[2] > 0.65) {
        keepTriMask[ti] = 1;
        return true;
      }
      signs++;
      return false;
    }
    if (m === "block2") {
      const maxD = Math.max(
        Math.abs(planeD(t.a)),
        Math.abs(planeD(t.b)),
        Math.abs(planeD(t.c)),
      );
      if (
        Math.abs(n[2]) < 0.05 &&
        Math.abs(n[0] * hn[0] + n[1] * hn[1]) > 0.95 &&
        maxD < 0.6
      ) {
        caps++;
        return false;
      }
    }
    keepTriMask[ti] = 1;
    return true;
  });

  const isAsphaltMat = (m: string) => m.startsWith("road_");
  const isFloorMat = (m: string) =>
    m.startsWith("road_") || m === "tunnel_128" || m === "rubble128hv";

  let roadZ = -Infinity;
  const usedByFloor = new Uint8Array(w.length);
  for (const t of kept) {
    const m = matOf(t);
    const n = triN(t);
    if (isAsphaltMat(m)) {
      for (const i of [t.a, t.b, t.c]) {
        if (w[i][2] > roadZ) roadZ = w[i][2];
      }
    }
    if (isFloorMat(m) && n[2] > 0.65) {
      for (const i of [t.a, t.b, t.c]) {
        usedByFloor[i] = 1;
      }
    }
  }
  const verts = dff.verts.map((v) => [...v] as Vec3);
  let flattened = 0;
  for (let i = 0; i < verts.length; i++) {
    if (
      usedByFloor[i] &&
      Math.abs(roadZ - w[i][2]) < 0.45 &&
      Math.abs(w[i][2] - roadZ) > 0.002
    ) {
      verts[i][2] += roadZ - w[i][2];
      w[i][2] = roadZ;
      flattened++;
    }
  }

  // Patch the original vanilla DFF bytes in-place so RW chunk structure stays 100% intact
  const bytes = rawDffBytes
    ? patchVanillaDffInPlace(rawDffBytes, verts, keepTriMask)
    : _deps.serializeDff(
        { verts, uvs: dff.uvs, prelit: dff.prelit, tris: kept },
        spec.name,
        dff.matChunks,
      ).dff;

  // Compact vertices for COL regeneration
  const remap = new Map<number, number>();
  const outVerts: Vec3[] = [];
  const idx = (i: number) => {
    let r = remap.get(i);
    if (r === undefined) {
      r = outVerts.length;
      remap.set(i, r);
      outVerts.push(verts[i]);
    }
    return r;
  };
  const colFaces = kept.map((t) => ({
    a: idx(t.a),
    b: idx(t.c),
    c: idx(t.b),
    mat: 1,
    flag: 0,
  }));

  // Exact end frame from boundary edges lying on the end plane
  const edges = new Map<string, { a: number; b: number; n: number }>();
  for (const t of kept) {
    for (const [a, b] of [
      [t.a, t.b],
      [t.b, t.c],
      [t.c, t.a],
    ]) {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      const e = edges.get(k);
      if (e) e.n++;
      else edges.set(k, { a, b, n: 1 });
    }
  }
  const ring = [...edges.values()].filter(
    (e) =>
      e.n === 1 && Math.abs(planeD(e.a)) < 0.6 && Math.abs(planeD(e.b)) < 0.6,
  );
  if (ring.length !== 10) {
    throw new Error(
      `${spec.name}: expected 10 open-end ring edges, found ${ring.length}`,
    );
  }
  const floorVerts = new Set<number>();
  for (const e of ring) {
    for (const i of [e.a, e.b])
      if (Math.abs(w[i][2] - roadZ) < 0.05) floorVerts.add(i);
  }
  const perp: [number, number] = [-hn[1], hn[0]];
  let minL = Infinity,
    maxL = -Infinity,
    minI = -1,
    maxI = -1;
  for (const i of floorVerts) {
    const l =
      (w[i][0] - spec.center[0]) * perp[0] +
      (w[i][1] - spec.center[1]) * perp[1];
    if (l < minL) {
      minL = l;
      minI = i;
    }
    if (l > maxL) {
      maxL = l;
      maxI = i;
    }
  }
  if (minI < 0 || maxL - minL < 19 || maxL - minL > 22) {
    throw new Error(`${spec.name}: bad floor span ${(maxL - minL).toFixed(2)}`);
  }
  const cx = (w[minI][0] + w[maxI][0]) / 2,
    cy = (w[minI][1] + w[maxI][1]) / 2;
  let hx = -(w[maxI][1] - w[minI][1]),
    hy = w[maxI][0] - w[minI][0];
  const hl2 = Math.hypot(hx, hy);
  hx /= hl2;
  hy /= hl2;
  if (hx * hn[0] + hy * hn[1] < 0) {
    hx = -hx;
    hy = -hy;
  }

  const roadCols: number[] = [],
    wallCols: number[] = [];
  for (const t of kept) {
    const m = matOf(t);
    const list = isFloorMat(m) ? roadCols : m === "block2" ? wallCols : null;
    if (!list) continue;
    for (const i of [t.a, t.b, t.c]) list.push(dff.prelit[i] ?? 0xff808080);
  }

  const b2 = dff.mats.findIndex((m) => m.toLowerCase() === "block2");
  if (b2 < 0) throw new Error(`${spec.name}: BLOCK2 material missing`);

  return {
    name: spec.name,
    dff: bytes,
    colVerts: outVerts,
    colFaces,
    frame: { pos: [cx, cy, roadZ], heading: [hx, hy] },
    colors: { road: avgColor(roadCols), wall: avgColor(wallCols) },
    block2Chunk: dff.matChunks[b2],
    stats: `${spec.name}: stripped ${signs} sign/rubble + ${caps} cap tris, flattened ${flattened} floor verts, ${kept.length} tris kept, end @ (${cx.toFixed(2)}, ${cy.toFixed(2)}, ${roadZ.toFixed(2)}) heading (${hx.toFixed(3)}, ${hy.toFixed(3)})`,
  };
}
