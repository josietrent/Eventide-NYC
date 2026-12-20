/**
 * build-graffiti-blip-txd.ts
 *
 * Generates a crisp 64x64 spray paint can radar icon PNG for the Graffiti
 * side-mission and packs it into a RenderWare 3.3 (0x0C02FFFF) .txd
 * (eventide_graffitiblip.txd).
 */

import { buildSingleTextureTxd, encodePngRgba } from "./build-menu-txd.ts";

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sdBox(px: number, py: number, hw: number, hh: number, r = 0): number {
  const dx = Math.abs(px) - (hw - r);
  const dy = Math.abs(py) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
    Math.min(Math.max(dx, dy), 0) - r;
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

function sampleGraffitiIcon(px: number, py: number): RGBA {
  // Rotate -18 degrees around can center (34, 34) so nozzle points upper-left
  const cx = 34.5;
  const cy = 35.5;
  const ang = -0.32;
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * cosA + dy * sinA;
  const ly = -dx * sinA + dy * cosA;

  // Can body: centered at (0, 5), half-width 9.5, half-height 14.5
  const sdBody = sdBox(lx, ly - 5.0, 9.5, 14.5, 2.0);
  // Metallic shoulder dome: centered at (0, -9.5), ellipse
  const sdShoulder = Math.hypot(lx / 9.0, (ly + 9.5) / 5.2) - 1.0;
  const sdShoulderScaled = sdShoulder * 5.2;
  // Nozzle cap: centered at (0, -16.0), small box
  const sdNozzle = sdBox(lx, ly + 16.0, 3.2, 2.8, 0.8);

  // Spray mist droplets coming from nozzle to upper-left
  const mist1 = Math.hypot(px - 17.5, py - 14.5) - 2.3;
  const mist2 = Math.hypot(px - 12.0, py - 10.5) - 1.9;
  const mist3 = Math.hypot(px - 11.5, py - 17.0) - 1.7;
  const mist4 = Math.hypot(px - 7.5, py - 13.5) - 1.3;
  const sdMist = Math.min(Math.min(mist1, mist2), Math.min(mist3, mist4));

  let col: RGBA = { r: 0, g: 0, b: 0, a: 0 };

  // Soft drop shadow
  const shadow = Math.min(
    sdBody + 1.0,
    Math.min(sdShoulderScaled + 1.0, sdNozzle + 1.0),
  );
  const shadowAlpha = aaCov(shadow - 3.2, 2.2) * 0.4;
  if (shadowAlpha > 0) {
    col = over(col, 8, 10, 14, shadowAlpha);
  }

  // Dark radar outline around can & mist
  const outlineCan = Math.min(
    sdBody,
    Math.min(sdShoulderScaled, sdNozzle),
  ) - 2.0;
  col = over(col, 18, 18, 24, aaCov(outlineCan, 0.85));
  col = over(col, 18, 18, 24, aaCov(sdMist - 1.4, 0.85));

  // Silver shoulder dome
  const shoulderCov = aaCov(sdShoulderScaled, 0.75);
  if (shoulderCov > 0) {
    const nx = clamp01(1 - Math.abs(lx) / 9.0);
    const shade = 0.72 + 0.28 * nx;
    col = over(col, 210 * shade, 216 * shade, 224 * shade, shoulderCov);
  }

  // Can body: vibrant magenta/purple with neon lime label band & highlight
  const bodyCov = aaCov(sdBody, 0.75);
  if (bodyCov > 0) {
    const cyl = 0.74 + 0.30 * Math.sqrt(Math.max(0, 1 - (lx / 10.0) ** 2));
    const isBand = Math.abs(ly - 5.0) < 5.5;
    const isRim = ly > 16.5 || ly < -7.5;
    let r = 212;
    let g = 46;
    let b = 178;
    if (isRim) {
      r = 185;
      g = 192;
      b = 202;
    } else if (isBand) {
      r = 92;
      g = 232;
      b = 112;
    }
    col = over(col, r * cyl, g * cyl, b * cyl, bodyCov);
  }

  // Nozzle cap (white with dark spray dot)
  const nozCov = aaCov(sdNozzle, 0.7);
  if (nozCov > 0) {
    const dot = Math.hypot(lx + 1.8, ly + 16.0) < 1.1;
    col = over(
      col,
      dot ? 35 : 244,
      dot ? 35 : 246,
      dot ? 40 : 250,
      nozCov,
    );
  }

  // Spray mist droplets (bright neon lime / cyan-white)
  const mistCov = aaCov(sdMist, 0.75);
  if (mistCov > 0) {
    col = over(col, 130, 248, 150, mistCov);
  }

  return col;
}

export async function buildGraffitiBlipTxd(pngOut: string, txdOut: string) {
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
          const c = sampleGraffitiIcon(x + sx, y + sy);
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
  await buildSingleTextureTxd("graffitiblip", pngOut, txdOut);
}

if (import.meta.main) {
  await buildGraffitiBlipTxd(
    "plugins/ShortRangeBlips/graffitiblip64.png",
    "plugins/ShortRangeBlips/eventide_graffitiblip.txd",
  );
  console.log("Generated graffitiblip64.png and eventide_graffitiblip.txd");
}
