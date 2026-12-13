/**
 * build-radar.ts
 *
 * Patches GTA III's HUD minimap & MenuMapIII pause-menu radar tiles
 * (radar10, 11, 12, 13, 18, 19, 20, 21, 27) in data/models/txd.img/ so
 * Westchester County, the Hospital spur, both tunnels, and 4-lane I-287
 * appear accurately on both maps.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";
import { dec, HOSP_CENTER, lerp, type Vec3 } from "./ns/core.ts";
import type { TerrainField } from "./ns/terrain.ts";
import type { NorthRoutesPlan } from "./north-routes.ts";

const TILE_W = 128;
const TILE_H = 128;
const RADAR_TILE_INDICES = [10, 11, 12, 13, 18, 19, 20, 21, 27];

function decodeRgb565(c: number): [number, number, number] {
  const r = ((c >> 11) & 0x1f) * 255 / 31;
  const g = ((c >> 5) & 0x3f) * 255 / 63;
  const b = (c & 0x1f) * 255 / 31;
  return [Math.round(r), Math.round(g), Math.round(b)];
}

function decodeDxt1(
  src: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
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
          ? [
              Math.round((2 * r0 + r1) / 3),
              Math.round((2 * g0 + g1) / 3),
              Math.round((2 * b0 + b1) / 3),
            ]
          : [Math.round((r0 + r1) / 2), Math.round((g0 + g1) / 2), Math.round((b0 + b1) / 2)],
        c0 > c1
          ? [
              Math.round((r0 + 2 * r1) / 3),
              Math.round((g0 + 2 * g1) / 3),
              Math.round((b0 + 2 * b1) / 3),
            ]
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

function decodeVanillaRadarTxd(txdBuf: Uint8Array): Uint8Array | null {
  const dv = new DataView(txdBuf.buffer, txdBuf.byteOffset, txdBuf.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const sz = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      // TextureNative -> Struct
      const ras = p + 12 + 12;
      const dxt = dec.decode(txdBuf.subarray(ras + 84, ras + 88));
      const w = dv.getUint16(ras + 88, true);
      const h = dv.getUint16(ras + 90, true);
      const bpp = txdBuf[ras + 92];
      const dataSz = dv.getUint32(ras + 100, true);
      const pxStart = ras + 104;
      if (w === TILE_W && h === TILE_H) {
        if (dxt === "DXT1") {
          return decodeDxt1(txdBuf.subarray(pxStart, pxStart + dataSz), w, h);
        }
        if (bpp === 32 && pxStart + w * h * 4 <= txdBuf.length) {
          const out = new Uint8Array(w * h * 4);
          for (let i = 0; i < w * h; i++) {
            out[i * 4] = txdBuf[pxStart + i * 4 + 2];
            out[i * 4 + 1] = txdBuf[pxStart + i * 4 + 1];
            out[i * 4 + 2] = txdBuf[pxStart + i * 4];
            out[i * 4 + 3] = 255;
          }
          return out;
        }
      }
    }
    p += 12 + sz;
  }
  return null;
}

function distToPolyline(
  x: number,
  y: number,
  pts: readonly Vec3[],
): { dist: number; s: number } {
  let bestDistSq = Infinity;
  let bestS = 0;
  let accS = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const segLen = Math.sqrt(lenSq);
    const t =
      lenSq > 0
        ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq))
        : 0;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const dSq = (x - px) * (x - px) + (y - py) * (y - py);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestS = accS + segLen * t;
    }
    accS += segLen;
  }
  return { dist: Math.sqrt(bestDistSq), s: bestS };
}

function setPixel(
  rgba: Uint8Array,
  px: number,
  py: number,
  r: number,
  g: number,
  b: number,
) {
  if (px < 0 || px >= TILE_W || py < 0 || py >= TILE_H) return;
  const idx = (py * TILE_W + px) * 4;
  rgba[idx] = r;
  rgba[idx + 1] = g;
  rgba[idx + 2] = b;
  rgba[idx + 3] = 255;
}

export async function patchNorthRadarTiles(
  gta3Dir: string,
  repoDir: string,
  field: TerrainField,
  routes: NorthRoutesPlan,
): Promise<number> {
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "txd.dir"));
  const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const imgFile = await Deno.open(join(gta3Dir, "models", "txd.img"), {
    read: true,
  });
  const entries = new Map<string, { off: number; size: number }>();
  for (let p = 0; p + 32 <= dirBytes.length; p += 32) {
    const nm = dec
      .decode(dirBytes.subarray(p + 8, p + 32))
      .replace(/\0.*/, "")
      .toLowerCase();
    entries.set(nm, {
      off: dv.getUint32(p, true) * 2048,
      size: dv.getUint32(p + 4, true) * 2048,
    });
  }

  const outDir = join(repoDir, "data", "models", "txd.img");
  await ensureDir(outDir);

  const spurPts: Vec3[] = [
    [276.0, 1037.0, 160.0],
    [276.0, 945.0, 160.0],
  ];
  const southAppPts: Vec3[] = [
    [-280.0, 374.5, 77.5],
    [-280.28, 434.5, 87.55],
    [-310.67, 487.43, 87.52],
  ];

  let written = 0;
  for (const tileIdx of RADAR_TILE_INDICES) {
    const tileName = `radar${String(tileIdx).padStart(2, "0")}`;
    const entry = entries.get(`${tileName}.txd`);
    let rgba: Uint8Array | null = null;
    if (entry) {
      const buf = new Uint8Array(entry.size);
      await imgFile.seek(entry.off, Deno.SeekMode.Start);
      await imgFile.read(buf);
      rgba = decodeVanillaRadarTxd(buf);
    }
    if (!rgba) {
      rgba = new Uint8Array(TILE_W * TILE_H * 4);
      for (let i = 0; i < TILE_W * TILE_H; i++) {
        rgba[i * 4] = 38;
        rgba[i * 4 + 1] = 56;
        rgba[i * 4 + 2] = 74;
        rgba[i * 4 + 3] = 255;
      }
    }

    const row = Math.floor(tileIdx / 8);
    const col = tileIdx % 8;
    const xMin = -2000 + col * 500;
    const yMax = 2000 - row * 500;

    for (let py = 0; py < TILE_H; py++) {
      const wy = yMax - ((py + 0.5) / TILE_H) * 500;
      for (let px = 0; px < TILE_W; px++) {
        const wx = xMin + ((px + 0.5) / TILE_W) * 500;

        // 1. Paint Westchester / North Shoreside landmass & cliff coast
        if (wx >= -860.0 && wx <= 838.0) {
          const [yRim] = field.southRimYZ(wx);
          const yNorth = field.northEdgeY(wx);
          if (wy >= yRim - 4.0 && wy <= yNorth) {
            const gz = field.groundZ(wx, wy, false);
            const coastDist = yNorth - wy;
            if (coastDist < 12.0 || wx > 820.0) {
              setPixel(rgba, px, py, 92, 90, 82); // coastal cliff rock
            } else {
              const t = Math.max(0, Math.min(1, (gz - 40.0) / 150.0));
              setPixel(
                rgba,
                px,
                py,
                Math.round(lerp(72, 102, t)),
                Math.round(lerp(96, 128, t)),
                Math.round(lerp(56, 74, t)),
              );
            }
          }
        }

        // 2. Paint Hospital footprint (316, 958)
        if (
          wx >= HOSP_CENTER[0] - 28.0 &&
          wx <= HOSP_CENTER[0] + 28.0 &&
          wy >= HOSP_CENTER[1] - 26.0 &&
          wy <= HOSP_CENTER[1] + 26.0
        ) {
          const border =
            wx < HOSP_CENTER[0] - 24.0 ||
            wx > HOSP_CENTER[0] + 24.0 ||
            wy < HOSP_CENTER[1] - 22.0 ||
            wy > HOSP_CENTER[1] + 22.0;
          setPixel(rgba, px, py, border ? 95 : 168, border ? 95 : 170, border ? 102 : 176);
        }

        // 3. Paint Hospital spur road (276, 945..1037)
        const dSpur = distToPolyline(wx, wy, spurPts);
        if (dSpur.dist <= 9.0) {
          const edge = dSpur.dist > 6.0;
          setPixel(rgba, px, py, edge ? 122 : 44, edge ? 122 : 44, edge ? 128 : 48);
        }

        // 4. Paint 4-lane I-287 highway
        const dHwy = distToPolyline(wx, wy, routes.roadPath.pts);
        if (dHwy.dist <= 13.5) {
          const edge = dHwy.dist > 10.0;
          setPixel(rgba, px, py, edge ? 128 : 40, edge ? 128 : 40, edge ? 134 : 44);
        }

        // 5. Paint West & East Tunnels (dashed underground bore, solid open approaches)
        const dWest = distToPolyline(wx, wy, routes.westTunnelPath.pts);
        if (dWest.dist <= 9.0) {
          const isOpen = wx >= -288.0;
          const dash = Math.floor(dWest.s / 14.0) % 2 === 0;
          if (isOpen || dash) {
            const edge = dWest.dist > 6.0;
            setPixel(
              rgba,
              px,
              py,
              edge ? 112 : isOpen ? 42 : 76,
              edge ? 112 : isOpen ? 42 : 76,
              edge ? 118 : isOpen ? 46 : 84,
            );
          }
        }
        const dEast = distToPolyline(wx, wy, routes.eastTunnelPath.pts);
        if (dEast.dist <= 9.0) {
          const isOpen = wy >= 672.0;
          const dash = Math.floor(dEast.s / 14.0) % 2 === 0;
          if (isOpen || dash) {
            const edge = dEast.dist > 6.0;
            setPixel(
              rgba,
              px,
              py,
              edge ? 112 : isOpen ? 42 : 76,
              edge ? 112 : isOpen ? 42 : 76,
              edge ? 118 : isOpen ? 46 : 84,
            );
          }
        }
        const dSouth = distToPolyline(wx, wy, southAppPts);
        if (dSouth.dist <= 9.0) {
          const edge = dSouth.dist > 6.0;
          setPixel(rgba, px, py, edge ? 112 : 42, edge ? 112 : 42, edge ? 118 : 46);
        }
      }
    }

    const txdBytes = buildRw33Txd([
      { name: tileName, width: TILE_W, height: TILE_H, rgba, opaque: true },
    ]);
    await Deno.writeFile(join(outDir, `${tileName}.txd`), txdBytes);
    written++;
  }

  imgFile.close();
  return written;
}
