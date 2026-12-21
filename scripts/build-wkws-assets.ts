/**
 * build-wkws-assets.ts
 *
 * Builds WKWS 94.8 ("We Know We Suck") world & frontend visual replacements:
 *  - data/models/frontend.txd              (replaces fe_radio1 at 128x128 BGRA alpha)
 *  - data/models/gta3.img/indradio.txd     (replaces headsign_128 at 256x256 opaque BGRA)
 *  - data/models/gta3.img/block4grn.txd    (replaces headlit at 256x256 opaque BGRA)
 *  - data/models/gta3.img/combroadwy2.txd  (replaces headlit at 256x256 opaque BGRA)
 *  - data/models/gta3.img/combroadwyrd.txd (replaces headlit at 256x256 opaque BGRA)
 *  - data/models/gta3.img/comsub_c.txd     (replaces headlit at 256x256 opaque BGRA)
 *  - data/models/gta3.img/comtunel.txd     (replaces headlit at 256x256 opaque BGRA)
 *  - data/models/gta3.img/othersubside.txd (replaces headlit at 256x256 opaque BGRA)
 *
 * Also writes 512x512 review mockups under dist/wkws-mockups/ (and optional artifact dir).
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { decodePngRgba, encodePngRgba, type TxdTextureInput } from "./build-menu-txd.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();

export const WKWS_BILLBOARD_TXDS = [
  "block4grn.txd",
  "combroadwy2.txd",
  "combroadwyrd.txd",
  "comsub_c.txd",
  "comtunel.txd",
  "othersubside.txd",
] as const;

// ============================================================================
// Environment & IMG Helpers
// ============================================================================
function readEnvKey(repoDir: string, key: string): string | null {
  const fromEnv = Deno.env.get(key);
  if (fromEnv) return fromEnv.trim().replace(/^["']|["']$/g, "");
  try {
    const envText = Deno.readTextFileSync(join(repoDir, ".env"));
    const re = new RegExp(`^${key}=(.+)$`, "m");
    const m = envText.match(re);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {
    // Ignore missing .env
  }
  return null;
}

function readGta3Dir(repoDir: string): string {
  const val = readEnvKey(repoDir, "GTA3");
  if (!val) throw new Error("GTA3 missing from .env");
  return val;
}

function resolveFfmpegBin(repoDir: string): string {
  const envVal = readEnvKey(repoDir, "FFMPEG");
  if (envVal) return envVal;
  const localTool = join(repoDir, "tools", "ffmpeg.exe");
  try {
    Deno.statSync(localTool);
    return localTool;
  } catch {
    return "ffmpeg";
  }
}

function readFromImgArchive(gta3Dir: string, entryName: string): Uint8Array {
  const dirBytes = Deno.readFileSync(join(gta3Dir, "models", "gta3.dir"));
  const imgFile = Deno.openSync(join(gta3Dir, "models", "gta3.img"), {
    read: true,
  });
  try {
    const target = entryName.toLowerCase();
    for (let i = 0; i + 32 <= dirBytes.length; i += 32) {
      const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset + i, 32);
      const off = dv.getUint32(0, true) * 2048;
      const sz = dv.getUint32(4, true) * 2048;
      const name = dec
        .decode(dirBytes.subarray(i + 8, i + 32))
        .replace(/\0.*/, "");
      if (name.toLowerCase() === target) {
        const buf = new Uint8Array(sz);
        imgFile.seekSync(off, Deno.SeekMode.Start);
        imgFile.readSync(buf);
        return buf;
      }
    }
    throw new Error(
      `${entryName} not found in ${join(gta3Dir, "models", "gta3.img")}`,
    );
  } finally {
    imgFile.close();
  }
}

async function writeAtomic(targetPath: string, data: Uint8Array) {
  await ensureDir(join(targetPath, ".."));
  const tmpPath = `${targetPath}.${Date.now()}.tmp`;
  await Deno.writeFile(tmpPath, data);
  try {
    await Deno.remove(targetPath);
  } catch {
    // Ignore missing target
  }
  await Deno.rename(tmpPath, targetPath);
}

// ============================================================================
// RenderWare Binary Chunk Patcher (Preserves All Non-Target Textures Intact)
// ============================================================================
function readCStr(buf: Uint8Array, off: number, maxLen = 32): string {
  let end = off;
  while (end < off + maxLen && buf[end] !== 0) end++;
  return dec.decode(buf.subarray(off, end));
}

function writeFixedCString(buf: Uint8Array, offset: number, str: string) {
  const bytes = enc.encode(str);
  buf.set(bytes.subarray(0, 31), offset);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function rwChunk(type: number, payload: Uint8Array, ver: number): Uint8Array {
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, ver >>> 0, true);
  return concatBytes([hdr, payload]);
}

