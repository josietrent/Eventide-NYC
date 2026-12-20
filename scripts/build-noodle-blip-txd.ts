/**
 * build-noodle-blip-txd.ts
 *
 * Generates a crisp 64x64 King of the Frosties milkshake cup radar icon PNG
 * and packs it into a RenderWare 3.3 (0x0C02FFFF) .txd (eventide_noodleblip.txd).
 */

import { buildSingleTextureTxd, encodePngRgba } from "./build-menu-txd.ts";

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sdEllipse(
  px: number,
  py: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): number {
  const nx = (px - cx) / rx;
  const ny = (py - cy) / ry;
  const len = Math.hypot(nx, ny);
  if (len <= 1e-6) return -Math.min(rx, ry);
  return ((len - 1.0) * Math.min(rx, ry)) / Math.max(len, 0.25);
}

function sdSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { dist: number; t: number } {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const t = clamp01((pax * bax + pay * bay) / denom);
  const dx = pax - bax * t;
  const dy = pay - bay * t;
  return { dist: Math.hypot(dx, dy), t };
}

interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

function over(
  dst: RGBA,
  srcR: number,
  srcG: number,
  srcB: number,
  srcA: number,
): RGBA {
  const sa = clamp01(srcA);
  if (sa <= 0) return dst;
  const da = dst.a;
  const outA = sa + da * (1 - sa);
  if (outA <= 1e-6) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (srcR * sa + dst.r * da * (1 - sa)) / outA,
    g: (srcG * sa + dst.g * da * (1 - sa)) / outA,
    b: (srcB * sa + dst.b * da * (1 - sa)) / outA,
    a: outA,
  };
}

function aaCov(dist: number, feather = 0.75): number {
  return clamp01(0.5 - dist / feather);
}

