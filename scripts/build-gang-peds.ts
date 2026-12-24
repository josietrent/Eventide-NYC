/**
 * build-gang-peds.ts
 *
 * Replaces GTA III gang pedestrian models (gang01..gang04, gang06..gang12;
 * gang05 stays Reinhardt) in data/models/gta3.img/ with high-detail,
 * vanilla-derived urban-fantasy fae factions:
 *  - Leone Mafia (gang01, gang02): Black-Court Unseelie (tall, ash-pale, obsidian/charcoal coats, crimson tie, cold-iron trim, cold amber eyes)
 *  - Triads (gang03, gang04): Jade-Court Imps (lean, olive-slate skin, indigo/slate workwear, jade seams/sash, wrist wraps, emerald/gold eyes)
 *  - Diablos (gang06): Ember-Fae / Street Redcap (athletic, soot-ruddy skin, jagged ears, black leather jacket, blood-red bandana, ember-orange eyes)
 *  - Yakuza (gang07, gang08): Kitsune / Blade-Court Fae (sleek, porcelain/dusk skin, elongated fox-ears + 3D horn ridges, black/navy suit, cyan/silver lapels, ink markings)
 *  - Yardies (gang09, gang10): Bog-Sprites / Pooka Brawlers (wiry, bronze/bark skin, thick locs, wide ears, forest-green/gold/charcoal/rust layers, bone/moss accents)
 *  - Colombian Cartel (gang11, gang12): Dusk-Court Mercenaries / Spriggan Enforcers (broad, olive/grey-tan skin, cropped hair, notched ears, olive-drab/tan/slate tactical jackets & black harness, pale-amber eyes)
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
} from "./ped-skin-utils.ts";

export type GangFaction = "leone" | "triad" | "diablo" | "yakuza" | "yardie" | "cartel";

export interface GangPedSpec {
  model: string;
  faction: GangFaction;
  variant: 0 | 1;
  scale: number;
}

export const GANG_PED_SPECS: readonly GangPedSpec[] = [
  { model: "gang01", faction: "leone", variant: 0, scale: 1.04 },
  { model: "gang02", faction: "leone", variant: 1, scale: 1.04 },
  { model: "gang03", faction: "triad", variant: 0, scale: 0.96 },
  { model: "gang04", faction: "triad", variant: 1, scale: 0.96 },
  { model: "gang06", faction: "diablo", variant: 0, scale: 0.98 },
  { model: "gang07", faction: "yakuza", variant: 0, scale: 1.02 },
  { model: "gang08", faction: "yakuza", variant: 1, scale: 1.02 },
  { model: "gang09", faction: "yardie", variant: 0, scale: 0.98 },
  { model: "gang10", faction: "yardie", variant: 1, scale: 0.98 },
  { model: "gang11", faction: "cartel", variant: 0, scale: 1.04 },
  { model: "gang12", faction: "cartel", variant: 1, scale: 1.04 },
];

interface FactionPalette {
  skin: [number, number, number];
  hair: [number, number, number];
  eyeOuter: [number, number, number];
  eyeCore: [number, number, number];
  coat: [number, number, number];
  pants: [number, number, number];
  trim: [number, number, number];
  accent: [number, number, number];
  girth: number;
  headScale: number;
  earOutward: number;
  earUpward: number;
  earBackward: number;
}

function getFactionPalette(faction: GangFaction, variant: 0 | 1): FactionPalette {
  switch (faction) {
    case "leone":
      return {
        skin: variant === 0 ? [196, 192, 200] : [184, 180, 192],
        hair: variant === 0 ? [34, 34, 42] : [124, 128, 138],
        eyeOuter: [224, 152, 32],
        eyeCore: [255, 224, 118],
        coat: variant === 0 ? [34, 36, 44] : [46, 48, 56],
        pants: [24, 24, 30],
        trim: [188, 194, 206],
        accent: [158, 26, 36],
        girth: 0.96,
        headScale: 0.98,
        earOutward: 0.052,
        earUpward: 0.06,
        earBackward: 0.054,
      };
    case "triad":
      return {
        skin: variant === 0 ? [146, 158, 136] : [132, 144, 124],
        hair: [22, 26, 28],
        eyeOuter: [48, 204, 112],
        eyeCore: [212, 248, 142],
        coat: variant === 0 ? [36, 46, 68] : [44, 52, 64],
        pants: [26, 32, 46],
        trim: [44, 184, 122],
        accent: [64, 212, 144],
        girth: 0.94,
        headScale: 0.98,
        earOutward: 0.046,
        earUpward: 0.054,
        earBackward: 0.044,
      };
    case "diablo":
      return {
        skin: [164, 110, 92],
        hair: [26, 22, 24],
        eyeOuter: [248, 92, 18],
        eyeCore: [255, 206, 84],
        coat: [32, 30, 34],
        pants: [36, 38, 46],
        trim: [178, 26, 28],
        accent: [196, 34, 34],
        girth: 0.98,
        headScale: 0.99,
        earOutward: 0.046,
        earUpward: 0.044,
        earBackward: 0.05,
      };
    case "yakuza":
      return {
        skin: variant === 0 ? [214, 204, 206] : [188, 178, 188],
        hair: variant === 0 ? [22, 26, 38] : [176, 186, 204],
        eyeOuter: [56, 208, 238],
        eyeCore: [218, 248, 255],
        coat: variant === 0 ? [26, 30, 44] : [36, 38, 54],
        pants: [20, 22, 32],
        trim: [152, 218, 238],
        accent: [76, 188, 214],
        girth: 0.96,
        headScale: 0.98,
        earOutward: 0.054,
        earUpward: 0.068,
        earBackward: 0.056,
      };
    case "yardie":
      return {
        skin: variant === 0 ? [138, 98, 68] : [124, 86, 58],
        hair: [30, 34, 26],
        eyeOuter: [172, 216, 44],
        eyeCore: [242, 248, 148],
        coat: variant === 0 ? [44, 78, 48] : [132, 76, 36],
        pants: [38, 42, 36],
        trim: [204, 174, 68],
        accent: [188, 180, 148],
        girth: 0.96,
        headScale: 0.99,
        earOutward: 0.052,
        earUpward: 0.046,
        earBackward: 0.048,
      };
    case "cartel":
      return {
        skin: variant === 0 ? [154, 146, 118] : [142, 134, 108],
        hair: [36, 34, 30],
        eyeOuter: [224, 178, 58],
        eyeCore: [255, 234, 152],
        coat: variant === 0 ? [78, 86, 58] : [92, 86, 68],
        pants: [52, 54, 46],
        trim: [28, 30, 28],
        accent: [164, 152, 112],
        girth: 1.06,
        headScale: 1.0,
        earOutward: 0.046,
        earUpward: 0.048,
        earBackward: 0.044,
      };
  }
}

export function createGangTextureRgba(
  faction: GangFaction,
  variant: 0 | 1,
  vanillaBase?: RgbaImg,
): Uint8Array {
  const W = 256;
  const H = 256;
  const img: RgbaImg = vanillaBase
    ? upscaleBilinear(vanillaBase, W, H)
    : { w: W, h: H, data: new Uint8Array(W * H * 4) };
  const pal = getFactionPalette(faction, variant);

  // 1. Top-Left [0..127, 0..127]: Faction torso / coat / jacket
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      // For Diablos (gang06), sample past the vanilla "D" crown logo at x < 64, y < 60
      const sx = faction === "diablo" && x < 64 && y < 60 ? 64 + x : x;
      const [r, g, b] = vanillaBase ? getPx(img, sx, y) : [80, 80, 80];
      const l = luma(r, g, b);
      const weave = 0.93 + 0.06 * Math.sin(x * 0.75) + 0.05 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
      const shade = (0.38 + 0.92 * Math.pow(l, 0.9)) * weave;

      if (faction === "leone" || faction === "yakuza") {
        // Preserve vanilla V-neck shirt/tie (located along x=104..127 in TL, not x=50..78 where arms map)
        const isVanillaCollar = x >= 104 && y >= 14 && y <= 82 && l > 0.44;
        const isVanillaTie = x >= 119 && y >= 20 && y <= 80 && l > 0.28 && l <= 0.44;
        if (faction === "leone" && isVanillaTie) {
          setPx(img, x, y, pal.accent[0] * (0.75 + 0.4 * l), pal.accent[1], pal.accent[2]);
        } else if (isVanillaCollar) {
          const s = 0.8 + 0.24 * l;
          setPx(img, x, y, 214 * s, 216 * s, 224 * s);
        } else {
          setPx(img, x, y, pal.coat[0] * shade, pal.coat[1] * shade, pal.coat[2] * shade);
        }
      } else if (faction === "triad") {
        // Accent vanilla bright seams/emblems in jade-green without striping over arm UVs
        const isTrim = l > 0.48 || (r > 110 && g > 90 && b < 85);
        if (isTrim) {
          const s = 0.72 + 0.36 * l;
          setPx(img, x, y, pal.trim[0] * s, pal.trim[1] * s, pal.trim[2] * s);
        } else {
          setPx(img, x, y, pal.coat[0] * shade, pal.coat[1] * shade, pal.coat[2] * shade);
        }
      } else if (faction === "cartel") {
        // Darken vanilla harness/strap bands (low luma) while keeping jacket olive-drab/tan
        if (l < 0.24) {
          setPx(img, x, y, pal.trim[0] * (0.7 + l), pal.trim[1] * (0.7 + l), pal.trim[2] * (0.7 + l));
        } else {
          setPx(img, x, y, pal.coat[0] * shade, pal.coat[1] * shade, pal.coat[2] * shade);
        }
      } else {
        setPx(img, x, y, pal.coat[0] * shade, pal.coat[1] * shade, pal.coat[2] * shade);
      }
    }
  }

  // Diablo blood-red collar/bandana accent (only in upper-right collar zone, clear of arms)
  if (faction === "diablo") {
    for (let x = 88; x <= 127; x++) {
      for (let y = 4; y <= 20; y++) {
        setPx(img, x, y, pal.accent[0], pal.accent[1], pal.accent[2], 190);
      }
    }
  }

  // 2. Bottom-Left [0..127, 128..255]: Trousers & boots
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [60, 60, 60];
      const l = luma(r, g, b);
      const grain = 0.94 + 0.06 * (hashNoise(x * 0.5, y * 0.5) - 0.5);
      const shade = (0.45 + 0.88 * l) * grain;
      if (y > 218) {
        setPx(img, x, y, 24 * shade, 24 * shade, 28 * shade);
      } else {
        setPx(img, x, y, pal.pants[0] * shade, pal.pants[1] * shade, pal.pants[2] * shade);
      }
    }
  }

  // 3. Top-Right [128..255, 0..127]: Fae face, hair, glowing eyes
  for (let y = 0; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [140, 120, 110];
      const l = luma(r, g, b);
      const isBandana = faction === "diablo" && y <= Math.max(24, 88 - (x - 128) * 0.68) && r > g * 1.4;
      const isHair = !isBandana && ((y < 36 && l < 0.38) || (x < 176 && y < 74 && l < 0.32));
      if (isBandana) {
        const blotch = 0.78 + 0.22 * Math.sin(x * 0.16 + y * 0.14);
        setPx(img, x, y, pal.accent[0] * blotch, pal.accent[1] * blotch, pal.accent[2] * blotch);
      } else if (isHair) {
        const strand = 0.85 + 0.16 * Math.sin(x * 1.5 + y * 0.3);
        setPx(img, x, y, pal.hair[0] * strand, pal.hair[1] * strand, pal.hair[2] * strand);
      } else {
        const skin = 0.44 + 0.78 * Math.pow(l, 0.9);
        setPx(img, x, y, pal.skin[0] * skin, pal.skin[1] * skin, pal.skin[2] * skin);
      }
    }
  }

  // Glowing faction eyes
  drawGlowingEye(img, 214, 54, pal.eyeOuter, pal.eyeCore, 5.2, faction === "yakuza" || faction === "diablo");

  // Yakuza arcane ink markings on cheek/neck
  if (faction === "yakuza") {
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      fillCircle(img, 186 + t * 14, 72 + Math.sin(t * 6) * 3, 1.1, pal.accent[0], pal.accent[1], pal.accent[2], 0.5, 210);
    }
  }

  // 4. Bottom-Right [128..255, 128..255]: Sleeves, wrist wraps, fae hands
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [120, 100, 90];
      const l = luma(r, g, b);
      const isSkin = r > b + 10 && l > 0.24;
      if (isSkin) {
        const skin = 0.46 + 0.74 * l;
        setPx(img, x, y, pal.skin[0] * skin, pal.skin[1] * skin, pal.skin[2] * skin);
      } else {
        const shade = 0.42 + 0.88 * l;
        setPx(img, x, y, pal.coat[0] * shade, pal.coat[1] * shade, pal.coat[2] * shade);
      }
    }
  }
  if (faction === "triad" || faction === "yardie") {
    for (let x = 128; x < 256; x++) {
      for (let y = 184; y <= 194; y++) {
        setPx(img, x, y, pal.trim[0], pal.trim[1], pal.trim[2], 195);
      }
    }
  }

  return img.data;
}

export async function buildGangPedDff(
  spec: GangPedSpec,
  cwd = Deno.cwd(),
): Promise<Uint8Array> {
  const gta3Dir = await resolveGta3Dir(cwd);
  const vanillaDff = await readGta3ImgEntry(gta3Dir, `${spec.model}.dff`);
  const { clump, partGeom } = parsePedDff(vanillaDff);
  const pal = getFactionPalette(spec.faction, spec.variant);

  scaleVanillaPed(clump, partGeom, spec.scale, pal.girth, pal.headScale);

  const head = partGeom.get("shead")!;
  appendPointedEarsToShead(head, {
    outward: pal.earOutward,
    upward: pal.earUpward,
    backward: pal.earBackward,
    earX: 0.062,
    earY: -0.01,
    uvSample: [0.78, 0.25],
  });

  // Yakuza Kitsune: twin sculpted 3D horn ridges sweeping back from brow
  if (spec.faction === "yakuza") {
    for (const side of [-1, 1]) {
      const slices: TubeSlice[] = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        slices.push({
          p: [
            0.115 + 0.055 * t,
            0.05 - 0.03 * t,
            side * (0.034 + 0.022 * t),
          ],
          rx: 0.012 * (1 - t * 0.85),
          vUv: 0.05 + t * 0.08,
        });
      }
      appendSubmesh(head, buildSweptTube(slices, 6, 0.54, 0.64, true, true));
    }
  }

  return finalizePedDff(clump, partGeom);
}

export async function buildGangPedAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await ensureDir(imgDir);
  const gta3Dir = await resolveGta3Dir(cwd);

  for (const spec of GANG_PED_SPECS) {
    const vanillaTxd = await readGta3ImgEntry(gta3Dir, `${spec.model}.txd`);
    const texMap = decodeTxdTextures(vanillaTxd);
    const [texName, baseTex] = [...texMap.entries()][0];

    const dff = await buildGangPedDff(spec, cwd);
    const rgba = createGangTextureRgba(spec.faction, spec.variant, baseTex);
    const txd = buildRw33Txd([
      {
        name: texName,
        width: 256,
        height: 256,
        rgba,
      },
    ]);
    await Deno.writeFile(join(imgDir, `${spec.model}.dff`), dff);
    await Deno.writeFile(join(imgDir, `${spec.model}.txd`), txd);
  }
}

if (import.meta.main) {
  await buildGangPedAssets(Deno.cwd());
  console.log(`Built ${GANG_PED_SPECS.length} high-detail fae gang ped models.`);
}