function buildRwTextureNativeVer(
  tex: TxdTextureInput,
  ver: number,
  maskName = "",
): Uint8Array {
  const pixelBytes = tex.width * tex.height * 4;
  const structPayload = new Uint8Array(88 + 4 + pixelBytes);
  const sdv = new DataView(structPayload.buffer);

  sdv.setUint32(0, 8, true); // platformId = D3D8
  sdv.setUint32(4, 0x1102, true); // filter = LINEAR, u = WRAP, v = WRAP
  writeFixedCString(structPayload, 8, tex.name);
  writeFixedCString(structPayload, 40, maskName);
  sdv.setUint32(72, 0x0500, true); // RASTER_8888
  sdv.setUint32(76, tex.opaque ? 0 : 1, true); // hasAlpha
  sdv.setUint16(80, tex.width, true);
  sdv.setUint16(82, tex.height, true);
  structPayload[84] = 32; // bpp
  structPayload[85] = 1; // mipmapCount
  structPayload[86] = 4; // rasterType = TEXTURE
  structPayload[87] = 0; // compression = none (D3DFMT_A8R8G8B8)
  sdv.setUint32(88, pixelBytes, true);

  for (let i = 0; i < tex.width * tex.height; i++) {
    const src = i * 4;
    const dst = 92 + src;
    structPayload[dst + 0] = tex.rgba[src + 2]; // B
    structPayload[dst + 1] = tex.rgba[src + 1]; // G
    structPayload[dst + 2] = tex.rgba[src + 0]; // R
    structPayload[dst + 3] = tex.opaque ? 255 : tex.rgba[src + 3]; // A
  }

  const structChunk = rwChunk(0x01, structPayload, ver);
  const extChunk = rwChunk(0x03, new Uint8Array(0), ver);
  return rwChunk(0x15, concatBytes([structChunk, extChunk]), ver);
}

function patchTxdReplacingTextures(
  txdBytes: Uint8Array,
  replacements: Map<string, TxdTextureInput>,
): Uint8Array {
  const dv = new DataView(
    txdBytes.buffer,
    txdBytes.byteOffset,
    txdBytes.byteLength,
  );
  const rootType = dv.getUint32(0, true);
  const rootSize = dv.getUint32(4, true);
  const rootVer = dv.getUint32(8, true);
  if (rootType !== 0x16 || 12 + rootSize > txdBytes.length) {
    throw new Error("Invalid RW TexDictionary header");
  }

  const matched = new Set<string>();
  const children: Uint8Array[] = [];
  let pos = 12;
  const end = 12 + rootSize;

  while (pos + 12 <= end) {
    const cType = dv.getUint32(pos, true);
    const cSize = dv.getUint32(pos + 4, true);
    const cVer = dv.getUint32(pos + 8, true);
    const total = 12 + cSize;
    if (cType === 0x15) {
      const texName = readCStr(txdBytes, pos + 24 + 8, 32).toLowerCase();
      const rep = replacements.get(texName);
      if (rep) {
        matched.add(texName);
        children.push(buildRwTextureNativeVer(rep, cVer));
        pos += total;
        continue;
      }
    }
    children.push(txdBytes.subarray(pos, pos + total));
    pos += total;
  }

  for (const key of replacements.keys()) {
    if (!matched.has(key)) {
      throw new Error(`Expected texture "${key}" was not found in TXD`);
    }
  }

  return rwChunk(0x16, concatBytes(children), rootVer);
}

// ============================================================================
// FFmpeg Decode + Noise / Compositing Helpers
// ============================================================================
async function decodeViaFfmpeg(
  ffmpegBin: string,
  inputPath: string,
  width: number,
  height: number,
  vfFilter?: string,
): Promise<Uint8Array> {
  const vf = vfFilter ?? `scale=${width}:${height}:flags=lanczos`;
  const cmd = new Deno.Command(ffmpegBin, {
    args: [
      "-v",
      "error",
      "-y",
      "-i",
      inputPath,
      "-vf",
      vf,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "pipe:1",
    ],
    stdout: "piped",
    stderr: "piped",
  });
  const res = await cmd.output();
  if (!res.success) {
    const err = dec.decode(res.stderr);
    throw new Error(`ffmpeg decode failed for ${inputPath}: ${err}`);
  }
  const expected = width * height * 4;
  if (res.stdout.length !== expected) {
    throw new Error(
      `ffmpeg output size mismatch for ${inputPath}: got ${res.stdout.length}, expected ${expected}`,
    );
  }
  return res.stdout;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2d(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm(x: number, y: number, seed = 42, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/**
 * Flood-fills border-connected chroma/white background to alpha=0,
 * feathers a smooth 1.5px transition perimeter, and despills fringe colors.
 */
function keyBorderBackground(
  rgba: Uint8Array,
  w: number,
  h: number,
  mode: "white" | "green",
): Uint8Array {
  const out = new Uint8Array(rgba);
  const isBg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isBgPixel = (idx: number): boolean => {
    const p = idx * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    if (mode === "white") {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      return r > 224 && g > 224 && b > 224 && mx - mn < 32;
    } else {
      const maxRb = Math.max(r, b);
      return g > 115 && g - maxRb > 34;
    }
  };

  const tryPush = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = y * w + x;
    if (isBg[idx]) return;
    if (isBgPixel(idx)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx / w) | 0;
    tryPush(x - 1, y);
    tryPush(x + 1, y);
    tryPush(x, y - 1);
    tryPush(x, y + 1);
  }

  // Distance-1 neighbor check for clean anti-aliased border + despill
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      if (isBg[idx]) {
        out[p + 3] = 0;
        continue;
      }
      let bgNeighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h || isBg[ny * w + nx]) {
            bgNeighbors++;
          }
        }
      }
      if (bgNeighbors > 0) {
        if (mode === "green") {
          const r = out[p];
          const b = out[p + 2];
          const maxRb = Math.max(r, b);
          if (out[p + 1] > maxRb) {
            out[p + 1] = maxRb;
          }
          const gExcess = rgba[p + 1] - maxRb;
          if (gExcess > 10) {
            out[p + 3] = clampByte(255 * (1 - clamp01((gExcess - 10) / 36)));
          }
        } else {
          const lum = (out[p] + out[p + 1] + out[p + 2]) / 3;
          if (lum > 180) {
            out[p + 3] = clampByte(255 * (1 - clamp01((lum - 180) / 60)));
          }
        }
      }
      // Subtle global green spill suppression across badge edges
      if (mode === "green" && out[p + 1] > Math.max(out[p], out[p + 2]) + 8) {
        out[p + 1] = Math.max(out[p], out[p + 2]);
      }
    }
  }
  return out;
}

