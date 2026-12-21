/**
 * build-hud-txd.ts
 *
 * Patches vanilla `$GTA3/models/hud.txd` with Eventide III HUD overrides:
 *  - `radar_luigi` 16x16 PAL8 sprite -> Eventide III's `P` emblem (Pentor),
 *    preserving the exact vanilla cyan badge / dark espresso outline / cream palette.
 *  - `radar_kenji` 16x16 PAL8 sprite -> Eventide III's `H` emblem (Hortic),
 *    preserving the exact vanilla cyan badge / dark espresso outline / cream palette.
 *  - `radar_asuka` 16x16 PAL8 sprite -> Eventide III's `G` emblem (Galinda).
 *  - `radar_cat` 16x16 PAL8 sprite -> Eventide III's `Y` emblem (Yuri).
 *  - `radar_ray` 16x16 PAL8 sprite -> Green toy Army Man emblem (Corporal).
 *  - `pistol` -> 128x128 32bpp BGRA Beretta 92FS Inox weapon HUD card inside
 *    GTA III's exact amber (`#FBB102`) rounded weapon card with transparent window.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba } from "./build-menu-txd.ts";

const dec = new TextDecoder();
const enc = new TextEncoder();

// 16x16 PAL8 index map matching vanilla radar_asuka / radar_luigi proportions:
//   '.' (0) = transparent cyan (0, 146, 195, 0)
//   '~' (1) = cyan badge fill  (0, 146, 195, 255)
//   '#' (2) = dark outline     (34, 19, 11, 255)
//   'O' (3) = cream letter     (255, 248, 172, 255)
const P_GRID: readonly string[] = [
  "..~~~~~~~~~~~~..",
  ".~###########~~.",
  "~~#OOOOOOOOO##~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOO####OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO####OOO#~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOOOOOOOO##~~",
  "~~#OOO#######~~~",
  "~~#OOO#~~~~~~~~~",
  "~~#OOO#~~~~~~~~~",
  "~~#OOO#~~~~~~~~~",
  ".~#####~~~~~~~~.",
  "..~~~~~~~~~~~~..",
];

const H_GRID: readonly string[] = [
  "..~~~~~~~~~~~~..",
  ".~#####~~#####~.",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO####OOO#~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOO####OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  ".~#####~~#####~.",
  "..~~~~~~~~~~~~..",
];

const G_GRID: readonly string[] = [
  "..~~~~~~~~~~~~..",
  ".~###########~~.",
  "~~#OOOOOOOOO##~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOO########~~",
  "~~#OOO#~~~~~~~~~",
  "~~#OOO#~~#####~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO####OOO#~~",
  "~~#OOOOOOOOOO#~~",
  "~~#OOOOOOOOO##~~",
  "~~#OOOOOOOO##~~~",
  ".~##########~~~~",
  "..~~~~~~~~~~~~..",
];

const Y_GRID: readonly string[] = [
  "..~~~~~~~~~~~~..",
  ".~#####~~#####~.",
  "~~#OOO#~~#OOO#~~",
  "~~#OOO#~~#OOO#~~",
  "~~##OOO##OOO##~~",
  "~~~#OOOOOOOO#~~~",
  "~~~##OOOOOO##~~~",
  "~~~~##OOOO##~~~~",
  "~~~~~#OOOO#~~~~~",
  "~~~~~#OOOO#~~~~~",
  "~~~~~#OOOO#~~~~~",
  "~~~~~#OOOO#~~~~~",
  "~~~~~#OOOO#~~~~~",
  "~~~~~#OOOO#~~~~~",
  "~~~~~~####~~~~~~",
  "..~~~~~~~~~~~~..",
];

// 16x16 PAL8 index map for the green toy Army Man blip (`radar_ray`):
//   '.' (0) = transparent
//   '~' (1) = dark forest-green outline (14, 42, 16, 255)
//   '#' (2) = toy Army Man green body (46, 134, 42, 255)
//   'O' (3) = bright plastic highlight green (118, 212, 92, 255)
const ARMY_MAN_GRID: readonly string[] = [
  ".....~~~~~......",
  "....~#OOO#~.....",
  "....~#####~.....",
  ".....~###~......",
  "....~~###~~..~~.",
  "...~##OOO##~~#O~",
  "...~#OOOOO###O#~",
  "...~##OOOO####~.",
  "....~~#####~~~..",
  ".....~##~##~....",
  ".....~#O~#O~....",
  "....~##~.~##~...",
  "....~#~...~#~...",
  "..~~~#~~~~~#~~~.",
  ".~#OOOOOOOOOOO#~",
  ".~~~~~~~~~~~~~~.",
];

const ARMY_MAN_PALETTE: readonly [number, number, number, number][] = [
  [0, 0, 0, 0],
  [14, 42, 16, 255],
  [46, 134, 42, 255],
  [118, 212, 92, 255],
];

const CHAR_TO_IDX: Record<string, number> = {
  ".": 0,
  "~": 1,
  "#": 2,
  O: 3,
};

function patchRadarPal8Sprite(
  buf: Uint8Array,
  dv: DataView,
  sOff: number,
  name: string,
  grid: readonly string[],
  palette?: readonly [number, number, number, number][],
): void {
  const rasterFormat = dv.getUint32(sOff + 72, true);
  const width = dv.getUint16(sOff + 80, true);
  const height = dv.getUint16(sOff + 82, true);
  const bpp = buf[sOff + 84];
  const dataSize = dv.getUint32(sOff + 88 + 1024, true);

  if (
    width !== 16 ||
    height !== 16 ||
    bpp !== 8 ||
    rasterFormat !== 0x2500 ||
    dataSize !== 256
  ) {
    throw new Error(
      `Unexpected ${name} format: ${width}x${height} bpp=${bpp} fmt=0x${rasterFormat.toString(16)} size=${dataSize}`,
    );
  }

  if (grid.length !== 16) {
    throw new Error(`${name} grid height ${grid.length} !== 16`);
  }

  if (palette) {
    const palOff = sOff + 88;
    for (let i = 0; i < palette.length; i++) {
      const [r, g, b, a] = palette[i];
      buf[palOff + i * 4 + 0] = r;
      buf[palOff + i * 4 + 1] = g;
      buf[palOff + i * 4 + 2] = b;
      buf[palOff + i * 4 + 3] = a;
    }
  }

  const idxOff = sOff + 88 + 1024 + 4;
  for (let y = 0; y < 16; y++) {
    const row = grid[y];
    if (row.length !== 16) {
      throw new Error(`${name} grid row ${y} length ${row.length} !== 16`);
    }
    for (let x = 0; x < 16; x++) {
      const idx = CHAR_TO_IDX[row[x]];
      if (idx === undefined) {
        throw new Error(
          `Unknown ${name} grid glyph '${row[x]}' at (${x}, ${y})`,
        );
      }
      buf[idxOff + y * 16 + x] = idx;
    }
  }
}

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

function buildRwTextureNativeBgra32(
  name: string,
  width: number,
  height: number,
  rgba: Uint8Array,
  ver: number,
  maskName = "",
): Uint8Array {
  const pixelBytes = width * height * 4;
  const structPayload = new Uint8Array(88 + 4 + pixelBytes);
  const sdv = new DataView(structPayload.buffer);

  sdv.setUint32(0, 8, true); // platformId = D3D8
  sdv.setUint32(4, 0x1102, true); // filter = LINEAR, u = WRAP, v = WRAP
  writeFixedCString(structPayload, 8, name);
  writeFixedCString(structPayload, 40, maskName);
  sdv.setUint32(72, 0x0500, true); // RASTER_8888
  sdv.setUint32(76, 1, true); // hasAlpha = 1
  sdv.setUint16(80, width, true);
  sdv.setUint16(82, height, true);
  structPayload[84] = 32; // bpp
  structPayload[85] = 1; // mipmapCount
  structPayload[86] = 4; // rasterType = TEXTURE
  structPayload[87] = 0; // compression = none (D3DFMT_A8R8G8B8)
  sdv.setUint32(88, pixelBytes, true);

  for (let i = 0; i < width * height; i++) {
    const src = i * 4;
    const dst = 92 + src;
    structPayload[dst + 0] = rgba[src + 2]; // B
    structPayload[dst + 1] = rgba[src + 1]; // G
    structPayload[dst + 2] = rgba[src + 0]; // R
    structPayload[dst + 3] = rgba[src + 3]; // A
  }

  return rwChunk(
    0x15,
    concatBytes([
      rwChunk(0x01, structPayload, ver),
      rwChunk(0x03, new Uint8Array(0), ver),
    ]),
    ver,
  );
}

// ============================================================================
// Procedural 128x128 Beretta 92FS Inox HUD Weapon Card
// ============================================================================
function sdRoundedBox(
  x: number,
  y: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rTopLeft: number,
  rTopRight: number,
  rBotRight: number,
  rBotLeft: number,
): number {
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const hx = (x1 - x0) * 0.5;
  const hy = (y1 - y0) * 0.5;
  const px = x - cx;
  const py = y - cy;
  const r =
    px >= 0 ? (py >= 0 ? rBotRight : rTopRight) : py >= 0 ? rBotLeft : rTopLeft;
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  return (
    Math.min(Math.max(qx, qy), 0) +
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) -
    r
  );
}

function sdSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const len2 = bax * bax + bay * bay;
  const h =
    len2 > 1e-8 ? Math.max(0, Math.min(1, (pax * bax + pay * bay) / len2)) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
): number {
  const dx = Math.abs(px - cx) - hx;
  const dy = Math.abs(py - cy) - hy;
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0)
  );
}

function pointInPoly(
  px: number,
  py: number,
  pts: readonly [number, number][],
): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function sdPolygon(
  px: number,
  py: number,
  pts: readonly [number, number][],
): number {
  let minD = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    minD = Math.min(
      minD,
      sdSegment(px, py, pts[j][0], pts[j][1], pts[i][0], pts[i][1]),
    );
  }
  return pointInPoly(px, py, pts) ? -minD : minD;
}

interface LayerSample {
  id:
    | "none"
    | "outline"
    | "hammer"
    | "rearSight"
    | "frontSight"
    | "muzzle"
    | "barrel"
    | "slide"
    | "safety"
    | "safetyDot"
    | "frame"
    | "triggerGuard"
    | "trigger"
    | "magFloor"
    | "gripPanel"
    | "gripScrew"
    | "gripMedallion";
  color: [number, number, number];
}

function sampleBerettaLocal(gx: number, gy: number): LayerSample {
  const tgOuter = Math.min(
    sdSegment(gx, gy, -12, 2, -6, 17.5) - 2.6,
    sdSegment(gx, gy, -6, 17.5, 11.5, 18.0) - 2.6,
    sdSegment(gx, gy, 11.5, 18.0, 15.5, 5.5) - 2.7,
    sdSegment(gx, gy, 15.5, 5.5, 14.0, 2.5) - 2.5,
  );
  const tgInnerHole = sdPolygon(gx, gy, [
    [-10.2, 2.2],
    [-4.8, 15.0],
    [9.4, 15.3],
    [12.7, 5.0],
    [11.2, 2.2],
  ]);

  const triggerD = Math.min(
    sdSegment(gx, gy, 2.0, 2.0, 0.2, 8.2) - 2.0,
    sdSegment(gx, gy, 0.2, 8.2, 3.6, 13.0) - 1.85,
  );

  const barrelD = sdBox(gx, gy, 31.0, -9.8, 25.5, 4.1);
  const barrelExposedCut = sdBox(gx, gy, 24.5, -10.8, 13.5, 3.8);
  const guideRodD = sdBox(gx, gy, 53.0, -3.5, 2.8, 1.9);

  const hammerD = sdPolygon(gx, gy, [
    [-42.5, -9.0],
    [-49.5, -13.5],
    [-48.5, -16.8],
    [-41.0, -14.8],
    [-38.5, -9.5],
  ]);
  const rearSightD = sdPolygon(gx, gy, [
    [-39.0, -16.0],
    [-37.5, -20.5],
    [-31.5, -20.5],
    [-30.5, -16.0],
  ]);
  const frontSightD = sdPolygon(gx, gy, [
    [43.0, -14.8],
    [45.0, -19.2],
    [48.5, -19.2],
    [49.5, -14.8],
  ]);

  const slideMainD = sdPolygon(gx, gy, [
    [-42.5, -4.5],
    [-42.5, -16.0],
    [10.0, -16.0],
    [13.5, -10.0],
    [37.5, -10.0],
    [40.0, -15.0],
    [51.5, -15.0],
    [52.5, -12.0],
    [52.0, -4.5],
  ]);

  const safetyLeverD = Math.min(
    sdBox(gx, gy, -33.0, -11.0, 5.2, 2.0),
    sdSegment(gx, gy, -36.5, -11.5, -28.0, -12.2) - 1.6,
  );
  const safetyDotD = Math.hypot(gx - -35.2, gy - -8.6) - 1.55;

  const frameD = sdPolygon(gx, gy, [
    [-40.5, -4.5],
    [52.2, -4.5],
    [52.2, 2.5],
    [15.0, 2.5],
    [-9.5, 3.0],
    [-16.0, 7.0],
    [-23.5, 42.5],
    [-43.5, 42.5],
    [-37.5, 4.5],
    [-48.5, -1.5],
    [-48.0, -4.5],
  ]);

  const magFloorD = sdPolygon(gx, gy, [
    [-44.0, 41.5],
    [-23.0, 41.5],
    [-23.8, 45.8],
    [-44.8, 45.8],
  ]);

  const gripPanelD = sdPolygon(gx, gy, [
    [-40.0, 38.8],
    [-26.2, 38.8],
    [-19.8, 8.5],
    [-34.6, 8.5],
  ]);
  const gripScrewTop = Math.hypot(gx - -27.8, gy - 14.5) - 2.3;
  const gripScrewBot = Math.hypot(gx - -32.4, gy - 33.0) - 2.3;
  const gripMedallion = Math.hypot((gx - -30.1) * 1.35, gy - 23.8) - 3.6;

  const allSolidD = Math.min(
    hammerD,
    rearSightD,
    frontSightD,
    barrelD,
    guideRodD,
    slideMainD,
    frameD,
    magFloorD,
    Math.max(tgOuter, -tgInnerHole),
    triggerD,
  );

  if (allSolidD > 2.3) {
    return { id: "none", color: [0, 0, 0] };
  }
  if (allSolidD > 0.0) {
    return { id: "outline", color: [10, 11, 13] };
  }

  if (safetyDotD <= 0) {
    return { id: "safetyDot", color: [204, 34, 34] };
  }
  if (safetyLeverD <= 0) {
    return { id: "safety", color: [176, 184, 194] };
  }
  if (rearSightD <= 0 || frontSightD <= 0) {
    return { id: "rearSight", color: [38, 42, 50] };
  }
  if (hammerD <= 0 && slideMainD > 0 && frameD > 0) {
    return { id: "hammer", color: [48, 53, 62] };
  }
  if (barrelExposedCut <= 0 && barrelD <= 0) {
    const cylT = (gy - -13.9) / 8.2;
    const sheen = Math.max(0, 1 - Math.abs(cylT - 0.34) * 2.5);
    const v = Math.round(186 + sheen * 66);
    return { id: "barrel", color: [v - 3, v, Math.min(255, v + 5)] };
  }
  if (slideMainD <= 0) {
    const t = Math.max(0, Math.min(1, (gy - -16) / 11.5));
    let v = Math.round(244 - t * 58);
    if (gx >= -39 && gx <= -22) {
      const diag = (gx + (gy + 16) * 0.42 + 100) % 4.0;
      if (diag < 1.55) v -= 48;
    }
    if (gy > -5.6) v -= 48;
    return { id: "slide", color: [v - 3, v, Math.min(255, v + 5)] };
  }
  if (barrelD <= 0) {
    const cylT = (gy - -13.9) / 8.2;
    const sheen = Math.max(0, 1 - Math.abs(cylT - 0.34) * 2.5);
    const v = Math.round(178 + sheen * 68);
    return { id: "muzzle", color: [v - 2, v, Math.min(255, v + 4)] };
  }
  if (guideRodD <= 0) {
    return { id: "muzzle", color: [158, 166, 176] };
  }
  if (gripScrewTop <= 0 || gripScrewBot <= 0) {
    const slot =
      gripScrewTop <= 0 ? Math.abs(gy - 14.5) < 0.7 : Math.abs(gy - 33.0) < 0.7;
    return {
      id: "gripScrew",
      color: slot ? [24, 26, 30] : [206, 214, 224],
    };
  }
  if (gripMedallion <= 0) {
    const ring = gripMedallion > -1.35;
    return {
      id: "gripMedallion",
      color: ring ? [126, 134, 146] : [52, 56, 64],
    };
  }
  if (gripPanelD <= 0) {
    const u = Math.floor((gx + gy) * 0.75);
    const v = Math.floor((gx - gy) * 0.75);
    const chk = ((u ^ v) & 1) === 0 ? 1 : -1;
    const base = 36 + chk * 7;
    return { id: "gripPanel", color: [base, base + 2, base + 5] };
  }
  if (magFloorD <= 0) {
    return { id: "magFloor", color: [34, 36, 42] };
  }
  if (frameD <= 0) {
    const dustT = Math.max(0, Math.min(1, (gy - -4.5) / 7.5));
    let v = gy < 4 ? Math.round(216 - dustT * 38) : 184;
    if (gx > -21 && gx < -15 && gy > -2 && gy < 2.2) v = 132;
    if (gx > 12 && gx < 17 && gy > -2 && gy < 1.5) v = 132;
    return { id: "frame", color: [v - 4, v, Math.min(255, v + 6)] };
  }
  if (tgOuter <= 0 && tgInnerHole > 0) {
    return { id: "triggerGuard", color: [168, 176, 188] };
  }
  if (triggerD <= 0) {
    return { id: "trigger", color: [40, 44, 52] };
  }
  return { id: "none", color: [0, 0, 0] };
}

function renderBerettaHudCard128(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);

  const AMBER: [number, number, number] = [251, 177, 2];
  const BLACK: [number, number, number] = [0, 0, 0];

  const theta = (25.0 * Math.PI) / 180.0;
  const cosT = Math.cos(-theta);
  const sinT = Math.sin(-theta);

  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const idx = (py * W + px) * 4;
      const x = px + 0.5;
      const y = py + 0.5;

      const dOuter = sdRoundedBox(x, y, 0, 0, 128, 128, 0, 16, 16, 16);
      if (dOuter > 0) {
        rgba[idx + 3] = 0;
        continue;
      }

      const dWin = sdRoundedBox(x, y, 6, 8, 122, 92, 0, 10, 16, 16);
      const dWinTopRim = sdRoundedBox(x, y, 4, 4, 122, 92, 0, 13, 16, 16);
      const inBottomOutline = y >= 114 && (y >= 123.5 || dOuter > -4.2);

      let outR = 0;
      let outG = 0;
      let outB = 0;
      let outA = 0;

      if (dWin < 0) {
        outA = 0;
      } else if (dWinTopRim < 0 && y < 14.5 && (y < 8.5 || x > 109)) {
        outR = BLACK[0];
        outG = BLACK[1];
        outB = BLACK[2];
        outA = 255;
      } else if (inBottomOutline) {
        outR = BLACK[0];
        outG = BLACK[1];
        outB = BLACK[2];
        outA = 255;
      } else {
        outR = AMBER[0];
        outG = AMBER[1];
        outB = AMBER[2];
        outA = 255;
      }

      if (y < 92.0 && dOuter < -2.0) {
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let cov = 0;
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            const ux = px + (sx + 0.5) * 0.5 - 61.5;
            const uy = py + (sy + 0.5) * 0.5 - 48.0;
            const gx = (ux * cosT - uy * sinT) / 0.99;
            const gy = (ux * sinT + uy * cosT) / 0.99;
            const sample = sampleBerettaLocal(gx, gy);
            if (sample.id !== "none") {
              rSum += sample.color[0];
              gSum += sample.color[1];
              bSum += sample.color[2];
              cov++;
            }
          }
        }
        if (cov > 0) {
          const alpha = cov / 4;
          const fgR = rSum / cov;
          const fgG = gSum / cov;
          const fgB = bSum / cov;
          if (outA === 0) {
            outR = Math.round(fgR);
            outG = Math.round(fgG);
            outB = Math.round(fgB);
            outA = Math.round(alpha * 255);
          } else {
            outR = Math.round(fgR * alpha + outR * (1 - alpha));
            outG = Math.round(fgG * alpha + outG * (1 - alpha));
            outB = Math.round(fgB * alpha + outB * (1 - alpha));
            outA = 255;
          }
        }
      }

      rgba[idx + 0] = outR;
      rgba[idx + 1] = outG;
      rgba[idx + 2] = outB;
      rgba[idx + 3] = outA;
    }
  }

  return rgba;
}

async function resolveGta3Dir(cwd: string): Promise<string> {
  const fromEnv = Deno.env.get("GTA3");
  if (fromEnv) return fromEnv.trim().replace(/^["']|["']$/g, "");
  try {
    const envText = await Deno.readTextFile(join(cwd, ".env"));
    for (const rawLine of envText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      const k = line.slice(0, eq).trim();
      let v = line.slice(eq + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      if (k === "GTA3" && v) return v;
    }
  } catch {
    // Fall through to error
  }
  throw new Error(
    "GTA3 environment variable / .env entry is required to build hud.txd",
  );
}

export async function writeHudPistolPreview(outDir: string): Promise<string> {
  await ensureDir(outDir);
  const rgba = renderBerettaHudCard128();
  const outPath = join(outDir, "beretta_hud_preview.png");
  await Deno.writeFile(outPath, await encodePngRgba(128, 128, rgba));
  return outPath;
}

export async function buildHudTxd(
  cwd: string,
): Promise<{ txdPath: string; bytes: number }> {
  const gta3Dir = await resolveGta3Dir(cwd);
  const srcHudPath = join(gta3Dir, "models", "hud.txd");
  const outHudPath = join(cwd, "data", "models", "hud.txd");

  const buf = await Deno.readFile(srcHudPath);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  const rootType = dv.getUint32(0, true);
  const rootSize = dv.getUint32(4, true);
  const rootVer = dv.getUint32(8, true);
  if (rootType !== 0x16 || 12 + rootSize > buf.length) {
    throw new Error(`Invalid RW TexDictionary header in ${srcHudPath}`);
  }

  let patchedLuigi = false;
  let patchedKenji = false;
  let patchedAsuka = false;
  let patchedCat = false;
  let patchedRay = false;
  let patchedPistol = false;
  const children: Uint8Array[] = [];
  let pos = 12;
  const end = 12 + rootSize;

  while (pos + 12 <= end) {
    const cType = dv.getUint32(pos, true);
    const cSize = dv.getUint32(pos + 4, true);
    const cVer = dv.getUint32(pos + 8, true);
    const total = 12 + cSize;

    if (cType === 0x15) {
      const structType = dv.getUint32(pos + 12, true);
      if (structType !== 0x01) {
        throw new Error(
          `Unexpected child chunk 0x${structType.toString(16)} in RwTextureNative`,
        );
      }
      const sOff = pos + 24;
      const name = readCStr(buf, sOff + 8, 32);

      if (name === "radar_luigi") {
        patchRadarPal8Sprite(buf, dv, sOff, name, P_GRID);
        patchedLuigi = true;
      } else if (name === "radar_kenji") {
        patchRadarPal8Sprite(buf, dv, sOff, name, H_GRID);
        patchedKenji = true;
      } else if (name === "radar_asuka") {
        patchRadarPal8Sprite(buf, dv, sOff, name, G_GRID);
        patchedAsuka = true;
      } else if (name === "radar_cat") {
        patchRadarPal8Sprite(buf, dv, sOff, name, Y_GRID);
        patchedCat = true;
      } else if (name === "radar_ray") {
        patchRadarPal8Sprite(buf, dv, sOff, name, ARMY_MAN_GRID, ARMY_MAN_PALETTE);
        patchedRay = true;
      } else if (name === "pistol") {
        const pistolRgba = renderBerettaHudCard128();
        children.push(
          buildRwTextureNativeBgra32("pistol", 128, 128, pistolRgba, cVer),
        );
        patchedPistol = true;
        pos += total;
        continue;
      }
    }

    children.push(buf.subarray(pos, pos + total));
    pos += total;
  }

  if (!patchedLuigi) {
    throw new Error(`radar_luigi texture not found in ${srcHudPath}`);
  }
  if (!patchedKenji) {
    throw new Error(`radar_kenji texture not found in ${srcHudPath}`);
  }
  if (!patchedAsuka) {
    throw new Error(`radar_asuka texture not found in ${srcHudPath}`);
  }
  if (!patchedCat) {
    throw new Error(`radar_cat texture not found in ${srcHudPath}`);
  }
  if (!patchedRay) {
    throw new Error(`radar_ray texture not found in ${srcHudPath}`);
  }
  if (!patchedPistol) {
    throw new Error(`pistol texture not found in ${srcHudPath}`);
  }

  const outBuf = rwChunk(0x16, concatBytes(children), rootVer);

  await ensureDir(join(outHudPath, ".."));
  const tmpPath = `${outHudPath}.${Date.now()}.tmp`;
  await Deno.writeFile(tmpPath, outBuf);
  try {
    await Deno.remove(outHudPath);
  } catch {
    // Ignore if target does not exist
  }
  await Deno.rename(tmpPath, outHudPath);
  return { txdPath: outHudPath, bytes: outBuf.length };
}

if (import.meta.main) {
  const cwd = Deno.cwd();
  const res = await buildHudTxd(cwd);
  console.log(`Built ${res.txdPath} (${res.bytes} bytes)`);
}
