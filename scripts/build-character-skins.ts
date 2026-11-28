/**
 * build-character-skins.ts
 *
 * Generates custom DFF meshes (ear/horn/tail/pitchfork geometry sculpting +
 * non-overlapping UV maps) and 256x256 RGBA PNG source textures for:
 *   1. Toni   (`player.dff` / `data/models/src/player/{toni128,toni256}.png`)
 *   2. Zoey   (`maria.dff`  / `data/models/src/maria/{maria128,maria}.png`)
 *   3. Asuka  (`asuka.dff`  / `data/models/src/asuka/{asuka128,asuka256}.png`)
 *   4. Hortic (`ray.dff`    / `data/models/src/ray/{ray128,ray256}.png`)
 *
 * Reads vanilla base assets from `$GTA3/models/gta3.img` (via `.env`).
 * `deno task build` Step 20 automatically compiles `data/models/src/<name>/*.png`
 * into `data/models/gta3.img/<name>.txd` and packages everything into Drag-N-Drop.zip.
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba } from "./build-menu-txd.ts";
import { buildHorticSkin } from "./build-hortic-skin.ts";

const dec = new TextDecoder();
const enc = new TextEncoder();

interface RwChunk {
  type: number;
  version: number;
  data: Uint8Array;
  children?: RwChunk[];
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const CONTAINER_TYPES = new Set([
  0x10, 0x0e, 0x1a, 0x0f, 0x08, 0x07, 0x06, 0x14, 0x03,
]);

function parseRwChunk(
  buf: Uint8Array,
  offset = 0,
): { chunk: RwChunk; next: number } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const type = dv.getUint32(offset, true);
  const size = dv.getUint32(offset + 4, true);
  const version = dv.getUint32(offset + 8, true);
  const start = offset + 12;
  const end = start + size;
  if (end > buf.length) {
    throw new Error(
      `Chunk 0x${type.toString(16)} overflows buffer at ${offset}`,
    );
  }
  const raw = buf.subarray(start, end);
  if (CONTAINER_TYPES.has(type)) {
    const children: RwChunk[] = [];
    let p = start;
    while (p + 12 <= end) {
      const sub = parseRwChunk(buf, p);
      children.push(sub.chunk);
      p = sub.next;
    }
    if (p === end) {
      return { chunk: { type, version, data: raw, children }, next: end };
    }
  }
  return { chunk: { type, version, data: new Uint8Array(raw) }, next: end };
}

function serializeRwChunk(chunk: RwChunk): Uint8Array {
  const payload = chunk.children
    ? concat(chunk.children.map((c) => serializeRwChunk(c)))
    : chunk.data;
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, chunk.type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, chunk.version >>> 0, true);
  return concat([hdr, payload]);
}

async function readGta3ImgEntry(
  gta3Dir: string,
  entryName: string,
): Promise<Uint8Array> {
  const dirBytes = await Deno.readFile(join(gta3Dir, "models", "gta3.dir"));
  const dirDv = new DataView(dirBytes.buffer);
  const target = entryName.toLowerCase();
  for (let i = 0; i < dirBytes.length; i += 32) {
    const rawName = dirBytes.subarray(i + 8, i + 32);
    const z = rawName.indexOf(0);
    const name = dec
      .decode(z >= 0 ? rawName.subarray(0, z) : rawName)
      .toLowerCase();
    if (name === target) {
      const off = dirDv.getUint32(i, true) * 2048;
      const size = dirDv.getUint32(i + 4, true) * 2048;
      const imgFile = await Deno.open(join(gta3Dir, "models", "gta3.img"), {
        read: true,
      });
      const buf = new Uint8Array(size);
      await imgFile.seek(off, Deno.SeekMode.Start);
      let readTotal = 0;
      while (readTotal < size) {
        const n = await imgFile.read(buf.subarray(readTotal));
        if (n === null) break;
        readTotal += n;
      }
      imgFile.close();
      return buf;
    }
  }
  throw new Error(`Missing ${entryName} in gta3.dir`);
}

interface RgbaImg {
  w: number;
  h: number;
  data: Uint8Array;
}

function decodeTxdTextures(txdBuf: Uint8Array): Map<string, RgbaImg> {
  const out = new Map<string, RgbaImg>();
  const dv = new DataView(txdBuf.buffer, txdBuf.byteOffset, txdBuf.byteLength);
  let p = 12;
  const end = 12 + dv.getUint32(4, true);
  while (p + 12 <= end) {
    const t = dv.getUint32(p, true);
    const s = dv.getUint32(p + 4, true);
    if (t === 0x15) {
      const sp = p + 24;
      const nameRaw = txdBuf.subarray(sp + 8, sp + 40);
      const z = nameRaw.indexOf(0);
      const name = dec
        .decode(z >= 0 ? nameRaw.subarray(0, z) : nameRaw)
        .toLowerCase();
      const fmt = dv.getUint32(sp + 72, true);
      const hasAlpha = dv.getUint32(sp + 76, true);
      const w = dv.getUint16(sp + 80, true);
      const h = dv.getUint16(sp + 82, true);
      const bpp = txdBuf[sp + 84];
      let q = sp + 88;
      const rgba = new Uint8Array(w * h * 4);
      if (fmt & 0x2000) {
        const pal = txdBuf.subarray(q, q + 1024);
        q += 1024 + 4;
        for (let i = 0; i < w * h; i++) {
          const pi = txdBuf[q + i] * 4;
          rgba[i * 4] = pal[pi];
          rgba[i * 4 + 1] = pal[pi + 1];
          rgba[i * 4 + 2] = pal[pi + 2];
          rgba[i * 4 + 3] = 255;
        }
      } else if (bpp === 32) {
        q += 4;
        for (let i = 0; i < w * h; i++) {
          rgba[i * 4] = txdBuf[q + i * 4 + 2];
          rgba[i * 4 + 1] = txdBuf[q + i * 4 + 1];
          rgba[i * 4 + 2] = txdBuf[q + i * 4];
          rgba[i * 4 + 3] = hasAlpha ? txdBuf[q + i * 4 + 3] : 255;
        }
      }
      out.set(name, { w, h, data: rgba });
    }
    p += 12 + s;
  }
  return out;
}

function upscaleBilinear(src: RgbaImg, dstW: number, dstH: number): RgbaImg {
  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const gy = ((y + 0.5) * src.h) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(src.h - 1, Math.floor(gy)));
    const y1 = Math.max(0, Math.min(src.h - 1, y0 + 1));
    const fy = Math.max(0, gy - y0);
    for (let x = 0; x < dstW; x++) {
      const gx = ((x + 0.5) * src.w) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(src.w - 1, Math.floor(gx)));
      const x1 = Math.max(0, Math.min(src.w - 1, x0 + 1));
      const fx = Math.max(0, gx - x0);
      for (let c = 0; c < 4; c++) {
        const c00 = src.data[(y0 * src.w + x0) * 4 + c];
        const c10 = src.data[(y0 * src.w + x1) * 4 + c];
        const c01 = src.data[(y1 * src.w + x0) * 4 + c];
        const c11 = src.data[(y1 * src.w + x1) * 4 + c];
        const top = c00 + (c10 - c00) * fx;
        const bot = c01 + (c11 - c01) * fx;
        out[(y * dstW + x) * 4 + c] = Math.round(top + (bot - top) * fy);
      }
    }
  }
  return { w: dstW, h: dstH, data: out };
}

function makeImg(w: number, h: number): RgbaImg {
  return { w, h, data: new Uint8Array(w * h * 4) };
}

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function setPx(
  img: RgbaImg,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const p = (y * img.w + x) * 4;
  if (a >= 255) {
    img.data[p] = clamp255(r);
    img.data[p + 1] = clamp255(g);
    img.data[p + 2] = clamp255(b);
    img.data[p + 3] = 255;
  } else if (a > 0) {
    const f = a / 255;
    img.data[p] = clamp255(img.data[p] * (1 - f) + r * f);
    img.data[p + 1] = clamp255(img.data[p + 1] * (1 - f) + g * f);
    img.data[p + 2] = clamp255(img.data[p + 2] * (1 - f) + b * f);
    img.data[p + 3] = 255;
  }
}

function getPx(img: RgbaImg, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(img.w - 1, x));
  const cy = Math.max(0, Math.min(img.h - 1, y));
  const p = (cy * img.w + cx) * 4;
  return [img.data[p], img.data[p + 1], img.data[p + 2]];
}

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function fillRect(
  img: RgbaImg,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      setPx(img, x, y, r, g, b, a);
    }
  }
}

function fillCircle(
  img: RgbaImg,
  cx: number,
  cy: number,
  rad: number,
  r: number,
  g: number,
  b: number,
  soft = 0.8,
) {
  const r0 = Math.floor(cx - rad - 2);
  const r1 = Math.ceil(cx + rad + 2);
  const c0 = Math.floor(cy - rad - 2);
  const c1 = Math.ceil(cy + rad + 2);
  for (let y = c0; y <= c1; y++) {
    for (let x = r0; x <= r1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rad - soft) {
        setPx(img, x, y, r, g, b, 255);
      } else if (d < rad + soft) {
        const alpha = 255 * (1 - (d - (rad - soft)) / (2 * soft));
        setPx(img, x, y, r, g, b, alpha);
      }
    }
  }
}

function paintEyeball(
  head: RgbaImg,
  cx: number,
  cy: number,
  irisRGB: [number, number, number],
  outerRGB: [number, number, number],
  pupilRadius: number,
) {
  fillCircle(head, cx, cy, 24, 175, 138, 118, 4.0);
  fillCircle(head, cx, cy, 20, 244, 242, 238, 1.4);
  fillCircle(head, cx, cy, 13.5, outerRGB[0], outerRGB[1], outerRGB[2], 1.2);
  for (let y = cy - 13; y <= cy + 13; y++) {
    for (let x = cx - 13; x <= cx + 13; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= 11.5 && d >= pupilRadius * 0.8) {
        const angle = Math.atan2(y - cy, x - cx);
        const ray = 0.88 + 0.16 * Math.sin(angle * 16 + d * 0.5);
        const shade = 1.0 - 0.18 * (d / 11.5);
        setPx(
          head,
          x,
          y,
          irisRGB[0] * ray * shade,
          irisRGB[1] * ray * shade,
          irisRGB[2] * ray * shade,
          255,
        );
      }
    }
  }
  fillCircle(head, cx, cy, pupilRadius, 12, 12, 16, 0.8);
  fillCircle(head, cx + 4.5, cy - 4.0, 2.6, 255, 255, 255, 0.7);
}

/** Smoothly recolors hair, adjusts face tone, paints eyes/brows/lips/makeup/earrings on a 256x256 head texture. */
function buildHead256(
  vanilla128: RgbaImg,
  opts: {
    skinShift: (r: number, g: number, b: number) => [number, number, number];
    hairColor: (l: number, x: number, y: number) => [number, number, number];
    hairBBox: { xMax: number; yMax: number };
    iris: [number, number, number];
    irisRing: [number, number, number];
    pupilRadius: number;
    lipMode: "black" | "rose" | "burgundy";
    smokyEye: "heavy" | "asuka" | "natural";
    earring: {
      cx: number;
      cy: number;
      outer: [number, number, number];
      gem: [number, number, number];
      drop?: boolean;
    };
    preserveEarSkin: boolean;
  },
): RgbaImg {
  const img = upscaleBilinear(vanilla128, 256, 256);

  // 1. Transform hair, brows, lips, & base skin across 256x256
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(img, x, y);
      const l = luma(r, g, b);
      // Eyeball bottom-left [0..68, 188..256] is painted cleanly below
      if (x < 68 && y > 188) continue;

      // Anatomical ear ellipse protection (excludes ear from dark hair paint while keeping 3D creases intact)
      const inEarEllipse = Math.hypot((x - 76) / 18, (y - 123) / 23) < 1.0;
      if (opts.preserveEarSkin && inEarEllipse) {
        const [sr, sg, sb] = opts.skinShift(r, g, b);
        setPx(img, x, y, sr, sg, sb);
        continue;
      }

      // Full hair coverage: crown/bangs [0..hairBBox] + nape/bun behind ear [0..56, 110..186] + top scalp strip
      const inStrictHairCore =
        ((x < 116 && y < 104) || (x < 56 && y < 186)) && !inEarEllipse;
      const inSoftHairBorder =
        ((x < opts.hairBBox.xMax && y < opts.hairBBox.yMax) ||
          (y < 24 && x < 235)) &&
        !inEarEllipse;

      if (inStrictHairCore || (inSoftHairBorder && l < 0.3)) {
        const hl = Math.min(1, l / 0.34);
        const [hr, hg, hb] = opts.hairColor(hl, x, y);
        const blend = inStrictHairCore
          ? Math.max(0, Math.min(1, (0.56 - l) / 0.18))
          : Math.max(0, Math.min(1, (0.3 - l) / 0.14));
        const [sr, sg, sb] = opts.skinShift(r, g, b);
        setPx(
          img,
          x,
          y,
          sr * (1 - blend) + hr * blend,
          sg * (1 - blend) + hg * blend,
          sb * (1 - blend) + hb * blend,
        );
        continue;
      }

      // Eyebrow region (x=140..235, y=42..82)
      if (x >= 140 && x <= 235 && y >= 42 && y <= 82 && l < 0.34) {
        const hl = Math.min(1, l / 0.32);
        const [hr, hg, hb] = opts.hairColor(hl * 0.65, x, y);
        const [sr, sg, sb] = opts.skinShift(r, g, b);
        const blend = Math.max(0, Math.min(1, (0.34 - l) / 0.16));
        setPx(
          img,
          x,
          y,
          sr * (1 - blend) + hr * blend,
          sg * (1 - blend) + hg * blend,
          sb * (1 - blend) + hb * blend,
        );
        continue;
      }

      // Smooth lip detection: skin r/g is ~1.45, red lipstick is >= 2.2 (zero box cutoff)
      const lipBlend =
        x >= 204 && y >= 156 && y <= 210 && r > 28
          ? Math.max(0, Math.min(1, (r / Math.max(1, g) - 1.62) / 0.55))
          : 0;
      const [sr, sg, sb] = opts.skinShift(r, g, b);
      if (lipBlend > 0.01) {
        let lr: number, lg: number, lb: number;
        if (opts.lipMode === "black") {
          const gloss = l * 0.32;
          lr = 14 + gloss * 40;
          lg = 14 + gloss * 40;
          lb = 18 + gloss * 44;
        } else if (opts.lipMode === "burgundy") {
          const shade = 0.5 + 0.62 * l;
          lr = 128 * shade;
          lg = 16 * shade;
          lb = 34 * shade;
        } else {
          const shade = 0.68 + 0.55 * l;
          lr = 182 * shade;
          lg = 84 * shade;
          lb = 98 * shade;
        }
        setPx(
          img,
          x,
          y,
          sr * (1 - lipBlend) + lr * lipBlend,
          sg * (1 - lipBlend) + lg * lipBlend,
          sb * (1 - lipBlend) + lb * lipBlend,
        );
        continue;
      }

      setPx(img, x, y, sr, sg, sb);
    }
  }

  // 2. Eyeliner / smoky eyeshadow hugging actual eye socket verts (x=162..220, y=96..112)
  if (opts.smokyEye === "heavy") {
    for (let y = 78; y <= 122; y++) {
      for (let x = 154; x <= 228; x++) {
        const d = Math.hypot((x - 191) / 30, (y - 102) / 14);
        if (d < 1.25) {
          setPx(img, x, y, 22, 22, 28, (1 - d / 1.25) * 155);
        }
      }
    }
    for (let x = 158; x <= 222; x++) {
      const t = (x - 158) / 64;
      const ly = Math.round(
        103 - Math.sin(t * Math.PI) * 6 - (t < 0.22 ? (0.22 - t) * 16 : 0),
      );
      fillCircle(img, x, ly, 2.0, 10, 10, 14, 0.7);
      fillCircle(
        img,
        x,
        Math.round(107 + Math.sin(t * Math.PI) * 4),
        1.3,
        14,
        14,
        18,
        0.6,
      );
    }
  } else if (opts.smokyEye === "asuka") {
    for (let y = 80; y <= 118; y++) {
      for (let x = 156; x <= 226; x++) {
        const d = Math.hypot((x - 191) / 28, (y - 101) / 12);
        if (d < 1.15) {
          setPx(img, x, y, 42, 28, 46, (1 - d / 1.15) * 115);
        }
      }
    }
    for (let x = 158; x <= 222; x++) {
      const t = (x - 158) / 64;
      const ly = Math.round(
        103 - Math.sin(t * Math.PI) * 6 - (t < 0.22 ? (0.22 - t) * 18 : 0),
      );
      fillCircle(img, x, ly, 1.8, 12, 10, 14, 0.6);
    }
  } else {
    for (let x = 164; x <= 220; x++) {
      const t = (x - 164) / 56;
      const ly = Math.round(103 - Math.sin(t * Math.PI) * 5);
      fillCircle(img, x, ly, 1.2, 34, 22, 18, 0.6);
    }
  }

  // 3. Paint crisp eyeball in bottom-left UV corner (x=31, y=224)
  paintEyeball(img, 31, 224, opts.iris, opts.irisRing, opts.pupilRadius);

  // 4. Paint earring on earlobe
  const { cx, cy, outer, gem, drop } = opts.earring;
  fillCircle(img, cx, cy, 3.2, outer[0], outer[1], outer[2], 0.6);
  fillCircle(img, cx, cy, 2.0, gem[0], gem[1], gem[2], 0.5);
  if (drop) {
    fillCircle(img, cx, cy + 4.2, 2.5, outer[0], outer[1], outer[2], 0.6);
    fillCircle(img, cx, cy + 4.2, 1.6, gem[0], gem[1], gem[2], 0.5);
  }

  return img;
}

