/**
 * build-ped-sheets.ts
 *
 * Generates docs/peds_male.png, docs/peds_female.png, and docs/peds_changes.png
 * by decoding each ped's TXD from data/models/gta3.img/ (falling back to vanilla
 * $GTA3/models/gta3.img).
 */

import { join } from "@std/path";
import { GANG_PED_SPECS } from "./build-gang-peds.ts";
import {
  FEMALE_GOBLIN_PEDS,
  MALE_GOBLIN_PEDS,
  REVERTED_ELVEN_EAR_PEDS,
} from "./build-goblin-peds.ts";

const MALE_PEDS = [
  "cop","swat","fbi","army","medic","fireman","male01","taxi_d","pimp",
  "gang01","gang02","gang03","gang04","gang05","gang06","gang07","gang08","gang09","gang10","gang11","gang12","gang13","gang14",
  "criminal01","criminal02","male02","male03","fatmale01","fatmale02","p_man1","p_man2","ct_man1","ct_man2",
  "li_man1","li_man2","docker1","docker2","scum_man","worker1","worker2","b_man1","b_man2","b_man3",
  "mod_man","st_man","fan_man1","fan_man2","hos_man","const1","const2","stud_man","cas_man",
];

const FEMALE_PEDS = [
  "female01","female02","female03","fatfemale01","fatfemale02","prostitute","prostitute2",
  "p_wom1","p_wom2","ct_wom1","ct_wom2","li_wom1","li_wom2","scum_wom",
  "b_wom1","b_wom2","b_wom3","mod_wom","st_wom","fan_wom","hos_wom","shopper1","shopper2","shopper3","stud_wom","cas_wom",
];

const STATUS_MAP = new Map<string, string>();
STATUS_MAP.set("taxi_d", "SKELETON");
STATUS_MAP.set("male03", "ELF");
STATUS_MAP.set("gang05", "REINHARDT");
STATUS_MAP.set("li_wom2", "JOGGER");
STATUS_MAP.set("prostitute", "DRYAD NYMPH");
STATUS_MAP.set("prostitute2", "NAIAD NYMPH");
for (const p of [...MALE_GOBLIN_PEDS, ...FEMALE_GOBLIN_PEDS]) STATUS_MAP.set(p, "GOBLIN");
for (const p of REVERTED_ELVEN_EAR_PEDS) STATUS_MAP.set(p, "ELVEN EARS");
const GANG_LABELS: Record<string, string> = {
  leone: "BLACK-COURT",
  triad: "JADE-COURT",
  diablo: "EMBER-FAE",
  yakuza: "KITSUNE FAE",
  yardie: "BOG-SPRITE",
  cartel: "DUSK-COURT",
};
for (const s of GANG_PED_SPECS) STATUS_MAP.set(s.model, GANG_LABELS[s.faction]);

// Compact 5x7 bitmap font for uppercase ASCII + digits + punctuation
const FONT_5X7: Record<string, string[]> = {
  A: ["01110","10001","10001","11111","10001","10001","10001"],
  B: ["11110","10001","10001","11110","10001","10001","11110"],
  C: ["01110","10001","10000","10000","10000","10001","01110"],
  D: ["11100","10010","10001","10001","10001","10010","11100"],
  E: ["11111","10000","10000","11110","10000","10000","11111"],
  F: ["11111","10000","10000","11110","10000","10000","10000"],
  G: ["01110","10001","10000","10111","10001","10001","01110"],
  H: ["10001","10001","10001","11111","10001","10001","10001"],
  I: ["01110","00100","00100","00100","00100","00100","01110"],
  J: ["00111","00010","00010","00010","10010","10010","01100"],
  K: ["10001","10010","10100","11000","10100","10010","10001"],
  L: ["10000","10000","10000","10000","10000","10000","11111"],
  M: ["10001","11011","10101","10101","10001","10001","10001"],
  N: ["10001","11001","10101","10011","10001","10001","10001"],
  O: ["01110","10001","10001","10001","10001","10001","01110"],
  P: ["11110","10001","10001","11110","10000","10000","10000"],
  Q: ["01110","10001","10001","10001","10101","10010","01101"],
  R: ["11110","10001","10001","11110","10100","10010","10001"],
  S: ["01111","10000","10000","01110","00001","00001","11110"],
  T: ["11111","00100","00100","00100","00100","00100","00100"],
  U: ["10001","10001","10001","10001","10001","10001","01110"],
  V: ["10001","10001","10001","10001","10001","01010","00100"],
  W: ["10001","10001","10001","10101","10101","11011","10001"],
  X: ["10001","10001","01010","00100","01010","10001","10001"],
  Y: ["10001","10001","01010","00100","00100","00100","00100"],
  Z: ["11111","00001","00010","00100","01000","10000","11111"],
  "0": ["01110","10001","10011","10101","11001","10001","01110"],
  "1": ["00100","01100","00100","00100","00100","00100","01110"],
  "2": ["01110","10001","00001","00110","01000","10000","11111"],
  "3": ["11110","00001","00001","01110","00001","00001","11110"],
  "4": ["00010","00110","01010","10010","11111","00010","00010"],
  "5": ["11111","10000","11110","00001","00001","10001","01110"],
  "6": ["01110","10000","11110","10001","10001","10001","01110"],
  "7": ["11111","00001","00010","00100","01000","01000","01000"],
  "8": ["01110","10001","10001","01110","10001","10001","01110"],
  "9": ["01110","10001","10001","01111","00001","00001","01110"],
  "_": ["00000","00000","00000","00000","00000","00000","11111"],
  "-": ["00000","00000","00000","11111","00000","00000","00000"],
  ":": ["00000","00100","00100","00000","00100","00100","00000"],
  " ": ["00000","00000","00000","00000","00000","00000","00000"],
};

