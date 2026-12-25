/**
 * tools/viz_radio.ts
 *
 * Generates radio-locator.com-style SVG signal coverage maps for all radio
 * stations in Eventide III, using the exact propagation math from
 * `plugins/Radio/RadioSignal.hpp` and `plugins/Radio/PortlandBuildings.hpp`,
 * layered over GTA III's radar tiles recolored to a topographic map palette.
 *
 * Usage:
 *   deno run --env-file=.env --allow-env --allow-read --allow-write tools/viz_radio.ts
 */

import { join } from "@std/path";
import { encodeBase64 } from "jsr:@std/encoding/base64";

const REPO_DIR = join(import.meta.dirname!, "..");
const TOOLS_DIR = import.meta.dirname!;
const GTA3_DIR = Deno.env.get("GTA3") ?? "C:\\Users\\josie\\Documents\\GTA Modding\\GTA III";

// World bounds for the SVG maps (covers all 3 islands, Westchester, and transmitters)
const WORLD_X_MIN = -1900;
const WORLD_X_MAX = 2100;
const WORLD_Y_MIN = -1900;
const WORLD_Y_MAX = 2100;
const SVG_W = 800;
const SVG_H = 800;

// Grid resolution for signal evaluation & marching squares
const GRID_N = 200; // 20m per cell across 4000m

// Transmitter coordinates from plugins/Radio/Radio.cpp
const HEAD_TX = { x: 1015.29, y: -48.0967, z: 225.80 };
const WLSU_TX = { x: 179.6, y: -300.0, z: 68.0 };
const WTOK_TX = { x: 1031.92, y: -552.36, z: 225.80 };
const WPSA_TX = { x: 814.43, y: 1141.53, z: 165.0 };
const OBS_TX = { x: -578.87, y: 546.74, z: 207.0 };

const LEVEL_INDUSTRIAL = 1;
const LEVEL_COMMERCIAL = 2;
const LEVEL_SUBURBAN = 3;

// Normal tropospheric refraction ("4/3 Earth" baseline in RadioSignal.hpp)
const BASELINE_TROPO = 0.20;

interface BuildingBox {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function boxShadow(
  px: number,
  py: number,
  pz: number,
  xMin: number,
  xMax: number,
  xFade: number,
  yMin: number,
  yMax: number,
  yFade: number,
  zCeil: number,
  zSpan: number,
  strength: number,
): number {
  const wx = clamp01((px - xMin) / xFade) * clamp01((xMax - px) / xFade);
  const wy = clamp01((py - yMin) / yFade) * clamp01((yMax - py) / yFade);
  const wz = clamp01((zCeil - pz) / zSpan);
  return wx * wy * wz * strength;
}

function applyUrbanShadowBlend(
  shadow: number,
  staticCap: number,
  state: { prog: number; stat: number },
) {
  if (shadow <= 0) return;
  state.prog *= 1 - shadow;
  state.stat = state.stat + (staticCap - state.stat) * (shadow * 0.85);
}

interface TerrainRidge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  zCrest: number;
  endFeather: number;
  maxStatic: number;
  progAtten: number;
}

const kRidges: TerrainRidge[] = [
  { x1: 1335, y1: -595, x2: 1315, y2: 25, zCrest: 52, endFeather: 45, maxStatic: 0.86, progAtten: 0.44 },
  { x1: -145, y1: -410, x2: -95, y2: 130, zCrest: 36, endFeather: 45, maxStatic: 0.84, progAtten: 0.48 },
  { x1: 35, y1: -245, x2: 55, y2: 35, zCrest: 81, endFeather: 35, maxStatic: 0.80, progAtten: 0.42 },
  { x1: -930, y1: 495, x2: -260, y2: 465, zCrest: 95, endFeather: 65, maxStatic: 0.92, progAtten: 0.56 },
  { x1: -845, y1: 260, x2: -865, y2: 510, zCrest: 94, endFeather: 45, maxStatic: 0.90, progAtten: 0.54 },
  { x1: -852, y1: 490, x2: -822, y2: 645, zCrest: 104, endFeather: 45, maxStatic: 0.92, progAtten: 0.56 },
  { x1: -680, y1: -140, x2: -460, y2: 90, zCrest: 48, endFeather: 40, maxStatic: 0.78, progAtten: 0.36 },
  { x1: -1180, y1: -680, x2: -820, y2: -490, zCrest: 34, endFeather: 50, maxStatic: 0.68, progAtten: 0.24 },
];

function applyTerrainLineOfSightShadow(
  txX: number,
  txY: number,
  txZ: number,
  px: number,
  py: number,
  pz: number,
  state: { prog: number; stat: number },
) {
  const rx = px - txX;
  const ry = py - txY;
  const rayLen = Math.hypot(rx, ry);
  if (rayLen < 1) return;

  let peakShadow = 0;
  let peakStaticTarget = 0;
  let peakProgAtten = 0;

  for (const r of kRidges) {
    const sx = r.x2 - r.x1;
    const sy = r.y2 - r.y1;
    const segLen = Math.hypot(sx, sy);
    if (segLen < 1) continue;

    const denom = rx * sy - ry * sx;
    if (Math.abs(denom) < 1e-4) continue;

    const qpx = r.x1 - txX;
    const qpy = r.y1 - txY;
    const s = (qpx * sy - qpy * sx) / denom;
    const t = (qpx * ry - qpy * rx) / denom;

    if (s <= 0.02 || s >= 1.0) continue;

    const endMargin = r.endFeather / segLen;
    if (t < -endMargin || t > 1 + endMargin) continue;

    let endWeight = 1;
    if (t < 0) endWeight = 1 - -t / endMargin;
    else if (t > 1) endWeight = 1 - (t - 1) / endMargin;
    endWeight = clamp01(endWeight);

    const dTxToCrest = s * rayLen;
    const dCrestToRx = (1 - s) * rayLen;
    if (dTxToCrest < 1 || dCrestToRx <= 0) continue;
    const postCrestRamp = clamp01(dCrestToRx / 45);

    const slopeTxToCrest = (r.zCrest - txZ) / dTxToCrest;
    const slopeCrestToRx = (pz - r.zCrest) / dCrestToRx;
    const diffAngle = slopeTxToCrest - slopeCrestToRx;
    if (diffAngle <= -0.015) continue;

    const knifeEdge = clamp01((diffAngle + 0.015) / 0.16);
    const w = knifeEdge * endWeight * postCrestRamp;
    if (w > peakShadow) {
      peakShadow = w;
      peakStaticTarget = r.maxStatic;
      peakProgAtten = r.progAtten;
    }
  }

  if (peakShadow > 0) {
    const ductEase = 1 - 0.35 * BASELINE_TROPO;
    state.prog *= 1 - peakProgAtten * peakShadow * ductEase;
    state.stat = state.stat + (peakStaticTarget - state.stat) * (0.82 * peakShadow * ductEase);
  }
}