// =========================================================================
// DFF Helpers: Ear sculpting, UV remapping, material renaming
// =========================================================================

interface ParsedGeometry {
  geomChunk: RwChunk;
  structChunk: RwChunk;
  matListChunk: RwChunk;
  flags: number;
  nTri: number;
  nVert: number;
  nMorph: number;
  verts: [number, number, number][];
  norms: [number, number, number][];
  uvs: [number, number][];
  hasPos: number;
  hasNorm: number;
  uvOffsetInStruct: number;
  sphereOffsetInStruct: number;
  vertOffsetInStruct: number;
  normOffsetInStruct: number;
}

function parseGeometryChunk(geomChunk: RwChunk): ParsedGeometry {
  const children = geomChunk.children!;
  const structChunk = children.find((c) => c.type === 0x01)!;
  const matListChunk = children.find((c) => c.type === 0x08)!;
  const dv = new DataView(
    structChunk.data.buffer,
    structChunk.data.byteOffset,
    structChunk.data.byteLength,
  );
  const flags = dv.getUint32(0, true);
  const nTri = dv.getUint32(4, true);
  const nVert = dv.getUint32(8, true);
  const nMorph = dv.getUint32(12, true);
  let q = 28;
  if (flags & 0x08) q += nVert * 4;
  const uvOffsetInStruct = q;
  const uvs: [number, number][] = [];
  if (flags & (0x04 | 0x80)) {
    for (let i = 0; i < nVert; i++) {
      uvs.push([dv.getFloat32(q, true), dv.getFloat32(q + 4, true)]);
      q += 8;
    }
  }
  q += nTri * 8;
  const sphereOffsetInStruct = q;
  const hasPos = dv.getUint32(q + 16, true);
  const hasNorm = dv.getUint32(q + 20, true);
  q += 24;
  const vertOffsetInStruct = q;
  const verts: [number, number, number][] = [];
  if (hasPos) {
    for (let i = 0; i < nVert; i++) {
      verts.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
      q += 12;
    }
  }
  const normOffsetInStruct = q;
  const norms: [number, number, number][] = [];
  if (hasNorm) {
    for (let i = 0; i < nVert; i++) {
      norms.push([
        dv.getFloat32(q, true),
        dv.getFloat32(q + 4, true),
        dv.getFloat32(q + 8, true),
      ]);
      q += 12;
    }
  }
  return {
    geomChunk,
    structChunk,
    matListChunk,
    flags,
    nTri,
    nVert,
    nMorph,
    verts,
    norms,
    uvs,
    hasPos,
    hasNorm,
    uvOffsetInStruct,
    sphereOffsetInStruct,
    vertOffsetInStruct,
    normOffsetInStruct,
  };
}

