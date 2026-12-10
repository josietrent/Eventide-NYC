import { join } from "@std/path";
const env = Deno.readTextFileSync(".env");
const gta3 = env
  .match(/^GTA3=(.+)$/m)![1]
  .trim()
  .replace(/^["']|["']$/g, "");
const dir = Deno.readFileSync(join(gta3, "models/gta3.dir"));
const dv = new DataView(dir.buffer);
const dec = new TextDecoder();
const entries = new Map<string, { off: number; size: number }>();
for (let p = 0; p + 32 <= dir.length; p += 32) {
  const n = dec
    .decode(dir.subarray(p + 8, p + 32))
    .replace(/\0.*/, "")
    .toLowerCase();
  entries.set(n, {
    off: dv.getUint32(p, true) * 2048,
    size: dv.getUint32(p + 4, true) * 2048,
  });
}
function readImg(name: string) {
  const e = entries.get(name.toLowerCase())!;
  const f = Deno.openSync(join(gta3, "models/gta3.img"), { read: true });
  const b = new Uint8Array(e.size);
  f.seekSync(e.off, Deno.SeekMode.Start);
  f.readSync(b);
  f.close();
  return b;
}
type V3 = [number, number, number];
function parse(name: string) {
  const buf = readImg(name);
  const d = new DataView(buf.buffer);
  let p = 12;
  const end = 12 + d.getUint32(4, true);
  while (p + 12 <= end) {
    if (d.getUint32(p, true) === 0x1a) {
      let gp = p + 28 + 12;
      const ge = p + 28 + d.getUint32(p + 28 + 4, true);
      const verts: V3[] = [],
        uvs: number[][] = [],
        tris: any[] = [],
        mats: string[] = [];
      let flags = 0;
      while (gp + 12 <= ge) {
        const gt = d.getUint32(gp, true),
          gs = d.getUint32(gp + 4, true),
          gb = gp + 12;
        if (gt === 0x01) {
          flags = d.getUint32(gb, true);
          const nT = d.getUint32(gb + 4, true),
            nV = d.getUint32(gb + 8, true);
          let q = gb + 28;
          if (flags & 0x08) q += nV * 4;
          if (flags & (0x04 | 0x80)) {
            for (let i = 0; i < nV; i++)
              uvs.push([
                d.getFloat32(q + i * 8, true),
                d.getFloat32(q + i * 8 + 4, true),
              ]);
            q += nV * 8;
          }
          for (let i = 0; i < nT; i++) {
            tris.push({
              b: d.getUint16(q, true),
              a: d.getUint16(q + 2, true),
              mat: d.getUint16(q + 4, true),
              c: d.getUint16(q + 6, true),
            });
            q += 8;
          }
          q += 24;
          for (let i = 0; i < nV; i++) {
            verts.push([
              d.getFloat32(q, true),
              d.getFloat32(q + 4, true),
              d.getFloat32(q + 8, true),
            ]);
            q += 12;
          }
        } else if (gt === 0x08) {
          let mp = gb + 12 + d.getUint32(gb + 4, true);
          while (mp + 12 <= gb + gs) {
            const mt = d.getUint32(mp, true),
              ms = d.getUint32(mp + 4, true);
            if (mt === 0x07) {
              let sub = mp + 12,
                tex = "";
              while (sub + 12 <= mp + 12 + ms) {
                const st = d.getUint32(sub, true),
                  ss = d.getUint32(sub + 4, true);
                if (st === 0x06) {
                  let tp = sub + 12;
                  while (tp + 12 <= sub + 12 + ss) {
                    const tt = d.getUint32(tp, true),
                      ts = d.getUint32(tp + 4, true);
                    if (tt === 0x02 && !tex)
                      tex = dec
                        .decode(buf.subarray(tp + 12, tp + 12 + ts))
                        .replace(/\0.*/, "");
                    tp += 12 + ts;
                  }
                }
                sub += 12 + ss;
              }
              mats.push(tex);
            }
            mp += 12 + ms;
          }
        }
        gp += 12 + gs;
      }
      return { verts, uvs, tris, mats, flags };
    }
    p += 12 + d.getUint32(p + 4, true);
  }
  throw new Error("no geom");
}

// n = OUTWARD heading at the open end
const CFG = [
  {
    name: "hill_tunnel2",
    org: [-280.278, 456.105, 93.9979] as V3,
    c: [-310.7, 487.5],
    n: [-0.923, 0.385],
  },
  {
    name: "hill_tunnel1",
    org: [-890.191, 606.105, 83.548] as V3,
    c: [-861.7, 632.8],
    n: [0.85, 0.52],
  },
];
const STRIP = new Set(["alumox64", "tunnel_128", "rubble128hv"]);
for (const cfg of CFG) {
  const g = parse(cfg.name + ".dff");
  console.log(
    "==",
    cfg.name,
    "verts",
    g.verts.length,
    "tris",
    g.tris.length,
    "mats",
    g.mats.join(","),
  );
  const w = g.verts.map(
    (v) => [v[0] + cfg.org[0], v[1] + cfg.org[1], v[2] + cfg.org[2]] as V3,
  );
  const nrm = cfg.n;
  const per = [-nrm[1], nrm[0]]; // left of heading
  const triN = (t: any): V3 => {
    const A = w[t.a],
      B = w[t.b],
      C = w[t.c];
    const ux = B[0] - A[0],
      uy = B[1] - A[1],
      uz = B[2] - A[2],
      vx = C[0] - A[0],
      vy = C[1] - A[1],
      vz = C[2] - A[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1;
    return [nx / L, ny / L, nz / L];
  };
  const dd = (i: number) =>
    (w[i][0] - cfg.c[0]) * nrm[0] + (w[i][1] - cfg.c[1]) * nrm[1];
  let capStripped = 0,
    skirtStripped = 0,
    signStripped = 0;
  const keep = g.tris.filter((t, idx) => {
    const m = g.mats[t.mat].toLowerCase();
    if (STRIP.has(m)) {
      signStripped++;
      return false;
    }
    const n = triN(t);
    if (
      m === "block2" &&
      Math.abs(n[2]) < 0.05 &&
      n[0] * -nrm[0] + n[1] * -nrm[1] > 0.95 &&
      Math.max(Math.abs(dd(t.a)), Math.abs(dd(t.b)), Math.abs(dd(t.c))) < 0.6
    ) {
      capStripped++;
      return false;
    }
    return true;
  });
  console.log("strip: signs/rubble", signStripped, "caps", capStripped);
  // road tris with low z
  for (const t of keep) {
    if (g.mats[t.mat].toLowerCase().startsWith("road_")) {
      const mz = Math.min(w[t.a][2], w[t.b][2], w[t.c][2]);
      const cx = (w[t.a][0] + w[t.b][0] + w[t.c][0]) / 3,
        cy = (w[t.a][1] + w[t.b][1] + w[t.c][1]) / 3;
      const dEnd = Math.hypot(cx - cfg.c[0], cy - cfg.c[1]);
      if (dEnd < 40)
        console.log(
          `  road tri c=(${cx.toFixed(1)},${cy.toFixed(1)}) minZ=${mz.toFixed(2)} maxZ=${Math.max(w[t.a][2], w[t.b][2], w[t.c][2]).toFixed(2)}`,
        );
    }
  }
  const edgeCount = new Map<
    string,
    { a: number; b: number; mat: number; n: number }
  >();
  for (const t of keep) {
    for (const [a, b] of [
      [t.a, t.b],
      [t.b, t.c],
      [t.c, t.a],
    ]) {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      const e = edgeCount.get(k);
      if (e) e.n++;
      else edgeCount.set(k, { a, b, mat: t.mat, n: 1 });
    }
  }
  const lat = (i: number) =>
    (w[i][0] - cfg.c[0]) * per[0] + (w[i][1] - cfg.c[1]) * per[1];
  const open = [...edgeCount.values()].filter((e) => e.n === 1);
  console.log("total open edges:", open.length);
  const b = open.filter(
    (e) => Math.abs(dd(e.a)) < 0.6 && Math.abs(dd(e.b)) < 0.6,
  );
  console.log("plane-boundary edges:", b.length);
  b.sort((x, y) => lat(x.a) + lat(x.b) - lat(y.a) - lat(y.b));
  for (const e of b) {
    console.log(
      `  lat ${lat(e.a).toFixed(2)}->${lat(e.b).toFixed(2)}  z ${w[e.a][2].toFixed(2)}->${w[e.b][2].toFixed(2)} d ${dd(e.a).toFixed(2)},${dd(e.b).toFixed(2)} ${g.mats[e.mat]} uv ${g.uvs[e.a].map((x) => x.toFixed(2))}|${g.uvs[e.b].map((x) => x.toFixed(2))}`,
    );
  }
  const other = open.filter(
    (e) => !(Math.abs(dd(e.a)) < 0.6 && Math.abs(dd(e.b)) < 0.6),
  );
  console.log("other open edges (not at end plane):", other.length);
  for (const e of other.slice(0, 40)) {
    console.log(
      `  other (${w[e.a].map((x) => x.toFixed(1))}) -> (${w[e.b].map((x) => x.toFixed(1))}) ${g.mats[e.mat]}`,
    );
  }
}