/**
 * Punches out the 4 isolated corner mounting holes on the warped steel plate
 * so the Harwood studio facade wall shows darkly through them instead of white dots.
 */
function punchCornerBoltHoles(rgba: Uint8Array, w: number, h: number): void {
  const isBg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isBrightNeutral = (idx: number) => {
    const p = idx * 4;
    if (rgba[p + 3] === 0) return false;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    return r > 205 && g > 205 && b > 205 && mx - mn < 36;
  };

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    if (ny > 0.22 && ny < 0.78) continue;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      if (nx > 0.22 && nx < 0.78) continue;
      const idx = y * w + x;
      if (!isBg[idx] && isBrightNeutral(idx)) {
        isBg[idx] = 1;
        queue[tail++] = idx;
      }
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx / w) | 0;
    const nx = x / w;
    const ny = y / h;
    if ((nx > 0.24 && nx < 0.76) || (ny > 0.24 && ny < 0.76)) continue;
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || xx >= w || yy < 0 || yy >= h) continue;
      const nIdx = yy * w + xx;
      if (!isBg[nIdx] && isBrightNeutral(nIdx)) {
        isBg[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  for (let i = 0; i < w * h; i++) {
    if (isBg[i]) {
      rgba[i * 4 + 3] = 0;
    } else {
      const x = i % w;
      const y = (i / w) | 0;
      const nx = x / w;
      const ny = y / h;
      if ((nx <= 0.22 || nx >= 0.78) && (ny <= 0.22 || ny >= 0.78)) {
        let adj = 0;
        for (const [dx, dy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ]) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && xx < w && yy >= 0 && yy < h && isBg[yy * w + xx]) {
            adj++;
          }
        }
        if (adj > 0) {
          rgba[i * 4 + 3] = Math.min(rgba[i * 4 + 3], 96);
        }
      }
    }
  }
}

/**
 * Masks the neutral gray metal plate around the curved amber/parchment ribbon
 * so only the scrolled banner "WE KNOW WE SUCK" remains opaque.
 */
function extractScrollBannerFromSign(
  centeredSign: Uint8Array,
  S: number,
): {
  rgba: Uint8Array;
  w: number;
  h: number;
} {
  const x0 = Math.round(S * 0.23);
  const x1 = Math.round(S * 0.77);
  const y0 = Math.round(S * 0.675);
  const y1 = Math.round(S * 0.805);
  const bw = x1 - x0;
  const bh = y1 - y0;
  const rgba = new Uint8Array(bw * bh * 4);

  // Copy pixels first
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const sp = ((y0 + y) * S + (x0 + x)) * 4;
      const dp = (y * bw + x) * 4;
      rgba[dp + 0] = centeredSign[sp + 0];
      rgba[dp + 1] = centeredSign[sp + 1];
      rgba[dp + 2] = centeredSign[sp + 2];
      rgba[dp + 3] = centeredSign[sp + 3];
    }
  }

  // Soft curved ribbon envelope: keeps the scrolled banner + lower crest finial cleanly
  // while trimming any steel-plate corners above/outside the arched ribbon shape
  for (let y = 0; y < bh; y++) {
    const vy = y / bh;
    for (let x = 0; x < bw; x++) {
      const ux = x / bw;
      const dx = Math.abs(ux - 0.5) * 2; // 0 at center, 1 at edges
      // Ribbon center bows gently downward in middle: y_arch = 0.44 + 0.14*(1 - dx^2)
      const ribbonY = 0.36 + 0.18 * (1 - dx * dx);
      const halfThick = 0.31 - 0.08 * dx * dx;
      const distArch = Math.abs(vy - ribbonY) / halfThick;
      const xFade = smoothstep(1.0, 0.84, dx);
      const yFade = smoothstep(1.18, 0.82, distArch);
      const dp = (y * bw + x) * 4;
      const r = rgba[dp + 0];
      const g = rgba[dp + 1];
      const b = rgba[dp + 2];
      // Boost warm parchment/gold readability slightly
      rgba[dp + 0] = clampByte(r * 1.09 + 10);
      rgba[dp + 1] = clampByte(g * 1.03 + 4);
      rgba[dp + 2] = clampByte(b * 0.9);
      rgba[dp + 3] = clampByte(rgba[dp + 3] * xFade * yFade);
    }
  }

  return { rgba, w: bw, h: bh };
}