function writeGeometryEdits(pg: ParsedGeometry) {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of pg.verts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR = 0;
  for (const [x, y, z] of pg.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > maxR) maxR = r;
  }

  const buf = pg.structChunk.data;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i < pg.uvs.length; i++) {
    dv.setFloat32(pg.uvOffsetInStruct + i * 8, pg.uvs[i][0], true);
    dv.setFloat32(pg.uvOffsetInStruct + i * 8 + 4, pg.uvs[i][1], true);
  }
  if (pg.hasPos) {
    for (let i = 0; i < pg.verts.length; i++) {
      const [x, y, z] = pg.verts[i];
      dv.setFloat32(pg.vertOffsetInStruct + i * 12, x, true);
      dv.setFloat32(pg.vertOffsetInStruct + i * 12 + 4, y, true);
      dv.setFloat32(pg.vertOffsetInStruct + i * 12 + 8, z, true);
    }
    dv.setFloat32(pg.sphereOffsetInStruct, cx, true);
    dv.setFloat32(pg.sphereOffsetInStruct + 4, cy, true);
    dv.setFloat32(pg.sphereOffsetInStruct + 8, cz, true);
    dv.setFloat32(pg.sphereOffsetInStruct + 12, maxR + 0.005, true);
  }
  if (pg.hasNorm) {
    for (let i = 0; i < pg.norms.length; i++) {
      dv.setFloat32(pg.normOffsetInStruct + i * 12, pg.norms[i][0], true);
      dv.setFloat32(pg.normOffsetInStruct + i * 12 + 4, pg.norms[i][1], true);
      dv.setFloat32(pg.normOffsetInStruct + i * 12 + 8, pg.norms[i][2], true);
    }
  }
}

