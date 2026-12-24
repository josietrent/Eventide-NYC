/**
 * build-goblin-peds.ts
 *
 * Generates high-detail GTA III RwFrame-rigged goblin pedestrian models (.dff + .txd)
 * for the hobo ped models (scum_man, scum_wom) in data/models/gta3.img/ from
 * vanilla `scum_man.dff`/`.txd` and `scum_wom.dff`/`.txd`:
 *  - Pale ashen grey mottled skin, small beady black eyes, wide toothy smiles, pointed ears
 *  - Short stature (~1.35m, BODY_LEN = 0.76, BODY_GIRTH = 0.86, HEAD_SCALE = 0.88)
 *  - Male goblin (scum_man): tattered dark rags
 *  - Female goblin (scum_wom): dirty/stained white apron over tattered rags
 *
 * Also reverts the 24 civilian peds back to vanilla GTA III .txd/.dff models
 * with pointed elven ears added to Shead, and adds elven ears to `jogger.dff`
 * (from vanilla `li_wom2.dff`).
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";
import {
  appendPointedEarsToShead,
  decodeTxdTextures,
  fillCircle,
  fillEllipse,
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
  upscaleBilinear,
} from "./ped-skin-utils.ts";

export const MALE_GOBLIN_PEDS = ["scum_man"] as const;

export const FEMALE_GOBLIN_PEDS = ["scum_wom"] as const;

export const REVERTED_ELVEN_EAR_PEDS = [
  "male02",
  "fatmale01",
  "p_man1",
  "ct_man1",
  "li_man1",
  "docker1",
  "worker1",
  "b_man1",
  "b_man3",
  "st_man",
  "fan_man1",
  "const1",
  "stud_man",
  "female02",
  "fatfemale01",
  "p_wom1",
  "ct_wom1",
  "li_wom1",
  "b_wom1",
  "b_wom3",
  "st_wom",
  "hos_wom",
  "shopper1",
  "stud_wom",
] as const;

export function createGoblinTextureRgba(
  isFemale: boolean,
  seed = 0x1001,
  vanillaBase?: RgbaImg,
): Uint8Array {
  const W = 256;
  const H = 256;
  const img: RgbaImg = vanillaBase
    ? upscaleBilinear(vanillaBase, W, H)
    : { w: W, h: H, data: new Uint8Array(W * H * 4) };

  const skinBase: [number, number, number] = isFemale ? [154, 158, 150] : [144, 148, 140];

  // 1. Top-Left [0..127, 0..127]: Tattered dark rags (+ dirty stained white apron for scum_wom)
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [70, 62, 54];
      const l = luma(r, g, b);
      const grime = 0.85 + 0.22 * (hashNoise(x * 0.5 + seed, y * 0.5) - 0.5);
      const shade = (0.36 + 0.9 * l) * grime;

      if (isFemale && x >= 26 && x <= 102 && y >= 28 && y <= 124) {
        // Dirty stained white apron over tattered rags with organic frayed edges
        const edgeDist = Math.min(x - 26, 102 - x, y - 28, 124 - y);
        const fray = edgeDist + (hashNoise(x * 0.4, y * 0.4) - 0.5) * 8;
        if (fray > 2.0) {
          const stain = 0.78 + 0.22 * Math.sin(x * 0.19 + y * 0.23) * hashNoise(x * 0.3, y * 0.3);
          const aShade = (0.68 + 0.42 * l) * stain;
          setPx(img, x, y, 208 * aShade, 202 * aShade, 188 * aShade);
        } else {
          setPx(img, x, y, 64 * shade, 56 * shade, 50 * shade);
        }
      } else {
        setPx(img, x, y, 64 * shade, 56 * shade, 50 * shade);
      }
    }
  }

  // 2. Bottom-Left [0..127, 128..255]: Tattered dark trousers / skirt & scuffed boots
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [58, 52, 46];
      const l = luma(r, g, b);
      const grime = 0.88 + 0.18 * (hashNoise(x * 0.6, y * 0.6) - 0.5);
      const shade = (0.4 + 0.86 * l) * grime;
      if (isFemale && x >= 26 && x <= 102 && y >= 128 && y <= 172) {
        const aShade = 0.65 + 0.38 * l;
        setPx(img, x, y, 198 * aShade, 190 * aShade, 174 * aShade);
      } else {
        setPx(img, x, y, 52 * shade, 46 * shade, 42 * shade);
      }
    }
  }

  // 3. Top-Right [128..255, 0..127]: Pale ashen-grey mottled goblin skin, beady eyes, toothy grin
  for (let y = 0; y < 128; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [120, 110, 100];
      const l = luma(r, g, b);
      const isHair = (y < 32 && l < 0.34) || (x < 170 && y < 70 && l < 0.28);
      if (isHair) {
        const strand = 0.78 + 0.24 * hashNoise(x * 1.1, y * 0.7);
        setPx(img, x, y, 48 * strand, 46 * strand, 44 * strand);
      } else {
        const mottle = 0.92 + 0.14 * (hashNoise(x * 0.7, y * 0.7) - 0.5);
        const skin = (0.4 + 0.85 * Math.pow(l, 0.92)) * mottle;
        setPx(img, x, y, skinBase[0] * skin, skinBase[1] * skin, skinBase[2] * skin);
      }
    }
  }

  // Small beady black eyes + furrowed brow
  const eyeX = isFemale ? 204 : 216;
  const eyeY = isFemale ? 48 : 46;
  fillEllipse(img, eyeX, eyeY, 8.5, 6.0, 42, 44, 40, 2.0, 180);
  fillCircle(img, eyeX, eyeY, 4.2, 12, 12, 14, 0.8, 255);
  fillCircle(img, eyeX + 1.4, eyeY - 1.4, 1.1, 240, 240, 245, 0.4, 255);

  // Wide toothy goblin grin
  for (let x = 222; x <= 255; x++) {
    const t = (x - 222) / 33;
    const my = Math.round(92 + 3 * Math.sin(t * Math.PI * 0.7));
    fillCircle(img, x, my, 3.6, 26, 16, 18, 0.7, 235);
  }
  for (let fx = 225; fx <= 253; fx += 4) {
    const t = (fx - 222) / 33;
    const my = Math.round(92 + 3 * Math.sin(t * Math.PI * 0.7));
    fillCircle(img, fx, my - 0.8, 1.35, 224, 218, 192, 0.4, 245);
    if (fx + 2 <= 254) {
      fillCircle(img, fx + 2, my + 1.6, 1.1, 212, 206, 178, 0.4, 235);
    }
  }

  // 4. Bottom-Right [128..255, 128..255]: Rag sleeves & spindly ashen goblin hands
  for (let y = 128; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const [r, g, b] = vanillaBase ? getPx(img, x, y) : [110, 100, 90];
      const l = luma(r, g, b);
      const isSkin = r > b + 10 && l > 0.24;
      if (isSkin) {
        const skin = 0.45 + 0.78 * l;
        setPx(img, x, y, skinBase[0] * skin, skinBase[1] * skin, skinBase[2] * skin);
      } else {
        const shade = 0.38 + 0.88 * l;
        setPx(img, x, y, 60 * shade, 54 * shade, 48 * shade);
      }
    }
  }

  return img.data;
}

export async function buildGoblinPedDff(
  modelNameOrKey: string,
  _isFemale = false,
  cwd = Deno.cwd(),
): Promise<Uint8Array> {
  const targetModel =
    modelNameOrKey === "goblin_female" || _isFemale ? "scum_wom" : "scum_man";
  const gta3Dir = await resolveGta3Dir(cwd);
  const vanillaDff = await readGta3ImgEntry(gta3Dir, `${targetModel}.dff`);
  const { clump, partGeom } = parsePedDff(vanillaDff);

  // Short, hunched goblin stature (~1.35m)
  scaleVanillaPed(clump, partGeom, 0.76, 0.86, 0.88);

  const head = partGeom.get("shead")!;
  appendPointedEarsToShead(head, {
    outward: 0.048,
    upward: 0.046,
    backward: 0.052,
    earX: 0.06,
    earY: -0.01,
    uvSample: [0.78, 0.25],
  });

  return finalizePedDff(clump, partGeom);
}

/**
 * Appends pointed elven ears to the `Shead` geometry of a vanilla GTA III ped DFF.
 */
