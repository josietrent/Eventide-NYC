/**
 * build-charred-chinatown.ts
 *
 * Builds charred/destroyed post-Ashes variants of the Chinatown Market Square
 * pagoda (`new_chinaawning`) and fish/market stalls (`fishstall03`, `fishstall04`):
 *  - data/models/gta3.img/china2chr.txd        (charred awning/wood textures)
 *  - data/models/gta3.img/fishm_chr.txd        (charred stall/seafood/sign textures)
 *  - data/models/gta3.img/chn_awning_chr.dff   (ID 3209)
 *  - data/models/gta3.img/fishstall3_chr.dff   (ID 3210)
 *  - data/models/gta3.img/fishstall4_chr.dff   (ID 3211)
 *  - data/models/gta3.img/fishstall4_des.dff   (ID 3212 - collapsed/destroyed stall)
 *  - data/models/coll/indust.col               (idempotent COLL entry for chn_awning_chr)
 *  - data/models/coll/generic.col              (idempotent COLL entries for 3210..3212)
 *  - data/maps/industsw/industsw.ide           (registers 3209)
 *  - data/maps/generic.IDE                     (registers 3210..3212)
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd, type TxdTextureInput } from "./build-menu-txd.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();

function loadDotEnv(repoDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const raw = Deno.readTextFileSync(join(repoDir, ".env"));
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch { /* ignore */ }
  return out;
}

function readImgEntry(
  img: Uint8Array,
  dir: Uint8Array,
  targetName: string,
): Uint8Array {
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const want = targetName.toLowerCase();
  for (let i = 0; i + 32 <= dir.length; i += 32) {
    const off = dv.getUint32(i, true) * 2048;
    const sz = dv.getUint32(i + 4, true) * 2048;
    const name = dec.decode(dir.subarray(i + 8, i + 32)).split("\0")[0].toLowerCase();
    if (name === want) {
      return img.slice(off, off + sz);
    }
  }
  throw new Error(`Missing ${targetName} in gta3.img`);
}

interface DecodedTex {
  name: string;
  width: number;
  height: number;
  rgba: Uint8Array;
  opaque: boolean;
}