function getFrameToGeomMap(clump: RwChunk): {
  frameNames: string[];
  partGeom: Map<string, ParsedGeometry>;
  frameExtChunks: RwChunk[];
} {
  const frameList = clump.children!.find((c) => c.type === 0x0e)!;
  const geomList = clump.children!.find((c) => c.type === 0x1a)!;
  const atomics = clump.children!.filter((c) => c.type === 0x14);

  const frameNames: string[] = [];
  const frameExtChunks: RwChunk[] = [];
  for (const ch of frameList.children!) {
    if (ch.type === 0x03) {
      frameExtChunks.push(ch);
      const nameChunk = ch.children?.find((c) => c.type === 0x0253f2fe);
      frameNames.push(
        nameChunk ? dec.decode(nameChunk.data).replace(/\0/g, "") : "",
      );
    }
  }
  const geomChunks = geomList.children!.filter((c) => c.type === 0x0f);
  const parsedGeoms = geomChunks.map((g) => parseGeometryChunk(g));
  const partGeom = new Map<string, ParsedGeometry>();
  for (const a of atomics) {
    const st = a.children!.find((c) => c.type === 0x01)!;
    const dv = new DataView(
      st.data.buffer,
      st.data.byteOffset,
      st.data.byteLength,
    );
    const frameIdx = dv.getUint32(0, true);
    const geomIdx = dv.getUint32(4, true);
    partGeom.set(frameNames[frameIdx].toLowerCase(), parsedGeoms[geomIdx]);
  }
  return { frameNames, partGeom, frameExtChunks };
}

function renameMaterials(geom: ParsedGeometry, map: Record<string, string>) {
  for (const mat of geom.matListChunk.children!) {
    if (mat.type !== 0x07) continue;
    for (const tex of mat.children ?? []) {
      if (tex.type !== 0x06) continue;
      const strChunks = (tex.children ?? []).filter((c) => c.type === 0x02);
      if (strChunks.length === 0) continue;
      const nameChunk = strChunks[0];
      const oldName = dec
        .decode(nameChunk.data)
        .replace(/\0/g, "")
        .toLowerCase();
      if (map[oldName]) {
        const newBytes = enc.encode(map[oldName] + "\0");
        const paddedLen = Math.ceil(newBytes.length / 4) * 4;
        const padded = new Uint8Array(paddedLen);
        padded.set(newBytes);
        nameChunk.data = padded;
      }
    }
  }
}

function renameRootFrame(frameExtChunks: RwChunk[], newName: string) {
  if (frameExtChunks.length === 0) return;
  const nameChunk = frameExtChunks[0].children?.find(
    (c) => c.type === 0x0253f2fe,
  );
  if (nameChunk) {
    nameChunk.data = enc.encode(newName);
  }
}

/** Sculpt Shead ear geometry for Zoey (elvish points) or Toni (slim human female ears). */
function sculptMariaHeadEars(head: ParsedGeometry, mode: "elf" | "toniHuman") {
  for (let i = 0; i < head.verts.length; i++) {
    const [x, y, z] = head.verts[i];
    const [u, vRaw] = head.uvs[i];
    const v = vRaw > 1 ? vRaw - 1 : vRaw;
    const isEarUv = u >= 0.22 && u <= 0.39 && v >= 0.38 && v <= 0.56;
    if (!isEarUv) continue;

    const side = z >= 0 ? 1 : -1;
    const symZ = Math.abs(z - side * 0.003);

    if (mode === "elf") {
      const dx = x - 0.052;
      const dy = y - -0.022;
      const dist = Math.hypot(dx * 0.9, dy * 1.1);
      const lateralW = Math.max(0, Math.min(1, (symZ - 0.066) / 0.011));
      const apexW = Math.max(0, 1 - dist / 0.036);
      const w = lateralW * Math.pow(apexW, 0.8);
      if (w > 0.01) {
        head.verts[i] = [
          x + 0.036 * w,
          y - 0.026 * w,
          side * (symZ + 0.023 * w),
        ];
      } else {
        head.verts[i] = [x, y, side * symZ];
      }
    } else {
      const baseEarZ = 0.066;
      const tuckedZ =
        symZ > baseEarZ ? baseEarZ + (symZ - baseEarZ) * 0.55 : symZ;
      const cx = 0.042,
        cy = -0.018;
      const w = Math.max(0, Math.min(1, (symZ - baseEarZ) / 0.014));
      head.verts[i] = [
        x + (cx - x) * 0.08 * w,
        y + (cy - y) * 0.14 * w,
        side * tuckedZ,
      ];
    }
  }
}

/** Smooth cylindrical/front-to-back UV projection without wrap seam discontinuity. */
function frontBackU(y: number, z: number, uMin: number, uMax: number): number {
  const t = 0.5 + 0.5 * (Math.atan2(y, Math.abs(z) + 0.001) / (Math.PI / 2));
  return uMin + t * (uMax - uMin);
}