function decodeFirstTexture(txd: Uint8Array): { w: number; h: number; rgba: Uint8Array } {
  const dv = new DataView(txd.buffer, txd.byteOffset, txd.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      // TextureNative -> Struct (0x01)
      const st = p + 24;
      const fmt = dv.getUint32(st + 72, true);
      const w = dv.getUint16(st + 80, true);
      const h = dv.getUint16(st + 82, true);
      const bpp = txd[st + 84];
      const dxt = txd[st + 87];
      const hasPal = (fmt & 0x2000) !== 0;
      const dataOff = st + 88 + (hasPal ? 1024 : 0) + 4;
      const rgba = new Uint8Array(w * h * 4);

      if (dxt === 1 || dxt === 3) {
        // Basic DXT1/DXT3 block decode
        const bw = Math.max(1, Math.ceil(w / 4));
        const bh = Math.max(1, Math.ceil(h / 4));
        const blockBytes = dxt === 1 ? 8 : 16;
        const cOff = dxt === 1 ? 0 : 8;
        for (let by = 0; by < bh; by++) {
          for (let bx = 0; bx < bw; bx++) {
            const b = dataOff + (by * bw + bx) * blockBytes;
            const c0 = dv.getUint16(b + cOff, true);
            const c1 = dv.getUint16(b + cOff + 2, true);
            const lut = dv.getUint32(b + cOff + 4, true);
            const cols = [
              [((c0 >> 11) & 31) * 255 / 31, ((c0 >> 5) & 63) * 255 / 63, (c0 & 31) * 255 / 31],
              [((c1 >> 11) & 31) * 255 / 31, ((c1 >> 5) & 63) * 255 / 63, (c1 & 31) * 255 / 31],
              [0, 0, 0],
              [0, 0, 0],
            ];
            if (c0 > c1 || dxt === 3) {
              for (let k = 0; k < 3; k++) {
                cols[2][k] = (2 * cols[0][k] + cols[1][k]) / 3;
                cols[3][k] = (cols[0][k] + 2 * cols[1][k]) / 3;
              }
            } else {
              for (let k = 0; k < 3; k++) {
                cols[2][k] = (cols[0][k] + cols[1][k]) / 2;
                cols[3][k] = 0;
              }
            }
            for (let py = 0; py < 4; py++) {
              for (let px = 0; px < 4; px++) {
                const x = bx * 4 + px, y = by * 4 + py;
                if (x >= w || y >= h) continue;
                const ci = (lut >> ((py * 4 + px) * 2)) & 3;
                const o = (y * w + x) * 4;
                rgba[o] = cols[ci][0];
                rgba[o + 1] = cols[ci][1];
                rgba[o + 2] = cols[ci][2];
                rgba[o + 3] = 255;
              }
            }
          }
        }
      } else if (hasPal && bpp === 8) {
        const pal = st + 88;
        for (let i = 0; i < w * h; i++) {
          const idx = txd[dataOff + i] * 4;
          rgba[i * 4] = txd[pal + idx];
          rgba[i * 4 + 1] = txd[pal + idx + 1];
          rgba[i * 4 + 2] = txd[pal + idx + 2];
          rgba[i * 4 + 3] = 255;
        }
      } else if (bpp === 32) {
        for (let i = 0; i < w * h; i++) {
          rgba[i * 4] = txd[dataOff + i * 4 + 2];
          rgba[i * 4 + 1] = txd[dataOff + i * 4 + 1];
          rgba[i * 4 + 2] = txd[dataOff + i * 4];
          rgba[i * 4 + 3] = 255;
        }
      } else if (bpp === 16) {
        for (let i = 0; i < w * h; i++) {
          const v = dv.getUint16(dataOff + i * 2, true);
          if ((fmt & 0x0f00) === 0x0200) {
            rgba[i * 4] = ((v >> 11) & 31) * 255 / 31;
            rgba[i * 4 + 1] = ((v >> 5) & 63) * 255 / 63;
            rgba[i * 4 + 2] = (v & 31) * 255 / 31;
          } else {
            rgba[i * 4] = ((v >> 10) & 31) * 255 / 31;
            rgba[i * 4 + 1] = ((v >> 5) & 31) * 255 / 31;
            rgba[i * 4 + 2] = (v & 31) * 255 / 31;
          }
          rgba[i * 4 + 3] = 255;
        }
      }
      return { w, h, rgba };
    }
    p += 12 + s;
  }
  return { w: 1, h: 1, rgba: new Uint8Array([128, 128, 128, 255]) };
}