function applyPortlandBuildingDiffraction(
  buildings: BuildingBox[],
  coll: number,
  inBoat: boolean,
  txX: number,
  txY: number,
  txZ: number,
  px: number,
  py: number,
  pz: number,
  weight: number,
  state: { prog: number; stat: number },
) {
  if (coll !== LEVEL_INDUSTRIAL || inBoat || weight <= 0) return;

  const rx = px - txX;
  const ry = py - txY;
  const rayLen = Math.hypot(rx, ry);
  if (rayLen < 1) return;
  const invRx = Math.abs(rx) > 1e-5 ? 1 / rx : 1e5;
  const invRy = Math.abs(ry) > 1e-5 ? 1 / ry : 1e5;
  const txSlope = (txZ - pz) / rayLen;

  let peakRayShadow = 0;
  let canyonAccum = 0;

  for (const b of buildings) {
    if (b.z2 <= pz + 1.5) continue;

    const dxBox = px < b.x1 ? b.x1 - px : px > b.x2 ? px - b.x2 : 0;
    const dyBox = py < b.y1 ? b.y1 - py : py > b.y2 ? py - b.y2 : 0;
    const wallDist = Math.hypot(dxBox, dyBox);
    if (wallDist > 0.25 && wallDist < 10) {
      const wallH = clamp01((b.z2 - pz - 2) / 14);
      const wallProx = (1 - wallDist / 10) * wallH;
      canyonAccum += wallProx * 0.14;
    }

    if (
      (dxBox <= 0 && dyBox <= 0) ||
      (txX >= b.x1 && txX <= b.x2 && txY >= b.y1 && txY <= b.y2)
    ) {
      continue;
    }

    let tx0 = (b.x1 - txX) * invRx;
    let tx1 = (b.x2 - txX) * invRx;
    if (tx0 > tx1) [tx0, tx1] = [tx1, tx0];
    let ty0 = (b.y1 - txY) * invRy;
    let ty1 = (b.y2 - txY) * invRy;
    if (ty0 > ty1) [ty0, ty1] = [ty1, ty0];

    const tEnter = Math.max(tx0, ty0);
    const tExit = Math.min(tx1, ty1);
    if (tExit < tEnter || tExit <= 0.02 || tEnter >= 0.995) continue;

    const exitClamped = Math.min(tExit, 1);
    const dWall = (1 - exitClamped) * rayLen;
    if (dWall > 180) continue;

    const effDist = Math.max(dWall, 6);
    const diffAngle = (b.z2 - pz) / effDist - txSlope;
    if (diffAngle <= -0.02) continue;

    const distFade = 1 - clamp01((dWall - 90) / 90);
    const s = clamp01((diffAngle + 0.02) / 0.65) * distFade;
    if (s > peakRayShadow) peakRayShadow = s;
  }

  const canyonTerm = Math.min(canyonAccum, 0.30);
  const totalShadow = clamp01((peakRayShadow * 0.42 + canyonTerm) * weight);
  applyUrbanShadowBlend(totalShadow, 0.92, state);
}

// Approximate island region & ground elevation from world (x, y)
function estimateWorldEnv(px: number, py: number, isLandMask: boolean): {
  coll: number;
  pz: number;
  inBoat: boolean;
} {
  const inBoat = !isLandMask;
  if (inBoat) {
    // Determine nearest island collision context for open water
    if (px >= 600 && py < 400) return { coll: LEVEL_INDUSTRIAL, pz: 1.0, inBoat: true };
    if (px >= -250 && px < 600 && py < 350) return { coll: LEVEL_COMMERCIAL, pz: 1.0, inBoat: true };
    return { coll: LEVEL_SUBURBAN, pz: 1.0, inBoat: true };
  }

  // Portland
  if (px >= 600 && py < 400) {
    let pz = 15.0;
    // St. Mark's hill
    if (px > 1250 && py > -480 && py < 0) pz = 38.0;
    // Harwood / Hepburn Heights
    else if (py > -180) pz = 22.0;
    return { coll: LEVEL_INDUSTRIAL, pz, inBoat: false };
  }

  // Staunton Island
  if (px >= -250 && px < 600 && py < 350) {
    let pz = 24.0;
    if (px > 380) pz = 16.0; // East waterfront
    if (px < -40) pz = 18.0; // West waterfront
    return { coll: LEVEL_COMMERCIAL, pz, inBoat: false };
  }

  // Shoreside Vale & Westchester
  let pz = 22.0;
  if (py > 400 && px > -250) {
    // Westchester County / Hospital ridge
    pz = 140.0;
  } else if (py > 180 && px > -750) {
    // Cedar Grove ridge
    pz = 78.0;
  } else if (py < -320) {
    // Francis Intl Airport
    pz = 11.0;
  }
  return { coll: LEVEL_SUBURBAN, pz, inBoat: false };
}

function evalHeadRadio(
  buildings: BuildingBox[],
  px: number,
  py: number,
  pz: number,
  coll: number,
  inBoat: boolean,
): { prog: number; stat: number } {
  const dist = Math.hypot(px - HEAD_TX.x, py - HEAD_TX.y);
  const elev = clamp01((pz - 16) / 65);
  const seaFactor = inBoat ? 0.08 : 0;
  const effDist = dist * (1.06 - 0.12 * elev - 0.42 * BASELINE_TROPO - seaFactor);

  const st = { prog: 1, stat: 0 };
  if (effDist <= 620) {
    st.prog = 1;
    st.stat = 0;
  } else if (effDist <= 1150) {
    const t = (effDist - 620) / 530;
    st.prog = 1 - 0.14 * t;
    st.stat = 0.18 * t;
  } else if (effDist <= 1700) {
    const t = (effDist - 1150) / 550;
    st.prog = 0.86 - 0.24 * t;
    st.stat = 0.18 + 0.28 * t;
  } else if (effDist <= 2200) {
    const t = (effDist - 1700) / 500;
    st.prog = 0.62 - 0.32 * t;
    st.stat = 0.46 + 0.34 * t;
  } else {
    const t = clamp01((effDist - 2200) / 450);
    st.prog = 0.30 - 0.16 * t;
    st.stat = 0.80 + 0.14 * t;
  }

  if (coll === LEVEL_COMMERCIAL && !inBoat) {
    const westOfShore = clamp01((435 - px) / 95);
    const southOfNewport = clamp01((-350 - py) / 140);
    const roofRelief = 1 - clamp01((pz - 30) / 45);
    const stauntonCanyon = westOfShore * southOfNewport * roofRelief;
    if (stauntonCanyon > 0) {
      st.prog *= 1 - 0.24 * stauntonCanyon;
      st.stat = st.stat + (0.78 - st.stat) * (0.36 * stauntonCanyon);
    }
    const parkX = clamp01((px - -48) / 18) * clamp01((98 - px) / 18);
    const parkY = clamp01((py - -892) / 22) * clamp01((-475 - py) / 25);
    const parkHill = clamp01((pz - 25) / 10);
    const parkRelief = parkX * parkY * (0.4 + 0.5 * parkHill);
    if (parkRelief > 0) {
      st.prog = st.prog + (0.88 - st.prog) * (0.45 * parkRelief);
      st.stat *= 1 - 0.55 * parkRelief;
    }
    const headCampusShadow =
      clamp01((265 - px) / 25) *
      clamp01((px - 30) / 25) *
      clamp01((-215 - py) / 25) *
      clamp01((py - -425) / 25) *
      (1 - clamp01((pz - 28) / 10));
    if (headCampusShadow > 0) {
      st.prog *= 1 - 0.18 * headCampusShadow;
      st.stat = st.stat + (0.64 - st.stat) * (0.4 * headCampusShadow);
    }
  } else if (coll === LEVEL_SUBURBAN && !inBoat) {
    const valleyDepth = clamp01((38 - pz) / 30) * (1 - 0.48 * BASELINE_TROPO);
    const ridgeClimb = clamp01((pz - 42) / 46);
    st.prog *= 1 - 0.58 * valleyDepth;
    st.stat = st.stat + (0.96 - st.stat) * (0.72 * valleyDepth);
    st.prog = st.prog + (0.78 - st.prog) * (0.75 * ridgeClimb);
    st.stat *= 1 - 0.68 * ridgeClimb;
  } else if (coll === LEVEL_INDUSTRIAL && !inBoat) {
    let ptShadow = boxShadow(px, py, pz, 1052, 1071, 5, -598, -496, 14, 34, 12, 0.24);
    ptShadow = Math.max(ptShadow, boxShadow(px, py, pz, 975, 1068, 30, -690, -585, 25, 32, 14, 0.22));
    ptShadow = Math.max(ptShadow, boxShadow(px, py, pz, 1070, 1460, 60, -1120, -620, 60, 24, 14, 0.14));
    applyUrbanShadowBlend(ptShadow, 0.88, st);
  }

  applyTerrainLineOfSightShadow(HEAD_TX.x, HEAD_TX.y, HEAD_TX.z, px, py, pz, st);
  applyPortlandBuildingDiffraction(buildings, coll, inBoat, HEAD_TX.x, HEAD_TX.y, HEAD_TX.z, px, py, pz, 0.5, st);
  return st;
}

