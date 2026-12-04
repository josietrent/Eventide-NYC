/**
 * build-pentor-skin.ts
 *
 * Patches Pentor (`data/models/gta3.img/luigi.dff`, special slot `'LUIGI'`)
 * idempotently to eliminate coat-vs-trousers clipping along the lower coat
 * skirt (`Swaist`) and upper thigh caps (`supperlegr`, `supperlegl`):
 *   - Balances the pinched front-right `Swaist` coat hem (`[49]`) symmetrically
 *     with the left hem (`[35]`) and flares the lower coat skirt out ~1.2 cm
 *     while leaving the upper `Smid` waist seam vertices untouched.
 *   - Tucks the hidden interior pelvis trouser vertices inside `Swaist`
 *     (`0..28`) and the upper hip bulge vertices of `supperlegr` / `supperlegl`
 *     inward toward the hip centerline so legs never poke through the white coat
 *     during idle stance, walking, or running.
 */

import { join } from "@std/path";

const dec = new TextDecoder();

type Vec3 = [number, number, number];

interface RwChunk {
  type: number;
  size: number;
  data: Uint8Array;
  children: RwChunk[];
}

const CONTAINER_TYPES = new Set([
  0x10, 0x0e, 0x1a, 0x0f, 0x08, 0x07, 0x06, 0x14, 0x03,
]);

function readChunks(buf: Uint8Array, dv: DataView, off = 0): RwChunk {
  const type = dv.getUint32(off, true);
  const size = dv.getUint32(off + 4, true);
  const data = buf.subarray(off + 12, off + 12 + size);
  const children: RwChunk[] = [];
  if (CONTAINER_TYPES.has(type)) {
    let p = off + 12;
    const end = off + 12 + size;
    while (p + 12 <= end) {
      const c = readChunks(buf, dv, p);
      children.push(c);
      p += 12 + c.size;
    }
  }
  return { type, size, data, children };
}

function mulMatVec(rot: number[], v: Vec3): Vec3 {
  return [
    rot[0] * v[0] + rot[3] * v[1] + rot[6] * v[2],
    rot[1] * v[0] + rot[4] * v[1] + rot[7] * v[2],
    rot[2] * v[0] + rot[5] * v[1] + rot[8] * v[2],
  ];
}

function mulMat(a: number[], b: number[]): number[] {
  const r = new Array<number>(9).fill(0);
  for (let c = 0; c < 3; c++) {
    for (let row = 0; row < 3; row++) {
      r[c * 3 + row] =
        a[row] * b[c * 3] + a[3 + row] * b[c * 3 + 1] + a[6 + row] * b[c * 3 + 2];
    }
  }
  return r;
}

