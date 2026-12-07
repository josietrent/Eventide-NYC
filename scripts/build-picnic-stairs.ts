/**
 * build-picnic-stairs.ts
 *
 * Generates a monumental 6-flight chipped & cracked granite switchback staircase
 * ascending the Cedar Grove waterfront cliff (clif12, near (-241, 315)) up to
 * the Cedar Grove street sidewalk (rd_SrRoad2C50 around (-271.2, 334.0, 76.13m)):
 *   - Reuses cliffstairs.txd (ststone_tread, ststone_wall, ststone_chip)
 *   - data/models/gta3.img/picnicstairs.dff (ID 1274)
 *   - data/models/coll/generic.col          (picnicstairs COL entry)
 *   - data/maps/generic.IDE                 (registers ID 1274)
 *   - data/maps/landne/landne.ipl           (places picnicstairs at (-256.00, 310.00, 40.00))
 */

import { dirname, join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const RW_VER = 0x0800ffff;
const PICNIC_STAIRS_ID = 1274;
const PICNIC_STAIRS_ORIGIN: [number, number, number] = [-256.0, 310.0, 40.0];
const CLIF12_ORIGIN: [number, number, number] = [-253.273, 244.936, 31.2865];

const enc = new TextEncoder();
const dec = new TextDecoder();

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

function rwString(str: string): Uint8Array {
  const raw = enc.encode(str);
  const paddedLen = Math.max(4, Math.ceil((raw.length + 1) / 4) * 4);
  const buf = new Uint8Array(paddedLen);
  buf.set(raw);
  return rwChunk(0x02, buf);
}

function readGta3Dir(repoDir: string): string {
  const envText = Deno.readTextFileSync(join(repoDir, ".env"));
  const m = envText.match(/^GTA3=(.+)$/m);
  if (!m) throw new Error("GTA3 missing from .env");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isFile;
  } catch {
    return false;
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// Clif12 COL Raycaster (anchors retaining masonry piers cleanly into rock)
// ============================================================================
interface ColMesh {
  verts: [number, number, number][];
  faces: [number, number, number][];
}

function loadClif12ColMesh(gta3Dir: string): ColMesh {
  const src = Deno.readFileSync(
    join(gta3Dir, "data", "maps", "landne", "LANDne.col"),
  );
  const dv = new DataView(src.buffer);
  let p = 0;
  while (p + 8 <= src.length) {
    const sz = dv.getUint32(p + 4, true);
    const name = dec.decode(src.subarray(p + 8, p + 30)).replace(/\0.*/, "");
    if (name.toLowerCase() === "clif12") {
      const nSph = dv.getUint32(p + 72, true);
      const nBox = dv.getUint32(p + 80 + nSph * 20, true);
      const vOff = p + 84 + nSph * 20 + nBox * 28;
      const nV = dv.getUint32(vOff, true);
      const fOff = vOff + 4 + nV * 12;
      const nF = dv.getUint32(fOff, true);
      const verts: [number, number, number][] = [];
      for (let i = 0; i < nV; i++) {
        const q = vOff + 4 + i * 12;
        verts.push([
          dv.getFloat32(q, true),
          dv.getFloat32(q + 4, true),
          dv.getFloat32(q + 8, true),
        ]);
      }
      const faces: [number, number, number][] = [];
      for (let i = 0; i < nF; i++) {
        const q = fOff + 4 + i * 16;
        faces.push([
          dv.getUint32(q, true),
          dv.getUint32(q + 4, true),
          dv.getUint32(q + 8, true),
        ]);
      }
      return { verts, faces };
    }
    p += 8 + sz;
  }
  throw new Error("clif12 not found in $GTA3/data/maps/landne/LANDne.col");
}

function rayClif12Z(mesh: ColMesh, wx: number, wy: number): number | null {
  const lx = wx - CLIF12_ORIGIN[0];
  const ly = wy - CLIF12_ORIGIN[1];
  let best: number | null = null;
  for (const [ia, ib, ic] of mesh.faces) {
    const a = mesh.verts[ia];
    const b = mesh.verts[ib];
    const c = mesh.verts[ic];
    const v0x = c[0] - a[0];
    const v0y = c[1] - a[1];
    const v1x = b[0] - a[0];
    const v1y = b[1] - a[1];
    const v2x = lx - a[0];
    const v2y = ly - a[1];
    const d00 = v0x * v0x + v0y * v0y;
    const d01 = v0x * v1x + v0y * v1y;
    const d11 = v1x * v1x + v1y * v1y;
    const d20 = v2x * v0x + v2y * v0y;
    const d21 = v2x * v1x + v2y * v1y;
    const denom = d00 * d11 - d01 * d01;
    if (Math.abs(denom) < 1e-8) continue;
    const v = (d11 * d20 - d01 * d21) / denom;
    const w = (d00 * d21 - d01 * d20) / denom;
    const u = 1 - v - w;
    if (u >= -1e-4 && v >= -1e-4 && w >= -1e-4) {
      const z = CLIF12_ORIGIN[2] + u * a[2] + v * c[2] + w * b[2];
      if (best === null || z > best) best = z;
    }
  }
  return best;
}

function minClifZOverBox(
  mesh: ColMesh,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): number {
  let minZ = Infinity;
  for (let ix = 0; ix <= 4; ix++) {
    for (let iy = 0; iy <= 4; iy++) {
      const x = x0 + (x1 - x0) * (ix / 4);
      const y = y0 + (y1 - y0) * (iy / 4);
      const cz = rayClif12Z(mesh, x, y);
      if (cz !== null && cz < minZ) minZ = cz;
    }
  }
  return Number.isFinite(minZ) ? minZ : 0.0;
}

// ============================================================================
// World -> Local Helper & RW 3.3 Mesh Builder
// ============================================================================
function toLocal(wx: number, wy: number, wz: number): [number, number, number] {
  return [
    wx - PICNIC_STAIRS_ORIGIN[0],
    wy - PICNIC_STAIRS_ORIGIN[1],
    wz - PICNIC_STAIRS_ORIGIN[2],
  ];
}

interface MeshBuilder {
  verts: [number, number, number][];
  uvs: [number, number][];
  prelit: number[];
  tris: { a: number; b: number; c: number; mat: number }[];
}

function addTri(
  m: MeshBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  mat: number,
  c0: number,
  c1 = c0,
  c2 = c0,
) {
  const base = m.verts.length;
  m.verts.push(p0, p1, p2);
  m.uvs.push(uv0, uv1, uv2);
  m.prelit.push(c0, c1, c2);
  m.tris.push({ a: base, b: base + 1, c: base + 2, mat });
}

function addQuad(
  m: MeshBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  uv3: [number, number],
  mat: number,
  cTop: number,
  cBot = cTop,
) {
  const base = m.verts.length;
  m.verts.push(p0, p1, p2, p3);
  m.uvs.push(uv0, uv1, uv2, uv3);
  m.prelit.push(cTop, cTop, cBot, cBot);
  m.tris.push({ a: base, b: base + 1, c: base + 2, mat });
  m.tris.push({ a: base, b: base + 2, c: base + 3, mat });
}

/** Right-handed world AABB with outward CCW faces. */
function addWorldBox(
  m: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  topMat: number,
  sideMat: number,
  uvScale = 1.8,
  colTop = 0xffdad6ce,
  colSide = 0xffb8b4ac,
  colBot = 0xff706e6a,
  includeBottom = false,
) {
  const p000 = toLocal(x0, y0, z0);
  const p100 = toLocal(x1, y0, z0);
  const p110 = toLocal(x1, y1, z0);
  const p010 = toLocal(x0, y1, z0);
  const p001 = toLocal(x0, y0, z1);
  const p101 = toLocal(x1, y0, z1);
  const p111 = toLocal(x1, y1, z1);
  const p011 = toLocal(x0, y1, z1);

  const du = (x1 - x0) / uvScale;
  const dv = (y1 - y0) / uvScale;
  const dz = (z1 - z0) / uvScale;

  addQuad(
    m,
    p001,
    p101,
    p111,
    p011,
    [0, 0],
    [du, 0],
    [du, dv],
    [0, dv],
    topMat,
    colTop,
  );
  if (includeBottom) {
    addQuad(
      m,
      p000,
      p010,
      p110,
      p100,
      [0, 0],
      [0, dv],
      [du, dv],
      [du, 0],
      sideMat,
      colBot,
    );
  }
  addQuad(
    m,
    p001,
    p000,
    p100,
    p101,
    [0, 0],
    [0, dz],
    [du, dz],
    [du, 0],
    sideMat,
    colSide,
    colBot,
  );
  addQuad(
    m,
    p111,
    p110,
    p010,
    p011,
    [0, 0],
    [0, dz],
    [du, dz],
    [du, 0],
    sideMat,
    colSide,
    colBot,
  );
  addQuad(
    m,
    p011,
    p010,
    p000,
    p001,
    [0, 0],
    [0, dz],
    [dv, dz],
    [dv, 0],
    sideMat,
    colSide,
    colBot,
  );
  addQuad(
    m,
    p101,
    p100,
    p110,
    p111,
    [0, 0],
    [0, dz],
    [dv, dz],
    [dv, 0],
    sideMat,
    colSide,
    colBot,
  );
}

/**
 * Right-handed sloped prism over yMin < yMax, where top Z varies linearly
 * from zTopAtYMin to zTopAtYMax and bottom varies from zBotAtYMin to zBotAtYMax.
 */
function addSlopedYBox(
  m: MeshBuilder,
  x0: number,
  x1: number,
  yMin: number,
  yMax: number,
  zBotAtYMin: number,
  zTopAtYMin: number,
  zTopAtYMax: number,
  topMat: number,
  sideMat: number,
  uvScale = 2.0,
  zBotAtYMax = zBotAtYMin,
  includeBottom = false,
  colTop = 0xffdad6ce,
  colSide = 0xffb8b4ac,
  colBot = 0xff706e6a,
) {
  const p000 = toLocal(x0, yMin, zBotAtYMin);
  const p100 = toLocal(x1, yMin, zBotAtYMin);
  const p110 = toLocal(x1, yMax, zBotAtYMax);
  const p010 = toLocal(x0, yMax, zBotAtYMax);
  const p001 = toLocal(x0, yMin, zTopAtYMin);
  const p101 = toLocal(x1, yMin, zTopAtYMin);
  const p111 = toLocal(x1, yMax, zTopAtYMax);
  const p011 = toLocal(x0, yMax, zTopAtYMax);

  const du = (x1 - x0) / uvScale;
  const dv = Math.hypot(yMax - yMin, zTopAtYMax - zTopAtYMin) / uvScale;
  const dvBot = Math.hypot(yMax - yMin, zBotAtYMax - zBotAtYMin) / uvScale;
  const dzMin = (zTopAtYMin - zBotAtYMin) / uvScale;
  const dzMax = (zTopAtYMax - zBotAtYMax) / uvScale;
  const dvFlat = (yMax - yMin) / uvScale;

  // Sloped top (+Z normal component)
  addQuad(
    m,
    p001,
    p101,
    p111,
    p011,
    [0, 0],
    [du, 0],
    [du, dv],
    [0, dv],
    topMat,
    colTop,
  );
  if (includeBottom) {
    addQuad(
      m,
      p000,
      p010,
      p110,
      p100,
      [0, 0],
      [0, dvBot],
      [du, dvBot],
      [du, 0],
      sideMat,
      colBot,
    );
  }
  // South (-Y)
  addQuad(
    m,
    p001,
    p000,
    p100,
    p101,
    [0, 0],
    [0, dzMin],
    [du, dzMin],
    [du, 0],
    sideMat,
    colSide,
    colBot,
  );
  // North (+Y)
  addQuad(
    m,
    p111,
    p110,
    p010,
    p011,
    [0, 0],
    [0, dzMax],
    [du, dzMax],
    [du, 0],
    sideMat,
    colSide,
    colBot,
  );
  // West (-X): top vertices p011 -> p010 -> p000 -> p001
  addQuad(
    m,
    p011,
    p010,
    p000,
    p001,
    [0, 0],
    [0, dzMax],
    [dvFlat, dzMin],
    [dvFlat, 0],
    sideMat,
    colSide,
    colBot,
  );
  // East (+X): top vertices p101 -> p100 -> p110 -> p111
  addQuad(
    m,
    p101,
    p100,
    p110,
    p111,
    [0, 0],
    [0, dzMin],
    [dvFlat, dzMax],
    [dvFlat, 0],
    sideMat,
    colSide,
    colBot,
  );
}

/**
 * Adds a chipped & cracked stone step slab along +/-Y direction.
 */
function addChippedSwitchbackStep(
  m: MeshBuilder,
  x0: number,
  x1: number,
  yFront: number,
  yBack: number,
  dirY: 1 | -1,
  zBot: number,
  zTop: number,
  chipW: number,
  chipE: number,
  notchX: number,
  notchSize: number,
  zTilt: number,
) {
  const matTread = 0;
  const matWall = 1;
  const matChip = 2;
  const UV = 1.6;
  const spanX = x1 - x0;
  const runY = Math.abs(yBack - yFront);
  const du = spanX / UV;
  const dv = runY / UV;
  const dz = (zTop - zBot) / UV;

  const zW = zTop + zTilt * 0.5;
  const zE = zTop - zTilt * 0.5;
  const zAt = (x: number) => zW + ((x - x0) / spanX) * (zE - zW);

  const cW = Math.min(0.42, Math.max(0, chipW));
  const cE = Math.min(0.42, Math.max(0, chipE));
  const xBevelW = x0 + cW;
  const xBevelE = x1 - cE;
  const ySideW = cW > 0.01 ? yFront + dirY * cW * 0.72 : yFront;
  const ySideE = cE > 0.01 ? yFront + dirY * cE * 0.72 : yFront;

  const triUp = (
    pW: [number, number, number],
    pE: [number, number, number],
    pBack: [number, number, number],
    uvW: [number, number],
    uvE: [number, number],
    uvBack: [number, number],
    mat: number,
    col: number,
  ) => {
    if (dirY === 1) {
      addTri(m, pW, pE, pBack, uvW, uvE, uvBack, mat, col);
    } else {
      addTri(m, pE, pW, pBack, uvE, uvW, uvBack, mat, col);
    }
  };
  const quadRiser = (
    topA: [number, number, number],
    topB: [number, number, number],
    botB: [number, number, number],
    botA: [number, number, number],
    lenU: number,
    mat: number,
    cT: number,
    cB: number,
  ) => {
    if (dirY === 1) {
      addQuad(
        m,
        topA,
        botA,
        botB,
        topB,
        [0, 0],
        [0, dz],
        [lenU / UV, dz],
        [lenU / UV, 0],
        mat,
        cT,
        cB,
      );
    } else {
      addQuad(
        m,
        topA,
        topB,
        botB,
        botA,
        [0, 0],
        [lenU / UV, 0],
        [lenU / UV, dz],
        [0, dz],
        mat,
        cT,
        cB,
      );
    }
  };

  const bW = toLocal(x0, yBack, zAt(x0));
  const bE = toLocal(x1, yBack, zAt(x1));
  const fW_bev = toLocal(xBevelW, yFront, zAt(xBevelW));
  const fW_side = toLocal(x0, ySideW, zAt(x0));
  const fE_bev = toLocal(xBevelE, yFront, zAt(xBevelE));
  const fE_side = toLocal(x1, ySideE, zAt(x1));

  if (notchSize > 0.04) {
    const midX = Math.max(xBevelW + 0.35, Math.min(xBevelE - 0.35, notchX));
    const nHalf = notchSize * 0.62;
    const nW = Math.max(xBevelW + 0.06, midX - nHalf);
    const nE = Math.min(xBevelE - 0.06, midX + nHalf);
    const bMid = toLocal(midX, yBack, zAt(midX));
    const pNW = toLocal(nW, yFront, zAt(nW));
    const pNE = toLocal(nE, yFront, zAt(nE));
    const nTip = toLocal(midX, yFront + dirY * notchSize, zAt(midX) - 0.025);

    triUp(
      fW_bev,
      pNW,
      bMid,
      [cW / UV, 0],
      [(nW - x0) / UV, 0],
      [(midX - x0) / UV, dv],
      matTread,
      0xffdedad2,
    );
    triUp(
      fW_bev,
      bMid,
      bW,
      [cW / UV, 0],
      [(midX - x0) / UV, dv],
      [0, dv],
      matTread,
      0xffd6d2ca,
    );
    if (cW > 0.01) {
      triUp(
        fW_side,
        fW_bev,
        bW,
        [0, (cW * 0.72) / UV],
        [cW / UV, 0],
        [0, dv],
        matTread,
        0xffd8d4cc,
      );
    }

    triUp(
      pNW,
      pNE,
      nTip,
      [0, 0],
      [0.22, 0.05],
      [0.11, 0.2],
      matChip,
      0xffebe6dc,
    );
    triUp(
      pNW,
      nTip,
      bMid,
      [0, 0],
      [0.11, 0.2],
      [0.3, 0.5],
      matTread,
      0xffccc6bc,
    );
    triUp(
      nTip,
      pNE,
      bMid,
      [0.11, 0.2],
      [0.22, 0.05],
      [0.3, 0.5],
      matTread,
      0xffccc6bc,
    );

    triUp(
      pNE,
      fE_bev,
      bE,
      [(nE - x0) / UV, 0],
      [(xBevelE - x0) / UV, 0],
      [du, dv],
      matTread,
      0xffdad6ce,
    );
    triUp(
      pNE,
      bE,
      bMid,
      [(nE - x0) / UV, 0],
      [du, dv],
      [(midX - x0) / UV, dv],
      matTread,
      0xffdad6ce,
    );
    if (cE > 0.01) {
      triUp(
        fE_bev,
        fE_side,
        bE,
        [(xBevelE - x0) / UV, 0],
        [du, (cE * 0.72) / UV],
        [du, dv],
        matTread,
        0xffd2cec6,
      );
    }

    const botW = toLocal(xBevelW, yFront, zBot);
    const botNW = toLocal(nW, yFront, zBot);
    const botTip = toLocal(midX, yFront + dirY * notchSize * 0.45, zBot);
    const botNE = toLocal(nE, yFront, zBot);
    const botE = toLocal(xBevelE, yFront, zBot);

    quadRiser(
      fW_bev,
      pNW,
      botNW,
      botW,
      nW - xBevelW,
      matWall,
      0xffc6c2ba,
      0xff807c76,
    );
    quadRiser(
      pNW,
      nTip,
      botTip,
      botNW,
      notchSize,
      matChip,
      0xffe4dfd6,
      0xffa6a096,
    );
    quadRiser(
      nTip,
      pNE,
      botNE,
      botTip,
      notchSize,
      matChip,
      0xffded8ce,
      0xff9e988e,
    );
    quadRiser(
      pNE,
      fE_bev,
      botE,
      botNE,
      xBevelE - nE,
      matWall,
      0xffc6c2ba,
      0xff807c76,
    );
  } else {
    triUp(
      fW_bev,
      fE_bev,
      bE,
      [cW / UV, 0],
      [(xBevelE - x0) / UV, 0],
      [du, dv],
      matTread,
      0xffdcd8d0,
    );
    triUp(
      fW_bev,
      bE,
      bW,
      [cW / UV, 0],
      [du, dv],
      [0, dv],
      matTread,
      0xffdad6ce,
    );
    if (cW > 0.01) {
      triUp(
        fW_side,
        fW_bev,
        bW,
        [0, (cW * 0.72) / UV],
        [cW / UV, 0],
        [0, dv],
        matTread,
        0xffd8d4cc,
      );
    }
    if (cE > 0.01) {
      triUp(
        fE_bev,
        fE_side,
        bE,
        [(xBevelE - x0) / UV, 0],
        [du, (cE * 0.72) / UV],
        [du, dv],
        matTread,
        0xffd4d0c8,
      );
    }
    const botW = toLocal(xBevelW, yFront, zBot);
    const botE = toLocal(xBevelE, yFront, zBot);
    quadRiser(
      fW_bev,
      fE_bev,
      botE,
      botW,
      xBevelE - xBevelW,
      matWall,
      0xffc6c2ba,
      0xff807c76,
    );
  }

  if (cW > 0.01) {
    const botSide = toLocal(x0, ySideW, zBot);
    const botBev = toLocal(xBevelW, yFront, zBot);
    const botBack = toLocal(x0, yBack, zBot);
    if (dirY === 1) {
      addQuad(
        m,
        fW_side,
        botSide,
        botBev,
        fW_bev,
        [0, 0],
        [0, dz],
        [0.25, dz],
        [0.25, 0],
        matChip,
        0xffece6dc,
        0xffaaa49a,
      );
      addQuad(
        m,
        bW,
        botBack,
        botSide,
        fW_side,
        [0, 0],
        [0, dz],
        [dv, dz],
        [dv, 0],
        matWall,
        0xffbab6ae,
        0xff787470,
      );
    } else {
      addQuad(
        m,
        fW_bev,
        botBev,
        botSide,
        fW_side,
        [0, 0],
        [0, dz],
        [0.25, dz],
        [0.25, 0],
        matChip,
        0xffece6dc,
        0xffaaa49a,
      );
      addQuad(
        m,
        fW_side,
        botSide,
        botBack,
        bW,
        [0, 0],
        [0, dz],
        [dv, dz],
        [dv, 0],
        matWall,
        0xffbab6ae,
        0xff787470,
      );
    }
  }
  if (cE > 0.01) {
    const botSide = toLocal(x1, ySideE, zBot);
    const botBev = toLocal(xBevelE, yFront, zBot);
    const botBack = toLocal(x1, yBack, zBot);
    if (dirY === 1) {
      addQuad(
        m,
        fE_bev,
        botBev,
        botSide,
        fE_side,
        [0, 0],
        [0, dz],
        [0.25, dz],
        [0.25, 0],
        matChip,
        0xffebe5db,
        0xffa8a298,
      );
      addQuad(
        m,
        fE_side,
        botSide,
        botBack,
        bE,
        [0, 0],
        [0, dz],
        [dv, dz],
        [dv, 0],
        matWall,
        0xffbab6ae,
        0xff787470,
      );
    } else {
      addQuad(
        m,
        fE_side,
        botSide,
        botBev,
        fE_bev,
        [0, 0],
        [0, dz],
        [0.25, dz],
        [0.25, 0],
        matChip,
        0xffebe5db,
        0xffa8a298,
      );
      addQuad(
        m,
        bE,
        botBack,
        botSide,
        fE_side,
        [0, 0],
        [0, dz],
        [dv, dz],
        [dv, 0],
        matWall,
        0xffbab6ae,
        0xff787470,
      );
    }
  }
}

// ============================================================================
// Geometry Specification (6-Flight Switchback up clif12 to Cedar Grove)
// ============================================================================
interface FlightSpec {
  xc: number;
  yStart: number;
  yEnd: number;
  zStart: number;
  zEnd: number;
  steps: number;
  parapetWest: boolean;
  parapetEast: boolean;
}

const FLIGHTS: FlightSpec[] = [
  {
    xc: -242.0,
    yStart: 313.5,
    yEnd: 287.5,
    zStart: 2.52,
    zEnd: 15.0,
    steps: 46,
    parapetWest: true,
    parapetEast: true,
  },
  {
    xc: -246.8,
    yStart: 287.5,
    yEnd: 315.5,
    zStart: 15.0,
    zEnd: 28.5,
    steps: 50,
    parapetWest: true,
    parapetEast: true,
  },
  {
    xc: -251.6,
    yStart: 315.5,
    yEnd: 289.5,
    zStart: 28.5,
    zEnd: 41.5,
    steps: 48,
    parapetWest: true,
    parapetEast: true,
  },
  {
    xc: -256.4,
    yStart: 289.5,
    yEnd: 315.5,
    zStart: 41.5,
    zEnd: 55.0,
    steps: 48,
    parapetWest: true,
    parapetEast: true,
  },
  {
    xc: -261.2,
    yStart: 315.5,
    yEnd: 300.0,
    zStart: 55.0,
    zEnd: 62.6,
    steps: 28,
    parapetWest: true,
    parapetEast: true,
  },
  {
    xc: -266.2,
    yStart: 300.0,
    yEnd: 332.5,
    zStart: 62.6,
    zEnd: 77.5,
    steps: 56,
    parapetWest: true,
    parapetEast: true,
  },
];

interface LandingSpec {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z: number;
  wallNorth?: boolean;
  wallSouth?: boolean;
  wallEast?: boolean;
  wallWest?: boolean;
  /** Optional center turnaround balustrade bridging inner parapet faces on open end. */
  centerWall?: { x0: number; x1: number; y0: number; y1: number };
}

const LANDINGS: LandingSpec[] = [
  {
    x0: -248.1,
    x1: -240.7,
    y0: 284.3,
    y1: 287.5,
    z: 15.0,
    wallSouth: true,
    wallEast: true,
    wallWest: true,
    centerWall: { x0: -245.15, x1: -243.65, y0: 287.5, y1: 287.85 },
  },
  {
    x0: -252.9,
    x1: -245.5,
    y0: 315.5,
    y1: 318.7,
    z: 28.5,
    wallNorth: true,
    wallEast: true,
    wallWest: true,
    centerWall: { x0: -249.95, x1: -248.45, y0: 315.15, y1: 315.5 },
  },
  {
    x0: -257.7,
    x1: -250.3,
    y0: 286.3,
    y1: 289.5,
    z: 41.5,
    wallSouth: true,
    wallEast: true,
    wallWest: true,
    centerWall: { x0: -254.75, x1: -253.25, y0: 289.5, y1: 289.85 },
  },
  {
    x0: -262.5,
    x1: -255.1,
    y0: 315.5,
    y1: 318.7,
    z: 55.0,
    wallNorth: true,
    wallEast: true,
    wallWest: true,
    centerWall: { x0: -259.55, x1: -258.05, y0: 315.15, y1: 315.5 },
  },
  {
    x0: -267.5,
    x1: -259.9,
    y0: 296.8,
    y1: 300.0,
    z: 62.6,
    wallSouth: true,
    wallEast: true,
    wallWest: true,
    centerWall: { x0: -264.55, x1: -262.85, y0: 300.0, y1: 300.35 },
  },
];

const HALF_TREAD = 1.3; // 2.60 m walking width
const WALL_W = 0.35;

interface ColMeshFace {
  a: number;
  b: number;
  c: number;
  mat: number;
  flag: number;
}

function addWorldColQuad(
  verts: [number, number, number][],
  faces: ColMeshFace[],
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  mat: number,
) {
  const base = verts.length;
  verts.push(p0, p1, p2, p3);
  faces.push({ a: base + 0, b: base + 2, c: base + 1, mat, flag: 0 });
  faces.push({ a: base + 0, b: base + 3, c: base + 2, mat, flag: 0 });
}

function addWorldColBoxSidesAndTop(
  verts: [number, number, number][],
  faces: ColMeshFace[],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  mat: number,
) {
  const p000 = toLocal(x0, y0, z0);
  const p100 = toLocal(x1, y0, z0);
  const p110 = toLocal(x1, y1, z0);
  const p010 = toLocal(x0, y1, z0);
  const p001 = toLocal(x0, y0, z1);
  const p101 = toLocal(x1, y0, z1);
  const p111 = toLocal(x1, y1, z1);
  const p011 = toLocal(x0, y1, z1);
  addWorldColQuad(verts, faces, p001, p101, p111, p011, mat);
  addWorldColQuad(verts, faces, p001, p000, p100, p101, mat);
  addWorldColQuad(verts, faces, p111, p110, p010, p011, mat);
  addWorldColQuad(verts, faces, p011, p010, p000, p001, mat);
  addWorldColQuad(verts, faces, p101, p100, p110, p111, mat);
}

// ============================================================================
// Build Switchback DFF + COL Together With clif12 Foundation Anchoring
// ============================================================================
function buildSwitchbackAssets(clif12: ColMesh): {
  dff: Uint8Array;
  colEntry: Uint8Array;
  vertCount: number;
  triCount: number;
  colFaceCount: number;
  minWalkClearance: number;
} {
  const m: MeshBuilder = { verts: [], uvs: [], prelit: [], tris: [] };
  const colVerts: [number, number, number][] = [];
  const colFaces: ColMeshFace[] = [];
  const SURF_STONE = 1;
  const rng = mulberry32(20261207);

  let minWalkClearance = Infinity;
  const checkClearance = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    walkZ: number,
  ) => {
    for (const x of [x0, (x0 + x1) * 0.5, x1]) {
      for (const y of [y0, (y0 + y1) * 0.5, y1]) {
        const cz = rayClif12Z(clif12, x, y);
        if (cz !== null) {
          const d = walkZ - cz;
          if (d < minWalkClearance) minWalkClearance = d;
        }
      }
    }
  };

  // 1. Bottom Entry Apron (X=-243.30..-238.55, Y=313.50..316.70, Z=2.52 -> 2.42 onto lawn)
  addWorldBox(m, -243.3, -240.7, 313.5, 316.7, 0.5, 2.52, 0, 1, 1.6);
  addWorldBox(m, -240.72, -239.35, 313.5, 316.7, 0.5, 2.49, 0, 1, 1.6);
  addWorldBox(m, -239.38, -238.55, 313.5, 316.7, 0.5, 2.42, 0, 2, 1.5);
  addWorldBox(m, -243.65, -239.35, 316.7, 317.05, 0.5, 3.26, 0, 1, 1.8);
  addWorldBox(m, -243.65, -239.35, 316.67, 317.08, 3.26, 3.36, 0, 2, 1.4);
  addWorldBox(m, -243.65, -243.3, 313.5, 316.7, 0.5, 3.26, 0, 1, 1.8);
  addWorldBox(m, -243.68, -243.27, 313.5, 316.73, 3.26, 3.36, 0, 2, 1.4);

  addWorldColQuad(
    colVerts,
    colFaces,
    toLocal(-243.3, 313.5, 2.52),
    toLocal(-239.35, 313.5, 2.49),
    toLocal(-239.35, 316.7, 2.49),
    toLocal(-243.3, 316.7, 2.52),
    SURF_STONE,
  );
  addWorldColQuad(
    colVerts,
    colFaces,
    toLocal(-239.35, 313.5, 2.49),
    toLocal(-238.5, 313.5, 2.38),
    toLocal(-238.5, 316.7, 2.38),
    toLocal(-239.35, 316.7, 2.49),
    SURF_STONE,
  );
  addWorldColBoxSidesAndTop(
    colVerts,
    colFaces,
    -243.65,
    -239.35,
    316.7,
    317.05,
    0.5,
    3.36,
    SURF_STONE,
  );
  addWorldColBoxSidesAndTop(
    colVerts,
    colFaces,
    -243.65,
    -243.3,
    313.5,
    316.7,
    0.5,
    3.36,
    SURF_STONE,
  );

  // 2. Build all 6 stair flights
  for (let fi = 0; fi < FLIGHTS.length; fi++) {
    const F = FLIGHTS[fi];
    const dirY: 1 | -1 = F.yEnd > F.yStart ? 1 : -1;
    const x0 = F.xc - HALF_TREAD;
    const x1 = F.xc + HALF_TREAD;
    const run = F.yEnd - F.yStart;
    const rise = F.zEnd - F.zStart;
    const stepRun = run / F.steps;
    const stepRise = rise / F.steps;

    // Chipped stone steps
    for (let s = 0; s < F.steps; s++) {
      const yF = F.yStart + s * stepRun - dirY * 0.025;
      const yB = F.yStart + (s + 1) * stepRun + dirY * 0.03;
      const zTop = F.zStart + (s + 1) * stepRise;
      const zBot = zTop - 0.34;

      const r0 = rng();
      const r1 = rng();
      const r2 = rng();
      const r3 = rng();
      const chipW = r0 > 0.58 ? 0.09 + r0 * 0.16 : 0;
      const chipE = r1 > 0.6 ? 0.09 + r1 * 0.15 : 0;
      const notchX = x0 + 0.5 + r2 * 1.6;
      const notchSize = r2 > 0.65 ? 0.11 + r3 * 0.12 : 0;
      const tilt = (r3 - 0.5) * 0.02;

      addChippedSwitchbackStep(
        m,
        x0,
        x1,
        yF,
        yB,
        dirY,
        zBot,
        zTop,
        chipW,
        chipE,
        notchX,
        notchSize,
        tilt,
      );

      if (s % 4 === 0) {
        const yMid = (yF + yB) * 0.5;
        checkClearance(x0, x1, yMid, yMid, zTop);
      }
    }

    // Sloped ashlar retaining stringer underneath flight (tucked -0.18m inside step bottoms)
    // and anchored cleanly below clif12 rock so zero gaps ever appear underneath any step!
    const yMin = Math.min(F.yStart, F.yEnd);
    const yMax = Math.max(F.yStart, F.yEnd);
    const zAtYMin = (F.yEnd > F.yStart ? F.zStart : F.zEnd) - 0.18;
    const zAtYMax = (F.yEnd > F.yStart ? F.zEnd : F.zStart) - 0.18;
    const minRockFlight = minClifZOverBox(
      clif12,
      x0 - WALL_W,
      x1 + WALL_W,
      yMin,
      yMax,
    );
    const pierBotZ = Math.min(F.zStart - 2.5, minRockFlight - 3.0);
    addSlopedYBox(
      m,
      x0 - WALL_W,
      x1 + WALL_W,
      yMin,
      yMax,
      pierBotZ,
      zAtYMin,
      zAtYMax,
      1,
      1,
      2.2,
    );

    // Sloped stone parapets (+0.78m above tread slope) + sloped coping cap (+0.78m..+0.88m)
    const zSlopeMin = F.yEnd > F.yStart ? F.zStart : F.zEnd;
    const zSlopeMax = F.yEnd > F.yStart ? F.zEnd : F.zStart;
    for (const [wx0, wx1, enabled] of [
      [x0 - WALL_W, x0, F.parapetWest] as const,
      [x1, x1 + WALL_W, F.parapetEast] as const,
    ]) {
      if (!enabled) continue;
      addSlopedYBox(
        m,
        wx0,
        wx1,
        yMin,
        yMax,
        zSlopeMin - 0.35,
        zSlopeMin + 0.78,
        zSlopeMax + 0.78,
        0,
        1,
        1.8,
        zSlopeMax - 0.35,
      );
      // Coping cap along sloped parapet top (clean 0.10m overhang slab)
      addSlopedYBox(
        m,
        wx0 - 0.025,
        wx1 + 0.025,
        yMin,
        yMax,
        zSlopeMin + 0.78,
        zSlopeMin + 0.88,
        zSlopeMax + 0.88,
        0,
        2,
        1.4,
        zSlopeMax + 0.78,
        true,
      );
    }

    // Smooth walkable sloped ramp COL for the flight (+ parapet barrier walls in COL)
    const pStartW = toLocal(x0, F.yStart, F.zStart);
    const pStartE = toLocal(x1, F.yStart, F.zStart);
    const pEndE = toLocal(x1, F.yEnd, F.zEnd);
    const pEndW = toLocal(x0, F.yEnd, F.zEnd);
    if (dirY === 1) {
      addWorldColQuad(
        colVerts,
        colFaces,
        pStartW,
        pStartE,
        pEndE,
        pEndW,
        SURF_STONE,
      );
    } else {
      addWorldColQuad(
        colVerts,
        colFaces,
        pEndW,
        pEndE,
        pStartE,
        pStartW,
        SURF_STONE,
      );
    }

    const zBaseCol = Math.min(F.zStart - 2.0, minRockFlight - 1.5);
    for (const [wx0, wx1, enabled] of [
      [x0 - WALL_W, x0, F.parapetWest] as const,
      [x1, x1 + WALL_W, F.parapetEast] as const,
    ]) {
      if (!enabled) continue;
      const tSW = toLocal(wx0, F.yStart, F.zStart + 0.88);
      const tSE = toLocal(wx1, F.yStart, F.zStart + 0.88);
      const tEE = toLocal(wx1, F.yEnd, F.zEnd + 0.88);
      const tEW = toLocal(wx0, F.yEnd, F.zEnd + 0.88);
      if (dirY === 1) {
        addWorldColQuad(colVerts, colFaces, tSW, tSE, tEE, tEW, SURF_STONE);
      } else {
        addWorldColQuad(colVerts, colFaces, tEW, tEE, tSE, tSW, SURF_STONE);
      }
      addWorldColQuad(
        colVerts,
        colFaces,
        toLocal(wx0, yMax, dirY === 1 ? F.zEnd + 0.88 : F.zStart + 0.88),
        toLocal(wx0, yMax, zBaseCol),
        toLocal(wx0, yMin, zBaseCol),
        toLocal(wx0, yMin, dirY === 1 ? F.zStart + 0.88 : F.zEnd + 0.88),
        SURF_STONE,
      );
      addWorldColQuad(
        colVerts,
        colFaces,
        toLocal(wx1, yMin, dirY === 1 ? F.zStart + 0.88 : F.zEnd + 0.88),
        toLocal(wx1, yMin, zBaseCol),
        toLocal(wx1, yMax, zBaseCol),
        toLocal(wx1, yMax, dirY === 1 ? F.zEnd + 0.88 : F.zStart + 0.88),
        SURF_STONE,
      );
    }
  }

  // 3. Build Turn Landings L1..L5
  for (const L of LANDINGS) {
    checkClearance(L.x0, L.x1, L.y0, L.y1, L.z);
    const minRock = minClifZOverBox(
      clif12,
      L.x0 - WALL_W,
      L.x1 + WALL_W,
      L.y0 - WALL_W,
      L.y1 + WALL_W,
    );
    const zBot = Math.min(L.z - 4.0, minRock - 3.0);

    const xMid = (L.x0 + L.x1) * 0.5;
    addWorldBox(m, L.x0, xMid - 0.015, L.y0, L.y1, zBot, L.z, 0, 1, 1.7);
    addWorldBox(m, xMid + 0.015, L.x1, L.y0, L.y1, zBot, L.z + 0.02, 0, 1, 1.7);
    addWorldBox(
      m,
      xMid - 0.025,
      xMid + 0.025,
      L.y0,
      L.y1,
      zBot,
      L.z - 0.02,
      1,
      1,
      1.5,
      0xff62605c,
    );

    addWorldColQuad(
      colVerts,
      colFaces,
      toLocal(L.x0, L.y0, L.z),
      toLocal(L.x1, L.y0, L.z),
      toLocal(L.x1, L.y1, L.z),
      toLocal(L.x0, L.y1, L.z),
      SURF_STONE,
    );

    const pTop = L.z + 0.88;
    if (L.wallNorth) {
      addWorldBox(
        m,
        L.x0 - WALL_W,
        L.x1 + WALL_W,
        L.y1,
        L.y1 + WALL_W,
        zBot,
        pTop - 0.1,
        0,
        1,
        1.8,
      );
      addWorldBox(
        m,
        L.x0 - WALL_W - 0.03,
        L.x1 + WALL_W + 0.03,
        L.y1 - 0.02,
        L.y1 + WALL_W + 0.03,
        pTop - 0.1,
        pTop,
        0,
        2,
        1.4,
      );
      addWorldColBoxSidesAndTop(
        colVerts,
        colFaces,
        L.x0 - WALL_W,
        L.x1 + WALL_W,
        L.y1,
        L.y1 + WALL_W,
        zBot,
        pTop,
        SURF_STONE,
      );
    }
    if (L.wallSouth) {
      addWorldBox(
        m,
        L.x0 - WALL_W,
        L.x1 + WALL_W,
        L.y0 - WALL_W,
        L.y0,
        zBot,
        pTop - 0.1,
        0,
        1,
        1.8,
      );
      addWorldBox(
        m,
        L.x0 - WALL_W - 0.03,
        L.x1 + WALL_W + 0.03,
        L.y0 - WALL_W - 0.03,
        L.y0 + 0.02,
        pTop - 0.1,
        pTop,
        0,
        2,
        1.4,
      );
      addWorldColBoxSidesAndTop(
        colVerts,
        colFaces,
        L.x0 - WALL_W,
        L.x1 + WALL_W,
        L.y0 - WALL_W,
        L.y0,
        zBot,
        pTop,
        SURF_STONE,
      );
    }
    if (L.wallEast) {
      addWorldBox(
        m,
        L.x1,
        L.x1 + WALL_W,
        L.y0,
        L.y1,
        zBot,
        pTop - 0.1,
        0,
        1,
        1.8,
      );
      addWorldBox(
        m,
        L.x1 - 0.02,
        L.x1 + WALL_W + 0.03,
        L.y0 - 0.02,
        L.y1 + 0.02,
        pTop - 0.1,
        pTop,
        0,
        2,
        1.4,
      );
      addWorldColBoxSidesAndTop(
        colVerts,
        colFaces,
        L.x1,
        L.x1 + WALL_W,
        L.y0,
        L.y1,
        zBot,
        pTop,
        SURF_STONE,
      );
    }
    if (L.wallWest) {
      addWorldBox(
        m,
        L.x0 - WALL_W,
        L.x0,
        L.y0,
        L.y1,
        zBot,
        pTop - 0.1,
        0,
        1,
        1.8,
      );
      addWorldBox(
        m,
        L.x0 - WALL_W - 0.03,
        L.x0 + 0.02,
        L.y0 - 0.02,
        L.y1 + 0.02,
        pTop - 0.1,
        pTop,
        0,
        2,
        1.4,
      );
      addWorldColBoxSidesAndTop(
        colVerts,
        colFaces,
        L.x0 - WALL_W,
        L.x0,
        L.y0,
        L.y1,
        zBot,
        pTop,
        SURF_STONE,
      );
    }
    if (L.centerWall) {
      const cw = L.centerWall;
      addWorldBox(m, cw.x0, cw.x1, cw.y0, cw.y1, zBot, pTop - 0.1, 0, 1, 1.8);
      addWorldBox(
        m,
        cw.x0 - 0.03,
        cw.x1 + 0.03,
        cw.y0 - 0.03,
        cw.y1 + 0.03,
        pTop - 0.1,
        pTop,
        0,
        2,
        1.4,
      );
      addWorldColBoxSidesAndTop(
        colVerts,
        colFaces,
        cw.x0,
        cw.x1,
        cw.y0,
        cw.y1,
        zBot,
        pTop,
        SURF_STONE,
      );
    }
  }

  // 4. Top Landing 6 (Y=332.5..335.5, Z=77.50) + West Sidewalk Bridge (X=-267.5 -> -271.5)
  const topBot = minClifZOverBox(clif12, -271.5, -264.5, 332.2, 335.8) - 2.5;
  checkClearance(-267.5, -264.9, 332.5, 335.5, 77.5);
  addWorldBox(m, -267.5, -264.9, 332.5, 335.5, topBot, 77.5, 0, 1, 1.6);
  addWorldBox(m, -268.85, -267.48, 332.5, 335.5, topBot, 77.15, 0, 1, 1.6);
  addWorldBox(m, -270.1, -268.83, 332.5, 335.5, topBot, 76.78, 0, 1, 1.6);
  addWorldBox(m, -271.25, -270.08, 332.5, 335.5, topBot, 76.4, 0, 1, 1.6);
  addWorldBox(m, -271.8, -271.23, 332.5, 335.5, 74.5, 76.12, 0, 2, 1.5);

  addWorldBox(m, -264.9, -264.55, 332.5, 335.5, topBot, 78.28, 0, 1, 1.8);
  addWorldBox(m, -264.93, -264.52, 332.48, 335.88, 78.28, 78.38, 0, 2, 1.4);
  addWorldBox(m, -269.9, -264.55, 335.5, 335.85, topBot, 78.28, 0, 1, 1.8);
  addWorldBox(m, -269.93, -264.52, 335.47, 335.88, 78.28, 78.38, 0, 2, 1.4);
  addWorldBox(m, -271.25, -267.5, 332.15, 332.5, topBot, 77.3, 0, 1, 1.6);
  addWorldBox(m, -271.25, -269.9, 335.5, 335.85, topBot, 77.15, 0, 1, 1.6);

  addWorldColQuad(
    colVerts,
    colFaces,
    toLocal(-267.5, 332.5, 77.5),
    toLocal(-264.9, 332.5, 77.5),
    toLocal(-264.9, 335.5, 77.5),
    toLocal(-267.5, 335.5, 77.5),
    SURF_STONE,
  );
  addWorldColQuad(
    colVerts,
    colFaces,
    toLocal(-271.8, 332.5, 76.02),
    toLocal(-267.5, 332.5, 77.5),
    toLocal(-267.5, 335.5, 77.5),
    toLocal(-271.8, 335.5, 76.22),
    SURF_STONE,
  );
  addWorldColBoxSidesAndTop(
    colVerts,
    colFaces,
    -264.9,
    -264.55,
    332.5,
    335.85,
    topBot,
    78.38,
    SURF_STONE,
  );
  addWorldColBoxSidesAndTop(
    colVerts,
    colFaces,
    -269.9,
    -264.55,
    335.5,
    335.85,
    topBot,
    78.38,
    SURF_STONE,
  );
  addWorldColBoxSidesAndTop(
    colVerts,
    colFaces,
    -271.25,
    -267.5,
    332.15,
    332.5,
    topBot,
    77.3,
    SURF_STONE,
  );
  addWorldColBoxSidesAndTop(
    colVerts,
    colFaces,
    -271.25,
    -269.9,
    335.5,
    335.85,
    topBot,
    77.15,
    SURF_STONE,
  );

  // Pack RW 3.2/3.3 Clump DFF
  const nVert = m.verts.length;
  const nTri = m.tris.length;
  if (nVert >= 65535) {
    throw new Error(`picnicstairs vertex count ${nVert} exceeds uint16 limit`);
  }

  const geomStructSize =
    28 + nVert * 4 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12;
  const geomStruct = new Uint8Array(geomStructSize);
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
    gdv.setUint32(q, m.prelit[i], true);
    q += 4;
  }
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, m.uvs[i][0], true);
    gdv.setFloat32(q + 4, m.uvs[i][1], true);
    q += 8;
  }
  for (const t of m.tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of m.verts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR = 0;
  for (const [x, y, z] of m.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > maxR) maxR = r;
  }
  gdv.setFloat32(q, cx, true);
  gdv.setFloat32(q + 4, cy, true);
  gdv.setFloat32(q + 8, cz, true);
  gdv.setFloat32(q + 12, maxR + 0.1, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, m.verts[i][0], true);
    gdv.setFloat32(q + 4, m.verts[i][1], true);
    gdv.setFloat32(q + 8, m.verts[i][2], true);
    q += 12;
  }

  function buildMat(texName: string): Uint8Array {
    const matStruct = new Uint8Array(28);
    const mdv = new DataView(matStruct.buffer);
    mdv.setUint32(0, 0, true);
    mdv.setUint32(4, 0xffffffff, true);
    mdv.setUint32(8, 0, true);
    mdv.setUint32(12, 1, true);
    mdv.setFloat32(16, 1.0, true);
    mdv.setFloat32(20, 0.03, true);
    mdv.setFloat32(24, 1.0, true);
    const texChunk = rwChunk(
      0x06,
      concat([
        rwChunk(0x01, u32(0x1102)),
        rwString(texName),
        rwString(""),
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

  const matListStruct = new Uint8Array(16);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 3, true);
  mldv.setInt32(4, -1, true);
  mldv.setInt32(8, -1, true);
  mldv.setInt32(12, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([
      rwChunk(0x01, matListStruct),
      buildMat("ststone_tread"),
      buildMat("ststone_wall"),
      buildMat("ststone_chip"),
    ]),
  );

  const splits: [number, number[]][] = [
    [0, []],
    [1, []],
    [2, []],
  ];
  for (const t of m.tris) splits[t.mat][1].push(t.a, t.b, t.c);
  const nonEmptySplits = splits.filter(([, arr]) => arr.length > 0);
  const totalIdx = nonEmptySplits.reduce((acc, [, arr]) => acc + arr.length, 0);
  const binMeshBytes = new Uint8Array(
    12 + nonEmptySplits.reduce((acc, [, arr]) => acc + 8 + arr.length * 4, 0),
  );
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, nonEmptySplits.length, true);
  bdv.setUint32(8, totalIdx, true);
  let bo = 12;
  for (const [matIdx, indices] of nonEmptySplits) {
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
  const frameStruct = concat([
    u32(1),
    f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    u32(0xffffffff),
    u32(0),
  ]);
  const frameExt = rwChunk(
    0x03,
    rwChunk(0x0253f2fe, enc.encode("picnicstairs")),
  );
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, frameStruct), frameExt]),
  );
  const atomicChunk = rwChunk(
    0x14,
    concat([
      rwChunk(0x01, concat([u32(0), u32(0), u32(5), u32(0)])),
      rwChunk(0x03, rwChunk(0x120, u32(0))),
    ]),
  );
  const dff = rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(1)),
      frameListChunk,
      geomListChunk,
      atomicChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );

  // Pack COL v1
  let cminX = Infinity,
    cminY = Infinity,
    cminZ = Infinity;
  let cmaxX = -Infinity,
    cmaxY = -Infinity,
    cmaxZ = -Infinity;
  for (const [x, y, z] of colVerts) {
    if (x < cminX) cminX = x;
    if (y < cminY) cminY = y;
    if (z < cminZ) cminZ = z;
    if (x > cmaxX) cmaxX = x;
    if (y > cmaxY) cmaxY = y;
    if (z > cmaxZ) cmaxZ = z;
  }
  const ccx = (cminX + cmaxX) * 0.5;
  const ccy = (cminY + cmaxY) * 0.5;
  const ccz = (cminZ + cmaxZ) * 0.5;
  let crad = 0;
  for (const [x, y, z] of colVerts) {
    const r = Math.hypot(x - ccx, y - ccy, z - ccz);
    if (r > crad) crad = r;
  }
  const bodySize =
    24 + 40 + 4 + 4 + 4 + 4 + colVerts.length * 12 + 4 + colFaces.length * 16;
  const colEntry = new Uint8Array(8 + bodySize);
  const cdv = new DataView(colEntry.buffer);
  colEntry.set(enc.encode("COLL"), 0);
  cdv.setUint32(4, bodySize, true);
  colEntry.set(enc.encode("picnicstairs").subarray(0, 22), 8);
  cdv.setUint16(30, PICNIC_STAIRS_ID, true);
  cdv.setFloat32(32, crad + 0.25, true);
  cdv.setFloat32(36, ccx, true);
  cdv.setFloat32(40, ccy, true);
  cdv.setFloat32(44, ccz, true);
  cdv.setFloat32(48, cminX, true);
  cdv.setFloat32(52, cminY, true);
  cdv.setFloat32(56, cminZ, true);
  cdv.setFloat32(60, cmaxX, true);
  cdv.setFloat32(64, cmaxY, true);
  cdv.setFloat32(68, cmaxZ, true);
  let cq = 72;
  cdv.setUint32(cq, 0, true);
  cdv.setUint32(cq + 4, 0, true);
  cdv.setUint32(cq + 8, 0, true);
  cq += 12;
  cdv.setUint32(cq, colVerts.length, true);
  cq += 4;
  for (const [x, y, z] of colVerts) {
    cdv.setFloat32(cq, x, true);
    cdv.setFloat32(cq + 4, y, true);
    cdv.setFloat32(cq + 8, z, true);
    cq += 12;
  }
  cdv.setUint32(cq, colFaces.length, true);
  cq += 4;
  for (const f of colFaces) {
    cdv.setUint32(cq, f.a, true);
    cdv.setUint32(cq + 4, f.b, true);
    cdv.setUint32(cq + 8, f.c, true);
    colEntry[cq + 12] = f.mat;
    colEntry[cq + 13] = f.flag;
    colEntry[cq + 14] = 0;
    colEntry[cq + 15] = 0;
    cq += 16;
  }

  return {
    dff,
    colEntry,
    vertCount: nVert,
    triCount: nTri,
    colFaceCount: colFaces.length,
    minWalkClearance,
  };
}