/** Remap maria.dff clothing, bare forearm, shoe sole, & leg UVs into clean non-overlapping regions. */
function remapMariaBodyUvs(partGeom: Map<string, ParsedGeometry>) {
  // 1. Storso: keep neck skin verts in [64..82, 0..64], map cloth verts cleanly to [0..63, 0..127]
  const torso = partGeom.get("storso")!;
  for (let i = 0; i < torso.verts.length; i++) {
    const [x, y, z] = torso.verts[i];
    const [u, v] = torso.uvs[i];
    const isNeckSkin = u > 0.25 && v < 0.3;
    if (isNeckSkin) continue;
    const tx = Math.max(0, Math.min(1, (0.302 - x) / (0.302 - -0.099)));
    const newV = 0.02 + tx * 0.46; // y_px = 5..123
    const newU = frontBackU(y, z, 0.015, 0.235); // x_px = 4..60
    torso.uvs[i] = [newU, newV];
  }

  // 2. Supperarml / Supperarmr (short sleeves): map cleanly to [84..126, 0..63]
  for (const part of ["supperarml", "supperarmr"]) {
    const arm = partGeom.get(part)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.03) / 0.32));
      arm.uvs[i] = [frontBackU(y, z, 0.335, 0.485), 0.02 + tx * 0.22];
    }
  }

  // 3. Slowerarml / Slowerarmr (bare forearms): remap all verts cleanly to bare skin [98..126, 108..160]
  for (const part of ["slowerarml", "slowerarmr"]) {
    const arm = partGeom.get(part)!;
    for (let i = 0; i < arm.verts.length; i++) {
      const [x, y, z] = arm.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.035) / 0.325));
      arm.uvs[i] = [frontBackU(y, z, 0.39, 0.485), 0.43 + tx * 0.19];
    }
  }

  // 4. Smid (lower shirt hem / waist overlap): map to bottom shirt hem [0..63, 110..127]
  const mid = partGeom.get("smid")!;
  for (let i = 0; i < mid.verts.length; i++) {
    const [x, y, z] = mid.verts[i];
    const tx = Math.max(0, Math.min(1, (0.2 - x) / 0.19));
    mid.uvs[i] = [frontBackU(y, z, 0.015, 0.235), 0.43 + tx * 0.055];
  }

  // 5. Lower body pants/capris in right half [128..255, 0..255]
  const waist = partGeom.get("swaist")!;
  for (let i = 0; i < waist.verts.length; i++) {
    const [x, y, z] = waist.verts[i];
    const tx = Math.max(0, Math.min(1, (0.19 - x) / 0.28));
    waist.uvs[i] = [frontBackU(y, z, 0.52, 0.97), 0.02 + tx * 0.16];
  }

  for (const part of ["supperlegl", "supperlegr"]) {
    const leg = partGeom.get(part)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [x, y, z] = leg.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.08) / 0.59));
      leg.uvs[i] = [frontBackU(y, z, 0.52, 0.97), 0.17 + tx * 0.39];
    }
  }

  for (const part of ["slowerlegl", "slowerlegr"]) {
    const leg = partGeom.get(part)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [x, y, z] = leg.verts[i];
      const tx = Math.max(0, Math.min(1, (x - -0.05) / 0.49));
      leg.uvs[i] = [frontBackU(y, z, 0.52, 0.97), 0.56 + tx * 0.41];
    }
  }

  // 6. Sfootl / Sfootr: move low-V sole verts away from chest strip into dark sole corner of shoe region
  for (const part of ["sfootl", "sfootr"]) {
    const foot = partGeom.get(part)!;
    for (let i = 0; i < foot.verts.length; i++) {
      if (foot.uvs[i][1] < 0.7) {
        foot.uvs[i] = [0.1, 0.95]; // px [26, 243] inside shoe region
      }
    }
  }
}

/** Remap asuka.dff Storso cloth + neck skin and leg stocking UVs cleanly. */
function remapAsukaUvs(partGeom: Map<string, ParsedGeometry>) {
  const torso = partGeom.get("storso")!;
  for (let i = 0; i < torso.verts.length; i++) {
    const [x, y, z] = torso.verts[i];
    const [u] = torso.uvs[i];
    if (u > 0.5) {
      // Dedicated neck/collar skin -> silk blouse island [136..179, 184..248] (x_px=179 is front center)
      const tx = Math.max(0, Math.min(1, (0.31 - x) / 0.24));
      torso.uvs[i] = [frontBackU(y, z, 0.535, 0.7), 0.72 + tx * 0.25];
    } else {
      const tx = Math.max(0, Math.min(1, (0.3 - x) / 0.35));
      const newV = 0.52 + tx * 0.45; // y_px = 133..248
      const newU = frontBackU(y, z, 0.02, 0.48); // x_px = 5..123 (0.48 = front center)
      torso.uvs[i] = [newU, newV];
    }
  }

  // Separate leg skin UVs from wrist skin UVs by moving Supperleg/Slowerleg skin verts to [140..176, 140..176]
  for (const part of ["supperlegl", "supperlegr", "slowerlegl", "slowerlegr"]) {
    const leg = partGeom.get(part)!;
    for (let i = 0; i < leg.verts.length; i++) {
      const [u] = leg.uvs[i];
      if (u > 0.5) {
        leg.uvs[i] = [0.61, 0.61];
      }
    }
  }
}

// =========================================================================
// Procedural Body Texture Generators (256x256 RGBA)
// =========================================================================