function decodeRw33Txd(txd: Uint8Array, wantedNames: Set<string>): DecodedTex[] {
  const dv = new DataView(txd.buffer, txd.byteOffset, txd.byteLength);
  const results: DecodedTex[] = [];
  let p = 12; // skip TexDict header
  const dictStructSize = dv.getUint32(p + 4, true);
  const count = dv.getUint16(p + 12, true);
  p += 12 + dictStructSize;

  for (let i = 0; i < count; i++) {
    const t = dv.getUint32(p, true);
    const l = dv.getUint32(p + 4, true);
    if (t !== 0x15) {
      p += 12 + l;
      continue;
    }
    const s = p + 24; // inside TextureNative struct
    const name = dec.decode(txd.subarray(s + 8, s + 40)).split("\0")[0];
    if (!wantedNames.has(name)) {
      p += 12 + l;
      continue;
    }
    const fmt = dv.getUint32(s + 72, true);
    const hasAlpha = dv.getUint32(s + 76, true) !== 0;
    const width = dv.getUint16(s + 80, true);
    const height = dv.getUint16(s + 82, true);
    const bpp = txd[s + 84];
    let pixOff = s + 88;
    const rgba = new Uint8Array(width * height * 4);
    let anyTransparent = false;

    if ((fmt & 0x2000) !== 0 && bpp === 8) {
      const pal = txd.subarray(pixOff, pixOff + 1024);
      pixOff += 1024;
      pixOff += 4; // skip mip0 size
      for (let k = 0; k < width * height; k++) {
        const idx = txd[pixOff + k] * 4;
        const r = pal[idx];
        const g = pal[idx + 1];
        const b = pal[idx + 2];
        const a = hasAlpha ? pal[idx + 3] : 255;
        rgba[k * 4] = r;
        rgba[k * 4 + 1] = g;
        rgba[k * 4 + 2] = b;
        rgba[k * 4 + 3] = a;
        if (a < 255) anyTransparent = true;
      }
    } else if (bpp === 32) {
      pixOff += 4; // skip mip0 size
      for (let k = 0; k < width * height; k++) {
        const b = txd[pixOff + k * 4];
        const g = txd[pixOff + k * 4 + 1];
        const r = txd[pixOff + k * 4 + 2];
        const a = hasAlpha ? txd[pixOff + k * 4 + 3] : 255;
        rgba[k * 4] = r;
        rgba[k * 4 + 1] = g;
        rgba[k * 4 + 2] = b;
        rgba[k * 4 + 3] = a;
        if (a < 255) anyTransparent = true;
      }
    } else {
      throw new Error(`Unsupported texture format 0x${fmt.toString(16)} bpp=${bpp} for ${name}`);
    }

    results.push({ name, width, height, rgba, opaque: !anyTransparent });
    p += 12 + l;
  }
  return results;
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi, seed);
  const b = hash2d(xi + 1, yi, seed);
  const c = hash2d(xi, yi + 1, seed);
  const d = hash2d(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function charTexture(
  tex: DecodedTex,
  seed: number,
  extraDarken = 1.0,
): TxdTextureInput {
  const out = new Uint8Array(tex.rgba.length);
  for (let y = 0; y < tex.height; y++) {
    for (let x = 0; x < tex.width; x++) {
      const idx = (y * tex.width + x) * 4;
      const r = tex.rgba[idx];
      const g = tex.rgba[idx + 1];
      const b = tex.rgba[idx + 2];
      const a = tex.rgba[idx + 3];

      const n1 = smoothNoise((x / tex.width) * 6.0, (y / tex.height) * 6.0, seed);
      const n2 = smoothNoise((x / tex.width) * 14.0, (y / tex.height) * 14.0, seed + 17);
      const edgeDist = Math.min(
        x / tex.width,
        1 - x / tex.width,
        y / tex.height,
        1 - y / tex.height,
      );
      const edgeChar = Math.max(0, 1 - edgeDist / 0.18);
      const soot = Math.min(1, 0.45 + 0.45 * n1 + 0.25 * n2 + 0.35 * edgeChar);

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const baseR = r * 0.35 + lum * 0.65;
      const baseG = g * 0.30 + lum * 0.60;
      const baseB = b * 0.25 + lum * 0.55;
      const mul = Math.max(0.24, 0.58 * (1 - 0.58 * soot) * extraDarken);

      out[idx] = Math.min(255, Math.round(baseR * mul + 18 * (1 - soot)));
      out[idx + 1] = Math.min(255, Math.round(baseG * mul + 16 * (1 - soot)));
      out[idx + 2] = Math.min(255, Math.round(baseB * mul + 14 * (1 - soot)));
      out[idx + 3] = a;
    }
  }
  return {
    name: tex.name,
    width: tex.width,
    height: tex.height,
    rgba: out,
    opaque: tex.opaque,
  };
}

function transformDff(
  src: Uint8Array,
  opts: {
    darkenPrelit: number;
    collapseStall?: boolean;
    ravageStall?: boolean;
    ravageAwning?: boolean;
  },
): Uint8Array {
  const buf = src.slice();
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  function walk(start: number, end: number) {
    let p = start;
    while (p + 12 <= end) {
      const type = dv.getUint32(p, true);
      const size = dv.getUint32(p + 4, true);
      const bodyStart = p + 12;
      const bodyEnd = Math.min(end, bodyStart + size);
      if (type === 0x0f && bodyStart + 12 <= bodyEnd) {
        const sType = dv.getUint32(bodyStart, true);
        const sSize = dv.getUint32(bodyStart + 4, true);
        if (sType === 0x01 && bodyStart + 12 + 16 <= bodyStart + 12 + sSize) {
          const s = bodyStart + 12;
          const flags = dv.getUint32(s, true);
          const numTris = dv.getUint32(s + 4, true);
          const numVerts = dv.getUint32(s + 8, true);

          const hasNormals = (flags & 0x10) !== 0;
          const hasPrelit = (flags & 0x08) !== 0;
          const numUv = ((flags >> 16) & 0xff) || ((flags & 0x04) ? 1 : 0);
          const structEnd = bodyStart + 12 + sSize;
          const vertsStart =
            structEnd - numVerts * 12 - (hasNormals ? numVerts * 12 : 0);
          const trisStart = vertsStart - 24 - numTris * 8;
          const uvStart = trisStart - numUv * numVerts * 8;
          const prelitStart = uvStart - (hasPrelit ? numVerts * 4 : 0);

          const shouldCullTri = (x: number, y: number, z: number): boolean => {
            if (opts.ravageStall) {
              return (
                (x > 0.10 && y > -0.25 && z > 0.25) ||
                (x < -0.30 && y < 0.20 && z > 0.50)
              );
            }
            if (opts.ravageAwning) {
              const missingLeg =
                x > 1.2 && x < 4.0 && y < -1.2 && y > -4.0 && z < 0.0;
              const hugeRoofChunk = x > -1.0 && y < 1.5 && z > -1.0;
              return missingLeg || hugeRoofChunk;
            }
            return false;
          };

          if (trisStart >= s + 16 && vertsStart + numVerts * 12 <= structEnd) {
            if (opts.ravageStall || opts.ravageAwning) {
              for (let t = 0; t < numTris; t++) {
                const to = trisStart + t * 8;
                const v2 = dv.getUint16(to, true);
                const v1 = dv.getUint16(to + 2, true);
                const v3 = dv.getUint16(to + 6, true);
                if (v1 < numVerts && v2 < numVerts && v3 < numVerts) {
                  const x =
                    (dv.getFloat32(vertsStart + v1 * 12, true) +
                      dv.getFloat32(vertsStart + v2 * 12, true) +
                      dv.getFloat32(vertsStart + v3 * 12, true)) /
                    3;
                  const y =
                    (dv.getFloat32(vertsStart + v1 * 12 + 4, true) +
                      dv.getFloat32(vertsStart + v2 * 12 + 4, true) +
                      dv.getFloat32(vertsStart + v3 * 12 + 4, true)) /
                    3;
                  const z =
                    (dv.getFloat32(vertsStart + v1 * 12 + 8, true) +
                      dv.getFloat32(vertsStart + v2 * 12 + 8, true) +
                      dv.getFloat32(vertsStart + v3 * 12 + 8, true)) /
                    3;
                  if (shouldCullTri(x, y, z)) {
                    dv.setUint16(to + 2, v2, true);
                    dv.setUint16(to + 6, v2, true);
                  }
                }
              }

              // Also degenerate matching triangles in Geometry Extension -> BinMeshPLG (0x050E),
              // which is what RenderWare D3D8 actually renders from.
              let gp = bodyStart + 12 + sSize;
              while (gp + 12 <= bodyEnd) {
                const gt = dv.getUint32(gp, true);
                const gsz = dv.getUint32(gp + 4, true);
                const gEnd = Math.min(bodyEnd, gp + 12 + gsz);
                if (gt === 0x03) {
                  let ep = gp + 12;
                  while (ep + 12 <= gEnd) {
                    const et = dv.getUint32(ep, true);
                    const esz = dv.getUint32(ep + 4, true);
                    const eEnd = Math.min(gEnd, ep + 12 + esz);
                    if (et === 0x50e && ep + 24 <= eEnd) {
                      const bmFlags = dv.getUint32(ep + 12, true);
                      const numSplits = dv.getUint32(ep + 16, true);
                      if (bmFlags === 0) {
                        let sp = ep + 24;
                        for (let si = 0; si < numSplits && sp + 8 <= eEnd; si++) {
                          const numIdx = dv.getUint32(sp, true);
                          sp += 8; // skip numIdx + matIdx
                          for (
                            let k = 0;
                            k + 2 < numIdx && sp + (k + 3) * 4 <= eEnd;
                            k += 3
                          ) {
                            const i0 = dv.getUint32(sp + k * 4, true);
                            const i1 = dv.getUint32(sp + (k + 1) * 4, true);
                            const i2 = dv.getUint32(sp + (k + 2) * 4, true);
                            if (i0 < numVerts && i1 < numVerts && i2 < numVerts) {
                              const x =
                                (dv.getFloat32(vertsStart + i0 * 12, true) +
                                  dv.getFloat32(vertsStart + i1 * 12, true) +
                                  dv.getFloat32(vertsStart + i2 * 12, true)) /
                                3;
                              const y =
                                (dv.getFloat32(vertsStart + i0 * 12 + 4, true) +
                                  dv.getFloat32(vertsStart + i1 * 12 + 4, true) +
                                  dv.getFloat32(vertsStart + i2 * 12 + 4, true)) /
                                3;
                              const z =
                                (dv.getFloat32(vertsStart + i0 * 12 + 8, true) +
                                  dv.getFloat32(vertsStart + i1 * 12 + 8, true) +
                                  dv.getFloat32(vertsStart + i2 * 12 + 8, true)) /
                                3;
                              if (shouldCullTri(x, y, z)) {
                                dv.setUint32(sp + (k + 1) * 4, i0, true);
                                dv.setUint32(sp + (k + 2) * 4, i0, true);
                              }
                            }
                          }
                          sp += numIdx * 4;
                        }
                      }
                    }
                    ep = eEnd;
                  }
                }
                gp = gEnd;
              }
            }
            if (opts.collapseStall) {
              for (let v = 0; v < numVerts; v++) {
                const vo = vertsStart + v * 12;
                let x = dv.getFloat32(vo, true);
                let y = dv.getFloat32(vo + 4, true);
                let z = dv.getFloat32(vo + 8, true);
                if (z > 0.25) {
                  z = 0.05 + (z - 0.25) * 0.18 + x * 0.14;
                  x *= 0.86;
                  y += 0.22;
                } else if (z > -0.45) {
                  z -= 0.12 + Math.max(0, x) * 0.18;
                }
                dv.setFloat32(vo, x, true);
                dv.setFloat32(vo + 4, y, true);
                dv.setFloat32(vo + 8, z, true);
              }
            }
            if (opts.ravageStall) {
              for (let v = 0; v < numVerts; v++) {
                const vo = vertsStart + v * 12;
                const x = dv.getFloat32(vo, true);
                let y = dv.getFloat32(vo + 4, true);
                let z = dv.getFloat32(vo + 8, true);
                if (z > 0.25) {
                  z -= 0.09 * Math.max(0, x) + 0.05 * Math.sin(x * 3.0);
                  y += 0.04 * (z - 0.25);
                  dv.setFloat32(vo + 4, y, true);
                  dv.setFloat32(vo + 8, z, true);
                }
              }
            }
            if (opts.ravageAwning) {
              // Tilt/sag the remaining structure slightly toward the missing leg
              for (let v = 0; v < numVerts; v++) {
                const vo = vertsStart + v * 12;
                const x = dv.getFloat32(vo, true);
                const y = dv.getFloat32(vo + 4, true);
                let z = dv.getFloat32(vo + 8, true);
                if (z > -2.5) {
                  const sag =
                    0.55 *
                    Math.max(0, (x + 2.5) / 8.4) *
                    Math.max(0, (2.5 - y) / 8.4);
                  z -= sag;
                  dv.setFloat32(vo + 8, z, true);
                }
              }
            }
          }

          if (hasPrelit && prelitStart + numVerts * 4 <= structEnd) {
            for (let v = 0; v < numVerts; v++) {
              const po = prelitStart + v * 4;
              buf[po] = Math.round(buf[po] * opts.darkenPrelit);
              buf[po + 1] = Math.round(buf[po + 1] * opts.darkenPrelit * 0.94);
              buf[po + 2] = Math.round(buf[po + 2] * opts.darkenPrelit * 0.88);
            }
          }
        }
      } else if (
        type === 0x10 || type === 0x1a || type === 0x14 || type === 0x0e
      ) {
        walk(bodyStart, bodyEnd);
      }
      p = bodyEnd;
    }
  }

  walk(0, buf.length);
  return buf;
}

function upsertColEntry(
  colPath: string,
  baseColPath: string,
  sourceModelName: string,
  newModelName: string,
  newModelId: number,
  flattenZ?: number,
  sourceColPath?: string,
) {
  const raw = Deno.readFileSync(
    (() => {
      try {
        Deno.statSync(colPath);
        return colPath;
      } catch {
        return baseColPath;
      }
    })(),
  );
  const srcRaw = sourceColPath ? Deno.readFileSync(sourceColPath) : raw;
  const srcDv = new DataView(srcRaw.buffer, srcRaw.byteOffset, srcRaw.byteLength);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const entries: Uint8Array[] = [];
  let sourceChunk: Uint8Array | null = null;
  if (sourceColPath) {
    let soff = 0;
    while (soff + 8 <= srcRaw.length) {
      const fourcc = dec.decode(srcRaw.subarray(soff, soff + 4));
      if (fourcc !== "COLL") break;
      const size = srcDv.getUint32(soff + 4, true);
      const chunk = srcRaw.subarray(soff, soff + 8 + size);
      const name = dec.decode(chunk.subarray(8, 30)).split("\0")[0].toLowerCase();
      if (name === sourceModelName.toLowerCase()) {
        sourceChunk = chunk.slice();
        break;
      }
      soff += 8 + size;
    }
  }
  let off = 0;
  while (off + 8 <= raw.length) {
    const fourcc = dec.decode(raw.subarray(off, off + 4));
    if (fourcc !== "COLL") break;
    const size = dv.getUint32(off + 4, true);
    const chunk = raw.subarray(off, off + 8 + size);
    const name = dec.decode(chunk.subarray(8, 30)).split("\0")[0].toLowerCase();
    if (!sourceChunk && name === sourceModelName.toLowerCase()) {
      sourceChunk = chunk.slice();
    }
    if (name !== newModelName.toLowerCase()) {
      entries.push(chunk);
    }
    off += 8 + size;
  }
  if (!sourceChunk) {
    throw new Error(`COL entry ${sourceModelName} not found in ${baseColPath}`);
  }
  const cloned = sourceChunk.slice();
  cloned.fill(0, 8, 30);
  cloned.set(enc.encode(newModelName.slice(0, 21)), 8);
  const cdv = new DataView(cloned.buffer, cloned.byteOffset, cloned.byteLength);
  cdv.setUint16(30, newModelId, true);
  if (flattenZ !== undefined) {
    const maxZ = cdv.getFloat32(68, true);
    if (maxZ > flattenZ) cdv.setFloat32(68, flattenZ, true);
    let p = 8 + 24 + 40;
    const ns = cdv.getUint32(p, true); p += 4 + ns * 20;
    const nl = cdv.getUint32(p, true); p += 4 + nl * 24;
    const nb = cdv.getUint32(p, true); p += 4;
    for (let i = 0; i < nb; i++) {
      const bzMax = cdv.getFloat32(p + 20, true);
      if (bzMax > flattenZ) cdv.setFloat32(p + 20, flattenZ, true);
      p += 28;
    }
    const nv = cdv.getUint32(p, true); p += 4;
    for (let i = 0; i < nv; i++) {
      const vz = cdv.getFloat32(p + 8, true);
      if (vz > flattenZ) cdv.setFloat32(p + 8, flattenZ, true);
      p += 12;
    }
  }
  entries.push(cloned);

  const total = entries.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const e of entries) {
    out.set(e, pos);
    pos += e.length;
  }
  const tmpPath = `${colPath}.tmp`;
  Deno.writeFileSync(tmpPath, out);
  Deno.renameSync(tmpPath, colPath);
}