/**
 * Downsamples RGBA buffer with premultiplied alpha box filter (exact integer factor).
 */
function downsamplePremul(
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8Array {
  const dst = new Uint8Array(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy0 = Math.floor(y * scaleY);
    const sy1 = Math.min(srcH, Math.max(sy0 + 1, Math.floor((y + 1) * scaleY)));
    for (let x = 0; x < dstW; x++) {
      const sx0 = Math.floor(x * scaleX);
      const sx1 = Math.min(
        srcW,
        Math.max(sx0 + 1, Math.floor((x + 1) * scaleX)),
      );
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const sp = (sy * srcW + sx) * 4;
          const a = src[sp + 3] / 255;
          accR += src[sp + 0] * a;
          accG += src[sp + 1] * a;
          accB += src[sp + 2] * a;
          accA += a;
          count++;
        }
      }
      const dp = (y * dstW + x) * 4;
      if (accA > 1e-4) {
        dst[dp + 0] = clampByte(accR / accA);
        dst[dp + 1] = clampByte(accG / accA);
        dst[dp + 2] = clampByte(accB / accA);
        dst[dp + 3] = clampByte((accA / count) * 255);
      }
    }
  }
  return dst;
}

/**
 * Finds bounding box of non-transparent pixels, crops & rescales centered into dstW x dstH.
 */
function centerCutoutOnCanvas(
  src: Uint8Array,
  w: number,
  h: number,
  dstW: number,
  dstH: number,
  marginFrac = 0.06,
): Uint8Array {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[(y * w + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return new Uint8Array(dstW * dstH * 4);
  }
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const availW = dstW * (1 - 2 * marginFrac);
  const availH = dstH * (1 - 2 * marginFrac);
  const scale = Math.min(availW / bw, availH / bh);
  const drawW = bw * scale;
  const drawH = bh * scale;
  const offX = (dstW - drawW) * 0.5;
  const offY = (dstH - drawH) * 0.5;

  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const u = (x + 0.5 - offX) / scale + minX;
      const v = (y + 0.5 - offY) / scale + minY;
      if (u < minX - 0.5 || u > maxX + 0.5 || v < minY - 0.5 || v > maxY + 0.5)
        continue;
      const x0 = Math.max(0, Math.min(w - 1, Math.floor(u)));
      const y0 = Math.max(0, Math.min(h - 1, Math.floor(v)));
      const x1 = Math.max(0, Math.min(w - 1, x0 + 1));
      const y1 = Math.max(0, Math.min(h - 1, y0 + 1));
      const tx = clamp01(u - x0);
      const ty = clamp01(v - y0);

      const sample = (sx: number, sy: number) => {
        const idx = (sy * w + sx) * 4;
        const a = src[idx + 3] / 255;
        return [src[idx] * a, src[idx + 1] * a, src[idx + 2] * a, a];
      };
      const p00 = sample(x0, y0);
      const p10 = sample(x1, y0);
      const p01 = sample(x0, y1);
      const p11 = sample(x1, y1);
      const lerp = (i: number) =>
        (p00[i] * (1 - tx) + p10[i] * tx) * (1 - ty) +
        (p01[i] * (1 - tx) + p11[i] * tx) * ty;
      const a = lerp(3);
      const dp = (y * dstW + x) * 4;
      if (a > 1e-4) {
        out[dp + 0] = clampByte(lerp(0) / a);
        out[dp + 1] = clampByte(lerp(1) / a);
        out[dp + 2] = clampByte(lerp(2) / a);
        out[dp + 3] = clampByte(a * 255);
      }
    }
  }
  return out;
}