function buildToniBody256(vanillaMariaBody: RgbaImg): RgbaImg {
  const out = makeImg(256, 256);
  // Warm porcelain-peach matched closely to Toni's head tone
  const skinBase: [number, number, number] = [234, 188, 152];

  // Hands [64..95, 65..104] & smooth cylindrical neck/decolletage [64..83, 0..66]
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(vanillaMariaBody, x, y);
      const l = luma(r, g, b);
      if (x >= 64 && x <= 83 && y <= 72) {
        const neckShade =
          0.86 + 0.14 * Math.sin(((x - 64) / 18) * Math.PI * 0.5);
        setPx(
          out,
          x,
          y,
          skinBase[0] * neckShade,
          skinBase[1] * neckShade,
          skinBase[2] * neckShade,
        );
      } else if (x >= 64 && x <= 95 && y >= 65 && y <= 105) {
        const shade = Math.max(0.65, Math.min(1.02, 0.68 + l * 0.56));
        setPx(
          out,
          x,
          y,
          skinBase[0] * shade,
          skinBase[1] * shade,
          skinBase[2] * shade,
        );
      }
    }
  }
  // Clean bare pale forearm skin [96..127, 105..164] (no sleeve cuff artifacts!)
  for (let y = 105; y <= 164; y++) {
    for (let x = 96; x <= 127; x++) {
      const u = (x - 96) / 31;
      const armShade = 0.86 + 0.14 * Math.sin(u * Math.PI);
      setPx(
        out,
        x,
        y,
        skinBase[0] * armShade,
        skinBase[1] * armShade,
        skinBase[2] * armShade,
      );
    }
  }

  // 1. Lime green striped white t-shirt: [0..63, 0..127] & short sleeves [84..127, 0..64]
  const paintStripedTee = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) {
      const stripe = (y - y0) % 14 < 5;
      for (let x = x0; x < x0 + w; x++) {
        const uNorm = (x - x0) / w;
        const sideShade = 0.86 + 0.14 * Math.sin(uNorm * Math.PI);
        const fold = 1.0 + 0.04 * Math.sin(x * 0.35 + y * 0.12);
        const f = sideShade * fold;
        if (stripe) {
          setPx(out, x, y, 114 * f, 218 * f, 44 * f);
        } else {
          setPx(out, x, y, 244 * f, 246 * f, 243 * f);
        }
      }
    }
  };
  paintStripedTee(0, 0, 64, 128);
  paintStripedTee(84, 0, 44, 64);

  // Clean crew-neck white trim ONLY at the bottom collarbone V point (y>=56..72)
  for (let y = 55; y <= 72; y++) {
    for (let x = 64; x <= 83; x++) {
      const curve = 54 + Math.round((x - 64) * 0.45);
      if (y >= curve && y <= curve + 3) {
        setPx(out, x, y, 236, 240, 236);
      } else if (y > curve + 3) {
        setPx(out, x, y, 242, 245, 241);
      }
    }
  }

  // 2. Black cargo capris [128..255, 0..176] -> pale calves/ankles [128..255, 177..255]
  for (let y = 0; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const u = (x - 128) / 128;
      const cylShade = 0.84 + 0.18 * Math.sin(u * Math.PI * 0.85);
      if (y <= 176) {
        const weave = (x + y) & 1 ? 1.03 : 0.97;
        let r = 28 * cylShade * weave;
        let g = 29 * cylShade * weave;
        let b = 33 * cylShade * weave;
        if (y < 14) {
          r *= 0.82;
          g *= 0.82;
          b *= 0.82;
          if (y >= 11) {
            r = 46;
            g = 48;
            b = 54;
          }
        }
        if (x >= 172 && x <= 214 && y >= 66 && y <= 118) {
          const isEdge = x === 172 || x === 214 || y === 66 || y === 118;
          const isFlap = y >= 66 && y <= 82;
          if (isEdge || y === 82) {
            r = 52;
            g = 55;
            b = 62;
          } else if (isFlap) {
            r = 35 * weave;
            g = 37 * weave;
            b = 42 * weave;
          } else {
            r = 24 * weave;
            g = 25 * weave;
            b = 29 * weave;
          }
          if (Math.hypot(x - 193, y - 78) < 2.2) {
            r = 120;
            g = 135;
            b = 125;
          }
        }
        if (y >= 168 && y <= 176) {
          r = y === 168 ? 50 : 20;
          g = y === 168 ? 52 : 21;
          b = y === 168 ? 58 : 24;
        }
        setPx(out, x, y, r, g, b);
      } else {
        const shadow = y < 182 ? 0.78 : cylShade;
        setPx(
          out,
          x,
          y,
          skinBase[0] * shadow,
          skinBase[1] * shadow,
          skinBase[2] * shadow,
        );
      }
    }
  }

  // 3. 4-inch forest green heels across full bottom-left [0..127, 166..255]
  fillRect(out, 0, 166, 128, 90, 14, 52, 24, 255);
  for (let y = 190; y < 256; y++) {
    for (let x = 16; x < 122; x++) {
      const [vr, vg, vb] = getPx(vanillaMariaBody, x, y);
      const l = luma(vr, vg, vb);
      const shine = 0.78 + l * 1.3;
      setPx(out, x, y, 20 * shine, 94 * shine, 42 * shine);
    }
  }
  // Darker forest-green heel sole pad at [16..38, 232..255] (mapped from low-V sole verts)
  fillRect(out, 16, 232, 22, 24, 14, 34, 18, 255);

  return out;
}

function buildZoeyBody256(vanillaMariaBody: RgbaImg): RgbaImg {
  const out = makeImg(256, 256);
  const skinBase: [number, number, number] = [236, 190, 154];

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(vanillaMariaBody, x, y);
      const l = luma(r, g, b);
      if (x >= 64 && x <= 83 && y <= 72) {
        const neckShade =
          0.86 + 0.14 * Math.sin(((x - 64) / 18) * Math.PI * 0.5);
        setPx(
          out,
          x,
          y,
          skinBase[0] * neckShade,
          skinBase[1] * neckShade,
          skinBase[2] * neckShade,
        );
      } else if (x >= 64 && x <= 95 && y >= 65 && y <= 105) {
        const shade = Math.max(0.65, Math.min(1.02, 0.68 + l * 0.56));
        setPx(
          out,
          x,
          y,
          skinBase[0] * shade,
          skinBase[1] * shade,
          skinBase[2] * shade,
        );
      }
    }
  }
  // Clean bare pale forearm skin [96..127, 105..164]
  for (let y = 105; y <= 164; y++) {
    for (let x = 96; x <= 127; x++) {
      const u = (x - 96) / 31;
      const armShade = 0.86 + 0.14 * Math.sin(u * Math.PI);
      setPx(
        out,
        x,
        y,
        skinBase[0] * armShade,
        skinBase[1] * armShade,
        skinBase[2] * armShade,
      );
    }
  }

  // 1. Forest green satin blouse [0..63, 0..127] + short sleeves [84..127, 0..64]
  const paintSatinBlouse = (
    x0: number,
    y0: number,
    w: number,
    h: number,
    withLaceHem: boolean,
  ) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const uNorm = (x - x0) / w;
        const sheen =
          0.78 +
          0.34 * Math.pow(Math.sin(uNorm * Math.PI), 1.4) +
          0.08 * Math.sin(x * 0.28 + y * 0.18);
        let r = 20 * sheen;
        let g = 88 * sheen;
        let b = 46 * sheen;

        if (withLaceHem && y >= y0 + h - 18) {
          const ly = y - (y0 + h - 18);
          const scallop = Math.sin((x / 6) * Math.PI);
          const lattice = (x + y) % 4 === 0 || (x - y + 64) % 4 === 0;
          if (ly <= 3 || (ly < 10 && (lattice || scallop > 0.35))) {
            r = 16;
            g = 16;
            b = 20;
          } else if (ly >= 10) {
            r = 14;
            g = 15;
            b = 18;
          }
        }
        setPx(out, x, y, r, g, b);
      }
    }
  };
  paintSatinBlouse(0, 0, 64, 128, true);
  paintSatinBlouse(84, 0, 44, 64, false);

  // Level-contoured black lace choker across throat following neck UV dip toward x=80
  for (let x = 64; x <= 83; x++) {
    const chY = 12 + (x - 64) * 0.32;
    for (let y = Math.floor(chY - 3); y <= Math.ceil(chY + 3); y++) {
      if (Math.abs(y - chY) <= 2.2) {
        const lace = Math.abs(y - chY) >= 1.5 || (x + y) % 2 === 0;
        if (lace) setPx(out, x, y, 16, 14, 18);
      }
    }
  }
  // Small silver chain at front center x=80 (y=19..25) + jade bird pendant (80, 27) on bare throat skin
  for (let y = 19; y <= 25; y++) {
    setPx(out, 80, y, 200, 210, 216);
  }
  fillCircle(out, 80, 27, 2.8, 38, 172, 108, 0.5);
  fillCircle(out, 79, 26, 1.2, 115, 240, 172, 0.5);

  // Subtle black camisole lace edge peeking ONLY inside bottom collarbone V (y>=53..72)
  for (let y = 52; y <= 72; y++) {
    for (let x = 64; x <= 83; x++) {
      const camiY = 52 + Math.round((x - 64) * 0.45);
      if (y >= camiY && y < camiY + 6) {
        setPx(out, x, y, 16, 16, 20);
      } else if (y >= camiY + 6) {
        setPx(out, x, y, 20, 88, 46);
      }
    }
  }

  // 2. Sky blue corduroy pants [128..255, 0..255]
  for (let y = 0; y < 256; y++) {
    for (let x = 128; x < 256; x++) {
      const u = (x - 128) / 128;
      const cyl = 0.85 + 0.16 * Math.sin(u * Math.PI * 0.85);
      const rib = x & 1 ? 1.07 : 0.9;
      let r = 104 * cyl * rib;
      let g = 170 * cyl * rib;
      let b = 224 * cyl * rib;
      if (y < 14) {
        r *= 0.88;
        g *= 0.88;
        b *= 0.88;
        if (y === 13) {
          r *= 0.75;
          g *= 0.75;
          b *= 0.75;
        }
      }
      if (y >= 136 && y <= 148) {
        const k = 1.0 - 0.1 * Math.cos(((y - 142) / 6) * Math.PI * 0.5);
        r *= k;
        g *= k;
        b *= k;
      }
      setPx(out, x, y, r, g, b);
    }
  }

  // 3. Sleek dark charcoal shoes across full bottom-left [0..127, 166..255]
  fillRect(out, 0, 166, 128, 90, 20, 22, 28, 255);
  for (let y = 190; y < 256; y++) {
    for (let x = 16; x < 122; x++) {
      const [vr, vg, vb] = getPx(vanillaMariaBody, x, y);
      const l = luma(vr, vg, vb);
      const shine = 1.0 + l * 1.8;
      setPx(out, x, y, 22 * shine, 24 * shine, 30 * shine);
    }
  }
  fillRect(out, 16, 232, 22, 24, 16, 18, 22, 255);

  return out;
}

