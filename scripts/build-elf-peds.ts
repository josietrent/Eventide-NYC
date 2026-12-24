/**
 * build-elf-peds.ts
 *
 * Generates a high-detail GTA III RwFrame-rigged Elvish humanoid pedestrian model
 * (male03.dff + male03.txd) in data/models/gta3.img/ from vanilla `b_man1.dff`/`.txd`:
 *  - Tall, slender elvish stature (~1.84m, BODY_LEN = 1.04, BODY_GIRTH = 0.94), no baseball cap
 *  - Sculpted pointed elvish ears + 5 flowing 3D moon-silver hair locks on `Shead`
 *  - 256x256 RGBA texture: refined pale alabaster-ivory skin, keen blue-violet eyes,
 *    moon-silver hair, regal plum-charcoal velvet coat with silver-gold trim,
 *    white linen cravat, dark tailored trousers, and polished obsidian boots
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";
import {
  appendPointedEarsToShead,
  appendSubmesh,
  buildSweptTube,
  decodeTxdTextures,
  drawGlowingEye,
  fillCircle,
  finalizePedDff,
  getPx,
  hashNoise,
  luma,
  parsePedDff,
  readGta3ImgEntry,
  resolveGta3Dir,
  type RgbaImg,
  scaleVanillaPed,
  setDffTextureName,
  setPx,
  type TubeSlice,
  upscaleBilinear,
  type Vec3,
} from "./ped-skin-utils.ts";

export const ELF_PEDS = ["male03"] as const;

const ELF_TEX_NAME = "elf_male03";

export function createElfTextureRgba(vanillaBase?: RgbaImg): Uint8Array {
  const W = 256;
  const H = 256;
  const img: RgbaImg = vanillaBase
    ? upscaleBilinear(vanillaBase, W, H)
    : { w: W, h: H, data: new Uint8Array(W * H * 4) };

  // 1. Top-Left [0..127, 0..127]: Regal plum-charcoal velvet coat + white linen cravat
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [90, 90, 100];
      const l = luma(r, g, b);
      const weave = 0.94 + 0.06 * Math.sin(x * 0.7) + 0.04 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
      const shade = (0.36 + 0.94 * Math.pow(l, 0.9)) * weave;

      // Center chest / collar cravat region (white linen + silver trim)
      const isShirtCenter = x >= 44 && x <= 84 && y >= 8 && y <= 58 && l > 0.42;
      if (isShirtCenter) {
        const cravatShade = 0.82 + 0.22 * l;
        setPx(img, x, y, 224 * cravatShade, 220 * cravatShade, 230 * cravatShade);
      } else {
        // Deep plum-charcoal velvet
        setPx(img, x, y, 78 * shade, 42 * shade, 72 * shade);
      }
    }
  }

  // Silver-gold coat lapel & hem trim + ornate buttons
  for (let y = 10; y <= 116; y++) {
    if (y <= 62) {
      const lx = Math.round(44 + (y - 10) * 0.28);
      const rx = 128 - lx;
      fillCircle(img, lx, y, 1.4, 212, 198, 152, 0.6, 210);
      fillCircle(img, rx, y, 1.4, 212, 198, 152, 0.6, 210);
    }
  }
  for (const by of [66, 80, 94, 108]) {
    fillCircle(img, 64, by, 2.2, 198, 186, 138, 0.6, 235);
    fillCircle(img, 64, by, 1.0, 240, 232, 200, 0.4, 235);
  }

  // 2. Bottom-Left [0..127, 128..255]: Dark tailored trousers & polished obsidian boots
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [60, 60, 70];
      const l = luma(r, g, b);
      const grain = 0.94 + 0.06 * (hashNoise(x * 0.5, y * 0.5) - 0.5);
      const shade = (0.42 + 0.88 * l) * grain;
      if (y > 212) {
        // Polished obsidian boots with faint silver buckle accent
        setPx(img, x, y, 30 * shade, 28 * shade, 36 * shade);
      } else {
        setPx(img, x, y, 42 * shade, 36 * shade, 50 * shade);
      }
    }
  }

  // 3. Top-Right [128..255, 0..127]: Refined pale ivory skin, moon-silver hair, keen eyes
  for (let y = 0; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [160, 140, 130];
      const l = luma(r, g, b);
      const isHair = (y < 36 && l < 0.36) || (x < 176 && y < 74 && l < 0.32);
      if (isHair) {
        const strand = 0.84 + 0.18 * Math.sin(x * 1.4 + y * 0.35) + 0.08 * (hashNoise(x, y) - 0.5);
        setPx(img, x, y, 188 * strand, 196 * strand, 212 * strand);
      } else {
        const skin = 0.48 + 0.72 * Math.pow(l, 0.88);
        setPx(img, x, y, 206 * skin, 188 * skin, 178 * skin);
      }
    }
  }

  // Dedicated moon-silver hair-lock UV strip [132..172, 2..24] for 3D swept locks
  for (let y = 2; y <= 24; y++) {
    for (let x = 132; x <= 172; x++) {
      const streak = 0.82 + 0.2 * Math.sin(x * 1.9 + Math.sin(y * 0.4) * 1.5);
      setPx(img, x, y, 196 * streak, 204 * streak, 220 * streak);
    }
  }

  // Keen blue-violet elvish eyes (mirrored face UV around x=214, y=54)
  drawGlowingEye(img, 214, 54, [82, 132, 232], [180, 218, 255], 5.2, false);
  // Refined silver-ash eyebrow
  for (let x = 198; x <= 232; x++) {
    const t = (x - 198) / 34;
    const by = 43 - 3 * Math.sin(t * Math.PI);
    fillCircle(img, x, by, 1.5, 168, 174, 188, 0.7, 210);
  }

  // 4. Bottom-Right [128..255, 128..255]: Plum-velvet sleeves, silver cuffs, pale ivory hands
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [140, 120, 110];
      const l = luma(r, g, b);
      // Skin/hands vs sleeve fabric based on vanilla warmth (R > B + 12)
      const isSkin = r > b + 12 && l > 0.22;
      if (isSkin) {
        const skin = 0.5 + 0.7 * l;
        setPx(img, x, y, 204 * skin, 186 * skin, 176 * skin);
      } else {
        const shade = 0.42 + 0.88 * l;
        setPx(img, x, y, 76 * shade, 42 * shade, 70 * shade);
      }
    }
  }
  // Silver cuff band
  for (let x = 128; x < 256; x++) {
    for (let y = 186; y <= 192; y++) {
      fillCircle(img, x, y, 0.8, 204, 194, 156, 0.4, 180);
    }
  }

  return img.data;
}

export async function buildElfPedDff(
  _modelName: string,
  cwd = Deno.cwd(),
): Promise<Uint8Array> {
  const gta3Dir = await resolveGta3Dir(cwd);
  const vanillaDff = await readGta3ImgEntry(gta3Dir, "b_man1.dff");
  const { clump, partGeom } = parsePedDff(vanillaDff);

  // Tall, slender elvish stature (~1.84m), no baseball cap
  scaleVanillaPed(clump, partGeom, 1.04, 0.94, 0.98);
  setDffTextureName(clump, ELF_TEX_NAME);

  const head = partGeom.get("shead")!;
  // Refine cheekbones & jawline slightly for slender elvish profile
  for (let i = 0; i < head.verts.length; i++) {
    const [x, y, z] = head.verts[i];
    if (x < 0.04 && y > 0.02) {
      head.verts[i] = [x, y * 1.03, z * 0.93];
    }
  }

  // Sculpted pointed elven ears
  appendPointedEarsToShead(head, {
    outward: 0.048,
    upward: 0.056,
    backward: 0.05,
    earX: 0.062,
    earY: -0.01,
    uvSample: [0.78, 0.25],
  });

  // 5 flowing 3D moon-silver hair locks streaming down back & shoulders
  const locks: { base: Vec3; mid: Vec3; low: Vec3; tip: Vec3; rx: number }[] = [
    { base: [0.11, -0.085, 0.0], mid: [0.02, -0.125, 0.0], low: [-0.08, -0.14, 0.0], tip: [-0.17, -0.135, 0.0], rx: 0.026 },
    { base: [0.10, -0.08, 0.032], mid: [0.01, -0.118, 0.044], low: [-0.09, -0.132, 0.052], tip: [-0.16, -0.126, 0.058], rx: 0.022 },
    { base: [0.10, -0.08, -0.032], mid: [0.01, -0.118, -0.044], low: [-0.09, -0.132, -0.052], tip: [-0.16, -0.126, -0.058], rx: 0.022 },
    { base: [0.08, -0.062, 0.058], mid: [-0.01, -0.092, 0.075], low: [-0.09, -0.104, 0.084], tip: [-0.15, -0.098, 0.088], rx: 0.017 },
    { base: [0.08, -0.062, -0.058], mid: [-0.01, -0.092, -0.075], low: [-0.09, -0.104, -0.084], tip: [-0.15, -0.098, -0.088], rx: 0.017 },
  ];
  for (const l of locks) {
    const slices: TubeSlice[] = [
      { p: l.base, rx: l.rx, ry: l.rx * 0.65, vUv: 0.015 },
      { p: l.mid, rx: l.rx * 0.9, ry: l.rx * 0.58, vUv: 0.038 },
      { p: l.low, rx: l.rx * 0.68, ry: l.rx * 0.45, vUv: 0.065 },
      { p: l.tip, rx: 0.003, ry: 0.003, vUv: 0.09 },
    ];
    appendSubmesh(head, buildSweptTube(slices, 6, 0.52, 0.66, true, true));
  }

  return finalizePedDff(clump, partGeom);
}

export async function buildElfPedAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await ensureDir(imgDir);

  const gta3Dir = await resolveGta3Dir(cwd);
  const vanillaTxd = await readGta3ImgEntry(gta3Dir, "b_man1.txd");
  const texMap = decodeTxdTextures(vanillaTxd);
  const baseTex = [...texMap.values()][0];

  for (const name of ELF_PEDS) {
    const dff = await buildElfPedDff(name, cwd);
    const rgba = createElfTextureRgba(baseTex);
    const txd = buildRw33Txd([
      {
        name: ELF_TEX_NAME,
        width: 256,
        height: 256,
        rgba,
      },
    ]);
    await Deno.writeFile(join(imgDir, `${name}.dff`), dff);
    await Deno.writeFile(join(imgDir, `${name}.txd`), txd);
  }
}

if (import.meta.main) {
  await buildElfPedAssets(Deno.cwd());
  console.log(`Built ${ELF_PEDS.length} high-detail elvish ped model(s) (${ELF_PEDS.join(", ")}).`);
}