export function addElvenEarsToVanillaPedDff(dff: Uint8Array): Uint8Array {
  const { clump, partGeom } = parsePedDff(dff);
  const head = partGeom.get("shead");
  if (!head) {
    throw new Error("Could not locate Shead geometry in vanilla ped DFF");
  }
  appendPointedEarsToShead(head, {
    outward: 0.042,
    upward: 0.05,
    backward: 0.044,
    earX: 0.062,
    earY: -0.012,
  });
  return finalizePedDff(clump, partGeom);
}

export async function buildGoblinPedAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  await ensureDir(imgDir);
  const gta3Dir = await resolveGta3Dir(cwd);

  for (let i = 0; i < MALE_GOBLIN_PEDS.length; i++) {
    const name = MALE_GOBLIN_PEDS[i];
    const vanillaTxd = await readGta3ImgEntry(gta3Dir, `${name}.txd`);
    const texMap = decodeTxdTextures(vanillaTxd);
    const [texName, baseTex] = [...texMap.entries()][0];
    const dff = await buildGoblinPedDff(name, false, cwd);
    const txd = buildRw33Txd([
      {
        name: texName,
        width: 256,
        height: 256,
        rgba: createGoblinTextureRgba(false, 0x1001 + i * 17, baseTex),
      },
    ]);
    await Deno.writeFile(join(imgDir, `${name}.txd`), txd);
    await Deno.writeFile(join(imgDir, `${name}.dff`), dff);
  }

  for (let i = 0; i < FEMALE_GOBLIN_PEDS.length; i++) {
    const name = FEMALE_GOBLIN_PEDS[i];
    const vanillaTxd = await readGta3ImgEntry(gta3Dir, `${name}.txd`);
    const texMap = decodeTxdTextures(vanillaTxd);
    const [texName, baseTex] = [...texMap.entries()][0];
    const dff = await buildGoblinPedDff(name, true, cwd);
    const txd = buildRw33Txd([
      {
        name: texName,
        width: 256,
        height: 256,
        rgba: createGoblinTextureRgba(true, 0x2001 + i * 23, baseTex),
      },
    ]);
    await Deno.writeFile(join(imgDir, `${name}.txd`), txd);
    await Deno.writeFile(join(imgDir, `${name}.dff`), dff);
  }

  // Revert the 24 civilian peds to vanilla TXD + vanilla DFF with elven ears
  for (const name of REVERTED_ELVEN_EAR_PEDS) {
    const vanillaDff = await readGta3ImgEntry(gta3Dir, `${name}.dff`);
    const vanillaTxd = await readGta3ImgEntry(gta3Dir, `${name}.txd`);
    await Deno.writeFile(join(imgDir, `${name}.txd`), vanillaTxd);
    await Deno.writeFile(
      join(imgDir, `${name}.dff`),
      addElvenEarsToVanillaPedDff(vanillaDff),
    );
  }

  // Add elven ears to the JOGGER ped model (extracted from vanilla li_wom2)
  const joggerDff = await readGta3ImgEntry(gta3Dir, "li_wom2.dff");
  const joggerTxd = await readGta3ImgEntry(gta3Dir, "li_wom2.txd");
  await Deno.writeFile(join(imgDir, "jogger.txd"), joggerTxd);
  await Deno.writeFile(
    join(imgDir, "jogger.dff"),
    addElvenEarsToVanillaPedDff(joggerDff),
  );
}

if (import.meta.main) {
  await buildGoblinPedAssets(Deno.cwd());
  console.log(
    `Built ${MALE_GOBLIN_PEDS.length} male & ${FEMALE_GOBLIN_PEDS.length} female hobo goblin ped models, ${REVERTED_ELVEN_EAR_PEDS.length} elven-eared civilian ped models, and jogger.`,
  );
}