function alphaOver(
  dst: Uint8Array,
  dstW: number,
  dstH: number,
  src: Uint8Array,
  srcW: number,
  srcH: number,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  opacity = 1.0,
) {
  for (let dy = 0; dy < destH; dy++) {
    const ty = destY + dy;
    if (ty < 0 || ty >= dstH) continue;
    const v = ((dy + 0.5) / destH) * (srcH - 1);
    const y0 = Math.floor(v);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = v - y0;

    for (let dx = 0; dx < destW; dx++) {
      const tx = destX + dx;
      if (tx < 0 || tx >= dstW) continue;
      const u = ((dx + 0.5) / destW) * (srcW - 1);
      const x0 = Math.floor(u);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = u - x0;

      const s = (sx: number, sy: number) => {
        const idx = (sy * srcW + sx) * 4;
        const a = (src[idx + 3] / 255) * opacity;
        return [src[idx] * a, src[idx + 1] * a, src[idx + 2] * a, a];
      };
      const p00 = s(x0, y0);
      const p10 = s(x1, y0);
      const p01 = s(x0, y1);
      const p11 = s(x1, y1);
      const l = (i: number) =>
        (p00[i] * (1 - fx) + p10[i] * fx) * (1 - fy) +
        (p01[i] * (1 - fx) + p11[i] * fx) * fy;

      const sa = clamp01(l(3));
      if (sa <= 0.001) continue;
      const sr = l(0) / sa;
      const sg = l(1) / sa;
      const sb = l(2) / sa;

      const dp = (ty * dstW + tx) * 4;
      const da = dst[dp + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA > 1e-4) {
        dst[dp + 0] = clampByte((sr * sa + dst[dp + 0] * da * (1 - sa)) / outA);
        dst[dp + 1] = clampByte((sg * sa + dst[dp + 1] * da * (1 - sa)) / outA);
        dst[dp + 2] = clampByte((sb * sa + dst[dp + 2] * da * (1 - sa)) / outA);
        dst[dp + 3] = clampByte(outA * 255);
      }
    }
  }
}

// ============================================================================
// Procedural Image Compositors (512x512 Master -> Exact Target Resolutions)
// ============================================================================
function buildStudioSignMaster512(plateCutout512: Uint8Array): Uint8Array {
  const S = 512;
  const canvas = new Uint8Array(S * S * 4);

  // 1. Weathered Harwood studio steel facade backing (echoes vanilla slate-blue tones + heavy rust/grime)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = x / S;
      const ny = y / S;
      const grit = fbm(nx * 14, ny * 14, 701, 4);
      const streak = fbm(nx * 5, ny * 26, 919, 3);
      const edgeDist = Math.min(nx, 1 - nx, ny, 1 - ny);
      const vignette = 0.62 + 0.38 * smoothstep(0.0, 0.22, edgeDist);

      let r = (54 + grit * 24 + (streak - 0.5) * 14) * vignette;
      let g = (74 + grit * 26 + (streak - 0.5) * 14) * vignette;
      let b = (98 + grit * 28 + (streak - 0.5) * 12) * vignette;

      // Oxidation stains along facade seams
      const rustMask = smoothstep(0.62, 0.85, fbm(nx * 9 + 4, ny * 9, 444, 4));
      r = r * (1 - rustMask * 0.65) + 88 * (rustMask * 0.65);
      g = g * (1 - rustMask * 0.65) + 48 * (rustMask * 0.65);
      b = b * (1 - rustMask * 0.65) + 30 * (rustMask * 0.65);

      const dp = (y * S + x) * 4;
      canvas[dp + 0] = clampByte(r);
      canvas[dp + 1] = clampByte(g);
      canvas[dp + 2] = clampByte(b);
      canvas[dp + 3] = 255;
    }
  }

  // 2. Centered warped plate scaled cleanly inside facade (with punched-out bolt holes!)
  const centeredPlate = centerCutoutOnCanvas(plateCutout512, S, S, S, S, 0.045);
  punchCornerBoltHoles(centeredPlate, S, S);

  // Cast deep drop shadow from warped plate onto wall
  const shOffX = 8;
  const shOffY = 10;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const sx = x - shOffX;
      const sy = y - shOffY;
      if (sx < 0 || sy < 0 || sx >= S || sy >= S) continue;
      let sumA = 0;
      let cnt = 0;
      for (let oy = -4; oy <= 4; oy += 2) {
        for (let ox = -4; ox <= 4; ox += 2) {
          const px = Math.max(0, Math.min(S - 1, sx + ox));
          const py = Math.max(0, Math.min(S - 1, sy + oy));
          sumA += centeredPlate[(py * S + px) * 4 + 3] / 255;
          cnt++;
        }
      }
      const shadow = (sumA / cnt) * 0.78;
      const dp = (y * S + x) * 4;
      canvas[dp + 0] = clampByte(canvas[dp + 0] * (1 - shadow));
      canvas[dp + 1] = clampByte(canvas[dp + 1] * (1 - shadow));
      canvas[dp + 2] = clampByte(canvas[dp + 2] * (1 - shadow));
    }
  }

  // Warm amber tint/patina boost across the steel sign plate
  for (let i = 0; i < S * S; i++) {
    const p = i * 4;
    if (centeredPlate[p + 3] > 0) {
      centeredPlate[p + 0] = clampByte(centeredPlate[p + 0] * 1.07 + 6);
      centeredPlate[p + 1] = clampByte(centeredPlate[p + 1] * 0.99);
      centeredPlate[p + 2] = clampByte(centeredPlate[p + 2] * 0.89);
    }
  }

  alphaOver(canvas, S, S, centeredPlate, S, S, 0, 0, S, S, 1.0);
  return canvas;
}

