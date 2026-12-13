/**
 * build-seasons-txd.ts
 *
 * Generates 4 distinct 64x64 autumn leaf textures (maple, birch, oak, russet)
 * and 1 soft 32x32 winter snowflake texture, and packs them into
 * plugins/SeasonalWeather/eventide_seasons.txd (RenderWare 3.3, 32-bit BGRA).
 */

import { buildRw33Txd } from "./build-menu-txd.ts";
import { dirname, fromFileUrl, join } from "jsr:@std/path@1";

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

interface LeafPalette {
  name: string;
  baseR: number;
  baseG: number;
  baseB: number;
  tipR: number;
  tipG: number;
  tipB: number;
  veinR: number;
  veinG: number;
  veinB: number;
  lobes: number; // 1 = ovate/birch, 3 = maple-like, 5 = oak/sycamore
  angleRad: number;
}

function renderLeafTexture(pal: LeafPalette): Uint8Array {
  const W = 64;
  const H = 64;
  const rgba = new Uint8Array(W * H * 4);
  const cosA = Math.cos(pal.angleRad);
  const sinA = Math.sin(pal.angleRad);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Normalized coords centered at (32, 32)
      const nx = (x + 0.5 - 32) / 26;
      const ny = (y + 0.5 - 32) / 26;

      // Rotate slightly for natural orientation variety
      const rx = nx * cosA - ny * sinA;
      const ry = nx * sinA + ny * cosA;

      // Stem extending downward (ry > 0.55)
      const inStemY = ry > 0.45 && ry < 0.92;
      const stemDist = inStemY ? Math.abs(rx) - 0.045 : 99;

      // Leaf body: centered around ry in [-0.82, 0.55]
      const ly = (ry + 0.14) / 0.7; // -1 (tip) .. +1 (base)
      const r = Math.hypot(rx, ly);
      const theta = Math.atan2(rx, -ly); // 0 at top tip

      let maxR = 0.72;
      if (pal.lobes === 1) {
        // Pointed birch/elm leaf
        const profile = Math.pow(Math.max(0, Math.cos(theta * 0.5)), 0.75);
        const serration = 0.04 * Math.sin(theta * 14);
        maxR = 0.18 + 0.66 * profile + serration;
      } else if (pal.lobes === 3) {
        // 3-lobed maple-style silhouette
        const mainLobe = 0.52 + 0.34 * Math.cos(theta * 3);
        const serration = 0.035 * Math.sin(theta * 15);
        maxR = (Math.abs(theta) < 2.35 ? mainLobe : 0.18) + serration;
      } else {
        // 5-lobed oak/maple silhouette
        const mainLobe = 0.54 + 0.28 * Math.cos(theta * 5);
        const serration = 0.025 * Math.sin(theta * 15);
        maxR = (Math.abs(theta) < 2.45 ? mainLobe : 0.16) + serration;
      }

      const bodyDist = r - maxR;
      const dist = Math.min(bodyDist, stemDist);
      const alpha = smoothstep(0.06, -0.04, dist);

      if (alpha > 0.01) {
        const edgeT = clamp01((r / Math.max(0.1, maxR)) * 0.9);
        let cr = pal.baseR * (1 - edgeT) + pal.tipR * edgeT;
        let cg = pal.baseG * (1 - edgeT) + pal.tipG * edgeT;
        let cb = pal.baseB * (1 - edgeT) + pal.tipB * edgeT;

        // Subtle central & lateral veins
        const midVein = smoothstep(0.038, 0.01, Math.abs(rx)) * (ry < 0.55 ? 1 : 0);
        const latVein =
          smoothstep(0.032, 0.008, Math.abs((ry + 0.35 - Math.abs(rx) * 0.75) % 0.28 - 0.14)) *
          (Math.abs(rx) > 0.04 && r < maxR * 0.85 ? 0.55 : 0);
        const veinMix = Math.max(midVein * 0.7, latVein * 0.45);
        cr = cr * (1 - veinMix) + pal.veinR * veinMix;
        cg = cg * (1 - veinMix) + pal.veinG * veinMix;
        cb = cb * (1 - veinMix) + pal.veinB * veinMix;

        // Subtle organic mottling
        const mottle = Math.sin(rx * 13 + ry * 9) * 0.07;
        cr = Math.max(0, Math.min(255, Math.round(cr * (1 + mottle))));
        cg = Math.max(0, Math.min(255, Math.round(cg * (1 + mottle))));
        cb = Math.max(0, Math.min(255, Math.round(cb * (1 + mottle))));

        const idx = (y * W + x) * 4;
        rgba[idx + 0] = cr;
        rgba[idx + 1] = cg;
        rgba[idx + 2] = cb;
        rgba[idx + 3] = Math.round(alpha * 255);
      }
    }
  }

  return rgba;
}

function renderSnowflakeTexture(): Uint8Array {
  const W = 32;
  const H = 32;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = (x + 0.5 - 16) / 14;
      const ny = (y + 0.5 - 16) / 14;
      const d = Math.hypot(nx, ny);
      const glow = smoothstep(1.0, 0.1, d);
      const core = smoothstep(0.45, 0.05, d);
      const alpha = Math.min(1, glow * 0.75 + core * 0.25);
      const idx = (y * W + x) * 4;
      rgba[idx + 0] = 242;
      rgba[idx + 1] = 247;
      rgba[idx + 2] = 255;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return rgba;
}

export async function buildSeasonsTxd(outPath: string) {
  const palettes: LeafPalette[] = [
    {
      name: "leaf_orange",
      baseR: 224,
      baseG: 108,
      baseB: 26,
      tipR: 184,
      tipG: 54,
      tipB: 16,
      veinR: 132,
      veinG: 48,
      veinB: 14,
      lobes: 3,
      angleRad: -0.25,
    },
    {
      name: "leaf_gold",
      baseR: 232,
      baseG: 178,
      baseB: 38,
      tipR: 196,
      tipG: 118,
      tipB: 22,
      veinR: 145,
      veinG: 94,
      veinB: 18,
      lobes: 1,
      angleRad: 0.35,
    },
    {
      name: "leaf_crimson",
      baseR: 188,
      baseG: 42,
      baseB: 24,
      tipR: 128,
      tipG: 22,
      tipB: 18,
      veinR: 96,
      veinG: 24,
      veinB: 16,
      lobes: 5,
      angleRad: 0.12,
    },
    {
      name: "leaf_russet",
      baseR: 168,
      baseG: 92,
      baseB: 38,
      tipR: 116,
      tipG: 56,
      tipB: 24,
      veinR: 82,
      veinG: 42,
      veinB: 18,
      lobes: 5,
      angleRad: -0.45,
    },
  ];

  const textures = palettes.map((pal) => ({
    name: pal.name,
    width: 64,
    height: 64,
    rgba: renderLeafTexture(pal),
  }));

  textures.push({
    name: "snow_flake",
    width: 32,
    height: 32,
    rgba: renderSnowflakeTexture(),
  });

  const txdBytes = buildRw33Txd(textures);
  const tmpPath = `${outPath}.${Date.now()}.tmp`;
  await Deno.writeFile(tmpPath, txdBytes);
  try {
    await Deno.remove(outPath);
  } catch {
    // ignore if missing
  }
  await Deno.rename(tmpPath, outPath);
}

if (import.meta.main) {
  const here = dirname(fromFileUrl(import.meta.url));
  const out = join(here, "..", "plugins", "SeasonalWeather", "eventide_seasons.txd");
  await Deno.mkdir(dirname(out), { recursive: true });
  await buildSeasonsTxd(out);
  console.log(`Built ${out}`);
}