function transpose3(m: number[]): number[] {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

// Canonical idempotent world-space target coordinates (ped root rest pose)
const SWAIST_WORLD_TARGETS: Record<number, Vec3> = {
  3: [0.0804, 0.1727, 0.1191],
  4: [-0.0772, 0.1598, 0.119],
  9: [0.1474, 0.0816, -0.0504],
  10: [0.1697, -0.038, 0.0303],
  11: [0.1693, -0.0398, -0.0785],
  15: [0.1303, -0.0939, 0.0379],
  21: [-0.1762, -0.0367, -0.0792],
  23: [-0.1525, 0.0848, -0.0499],
  24: [-0.1745, -0.0366, 0.0234],
  25: [-0.1407, -0.0941, 0.0375],
  27: [0.1412, 0.1035, 0.0564],
  28: [-0.1463, 0.1007, 0.0616],
  29: [-0.1324, 0.1806, -0.0822],
  31: [-0.0263, 0.2105, -0.0859],
  34: [-0.1714, -0.1376, -0.0538],
  35: [-0.2116, 0.0939, -0.0664],
  37: [0.0474, 0.2029, -0.0864],
  39: [0.1421, 0.179, -0.0822],
  41: [0.1824, -0.1356, -0.0495],
  43: [0.021, -0.1769, -0.0327],
  45: [0.212, -0.0818, -0.0684],
  47: [-0.2195, -0.0592, -0.0606],
  49: [0.2148, 0.1232, -0.0688],
  50: [0.212, -0.0818, -0.0684],
  53: [-0.2195, -0.0592, -0.0606],
  56: [-0.0184, -0.1777, -0.0319],
};

const SUPPERLEGR_WORLD_TARGETS: Record<number, Vec3> = {
  6: [0.1361, -0.0281, 0.0457],
  10: [0.146, 0.0969, 0.0405],
  26: [0.146, 0.0969, 0.0405],
  25: [0.1603, 0.0378, -0.0041],
  45: [0.1746, -0.0412, -0.0487],
  39: [0.1747, 0.0273, -0.11],
};

const SUPPERLEGL_WORLD_TARGETS: Record<number, Vec3> = {
  6: [-0.1367, -0.0281, 0.0457],
  11: [-0.1467, 0.1019, 0.0405],
  26: [-0.1467, 0.1019, 0.0405],
  25: [-0.161, 0.0378, -0.0041],
  45: [-0.1752, -0.0412, -0.0487],
  39: [-0.1724, 0.0273, -0.11],
};

export async function buildPentorSkin(rootDir: string): Promise<{ dffBytes: number }> {
  const dffPath = join(rootDir, "data", "models", "gta3.img", "luigi.dff");
  const buf = new Uint8Array(await Deno.readFile(dffPath));
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const clump = readChunks(buf, dv, 0);

  const frameList = clump.children.find((c) => c.type === 0x0e)!;
  const flStruct = frameList.children.find((c) => c.type === 0x01)!;
  const flDv = new DataView(
    flStruct.data.buffer,
    flStruct.data.byteOffset,
    flStruct.data.byteLength,
  );
  const nFrames = flDv.getUint32(0, true);
  const frames: { rot: number[]; pos: Vec3; parent: number; name: string }[] = [];
  let fp = 4;
  for (let i = 0; i < nFrames; i++) {
    const rot: number[] = [];
    for (let r = 0; r < 9; r++) rot.push(flDv.getFloat32(fp + r * 4, true));
    const pos: Vec3 = [
      flDv.getFloat32(fp + 36, true),
      flDv.getFloat32(fp + 40, true),
      flDv.getFloat32(fp + 44, true),
    ];
    const parent = flDv.getInt32(fp + 48, true);
    frames.push({ rot, pos, parent, name: "" });
    fp += 56;
  }
  frameList.children
    .filter((c) => c.type === 0x03)
    .forEach((ex, i) => {
      const nc = ex.children.find((c) => c.type === 0x0253f2fe);
      if (nc) frames[i].name = dec.decode(nc.data).replace(/\0/g, "");
    });

  const worldTransform = (idx: number): { rot: number[]; pos: Vec3 } => {
    if (idx === -1) return { rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pos: [0, 0, 0] };
    const p = worldTransform(frames[idx].parent);
    const f = frames[idx];
    const wp = mulMatVec(p.rot, f.pos);
    return {
      rot: mulMat(p.rot, f.rot),
      pos: [p.pos[0] + wp[0], p.pos[1] + wp[1], p.pos[2] + wp[2]],
    };
  };

  const geomList = clump.children.find((c) => c.type === 0x1a)!;
  const geoms = geomList.children.filter((c) => c.type === 0x0f);
  const atomics = clump.children.filter((c) => c.type === 0x14);

  const patches: Record<string, Record<number, Vec3>> = {
    Swaist: SWAIST_WORLD_TARGETS,
    supperlegr: SUPPERLEGR_WORLD_TARGETS,
    supperlegl: SUPPERLEGL_WORLD_TARGETS,
  };

  for (const a of atomics) {
    const ad = new DataView(
      a.children[0].data.buffer,
      a.children[0].data.byteOffset,
      a.children[0].data.byteLength,
    );
    const fi = ad.getUint32(0, true);
    const gi = ad.getUint32(4, true);
    const frameName = frames[fi].name;
    const targets = patches[frameName];
    if (!targets) continue;

    const st = geoms[gi].children.find((c) => c.type === 0x01)!;
    const gdv = new DataView(st.data.buffer, st.data.byteOffset, st.data.byteLength);
    const flags = gdv.getUint32(0, true);
    const nTri = gdv.getUint32(4, true);
    const nVert = gdv.getUint32(8, true);
    const sphereOff =
      28 +
      (flags & 0x08 ? nVert * 4 : 0) +
      (flags & (0x04 | 0x80) ? nVert * 8 : 0) +
      nTri * 8;
    const vertOff = sphereOff + 24;

    const wt = worldTransform(fi);
    const invRot = transpose3(wt.rot);

    const verts: Vec3[] = [];
    for (let i = 0; i < nVert; i++) {
      const worldTarget = targets[i];
      if (worldTarget) {
        const local = mulMatVec(invRot, [
          worldTarget[0] - wt.pos[0],
          worldTarget[1] - wt.pos[1],
          worldTarget[2] - wt.pos[2],
        ]);
        gdv.setFloat32(vertOff + i * 12, local[0], true);
        gdv.setFloat32(vertOff + i * 12 + 4, local[1], true);
        gdv.setFloat32(vertOff + i * 12 + 8, local[2], true);
        verts.push(local);
      } else {
        verts.push([
          gdv.getFloat32(vertOff + i * 12, true),
          gdv.getFloat32(vertOff + i * 12 + 4, true),
          gdv.getFloat32(vertOff + i * 12 + 8, true),
        ]);
      }
    }

    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;
    for (const [vx, vy, vz] of verts) {
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      if (vz < minZ) minZ = vz;
      if (vz > maxZ) maxZ = vz;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    let maxR = 0;
    for (const [vx, vy, vz] of verts) {
      const r = Math.hypot(vx - cx, vy - cy, vz - cz);
      if (r > maxR) maxR = r;
    }
    gdv.setFloat32(sphereOff, cx, true);
    gdv.setFloat32(sphereOff + 4, cy, true);
    gdv.setFloat32(sphereOff + 8, cz, true);
    gdv.setFloat32(sphereOff + 12, maxR + 0.005, true);
  }

  await Deno.writeFile(dffPath, buf);
  return { dffBytes: buf.length };
}