// ============================================================================
// Shared Merge / Section Helpers
// ============================================================================
function mergeIntoGenericCol(
  existingBytes: Uint8Array,
  entriesToReplace: Map<string, Uint8Array>,
): Uint8Array {
  const dv = new DataView(
    existingBytes.buffer,
    existingBytes.byteOffset,
    existingBytes.byteLength,
  );
  const kept: Uint8Array[] = [];
  let p = 0;
  while (p + 8 <= existingBytes.length) {
    const sz = dv.getUint32(p + 4, true);
    const name = dec
      .decode(existingBytes.subarray(p + 8, p + 30))
      .replace(/\0.*/, "")
      .toLowerCase();
    const total = 8 + sz;
    if (!entriesToReplace.has(name)) {
      kept.push(existingBytes.subarray(p, p + total));
    }
    p += total;
  }
  for (const entry of entriesToReplace.values()) {
    kept.push(entry);
  }
  return concat(kept);
}

function patchSectionLines(
  text: string,
  sectionName: string,
  linesToEnsure: string[],
  dedupeKeyFn: (line: string) => string,
  stripPredicate?: (line: string) => boolean,
): { updated: string; changed: boolean } {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const re = new RegExp(`^(${sectionName})\\r?\\n([\\s\\S]*?)\\r?\\nend`, "m");
  let changed = false;
  const updated = text.replace(re, (_m, hdr: string, body: string) => {
    const rawLines = body.split(/\r?\n/);
    const existingLines = stripPredicate
      ? rawLines.filter((l) => !stripPredicate(l))
      : rawLines;
    if (existingLines.length !== rawLines.length) changed = true;
    const existingKeys = new Set(existingLines.map(dedupeKeyFn));
    const additions = linesToEnsure.filter(
      (l) => !existingKeys.has(dedupeKeyFn(l)),
    );
    if (additions.length === 0 && !changed) {
      return `${hdr}${nl}${body}${nl}end`;
    }
    if (additions.length > 0) changed = true;
    return `${hdr}${nl}${[...existingLines, ...additions].join(nl)}${nl}end`;
  });
  return { updated, changed };
}

