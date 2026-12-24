import { assertEquals } from "@std/assert";
import {
  CASTLE_SET_ANCHORS,
  buildCastleRoomAssets,
} from "./build-eventide-castle.ts";
import { validateBinaryAsset } from "./check-integrity.ts";

Deno.test("castle sets stay inside ±2000 sector grid and pass binary validation", async () => {
  const entries = Object.entries(CASTLE_SET_ANCHORS);
  assertEquals(entries.length, 5);

  for (const [name, anchor] of entries) {
    assertEquals(
      Math.abs(anchor.x) < 2000 && Math.abs(anchor.y) < 2000,
      true,
      `${name} out of ±2000 grid`,
    );
    assertEquals(anchor.z < 0, true, `${name} should be buried off-map (Z < 0)`);
  }

  const assets = await buildCastleRoomAssets({ writeFiles: false });
  assertEquals(assets.length, 7); // 5 DFFs + 1 TXD + 1 COL
  for (const asset of assets) {
    assertEquals(
      validateBinaryAsset(asset.filename, asset.bytes),
      [],
      `${asset.filename} failed binary validation`,
    );
  }
});