function evalRadial(
  px: number,
  py: number,
  pz: number,
  txX: number,
  txY: number,
  txZ: number,
  st: { prog: number; stat: number },
) {
  const dist = Math.hypot(px - txX, py - txY);
  if (dist <= 150) {
    st.prog = 1;
    st.stat = 0;
  } else if (dist <= 350) {
    const t = (dist - 150) / 200;
    st.prog = 1 - 0.12 * t;
    st.stat = 0.30 * t;
  } else if (dist <= 700) {
    const t = (dist - 350) / 350;
    st.prog = 0.88 - 0.22 * t;
    st.stat = 0.30 + 0.28 * t;
  } else if (dist <= 1150) {
    const t = (dist - 700) / 450;
    st.prog = 0.66 - 0.38 * t;
    st.stat = 0.58 + 0.32 * t;
  } else {
    const t = clamp01((dist - 1150) / 200);
    st.prog = 0.28 * (1 - t);
    st.stat = 0.90 + 0.10 * t;
  }
  applyTerrainLineOfSightShadow(txX, txY, txZ, px, py, pz, st);
}

function evalWlsu(
  buildings: BuildingBox[],
  px: number,
  py: number,
  pz: number,
  coll: number,
  inBoat: boolean,
): { prog: number; stat: number } {
  const st = { prog: 1, stat: 0 };
  if (coll === LEVEL_INDUSTRIAL) {
    const dist = Math.hypot(px - WLSU_TX.x, py - WLSU_TX.y);
    const elev = clamp01((pz - 5) / 65);
    const seaFactor = inBoat ? 0.10 : 0;
    const effDist = dist * (1.16 - 0.18 * elev - 0.48 * BASELINE_TROPO - seaFactor);
    if (effDist <= 150) {
      st.prog = 1;
      st.stat = 0;
    } else if (effDist <= 380) {
      const t = (effDist - 150) / 230;
      st.prog = 1 - 0.14 * t;
      st.stat = 0.32 * t;
    } else if (effDist <= 760) {
      const t = (effDist - 380) / 380;
      st.prog = 0.86 - 0.26 * t;
      st.stat = 0.32 + 0.30 * t;
    } else if (effDist <= 1220) {
      const t = (effDist - 760) / 460;
      st.prog = 0.60 - 0.38 * t;
      st.stat = 0.62 + 0.25 * t;
    } else {
      const t = clamp01((effDist - 1220) / 320);
      st.prog = 0.22 * (1 - t);
      st.stat = 0.87 + 0.13 * t;
    }
    if (!inBoat) {
      const lowClutter = clamp01((24 - pz) / 20);
      st.prog *= 1 - 0.42 * lowClutter;
      st.stat = st.stat + (0.98 - st.stat) * (0.48 * lowClutter);
    }
    applyTerrainLineOfSightShadow(WLSU_TX.x, WLSU_TX.y, WLSU_TX.z, px, py, pz, st);
    applyPortlandBuildingDiffraction(buildings, coll, inBoat, WLSU_TX.x, WLSU_TX.y, WLSU_TX.z, px, py, pz, 1, st);
    return st;
  }

  if (coll === LEVEL_COMMERCIAL) {
    evalRadial(px, py, pz, WLSU_TX.x, WLSU_TX.y, WLSU_TX.z, st);
    if (!inBoat) {
      let stShadow = boxShadow(px, py, pz, 40, 410, 55, -1580, -840, 70, 34, 16, 0.28);
      stShadow = Math.max(stShadow, boxShadow(px, py, pz, 265, 440, 45, -820, -220, 55, 28, 14, 0.16));
      applyUrbanShadowBlend(stShadow, 0.88, st);
    }
    return st;
  }

  if (coll === LEVEL_SUBURBAN) {
    const dist = Math.hypot(px - WLSU_TX.x, py - WLSU_TX.y);
    const distNorm = clamp01((dist - 620) / 1080);
    const elevNorm = inBoat ? 0.35 : clamp01((pz - 2) / 88);
    st.prog = 0.38 - 0.07 * distNorm + 0.11 * elevNorm + 0.45 * BASELINE_TROPO;
    st.stat = 0.71 + 0.06 * distNorm - 0.10 * elevNorm - 0.48 * BASELINE_TROPO;
    applyTerrainLineOfSightShadow(WLSU_TX.x, WLSU_TX.y, WLSU_TX.z, px, py, pz, st);
    return st;
  }

  evalRadial(px, py, pz, WLSU_TX.x, WLSU_TX.y, WLSU_TX.z, st);
  return st;
}

function evalWtok(
  buildings: BuildingBox[],
  px: number,
  py: number,
  pz: number,
  coll: number,
  inBoat: boolean,
): { prog: number; stat: number } {
  const dist = Math.hypot(px - WTOK_TX.x, py - WTOK_TX.y);
  const seaFactor = inBoat ? 0.08 : 0;
  const effDist = dist * (1.02 - 0.40 * BASELINE_TROPO - seaFactor);
  const st = { prog: 1, stat: 0 };
  if (effDist <= 720) {
    st.prog = 1;
    st.stat = 0;
  } else if (effDist <= 1250) {
    const t = (effDist - 720) / 530;
    st.prog = 1 - 0.14 * t;
    st.stat = 0.18 * t;
  } else if (effDist <= 1850) {
    const t = (effDist - 1250) / 600;
    st.prog = 0.86 - 0.32 * t;
    st.stat = 0.18 + 0.36 * t;
  } else if (effDist <= 2550) {
    const t = (effDist - 1850) / 700;
    st.prog = 0.54 - 0.24 * t;
    st.stat = 0.54 + 0.26 * t;
  } else {
    const t = clamp01((effDist - 2550) / 400);
    st.prog = 0.30 - 0.10 * t;
    st.stat = 0.80 + 0.08 * t;
  }

  if (coll === LEVEL_COMMERCIAL && !inBoat) {
    const southShoreShift =
      110 * clamp01((py - -1555) / 30) * clamp01((-1310 - py) / 25);
    const eastShadow = clamp01((425 + southShoreShift - px) / 85);
    const southShadow = clamp01((-265 - py) / 35);
    const elevRelief = clamp01((pz - 30) / 60);
    const buildingShadow = eastShadow * southShadow * (1 - 0.85 * elevRelief);
    st.prog *= 1 - 0.26 * buildingShadow;
    st.stat = st.stat + (0.54 - st.stat) * (0.85 * buildingShadow);
  } else if (coll === LEVEL_SUBURBAN && !inBoat) {
    const lowShadow = clamp01((22 - pz) / 18) * (1 - 0.45 * BASELINE_TROPO);
    st.prog *= 1 - 0.24 * lowShadow;
    st.stat = st.stat + (0.86 - st.stat) * (0.24 * lowShadow);
    const elevClear = clamp01((pz - 10) / 82);
    st.prog = st.prog + (0.96 - st.prog) * (0.88 * elevClear);
    st.stat *= 1 - 0.86 * elevClear;
  } else if (coll === LEVEL_INDUSTRIAL && !inBoat) {
    let wtokPt = boxShadow(px, py, pz, 1052, 1071, 5, -598, -496, 14, 34, 12, 0.16);
    wtokPt = Math.max(wtokPt, boxShadow(px, py, pz, 1070, 1460, 60, -1120, -620, 60, 24, 14, 0.12));
    applyUrbanShadowBlend(wtokPt, 0.72, st);
  }

  applyTerrainLineOfSightShadow(WTOK_TX.x, WTOK_TX.y, WTOK_TX.z, px, py, pz, st);
  applyPortlandBuildingDiffraction(buildings, coll, inBoat, WTOK_TX.x, WTOK_TX.y, WTOK_TX.z, px, py, pz, 0.5, st);
  return st;
}

