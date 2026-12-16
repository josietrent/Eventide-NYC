/**
 * build-burger-assets.ts
 *
 * Replaces GTA III's Noodle Shop & Noodle Stand textures:
 *  1. data/models/gta3.img/newbuildind.txd (dinerind in Chinatown)
 *     -> Remodeled into "King of the Frosties" (early-2012 Adirondack retro
 *        white clapboard, red-and-white trim/awning, retro marquee sign).
 *  2. data/models/gta3.img/noodle.txd (noodlesbox stands on Liberty Island & citywide)
 *     -> Swapped to "Shake Shack" (2012 NYC fast-service burger chain: dark
 *        slate & cedar kiosk paneling with emerald-green burger emblem & signage).
 */

import { join } from "jsr:@std/path@1";
import { ensureDir } from "jsr:@std/fs@1/ensure-dir";
import type { TxdTextureInput } from "./build-menu-txd.ts";

const enc = new TextEncoder();
const dec = new TextDecoder("latin1");

function readGta3Dir(repoDir: string): string {
  const fromEnv = Deno.env.get("GTA3");
  if (fromEnv) return fromEnv.trim().replace(/^["']|["']$/g, "");
  const envText = Deno.readTextFileSync(join(repoDir, ".env"));
  const m = envText.match(/^GTA3=(.+)$/m);
  if (!m) throw new Error("GTA3 missing from .env");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

async function readGta3ImgEntry(gta3Dir: string, entryName: string): Promise<Uint8Array> {
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));
  const imgFile = await Deno.open(join(gta3Dir, "models", "gta3.img"), { read: true });
  try {
    const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
    const target = entryName.toLowerCase();
    for (let i = 0; i + 32 <= dirBytes.length; i += 32) {
      const off = dv.getUint32(i, true) * 2048;
      const size = dv.getUint32(i + 4, true) * 2048;
      const name = dec.decode(dirBytes.subarray(i + 8, i + 32)).replace(/\0.*$/, "").toLowerCase();
      if (name === target) {
        const buf = new Uint8Array(size);
        await imgFile.seek(off, Deno.SeekMode.Start);
        let read = 0;
        while (read < size) {
          const n = await imgFile.read(buf.subarray(read));
          if (n === null) break;
          read += n;
        }
        return buf;
      }
    }
    throw new Error(`${entryName} not found in gta3.dir`);
  } finally {
    imgFile.close();
  }
}

function rwChunk(type: number, payload: Uint8Array, ver: number): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, type, true);
  dv.setUint32(4, payload.length, true);
  dv.setUint32(8, ver, true);
  out.set(payload, 12);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function writeCStr(buf: Uint8Array, off: number, len: number, str: string) {
  buf.fill(0, off, off + len);
  const b = enc.encode(str);
  buf.set(b.subarray(0, len - 1), off);
}

function readCStr(buf: Uint8Array, off: number, len: number): string {
  const slice = buf.subarray(off, off + len);
  const nul = slice.indexOf(0);
  return dec.decode(nul >= 0 ? slice.subarray(0, nul) : slice);
}

function buildRwTextureNativeVer(tex: TxdTextureInput, ver: number): Uint8Array {
  const pixelBytes = tex.width * tex.height * 4;
  const payload = new Uint8Array(92 + pixelBytes);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, 8, true); // D3D8
  dv.setUint32(4, 0x1102, true); // LINEAR | WRAP
  writeCStr(payload, 8, 32, tex.name);
  writeCStr(payload, 40, 32, "");
  dv.setUint32(72, 0x0500, true); // RASTER_8888
  dv.setUint32(76, tex.opaque ? 0 : 1, true);
  dv.setUint16(80, tex.width, true);
  dv.setUint16(82, tex.height, true);
  payload[84] = 32;
  payload[85] = 1;
  payload[86] = 4;
  payload[87] = 0;
  dv.setUint32(88, pixelBytes, true);
  for (let i = 0; i < tex.width * tex.height; i++) {
    const src = i * 4;
    const dst = 92 + src;
    payload[dst + 0] = tex.rgba[src + 2];
    payload[dst + 1] = tex.rgba[src + 1];
    payload[dst + 2] = tex.rgba[src + 0];
    payload[dst + 3] = tex.opaque ? 255 : tex.rgba[src + 3];
  }
  const sChunk = rwChunk(0x01, payload, ver);
  const eChunk = rwChunk(0x03, new Uint8Array(0), ver);
  return rwChunk(0x15, concatBytes([sChunk, eChunk]), ver);
}

