import { join } from "@std/path";

const GTA3 = "C:/Users/josie/Documents/GTA III";
const dec = new TextDecoder();

function readInsts(iplPath: string) {
  const txt = Deno.readTextFileSync(iplPath);
  const res: { name: string; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }[] = [];
  let inInst = false;
  for (const raw of txt.split(/\r?\n/)) {
    const l = raw.trim();
    if (l === "inst") { inInst = true; continue; }
    if (l === "end") { inInst = false; continue; }
    if (inInst && l) {
      const p = l.split(",").map((s) => s.trim());
      if (p.length >= 12) {
        res.push({
          name: p[1],
          x: +p[2], y: +p[3], z: +p[4],
          qx: +p[8], qy: +p[9], qz: +p[10], qw: +p[11],
        });
      }
    }
  }
  return res;
}

function readCols(colPath: string) {
  const b = Deno.readFileSync(colPath);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const map = new Map<string, { verts: [number, number, number][]; faces: [number, number, number, number][]; boxes: number[][] }>();
  let off = 0;
  while (off + 8 <= b.length) {
    const sz = dv.getUint32(off + 4, true);
    const name = dec.decode(b.subarray(off + 8, off + 30)).replace(/\0.*/, "");
    let q = off + 72;
    const ns = dv.getUint32(q, true);
    q += 4 + ns * 20 + 4;
    const nb = dv.getUint32(q, true);
    q += 4;
    const boxes: number[][] = [];
    for (let i = 0; i < nb; i++) {
      boxes.push([
        dv.getFloat32(q, true), dv.getFloat32(q + 4, true), dv.getFloat32(q + 8, true),
        dv.getFloat32(q + 12, true), dv.getFloat32(q + 16, true), dv.getFloat32(q + 20, true),
      ]);
      q += 28;
    }
    const nv = dv.getUint32(q, true);
    q += 4;
    const verts: [number, number, number][] = [];
    for (let i = 0; i < nv; i++) {
      verts.push([dv.getFloat32(q, true), dv.getFloat32(q + 4, true), dv.getFloat32(q + 8, true)]);
      q += 12;
    }
    const nf = dv.getUint32(q, true);
    q += 4;
    const faces: [number, number, number, number][] = [];
    for (let i = 0; i < nf; i++) {
      faces.push([dv.getUint32(q, true), dv.getUint32(q + 4, true), dv.getUint32(q + 8, true), b[q + 12]]);
      q += 16;
    }
    map.set(name.toLowerCase(), { verts, faces, boxes });
    off += 8 + sz;
  }
  return map;
}

function rotQuat(v: [number, number, number], qx: number, qy: number, qz: number, qw: number): [number, number, number] {
  const [x, y, z] = v;
  // Wait: GTA III IPL quaternions are conjugate/inverse rotation of local -> world (or +q? Let's verify against q=[0,0,qz,qw])
  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

const dirs = ["industne", "industnw", "industse", "industsw"];
const allInsts = dirs.flatMap((d) => {
  const folder = join(GTA3, "data", "maps", d);
  for (const e of Deno.readDirSync(folder)) {
    if (e.name.toLowerCase().endsWith(".ipl")) return readInsts(join(folder, e.name));
  }
  return [];
});
const colMap = new Map<string, ReturnType<typeof readCols> extends Map<string, infer V> ? V : never>();
for (const d of dirs) {
  const folder = join(GTA3, "data", "maps", d);
  for (const e of Deno.readDirSync(folder)) {
    if (e.name.toLowerCase().endsWith(".col")) {
      for (const [k, v] of readCols(join(folder, e.name))) colMap.set(k, v);
    }
  }
}
for (const [k, v] of readCols(join(GTA3, "models", "coll", "generic.col"))) colMap.set(k, v);

function checkPoint(px: number, py: number, label: string) {
  const hits: { name: string; z: number; mat: number }[] = [];
  for (const inst of allInsts) {
    if (Math.hypot(inst.x - px, inst.y - py) > 150) continue;
    const col = colMap.get(inst.name.toLowerCase());
    if (!col) continue;
    for (const [ia, ib, ic, mat] of col.faces) {
      const va = rotQuat(col.verts[ia], inst.qx, inst.qy, inst.qz, inst.qw);
      const vb = rotQuat(col.verts[ib], inst.qx, inst.qy, inst.qz, inst.qw);
      const vc = rotQuat(col.verts[ic], inst.qx, inst.qy, inst.qz, inst.qw);
      const ax = va[0] + inst.x, ay = va[1] + inst.y, az = va[2] + inst.z;
      const bx = vb[0] + inst.x, by = vb[1] + inst.y, bz = vb[2] + inst.z;
      const cx = vc[0] + inst.x, cy = vc[1] + inst.y, cz = vc[2] + inst.z;
      const d0 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      const d1 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
      const d2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
      if ((d0 >= -1e-4 && d1 >= -1e-4 && d2 >= -1e-4) || (d0 <= 1e-4 && d1 <= 1e-4 && d2 <= 1e-4)) {
        const denom = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (Math.abs(denom) > 1e-6) {
          const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / denom;
          const w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / denom;
          const w2 = 1 - w0 - w1;
          hits.push({ name: inst.name, z: w0 * az + w1 * bz + w2 * cz, mat });
        }
      }
    }
  }
  hits.sort((a, b) => b.z - a.z);
  console.log(label, hits.slice(0, 5));
}

checkPoint(1209.56, -315.61, "Target (1209.56, -315.61) [ped Z=29.96]:");
checkPoint(868.47, -663.92, "Existing GrenadeIND (pickup Z=14.97):");
checkPoint(1220.40, -248.26, "Existing HEAL_IND2 (pickup Z=24.97):");
checkPoint(1019.40, -26.80, "Existing AK47Roof (pickup Z=20.35):");