function evalWpsa(
  buildings: BuildingBox[],
  px: number,
  py: number,
  pz: number,
  coll: number,
  inBoat: boolean,
): { prog: number; stat: number } {
  const dist = Math.hypot(px - WPSA_TX.x, py - WPSA_TX.y);
  const elev = clamp01((pz - 15) / 75);
  const seaFactor = inBoat ? 0.08 : 0;
  const effDist = dist * (1.10 - 0.15 * elev - 0.38 * BASELINE_TROPO - seaFactor);
  const st = { prog: 1, stat: 0 };

  if (effDist <= 1200) {
    st.prog = 1;
    st.stat = 0;
  } else if (effDist <= 1850) {
    const t = (effDist - 1200) / 650;
    st.prog = 1 - 0.14 * t;
    st.stat = 0.20 * t;
  } else if (effDist <= 2550) {
    const t = (effDist - 1850) / 700;
    st.prog = 0.86 - 0.28 * t;
    st.stat = 0.20 + 0.32 * t;
  } else if (effDist <= 3150) {
    const t = (effDist - 2550) / 600;
    st.prog = 0.58 - 0.26 * t;
    st.stat = 0.52 + 0.28 * t;
  } else {
    const t = clamp01((effDist - 3150) / 500);
    st.prog = 0.32 - 0.14 * t;
    st.stat = 0.80 + 0.12 * t;
  }

  if (!inBoat && dist > 800) {
    const farMask = clamp01((dist - 800) / 600);
    const lowClutter = clamp01((22 - pz) / 18) * farMask;
    st.prog *= 1 - 0.25 * lowClutter;
    st.stat = st.stat + (0.94 - st.stat) * (0.30 * lowClutter);
  }
  if (!inBoat) {
    const candidates = [
      boxShadow(px, py, pz, 40, 390, 60, -1550, -850, 80, 34, 16, 0.30),
      boxShadow(px, py, pz, 120, 420, 50, -800, -200, 60, 28, 14, 0.18),
      boxShadow(px, py, pz, 820, 1070, 50, -780, -360, 60, 24, 14, 0.16),
      boxShadow(px, py, pz, 1052, 1071, 5, -598, -496, 14, 34, 12, 0.20),
      boxShadow(px, py, pz, 1070, 1460, 60, -1120, -620, 60, 24, 14, 0.14),
      boxShadow(px, py, pz, 1380, 1700, 60, -460, -40, 60, 26, 16, 0.28),
      boxShadow(px, py, pz, -660, -440, 45, -90, 95, 45, 30, 16, 0.20),
      boxShadow(px, py, pz, -1240, -820, 60, -360, 80, 55, 22, 12, 0.18),
      boxShadow(px, py, pz, -1260, -920, 55, 190, 480, 55, 28, 18, 0.30),
    ];
    applyUrbanShadowBlend(Math.max(...candidates), 0.94, st);
  }
  applyTerrainLineOfSightShadow(WPSA_TX.x, WPSA_TX.y, WPSA_TX.z, px, py, pz, st);
  applyPortlandBuildingDiffraction(buildings, coll, inBoat, WPSA_TX.x, WPSA_TX.y, WPSA_TX.z, px, py, pz, 1, st);
  return st;
}

function evalObservatory(
  buildings: BuildingBox[],
  px: number,
  py: number,
  pz: number,
  coll: number,
  inBoat: boolean,
): { prog: number; stat: number } {
  const dist = Math.hypot(px - OBS_TX.x, py - OBS_TX.y);
  const elev = clamp01((pz - 15) / 75);
  const seaFactor = inBoat ? 0.08 : 0;
  const effDist = dist * (1.10 - 0.15 * elev - 0.38 * BASELINE_TROPO - seaFactor);
  const st = { prog: 1, stat: 0 };

  if (effDist <= 1050) {
    st.prog = 1;
    st.stat = 0;
  } else if (effDist <= 1650) {
    const t = (effDist - 1050) / 600;
    st.prog = 1 - 0.14 * t;
    st.stat = 0.20 * t;
  } else if (effDist <= 2250) {
    const t = (effDist - 1650) / 600;
    st.prog = 0.86 - 0.28 * t;
    st.stat = 0.20 + 0.32 * t;
  } else if (effDist <= 2850) {
    const t = (effDist - 2250) / 600;
    st.prog = 0.58 - 0.26 * t;
    st.stat = 0.52 + 0.28 * t;
  } else {
    const t = clamp01((effDist - 2850) / 500);
    st.prog = 0.32 - 0.14 * t;
    st.stat = 0.80 + 0.12 * t;
  }

  if (!inBoat && dist > 800 && pz < 22) {
    const farMask = clamp01((dist - 800) / 400);
    const lowClutter = (22 - pz) / 18;
    st.prog *= 1 - 0.25 * farMask * lowClutter;
    st.stat = st.stat + (0.94 - st.stat) * (0.30 * farMask * lowClutter);
  }
  if (!inBoat) {
    const candidates = [
      boxShadow(px, py, pz, 40, 390, 60, -1550, -850, 80, 34, 16, 0.34),
      boxShadow(px, py, pz, 120, 420, 50, -800, -200, 60, 28, 14, 0.20),
      boxShadow(px, py, pz, 820, 1070, 50, -780, -360, 60, 24, 14, 0.18),
      boxShadow(px, py, pz, 1070, 1460, 60, -1120, -620, 60, 24, 14, 0.16),
      boxShadow(px, py, pz, 1380, 1700, 60, -460, -40, 60, 26, 16, 0.36),
      boxShadow(px, py, pz, 1052, 1071, 5, -598, -496, 14, 34, 12, 0.20),
      boxShadow(px, py, pz, -660, -440, 45, -90, 95, 45, 30, 16, 0.18),
      boxShadow(px, py, pz, -1240, -820, 60, -360, 80, 55, 22, 12, 0.16),
      boxShadow(px, py, pz, -1260, -920, 55, 190, 480, 55, 28, 18, 0.28),
    ];
    applyUrbanShadowBlend(Math.max(...candidates), 0.94, st);
  }
  applyTerrainLineOfSightShadow(OBS_TX.x, OBS_TX.y, OBS_TX.z, px, py, pz, st);
  applyPortlandBuildingDiffraction(buildings, coll, inBoat, OBS_TX.x, OBS_TX.y, OBS_TX.z, px, py, pz, 1, st);
  return st;
}