function drawText(buf: Uint8Array, bw: number, x0: number, y0: number, text: string, col: [number, number, number]) {
  const up = text.toUpperCase();
  for (let ci = 0; ci < up.length; ci++) {
    const g = FONT_5X7[up[ci]] ?? FONT_5X7[" "];
    for (let ry = 0; ry < 7; ry++) {
      for (let rx = 0; rx < 5; rx++) {
        if (g[ry][rx] === "1") {
          const x = x0 + ci * 6 + rx;
          const y = y0 + ry;
          if (x >= 0 && x < bw) {
            const o = (y * bw + x) * 4;
            buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2]; buf[o + 3] = 255;
          }
        }
      }
    }
  }
}

function blitScaled(
  dst: Uint8Array,
  dw: number,
  dx: number,
  dy: number,
  size: number,
  src: { w: number; h: number; rgba: Uint8Array },
) {
  for (let y = 0; y < size; y++) {
    const sy = Math.floor((y * src.h) / size);
    for (let x = 0; x < size; x++) {
      const sx = Math.floor((x * src.w) / size);
      const so = (sy * src.w + sx) * 4;
      const doff = ((dy + y) * dw + (dx + x)) * 4;
      dst[doff] = src.rgba[so];
      dst[doff + 1] = src.rgba[so + 1];
      dst[doff + 2] = src.rgba[so + 2];
      dst[doff + 3] = 255;
    }
  }
}

function drawBorder(dst: Uint8Array, dw: number, x0: number, y0: number, w: number, h: number, col: [number, number, number]) {
  for (let t = 0; t < 2; t++) {
    for (let x = x0; x < x0 + w; x++) {
      for (const y of [y0 + t, y0 + h - 1 - t]) {
        const o = (y * dw + x) * 4;
        dst[o] = col[0]; dst[o + 1] = col[1]; dst[o + 2] = col[2]; dst[o + 3] = 255;
      }
    }
    for (let y = y0; y < y0 + h; y++) {
      for (const x of [x0 + t, x0 + w - 1 - t]) {
        const o = (y * dw + x) * 4;
        dst[o] = col[0]; dst[o + 1] = col[1]; dst[o + 2] = col[2]; dst[o + 3] = 255;
      }
    }
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.slice(4, 8 + data.length)), false);
  return out;
}

async function encodePng(w: number, h: number, rgba: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    raw.set(rgba.slice(y * w * 4, (y + 1) * w * 4), y * (1 + w * 4) + 1);
  }
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const comp = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, w, false);
  idv.setUint32(4, h, false);
  ihdr[8] = 8; ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", comp), pngChunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

async function resolveGta3Dir(cwd: string): Promise<string> {
  const envText = await Deno.readTextFile(join(cwd, ".env"));
  return envText.match(/GTA3=(.+)/)![1].trim().replace(/^"|"$/g, "");
}

