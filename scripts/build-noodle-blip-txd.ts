/**
 * build-noodle-blip-txd.ts
 *
 * Generates a crisp 64x64 noodle bowl with chopsticks radar icon PNG
 * (matching Dong's Noodle Shop) and packs it into a RenderWare 3.3 (0x0C02FFFF)
 * .txd (eventide_noodleblip.txd).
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

function sampleNoodleIcon(px: number, py: number): RGBA {
  const cx = 28.5;
  const rimCy = 29.0;
  const rimRx = 20.5;
  const rimRy = 7.4;

  const bowlBodyHalfW = (y: number): number => {
    if (y < rimCy) return -1;
    const t = clamp01((y - rimCy) / (50.5 - rimCy));
    const curve = Math.sqrt(Math.max(0, 1 - Math.pow(t, 1.85)));
    return 7.8 + (rimRx - 7.8) * curve;
  };

  const sdBowlBody = (x: number, y: number): number => {
    const dyTop = rimCy - y;
    const dyBot = y - 50.5;
    const clampedY = Math.max(rimCy, Math.min(50.5, y));
    const hw = bowlBodyHalfW(clampedY);
    const dx = Math.abs(x - cx) - hw;
    if (y >= rimCy && y <= 50.5) {
      return dx * 0.82;
    }
    const vert = y < rimCy ? dyTop : dyBot;
    return Math.hypot(Math.max(dx, 0), vert);
  };

  const sdFootBase = (x: number, y: number): number => {
    const t = clamp01((y - 49.0) / 5.5);
    const hw = 8.4 + 0.6 * t;
    const dx = Math.abs(x - cx) - hw;
    const bottomCurve =
      54.4 + 1.0 * Math.cos(clamp01(Math.abs(x - cx) / 9.2) * (Math.PI * 0.5));
    const dyTop = 48.8 - y;
    const dyBot = y - bottomCurve;
    const dy = Math.max(dyTop, dyBot);
    if (dx > 0 && dy > 0) return Math.hypot(dx, dy);
    return Math.max(dx, dy);
  };

  const stick1 = sdSegment(px, py, 27.5, 31.5, 49.5, 8.5);
  const stick2 = sdSegment(px, py, 32.0, 32.5, 55.0, 14.0);
  const w1 = 1.2 + 0.9 * stick1.t;
  const w2 = 1.2 + 0.9 * stick2.t;
  const dStick1Body = stick1.dist - w1;
  const dStick2Body = stick2.dist - w2;
  const dStick1Out = stick1.dist - (w1 + 1.3);
  const dStick2Out = stick2.dist - (w2 + 1.3);

  const dRimOuter = sdEllipse(px, py, cx, rimCy, rimRx, rimRy);
  const dRimInner = sdEllipse(
    px,
    py,
    cx,
    rimCy + 0.2,
    rimRx - 2.6,
    rimRy - 2.1,
  );

  const dBowlSil = Math.min(dRimOuter, sdBowlBody(px, py), sdFootBase(px, py));
  const dFullSil = Math.min(dBowlSil, dStick1Out, dStick2Out);

  let col: RGBA = { r: 0, g: 0, b: 0, a: 0 };

  // Crisp 1px pale outer keyline so black bowl & chopsticks pop against dark roads
  const haloCov = aaCov(dFullSil - 0.95, 0.65);
  col = over(col, 238, 238, 242, haloCov * 0.85);

  const inFrontLipClip =
    py > rimCy + 0.6 &&
    sdEllipse(px, py, cx, rimCy + 0.2, rimRx - 2.6, rimRy - 2.1) > 0;

  if (!inFrontLipClip) {
    const s1Out = aaCov(dStick1Out);
    col = over(col, 14, 14, 18, s1Out);
    const s1Fill = aaCov(dStick1Body);
    const isBand1 =
      (stick1.t > 0.72 && stick1.t < 0.79) ||
      (stick1.t > 0.85 && stick1.t < 0.91);
    col = over(
      col,
      isBand1 ? 24 : 166,
      isBand1 ? 20 : 134,
      isBand1 ? 18 : 92,
      s1Fill,
    );

    const s2Out = aaCov(dStick2Out);
    col = over(col, 14, 14, 18, s2Out);
    const s2Fill = aaCov(dStick2Body);
    const isBand2 =
      (stick2.t > 0.72 && stick2.t < 0.79) ||
      (stick2.t > 0.85 && stick2.t < 0.91);
    col = over(
      col,
      isBand2 ? 24 : 148,
      isBand2 ? 20 : 118,
      isBand2 ? 18 : 80,
      s2Fill,
    );
  }

  // Bowl outer body + foot base
  const bowlBodyCov = aaCov(Math.min(dRimOuter, sdBowlBody(px, py)));
  col = over(col, 14, 14, 18, bowlBodyCov);

  const footCov = aaCov(sdFootBase(px, py));
  col = over(col, 14, 14, 18, footCov);

  // Subtle light foot base accent lines (trimmed smoothly so they don't wash out the dark foot)
  const footRimDist = Math.abs(sdFootBase(px, py) + 0.8);
  if (py > 50.0) {
    col = over(col, 215, 215, 224, aaCov(footRimDist - 0.35, 0.7) * 0.75);
  }
  const neckY =
    49.6 + 1.1 * Math.cos(clamp01(Math.abs(px - cx) / 8.5) * (Math.PI * 0.5));
  if (Math.abs(px - cx) < 8.2) {
    const neckDist = Math.abs(py - neckY);
    col = over(col, 215, 215, 224, aaCov(neckDist - 0.38, 0.7) * 0.78);
  }

  // Lower-left curved specular highlight arc along bowl belly
  if (px > 13.0 && px < 25.0 && py > 37.5 && py < 48.0) {
    const arcY =
      38.2 + 8.6 * Math.sin(clamp01((px - 13.2) / 11.5) * (Math.PI * 0.48));
    const arcDist = Math.abs(py - arcY);
    const fadeEnds = clamp01((px - 13.0) / 1.5) * clamp01((24.8 - px) / 1.5);
    col = over(
      col,
      228,
      228,
      236,
      aaCov(arcDist - 0.42, 0.75) * 0.85 * fadeEnds,
    );
  }

  // Bowl interior cavity + noodles
  const innerCov = aaCov(dRimInner);
  if (innerCov > 0.001) {
    col = over(col, 18, 18, 22, innerCov);

    const s1In = aaCov(dStick1Body) * innerCov;
    const s2In = aaCov(dStick2Body) * innerCov;
    col = over(col, 166, 134, 92, s1In);
    col = over(col, 148, 118, 80, s2In);

    // Olive-gold under-noodle wave
    const wave2Y = rimCy + 2.3 - 2.4 * Math.sin((px - 14.0) * 0.22);
    const dWave2 = Math.abs(py - wave2Y) - 1.75;
    if (px > 12.5 && px < 42.5) {
      col = over(col, 12, 12, 14, aaCov(dWave2 - 0.7) * innerCov);
      col = over(col, 166, 178, 36, aaCov(dWave2) * innerCov);
    }

    // Bright golden-yellow main noodle wave
    const wave1Y = rimCy + 0.7 - 2.6 * Math.sin((px - 11.5) * 0.21 + 0.55);
    const dWave1 = Math.abs(py - wave1Y) - 1.65;
    if (px > 11.5 && px < 43.0) {
      col = over(col, 12, 12, 14, aaCov(dWave1 - 0.75) * innerCov);
      col = over(col, 248, 228, 46, aaCov(dWave1) * innerCov);
    }

    // Garnish / noodle loop dots
    for (const [gx, gy] of [
      [21.2, rimCy + 2.6],
      [37.2, rimCy + 2.5],
    ]) {
      const dg = Math.hypot(px - gx, py - gy);
      col = over(col, 12, 12, 14, aaCov(dg - 2.15) * innerCov);
      col = over(col, 250, 230, 52, aaCov(dg - 1.45) * innerCov);
    }
  }

  // Crisp white/silver rim highlight ring
  const rimRingDist = Math.abs(
    sdEllipse(px, py, cx, rimCy, rimRx - 1.35, rimRy - 1.05),
  );
  col = over(col, 232, 232, 238, aaCov(rimRingDist - 0.42, 0.7) * 0.92);

  // Inner lip accent
  const innerLipDist = Math.abs(dRimInner);
  col = over(col, 198, 198, 208, aaCov(innerLipDist - 0.32, 0.7) * 0.68);

  // Chopsticks cleanly overlap back rim edge
  if (py <= rimCy + 0.4) {
    const s1Out = aaCov(dStick1Out);
    col = over(col, 14, 14, 18, s1Out);
    const s1Fill = aaCov(dStick1Body);
    const isBand1 =
      (stick1.t > 0.72 && stick1.t < 0.79) ||
      (stick1.t > 0.85 && stick1.t < 0.91);
    col = over(
      col,
      isBand1 ? 24 : 166,
      isBand1 ? 20 : 134,
      isBand1 ? 18 : 92,
      s1Fill,
    );

    const s2Out = aaCov(dStick2Out);
    col = over(col, 14, 14, 18, s2Out);
    const s2Fill = aaCov(dStick2Body);
    const isBand2 =
      (stick2.t > 0.72 && stick2.t < 0.79) ||
      (stick2.t > 0.85 && stick2.t < 0.91);
    col = over(
      col,
      isBand2 ? 24 : 148,
      isBand2 ? 20 : 118,
      isBand2 ? 18 : 80,
      s2Fill,
    );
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
          const c = sampleNoodleIcon(x + sx, y + sy);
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