function patchTxd(txdBytes: Uint8Array, reps: Map<string, TxdTextureInput>): Uint8Array {
  const dv = new DataView(txdBytes.buffer, txdBytes.byteOffset, txdBytes.byteLength);
  const rootType = dv.getUint32(0, true);
  const rootSize = dv.getUint32(4, true);
  const rootVer = dv.getUint32(8, true);
  if (rootType !== 0x16) throw new Error("Invalid TXD");

  const children: Uint8Array[] = [];
  let pos = 12;
  const end = 12 + rootSize;
  while (pos + 12 <= end) {
    const cType = dv.getUint32(pos, true);
    const cSize = dv.getUint32(pos + 4, true);
    const cVer = dv.getUint32(pos + 8, true);
    const total = 12 + cSize;
    if (cType === 0x15) {
      const name = readCStr(txdBytes, pos + 24 + 8, 32).toLowerCase();
      const rep = reps.get(name);
      if (rep) {
        children.push(buildRwTextureNativeVer(rep, cVer));
        pos += total;
        continue;
      }
    }
    children.push(txdBytes.subarray(pos, pos + total));
    pos += total;
  }
  return rwChunk(0x16, concatBytes(children), rootVer);
}

// 5x7 tiny pixel font for crisp signage
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

function drawText(
  rgba: Uint8Array,
  w: number,
  h: number,
  text: string,
  cx: number,
  cy: number,
  scale: number,
  r: number,
  g: number,
  b: number,
) {
  const totalW = text.length * 6 * scale - scale;
  const startX = Math.round(cx - totalW / 2);
  const startY = Math.round(cy - (7 * scale) / 2);
  for (let i = 0; i < text.length; i++) {
    const glyph = FONT[text[i].toUpperCase()] ?? FONT[" "];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== "1") continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = startX + i * 6 * scale + gx * scale + sx;
            const py = startY + gy * scale + sy;
            if (px >= 0 && px < w && py >= 0 && py < h) {
              const idx = (py * w + px) * 4;
              rgba[idx] = r;
              rgba[idx + 1] = g;
              rgba[idx + 2] = b;
              rgba[idx + 3] = 255;
            }
          }
        }
      }
    }
  }
}