// Parse kPortlandBuildings from plugins/Radio/PortlandBuildings.hpp
async function loadPortlandBuildings(): Promise<BuildingBox[]> {
  const txt = await Deno.readTextFile(join(REPO_DIR, "plugins", "Radio", "PortlandBuildings.hpp"));
  const boxes: BuildingBox[] = [];
  const re = /\{\s*([-\d.]+)f,\s*([-\d.]+)f,\s*([-\d.]+)f,\s*([-\d.]+)f,\s*([-\d.]+)f,\s*([-\d.]+)f\s*\}/g;
  for (const m of txt.matchAll(re)) {
    boxes.push({
      x1: parseFloat(m[1]),
      x2: parseFloat(m[2]),
      y1: parseFloat(m[3]),
      y2: parseFloat(m[4]),
      z1: parseFloat(m[5]),
      z2: parseFloat(m[6]),
    });
  }
  return boxes;
}

// Decode DXT1 / BGRA radar TXDs from data/models/txd.img or $GTA3/models/txd.img
function decodeRgb565(c: number): [number, number, number] {
  const r = (((c >> 11) & 0x1f) * 255) / 31;
  const g = (((c >> 5) & 0x3f) * 255) / 63;
  const b = ((c & 0x1f) * 255) / 31;
  return [Math.round(r), Math.round(g), Math.round(b)];
}

function decodeDxt1(src: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  let off = 0;
  for (let by = 0; by < height; by += 4) {
    for (let bx = 0; bx < width; bx += 4) {
      const c0 = dv.getUint16(off, true);
      const c1 = dv.getUint16(off + 2, true);
      const bits = dv.getUint32(off + 4, true);
      off += 8;
      const [r0, g0, b0] = decodeRgb565(c0);
      const [r1, g1, b1] = decodeRgb565(c1);
      const pal: [number, number, number][] = [
        [r0, g0, b0],
        [r1, g1, b1],
        c0 > c1
          ? [Math.round((2 * r0 + r1) / 3), Math.round((2 * g0 + g1) / 3), Math.round((2 * b0 + b1) / 3)]
          : [Math.round((r0 + r1) / 2), Math.round((g0 + g1) / 2), Math.round((b0 + b1) / 2)],
        c0 > c1
          ? [Math.round((r0 + 2 * r1) / 3), Math.round((g0 + 2 * g1) / 3), Math.round((b0 + 2 * b1) / 3)]
          : [0, 0, 0],
      ];
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const code = (bits >>> ((py * 4 + px) * 2)) & 0x03;
          const [r, g, b] = pal[code];
          const x = bx + px;
          const y = by + py;
          if (x < width && y < height) {
            const idx = (y * width + x) * 4;
            out[idx] = r;
            out[idx + 1] = g;
            out[idx + 2] = b;
            out[idx + 3] = 255;
          }
        }
      }
    }
  }
  return out;
}

function decodeRadarTxd(txdBuf: Uint8Array): Uint8Array | null {
  const dv = new DataView(txdBuf.buffer, txdBuf.byteOffset, txdBuf.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const sz = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      const ras = p + 12 + 12;
      const w = dv.getUint16(ras + 80, true);
      const h = dv.getUint16(ras + 82, true);
      const bpp = txdBuf[ras + 84];
      const dxt = txdBuf[ras + 87];
      const dataSz = dv.getUint32(ras + 88, true);
      const pxStart = ras + 92;
      if (w === 128 && h === 128) {
        if (dxt === 1) return decodeDxt1(txdBuf.subarray(pxStart, pxStart + dataSz), w, h);
        if (bpp === 32 && pxStart + w * h * 4 <= txdBuf.length) {
          const out = new Uint8Array(w * h * 4);
          for (let i = 0; i < w * h; i++) {
            out[i * 4] = txdBuf[pxStart + i * 4 + 2];
            out[i * 4 + 1] = txdBuf[pxStart + i * 4 + 1];
            out[i * 4 + 2] = txdBuf[pxStart + i * 4];
            out[i * 4 + 3] = txdBuf[pxStart + i * 4 + 3];
          }
          return out;
        }
      }
    }
    p += 12 + sz;
  }
  return null;
}