function buildArsonBillboardMaster512(
  factoryBg512: Uint8Array,
  badgeCutout512: Uint8Array,
  signPlate512: Uint8Array,
): Uint8Array {
  const S = 512;
  const out = new Uint8Array(factoryBg512);

  // 1. Subtle moody amber-industrial color grade on user's factory interior placeholder
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p = (y * S + x) * 4;
      const nx = x / S;
      const ny = y / S;
      const rad = Math.hypot((nx - 0.5) * 1.1, (ny - 0.45) * 1.1);
      const vig = 1.0 - 0.32 * smoothstep(0.36, 0.94, rad);
      const r = out[p + 0] * 0.99 * vig + 9 * vig;
      const g = out[p + 1] * 0.92 * vig + 4 * vig;
      const b = out[p + 2] * 0.83 * vig;
      out[p + 0] = clampByte(r);
      out[p + 1] = clampByte(g);
      out[p + 2] = clampByte(b);
      out[p + 3] = 255;
    }
  }

  // 2. Centered WKWS 94.8 badge sized so industrial catwalk, windows & DANGER tape frame it
  const badgeCentered = centerCutoutOnCanvas(badgeCutout512, S, S, S, S, 0.04);
  const bSize = 232;
  const bX = Math.round((S - bSize) * 0.5);
  const bY = 90;

  const badgeShadow = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    badgeShadow[i * 4 + 0] = 8;
    badgeShadow[i * 4 + 1] = 6;
    badgeShadow[i * 4 + 2] = 5;
    badgeShadow[i * 4 + 3] = badgeCentered[i * 4 + 3];
  }
  alphaOver(out, S, S, badgeShadow, S, S, bX + 8, bY + 10, bSize, bSize, 0.78);
  alphaOver(out, S, S, badgeCentered, S, S, bX, bY, bSize, bSize, 0.97);

  // 3. Extract the curved brass/parchment ribbon ("WE KNOW WE SUCK") with shaped drop shadow
  const centeredSign = centerCutoutOnCanvas(signPlate512, S, S, S, S, 0.045);
  const banner = extractScrollBannerFromSign(centeredSign, S);
  const banDrawW = 318;
  const banDrawH = Math.round((banner.h / banner.w) * banDrawW);
  const banX = Math.round((S - banDrawW) * 0.5);
  const banY = 334;

  const bannerShadow = new Uint8Array(banner.w * banner.h * 4);
  for (let i = 0; i < banner.w * banner.h; i++) {
    bannerShadow[i * 4 + 0] = 6;
    bannerShadow[i * 4 + 1] = 4;
    bannerShadow[i * 4 + 2] = 3;
    bannerShadow[i * 4 + 3] = banner.rgba[i * 4 + 3];
  }
  alphaOver(
    out,
    S,
    S,
    bannerShadow,
    banner.w,
    banner.h,
    banX + 5,
    banY + 7,
    banDrawW,
    banDrawH,
    0.85,
  );
  alphaOver(
    out,
    S,
    S,
    banner.rgba,
    banner.w,
    banner.h,
    banX,
    banY,
    banDrawW,
    banDrawH,
    0.99,
  );

  // 4. Heavy arson fire, smoke soot, heat blisters & extinguished ash streaks
  // Burns aggressively from bottom-left & top-right corners while keeping center logo & slogan readable
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = x / S;
      const ny = y / S;
      const p = (y * S + x) * 4;
      let r = out[p + 0];
      let g = out[p + 1];
      let b = out[p + 2];

      // Readability protection factor (protects centered badge & ribbon)
      const dxLogo = Math.abs(nx - 0.5) / 0.225;
      const dyLogo = Math.abs(ny - 0.4) / 0.225;
      const logoClear = clamp01(Math.max(dxLogo, dyLogo) - 0.78) / 0.45;
      const dxBan = Math.abs(nx - 0.5) / 0.295;
      const dyBan = Math.abs(ny - 0.73) / 0.07;
      const banClear = clamp01(Math.max(dxBan, dyBan) - 0.76) / 0.45;
      const protectCenter =
        0.14 + 0.86 * Math.min(clamp01(logoClear), clamp01(banClear));

      // Organic flame warp
      const warpX = (fbm(nx * 5.2, ny * 5.2, 111, 3) - 0.5) * 0.15;
      const warpY = (fbm(nx * 5.2 + 3.1, ny * 5.2 + 1.7, 222, 3) - 0.5) * 0.17;
      const wx = nx + warpX;
      const wy = ny + warpY;

      const edgeProximity =
        Math.max(
          smoothstep(0.14, 0.0, wx),
          smoothstep(0.86, 1.0, wx),
          smoothstep(0.13, 0.0, wy),
          smoothstep(0.86, 1.0, wy),
        ) * 0.88;

      const flareBL = Math.exp(
        -((wx - 0.05) ** 2 / 0.095 + (wy - 0.94) ** 2 / 0.17),
      );
      const flareTR = Math.exp(
        -((wx - 0.94) ** 2 / 0.085 + (wy - 0.07) ** 2 / 0.14),
      );
      const patchMid = fbm(nx * 7.5, ny * 4.2, 333, 4);
      const fireHeat = clamp01(
        (edgeProximity * 0.74 +
          flareBL * 0.95 +
          flareTR * 0.88 +
          Math.max(0, patchMid - 0.6) * 0.95) *
          (0.24 + 0.76 * protectCenter),
      );

      // Rising vertical smoke soot tongues across frame
      const sootPlume = smoothstep(
        0.52,
        0.86,
        fbm(nx * 8.2, ny * 2.6 - nx * 0.25, 555, 4) * 0.72 +
          Math.max(0, 1 - ny) * 0.14 +
          fireHeat * 0.42,
      );
      const sootAmt = sootPlume * (0.18 + 0.36 * protectCenter);
      r *= 1 - sootAmt;
      g *= 1 - sootAmt * 1.03;
      b *= 1 - sootAmt * 1.07;

      // Heat-scorched amber-brown blister ring outside blackened carbon core
      const scorchBand =
        smoothstep(0.36, 0.54, fireHeat) *
        (1 - smoothstep(0.56, 0.74, fireHeat));
      const blisterCrack = smoothstep(
        0.42,
        0.74,
        fbm(nx * 32, ny * 32, 777, 3),
      );
      r =
        r * (1 - scorchBand * 0.48) +
        (96 - blisterCrack * 48) * (scorchBand * 0.48);
      g =
        g * (1 - scorchBand * 0.58) +
        (54 - blisterCrack * 30) * (scorchBand * 0.58);
      b =
        b * (1 - scorchBand * 0.68) +
        (24 - blisterCrack * 16) * (scorchBand * 0.68);

      // Deep blackened carbon char core
      const charAmt = smoothstep(0.54, 0.75, fireHeat);
      const charTex = 10 + fbm(nx * 40, ny * 40, 888, 3) * 22;
      r = r * (1 - charAmt * 0.94) + charTex * (charAmt * 0.94);
      g = g * (1 - charAmt * 0.95) + charTex * 0.92 * (charAmt * 0.95);
      b = b * (1 - charAmt * 0.96) + charTex * 0.88 * (charAmt * 0.96);

      // Fine extinguished pale-grey ash crust & charred water/foam vertical streaks
      const ashFine = fbm(nx * 34, ny * 28, 999, 4);
      const ashStreak = smoothstep(0.56, 0.78, fbm(nx * 38, ny * 3.2, 1212, 3));
      const ashMask =
        clamp01(
          charAmt * smoothstep(0.54, 0.8, ashFine) * 0.68 +
            ashStreak * smoothstep(0.42, 0.84, fireHeat) * 0.42,
        ) * 0.65;
      const ashTone = 136 + ashFine * 60;
      r = r * (1 - ashMask) + ashTone * ashMask;
      g = g * (1 - ashMask) + (ashTone - 4) * ashMask;
      b = b * (1 - ashMask) + (ashTone - 10) * ashMask;

      // Subtle panel seam grooves on physical outdoor billboard sheeting
      const seam =
        Math.abs(ny - 0.333) < 0.0022 || Math.abs(ny - 0.666) < 0.0022
          ? 0.14
          : 0;
      if (seam > 0) {
        r *= 1 - seam;
        g *= 1 - seam;
        b *= 1 - seam;
      }

      out[p + 0] = clampByte(r);
      out[p + 1] = clampByte(g);
      out[p + 2] = clampByte(b);
      out[p + 3] = 255;
    }
  }

  return out;
}

