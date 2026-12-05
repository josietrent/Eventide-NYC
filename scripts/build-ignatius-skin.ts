/**
 * build-ignatius-skin.ts
 *
 * Generates custom 256x256 RGBA source textures for Father Ignatius (`miguel` special slot)
 * from vanilla `miguel.txd` inside `$GTA3/models/gta3.img`:
 *   - `data/models/src/miguel/miguel128.png`: Gaunt ascetic face, silver-grey hair & beard, ice-blue iris
 *   - `data/models/src/miguel/miguel256.png`: Soot-black cassock overcoat, crisp white Roman collar,
 *     silver Orthodox pectoral cross, pale hands, charcoal clerical slacks, and scuffed black boots
 *
 * `deno task build` Step 20 compiles `data/models/src/miguel/*.png` into
 * `data/models/gta3.img/miguel.txd` automatically.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba } from "./build-menu-txd.ts";

const dec = new TextDecoder();

interface RgbaImg {
  w: number;
  h: number;
  data: Uint8Array;
}

async function readGta3ImgEntry(
  gta3Dir: string,
  entryName: string,
): Promise<Uint8Array> {
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));
  const dirDv = new DataView(dirBytes.buffer);
  const target = entryName.toLowerCase();
  for (let i = 0; i < dirBytes.length; i += 32) {
    const rawName = dirBytes.subarray(i + 8, i + 32);
    const z = rawName.indexOf(0);
    const name = dec
      .decode(z >= 0 ? rawName.subarray(0, z) : rawName)
      .toLowerCase();
    if (name === target) {
      const off = dirDv.getUint32(i, true) * 2048;
      const size = dirDv.getUint32(i + 4, true) * 2048;
      const imgFile = await Deno.open(join(gta3Dir, "models", "gta3.img"), {
        read: true,
      });
      const buf = new Uint8Array(size);
      await imgFile.seek(off, Deno.SeekMode.Start);
      let readTotal = 0;
      while (readTotal < size) {
        const n = await imgFile.read(buf.subarray(readTotal));
        if (n === null) break;
        readTotal += n;
      }
      imgFile.close();
      return buf;
    }
  }
  throw new Error(`Missing ${entryName} in gta3.dir`);
}

function decodeTxdTextures(txdBuf: Uint8Array): Map<string, RgbaImg> {
  const out = new Map<string, RgbaImg>();
  const dv = new DataView(txdBuf.buffer, txdBuf.byteOffset, txdBuf.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      const sp = p + 24;
      const nameRaw = txdBuf.subarray(sp + 8, sp + 40);
      const z = nameRaw.indexOf(0);
      const name = dec
        .decode(z >= 0 ? nameRaw.subarray(0, z) : nameRaw)
        .toLowerCase();
      const fmt = dv.getUint32(sp + 72, true);
      const hasAlpha = dv.getUint32(sp + 76, true);
      const w = dv.getUint16(sp + 80, true);
      const h = dv.getUint16(sp + 82, true);
      const bpp = txdBuf[sp + 84];
      let q = sp + 88;
      const rgba = new Uint8Array(w * h * 4);
      if (fmt & 0x2000) {
        const pal = txdBuf.subarray(q, q + 1024);
        q += 1024 + 4;
        for (let i = 0; i < w * h; i++) {
          const pi = txdBuf[q + i] * 4;
          rgba[i * 4] = pal[pi];
          rgba[i * 4 + 1] = pal[pi + 1];
          rgba[i * 4 + 2] = pal[pi + 2];
          rgba[i * 4 + 3] = 255;
        }
      } else if (bpp === 32) {
        q += 4;
        for (let i = 0; i < w * h; i++) {
          rgba[i * 4] = txdBuf[q + i * 4 + 2];
          rgba[i * 4 + 1] = txdBuf[q + i * 4 + 1];
          rgba[i * 4 + 2] = txdBuf[q + i * 4];
          rgba[i * 4 + 3] = hasAlpha ? txdBuf[q + i * 4 + 3] : 255;
        }
      }
      out.set(name, { w, h, data: rgba });
    }
    p += 12 + s;
  }
  return out;
}

function upscaleBilinear(src: RgbaImg, dstW: number, dstH: number): RgbaImg {
  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const gy = ((y + 0.5) * src.h) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(src.h - 1, Math.floor(gy)));
    const y1 = Math.max(0, Math.min(src.h - 1, y0 + 1));
    const fy = Math.max(0, gy - y0);
    for (let x = 0; x < dstW; x++) {
      const gx = ((x + 0.5) * src.w) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(src.w - 1, Math.floor(gx)));
      const x1 = Math.max(0, Math.min(src.w - 1, x0 + 1));
      const fx = Math.max(0, gx - x0);
      for (let c = 0; c < 4; c++) {
        const c00 = src.data[(y0 * src.w + x0) * 4 + c];
        const c10 = src.data[(y0 * src.w + x1) * 4 + c];
        const c01 = src.data[(y1 * src.w + x0) * 4 + c];
        const c11 = src.data[(y1 * src.w + x1) * 4 + c];
        const top = c00 + (c10 - c00) * fx;
        const bot = c01 + (c11 - c01) * fx;
        out[(y * dstW + x) * 4 + c] = Math.round(top + (bot - top) * fy);
      }
    }
  }
  return { w: dstW, h: dstH, data: out };
}

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function setPx(
  img: RgbaImg,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const p = (y * img.w + x) * 4;
  if (a >= 255) {
    img.data[p] = clamp255(r);
    img.data[p + 1] = clamp255(g);
    img.data[p + 2] = clamp255(b);
    img.data[p + 3] = 255;
  } else if (a > 0) {
    const f = a / 255;
    img.data[p] = clamp255(img.data[p] * (1 - f) + r * f);
    img.data[p + 1] = clamp255(img.data[p + 1] * (1 - f) + g * f);
    img.data[p + 2] = clamp255(img.data[p + 2] * (1 - f) + b * f);
    img.data[p + 3] = 255;
  }
}

function getPx(img: RgbaImg, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(img.w - 1, x));
  const cy = Math.max(0, Math.min(img.h - 1, y));
  const p = (cy * img.w + cx) * 4;
  return [img.data[p], img.data[p + 1], img.data[p + 2]];
}

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hash2d(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildHeadTexture(src128: RgbaImg): RgbaImg {
  const out = upscaleBilinear(src128, 256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(out, x, y);
      const lum = luma(r, g, b);

      // Eyeball quadrant bottom-left ([0..70, 186..255] in 256px)
      if (x < 70 && y >= 186) {
        const dEye = Math.hypot(x - 24.5, y - 222.5);
        if (dEye < 16.5 && lum < 0.42 && r > b * 0.95) {
          if (dEye < 6.0 && lum < 0.1) {
            setPx(out, x, y, 8, 10, 14);
          } else {
            const radial =
              0.65 + 0.35 * Math.sin(Math.atan2(y - 222.5, x - 24.5) * 14);
            const t = Math.min(1, lum / 0.36);
            setPx(
              out,
              x,
              y,
              clamp255(54 + t * 52 + radial * 14),
              clamp255(96 + t * 72 + radial * 16),
              clamp255(126 + t * 88 + radial * 18),
            );
          }
        }
        continue;
      }

      // Gaunt, pale weathered skin base
      const skinR = clamp255(lum * 224 + 28);
      const skinG = clamp255(lum * 194 + 22);
      const skinB = clamp255(lum * 176 + 18);

      const cheekDist = Math.hypot((x - 182) / 34, (y - 172) / 22);
      const gauntFade = cheekDist < 1 ? 1 - 0.14 * (1 - cheekDist) : 1;

      let outR = skinR * gauntFade;
      let outG = skinG * gauntFade;
      let outB = skinB * gauntFade;

      // Soft distance fade around eye-slit & mouth seam so nothing pops a rectangle
      const eyeMask =
        1 - smoothstep(0.6, 1.0, Math.hypot((x - 194) / 30, (y - 110) / 14));
      const mouthMask =
        1 - smoothstep(0.55, 1.0, Math.hypot((x - 234) / 24, (y - 176) / 10));
      const keepDark = Math.max(eyeMask, mouthMask);

      const pigmentW = (1 - smoothstep(0.06, 0.34, lum)) * (1 - keepDark);
      if (pigmentW > 0.02) {
        const strand =
          0.5 * hash2d(Math.floor(x * 0.5), Math.floor(y * 1.4)) +
          0.5 * (Math.sin(y * 0.65 + hash2d(x, 1) * 2.0) * 0.5 + 0.5);
        // Smooth gradient toward silver facial hair over the lower-right face without hard steps
        const facialBlend = smoothstep(82, 136, x) * smoothstep(56, 108, y);
        const scalpVal = 72 + lum * 230 + strand * 36;
        const faceVal = 128 + lum * 170 + strand * 46;
        const baseVal = scalpVal * (1 - facialBlend) + faceVal * facialBlend;
        outR = outR * (1 - pigmentW) + baseVal * pigmentW;
        outG = outG * (1 - pigmentW) + (baseVal + 2) * pigmentW;
        outB = outB * (1 - pigmentW) + (baseVal + 7) * pigmentW;
      }

      // Organic silver-white jaw & chin beard feathering smoothly down from lower cheek
      const jawBoundary = 198 - smoothstep(140, 225, x) * 24;
      if (x >= 115 && y >= jawBoundary - 14) {
        const wJaw =
          smoothstep(jawBoundary - 14, jawBoundary + 12, y) *
          smoothstep(115, 145, x) *
          (1 - mouthMask);
        const bristle =
          0.55 * hash2d(x, Math.floor(y * 0.5)) +
          0.45 * hash2d(Math.floor(x * 0.5), y);
        const w = Math.min(0.9, wJaw * (0.45 + 0.55 * bristle));
        const bVal = 118 + bristle * 74 + lum * 45;
        outR = outR * (1 - w) + bVal * w;
        outG = outG * (1 - w) + (bVal + 2) * w;
        outB = outB * (1 - w) + (bVal + 8) * w;
      }

      setPx(out, x, y, outR, outG, outB);
    }
  }

  return out;
}

function buildBodyTexture(src256: RgbaImg): RgbaImg {
  const out = new Uint8Array(src256.data);
  const img: RgbaImg = { w: 256, h: 256, data: out };

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const lum = luma(r, g, b);

      // 1. Right strip [192..255, 0..255]: Dark charcoal-black clerical slacks
      if (x >= 192) {
        const v = 16 + lum * 62;
        setPx(img, x, y, v, v + 1, v + 4);
        continue;
      }

      // 2. Center strip [128..191]: cuff/belt top, weathered pale hands mid, black boots bottom
      if (x >= 128) {
        if (y < 68) {
          const v = 14 + lum * 46;
          setPx(img, x, y, v, v + 1, v + 3);
        } else if (y < 173) {
          const skinR = clamp255(lum * 218 + 30);
          const skinG = clamp255(lum * 188 + 24);
          const skinB = clamp255(lum * 172 + 20);
          setPx(img, x, y, skinR, skinG, skinB);
        } else {
          if (y < 192) {
            const v = 54 + lum * 92;
            setPx(img, x, y, v, v + 2, v + 6);
          } else {
            const v = 12 + lum * 52;
            setPx(img, x, y, v, v + 1, v + 4);
          }
        }
        continue;
      }

      // 3. Left coat block [0..127, 0..255]: Heavy soot-black clerical cassock overcoat
      const coatVal = 14 + Math.pow(lum, 1.15) * 68;
      setPx(img, x, y, coatVal, coatVal + 1, coatVal + 4);
    }
  }

  // Paint deep black throat recess inside neck opening & crisp white Roman collar around lower arc
  for (let y = 112; y <= 176; y++) {
    for (let x = 36; x <= 92; x++) {
      const dx = x - 64;
      const dy = y - 140;
      const ellipseDist = Math.hypot(dx / 24, dy / 25);
      if (ellipseDist < 0.74) {
        setPx(img, x, y, 7, 8, 10, 255);
      } else if (y >= 146 && ellipseDist <= 1.06) {
        const edgeFade =
          smoothstep(0.72, 0.81, ellipseDist) *
          (1 - smoothstep(0.96, 1.06, ellipseDist));
        const tabBoost = Math.abs(dx) <= 10 ? 1.0 : 0.76;
        const shade = 222 * tabBoost + 18;
        setPx(img, x, y, shade, shade + 2, shade + 6, clamp255(edgeFade * 245));
      }
    }
  }

  // Subtle crimson clerical lapel piping
  for (let y = 175; y < 252; y++) {
    for (let x = 58; x <= 70; x++) {
      if (x === 61 || x === 67) {
        setPx(img, x, y, 92, 22, 28, 120);
      }
    }
  }

  // Silver pectoral cross & chain below Roman collar
  for (let x = 50; x <= 78; x++) {
    const t = (x - 64) / 14;
    const cy = Math.round(166 + (1 - t * t) * 18);
    setPx(img, x, cy, 182, 188, 198, 220);
    setPx(img, x, cy + 1, 130, 136, 146, 180);
  }
  for (let y = 183; y <= 214; y++) {
    for (let x = 62; x <= 66; x++) {
      const hi = x === 64 ? 228 : 172;
      setPx(img, x, y, hi, hi + 4, hi + 10);
    }
  }
  for (let y = 191; y <= 195; y++) {
    for (let x = 54; x <= 74; x++) {
      const hi = y === 193 ? 226 : 170;
      setPx(img, x, y, hi, hi + 4, hi + 10);
    }
  }
  for (let x = 59; x <= 69; x++) {
    const y = Math.round(206 + (x - 64) * 0.35);
    setPx(img, x, y, 200, 206, 214);
    setPx(img, x, y + 1, 150, 156, 166);
  }

  return img;
}

export async function buildIgnatiusSkin(rootDir: string): Promise<void> {
  const envTxt = await Deno.readTextFile(join(rootDir, ".env"));
  const gta3Match = envTxt.match(/^\s*GTA3\s*=\s*(.+?)\s*$/m);
  if (!gta3Match) {
    throw new Error("Missing GTA3 entry in .env");
  }
  const gta3Dir = gta3Match[1].replace(/^["']|["']$/g, "");
  const miguelTxdBuf = await readGta3ImgEntry(gta3Dir, "miguel.txd");
  const textures = decodeTxdTextures(miguelTxdBuf);
  const srcHead = textures.get("miguel128");
  const srcBody = textures.get("miguel256");
  if (!srcHead || !srcBody) {
    throw new Error(
      `Expected miguel128 & miguel256 in miguel.txd; found ${[...textures.keys()].join(", ")}`,
    );
  }

  const headOut = buildHeadTexture(srcHead);
  const bodyOut = buildBodyTexture(srcBody);

  const outDir = join(rootDir, "data", "models", "src", "miguel");
  await ensureDir(outDir);
  await Deno.writeFile(
    join(outDir, "miguel128.png"),
    await encodePngRgba(headOut.w, headOut.h, headOut.data),
  );
  await Deno.writeFile(
    join(outDir, "miguel256.png"),
    await encodePngRgba(bodyOut.w, bodyOut.h, bodyOut.data),
  );
}

if (import.meta.main) {
  await buildIgnatiusSkin(Deno.cwd());
  console.log("Generated Father Ignatius textures in data/models/src/miguel/");
}