// Build a 512x512 radio-locator.com-styled map PNG & land mask from GTA III radar tiles
async function buildBaseMap(): Promise<{
  pngBase64: string;
  isLand: (wx: number, wy: number) => boolean;
}> {
  const MAP_W = 512;
  const MAP_H = 512;
  const fullLand = new Uint8Array(1024 * 1024); // 8*128 x 8*128
  const fullRgba = new Uint8Array(1024 * 1024 * 4);

  const dirBytes = await Deno.readFile(join(GTA3_DIR, "models", "txd.dir"));
  const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const imgFile = await Deno.open(join(GTA3_DIR, "models", "txd.img"), { read: true });
  const dec = new TextDecoder();
  const entries = new Map<string, { off: number; size: number }>();
  for (let p = 0; p + 32 <= dirBytes.length; p += 32) {
    const nm = dec.decode(dirBytes.subarray(p + 8, p + 32)).replace(/\0.*/, "").toLowerCase();
    entries.set(nm, { off: dv.getUint32(p, true) * 2048, size: dv.getUint32(p + 4, true) * 2048 });
  }

  for (let tileIdx = 0; tileIdx < 64; tileIdx++) {
    const tileName = `radar${String(tileIdx).padStart(2, "0")}.txd`;
    let rgba: Uint8Array | null = null;
    const localPath = join(REPO_DIR, "data", "models", "txd.img", tileName);
    try {
      const localBytes = await Deno.readFile(localPath);
      rgba = decodeRadarTxd(localBytes);
    } catch {
      const entry = entries.get(tileName);
      if (entry) {
        const buf = new Uint8Array(entry.size);
        await imgFile.seek(entry.off, Deno.SeekMode.Start);
        await imgFile.read(buf);
        rgba = decodeRadarTxd(buf);
      }
    }

    const row = Math.floor(tileIdx / 8);
    const col = tileIdx % 8;
    for (let py = 0; py < 128; py++) {
      for (let px = 0; px < 128; px++) {
        const gx = col * 128 + px;
        const gy = row * 128 + py;
        const dstIdx = (gy * 1024 + gx) * 4;
        if (!rgba) {
          fullRgba[dstIdx] = 184;
          fullRgba[dstIdx + 1] = 212;
          fullRgba[dstIdx + 2] = 236;
          fullRgba[dstIdx + 3] = 255;
          continue;
        }
        const srcIdx = (py * 128 + px) * 4;
        const r = rgba[srcIdx];
        const g = rgba[srcIdx + 1];
        const b = rgba[srcIdx + 2];
        const a = rgba[srcIdx + 3];

        // Detect water vs land vs roads in GTA III radar tiles
        const isWater = a < 40 || (b > r + 25 && b > g + 10 && r < 90);
        if (isWater) {
          // Radio-locator water blue (#b8d4ec)
          fullRgba[dstIdx] = 184;
          fullRgba[dstIdx + 1] = 212;
          fullRgba[dstIdx + 2] = 236;
          fullRgba[dstIdx + 3] = 255;
          fullLand[gy * 1024 + gx] = 0;
        } else {
          fullLand[gy * 1024 + gx] = 1;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const isRoad = lum < 68;
          if (isRoad) {
            // Subtle road grey (#969a92)
            fullRgba[dstIdx] = 150;
            fullRgba[dstIdx + 1] = 154;
            fullRgba[dstIdx + 2] = 146;
          } else {
            // Radio-locator land green/tan (#b8e096 for parks/hills, #ded7ba for urban)
            const isUrban = lum > 115 && lum < 175;
            if (isUrban) {
              fullRgba[dstIdx] = 218;
              fullRgba[dstIdx + 1] = 214;
              fullRgba[dstIdx + 2] = 184;
            } else {
              fullRgba[dstIdx] = 178;
              fullRgba[dstIdx + 1] = 222;
              fullRgba[dstIdx + 2] = 148;
            }
          }
          fullRgba[dstIdx + 3] = 255;
        }
      }
    }
  }
  imgFile.close();

  // Resample [-1900..2100] x [-1900..2100] into 512x512 PNG
  const outRgba = new Uint8Array(MAP_W * MAP_H * 4);
  for (let py = 0; py < MAP_H; py++) {
    const wy = WORLD_Y_MAX - ((py + 0.5) / MAP_H) * (WORLD_Y_MAX - WORLD_Y_MIN);
    const gy = Math.max(0, Math.min(1023, Math.floor(((2000 - wy) / 4000) * 1024)));
    for (let px = 0; px < MAP_W; px++) {
      const wx = WORLD_X_MIN + ((px + 0.5) / MAP_W) * (WORLD_X_MAX - WORLD_X_MIN);
      const gx = Math.max(0, Math.min(1023, Math.floor(((wx + 2000) / 4000) * 1024)));
      const s = (gy * 1024 + gx) * 4;
      const d = (py * MAP_W + px) * 4;
      outRgba[d] = fullRgba[s];
      outRgba[d + 1] = fullRgba[s + 1];
      outRgba[d + 2] = fullRgba[s + 2];
      outRgba[d + 3] = 255;
    }
  }

  const pngBytes = await encodePng(MAP_W, MAP_H, outRgba);
  const pngBase64 = encodeBase64(pngBytes);

  const isLand = (wx: number, wy: number) => {
    if (wx < -2000 || wx > 2000 || wy < -2000 || wy > 2000) return false;
    const gx = Math.max(0, Math.min(1023, Math.floor(((wx + 2000) / 4000) * 1024)));
    const gy = Math.max(0, Math.min(1023, Math.floor(((2000 - wy) / 4000) * 1024)));
    return fullLand[gy * 1024 + gx] === 1;
  };

  return { pngBase64, isLand };
}

// Minimal PNG encoder using built-in CompressionStream("deflate")
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

async function encodePng(w: number, h: number, rgba: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const rowStart = y * (1 + w * 4);
    raw[rowStart] = 0; // filter None
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), rowStart + 1);
  }
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());

  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, w, false);
  idv.setUint32(4, h, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk("IHDR", ihdr);
  const c2 = pngChunk("IDAT", compressed);
  const c3 = pngChunk("IEND", new Uint8Array(0));
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  for (const part of [sig, c1, c2, c3]) {
    out.set(part, off);
    off += part.length;
  }
  return out;
}

// Marching Squares contour extraction returning SVG path `d` string
function extractContourPath(
  grid: Float64Array,
  n: number,
  threshold: number,
): string {
  const segs: [[number, number], [number, number]][] = [];
  const interp = (v1: number, v2: number) => {
    const d = v2 - v1;
    if (Math.abs(d) < 1e-9) return 0.5;
    return Math.max(0, Math.min(1, (threshold - v1) / d));
  };
  const toSvgX = (gx: number) => (gx / (n - 1)) * SVG_W;
  const toSvgY = (gy: number) => (gy / (n - 1)) * SVG_H;

  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const tl = grid[y * n + x];
      const tr = grid[y * n + x + 1];
      const br = grid[(y + 1) * n + x + 1];
      const bl = grid[(y + 1) * n + x];

      const code =
        (tl >= threshold ? 8 : 0) |
        (tr >= threshold ? 4 : 0) |
        (br >= threshold ? 2 : 0) |
        (bl >= threshold ? 1 : 0);
      if (code === 0 || code === 15) continue;

      const top: [number, number] = [toSvgX(x + interp(tl, tr)), toSvgY(y)];
      const right: [number, number] = [toSvgX(x + 1), toSvgY(y + interp(tr, br))];
      const bottom: [number, number] = [toSvgX(x + interp(bl, br)), toSvgY(y + 1)];
      const left: [number, number] = [toSvgX(x), toSvgY(y + interp(tl, bl))];

      switch (code) {
        case 1:
        case 14:
          segs.push([left, bottom]);
          break;
        case 2:
        case 13:
          segs.push([bottom, right]);
          break;
        case 3:
        case 12:
          segs.push([left, right]);
          break;
        case 4:
        case 11:
          segs.push([top, right]);
          break;
        case 5:
          segs.push([left, top], [bottom, right]);
          break;
        case 6:
        case 9:
          segs.push([top, bottom]);
          break;
        case 7:
        case 8:
          segs.push([left, top]);
          break;
        case 10:
          segs.push([top, right], [left, bottom]);
          break;
      }
    }
  }

  // Chain segments into polylines for clean SVG paths
  const key = (p: [number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const adj = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const k0 = key(segs[i][0]);
    const k1 = key(segs[i][1]);
    if (!adj.has(k0)) adj.set(k0, []);
    if (!adj.has(k1)) adj.set(k1, []);
    adj.get(k0)!.push(i);
    adj.get(k1)!.push(i);
  }
  const used = new Uint8Array(segs.length);
  const parts: string[] = [];

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts: [number, number][] = [segs[i][0], segs[i][1]];

    // Extend forward
    while (true) {
      const k = key(pts[pts.length - 1]);
      const nextIdx = (adj.get(k) ?? []).find((idx) => !used[idx]);
      if (nextIdx === undefined) break;
      used[nextIdx] = 1;
      const [a, b] = segs[nextIdx];
      pts.push(key(a) === k ? b : a);
    }
    // Extend backward
    while (true) {
      const k = key(pts[0]);
      const prevIdx = (adj.get(k) ?? []).find((idx) => !used[idx]);
      if (prevIdx === undefined) break;
      used[prevIdx] = 1;
      const [a, b] = segs[prevIdx];
      pts.unshift(key(a) === k ? b : a);
    }

    parts.push(
      `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}` +
        pts.slice(1).map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(""),
    );
  }

  return parts.join(" ");
}

function worldToSvg(wx: number, wy: number): [number, number] {
  const sx = ((wx - WORLD_X_MIN) / (WORLD_X_MAX - WORLD_X_MIN)) * SVG_W;
  const sy = ((WORLD_Y_MAX - wy) / (WORLD_Y_MAX - WORLD_Y_MIN)) * SVG_H;
  return [sx, sy];
}

