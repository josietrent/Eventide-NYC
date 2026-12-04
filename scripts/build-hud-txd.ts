/**
 * build-hud-txd.ts
 *
 * Patches vanilla `$GTA3/models/hud.txd` by replacing the `radar_kenji`
 * 16x16 PAL8 sprite with Eventide III's `H` emblem (Hortic), preserving
 * the exact vanilla cyan badge / dark espresso outline / cream-yellow palette
 * and all other 37 HUD textures intact.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

const dec = new TextDecoder();

// 16x16 PAL8 index map matching vanilla radar_asuka / radar_luigi proportions:
//   '.' (0) = transparent cyan (0, 146, 195, 0)
//   '~' (1) = cyan badge fill  (0, 146, 195, 255)
//   '#' (2) = dark outline     (34, 19, 11, 255)
//   'O' (3) = cream letter     (255, 248, 172, 255)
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

const CHAR_TO_IDX: Record<string, number> = {
  ".": 0,
  "~": 1,
  "#": 2,
  O: 3,
};

function readCStr(buf: Uint8Array, off: number, maxLen = 32): string {
  let end = off;
  while (end < off + maxLen && buf[end] !== 0) end++;
  return dec.decode(buf.subarray(off, end));
}

async function resolveGta3Dir(cwd: string): Promise<string> {
  const fromEnv = Deno.env.get("GTA3");
  if (fromEnv) return fromEnv;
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
  throw new Error("GTA3 environment variable / .env entry is required to build hud.txd");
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
  if (rootType !== 0x16 || 12 + rootSize > buf.length) {
    throw new Error(`Invalid RW TexDictionary header in ${srcHudPath}`);
  }

  let patched = false;
  let pos = 12;
  const end = 12 + rootSize;
  while (pos + 12 <= end) {
    const cType = dv.getUint32(pos, true);
    const cSize = dv.getUint32(pos + 4, true);
    if (cType === 0x15) {
      const structType = dv.getUint32(pos + 12, true);
      if (structType !== 0x01) {
        throw new Error(`Unexpected child chunk 0x${structType.toString(16)} in RwTextureNative`);
      }
      const sOff = pos + 24;
      const name = readCStr(buf, sOff + 8, 32);
      if (name === "radar_kenji") {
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
            `Unexpected radar_kenji format: ${width}x${height} bpp=${bpp} fmt=0x${rasterFormat.toString(16)} size=${dataSize}`,
          );
        }

        const idxOff = sOff + 88 + 1024 + 4;
        for (let y = 0; y < 16; y++) {
          const row = H_GRID[y];
          if (row.length !== 16) {
            throw new Error(`H_GRID row ${y} length ${row.length} !== 16`);
          }
          for (let x = 0; x < 16; x++) {
            const idx = CHAR_TO_IDX[row[x]];
            if (idx === undefined) {
              throw new Error(`Unknown H_GRID glyph '${row[x]}' at (${x}, ${y})`);
            }
            buf[idxOff + y * 16 + x] = idx;
          }
        }
        patched = true;
        break;
      }
    }
    pos += 12 + cSize;
  }

  if (!patched) {
    throw new Error(`radar_kenji texture not found in ${srcHudPath}`);
  }

  await ensureDir(join(outHudPath, ".."));
  const tmpPath = `${outHudPath}.${Date.now()}.tmp`;
  await Deno.writeFile(tmpPath, buf);
  try {
    await Deno.remove(outHudPath);
  } catch {
    // Ignore if target does not exist
  }
  await Deno.rename(tmpPath, outHudPath);
  return { txdPath: outHudPath, bytes: buf.length };
}

if (import.meta.main) {
  const cwd = Deno.cwd();
  const res = await buildHudTxd(cwd);
  console.log(`Built ${res.txdPath} (${res.bytes} bytes)`);
}