function makeSolid(w: number, h: number, fn: (x: number, y: number) => [number, number, number]): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const idx = (y * w + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function renderShakeShackSign(name: string): TxdTextureInput {
  const W = 128;
  const H = 128;
  const rgba = makeSolid(W, H, (x, y) => {
    // Dark slate kiosk sign with emerald-green Shake Shack border
    const border = x < 5 || x >= W - 5 || y < 5 || y >= H - 5;
    if (border) return [64, 168, 70];
    const dBurger = Math.hypot(x - 64, y - 42);
    if (dBurger < 18) {
      // Simplified green burger icon
      if (y > 39 && y < 44) return [240, 245, 240];
      return [64, 168, 70];
    }
    return [28, 32, 34];
  });
  drawText(rgba, W, H, "SHAKE", 64, 78, 2, 245, 248, 245);
  drawText(rgba, W, H, "SHACK", 64, 98, 2, 69, 178, 74);
  return { name, width: W, height: H, rgba, opaque: true };
}

function renderKingFrostiesSign(name: string): TxdTextureInput {
  const W = 128;
  const H = 128;
  const rgba = makeSolid(W, H, (x, y) => {
    if (x < 4 || x >= W - 4 || y < 4 || y >= H - 4) return [188, 34, 34]; // cherry red trim
    if (y < 24 || y > 104) return [28, 128, 128]; // retro teal band
    return [246, 238, 218]; // warm cream marquee
  });
  drawText(rgba, W, H, "KING OF", 64, 35, 2, 188, 34, 34);
  drawText(rgba, W, H, "THE", 64, 50, 1, 188, 34, 34);
  drawText(rgba, W, H, "FROSTIES", 64, 65, 2, 26, 46, 58);
  drawText(rgba, W, H, "BURGERS", 64, 86, 2, 28, 128, 128);
  return { name, width: W, height: H, rgba, opaque: true };
}

function renderTatteredUsaFlag(name: string): TxdTextureInput {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  // Irregular ragged holes + frayed fly-edge notches
  const holes = [
    { x: 34, y: 78, rx: 11, ry: 8 },
    { x: 88, y: 42, rx: 14, ry: 10 },
    { x: 64, y: 96, rx: 9, ry: 12 },
    { x: 106, y: 84, rx: 10, ry: 9 },
    { x: 24, y: 30, rx: 7, ry: 6 },
  ];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const stripe = Math.floor((y / H) * 13);
      const inCanton = x < 54 && y < 70;
      let r = 216, g = 210, b = 196; // weathered off-white
      if (inCanton) {
        r = 28; g = 46; b = 92;
        const gx = (x - 6) % 9;
        const gy = (y - 6) % 10;
        if (x >= 6 && x < 50 && y >= 6 && y < 64 && Math.abs(gx - 4) + Math.abs(gy - 5) <= 2) {
          r = 224; g = 220; b = 210;
        }
      } else if (stripe % 2 === 0) {
        r = 164; g = 34; b = 36;
      }

      // Fabric weave + soot weathering
      const wave = 0.88 + 0.12 * Math.sin(x * 0.18 + y * 0.08);
      const grime = 0.82 + 0.18 * Math.sin(x * 0.37) * Math.cos(y * 0.29);
      r = Math.round(r * wave * grime);
      g = Math.round(g * wave * grime);
      b = Math.round(b * wave * grime);

      let alpha = 255;
      // Ragged right/bottom edge tears
      const edgeTatter = 122 - Math.abs(Math.sin(y * 0.23) * 8 + Math.cos(y * 0.51) * 5);
      if (x > edgeTatter) alpha = 0;

      for (const h of holes) {
        const nx = (x - h.x) / h.rx;
        const ny = (y - h.y) / h.ry;
        const wobble = 0.22 * Math.sin(Math.atan2(ny, nx) * 5 + h.x);
        const d = Math.sqrt(nx * nx + ny * ny) + wobble;
        if (d < 0.85) {
          alpha = 0;
        } else if (d < 1.15) {
          // Scorched/frayed dark rim around each hole
          r = Math.round(r * 0.42);
          g = Math.round(g * 0.38);
          b = Math.round(b * 0.36);
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = alpha;
    }
  }
  return { name, width: W, height: H, rgba, opaque: false };
}

function renderEventideDinerWindow(name: string): TxdTextureInput {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      // Dark interior bathed in sickly flickering violet light + creeping purple mould
      const vGlow = Math.max(0, 1 - Math.hypot((x - 64) / 60, (y - 54) / 48));
      const mouldNoise = Math.sin(x * 0.19) * Math.cos(y * 0.21) + 0.5 * Math.sin((x + y) * 0.31);
      const isMould = y > 82 - mouldNoise * 16 || (x < 18 + mouldNoise * 8 && y > 48);

      let r = Math.round(18 + 68 * vGlow);
      let g = Math.round(12 + 24 * vGlow);
      let b = Math.round(28 + 104 * vGlow);
      if (isMould) {
        const fuzz = 0.75 + 0.25 * Math.sin(x * 0.7 + y * 0.5);
        r = Math.round(88 * fuzz);
        g = Math.round(32 * fuzz);
        b = Math.round(112 * fuzz);
      }

      // Shattered glass crack lines radiating from two impact points
      for (const [cx, cy] of [[42, 46], [92, 68]]) {
        const dx = x - cx, dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        if (dist < 42 && (Math.abs(Math.sin(ang * 7)) < 0.08 || (dist > 14 && dist < 16))) {
          r = 180; g = 172; b = 198;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return { name, width: W, height: H, rgba, opaque: true };
}

function renderKingFrostiesCup(name: string): TxdTextureInput {
  const W = 128;
  const H = 128;
  const rgba = makeSolid(W, H, (x, y) => {
    if (y < 14 || y >= H - 10) return [188, 34, 34]; // cherry red rim
    if (y >= 14 && y < 22) return [28, 128, 128]; // retro teal accent
    // Vertical red-and-cream stripes with central cream badge
    const dx = Math.abs(x - 64);
    const dy = Math.abs(y - 68);
    if (dx * dx + dy * dy <= 34 * 34) return [246, 238, 218];
    return Math.floor(x / 16) % 2 === 0 ? [196, 36, 36] : [244, 240, 232];
  });
  // Simple golden crown + swirl emblem inside badge
  for (let y = 44; y <= 54; y++) {
    for (let x = 50; x <= 78; x++) {
      const peak =
        (x >= 50 && x <= 55 && y >= 44 + (x - 50)) ||
        (x >= 60 && x <= 68 && y >= 44 + Math.abs(x - 64)) ||
        (x >= 73 && x <= 78 && y >= 44 + (78 - x)) ||
        y >= 50;
      if (peak) {
        const idx = (y * W + x) * 4;
        rgba[idx] = 228;
        rgba[idx + 1] = 176;
        rgba[idx + 2] = 42;
      }
    }
  }
  drawText(rgba, W, H, "KING OF THE", 64, 68, 1, 188, 34, 34);
  drawText(rgba, W, H, "FROSTIES", 64, 82, 2, 26, 46, 58);
  // Dark amber resin oozing down from the top of the cone sign (Book Two)
  for (let x = 0; x < W; x++) {
    const dripLen = 14 + Math.round(16 * Math.abs(Math.sin(x * 0.17) * Math.cos(x * 0.07)));
    for (let y = 0; y < dripLen && y < H; y++) {
      const idx = (y * W + x) * 4;
      const edge = (y > dripLen - 3) ? 0.75 : 1.0;
      rgba[idx] = Math.round(122 * edge);
      rgba[idx + 1] = Math.round(62 * edge);
      rgba[idx + 2] = Math.round(14 * edge);
    }
  }
  return { name, width: W, height: H, rgba, opaque: true };
}

export async function buildBurgerAssets() {
  const repoDir = Deno.cwd();
  const gta3Dir = readGta3Dir(repoDir);
  const outDir = join(repoDir, "data", "models", "gta3.img");
  await ensureDir(outDir);

  // 1. Shake Shack (noodle.txd -> noodlesbox)
  const noodleSrc = await readGta3ImgEntry(gta3Dir, "noodle.txd");
  const noodleReps = new Map<string, TxdTextureInput>([
    ["punk1_64", renderShakeShackSign("punk1_64")],
    ["punk2_64", renderShakeShackSign("punk2_64")],
    ["noodles_64", renderShakeShackSign("noodles_64")],
    [
      "noodle_128",
      {
        name: "noodle_128",
        width: 128,
        height: 128,
        opaque: true,
        rgba: makeSolid(128, 128, (x, y) => {
          if (y < 14) return [64, 168, 70]; // green header trim
          const plank = (y % 16) < 2 ? 0.82 : 1.0;
          if (y > 88) return [Math.round(138 * plank), Math.round(92 * plank), Math.round(54 * plank)]; // cedar base
          return [Math.round(36 * plank), Math.round(40 * plank), Math.round(44 * plank)]; // dark slate
        }),
      },
    ],
    [
      "corrugated02_red",
      {
        name: "corrugated02_red",
        width: 64,
        height: 64,
        opaque: true,
        rgba: makeSolid(64, 64, (x) => {
          const rib = 0.85 + 0.15 * Math.sin((x / 64) * Math.PI * 16);
          return [Math.round(34 * rib), Math.round(88 * rib), Math.round(46 * rib)];
        }),
      },
    ],
  ]);
  await Deno.writeFile(join(outDir, "noodle.txd"), patchTxd(noodleSrc, noodleReps));

  // 2. King of the Frosties (newbuildind.txd -> dinerind in Chinatown)
  const nbSrc = await readGta3ImgEntry(gta3Dir, "newbuildind.txd");
  const nbReps = new Map<string, TxdTextureInput>([
    ["punk1_64", renderKingFrostiesCup("punk1_64")],
    ["punk2_64", renderKingFrostiesCup("punk2_64")],
    ["noodles_64", renderKingFrostiesSign("noodles_64")],
    ["noodle_128", renderKingFrostiesSign("noodle_128")],
    ["neonbarsign01_64", renderKingFrostiesSign("neonbarsign01_64")],
    ["usaflag", renderTatteredUsaFlag("USAflag")],
    ["diner_window", renderEventideDinerWindow("diner_window")],
    [
      "diner1",
      {
        name: "diner1",
        width: 128,
        height: 128,
        opaque: true,
        rgba: makeSolid(128, 128, (x, y) => {
          const lap = (y % 12) < 2 ? 0.88 : 1.0;
          const grime = 0.84 + 0.16 * Math.sin(x * 0.13) * Math.cos(y * 0.19);
          // Purple Eventide mould creeping near bottom & amber resin streaks
          const mould = y > 106 + Math.sin(x * 0.25) * 6;
          if (mould) return [84, 34, 102];
          if (y >= 54 && y <= 66) return [Math.round(156 * grime), 28, 28]; // weathered red stripe
          return [Math.round(204 * lap * grime), Math.round(198 * lap * grime), Math.round(186 * lap * grime)];
        }),
      },
    ],
    [
      "diner2",
      {
        name: "diner2",
        width: 128,
        height: 128,
        opaque: true,
        rgba: makeSolid(128, 128, (x, y) => {
          const grime = 0.82 + 0.18 * Math.sin(x * 0.21 + y * 0.11);
          if (y < 64) {
            const isRed = Math.floor(x / 16) % 2 === 0;
            return isRed
              ? [Math.round(162 * grime), 30, 30]
              : [Math.round(206 * grime), Math.round(200 * grime), Math.round(190 * grime)];
          }
          return [Math.round(196 * grime), Math.round(190 * grime), Math.round(180 * grime)];
        }),
      },
    ],
    [
      "dinerroof_64h",
      {
        name: "dinerroof_64H",
        width: 64,
        height: 64,
        opaque: true,
        rgba: makeSolid(64, 64, (x, y) => {
          const shingle = ((y % 8) < 2 || ((x + (y >> 3) * 8) % 16) < 2) ? 0.80 : 1.0;
          const grime = 0.84 + 0.16 * Math.sin(x * 0.27) * Math.cos(y * 0.23);
          return [Math.round(118 * shingle * grime), Math.round(32 * shingle * grime), Math.round(30 * shingle * grime)];
        }),
      },
    ],
  ]);
  await Deno.writeFile(join(outDir, "newbuildind.txd"), patchTxd(nbSrc, nbReps));
}

if (import.meta.main) {
  await buildBurgerAssets();
  console.log("Built noodle.txd (Shake Shack) and newbuildind.txd (King of the Frosties).");
}
