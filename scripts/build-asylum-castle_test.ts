import { assertEquals } from "@std/assert";
import {
  ASYLUM_CASTLE_ORIGIN,
  WESTERN_PATH_KNOTS,
  buildAsylumCastleAssets,
  generateWesternLandneTrees,
} from "./build-asylum-castle.ts";
import { validateBinaryAsset } from "./check-integrity.ts";

Deno.test("asylum castle assets pass binary validation and stay inside ±2000 grid", async () => {
  assertEquals(Math.abs(ASYLUM_CASTLE_ORIGIN[0]) < 2000, true);
  assertEquals(Math.abs(ASYLUM_CASTLE_ORIGIN[1]) < 2000, true);
  assertEquals(ASYLUM_CASTLE_ORIGIN[2] > 180, true);

  const assets = await buildAsylumCastleAssets({ writeFiles: false });
  assertEquals(assets.length, 5); // 4 DFFs + 1 COL
  for (const asset of assets) {
    assertEquals(
      validateBinaryAsset(asset.filename, asset.bytes),
      [],
      `${asset.filename} failed binary validation`,
    );
  }
});

Deno.test("western forest trees stay west of Asylum plateau and clear of path", () => {
  assertEquals(WESTERN_PATH_KNOTS[0][0] > WESTERN_PATH_KNOTS[WESTERN_PATH_KNOTS.length - 1][0], true);
  const trees = generateWesternLandneTrees(() => 189.5);
  assertEquals(trees.length >= 25, true);
  for (const t of trees) {
    assertEquals(t.x < 686.5, true, "tree must be west of Asylum plateau");
    assertEquals(t.x >= 500, true, "tree must stay in western forest corridor");
  }
});