export async function buildPedSheets(cwd: string) {
  const gta3Dir = await resolveGta3Dir(cwd);
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));
  const imgBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.img"));
  const ddv = new DataView(dirBytes.buffer);
  const dec = new TextDecoder("latin1");
  const vanillaIdx = new Map<string, { off: number; sz: number }>();
  for (let i = 0; i < dirBytes.length; i += 32) {
    const n = dec.decode(dirBytes.slice(i + 8, i + 32)).replace(/\0.*/, "").toLowerCase();
    vanillaIdx.set(n, { off: ddv.getUint32(i, true) * 2048, sz: ddv.getUint32(i + 4, true) * 2048 });
  }

  const getVanillaTex = (name: string) => {
    const loc = vanillaIdx.get(`${name}.txd`)!;
    return decodeFirstTexture(imgBytes.slice(loc.off, loc.off + loc.sz));
  };
  const getCurrentTex = async (name: string) => {
    try {
      const b = await Deno.readFile(join(cwd, "data", "models", "gta3.img", `${name}.txd`));
      return decodeFirstTexture(b);
    } catch {
      return getVanillaTex(name);
    }
  };

  async function renderGridSheet(peds: string[], cols: number, outFile: string) {
    const thumb = 128, pad = 12, labelH = 22;
    const rows = Math.ceil(peds.length / cols);
    const W = pad + cols * (thumb + pad);
    const H = pad + rows * (thumb + labelH + pad);
    const buf = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { buf[i * 4] = 28; buf[i * 4 + 1] = 30; buf[i * 4 + 2] = 36; buf[i * 4 + 3] = 255; }

    for (let i = 0; i < peds.length; i++) {
      const name = peds[i];
      const status = STATUS_MAP.get(name) ?? "VANILLA";
      const col = i % cols, row = Math.floor(i / cols);
      const x = pad + col * (thumb + pad), y = pad + row * (thumb + labelH + pad);
      const tex = await getCurrentTex(name);
      blitScaled(buf, W, x, y, thumb, tex);
      drawBorder(buf, W, x, y, thumb, thumb, status === "VANILLA" ? [90, 94, 104] : [96, 224, 140]);
      drawText(buf, W, x, y + thumb + 4, name, [235, 238, 245]);
      drawText(buf, W, x, y + thumb + 13, status, status === "VANILLA" ? [155, 160, 172] : [110, 238, 155]);
    }
    await Deno.writeFile(join(cwd, "docs", outFile), await encodePng(W, H, buf));
  }

  async function renderChangesSheet(peds: string[], cols: number, outFile: string) {
    const thumb = 112, gap = 4, pad = 14, labelH = 22;
    const cellW = thumb * 2 + gap;
    const rows = Math.ceil(peds.length / cols);
    const W = pad + cols * (cellW + pad);
    const H = pad + rows * (thumb + labelH + pad);
    const buf = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { buf[i * 4] = 28; buf[i * 4 + 1] = 30; buf[i * 4 + 2] = 36; buf[i * 4 + 3] = 255; }

    for (let i = 0; i < peds.length; i++) {
      const name = peds[i];
      const status = STATUS_MAP.get(name) ?? "MODIFIED";
      const col = i % cols, row = Math.floor(i / cols);
      const x = pad + col * (cellW + pad), y = pad + row * (thumb + labelH + pad);
      blitScaled(buf, W, x, y, thumb, getVanillaTex(name));
      blitScaled(buf, W, x + thumb + gap, y, thumb, await getCurrentTex(name));
      drawBorder(buf, W, x, y, thumb, thumb, [90, 94, 104]);
      drawBorder(buf, W, x + thumb + gap, y, thumb, thumb, [96, 224, 140]);
      drawText(buf, W, x, y + thumb + 4, `${name}: ${status}`, [110, 238, 155]);
      drawText(buf, W, x, y + thumb + 13, "VANILLA - EVENTIDE", [180, 185, 196]);
    }
    await Deno.writeFile(join(cwd, "docs", outFile), await encodePng(W, H, buf));
  }

  await renderGridSheet(MALE_PEDS, 9, "peds_male.png");
  await renderGridSheet(FEMALE_PEDS, 7, "peds_female.png");
  const changed = [...MALE_PEDS, ...FEMALE_PEDS].filter((p) => STATUS_MAP.has(p));
  await renderChangesSheet(changed, 4, "peds_changes.png");
}

if (import.meta.main) {
  await buildPedSheets(Deno.cwd());
  console.log("Generated docs/peds_male.png, docs/peds_female.png, docs/peds_changes.png");
}