function upsertIdeEntry(idePath: string, id: number, line: string) {
  const raw = Deno.readTextFileSync(idePath);
  const lines = raw.split(/\r?\n/);
  const filtered = lines.filter((l) => !l.trim().startsWith(`${id},`));
  const objsIdx = filtered.findIndex((l) => l.trim().toLowerCase() === "objs");
  let endIdx = -1;
  for (let i = objsIdx + 1; i < filtered.length; i++) {
    if (filtered[i].trim().toLowerCase() === "end") {
      endIdx = i;
      break;
    }
  }
  if (objsIdx < 0 || endIdx < 0) {
    throw new Error(`Could not find objs..end in ${idePath}`);
  }
  filtered.splice(endIdx, 0, line);
  Deno.writeTextFileSync(idePath, filtered.join("\r\n"));
}

export async function buildCharredChinatown(repoDir = Deno.cwd()) {
  const env = loadDotEnv(repoDir);
  const gta3Dir = Deno.env.get("GTA3") ?? env.GTA3;
  if (!gta3Dir) throw new Error("GTA3 path missing in .env");

  const img = await Deno.readFile(join(gta3Dir, "models", "gta3.img"));
  const dir = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));

  const outModelsDir = join(repoDir, "data", "models", "gta3.img");
  const outCollDir = join(repoDir, "data", "models", "coll");
  await ensureDir(outModelsDir);
  await ensureDir(outCollDir);

  // 1. Charred TXDs
  const china2big = readImgEntry(img, dir, "china2big.txd");
  const awningTexs = decodeRw33Txd(
    china2big,
    new Set(["redroof_64", "cratetop128", "wood02"]),
  ).map((t, i) => charTexture(t, 101 + i * 31, 1.0));
  await Deno.writeFile(
    join(outModelsDir, "china2chr.txd"),
    buildRw33Txd(awningTexs),
  );

  const fishmarket = readImgEntry(img, dir, "fishmarket.txd");
  const stallTexs = decodeRw33Txd(
    fishmarket,
    new Set([
      "seafood01",
      "seafood02",
      "seafood03",
      "seafood04",
      "cratetop128",
      "banding7_64HV",
      "fishsign01_64",
      "fishsign02_64",
      "fishsign03_64",
      "fishsign04_64",
    ]),
  ).map((t, i) => charTexture(t, 307 + i * 29));
  await Deno.writeFile(
    join(outModelsDir, "fishm_chr.txd"),
    buildRw33Txd(stallTexs),
  );

  // 2. Charred & destroyed DFFs
  const awningDff = readImgEntry(img, dir, "new_chinaawning.dff");
  await Deno.writeFile(
    join(outModelsDir, "chn_awning_chr.dff"),
    transformDff(awningDff, { darkenPrelit: 0.65, ravageAwning: true }),
  );

  const stall3Dff = readImgEntry(img, dir, "fishstall03.dff");
  await Deno.writeFile(
    join(outModelsDir, "fishstall3_chr.dff"),
    transformDff(stall3Dff, { darkenPrelit: 0.65, ravageStall: true }),
  );

  const stall4Dff = readImgEntry(img, dir, "fishstall04.dff");
  await Deno.writeFile(
    join(outModelsDir, "fishstall4_chr.dff"),
    transformDff(stall4Dff, { darkenPrelit: 0.45 }),
  );
  await Deno.writeFile(
    join(outModelsDir, "fishstall4_des.dff"),
    transformDff(stall4Dff, { darkenPrelit: 0.30, collapseStall: true }),
  );

  // 3. COL entries (IDs 3250..3253 in generic.col, which is loaded by GTA3.DAT)
  const baseGenericCol = join(gta3Dir, "models", "coll", "generic.col");
  const outGenericCol = join(outCollDir, "generic.col");
  const industSwCol = join(repoDir, "data", "maps", "industsw", "industSW.col");
  upsertColEntry(
    outGenericCol,
    baseGenericCol,
    "new_chinaawning",
    "chn_awning_chr",
    3253,
    undefined,
    industSwCol,
  );
  upsertColEntry(outGenericCol, baseGenericCol, "fishstall03", "fishstall3_chr", 3250);
  upsertColEntry(outGenericCol, baseGenericCol, "fishstall04", "fishstall4_chr", 3251);
  upsertColEntry(outGenericCol, baseGenericCol, "fishstall04", "fishstall4_des", 3252, 0.25);

  // 4. IDE entries (all four registered in generic.IDE)
    const industswIde = join(repoDir, "data", "maps", "industsw", "industsw.ide");
    try {
      const cleanedIndustsw = Deno.readTextFileSync(industswIde)
        .split(/\r?\n/)
        .filter((l) => !l.trim().startsWith("3198,") && !l.trim().startsWith("3209,"))
        .join("\r\n");
      Deno.writeTextFileSync(industswIde, cleanedIndustsw);
    } catch { /* ignore if industsw.ide isn't in repo */ }

    const genericIde = join(repoDir, "data", "maps", "generic.IDE");
    upsertIdeEntry(genericIde, 3250, "3250, fishstall3_chr, fishm_chr, 2, 46, 46, 0");
    upsertIdeEntry(genericIde, 3251, "3251, fishstall4_chr, fishm_chr, 2, 46, 46, 0");
    upsertIdeEntry(genericIde, 3252, "3252, fishstall4_des, fishm_chr, 2, 46, 46, 0");
    upsertIdeEntry(genericIde, 3253, "3253, chn_awning_chr, china2chr, 1, 95, 0");

    console.log("✅ Built charred Chinatown assets (3250..3253) in generic.IDE");
}

if (import.meta.main) {
  await buildCharredChinatown();
}