function buildAsukaBody256(vanillaAsukaBody: RgbaImg): RgbaImg {
  const out = makeImg(256, 256);
  const skinBase: [number, number, number] = [232, 188, 154];

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const [r, g, b] = getPx(vanillaAsukaBody, x, y);
      setPx(
        out,
        x,
        y,
        Math.min(255, r * 1.04 + 10),
        Math.min(255, g * 1.04 + 8),
        Math.min(255, b * 1.08 + 10),
      );
    }
  }

  // 1. Suit sleeves & skirt [0..127, 0..127]: midnight-charcoal corporate pinstripe
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const [vr, vg, vb] = getPx(vanillaAsukaBody, x, y);
      const l = luma(vr, vg, vb);
      const pin = x % 8 === 0 ? 1.38 : 1.0;
      const shade = 0.75 + l * 1.4;
      setPx(out, x, y, 24 * shade * pin, 27 * shade * pin, 38 * shade * pin);
    }
  }

  // 2. Remapped Storso blazer [0..127, 128..255] (u=0.02..0.48 -> x=5..123, where x=123 is front center)
  for (let y = 128; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const pin = x % 7 === 0 ? 1.35 : 1.0;
      const shade = 0.88 + 0.14 * Math.sin((x / 128) * Math.PI);
      let r = 24 * shade * pin;
      let g = 27 * shade * pin;
      let b = 38 * shade * pin;

      // Crisp V-neck silk AmCo. plum-violet blouse opening along center front
      const vBoundary = 98 + Math.max(0, (y - 134) * 0.45);
      if (x >= vBoundary && y >= 132 && y <= 190) {
        const satin = 0.88 + 0.24 * Math.sin((y - 132) * 0.2);
        r = 78 * satin;
        g = 24 * satin;
        b = 88 * satin;
      } else if (x >= vBoundary - 7 && x < vBoundary && y >= 132 && y <= 194) {
        // Satin notched blazer lapel border
        r = 38 * shade;
        g = 42 * shade;
        b = 56 * shade;
      }

      // Single sleek collar pin accent near upper V & tiny round brass center buttons
      if (
        Math.hypot(x - 122, y - 198) < 1.8 ||
        Math.hypot(x - 122, y - 216) < 1.8 ||
        Math.hypot(x - 122, y - 234) < 1.8
      ) {
        r = 198;
        g = 166;
        b = 78;
      }

      setPx(out, x, y, r, g, b);
    }
  }

  // 3. Dedicated sheer dark charcoal stocking patch [140..176, 140..176]
  fillRect(out, 140, 140, 36, 36, 62, 54, 60, 255);

  // 4. Dedicated remapped Storso neck skin -> plum silk V-blouse island [130..186, 180..252]
  // (front center is x=179; y=180 is throat top under jaw -> y=248 is lower sternum)
  for (let y = 180; y < 252; y++) {
    for (let x = 130; x < 186; x++) {
      const u = (x - 130) / 56;
      const shade = 0.88 + 0.12 * Math.sin(u * Math.PI * 0.6);
      const blouseY = 204 + Math.max(0, (x - 136) * 0.28);
      if (y >= blouseY) {
        const satin = 0.88 + 0.22 * Math.sin((y - blouseY) * 0.22);
        setPx(out, x, y, 78 * satin, 24 * satin, 88 * satin);
      } else {
        setPx(
          out,
          x,
          y,
          skinBase[0] * shade,
          skinBase[1] * shade,
          skinBase[2] * shade,
        );
      }
    }
  }
  // Delicate gold chain necklace & tiny pendant at front center throat (x=179, y=206..215)
  for (let x = 136; x <= 182; x++) {
    const chY = Math.round(198 + (x - 136) * 0.22);
    setPx(out, x, chY, 218, 184, 88);
  }
  fillCircle(out, 179, 211, 2.2, 230, 194, 92, 0.4);

  // 5. Glossy black executive heels [222..256, 198..256]
  for (let y = 198; y < 256; y++) {
    for (let x = 222; x < 256; x++) {
      const [vr, vg, vb] = getPx(vanillaAsukaBody, x, y);
      const l = luma(vr, vg, vb);
      const shine = 0.6 + l * 2.2;
      setPx(out, x, y, 18 * shine, 18 * shine, 24 * shine);
    }
  }

  return out;
}

// =========================================================================
// Main Generation Pipeline
// =========================================================================

