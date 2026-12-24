/**
 * build-nymph-peds.ts
 *
 * Generates high-detail GTA III RwFrame-rigged Nymph pedestrian models (.dff + .txd)
 * replacing PROSTITUTE and PROSTITUTE2 in data/models/gta3.img/ from vanilla
 * `prostitute.dff`/`.txd` and `prostitute2.dff`/`.txd`:
 *  - prostitute  (Woodland / Dryad): warm olive-bronze skin with faint moss tint,
 *    long auburn/chestnut hair with deep green streaks, glowing amber-emerald eyes,
 *    pointed elven ears, 3D flowing hair locks, and leaf/vine-draped forest-green,
 *    russet, and gold-leaf garments.
 *  - prostitute2 (Water / Naiad): pale cool pearl-blue skin with iridescent sheen,
 *    long damp dark-blue, seafoam, and silver-blonde hair framing the face, glowing
 *    pale cyan-silver eyes, pointed elven ears, 3D flowing hair locks, and flowing
 *    deep-teal, slate-blue, and shimmering sea-glass silk garments.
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
  setPx,
  type TubeSlice,
  upscaleBilinear,
  type Vec3,
} from "./ped-skin-utils.ts";

export const NYMPH_PEDS = ["prostitute", "prostitute2"] as const;
export type NymphKind = "dryad" | "naiad";

export function createNymphTextureRgba(
  kind: NymphKind,
  vanillaBase?: RgbaImg,
): Uint8Array {
  const W = 256;
  const H = 256;
  const img: RgbaImg = vanillaBase
    ? upscaleBilinear(vanillaBase, W, H)
    : { w: W, h: H, data: new Uint8Array(W * H * 4) };

  const isDryad = kind === "dryad";
  const skinBase: [number, number, number] = isDryad ? [178, 148, 110] : [182, 208, 226];
  const garmentBase: [number, number, number] = isDryad ? [44, 92, 52] : [32, 92, 112];
  const trimBase: [number, number, number] = isDryad ? [196, 168, 72] : [132, 214, 218];
  const hairMain: [number, number, number] = isDryad ? [118, 56, 36] : [42, 82, 116];
  const hairStreak: [number, number, number] = isDryad ? [42, 108, 58] : [178, 224, 220];

  // Helper to detect skin vs clothing in vanilla prostitute textures
  const isVanillaSkin = (r: number, g: number, b: number, l: number) =>
    r > b + 14 && l > 0.24 && (isDryad ? r > g + 6 : true);

  // 1. Top-Left [0..127, 0..127]: Bodice / vine-draped or sea-silk torso
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [100, 70, 60];
      const l = luma(r, g, b);
      const grain = 0.93 + 0.08 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
      if (isVanillaSkin(r, g, b, l) && y < 44) {
        const s = (0.48 + 0.74 * l) * grain;
        setPx(img, x, y, skinBase[0] * s, skinBase[1] * s, skinBase[2] * s);
      } else {
        const shade = (0.42 + 0.92 * Math.pow(l, 0.88)) * grain;
        const vein = Math.sin(x * 0.14 + Math.sin(y * 0.12) * 2.2) > 0.8;
        const col = vein ? trimBase : garmentBase;
        setPx(img, x, y, col[0] * shade, col[1] * shade, col[2] * shade);
      }
    }
  }
  // Vine / sea-glass choker accent
  for (let x = 42; x <= 86; x++) {
    const cy = 12 + Math.sin((x - 42) * 0.14) * 2;
    fillCircle(img, x, cy, 1.8, trimBase[0], trimBase[1], trimBase[2], 0.6, 225);
  }

  // 2. Bottom-Left [0..127, 128..255]: Skirt / legs / boots
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [90, 60, 50];
      const l = luma(r, g, b);
      if (y > 165 && y < 218 && isVanillaSkin(r, g, b, l)) {
        const s = 0.48 + 0.74 * l;
        setPx(img, x, y, skinBase[0] * s, skinBase[1] * s, skinBase[2] * s);
      } else {
        const shade = 0.4 + 0.88 * l;
        setPx(img, x, y, garmentBase[0] * shade, garmentBase[1] * shade, garmentBase[2] * shade);
      }
    }
  }

  // 3. Top-Right [128..255, 0..127]: Nymph face, streaked hair, glowing eyes
  for (let y = 0; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [150, 120, 100];
      const l = luma(r, g, b);
      const isHair = (y < 36 && l < 0.42) || (x < 178 && y < 78 && l < 0.38);
      if (isHair) {
        const streakMix = 0.5 + 0.5 * Math.sin(x * 0.45 + y * 0.15);
        const strand = 0.82 + 0.2 * Math.sin(x * 1.6 + y * 0.35);
        const hr = hairMain[0] * (1 - streakMix * 0.55) + hairStreak[0] * (streakMix * 0.55);
        const hg = hairMain[1] * (1 - streakMix * 0.55) + hairStreak[1] * (streakMix * 0.55);
        const hb = hairMain[2] * (1 - streakMix * 0.55) + hairStreak[2] * (streakMix * 0.55);
        setPx(img, x, y, hr * strand, hg * strand, hb * strand);
      } else {
        const s = 0.46 + 0.76 * Math.pow(l, 0.88);
        setPx(img, x, y, skinBase[0] * s, skinBase[1] * s, skinBase[2] * s);
      }
    }
  }

  // Dedicated hair-lock UV strip [132..172, 2..24] for 3D swept locks
  for (let y = 2; y <= 24; y++) {
    for (let x = 132; x <= 172; x++) {
      const streakMix = 0.5 + 0.5 * Math.sin(x * 0.55 + y * 0.2);
      const strand = 0.84 + 0.18 * Math.sin(x * 1.8 + Math.sin(y * 0.4) * 1.5);
      const hr = hairMain[0] * (1 - streakMix * 0.55) + hairStreak[0] * (streakMix * 0.55);
      const hg = hairMain[1] * (1 - streakMix * 0.55) + hairStreak[1] * (streakMix * 0.55);
      const hb = hairMain[2] * (1 - streakMix * 0.55) + hairStreak[2] * (streakMix * 0.55);
      setPx(img, x, y, hr * strand, hg * strand, hb * strand);
    }
  }

  // Glowing nymph eyes
  if (isDryad) {
    drawGlowingEye(img, 214, 58, [82, 212, 112], [238, 224, 92], 5.0, false);
  } else {
    drawGlowingEye(img, 220, 44, [88, 224, 242], [228, 250, 255], 5.0, false);
  }

  // 4. Bottom-Right [128..255, 128..255]: Arms, hands, vine/kelp wrist ribbons
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [140, 110, 95];
      const l = luma(r, g, b);
      if (isVanillaSkin(r, g, b, l)) {
        const s = 0.48 + 0.74 * l;
        setPx(img, x, y, skinBase[0] * s, skinBase[1] * s, skinBase[2] * s);
      } else {
        const shade = 0.42 + 0.88 * l;
        setPx(img, x, y, garmentBase[0] * shade, garmentBase[1] * shade, garmentBase[2] * shade);
      }
    }
  }

  return img.data;
}

export async function buildNymphPedDff(
  modelName: string,
  _kind: NymphKind,
  cwd = Deno.cwd(),
): Promise<Uint8Array> {
  const gta3Dir = await resolveGta3Dir(cwd);
  const vanillaDff = await readGta3ImgEntry(gta3Dir, `${modelName}.dff`);
  const { clump, partGeom } = parsePedDff(vanillaDff);

  scaleVanillaPed(clump, partGeom, 1.01, 0.94, 0.97);

  const head = partGeom.get("shead")!;
  appendPointedEarsToShead(head, {
    outward: 0.046,
    upward: 0.054,
    backward: 0.048,
    earX: 0.062,
    earY: -0.01,
    uvSample: [0.78, 0.25],
  });

  // 5 flowing 3D hair locks streaming down back & shoulders
  const locks: { base: Vec3; mid: Vec3; low: Vec3; tip: Vec3; rx: number }[] = [
    { base: [0.10, -0.085, 0.0], mid: [0.0, -0.128, 0.0], low: [-0.11, -0.145, 0.0], tip: [-0.21, -0.138, 0.0], rx: 0.028 },
    { base: [0.095, -0.08, 0.034], mid: [0.0, -0.122, 0.048], low: [-0.10, -0.136, 0.056], tip: [-0.19, -0.128, 0.062], rx: 0.023 },
    { base: [0.095, -0.08, -0.034], mid: [0.0, -0.122, -0.048], low: [-0.10, -0.136, -0.056], tip: [-0.19, -0.128, -0.062], rx: 0.023 },
    { base: [0.075, -0.06, 0.058], mid: [-0.02, -0.092, 0.078], low: [-0.11, -0.106, 0.088], tip: [-0.18, -0.098, 0.092], rx: 0.018 },
    { base: [0.075, -0.06, -0.058], mid: [-0.02, -0.092, -0.078], low: [-0.11, -0.106, -0.088], tip: [-0.18, -0.098, -0.092], rx: 0.018 },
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

export async function buildNymphPedAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await ensureDir(imgDir);
  const gta3Dir = await resolveGta3Dir(cwd);

  const specs: { model: (typeof NYMPH_PEDS)[number]; kind: NymphKind }[] = [
    { model: "prostitute", kind: "dryad" },
    { model: "prostitute2", kind: "naiad" },
  ];

  for (const { model, kind } of specs) {
    const vanillaTxd = await readGta3ImgEntry(gta3Dir, `${model}.txd`);
    const texMap = decodeTxdTextures(vanillaTxd);
    const [texName, baseTex] = [...texMap.entries()][0];

    const dff = await buildNymphPedDff(model, kind, cwd);
    const rgba = createNymphTextureRgba(kind, baseTex);
    const txd = buildRw33Txd([
      {
        name: texName,
        width: 256,
        height: 256,
        rgba,
      },
    ]);
    await Deno.writeFile(join(imgDir, `${model}.dff`), dff);
    await Deno.writeFile(join(imgDir, `${model}.txd`), txd);
  }
}

if (import.meta.main) {
  await buildNymphPedAssets(Deno.cwd());
  console.log("Built high-detail Dryad (prostitute) & Naiad (prostitute2) nymph ped models.");
}