export async function buildPicnicStairs(repoDir: string): Promise<{
  vertCount: number;
  triCount: number;
  colFaceCount: number;
  minWalkClearance: number;
}> {
  const gta3Dir = readGta3Dir(repoDir);
  const modelsImgDir = join(repoDir, "data", "models", "gta3.img");
  const modelsCollDir = join(repoDir, "data", "models", "coll");
  const landneDir = join(repoDir, "data", "maps", "landne");
  await ensureDir(modelsImgDir);
  await ensureDir(modelsCollDir);
  await ensureDir(landneDir);

  const clif12 = loadClif12ColMesh(gta3Dir);
  const { dff, colEntry, vertCount, triCount, colFaceCount, minWalkClearance } =
    buildSwitchbackAssets(clif12);

  if (minWalkClearance < 0.0) {
    throw new Error(
      `picnicstairs clips clif12 (minWalkClearance=${minWalkClearance.toFixed(2)}m)`,
    );
  }

  await Deno.writeFile(join(modelsImgDir, "picnicstairs.dff"), dff);

  const genericColPath = join(modelsCollDir, "generic.col");
  const baseCol = (await fileExists(genericColPath))
    ? await Deno.readFile(genericColPath)
    : await Deno.readFile(join(gta3Dir, "models", "coll", "generic.col"));
  await Deno.writeFile(
    genericColPath,
    mergeIntoGenericCol(baseCol, new Map([["picnicstairs", colEntry]])),
  );

  const idePath = join(repoDir, "data", "maps", "generic.IDE");
  await ensureDir(dirname(idePath));
  const ideText = (await fileExists(idePath))
    ? await Deno.readTextFile(idePath)
    : await Deno.readTextFile(join(gta3Dir, "data", "maps", "generic.IDE"));
  const { updated: patchedIde, changed: ideChanged } = patchSectionLines(
    ideText,
    "objs",
    [`${PICNIC_STAIRS_ID}, picnicstairs, cliffstairs, 1, 280, 0`],
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) => ln.split(",")[0]?.trim() === String(PICNIC_STAIRS_ID),
  );
  if (ideChanged || !(await fileExists(idePath))) {
    await Deno.writeTextFile(idePath, patchedIde);
  }

  const iplPath = join(landneDir, "landne.ipl");
  const iplExisted = await fileExists(iplPath);
  const iplText = iplExisted
    ? await Deno.readTextFile(iplPath)
    : await Deno.readTextFile(
        join(gta3Dir, "data", "maps", "landne", "LANDne.ipl"),
      );
  const instLine = `${PICNIC_STAIRS_ID}, picnicstairs, ${PICNIC_STAIRS_ORIGIN[0].toFixed(2)}, ${PICNIC_STAIRS_ORIGIN[1].toFixed(2)}, ${PICNIC_STAIRS_ORIGIN[2].toFixed(2)}, 1, 1, 1, 0, 0, 0, 1`;
  const { updated: patchedIpl, changed: iplChanged } = patchSectionLines(
    iplText,
    "inst",
    [instLine],
    (ln) => ln.split(",")[0]?.trim() ?? "",
    (ln) => ln.split(",")[0]?.trim() === String(PICNIC_STAIRS_ID),
  );
  if (!iplExisted || iplChanged) {
    await Deno.writeTextFile(iplPath, patchedIpl);
  }

  return { vertCount, triCount, colFaceCount, minWalkClearance };
}

if (import.meta.main) {
  const res = await buildPicnicStairs(Deno.cwd());
  console.log(
    `Built picnicstairs (ID ${PICNIC_STAIRS_ID}): verts=${res.vertCount}, tris=${res.triCount}, colFaces=${res.colFaceCount}, minWalkClearance=${res.minWalkClearance.toFixed(2)}m.`,
  );
}
