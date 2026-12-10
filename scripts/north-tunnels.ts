/**
 * north-tunnels.ts
 *
 * Cleans the vanilla hill_tunnel1 / hill_tunnel2 DFFs (removes the rubble
 * skirts, "road closed" signs and the rear cap that seals the far end), and
 * regenerates matching collision. Also reports the exact open-end frame so
 * the swept tube in north-routes.ts joins flush.
 */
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
  let r = 0, g = 0, b = 0;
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

export function cleanTunnel(
  spec: TunnelSpec,
  dff: DffLike,
  deps: TunnelDeps,
): CleanTunnel {
  const hl = Math.hypot(spec.heading[0], spec.heading[1]);
  const hn: [number, number] = [spec.heading[0] / hl, spec.heading[1] / hl];
  const o = spec.origin;
  const w: Vec3[] = dff.verts.map((v) => [v[0] + o[0], v[1] + o[1], v[2] + o[2]]);
  const planeD = (i: number) =>
    (w[i][0] - spec.center[0]) * hn[0] + (w[i][1] - spec.center[1]) * hn[1];
  const triN = (t: { a: number; b: number; c: number }): Vec3 => {
    const A = w[t.a], B = w[t.b], C = w[t.c];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1;
    return [nx / L, ny / L, nz / L];
  };
  const matOf = (t: { mat: number }) => (dff.mats[t.mat] ?? "").toLowerCase();

  let signs = 0, caps = 0;
  const kept = dff.tris.filter((t) => {
    const m = matOf(t);
    const n = triN(t);
    if (STRIP_MATS.has(m)) {
      if ((m === "tunnel_128" || m === "rubble128hv") && n[2] > 0.65) {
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
    if (isAsphaltMat(m) && n[2] > 0.65) {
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

  // Compact vertices.
  const remap = new Map<number, number>();
  const outVerts: Vec3[] = [];
  const outUvs: [number, number][] = [];
  const outPrelit: number[] = [];
  const idx = (i: number) => {
    let r = remap.get(i);
    if (r === undefined) {
      r = outVerts.length;
      remap.set(i, r);
      outVerts.push(verts[i]);
      outUvs.push(dff.uvs[i] ?? [0, 0]);
      outPrelit.push(dff.prelit[i] ?? 0xffffffff);
    }
    return r;
  };
  const outTris = kept.map((t) => ({
    a: idx(t.a),
    b: idx(t.b),
    c: idx(t.c),
    mat: t.mat,
  }));
  const { dff: bytes } = deps.serializeDff(
    { verts: outVerts, uvs: outUvs, prelit: outPrelit, tris: outTris },
    spec.name,
    dff.matChunks,
  );

  // Exact end frame from boundary edges lying on the end plane.
  const edges = new Map<string, { a: number; b: number; n: number }>();
  for (const t of kept) {
    for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      const e = edges.get(k);
      if (e) e.n++;
      else edges.set(k, { a, b, n: 1 });
    }
  }
  const ring = [...edges.values()].filter(
    (e) => e.n === 1 && Math.abs(planeD(e.a)) < 0.6 && Math.abs(planeD(e.b)) < 0.6,
  );
  if (ring.length !== 10) {
    throw new Error(
      `${spec.name}: expected 10 open-end ring edges, found ${ring.length}`,
    );
  }
  const floorVerts = new Set<number>();
  for (const e of ring) {
    for (const i of [e.a, e.b]) if (Math.abs(w[i][2] - roadZ) < 0.05) floorVerts.add(i);
  }
  const perp: [number, number] = [-hn[1], hn[0]];
  let minL = Infinity, maxL = -Infinity, minI = -1, maxI = -1;
  for (const i of floorVerts) {
    const l = (w[i][0] - spec.center[0]) * perp[0] + (w[i][1] - spec.center[1]) * perp[1];
    if (l < minL) { minL = l; minI = i; }
    if (l > maxL) { maxL = l; maxI = i; }
  }
  if (minI < 0 || maxL - minL < 19 || maxL - minL > 22) {
    throw new Error(`${spec.name}: bad floor span ${(maxL - minL).toFixed(2)}`);
  }
  const cx = (w[minI][0] + w[maxI][0]) / 2, cy = (w[minI][1] + w[maxI][1]) / 2;
  // heading = perpendicular to (max - min) with sign matching nominal heading
  let hx = -(w[maxI][1] - w[minI][1]), hy = w[maxI][0] - w[minI][0];
  const hl2 = Math.hypot(hx, hy);
  hx /= hl2; hy /= hl2;
  if (hx * hn[0] + hy * hn[1] < 0) { hx = -hx; hy = -hy; }

  // Colours
  const roadCols: number[] = [], wallCols: number[] = [];
  for (const t of kept) {
    const m = matOf(t);
    const list = isFloorMat(m) ? roadCols : m === "block2" ? wallCols : null;
    if (!list) continue;
    for (const i of [t.a, t.b, t.c]) list.push(dff.prelit[i] ?? 0xff808080);
  }

  const b2 = dff.mats.findIndex((m) => m.toLowerCase() === "block2");
  if (b2 < 0) throw new Error(`${spec.name}: BLOCK2 material missing`);

  const colFaces = kept.map((t) => ({
    a: idx(t.a),
    b: idx(t.c),
    c: idx(t.b),
    mat: 1,
    flag: 0,
  }));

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