const LANDMARKS: { name: string; x: number; y: number; dx?: number; dy?: number }[] = [
  { name: "Harwood", x: 1020, y: 120 },
  { name: "St. Mark's", x: 1320, y: -220 },
  { name: "Chinatown", x: 960, y: -560 },
  { name: "Portland Docks", x: 1320, y: -860 },
  { name: "Liberty Campus", x: 200, y: -240 },
  { name: "Belleville Park", x: 40, y: -680 },
  { name: "Torrington", x: 240, y: -1280 },
  { name: "Bedford Point", x: 20, y: -1200 },
  { name: "Cedar Grove", x: -460, y: 310 },
  { name: "Observatory", x: -579, y: 547 },
  { name: "Cochrane Dam", x: -1020, y: 240 },
  { name: "Wichita Gardens", x: -560, y: -40 },
  { name: "Pike Creek", x: -1080, y: -140 },
  { name: "Francis Intl", x: -1350, y: -760 },
  { name: "Westchester", x: 320, y: 960 },
];

interface StationSpec {
  id: string;
  file: string;
  title: string;
  subtitle: string;
  tx: { x: number; y: number; z: number };
  color: string;
  evalFn: (px: number, py: number, pz: number, coll: number, inBoat: boolean) => { prog: number; stat: number };
}