// ============================================================================
// Main Build Entry Point
// ============================================================================
export async function buildWkwsAssets(
  repoDir: string,
  extraMockupDir?: string,
): Promise<{
  bytes: Record<string, number>;
  mockupPaths: string[];
}> {
  const gta3Dir = readGta3Dir(repoDir);
  const ffmpegBin = resolveFfmpegBin(repoDir);
  const assetsDir = join(repoDir, "plugins", "Radio", "assets");
  const studioSignRawPath = join(assetsDir, "wkws_studio_sign_raw.jpg");
  const menuIconRawPath = join(assetsDir, "wkws_menu_icon_raw.jpg");
  const billboardBgPath = join(assetsDir, "wkws_billboard_placeholder.png");

  // Decode & normalize master 512x512 layers via ffmpeg Lanczos
  const studioRaw512 = await decodeViaFfmpeg(
    ffmpegBin,
    studioSignRawPath,
    512,
    512,
  );
  const menuRaw512 = await decodeViaFfmpeg(
    ffmpegBin,
    menuIconRawPath,
    512,
    512,
  );
  const billboardBg512 = await decodeViaFfmpeg(
    ffmpegBin,
    billboardBgPath,
    512,
    512,
    "scale=512:-1:flags=lanczos,crop=512:512:0:(ih-512)*0.52",
  );

  // Key cutouts
  const signCutout512 = keyBorderBackground(studioRaw512, 512, 512, "white");
  const menuCutout512 = keyBorderBackground(menuRaw512, 512, 512, "green");

  // Compose 512x512 masters
  const feLogoMaster512 = centerCutoutOnCanvas(
    menuCutout512,
    512,
    512,
    512,
    512,
    0.05,
  );
  const studioSignMaster512 = buildStudioSignMaster512(signCutout512);
  const billboardMaster512 = buildArsonBillboardMaster512(
    billboardBg512,
    menuCutout512,
    signCutout512,
  );

  // Write high-res preview PNGs
  const mockupOutDir = join(repoDir, "dist", "wkws-mockups");
  await ensureDir(mockupOutDir);
  const mockupData: Array<[string, Uint8Array]> = [
    [
      "wkws_audio_icon_mockup.png",
      await encodePngRgba(512, 512, feLogoMaster512),
    ],
    [
      "wkws_building_sign_mockup.png",
      await encodePngRgba(512, 512, studioSignMaster512),
    ],
    [
      "wkws_billboard_mockup.png",
      await encodePngRgba(512, 512, billboardMaster512),
    ],
  ];
  const mockupPaths: string[] = [];
  for (const [name, png] of mockupData) {
    const p1 = join(mockupOutDir, name);
    await writeAtomic(p1, png);
    mockupPaths.push(p1);
    if (extraMockupDir) {
      await ensureDir(extraMockupDir);
      await writeAtomic(join(extraMockupDir, name), png);
    }
  }

  // Downsample textures for GTA III TXDs
  const feRadio1Rgba128 = downsamplePremul(feLogoMaster512, 512, 512, 128, 128);
  const headSignRgba256 = downsamplePremul(
    studioSignMaster512,
    512,
    512,
    256,
    256,
  );
  const headLitRgba256 = downsamplePremul(
    billboardMaster512,
    512,
    512,
    256,
    256,
  );

  const bytes: Record<string, number> = {};

  // 1. frontend.txd (fe_radio1 + fe_radio8 Liberty Soul FM)
  const srcFrontendPath = join(gta3Dir, "models", "frontend.txd");
  const outFrontendPath = join(repoDir, "data", "models", "frontend.txd");
  const feRadio8Path = join(repoDir, "plugins", "MenuLogo", "fe_radio8.png");
  const frontendReplacements = new Map<string, TxdTextureInput>([
    [
      "fe_radio1",
      {
        name: "fe_radio1",
        width: 128,
        height: 128,
        rgba: feRadio1Rgba128,
        opaque: false,
      },
    ],
  ]);
  try {
    const fe8 = await decodePngRgba(await Deno.readFile(feRadio8Path));
    frontendReplacements.set("fe_radio8", {
      name: "fe_radio8",
      width: fe8.width,
      height: fe8.height,
      rgba: fe8.rgba,
      opaque: false,
    });
  } catch {
    // Optional fe_radio8.png not present
  }
  const patchedFrontend = patchTxdReplacingTextures(
    await Deno.readFile(srcFrontendPath),
    frontendReplacements,
  );
  await writeAtomic(outFrontendPath, patchedFrontend);
  bytes["frontend.txd"] = patchedFrontend.length;

  // 2. indradio.txd (headsign_128)
  const outIndRadioPath = join(
    repoDir,
    "data",
    "models",
    "gta3.img",
    "indradio.txd",
  );
  const patchedIndRadio = patchTxdReplacingTextures(
    readFromImgArchive(gta3Dir, "indradio.txd"),
    new Map([
      [
        "headsign_128",
        {
          name: "headsign_128",
          width: 256,
          height: 256,
          rgba: headSignRgba256,
          opaque: true,
        },
      ],
    ]),
  );
  await writeAtomic(outIndRadioPath, patchedIndRadio);
  bytes["indradio.txd"] = patchedIndRadio.length;

  // 3. All 6 Head Radio billboard TXDs (headlit)
  for (const txdName of WKWS_BILLBOARD_TXDS) {
    const outPath = join(repoDir, "data", "models", "gta3.img", txdName);
    const patched = patchTxdReplacingTextures(
      readFromImgArchive(gta3Dir, txdName),
      new Map([
        [
          "headlit",
          {
            name: "headlit",
            width: 256,
            height: 256,
            rgba: headLitRgba256,
            opaque: true,
          },
        ],
      ]),
    );
    await writeAtomic(outPath, patched);
    bytes[txdName] = patched.length;
  }

  return { bytes, mockupPaths };
}

if (import.meta.main) {
  const extraDir = Deno.args[0];
  const res = await buildWkwsAssets(Deno.cwd(), extraDir);
  console.log("Built WKWS visual assets:", res.bytes);
  console.log("Mockups:", res.mockupPaths);
}