function sampleFrostyIcon(px: number, py: number): RGBA {
  const cx = 31.0;
  const cupTopY = 26.5;
  const cupBotY = 55.5;

  const cupHalfW = (y: number): number => {
    const t = clamp01((y - cupTopY) / (cupBotY - cupTopY));
    return 14.5 - 4.5 * t;
  };

  const sdCupBody = (x: number, y: number): number => {
    const clampedY = Math.max(cupTopY, Math.min(cupBotY, y));
    const hw = cupHalfW(clampedY);
    const dx = Math.abs(x - cx) - hw;
    if (y >= cupTopY && y <= cupBotY) {
      return dx * 0.96;
    }
    const vert = y < cupTopY ? cupTopY - y : y - cupBotY;
    return Math.hypot(Math.max(dx, 0), vert);
  };

  // Whipped cream / frosty dome layers
  const creamBase = sdEllipse(px, py, cx, 24.5, 13.8, 6.2);
  const creamMid = sdEllipse(px, py, cx - 0.5, 19.5, 10.6, 5.4);
  const creamTop = sdEllipse(px, py, cx + 0.4, 15.2, 6.6, 4.4);
  const sdCream = Math.min(creamBase, Math.min(creamMid, creamTop));

  // Cherry on top
  const sdCherry = Math.hypot(px - (cx - 0.5), py - 10.5) - 3.6;

  // Angled striped straw sticking out upper-right
  const straw = sdSegment(px, py, cx + 4.5, 22.0, cx + 15.5, 6.5);
  const sdStraw = straw.dist - 2.3;

  // Rim band at top of cup
  const sdRim = sdEllipse(px, py, cx, cupTopY, 15.4, 3.2);

  let col: RGBA = { r: 0, g: 0, b: 0, a: 0 };

  // Soft drop shadow
  const shadow = Math.min(
    sdCupBody(px - 0.8, py - 1.4),
    Math.min(sdCream + 0.5, sdRim + 0.5),
  );
  const shadowAlpha = aaCov(shadow - 2.8, 2.2) * 0.42;
  if (shadowAlpha > 0) {
    col = over(col, 8, 10, 14, shadowAlpha);
  }

  // Dark radar outline around the whole silhouette
  const outlineDist = Math.min(
    Math.min(sdCupBody(px, py), sdRim),
    Math.min(Math.min(sdCream, sdCherry), sdStraw),
  ) - 2.0;
  col = over(col, 22, 16, 18, aaCov(outlineDist, 0.85));

  // Straw (behind cream dome if lower, in front above)
  const strawCov = aaCov(sdStraw, 0.7);
  if (strawCov > 0) {
    const stripe = Math.sin(straw.t * Math.PI * 7.0) > 0;
    const sr = stripe ? 204 : 248;
    const sg = stripe ? 38 : 244;
    const sb = stripe ? 44 : 236;
    const shade = 0.85 + 0.15 * Math.cos((px - (cx + 10)) * 0.2);
    col = over(col, sr * shade, sg * shade, sb * shade, strawCov);
  }

  // Cup body (retro red-and-cream vertical stripes + teal band)
  const cupCov = aaCov(sdCupBody(px, py), 0.75);
  if (cupCov > 0) {
    const tY = clamp01((py - cupTopY) / (cupBotY - cupTopY));
    const hw = cupHalfW(py);
    const nx = (px - cx) / Math.max(hw, 1.0);
    const cylShade = 0.76 + 0.28 * Math.sqrt(Math.max(0, 1 - nx * nx * 0.72));

    let cr = 244;
    let cg = 238;
    let cb = 222;
    if (tY < 0.16) {
      // Retro teal band below rim
      cr = 28;
      cg = 148;
      cb = 148;
    } else if (tY > 0.86) {
      // Cherry red cup base
      cr = 188;
      cg = 34;
      cb = 38;
    } else {
      // Vertical red & cream stripes
      const stripeIdx = Math.floor((nx + 1.0) * 3.5);
      if (stripeIdx % 2 === 0) {
        cr = 198;
        cg = 38;
        cb = 40;
      }
    }
    col = over(col, cr * cylShade, cg * cylShade, cb * cylShade, cupCov);
  }

  // Cup rim
  const rimCov = aaCov(sdRim, 0.75);
  if (rimCov > 0) {
    const rimHi = clamp01(1 - Math.abs(px - cx) / 15.0) * 26;
    col = over(col, 224 + rimHi, 52 + rimHi, 52 + rimHi, rimCov);
  }

  // Whipped cream swirl
  const creamCov = aaCov(sdCream, 0.8);
  if (creamCov > 0) {
    const hi = clamp01(1 - Math.hypot((px - (cx - 4)) / 10, (py - 17) / 8));
    const cr = 236 + 19 * hi;
    const cg = 232 + 21 * hi;
    const cb = 224 + 26 * hi;
    col = over(col, cr, cg, cb, creamCov);
  }

  // Cherry on top
  const cherryCov = aaCov(sdCherry, 0.7);
  if (cherryCov > 0) {
    const spec = Math.hypot(px - (cx - 1.7), py - 9.3) < 1.3 ? 1.0 : 0.0;
    const cr = 216 + 39 * spec;
    const cg = 28 + 160 * spec;
    const cb = 44 + 160 * spec;
    col = over(col, cr, cg, cb, cherryCov);
  }

  return col;
}

export async function buildNoodleBlipTxd(pngOut: string, txdOut: string) {
  const size = 64;
  const rgba = new Uint8Array(size * size * 4);
  const sub = [0.25, 0.75];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      for (const sy of sub) {
        for (const sx of sub) {
          const c = sampleFrostyIcon(x + sx, y + sy);
          accR += c.r * c.a;
          accG += c.g * c.a;
          accB += c.b * c.a;
          accA += c.a;
        }
      }
      const idx = (y * size + x) * 4;
      const outA = accA / 4;
      if (outA > 1e-4) {
        rgba[idx + 0] = Math.min(255, Math.round(accR / accA));
        rgba[idx + 1] = Math.min(255, Math.round(accG / accA));
        rgba[idx + 2] = Math.min(255, Math.round(accB / accA));
        rgba[idx + 3] = Math.min(255, Math.round(outA * 255));
      }
    }
  }

  const pngBytes = await encodePngRgba(size, size, rgba);
  await Deno.writeFile(pngOut, pngBytes);
  await buildSingleTextureTxd("noodleblip", pngOut, txdOut);
}

if (import.meta.main) {
  await buildNoodleBlipTxd(
    "plugins/ShortRangeBlips/noodleblip64.png",
    "plugins/ShortRangeBlips/eventide_noodleblip.txd",
  );
  console.log("Generated noodleblip64.png and eventide_noodleblip.txd");
}