function renderStationSvg(
  spec: StationSpec,
  pngBase64: string,
  localPath: string,
  distantPath: string,
  fringePath: string,
): string {
  const [txSvgX, txSvgY] = worldToSvg(spec.tx.x, spec.tx.y);

  // 1000m scale bar in SVG pixels
  const scalePx = (1000 / (WORLD_X_MAX - WORLD_X_MIN)) * SVG_W;

  const landmarksSvg = LANDMARKS.map((lm) => {
    const [lx, ly] = worldToSvg(lm.x, lm.y);
    return `
    <g transform="translate(${lx.toFixed(1)},${ly.toFixed(1)})">
      <circle r="3" fill="none" stroke="#1f2937" stroke-width="1.2"/>
      <circle r="1" fill="#1f2937"/>
      <text x="5" y="3.5" font-family="Arial, Helvetica, sans-serif" font-size="11" font-weight="600" fill="#111827" stroke="#f8fafc" stroke-width="2.5" paint-order="stroke">${lm.name}</text>
    </g>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">
  <rect width="${SVG_W}" height="${SVG_H}" fill="#b8d4ec"/>
  <image href="data:image/png;base64,${pngBase64}" x="0" y="0" width="${SVG_W}" height="${SVG_H}" image-rendering="auto"/>

  <!-- Signal Contours (radio-locator.com style) -->
  <path d="${fringePath}" fill="none" stroke="#0000cc" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="${distantPath}" fill="none" stroke="#cc00cc" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="${localPath}" fill="none" stroke="#cc0000" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>

  <!-- Landmarks -->
  ${landmarksSvg}

  <!-- Transmitter Crosshair -->
  <g transform="translate(${txSvgX.toFixed(1)},${txSvgY.toFixed(1)})">
    <line x1="-10" y1="0" x2="10" y2="0" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    <line x1="0" y1="-10" x2="0" y2="10" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    <line x1="-9" y1="0" x2="9" y2="0" stroke="#cc0000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="0" y1="-9" x2="0" y2="9" stroke="#cc0000" stroke-width="2.2" stroke-linecap="round"/>
  </g>

  <!-- Legend Box (Top Left) -->
  <g transform="translate(12,12)">
    <rect width="102" height="68" fill="#f8f5e6" fill-opacity="0.92" stroke="#333333" stroke-width="1"/>
    <line x1="8" y1="16" x2="26" y2="16" stroke="#cc0000" stroke-width="2.6"/>
    <text x="34" y="20" font-family="Georgia, serif" font-size="13" fill="#111111">local</text>
    <line x1="8" y1="36" x2="26" y2="36" stroke="#cc00cc" stroke-width="2.4"/>
    <text x="34" y="40" font-family="Georgia, serif" font-size="13" fill="#111111">distant</text>
    <line x1="8" y1="56" x2="26" y2="56" stroke="#0000cc" stroke-width="2.4"/>
    <text x="34" y="60" font-family="Georgia, serif" font-size="13" fill="#111111">fringe</text>
  </g>

  <!-- Scale Bar -->
  <g transform="translate(128,12)">
    <rect width="${(scalePx + 24).toFixed(1)}" height="28" fill="#f8f5e6" fill-opacity="0.92" stroke="#333333" stroke-width="1"/>
    <text x="${((scalePx + 24) / 2).toFixed(1)}" y="14" text-anchor="middle" font-family="Georgia, serif" font-size="12" fill="#111111">1000 m</text>
    <line x1="12" y1="21" x2="${(12 + scalePx).toFixed(1)}" y2="21" stroke="#111111" stroke-width="1.5"/>
    <line x1="12" y1="17" x2="12" y2="24" stroke="#111111" stroke-width="1.5"/>
    <line x1="${(12 + scalePx * 0.5).toFixed(1)}" y1="18" x2="${(12 + scalePx * 0.5).toFixed(1)}" y2="23" stroke="#111111" stroke-width="1"/>
    <line x1="${(12 + scalePx).toFixed(1)}" y1="17" x2="${(12 + scalePx).toFixed(1)}" y2="24" stroke="#111111" stroke-width="1.5"/>
  </g>

  <!-- Bottom Title Banner -->
  <g transform="translate(${SVG_W / 2}, ${SVG_H - 36})">
    <rect x="-210" y="-14" width="420" height="40" fill="#f8f5e6" fill-opacity="0.94" stroke="#333333" stroke-width="1"/>
    <text x="0" y="3" text-anchor="middle" font-family="Consolas, 'Courier New', monospace" font-size="16" font-weight="bold" fill="#111111">${spec.title}</text>
    <text x="0" y="20" text-anchor="middle" font-family="Georgia, serif" font-size="12" fill="#333333">${spec.subtitle}</text>
  </g>

  <rect x="0.5" y="0.5" width="${SVG_W - 1}" height="${SVG_H - 1}" fill="none" stroke="#222222" stroke-width="1.5"/>
</svg>`;
}

function renderCombinedSvg(
  pngBase64: string,
  stations: { spec: StationSpec; localPath: string; distantPath: string; fringePath: string }[],
): string {
  const scalePx = (1000 / (WORLD_X_MAX - WORLD_X_MIN)) * SVG_W;

  const layers = stations.map(({ spec, localPath, fringePath }) => {
    const [txSvgX, txSvgY] = worldToSvg(spec.tx.x, spec.tx.y);
    return `
    <g>
      <path d="${fringePath}" fill="none" stroke="${spec.color}" stroke-width="1.6" stroke-dasharray="6,4" stroke-opacity="0.75"/>
      <path d="${localPath}" fill="none" stroke="${spec.color}" stroke-width="2.6" stroke-linejoin="round"/>
      <g transform="translate(${txSvgX.toFixed(1)},${txSvgY.toFixed(1)})">
        <line x1="-8" y1="0" x2="8" y2="0" stroke="#ffffff" stroke-width="3.5"/>
        <line x1="0" y1="-8" x2="0" y2="8" stroke="#ffffff" stroke-width="3.5"/>
        <line x1="-7" y1="0" x2="7" y2="0" stroke="${spec.color}" stroke-width="2"/>
        <line x1="0" y1="-7" x2="0" y2="7" stroke="${spec.color}" stroke-width="2"/>
        <text x="9" y="-6" font-family="Arial, Helvetica, sans-serif" font-size="11" font-weight="bold" fill="${spec.color}" stroke="#ffffff" stroke-width="2.5" paint-order="stroke">${spec.id}</text>
      </g>
    </g>`;
  }).join("");

  const legendItems = stations.map((s, idx) => {
    const y = 18 + idx * 20;
    return `
    <line x1="10" y1="${y}" x2="28" y2="${y}" stroke="${s.spec.color}" stroke-width="2.6"/>
    <text x="35" y="${y + 4}" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="#111111">${s.spec.id}</text>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">
  <rect width="${SVG_W}" height="${SVG_H}" fill="#b8d4ec"/>
  <image href="data:image/png;base64,${pngBase64}" x="0" y="0" width="${SVG_W}" height="${SVG_H}" image-rendering="auto"/>

  ${layers}

  <!-- Combined Legend -->
  <g transform="translate(12,12)">
    <rect width="168" height="${28 + stations.length * 20}" fill="#f8f5e6" fill-opacity="0.93" stroke="#333333" stroke-width="1"/>
    ${legendItems}
    <text x="10" y="${20 + stations.length * 20}" font-family="Georgia, serif" font-size="11" fill="#444444">solid = local • dashed = fringe</text>
  </g>

  <!-- Scale Bar -->
  <g transform="translate(192,12)">
    <rect width="${(scalePx + 24).toFixed(1)}" height="28" fill="#f8f5e6" fill-opacity="0.92" stroke="#333333" stroke-width="1"/>
    <text x="${((scalePx + 24) / 2).toFixed(1)}" y="14" text-anchor="middle" font-family="Georgia, serif" font-size="12" fill="#111111">1000 m</text>
    <line x1="12" y1="21" x2="${(12 + scalePx).toFixed(1)}" y2="21" stroke="#111111" stroke-width="1.5"/>
    <line x1="12" y1="17" x2="12" y2="24" stroke="#111111" stroke-width="1.5"/>
    <line x1="${(12 + scalePx).toFixed(1)}" y1="17" x2="${(12 + scalePx).toFixed(1)}" y2="24" stroke="#111111" stroke-width="1.5"/>
  </g>

  <!-- Bottom Title Banner -->
  <g transform="translate(${SVG_W / 2}, ${SVG_H - 36})">
    <rect x="-220" y="-14" width="440" height="40" fill="#f8f5e6" fill-opacity="0.94" stroke="#333333" stroke-width="1"/>
    <text x="0" y="3" text-anchor="middle" font-family="Consolas, 'Courier New', monospace" font-size="16" font-weight="bold" fill="#111111">Eventide III — All Liberty City Stations</text>
    <text x="0" y="20" text-anchor="middle" font-family="Georgia, serif" font-size="12" fill="#333333">Local &amp; Fringe Coverage Contours (radio-locator.com style)</text>
  </g>

  <rect x="0.5" y="0.5" width="${SVG_W - 1}" height="${SVG_H - 1}" fill="none" stroke="#222222" stroke-width="1.5"/>
</svg>`;
}

async function main() {
  const buildings = await loadPortlandBuildings();
  const { pngBase64, isLand } = await buildBaseMap();

  const stations: StationSpec[] = [
    {
      id: "WKWS (Head Radio)",
      file: "radio_wkws_head_radio.svg",
      title: "Coverage Map for WKWS (Head Radio)",
      subtitle: "Portland (Harwood) • TX (1015.3, -48.1, 225.8m)",
      tx: HEAD_TX,
      color: "#dc2626",
      evalFn: (px, py, pz, coll, inBoat) => evalHeadRadio(buildings, px, py, pz, coll, inBoat),
    },
    {
      id: "WLSU 88.5 FM",
      file: "radio_wlsu_885.svg",
      title: "Coverage Map for WLSU 88.5 FM",
      subtitle: "Liberty Campus, Staunton • TX (179.6, -300.0, 68.0m)",
      tx: WLSU_TX,
      color: "#2563eb",
      evalFn: (px, py, pz, coll, inBoat) => evalWlsu(buildings, px, py, pz, coll, inBoat),
    },
    {
      id: "WTOK (Radio Tokyo)",
      file: "radio_wtok_tokyo.svg",
      title: "Coverage Map for WTOK (Radio Tokyo)",
      subtitle: "Chinatown, Portland • TX (1031.9, -552.4, 225.8m)",
      tx: WTOK_TX,
      color: "#9333ea",
      evalFn: (px, py, pz, coll, inBoat) => evalWtok(buildings, px, py, pz, coll, inBoat),
    },
    {
      id: "WPSA (Game Radio)",
      file: "radio_wpsa_game_radio.svg",
      title: "Coverage Map for WPSA (Game Radio)",
      subtitle: "Westchester Ridge • TX (814.4, 1141.5, 165.0m)",
      tx: WPSA_TX,
      color: "#059669",
      evalFn: (px, py, pz, coll, inBoat) => evalWpsa(buildings, px, py, pz, coll, inBoat),
    },
    {
      id: "Observatory (Vanilla)",
      file: "radio_observatory_vanilla.svg",
      title: "Coverage Map for Observatory FM",
      subtitle: "Double Clef, K-JAH, Rise, Lips, Flashback, Chatterbox, MSX • TX (-578.9, 546.7)",
      tx: OBS_TX,
      color: "#d97706",
      evalFn: (px, py, pz, coll, inBoat) => evalObservatory(buildings, px, py, pz, coll, inBoat),
    },
  ];

  // Precompute environment grid
  const envGrid: { wx: number; wy: number; pz: number; coll: number; inBoat: boolean }[] = [];
  for (let gy = 0; gy < GRID_N; gy++) {
    const wy = WORLD_Y_MAX - (gy / (GRID_N - 1)) * (WORLD_Y_MAX - WORLD_Y_MIN);
    for (let gx = 0; gx < GRID_N; gx++) {
      const wx = WORLD_X_MIN + (gx / (GRID_N - 1)) * (WORLD_X_MAX - WORLD_X_MIN);
      const env = estimateWorldEnv(wx, wy, isLand(wx, wy));
      envGrid.push({ wx, wy, ...env });
    }
  }

  const combinedData: { spec: StationSpec; localPath: string; distantPath: string; fringePath: string }[] = [];

  for (const spec of stations) {
    const scoreGrid = new Float64Array(GRID_N * GRID_N);
    for (let i = 0; i < envGrid.length; i++) {
      const e = envGrid[i];
      const { prog, stat } = spec.evalFn(e.wx, e.wy, e.pz, e.coll, e.inBoat);
      scoreGrid[i] = 0.6 * prog + 0.4 * (1 - stat);
    }

    const localPath = extractContourPath(scoreGrid, GRID_N, 0.82);
    const distantPath = extractContourPath(scoreGrid, GRID_N, 0.54);
    const fringePath = extractContourPath(scoreGrid, GRID_N, 0.26);

    const svg = renderStationSvg(spec, pngBase64, localPath, distantPath, fringePath);
    const outPath = join(TOOLS_DIR, spec.file);
    await Deno.writeTextFile(outPath, svg);
    console.log(`Wrote ${spec.file}`);
    combinedData.push({ spec, localPath, distantPath, fringePath });
  }

  const combinedSvg = renderCombinedSvg(pngBase64, combinedData);
  await Deno.writeTextFile(join(TOOLS_DIR, "radio_all_stations.svg"), combinedSvg);
  console.log("Wrote radio_all_stations.svg");
}

main();
