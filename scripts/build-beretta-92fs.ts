/**
 * build-beretta-92fs.ts
 *
 * Generates the Beretta 92FS Inox replacement for GTA III's pistol (`173, colt45`):
 *  - data/models/Generic/WEAPONS.DFF (patches vanilla `colt45_l0` inside WEAPONS.DFF)
 *  - data/models/MISC.TXD            (patches vanilla `colt_all` -> 256x256 32bpp Inox atlas)
 *
 * Maintains vanilla `colt45_l0` hand alignment (yaw -4.21 deg in XY, grip down -Z,
 * muzzle tip ~ (0.280, -0.001, 0.089) matching weapon.dat muzzle flash (0.30, 0.0, 0.09)).
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { encodePngRgba, type TxdTextureInput } from "./build-menu-txd.ts";

const RW_VER = 0x0800ffff;
const enc = new TextEncoder();
const dec = new TextDecoder();

// ============================================================================
// Binary & RW Chunk Helpers
// ============================================================================
function readCStr(buf: Uint8Array, off: number, maxLen = 32): string {
  let end = off;
  while (end < off + maxLen && buf[end] !== 0) end++;
  return dec.decode(buf.subarray(off, end));
}

function writeFixedCString(buf: Uint8Array, offset: number, str: string) {
  const bytes = enc.encode(str);
  buf.set(bytes.subarray(0, 31), offset);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function u32(val: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val >>> 0, true);
  return b;
}

function f32s(vals: number[]): Uint8Array {
  const b = new Uint8Array(vals.length * 4);
  const dv = new DataView(b.buffer);
  for (let i = 0; i < vals.length; i++) dv.setFloat32(i * 4, vals[i], true);
  return b;
}

function rwChunk(type: number, payload: Uint8Array, ver = RW_VER): Uint8Array {
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, ver >>> 0, true);
  return concatBytes([hdr, payload]);
}

function rwString(str: string): Uint8Array {
  const raw = enc.encode(str);
  const padLen = (raw.length + 1 + 3) & ~3;
  const buf = new Uint8Array(padLen);
  buf.set(raw, 0);
  return rwChunk(0x02, buf);
}

async function writeAtomic(targetPath: string, data: Uint8Array) {
  await ensureDir(join(targetPath, ".."));
  const tmpPath = `${targetPath}.${Date.now()}.tmp`;
  await Deno.writeFile(tmpPath, data);
  try {
    await Deno.remove(targetPath);
  } catch {
    // Ignore missing target
  }
  await Deno.rename(tmpPath, targetPath);
}

async function resolveGta3Dir(cwd: string): Promise<string> {
  const fromEnv = Deno.env.get("GTA3");
  if (fromEnv) return fromEnv.trim().replace(/^["']|["']$/g, "");
  try {
    const envText = await Deno.readTextFile(join(cwd, ".env"));
    const m = envText.match(/^GTA3=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {
    // ignore
  }
  throw new Error("GTA3 environment variable / .env entry is required");
}

function buildRwTextureNativeVer(
  tex: TxdTextureInput,
  ver: number,
  maskName = "",
): Uint8Array {
  const pixelBytes = tex.width * tex.height * 4;
  const structPayload = new Uint8Array(88 + 4 + pixelBytes);
  const sdv = new DataView(structPayload.buffer);

  sdv.setUint32(0, 8, true); // D3D8
  sdv.setUint32(4, 0x1102, true); // bilinear + wrap
  writeFixedCString(structPayload, 8, tex.name);
  writeFixedCString(structPayload, 40, maskName);
  sdv.setUint32(72, 0x0500, true); // RASTER_8888
  sdv.setUint32(76, tex.opaque ? 0 : 1, true);
  sdv.setUint16(80, tex.width, true);
  sdv.setUint16(82, tex.height, true);
  structPayload[84] = 32; // bpp
  structPayload[85] = 1; // mipmaps
  structPayload[86] = 4; // texture
  structPayload[87] = 0; // uncompressed BGRA
  sdv.setUint32(88, pixelBytes, true);

  for (let i = 0; i < tex.width * tex.height; i++) {
    const src = i * 4;
    const dst = 92 + src;
    structPayload[dst + 0] = tex.rgba[src + 2];
    structPayload[dst + 1] = tex.rgba[src + 1];
    structPayload[dst + 2] = tex.rgba[src + 0];
    structPayload[dst + 3] = tex.opaque ? 255 : tex.rgba[src + 3];
  }

  return rwChunk(
    0x15,
    concatBytes([
      rwChunk(0x01, structPayload, ver),
      rwChunk(0x03, new Uint8Array(0), ver),
    ]),
    ver,
  );
}

function patchTxdReplacingTextures(
  txdBytes: Uint8Array,
  replacements: Map<string, TxdTextureInput>,
): Uint8Array {
  const dv = new DataView(
    txdBytes.buffer,
    txdBytes.byteOffset,
    txdBytes.byteLength,
  );
  const rootType = dv.getUint32(0, true);
  const rootSize = dv.getUint32(4, true);
  const rootVer = dv.getUint32(8, true);
  if (rootType !== 0x16 || 12 + rootSize > txdBytes.length) {
    throw new Error("Invalid RW TexDictionary header");
  }

  const matched = new Set<string>();
  const children: Uint8Array[] = [];
  let pos = 12;
  const end = 12 + rootSize;

  while (pos + 12 <= end) {
    const cType = dv.getUint32(pos, true);
    const cSize = dv.getUint32(pos + 4, true);
    const cVer = dv.getUint32(pos + 8, true);
    const total = 12 + cSize;
    if (cType === 0x15) {
      const texName = readCStr(txdBytes, pos + 24 + 8, 32).toLowerCase();
      const rep = replacements.get(texName);
      if (rep) {
        matched.add(texName);
        children.push(buildRwTextureNativeVer(rep, cVer));
        pos += total;
        continue;
      }
    }
    children.push(txdBytes.subarray(pos, pos + total));
    pos += total;
  }

  for (const key of replacements.keys()) {
    if (!matched.has(key)) {
      throw new Error(`Expected texture "${key}" not found in TXD`);
    }
  }
  return rwChunk(0x16, concatBytes(children), rootVer);
}

// ============================================================================
// Procedural 256x256 `colt_all` Atlas Texture (Beretta 92FS Inox)
// ============================================================================
function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function renderColtAllInoxAtlas(size = 256): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);

  const setPx = (
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    a = 255,
  ) => {
    const o = (y * size + x) * 4;
    rgba[o] = clampByte(r);
    rgba[o + 1] = clampByte(g);
    rgba[o + 2] = clampByte(b);
    rgba[o + 3] = clampByte(a);
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const noise = (hash2d(x, y) - 0.5) * 8;
      const brushX =
        (hash2d(x >> 3, y) - 0.5) * 14 + (hash2d(x >> 5, y) - 0.5) * 8;

      if (u < 0.5 && v < 0.5) {
        // --- QUADRANT 1: INOX SLIDE SIDE & TOP (u:0..0.5, v:0..0.5) ---
        const lx = u * 2.0; // 0 = rear of slide, 1 = front of slide
        const ly = v * 2.0; // 0 = top bevel of slide, 1 = bottom rail edge of slide
        const spec = Math.exp(-Math.pow((ly - 0.34) * 3.8, 2)) * 28;
        const botShade = ly > 0.82 ? -22 * ((ly - 0.82) / 0.18) : 0;
        let base = 212 + spec + botShade + brushX * 0.75 + noise * 0.4;

        // Angled Beretta 92FS rear cocking serrations
        if (lx >= 0.05 && lx <= 0.24 && ly >= 0.2 && ly <= 0.88) {
          const slant = (lx - 0.05) * 128 + (ly - 0.2) * 14;
          const phase = ((slant % 11.5) + 11.5) % 11.5;
          if (phase < 4.4) {
            base -= 58;
          } else if (phase < 6.0) {
            base += 16;
          }
        }

        // Extractor slot edge detail
        if (lx >= 0.36 && lx <= 0.54 && ly >= 0.22 && ly <= 0.34) {
          const edge = Math.min(lx - 0.36, 0.54 - lx, ly - 0.22, 0.34 - ly);
          if (edge < 0.014) base -= 32;
        }

        // Slide-mounted safety red-dot indicator
        const dRed = Math.hypot((lx - 0.105) * 1.4, ly - 0.46);
        if (dRed < 0.032) {
          const dotBlend = Math.max(0, 1 - dRed / 0.032);
          setPx(x, y, 210 * dotBlend + base * (1 - dotBlend), 28, 28);
          continue;
        }

        // Subtle engraved rollmark band
        if (lx >= 0.38 && lx <= 0.72 && ly >= 0.56 && ly <= 0.62) {
          const txtTick =
            (x * 7 + y * 3) % 5 === 0 || ((x >> 1) % 3 === 0 && y % 2 === 0);
          if (txtTick && hash2d(x >> 1, y) > 0.35) base -= 24;
        }

        setPx(x, y, base * 0.99, base, base * 1.02);
      } else if (u >= 0.5 && v < 0.5) {
        // --- QUADRANT 2: INOX FRAME / DUSTCOVER / TRIGGER GUARD ---
        const lx = (u - 0.5) * 2.0;
        const ly = v * 2.0;
        const frameGrain =
          (hash2d(x, y) - 0.5) * 12 + (hash2d(x >> 1, y >> 1) - 0.5) * 8;
        const curveLight = Math.sin(ly * Math.PI) * 14;
        let base = 198 + curveLight + frameGrain + brushX * 0.25;

        if (Math.abs(ly - 0.68) < 0.025) base -= 18;
        const pin1 = Math.hypot(lx - 0.28, ly - 0.35);
        const pin2 = Math.hypot(lx - 0.52, ly - 0.3);
        if (pin1 < 0.035 || pin2 < 0.028) {
          base = Math.min(pin1, pin2) > 0.02 ? base - 45 : base + 12;
        }
        setPx(x, y, base * 0.99, base, base * 1.01);
      } else if (u < 0.5 && v >= 0.5) {
        // --- QUADRANT 3: EXPOSED BARREL (v:0.50..0.75) + MUZZLE BORE (v:0.75..1.00) ---
        if (v < 0.75) {
          const cy = Math.abs((v - 0.625) / 0.125);
          const sheen = Math.cos(cy * Math.PI * 0.5) * 44;
          const val = 200 + sheen + brushX * 0.8 + noise * 0.4;
          setPx(x, y, val * 0.99, val, val * 1.03);
        } else {
          // Muzzle crown centered at u=0.25, v=0.875 (radius u=0.20, v=0.105)
          const cx = (u - 0.25) / 0.2;
          const cy = (v - 0.875) / 0.105;
          const rad = Math.hypot(cx, cy);
          if (rad < 0.52) {
            const rifling = Math.sin(Math.atan2(cy, cx) * 6.0) * 6;
            const c = 16 + rad * 18 + rifling;
            setPx(x, y, c, c, c + 2);
          } else if (rad < 0.63) {
            const lip = 238 + (hash2d(x, y) - 0.5) * 10;
            setPx(x, y, lip, lip, lip);
          } else {
            const face = 204 + noise * 0.6;
            setPx(x, y, face * 0.99, face, face * 1.02);
          }
        }
      } else {
        // --- QUADRANT 4: CHECKERED BLACK GRIPS (u:0.50..0.83) + DARK STEEL HARDWARE (u:0.83..1.00) ---
        const lx = (u - 0.5) * 2.0;
        const ly = (v - 0.5) * 2.0;
        if (lx < 0.66) {
          const gx = lx / 0.66;
          let c = 34 + (hash2d(x, y) - 0.5) * 7;
          const inPanel = gx > 0.1 && gx < 0.9 && ly > 0.08 && ly < 0.92;
          if (inPanel) {
            const d1 = (((x + y) % 6) + 6) % 6;
            const d2 = (((x - y) % 6) + 6) % 6;
            const pyra = Math.min(d1, 5 - d1) + Math.min(d2, 5 - d2);
            c = 24 + pyra * 5.2 + (hash2d(x, y) - 0.5) * 4;
          }
          const dMed = Math.hypot((gx - 0.5) * 1.1, (ly - 0.58) * 0.85);
          if (dMed < 0.13) {
            c = dMed > 0.105 ? 92 : 28;
            if (dMed < 0.065) c = 56;
          }
          for (const sy of [0.21, 0.84]) {
            const ds = Math.hypot(gx - 0.5, ly - sy);
            if (ds < 0.068) {
              if (ds > 0.056) {
                setPx(x, y, 16, 16, 18);
              } else if (Math.abs(ly - sy) < 0.012 && ds < 0.044) {
                setPx(x, y, 22, 24, 26);
              } else {
                const sv = 210 - ds * 600 + brushX * 0.3;
                setPx(x, y, sv, sv, sv + 4);
              }
              c = -1;
              break;
            }
          }
          if (c >= 0) setPx(x, y, c, c, c + 2);
        } else {
          const c = 42 + Math.sin(ly * Math.PI) * 12 + noise * 0.6;
          setPx(x, y, c, c + 1, c + 4);
        }
      }
    }
  }

  return rgba;
}

// ============================================================================
// 3D Geometry Builder: Beretta 92FS Inox (`colt45_l0`)
// ============================================================================
type Vec3 = [number, number, number];
type Tri = { a: number; b: number; c: number };

class MeshBuilder {
  verts: Vec3[] = [];
  norms: Vec3[] = [];
  uvs: [number, number][] = [];
  tris: Tri[] = [];

  private static readonly AX = 0.048;
  private static readonly AY = 0.017;
  private static readonly AZ = 0.068;
  private static readonly YAW = -0.07347; // -4.21 deg in XY
  private static readonly CU = Math.cos(MeshBuilder.YAW);
  private static readonly SU = Math.sin(MeshBuilder.YAW);

  toWorld(gx: number, gy: number, gz: number): Vec3 {
    return [
      MeshBuilder.AX + gx * MeshBuilder.CU - gy * MeshBuilder.SU,
      MeshBuilder.AY + gx * MeshBuilder.SU + gy * MeshBuilder.CU,
      MeshBuilder.AZ + gz,
    ];
  }

  addQuad(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
    uv3: [number, number],
  ) {
    const w0 = this.toWorld(...p0);
    const w1 = this.toWorld(...p1);
    const w2 = this.toWorld(...p2);
    const w3 = this.toWorld(...p3);
    const ux = w1[0] - w0[0],
      uy = w1[1] - w0[1],
      uz = w1[2] - w0[2];
    const vx = w2[0] - w0[0],
      vy = w2[1] - w0[1],
      vz = w2[2] - w0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const norm: Vec3 = [nx, ny, nz];

    const i0 = this.verts.length;
    this.verts.push(w0, w1, w2, w3);
    this.norms.push(norm, norm, norm, norm);
    this.uvs.push(uv0, uv1, uv2, uv3);
    this.tris.push({ a: i0, b: i0 + 1, c: i0 + 2 });
    this.tris.push({ a: i0, b: i0 + 2, c: i0 + 3 });
  }

  addTri(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
  ) {
    const w0 = this.toWorld(...p0);
    const w1 = this.toWorld(...p1);
    const w2 = this.toWorld(...p2);
    const ux = w1[0] - w0[0],
      uy = w1[1] - w0[1],
      uz = w1[2] - w0[2];
    const vx = w2[0] - w0[0],
      vy = w2[1] - w0[1],
      vz = w2[2] - w0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const norm: Vec3 = [nx, ny, nz];

    const i0 = this.verts.length;
    this.verts.push(w0, w1, w2);
    this.norms.push(norm, norm, norm);
    this.uvs.push(uv0, uv1, uv2);
    this.tris.push({ a: i0, b: i0 + 1, c: i0 + 2 });
  }

  addSweptSection(
    gx0: number,
    ring0: [number, number][],
    gx1: number,
    ring1: [number, number][],
    uvSide: (tX: number, edgeIdx: number, endFlag: 0 | 1) => [number, number],
    capStart: boolean,
    capEnd: boolean,
    uvCap: (y: number, z: number) => [number, number],
  ) {
    const n = ring0.length;
    for (let i = 0; i < n; i++) {
      const ni = (i + 1) % n;
      const p0: Vec3 = [gx0, ring0[i][0], ring0[i][1]];
      const p1: Vec3 = [gx0, ring0[ni][0], ring0[ni][1]];
      const p2: Vec3 = [gx1, ring1[ni][0], ring1[ni][1]];
      const p3: Vec3 = [gx1, ring1[i][0], ring1[i][1]];
      this.addQuad(
        p0,
        p1,
        p2,
        p3,
        uvSide(0, i, 0),
        uvSide(0, i, 1),
        uvSide(1, i, 1),
        uvSide(1, i, 0),
      );
    }
    if (capStart && n >= 3) {
      for (let i = 1; i < n - 1; i++) {
        this.addTri(
          [gx0, ring0[0][0], ring0[0][1]],
          [gx0, ring0[i + 1][0], ring0[i + 1][1]],
          [gx0, ring0[i][0], ring0[i][1]],
          uvCap(ring0[0][0], ring0[0][1]),
          uvCap(ring0[i + 1][0], ring0[i + 1][1]),
          uvCap(ring0[i][0], ring0[i][1]),
        );
      }
    }
    if (capEnd && n >= 3) {
      for (let i = 1; i < n - 1; i++) {
        this.addTri(
          [gx1, ring1[0][0], ring1[0][1]],
          [gx1, ring1[i][0], ring1[i][1]],
          [gx1, ring1[i + 1][0], ring1[i + 1][1]],
          uvCap(ring1[0][0], ring1[0][1]),
          uvCap(ring1[i][0], ring1[i][1]),
          uvCap(ring1[i + 1][0], ring1[i + 1][1]),
        );
      }
    }
  }

  addBox(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
  ) {
    this.addQuad(
      [x0, y0, z0],
      [x0, y0, z1],
      [x0, y1, z1],
      [x0, y1, z0],
      [u0, v1],
      [u0, v0],
      [u1, v0],
      [u1, v1],
    );
    this.addQuad(
      [x1, y0, z0],
      [x1, y1, z0],
      [x1, y1, z1],
      [x1, y0, z1],
      [u0, v1],
      [u1, v1],
      [u1, v0],
      [u0, v0],
    );
    this.addQuad(
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y0, z1],
      [x0, y0, z1],
      [u0, v1],
      [u1, v1],
      [u1, v0],
      [u0, v0],
    );
    this.addQuad(
      [x1, y1, z0],
      [x0, y1, z0],
      [x0, y1, z1],
      [x1, y1, z1],
      [u1, v1],
      [u0, v1],
      [u0, v0],
      [u1, v0],
    );
    this.addQuad(
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    );
    this.addQuad(
      [x0, y1, z0],
      [x1, y1, z0],
      [x1, y0, z0],
      [x0, y0, z0],
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    );
  }
}

function buildBeretta92FsMesh(): MeshBuilder {
  const m = new MeshBuilder();

  const uvSlideSide = (lx: number, ly: number): [number, number] => [
    0.02 + lx * 0.46,
    0.02 + ly * 0.46,
  ];
  const uvFrame = (lx: number, ly: number): [number, number] => [
    0.52 + lx * 0.46,
    0.02 + ly * 0.46,
  ];
  const uvBarrel = (lx: number, ly: number): [number, number] => [
    0.02 + lx * 0.46,
    0.51 + ly * 0.23,
  ];
  const uvMuzzle = (lx: number, ly: number): [number, number] => [
    0.05 + lx * 0.4,
    0.77 + ly * 0.21,
  ];
  const uvGrip = (lx: number, ly: number): [number, number] => [
    0.53 + lx * 0.28,
    0.53 + ly * 0.44,
  ];
  const uvDark = (lx: number, ly: number): [number, number] => [
    0.85 + lx * 0.12,
    0.53 + ly * 0.44,
  ];

  // 1. SLIDE (Iconic Beretta 92FS Open-Top Slide)
  const rearSlideRing: [number, number][] = [
    [-0.0155, 0.0035],
    [-0.0155, 0.0235],
    [-0.0105, 0.034],
    [0.0105, 0.034],
    [0.0155, 0.0235],
    [0.0155, 0.0035],
  ];
  const mapSlideUv =
    (gx0: number, gx1: number) =>
    (tx: number, edge: number, ef: 0 | 1): [number, number] => {
      const gx = tx === 0 ? gx0 : gx1;
      const lx = gx / 0.214;
      const vyMap = [0.85, 0.28, 0.08, 0.08, 0.28, 0.85, 0.96];
      const ly = ef === 0 ? vyMap[edge] : vyMap[(edge + 1) % 6];
      return uvSlideSide(lx, ly);
    };
  m.addSweptSection(
    0.0,
    rearSlideRing,
    0.074,
    rearSlideRing,
    mapSlideUv(0.0, 0.074),
    true,
    true,
    (_y, z) =>
      uvSlideSide(
        0.02,
        Math.max(0.05, Math.min(0.95, 1 - (z - 0.003) / 0.031)),
      ),
  );

  for (const sgn of [-1, 1] as const) {
    const yOut = sgn * 0.0155;
    const yIn = sgn * 0.0095;
    m.addBox(
      0.074,
      0.194,
      Math.min(yOut, yIn),
      Math.max(yOut, yIn),
      0.0035,
      0.0175,
      0.2,
      0.44,
      0.26,
      0.42,
    );
  }

  const noseStart: [number, number][] = [
    [-0.0155, 0.0035],
    [-0.0155, 0.022],
    [-0.0095, 0.032],
    [0.0095, 0.032],
    [0.0155, 0.022],
    [0.0155, 0.0035],
  ];
  const noseTip: [number, number][] = [
    [-0.0142, 0.004],
    [-0.0142, 0.0205],
    [-0.0085, 0.03],
    [0.0085, 0.03],
    [0.0142, 0.0205],
    [0.0142, 0.004],
  ];
  m.addSweptSection(
    0.194,
    noseStart,
    0.214,
    noseTip,
    mapSlideUv(0.194, 0.214),
    true,
    true,
    (_y, z) =>
      uvSlideSide(0.45, Math.max(0.1, Math.min(0.9, 1 - (z - 0.003) / 0.03))),
  );

  // Slide-Mounted Ambidextrous Safety Levers
  for (const sgn of [-1, 1] as const) {
    const yA = sgn < 0 ? -0.019 : 0.0152;
    const yB = sgn < 0 ? -0.0152 : 0.019;
    m.addBox(0.009, 0.032, yA, yB, 0.0185, 0.026, 0.04, 0.1, 0.18, 0.24);
  }

  // 2. EXPOSED 4.9" INOX BARREL + MUZZLE CROWN + GUIDE ROD
  const B_SEG = 10;
  const B_CZ = 0.0205;
  const B_R = 0.0086;
  const barrelRing: [number, number][] = [];
  for (let i = 0; i < B_SEG; i++) {
    const a = (i / B_SEG) * Math.PI * 2;
    barrelRing.push([Math.sin(a) * B_R, B_CZ + Math.cos(a) * B_R]);
  }
  m.addSweptSection(
    0.074,
    barrelRing,
    0.232,
    barrelRing,
    (tx, edge, ef) =>
      uvBarrel(tx, Math.abs(Math.sin(((edge + ef) / B_SEG) * Math.PI))),
    false,
    true,
    (y, z) => uvMuzzle(0.5 + y / (B_R * 2.05), 0.5 - (z - B_CZ) / (B_R * 2.05)),
  );
  m.addBox(0.068, 0.104, -0.0092, 0.0092, 0.016, 0.0305, 0.04, 0.24, 0.52, 0.7);

  const rodRing: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rodRing.push([Math.sin(a) * 0.004, 0.0075 + Math.cos(a) * 0.004]);
  }
  m.addSweptSection(
    0.194,
    rodRing,
    0.217,
    rodRing,
    (tx) => uvBarrel(tx, 0.5),
    false,
    true,
    () => uvFrame(0.5, 0.5),
  );

  // 3. LOWER INOX FRAME, DUSTCOVER, BEAVERTAIL & CONTROLS
  const frameRear: [number, number][] = [
    [-0.0145, -0.016],
    [-0.0145, 0.0038],
    [0.0145, 0.0038],
    [0.0145, -0.016],
    [0.0095, -0.0205],
    [-0.0095, -0.0205],
  ];
  const frameNose: [number, number][] = [
    [-0.014, -0.013],
    [-0.014, 0.0038],
    [0.014, 0.0038],
    [0.014, -0.013],
    [0.009, -0.017],
    [-0.009, -0.017],
  ];
  m.addSweptSection(
    0.0,
    frameRear,
    0.205,
    frameNose,
    (tx, edge, ef) => uvFrame(tx, ((edge + ef) % 6) / 6),
    true,
    true,
    (y, z) => uvFrame(0.5 + y * 20, 0.5 + z * 20),
  );

  const btBack: [number, number][] = [
    [-0.0085, 0.003],
    [-0.0065, 0.0095],
    [0.0065, 0.0095],
    [0.0085, 0.003],
  ];
  const btRoot: [number, number][] = [
    [-0.0135, -0.012],
    [-0.0125, 0.004],
    [0.0125, 0.004],
    [0.0135, -0.012],
  ];
  m.addSweptSection(
    -0.02,
    btBack,
    0.002,
    btRoot,
    (tx, edge, ef) => uvFrame(tx * 0.2, ((edge + ef) % 4) / 4),
    true,
    false,
    () => uvFrame(0.2, 0.4),
  );

  // Left-side Takedown Lever & Slide Stop
  m.addBox(
    0.102,
    0.115,
    -0.0185,
    -0.0142,
    -0.0095,
    -0.002,
    0.62,
    0.72,
    0.25,
    0.38,
  );
  m.addBox(
    0.038,
    0.068,
    -0.0178,
    -0.0142,
    -0.002,
    0.0045,
    0.58,
    0.68,
    0.15,
    0.26,
  );

  // 4. HOOKED/ROUNDED BERETTA TRIGGER GUARD & CURVED TRIGGER
  const tgPts: [number, number][] = [
    [0.048, -0.02],
    [0.054, -0.046],
    [0.072, -0.054],
    [0.098, -0.052],
    [0.105, -0.036],
    [0.111, -0.016],
  ];
  const tgThick = 0.0052;
  const tgHalfW = 0.0055;
  for (let i = 0; i < tgPts.length - 1; i++) {
    const [x0, z0] = tgPts[i];
    const [x1, z1] = tgPts[i + 1];
    const dx = x1 - x0,
      dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (dz / len) * tgThick;
    const nz = (-dx / len) * tgThick;
    const p0L: Vec3 = [x0, -tgHalfW, z0];
    const p0Lo: Vec3 = [x0 + nx, -tgHalfW, z0 + nz];
    const p1L: Vec3 = [x1, -tgHalfW, z1];
    const p1Lo: Vec3 = [x1 + nx, -tgHalfW, z1 + nz];
    const p0R: Vec3 = [x0, tgHalfW, z0];
    const p0Ro: Vec3 = [x0 + nx, tgHalfW, z0 + nz];
    const p1R: Vec3 = [x1, tgHalfW, z1];
    const p1Ro: Vec3 = [x1 + nx, tgHalfW, z1 + nz];

    m.addQuad(
      p0Lo,
      p1Lo,
      p1L,
      p0L,
      uvFrame(0.3, 0.7),
      uvFrame(0.5, 0.7),
      uvFrame(0.5, 0.8),
      uvFrame(0.3, 0.8),
    );
    m.addQuad(
      p1Ro,
      p0Ro,
      p0R,
      p1R,
      uvFrame(0.5, 0.7),
      uvFrame(0.3, 0.7),
      uvFrame(0.3, 0.8),
      uvFrame(0.5, 0.8),
    );
    m.addQuad(
      p0Lo,
      p0Ro,
      p1Ro,
      p1Lo,
      uvFrame(0.3, 0.85),
      uvFrame(0.5, 0.85),
      uvFrame(0.5, 0.95),
      uvFrame(0.3, 0.95),
    );
    m.addQuad(
      p1L,
      p1R,
      p0R,
      p0L,
      uvFrame(0.3, 0.85),
      uvFrame(0.5, 0.85),
      uvFrame(0.5, 0.95),
      uvFrame(0.3, 0.95),
    );
  }
  m.addBox(
    0.072,
    0.081,
    -0.0028,
    0.0028,
    -0.036,
    -0.017,
    0.87,
    0.95,
    0.6,
    0.75,
  );
  m.addBox(
    0.076,
    0.086,
    -0.0028,
    0.0028,
    -0.044,
    -0.033,
    0.87,
    0.95,
    0.65,
    0.8,
  );

  // 5. GRIP & CHECKERED BLACK WRAPAROUND GRIP PANELS
  const gripRows: {
    gz: number;
    gxBack: number;
    gxFront: number;
    halfW: number;
  }[] = [
    { gz: -0.012, gxBack: -0.002, gxFront: 0.052, halfW: 0.0138 },
    { gz: -0.042, gxBack: -0.01, gxFront: 0.045, halfW: 0.0144 },
    { gz: -0.086, gxBack: -0.018, gxFront: 0.039, halfW: 0.0146 },
    { gz: -0.123, gxBack: -0.025, gxFront: 0.033, halfW: 0.014 },
  ];
  for (let i = 0; i < gripRows.length - 1; i++) {
    const r0 = gripRows[i];
    const r1 = gripRows[i + 1];
    const vTop = i / (gripRows.length - 1);
    const vBot = (i + 1) / (gripRows.length - 1);
    m.addQuad(
      [r1.gxBack, -r1.halfW, r1.gz],
      [r1.gxBack, r1.halfW, r1.gz],
      [r0.gxBack, r0.halfW, r0.gz],
      [r0.gxBack, -r0.halfW, r0.gz],
      uvFrame(0.15, vBot),
      uvFrame(0.35, vBot),
      uvFrame(0.35, vTop),
      uvFrame(0.15, vTop),
    );
    m.addQuad(
      [r0.gxFront, -r0.halfW, r0.gz],
      [r0.gxFront, r0.halfW, r0.gz],
      [r1.gxFront, r1.halfW, r1.gz],
      [r1.gxFront, -r1.halfW, r1.gz],
      uvFrame(0.55, vTop),
      uvFrame(0.75, vTop),
      uvFrame(0.75, vBot),
      uvFrame(0.55, vBot),
    );
    m.addQuad(
      [r0.gxBack, -r0.halfW, r0.gz],
      [r0.gxFront, -r0.halfW, r0.gz],
      [r1.gxFront, -r1.halfW, r1.gz],
      [r1.gxBack, -r1.halfW, r1.gz],
      uvFrame(0.2, vTop),
      uvFrame(0.7, vTop),
      uvFrame(0.7, vBot),
      uvFrame(0.2, vBot),
    );
    m.addQuad(
      [r0.gxFront, r0.halfW, r0.gz],
      [r0.gxBack, r0.halfW, r0.gz],
      [r1.gxBack, r1.halfW, r1.gz],
      [r1.gxFront, r1.halfW, r1.gz],
      uvFrame(0.7, vTop),
      uvFrame(0.2, vTop),
      uvFrame(0.2, vBot),
      uvFrame(0.7, vBot),
    );
  }
  const gEnd = gripRows[gripRows.length - 1];
  m.addQuad(
    [gEnd.gxBack, -gEnd.halfW, gEnd.gz],
    [gEnd.gxFront, -gEnd.halfW, gEnd.gz],
    [gEnd.gxFront, gEnd.halfW, gEnd.gz],
    [gEnd.gxBack, gEnd.halfW, gEnd.gz],
    uvDark(0, 0),
    uvDark(1, 0),
    uvDark(1, 1),
    uvDark(0, 1),
  );

  const panTopZ = -0.022,
    panBotZ = -0.118;
  const panB0 = -0.002,
    panF0 = 0.042;
  const panB1 = -0.02,
    panF1 = 0.029;
  for (const sgn of [-1, 1] as const) {
    const yIn = sgn * 0.0138;
    const yOut = sgn * 0.0166;
    if (sgn < 0) {
      m.addQuad(
        [panB0, yOut, panTopZ],
        [panF0, yOut, panTopZ],
        [panF1, yOut, panBotZ],
        [panB1, yOut, panBotZ],
        uvGrip(0.0, 0.0),
        uvGrip(1.0, 0.0),
        uvGrip(1.0, 1.0),
        uvGrip(0.0, 1.0),
      );
      m.addQuad(
        [panB0, yIn, panTopZ],
        [panF0, yIn, panTopZ],
        [panF0, yOut, panTopZ],
        [panB0, yOut, panTopZ],
        uvGrip(0, 0),
        uvGrip(1, 0),
        uvGrip(1, 0.08),
        uvGrip(0, 0.08),
      );
      m.addQuad(
        [panB1, yOut, panBotZ],
        [panF1, yOut, panBotZ],
        [panF1, yIn, panBotZ],
        [panB1, yIn, panBotZ],
        uvGrip(0, 0.92),
        uvGrip(1, 0.92),
        uvGrip(1, 1),
        uvGrip(0, 1),
      );
      m.addQuad(
        [panB0, yIn, panTopZ],
        [panB0, yOut, panTopZ],
        [panB1, yOut, panBotZ],
        [panB1, yIn, panBotZ],
        uvGrip(0, 0),
        uvGrip(0.08, 0),
        uvGrip(0.08, 1),
        uvGrip(0, 1),
      );
      m.addQuad(
        [panF0, yOut, panTopZ],
        [panF0, yIn, panTopZ],
        [panF1, yIn, panBotZ],
        [panF1, yOut, panBotZ],
        uvGrip(0.92, 0),
        uvGrip(1, 0),
        uvGrip(1, 1),
        uvGrip(0.92, 1),
      );
    } else {
      m.addQuad(
        [panF0, yOut, panTopZ],
        [panB0, yOut, panTopZ],
        [panB1, yOut, panBotZ],
        [panF1, yOut, panBotZ],
        uvGrip(1.0, 0.0),
        uvGrip(0.0, 0.0),
        uvGrip(0.0, 1.0),
        uvGrip(1.0, 1.0),
      );
      m.addQuad(
        [panF0, yIn, panTopZ],
        [panB0, yIn, panTopZ],
        [panB0, yOut, panTopZ],
        [panF0, yOut, panTopZ],
        uvGrip(1, 0),
        uvGrip(0, 0),
        uvGrip(0, 0.08),
        uvGrip(1, 0.08),
      );
      m.addQuad(
        [panF1, yOut, panBotZ],
        [panB1, yOut, panBotZ],
        [panB1, yIn, panBotZ],
        [panF1, yIn, panBotZ],
        uvGrip(1, 0.92),
        uvGrip(0, 0.92),
        uvGrip(0, 1),
        uvGrip(1, 1),
      );
      m.addQuad(
        [panB0, yOut, panTopZ],
        [panB0, yIn, panTopZ],
        [panB1, yIn, panBotZ],
        [panB1, yOut, panBotZ],
        uvGrip(0.08, 0),
        uvGrip(0, 0),
        uvGrip(0, 1),
        uvGrip(0.08, 1),
      );
      m.addQuad(
        [panF0, yIn, panTopZ],
        [panF0, yOut, panTopZ],
        [panF1, yOut, panBotZ],
        [panF1, yIn, panBotZ],
        uvGrip(1, 0),
        uvGrip(0.92, 0),
        uvGrip(0.92, 1),
        uvGrip(1, 1),
      );
    }
  }

  m.addBox(-0.023, 0.032, -0.013, 0.013, -0.13, -0.123, 0.87, 0.96, 0.55, 0.85);

  // 6. SIGHTS & EXTERNAL HAMMER
  m.addBox(
    0.005,
    0.017,
    -0.009,
    -0.0028,
    0.0338,
    0.0415,
    0.87,
    0.96,
    0.55,
    0.8,
  );
  m.addBox(0.005, 0.017, 0.0028, 0.009, 0.0338, 0.0415, 0.87, 0.96, 0.55, 0.8);
  m.addBox(0.005, 0.017, -0.009, 0.009, 0.0338, 0.0365, 0.87, 0.96, 0.55, 0.8);
  m.addBox(
    0.197,
    0.209,
    -0.0022,
    0.0022,
    0.0305,
    0.0405,
    0.87,
    0.96,
    0.55,
    0.8,
  );
  m.addBox(-0.012, 0.003, -0.0032, 0.0032, 0.014, 0.027, 0.87, 0.96, 0.55, 0.8);
  m.addBox(-0.016, -0.005, -0.0028, 0.0028, 0.023, 0.03, 0.87, 0.96, 0.55, 0.8);

  return m;
}

// ============================================================================
// RW Geometry Builder & WEAPONS.DFF Patcher (`colt45_l0`)
// ============================================================================
function buildGeometryChunk(mesh: MeshBuilder, texName: string): Uint8Array {
  const nVert = mesh.verts.length;
  const nTri = mesh.tris.length;
  const flags = 0x10074;

  let minX = 1e9,
    maxX = -1e9,
    minY = 1e9,
    maxY = -1e9,
    minZ = 1e9,
    maxZ = -1e9;
  for (const [x, y, z] of mesh.verts) {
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
  for (const [x, y, z] of mesh.verts) {
    const r = Math.hypot(x - cx, y - cy, z - cz);
    if (r > maxR) maxR = r;
  }

  const geomStructSize =
    28 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12 + nVert * 12;
  const gs = new Uint8Array(geomStructSize);
  const gdv = new DataView(gs.buffer);
  gdv.setUint32(0, flags, true);
  gdv.setUint32(4, nTri, true);
  gdv.setUint32(8, nVert, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, mesh.uvs[i][0], true);
    gdv.setFloat32(q + 4, mesh.uvs[i][1], true);
    q += 8;
  }
  for (const t of mesh.tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, 0, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }
  gdv.setFloat32(q, cx, true);
  gdv.setFloat32(q + 4, cy, true);
  gdv.setFloat32(q + 8, cz, true);
  gdv.setFloat32(q + 12, maxR, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 1, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, mesh.verts[i][0], true);
    gdv.setFloat32(q + 4, mesh.verts[i][1], true);
    gdv.setFloat32(q + 8, mesh.verts[i][2], true);
    q += 12;
  }
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, mesh.norms[i][0], true);
    gdv.setFloat32(q + 4, mesh.norms[i][1], true);
    gdv.setFloat32(q + 8, mesh.norms[i][2], true);
    q += 12;
  }

  // Match vanilla WEAPONS.DFF texture filter flags (0x1106 = LINEAR_MIP_LINEAR + wrap)
  const texStruct = new Uint8Array(4);
  new DataView(texStruct.buffer).setUint32(0, 0x00011106, true);
  const texChunk = rwChunk(
    0x06,
    concatBytes([
      rwChunk(0x01, texStruct),
      rwString(texName),
      rwString(""),
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );

  const matStruct = new Uint8Array(28);
  const mdv = new DataView(matStruct.buffer);
  mdv.setUint32(0, 0, true);
  matStruct[4] = 236;
  matStruct[5] = 240;
  matStruct[6] = 246;
  matStruct[7] = 255;
  mdv.setUint32(8, 0, true);
  mdv.setUint32(12, 1, true);
  mdv.setFloat32(16, 1.0, true);
  mdv.setFloat32(20, 0.35, true);
  mdv.setFloat32(24, 1.0, true);
  const matChunk = rwChunk(
    0x07,
    concatBytes([
      rwChunk(0x01, matStruct),
      texChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );

  const mlStruct = new Uint8Array(8);
  const mldv = new DataView(mlStruct.buffer);
  mldv.setUint32(0, 1, true);
  mldv.setInt32(4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concatBytes([rwChunk(0x01, mlStruct), matChunk]),
  );

  const idxCount = nTri * 3;
  const binMesh = new Uint8Array(12 + 8 + idxCount * 4);
  const bdv = new DataView(binMesh.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, 1, true);
  bdv.setUint32(8, idxCount, true);
  bdv.setUint32(12, idxCount, true);
  bdv.setUint32(16, 0, true);
  let bo = 20;
  for (const t of mesh.tris) {
    bdv.setUint32(bo, t.a, true);
    bdv.setUint32(bo + 4, t.b, true);
    bdv.setUint32(bo + 8, t.c, true);
    bo += 12;
  }

  const geomExtChunk = rwChunk(0x03, rwChunk(0x50e, binMesh));
  return rwChunk(
    0x0f,
    concatBytes([rwChunk(0x01, gs), matListChunk, geomExtChunk]),
  );
}

function patchWeaponsDffGeometry(
  weaponsDff: Uint8Array,
  targetFrameName: string,
  replacementGeomChunk: Uint8Array,
): Uint8Array {
  const dv = new DataView(
    weaponsDff.buffer,
    weaponsDff.byteOffset,
    weaponsDff.byteLength,
  );
  if (dv.getUint32(0, true) !== 0x10) {
    throw new Error("WEAPONS.DFF root chunk is not RW Clump (0x10)");
  }
  const clumpSize = dv.getUint32(4, true);
  const clumpVer = dv.getUint32(8, true);
  const clumpEnd = 12 + clumpSize;
  if (clumpEnd > weaponsDff.length) {
    throw new Error("Truncated WEAPONS.DFF clump");
  }

  const frameNames: string[] = [];
  let targetGeomIdx = -1;
  const topChunks: { type: number; ver: number; start: number; end: number }[] =
    [];

  let pos = 12;
  while (pos + 12 <= clumpEnd) {
    const type = dv.getUint32(pos, true);
    const size = dv.getUint32(pos + 4, true);
    const ver = dv.getUint32(pos + 8, true);
    const total = 12 + size;
    topChunks.push({ type, ver, start: pos, end: pos + total });

    if (type === 0x0e) {
      let fp = pos + 12;
      const flStructSize = dv.getUint32(fp + 4, true);
      const nFrames = dv.getUint32(fp + 12, true);
      fp += 12 + flStructSize;
      for (let i = 0; i < nFrames; i++) {
        const extSize = dv.getUint32(fp + 4, true);
        let ep = fp + 12;
        const extEnd = ep + extSize;
        let name = "";
        while (ep + 12 <= extEnd) {
          const et = dv.getUint32(ep, true);
          const esz = dv.getUint32(ep + 4, true);
          if (et === 0x0253f2fe) {
            name = readCStr(weaponsDff, ep + 12, esz);
          }
          ep += 12 + esz;
        }
        frameNames.push(name);
        fp += 12 + extSize;
      }
    } else if (type === 0x14) {
      const frameIdx = dv.getUint32(pos + 24, true);
      const geomIdx = dv.getUint32(pos + 28, true);
      if (
        frameNames[frameIdx]?.toLowerCase() === targetFrameName.toLowerCase()
      ) {
        targetGeomIdx = geomIdx;
      }
    }

    pos += total;
  }

  if (targetGeomIdx < 0) {
    throw new Error(
      `Could not find atomic for frame "${targetFrameName}" in WEAPONS.DFF`,
    );
  }

  const rebuiltClumpChildren: Uint8Array[] = [];
  let patchedGeomList = false;

  for (const ch of topChunks) {
    if (ch.type !== 0x1a) {
      rebuiltClumpChildren.push(weaponsDff.subarray(ch.start, ch.end));
      continue;
    }

    let gp = ch.start + 12;
    const glStructTotal = 12 + dv.getUint32(gp + 4, true);
    const numGeoms = dv.getUint32(gp + 12, true);
    const glParts: Uint8Array[] = [weaponsDff.subarray(gp, gp + glStructTotal)];
    gp += glStructTotal;

    for (let i = 0; i < numGeoms; i++) {
      const gSize = dv.getUint32(gp + 4, true);
      const gTotal = 12 + gSize;
      if (i === targetGeomIdx) {
        glParts.push(replacementGeomChunk);
        patchedGeomList = true;
      } else {
        glParts.push(weaponsDff.subarray(gp, gp + gTotal));
      }
      gp += gTotal;
    }

    rebuiltClumpChildren.push(rwChunk(0x1a, concatBytes(glParts), ch.ver));
  }

  if (!patchedGeomList) {
    throw new Error(
      `Target geometry index ${targetGeomIdx} out of range in WEAPONS.DFF`,
    );
  }

  return rwChunk(0x10, concatBytes(rebuiltClumpChildren), clumpVer);
}

// ============================================================================
// Software Preview Renderer (for visual inspection via view_file)
// ============================================================================
async function renderMeshPreviewPng(
  mesh: MeshBuilder,
  width = 512,
  height = 512,
): Promise<Uint8Array> {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 0] = 28;
    rgba[i * 4 + 1] = 32;
    rgba[i * 4 + 2] = 38;
    rgba[i * 4 + 3] = 255;
  }

  const atlasSize = 256;
  const atlas = renderColtAllInoxAtlas(atlasSize);

  const drawView = (
    vx0: number,
    vy0: number,
    vw: number,
    vh: number,
    project: (v: Vec3) => [number, number, number],
  ) => {
    const zbuf = new Float32Array(vw * vh);
    zbuf.fill(-1e9);

    const lightDir: Vec3 = [0.45, -0.45, 0.77];
    const projVerts = mesh.verts.map(project);

    for (const tri of mesh.tris) {
      const p0 = projVerts[tri.a],
        p1 = projVerts[tri.b],
        p2 = projVerts[tri.c];
      const minX = Math.max(0, Math.floor(Math.min(p0[0], p1[0], p2[0])));
      const maxX = Math.min(vw - 1, Math.ceil(Math.max(p0[0], p1[0], p2[0])));
      const minY = Math.max(0, Math.floor(Math.min(p0[1], p1[1], p2[1])));
      const maxY = Math.min(vh - 1, Math.ceil(Math.max(p0[1], p1[1], p2[1])));

      const area =
        (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
      if (Math.abs(area) < 0.05) continue;

      const n = mesh.norms[tri.a];
      const ndotl = Math.max(
        0,
        n[0] * lightDir[0] + n[1] * lightDir[1] + n[2] * lightDir[2],
      );
      const shade = 0.42 + 0.58 * ndotl;

      const u0 = mesh.uvs[tri.a][0],
        v0 = mesh.uvs[tri.a][1];
      const u1 = mesh.uvs[tri.b][0],
        v1 = mesh.uvs[tri.b][1];
      const u2 = mesh.uvs[tri.c][0],
        v2 = mesh.uvs[tri.c][1];

      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const sx = px + 0.5,
            sy = py + 0.5;
          const w0 =
            ((p1[0] - sx) * (p2[1] - sy) - (p2[0] - sx) * (p1[1] - sy)) / area;
          const w1 =
            ((p2[0] - sx) * (p0[1] - sy) - (p0[0] - sx) * (p2[1] - sy)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
          const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
          const zi = py * vw + px;
          if (z <= zbuf[zi]) continue;
          zbuf[zi] = z;

          const u = (((w0 * u0 + w1 * u1 + w2 * u2) % 1) + 1) % 1;
          const v = (((w0 * v0 + w1 * v1 + w2 * v2) % 1) + 1) % 1;
          const tx = Math.min(
            atlasSize - 1,
            Math.max(0, Math.floor(u * atlasSize)),
          );
          const ty = Math.min(
            atlasSize - 1,
            Math.max(0, Math.floor(v * atlasSize)),
          );
          const ao = (ty * atlasSize + tx) * 4;
          const po = ((vy0 + py) * width + (vx0 + px)) * 4;
          rgba[po + 0] = clampByte(atlas[ao + 0] * shade);
          rgba[po + 1] = clampByte(atlas[ao + 1] * shade);
          rgba[po + 2] = clampByte(atlas[ao + 2] * shade);
          rgba[po + 3] = 255;
        }
      }
    }
  };

  drawView(0, 0, width, height / 2, ([x, y, z]) => [
    80 + (x - 0.02) * 1450,
    170 - z * 1450,
    -y,
  ]);

  const yaw = 0.65,
    pitch = 0.58;
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  drawView(0, height / 2, width, height / 2, ([x, y, z]) => {
    const dx = x - 0.145,
      dy = y - 0.01,
      dz = z - 0.015;
    const rx = dx * cy - dy * sy;
    const ry = dx * sy + dy * cy;
    const rz = dz * cp - ry * sp;
    const depth = dz * sp + ry * cp;
    return [width * 0.5 + rx * 1450, height * 0.5 * 0.5 - rz * 1450, -depth];
  });

  return await encodePngRgba(width, height, rgba);
}

// ============================================================================
// Public Build Entrypoint
// ============================================================================
export async function buildBeretta92Fs(cwd: string): Promise<{
  dffBytes: number;
  miscBytes: number;
  triCount: number;
  vertCount: number;
}> {
  const gta3Dir = await resolveGta3Dir(cwd);

  const mesh = buildBeretta92FsMesh();
  const replacementGeom = buildGeometryChunk(mesh, "colt_all");
  const srcWeaponsPath = join(gta3Dir, "models", "Generic", "WEAPONS.DFF");
  const weaponsSrc = await Deno.readFile(srcWeaponsPath);
  const patchedWeapons = patchWeaponsDffGeometry(
    weaponsSrc,
    "colt45_l0",
    replacementGeom,
  );
  const outWeaponsPath = join(cwd, "data", "models", "Generic", "WEAPONS.DFF");
  await writeAtomic(outWeaponsPath, patchedWeapons);

  const srcMiscPath = join(gta3Dir, "models", "MISC.TXD");
  const outMiscPath = join(cwd, "data", "models", "MISC.TXD");
  const miscSrc = await Deno.readFile(srcMiscPath);
  const coltAllRgba = renderColtAllInoxAtlas(256);
  const patchedMisc = patchTxdReplacingTextures(
    miscSrc,
    new Map([
      [
        "colt_all",
        {
          name: "colt_all",
          width: 256,
          height: 256,
          rgba: coltAllRgba,
          opaque: true,
        },
      ],
    ]),
  );
  await writeAtomic(outMiscPath, patchedMisc);

  // Remove obsolete split-DFF override files if present
  for (const legacyPath of [
    join(cwd, "data", "models", "Generic", "colt45_inox.dff"),
    join(cwd, "data", "default.dat"),
  ]) {
    try {
      await Deno.remove(legacyPath);
    } catch {
      // Already absent
    }
  }

  return {
    dffBytes: patchedWeapons.length,
    miscBytes: patchedMisc.length,
    triCount: mesh.tris.length,
    vertCount: mesh.verts.length,
  };
}

export async function writeBerettaPreviews(outDir: string): Promise<void> {
  await ensureDir(outDir);
  const mesh = buildBeretta92FsMesh();
  const atlas = renderColtAllInoxAtlas(256);
  await Deno.writeFile(
    join(outDir, "beretta_colt_all.png"),
    await encodePngRgba(256, 256, atlas),
  );
  await Deno.writeFile(
    join(outDir, "beretta_mesh_preview.png"),
    await renderMeshPreviewPng(mesh, 512, 512),
  );
}

if (import.meta.main) {
  const cwd = Deno.cwd();
  const res = await buildBeretta92Fs(cwd);
  console.log(
    `Built Beretta 92FS Inox: WEAPONS.DFF (${res.dffBytes}B, colt45_l0 ${res.vertCount}v/${res.triCount}t), MISC.TXD (${res.miscBytes}B)`,
  );
}