const repoDir = Deno.cwd();
const envText = await Deno.readTextFile(join(repoDir, ".env"));
const gta3Match = envText.match(/^GTA3=(.+)$/m);
if (!gta3Match) throw new Error("GTA3 missing from .env");
const gta3Dir = gta3Match[1].trim().replace(/^["']|["']$/g, "");

const vanillaMariaDff = await readGta3ImgEntry(gta3Dir, "maria.dff");
const vanillaMariaTxd = decodeTxdTextures(
  await readGta3ImgEntry(gta3Dir, "maria.txd"),
);
const vanillaAsukaDff = await readGta3ImgEntry(gta3Dir, "asuka.dff");
const vanillaAsukaTxd = decodeTxdTextures(
  await readGta3ImgEntry(gta3Dir, "asuka.txd"),
);

const maria128Src = vanillaMariaTxd.get("maria128")!;
const maria256Src = vanillaMariaTxd.get("maria")!;
const asuka128Src = vanillaAsukaTxd.get("asuka128")!;
const asuka256Src = vanillaAsukaTxd.get("asuka256")!;

// --- 1. Build Toni (`player.dff` + `data/models/src/player/{toni128,toni256}.png`) ---
{
  const parsed = parseRwChunk(vanillaMariaDff);
  const { partGeom, frameExtChunks } = getFrameToGeomMap(parsed.chunk);
  renameRootFrame(frameExtChunks, "player");
  sculptMariaHeadEars(partGeom.get("shead")!, "toniHuman");
  remapMariaBodyUvs(partGeom);
  for (const g of partGeom.values()) {
    renameMaterials(g, { maria128: "toni128", maria: "toni256" });
    writeGeometryEdits(g);
  }
  const toniDff = serializeRwChunk(parsed.chunk);
  parseRwChunk(toniDff);

  const toniHead = buildHead256(maria128Src, {
    skinShift: (r, g, b) => [
      Math.min(255, r * 1.03 + 12),
      Math.min(255, g * 1.08 + 16),
      Math.min(255, b * 1.22 + 22),
    ],
    hairColor: (l) => [14 + l * 38, 16 + l * 40, 22 + l * 48], // Raven black
    hairBBox: { xMax: 146, yMax: 112 },
    iris: [34, 155, 68], // Green irises (Book One)
    irisRing: [14, 72, 28],
    pupilRadius: 5.5,
    lipMode: "black",
    smokyEye: "heavy",
    earring: {
      cx: 74,
      cy: 136,
      outer: [195, 205, 210],
      gem: [26, 128, 56],
      drop: false,
    },
    preserveEarSkin: true,
  });
  const toniBody = buildToniBody256(maria256Src);

  await ensureDir(join(repoDir, "data", "models", "gta3.img"));
  await ensureDir(join(repoDir, "data", "models", "src", "player"));
  await Deno.writeFile(
    join(repoDir, "data", "models", "gta3.img", "player.dff"),
    toniDff,
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "player", "toni128.png"),
    await encodePngRgba(256, 256, toniHead.data),
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "player", "toni256.png"),
    await encodePngRgba(256, 256, toniBody.data),
  );
  console.log(
    `Built Toni: player.dff (${toniDff.length}B), toni128.png, toni256.png`,
  );
}

// --- 2. Build Zoey (`maria.dff` + `data/models/src/maria/{maria128,maria}.png`) ---
{
  const parsed = parseRwChunk(vanillaMariaDff);
  const { partGeom } = getFrameToGeomMap(parsed.chunk);
  sculptMariaHeadEars(partGeom.get("shead")!, "elf");
  remapMariaBodyUvs(partGeom);
  for (const g of partGeom.values()) {
    writeGeometryEdits(g);
  }
  const zoeyDff = serializeRwChunk(parsed.chunk);
  parseRwChunk(zoeyDff);

  const zoeyHead = buildHead256(maria128Src, {
    skinShift: (r, g, b) => [
      Math.min(255, r * 1.04 + 10),
      Math.min(255, g * 1.07 + 12),
      Math.min(255, b * 1.14 + 16),
    ],
    hairColor: (l) => [72 + l * 88, 22 + l * 38, 16 + l * 26], // Glossy dark auburn (Book One)
    hairBBox: { xMax: 146, yMax: 112 },
    iris: [36, 148, 232], // Cerulean blue irises (Book One)
    irisRing: [14, 78, 155],
    pupilRadius: 6.8, // Larger pupils per Book One
    lipMode: "rose",
    smokyEye: "natural",
    earring: {
      cx: 74,
      cy: 136,
      outer: [215, 185, 92],
      gem: [38, 178, 114],
      drop: true,
    }, // Jade earrings
    preserveEarSkin: true,
  });
  const zoeyBody = buildZoeyBody256(maria256Src);

  await ensureDir(join(repoDir, "data", "models", "src", "maria"));
  await Deno.writeFile(
    join(repoDir, "data", "models", "gta3.img", "maria.dff"),
    zoeyDff,
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "maria", "maria128.png"),
    await encodePngRgba(256, 256, zoeyHead.data),
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "maria", "maria.png"),
    await encodePngRgba(256, 256, zoeyBody.data),
  );
  console.log(
    `Built Zoey: maria.dff (${zoeyDff.length}B), maria128.png, maria.png`,
  );
}

// --- 3. Build Asuka (`asuka.dff` + `data/models/src/asuka/{asuka128,asuka256}.png`) ---
{
  const parsed = parseRwChunk(vanillaAsukaDff);
  const { partGeom } = getFrameToGeomMap(parsed.chunk);
  remapAsukaUvs(partGeom);
  for (const g of partGeom.values()) {
    writeGeometryEdits(g);
  }
  const asukaDff = serializeRwChunk(parsed.chunk);
  parseRwChunk(asukaDff);

  const asukaHead = buildHead256(asuka128Src, {
    skinShift: (r, g, b) => [
      Math.min(255, r * 1.03 + 10),
      Math.min(255, g * 1.07 + 12),
      Math.min(255, b * 1.14 + 16),
    ],
    hairColor: (l) => [14 + l * 32, 16 + l * 36, 24 + l * 46], // Sleek raven-black
    hairBBox: { xMax: 152, yMax: 112 },
    iris: [108, 126, 138], // Cool steel executive irises
    irisRing: [42, 48, 58],
    pupilRadius: 5.2,
    lipMode: "burgundy",
    smokyEye: "asuka",
    earring: {
      cx: 73,
      cy: 135,
      outer: [224, 188, 84],
      gem: [242, 238, 224],
      drop: false,
    },
    preserveEarSkin: true,
  });
  const asukaBody = buildAsukaBody256(asuka256Src);

  await ensureDir(join(repoDir, "data", "models", "src", "asuka"));
  await Deno.writeFile(
    join(repoDir, "data", "models", "gta3.img", "asuka.dff"),
    asukaDff,
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "asuka", "asuka128.png"),
    await encodePngRgba(256, 256, asukaHead.data),
  );
  await Deno.writeFile(
    join(repoDir, "data", "models", "src", "asuka", "asuka256.png"),
    await encodePngRgba(256, 256, asukaBody.data),
  );
  console.log(
    `Built Asuka: asuka.dff (${asukaDff.length}B), asuka128.png, asuka256.png`,
  );
}

// --- 4. Build Hortic (`ray.dff` + `data/models/src/ray/{ray128,ray256}.png`) ---
{
  const { dffBytes } = await buildHorticSkin(repoDir);
  console.log(`Built Hortic: ray.dff (${dffBytes}B), ray128.png, ray256.png`);
}
