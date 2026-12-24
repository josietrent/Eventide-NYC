/**
 * build-graffiti-assets.ts
 *
 * Builds the custom graffiti tag decal model & building wall raycast index:
 *  - data/models/gta3.img/graffiti_tag.txd (256x256 alpha spray-paint tag)
 *  - data/models/gta3.img/graffiti_tag.dff (1.8m x 1.2m +Y-facing wall decal)
 *  - data/maps/generic.IDE                 (registers ID 3260 graffiti_tag)
 *  - data/CLEO/graffiti_walls.bin          (spatial-grid vertical wall index
 *    from docs/map_references/{portland,staunton,shoreside})
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";
import { buildRw33Txd } from "./build-menu-txd.ts";

const RW_VER = 0x0800ffff;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const GRAFFITI_TAG_ID = 3260;       // Zoey (Act 2: Ouroboros - Ch. 9 forest green / sky blue / black)
export const GRAFFITI_TAG_TONI_ID = 3261;  // Toni (Act 1: thorns + mandala + moth)
export const GRAFFITI_TAG_MARIE_ID = 3262; // Marie (Act 3: architect's compass & arch)
export const SPRAYCAN_MODEL_ID = 3274;     // Handheld aerosol spray can prop

// ============================================================================
// Binary Helpers
// ============================================================================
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

function rwChunk(type: number, payload: Uint8Array, ver = RW_VER): Uint8Array {
  const hdr = new Uint8Array(12);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, type >>> 0, true);
  dv.setUint32(4, payload.length >>> 0, true);
  dv.setUint32(8, ver >>> 0, true);
  return concat([hdr, payload]);
}

// ============================================================================
// 1. Procedural 256x256 Spray-Paint Graffiti Texture (RGBA) - Zoey Ouroboros
//    Color scheme from Book One, Ch. 9: forest green blouse, sky blue pants,
//    black camisole/lace/heels, jade bird pendant accent.
// ============================================================================
function createGraffitiRgba(): Uint8Array {
  const { rgba, rand, blendPixel, drawStroke, fillDisc } =
    createCanvasPainter(0x517cc1b7);
  const cx = 128;
  const cy = 126;
  const R = 74;

  // Sky-blue spray halo behind the ouroboros ring
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const hx = cx + Math.cos(a) * R + (rand() - 0.5) * 14;
    const hy = cy + Math.sin(a) * R + (rand() - 0.5) * 14;
    for (let s = 0; s < 3; s++) {
      fillDisc(
        hx + (rand() - 0.5) * 16,
        hy + (rand() - 0.5) * 16,
        14 + rand() * 14,
        118,
        196,
        242,
        28,
      );
    }
  }

  // Serpent body ring: starts just past the jaws (angle 0.08 rad) and coils
  // almost full circle into the mouth at angle -0.08 rad (right side, 3 o'clock).
  const SEGS = 120;
  const startA = 0.08;
  const endA = Math.PI * 2 - 0.08;
  const pts: { x: number; y: number; r: number; t: number }[] = [];
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS;
    const a = startA + (endA - startA) * t;
    const wave = Math.sin(t * Math.PI * 10) * 3.5 * (1 - t * 0.4);
    const rad = R + wave;
    const thick = t < 0.1 ? 12 + t * 20 : 14 * (1 - t * 0.65) + 3.5;
    pts.push({
      x: cx + Math.cos(a) * rad,
      y: cy + Math.sin(a) * rad,
      r: thick,
      t,
    });
  }

  // Pass 1: Bold black spray outline
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    drawStroke(p0.x, p0.y, p1.x, p1.y, p0.r + 4.5, 14, 16, 20, 240);
  }

  // Pass 2: Forest-green main body
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    drawStroke(p0.x, p0.y, p1.x, p1.y, p0.r, 28, 122, 68, 245);
  }

  // Pass 3: Sky-blue inner belly / dorsal highlight stripe
  for (let i = 2; i < pts.length - 6; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const a0 = startA + (endA - startA) * p0.t;
    const a1 = startA + (endA - startA) * p1.t;
    const off = p0.r * 0.25;
    drawStroke(
      p0.x - Math.cos(a0) * off,
      p0.y - Math.sin(a0) * off,
      p1.x - Math.cos(a1) * off,
      p1.y - Math.sin(a1) * off,
      Math.max(2.2, p0.r * 0.42),
      125,
      206,
      248,
      225,
    );
  }

  // Pass 4: Black scale bands / cross-ribs along the coils
  for (let i = 6; i < pts.length - 8; i += 5) {
    const p = pts[i];
    const a = startA + (endA - startA) * p.t;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    const span = p.r * 0.85;
    drawStroke(
      p.x - nx * span,
      p.y - ny * span,
      p.x + nx * span,
      p.y + ny * span,
      1.6,
      14,
      16,
      20,
      195,
    );
  }

  // Serpent head at 3 o'clock biting its own tail
  const hx = cx + R + 2;
  const hy = cy - 4;
  fillDisc(hx, hy - 8, 20, 14, 16, 20, 245);
  drawStroke(hx - 8, hy - 14, hx + 6, hy - 30, 9, 14, 16, 20, 245);
  drawStroke(hx - 14, hy + 2, hx - 2, hy + 16, 7, 14, 16, 20, 245);
  fillDisc(hx, hy - 8, 15, 28, 122, 68, 248);
  drawStroke(hx - 7, hy - 13, hx + 5, hy - 27, 5.5, 28, 122, 68, 248);
  drawStroke(hx - 13, hy + 2, hx - 2, hy + 14, 4.5, 34, 142, 82, 248);
  drawStroke(hx - 4, hy - 18, hx + 4, hy - 26, 2.5, 130, 210, 250, 235);
  drawStroke(hx + 4, hy - 20, hx + 1, hy - 11, 1.8, 225, 244, 255, 245);
  drawStroke(hx - 5, hy - 17, hx - 5, hy - 9, 1.6, 225, 244, 255, 240);
  fillDisc(hx + 6, hy - 12, 4.5, 14, 16, 20, 250);
  fillDisc(hx + 6, hy - 12, 2.8, 72, 228, 160, 255);

  // Paint drips from the bottom of the ring
  const drips = [82, 108, 136, 164, 194];
  for (const dx of drips) {
    const dyBase = cy + Math.sqrt(Math.max(0, R * R - (dx - cx) * (dx - cx))) + 8;
    const len = 18 + Math.floor(rand() * 28);
    drawStroke(
      dx,
      dyBase,
      dx + (rand() - 0.5) * 2,
      dyBase + len,
      2.2,
      28,
      122,
      68,
      210,
    );
  }

  // Fine overspray speckles in forest green & sky blue
  for (let i = 0; i < 420; i++) {
    const sx = Math.floor(24 + rand() * 208);
    const sy = Math.floor(24 + rand() * 208);
    if (rand() < 0.5) {
      blendPixel(sx, sy, 125, 206, 248, 95 + Math.floor(rand() * 115));
    } else {
      blendPixel(sx, sy, 34, 140, 78, 95 + Math.floor(rand() * 115));
    }
  }

  return rgba;
}

function createCanvasPainter(seedInit: number) {
  const W = 256;
  const H = 256;
  const rgba = new Uint8Array(W * H * 4);
  let seed = seedInit >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  const blendPixel = (
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ) => {
    if (x < 0 || x >= W || y < 0 || y >= H || a <= 0) return;
    const idx = (y * W + x) * 4;
    const sa = a / 255;
    const da = rgba[idx + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    rgba[idx + 0] = Math.round(
      (r * sa + rgba[idx + 0] * da * (1 - sa)) / outA,
    );
    rgba[idx + 1] = Math.round(
      (g * sa + rgba[idx + 1] * da * (1 - sa)) / outA,
    );
    rgba[idx + 2] = Math.round(
      (b * sa + rgba[idx + 2] * da * (1 - sa)) / outA,
    );
    rgba[idx + 3] = Math.round(outA * 255);
  };
  const drawStroke = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ) => {
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - radius - 2));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + radius + 2));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - radius - 2));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + radius + 2));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        let t = 0;
        if (lenSq > 0.0001) {
          t = ((px - x0) * dx + (py - y0) * dy) / lenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const dist = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
        if (dist <= radius + 1.0) {
          const cov = Math.max(0, Math.min(1, radius + 0.5 - dist));
          blendPixel(px, py, r, g, b, Math.round(a * cov));
        }
      }
    }
  };
  const fillDisc = (
    cx: number,
    cy: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ) => drawStroke(cx, cy, cx, cy, radius, r, g, b, a);
  return { W, H, rgba, rand, blendPixel, drawStroke, fillDisc };
}

// Toni's tag: knotted black thorns framing a mandala spiral with a lone moth
function createToniGraffitiRgba(): Uint8Array {
  const { rgba, rand, blendPixel, drawStroke, fillDisc } =
    createCanvasPainter(0x7041c0de);
  const cx = 128;
  const cy = 128;

  // Soft ink-wash backdrop so black thorns & bone-white mandala pop on any wall
  for (let py = 18; py < 238; py++) {
    for (let px = 18; px < 238; px++) {
      const d = Math.hypot(px - cx, py - cy);
      if (d < 108) {
        const t = 1 - d / 108;
        blendPixel(px, py, 24, 16, 28, Math.round(135 * t * t));
      }
    }
  }

  // Webbing mandala spirals radiating outward (bone-cream & muted crimson)
  const spokes = 12;
  for (let s = 0; s < spokes; s++) {
    const baseA = (s / spokes) * Math.PI * 2;
    let px0 = cx + Math.cos(baseA) * 20;
    let py0 = cy + Math.sin(baseA) * 20;
    for (let step = 1; step <= 18; step++) {
      const r = 20 + step * 4.2;
      const a = baseA + step * 0.12;
      const px1 = cx + Math.cos(a) * r;
      const py1 = cy + Math.sin(a) * r;
      drawStroke(px0, py0, px1, py1, 1.5, 226, 214, 198, 175);
      // Mirror spiral for mandala webbing
      const ma = baseA - step * 0.12;
      const mx1 = cx + Math.cos(ma) * r;
      const my1 = cy + Math.sin(ma) * r;
      const maPrev = baseA - (step - 1) * 0.12;
      const rPrev = 20 + (step - 1) * 4.2;
      drawStroke(
        cx + Math.cos(maPrev) * rPrev,
        cy + Math.sin(maPrev) * rPrev,
        mx1,
        my1,
        1.3,
        175,
        52,
        74,
        150,
      );
      px0 = px1;
      py0 = py1;
    }
  }

  // Concentric mandala rings
  for (const ringR of [44, 68, 92]) {
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      drawStroke(
        cx + Math.cos(a0) * ringR,
        cy + Math.sin(a0) * ringR,
        cx + Math.cos(a1) * ringR,
        cy + Math.sin(a1) * ringR,
        ringR === 92 ? 2.6 : 1.6,
        ringR === 92 ? 16 : 228,
        ringR === 92 ? 14 : 216,
        ringR === 92 ? 20 : 200,
        ringR === 92 ? 235 : 170,
      );
    }
  }

  // Knotted black thorns around the outer cuff/ring
  const thornCount = 16;
  for (let i = 0; i < thornCount; i++) {
    const a = (i / thornCount) * Math.PI * 2;
    const tx = cx + Math.cos(a) * 92;
    const ty = cy + Math.sin(a) * 92;
    const outA = a + (i % 2 === 0 ? 0.35 : -0.35);
    const tipX = cx + Math.cos(outA) * 112;
    const tipY = cy + Math.sin(outA) * 112;
    drawStroke(tx, ty, tipX, tipY, 2.2, 14, 12, 18, 245);
    // Knot cross-wrap
    fillDisc(tx, ty, 3.6, 18, 14, 22, 240);
  }

  // Lone moth inked boldly across the center
  // Upper & lower wings (symmetrical)
  const wingDiscs: [number, number, number][] = [
    [-26, -12, 20],
    [26, -12, 20],
    [-40, -18, 14],
    [40, -18, 14],
    [-20, 14, 14],
    [20, 14, 14],
  ];
  for (const [ox, oy, rad] of wingDiscs) {
    fillDisc(cx + ox, cy + oy, rad + 2.5, 226, 214, 198, 220); // pale halo
    fillDisc(cx + ox, cy + oy, rad, 18, 15, 22, 245);         // black ink
  }
  // Wing eye-spots (muted crimson & bone)
  for (const sx of [-1, 1]) {
    fillDisc(cx + sx * 29, cy - 14, 6.2, 178, 42, 62, 225);
    fillDisc(cx + sx * 29, cy - 14, 2.6, 238, 228, 210, 235);
  }
  // Moth thorax & abdomen + feathery antennae
  drawStroke(cx, cy - 18, cx, cy + 24, 5.2, 226, 214, 198, 210);
  drawStroke(cx, cy - 18, cx, cy + 24, 3.8, 14, 12, 18, 255);
  drawStroke(cx - 2, cy - 18, cx - 14, cy - 38, 1.6, 14, 12, 18, 245);
  drawStroke(cx + 2, cy - 18, cx + 14, cy - 38, 1.6, 14, 12, 18, 245);

  // Fine black ink splatter
  for (let i = 0; i < 320; i++) {
    const a = rand() * Math.PI * 2;
    const r = 75 + rand() * 44;
    blendPixel(
      Math.round(cx + Math.cos(a) * r),
      Math.round(cy + Math.sin(a) * r),
      18,
      14,
      22,
      100 + Math.floor(rand() * 120),
    );
  }
  return rgba;
}

// Marie's tag: Architect's Compass & Arch (Blueprint Style)
function createMarieGraffitiRgba(): Uint8Array {
  const { rgba, rand, blendPixel, drawStroke, fillDisc } =
    createCanvasPainter(0x4a41e001);
  const cx = 128;

  // Faint blueprint wash & drafting grid lines
  for (let py = 26; py <= 228; py++) {
    for (let px = 26; px <= 230; px++) {
      const dx = (px - cx) / 102;
      const dy = (py - 128) / 100;
      const d = dx * dx + dy * dy;
      if (d < 1.0) {
        blendPixel(px, py, 14, 54, 96, Math.round(115 * (1 - d)));
      }
    }
  }
  for (let g = 44; g <= 212; g += 28) {
    drawStroke(40, g, 216, g, 0.8, 72, 216, 255, 55);
    drawStroke(g, 34, g, 222, 0.8, 72, 216, 255, 55);
  }

  // Blueprint dimension baseline & tick marks
  drawStroke(36, 206, 220, 206, 2.2, 16, 28, 46, 220);
  drawStroke(36, 206, 220, 206, 1.4, 72, 216, 255, 235);
  for (let tx = 44; tx <= 212; tx += 24) {
    drawStroke(tx, 199, tx, 213, 1.3, 72, 216, 255, 215);
  }

  // Pointed Gothic/Stone Arch + Keystone
  const archPts: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const x = 66 + t * (cx - 66);
    const y = 196 - Math.sin(t * Math.PI * 0.5) * 124;
    archPts.push([x, y]);
  }
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const x = cx + t * (190 - cx);
    const y = 72 + (1 - Math.cos(t * Math.PI * 0.5)) * 124;
    archPts.push([x, y]);
  }
  for (let i = 0; i < archPts.length - 1; i++) {
    const [x0, y0] = archPts[i];
    const [x1, y1] = archPts[i + 1];
    drawStroke(x0, y0, x1, y1, 5.2, 14, 24, 42, 230);
    drawStroke(x0, y0, x1, y1, 3.0, 238, 248, 255, 245);
  }
  // Arch pillars
  for (const px of [66, 190]) {
    drawStroke(px, 196, px, 206, 5.2, 14, 24, 42, 230);
    drawStroke(px, 196, px, 206, 3.0, 238, 248, 255, 245);
  }
  // Keystone wedge at apex
  drawStroke(cx - 10, 62, cx + 10, 62, 3.5, 72, 216, 255, 240);
  drawStroke(cx - 10, 62, cx, 78, 2.5, 72, 216, 255, 240);
  drawStroke(cx + 10, 62, cx, 78, 2.5, 72, 216, 255, 240);

  // Architectural drafting compass straddling the arch
  drawStroke(cx, 32, 84, 192, 5.0, 14, 24, 42, 230);
  drawStroke(cx, 32, 172, 192, 5.0, 14, 24, 42, 230);
  drawStroke(cx, 32, 84, 192, 2.8, 72, 216, 255, 245);
  drawStroke(cx, 32, 172, 192, 2.8, 72, 216, 255, 245);
  fillDisc(cx, 34, 7.5, 14, 24, 42, 240);
  fillDisc(cx, 34, 5.0, 238, 248, 255, 250);
  // Compass crossbar arc
  drawStroke(98, 120, 158, 120, 2.2, 72, 216, 255, 220);

  // Stylized 'M' monogram inside the arch
  const mStrokes: [number, number, number, number][] = [
    [98, 184, 98, 134],
    [98, 134, cx, 164],
    [cx, 164, 158, 134],
    [158, 134, 158, 184],
  ];
  for (const [x0, y0, x1, y1] of mStrokes) {
    drawStroke(x0, y0, x1, y1, 5.5, 14, 24, 42, 235);
    drawStroke(x0, y0, x1, y1, 3.2, 120, 242, 255, 245);
  }

  // Fine blueprint chalk/spray mist
  for (let i = 0; i < 360; i++) {
    const sx = Math.floor(30 + rand() * 196);
    const sy = Math.floor(28 + rand() * 196);
    blendPixel(sx, sy, 90, 224, 255, 85 + Math.floor(rand() * 105));
  }
  return rgba;
}

// ============================================================================
// 2. RenderWare 3.3 Vertical Wall Quad DFF (+Y facing)
// ============================================================================
function buildMaterialChunk(texName: string): Uint8Array {
  const matStruct = concat([
    u32(0),
    u32(0xffffffff),
    u32(0),
    u32(1), // isTextured
    f32s([1.0, 1.0, 1.0]),
  ]);
  const texStruct = u32(0x1102); // linear filter + wrap
  const nameBytes = concat([enc.encode(texName), new Uint8Array([0])]);
  const padLen = (4 - (nameBytes.length % 4)) % 4;
  const paddedName = concat([nameBytes, new Uint8Array(padLen)]);
  const emptyStr = new Uint8Array([0, 0, 0, 0]);
  const texChunk = rwChunk(
    0x06,
    concat([
      rwChunk(0x01, texStruct),
      rwChunk(0x02, paddedName),
      rwChunk(0x02, emptyStr),
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
  return rwChunk(
    0x07,
    concat([
      rwChunk(0x01, matStruct),
      texChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

function buildGraffitiQuadDff(texName = "graffiti_tag"): Uint8Array {
  // 1.8m wide x 1.2m tall vertical quad at Y = 0, facing +Y (outward normal)
  const hw = 0.9;
  const hh = 0.6;
  const verts: [number, number, number][] = [
    [-hw, 0.0, hh],  // 0: top-left (facing +Y from outside: +X is left, -X is right)
    [hw, 0.0, hh],   // 1: top-right
    [hw, 0.0, -hh],  // 2: bottom-right
    [-hw, 0.0, -hh], // 3: bottom-left
  ];
  const uvs: [number, number][] = [
    [1.0, 0.0],
    [0.0, 0.0],
    [0.0, 1.0],
    [1.0, 1.0],
  ];
  // Double-sided quad so it is never backface-culled
  const tris = [
    { a: 0, b: 3, c: 2, mat: 0 },
    { a: 0, b: 2, c: 1, mat: 0 },
    { a: 0, b: 2, c: 3, mat: 0 },
    { a: 0, b: 1, c: 2, mat: 0 },
  ];

  const nVert = verts.length;
  const nTri = tris.length;
  const geomStructSize =
    28 + nVert * 4 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12;
  const geomStruct = new Uint8Array(geomStructSize);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, 0x0001002c, true); // prelit + textured + tristrip/positions
  gdv.setUint32(4, nTri, true);
  gdv.setUint32(8, nVert, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nVert; i++) {
    gdv.setUint32(q, 0xffffffff, true);
    q += 4;
  }
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, uvs[i][0], true);
    gdv.setFloat32(q + 4, uvs[i][1], true);
    q += 8;
  }
  for (const t of tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }
  gdv.setFloat32(q, 0.0, true);
  gdv.setFloat32(q + 4, 0.0, true);
  gdv.setFloat32(q + 8, 0.0, true);
  gdv.setFloat32(q + 12, Math.hypot(hw, hh), true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, verts[i][0], true);
    gdv.setFloat32(q + 4, verts[i][1], true);
    gdv.setFloat32(q + 8, verts[i][2], true);
    q += 12;
  }

  const matListStruct = new Uint8Array(8);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 1, true);
  mldv.setInt32(4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, matListStruct), buildMaterialChunk(texName)]),
  );

  const indices = [
    tris[0].a, tris[0].b, tris[0].c,
    tris[1].a, tris[1].b, tris[1].c,
    tris[2].a, tris[2].b, tris[2].c,
    tris[3].a, tris[3].b, tris[3].c,
  ];
  const binMeshBytes = new Uint8Array(12 + 8 + indices.length * 4);
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, 1, true);
  bdv.setUint32(8, indices.length, true);
  bdv.setUint32(12, indices.length, true);
  bdv.setUint32(16, 0, true);
  for (let i = 0; i < indices.length; i++) {
    bdv.setUint32(20 + i * 4, indices[i], true);
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );
  const geometryChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]),
  );
  const geomListChunk = rwChunk(
    0x1a,
    concat([rwChunk(0x01, u32(1)), geometryChunk]),
  );

  const frameStruct = concat([
    u32(1),
    f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    u32(0xffffffff),
    u32(0),
  ]);
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode("graffiti_tag")));
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, frameStruct), frameExt]),
  );

  const atomicStruct = concat([u32(0), u32(0), u32(5), u32(0)]);
  const atomicExt = rwChunk(0x03, rwChunk(0x120, u32(0)));
  const atomicChunk = rwChunk(
    0x14,
    concat([rwChunk(0x01, atomicStruct), atomicExt]),
  );

  return rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(1)),
      frameListChunk,
      geomListChunk,
      atomicChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

function createSprayCanRgba(): Uint8Array {
  const W = 128;
  const H = 128;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      let r = 24, g = 26, b = 30; // matte dark charcoal can body
      if (y < 22) {
        // White/cream spray nozzle tip
        r = 232; g = 235; b = 238;
        if (y >= 6 && y <= 14 && x >= 56 && x <= 72) {
          r = 20; g = 20; b = 22; // nozzle orifice
        }
      } else if (y < 42) {
        // Metallic silver shoulder & rim
        const sheen = Math.round(18 * Math.sin((x / W) * Math.PI * 2));
        r = 178 + sheen; g = 184 + sheen; b = 192 + sheen;
      } else if (y >= 54 && y <= 98) {
        // Teal & white street-art label band
        r = 32; g = 148; b = 152;
        if (y >= 70 && y <= 82) {
          r = 235; g = 240; b = 244;
        }
      } else if (y > 118) {
        // Silver bottom rim
        r = 155; g = 160; b = 168;
      }
      rgba[idx] = Math.max(0, Math.min(255, r));
      rgba[idx + 1] = Math.max(0, Math.min(255, g));
      rgba[idx + 2] = Math.max(0, Math.min(255, b));
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function buildSprayCanDff(): Uint8Array {
  // Aerosol spray can pickup (~0.86m tall, ~0.16m radius), grip centered around Z=0,
  // nozzle pointing +Z so SRhand palm orientation points the can upward/forward.
  // Handheld prop is scaled down in Graffiti.cpp.
  const scale = 5.0;
  const sides = 10;
  const rings: { z: number; r: number; v: number }[] = [
    { z: -0.075 * scale, r: 0.001 * scale, v: 0.98 }, // bottom cap center
    { z: -0.075 * scale, r: 0.032 * scale, v: 0.95 }, // bottom rim
    { z: 0.045 * scale, r: 0.032 * scale, v: 0.34 },  // main body top
    { z: 0.072 * scale, r: 0.016 * scale, v: 0.20 },  // tapered dome
    { z: 0.074 * scale, r: 0.011 * scale, v: 0.16 },  // nozzle base
    { z: 0.098 * scale, r: 0.011 * scale, v: 0.04 },  // nozzle top
    { z: 0.098 * scale, r: 0.001 * scale, v: 0.01 },  // nozzle top center
  ];

  const verts: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  for (const ring of rings) {
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      verts.push([Math.cos(a) * ring.r, Math.sin(a) * ring.r, ring.z]);
      uvs.push([i / sides, ring.v]);
    }
  }

  const stride = sides + 1;
  const tris: { a: number; b: number; c: number; mat: number }[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const i0 = r * stride + i;
      const i1 = i0 + 1;
      const i2 = (r + 1) * stride + i;
      const i3 = i2 + 1;
      tris.push({ a: i0, b: i1, c: i3, mat: 0 });
      tris.push({ a: i0, b: i3, c: i2, mat: 0 });
    }
  }

  const nVert = verts.length;
  const nTri = tris.length;
  const geomStructSize =
    28 + nVert * 4 + nVert * 8 + nTri * 8 + 16 + 8 + nVert * 12;
  const geomStruct = new Uint8Array(geomStructSize);
  const gdv = new DataView(geomStruct.buffer);
  gdv.setUint32(0, 0x0001002c, true);
  gdv.setUint32(4, nTri, true);
  gdv.setUint32(8, nVert, true);
  gdv.setUint32(12, 1, true);
  gdv.setFloat32(16, 1.0, true);
  gdv.setFloat32(20, 1.0, true);
  gdv.setFloat32(24, 1.0, true);

  let q = 28;
  for (let i = 0; i < nVert; i++) {
    gdv.setUint32(q, 0xffffffff, true);
    q += 4;
  }
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, uvs[i][0], true);
    gdv.setFloat32(q + 4, uvs[i][1], true);
    q += 8;
  }
  for (const t of tris) {
    gdv.setUint16(q, t.b, true);
    gdv.setUint16(q + 2, t.a, true);
    gdv.setUint16(q + 4, t.mat, true);
    gdv.setUint16(q + 6, t.c, true);
    q += 8;
  }
  gdv.setFloat32(q, 0.0, true);
  gdv.setFloat32(q + 4, 0.0, true);
  gdv.setFloat32(q + 8, 0.01 * scale, true);
  gdv.setFloat32(q + 12, 0.12 * scale, true);
  gdv.setUint32(q + 16, 1, true);
  gdv.setUint32(q + 20, 0, true);
  q += 24;
  for (let i = 0; i < nVert; i++) {
    gdv.setFloat32(q, verts[i][0], true);
    gdv.setFloat32(q + 4, verts[i][1], true);
    gdv.setFloat32(q + 8, verts[i][2], true);
    q += 12;
  }

  const matListStruct = new Uint8Array(8);
  const mldv = new DataView(matListStruct.buffer);
  mldv.setUint32(0, 1, true);
  mldv.setInt32(4, -1, true);
  const matListChunk = rwChunk(
    0x08,
    concat([rwChunk(0x01, matListStruct), buildMaterialChunk("spraycan")]),
  );

  const indices: number[] = [];
  for (const t of tris) indices.push(t.a, t.b, t.c);
  const binMeshBytes = new Uint8Array(12 + 8 + indices.length * 4);
  const bdv = new DataView(binMeshBytes.buffer);
  bdv.setUint32(0, 0, true);
  bdv.setUint32(4, 1, true);
  bdv.setUint32(8, indices.length, true);
  bdv.setUint32(12, indices.length, true);
  bdv.setUint32(16, 0, true);
  for (let i = 0; i < indices.length; i++) {
    bdv.setUint32(20 + i * 4, indices[i], true);
  }

  const geomExtChunk = rwChunk(
    0x03,
    concat([rwChunk(0x50e, binMeshBytes), rwChunk(0x105, u32(0))]),
  );
  const geometryChunk = rwChunk(
    0x0f,
    concat([rwChunk(0x01, geomStruct), matListChunk, geomExtChunk]),
  );
  const geomListChunk = rwChunk(
    0x1a,
    concat([rwChunk(0x01, u32(1)), geometryChunk]),
  );

  const frameStruct = concat([
    u32(1),
    f32s([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    u32(0xffffffff),
    u32(0),
  ]);
  const frameExt = rwChunk(0x03, rwChunk(0x0253f2fe, enc.encode("spraycan")));
  const frameListChunk = rwChunk(
    0x0e,
    concat([rwChunk(0x01, frameStruct), frameExt]),
  );

  const atomicStruct = concat([u32(0), u32(0), u32(5), u32(0)]);
  const atomicExt = rwChunk(0x03, rwChunk(0x120, u32(0)));
  const atomicChunk = rwChunk(
    0x14,
    concat([rwChunk(0x01, atomicStruct), atomicExt]),
  );

  return rwChunk(
    0x10,
    concat([
      rwChunk(0x01, u32(1)),
      frameListChunk,
      geomListChunk,
      atomicChunk,
      rwChunk(0x03, new Uint8Array(0)),
    ]),
  );
}

// ============================================================================
// 3. Building Wall Spatial-Grid Index from Map References
// ============================================================================
interface ColEntry {
  name: string;
  boxes: { min: [number, number, number]; max: [number, number, number] }[];
  verts: [number, number, number][];
  faces: number[][];
}

interface WallTri {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
}

function rotateByIplQuat(
  vx: number,
  vy: number,
  vz: number,
  rx: number,
  ry: number,
  rz: number,
  rw: number,
): [number, number, number] {
  // GTA III IPL stores conjugate quaternion, so local->world uses (-rx, -ry, -rz, rw)
  const qx = -rx;
  const qy = -ry;
  const qz = -rz;
  const qw = rw;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

async function buildWallIndex(cwd: string): Promise<Uint8Array> {
  const zones: { dir: string; prefix: string }[] = [
    { dir: "portland", prefix: "INDUSTNE" },
    { dir: "portland", prefix: "INDUSTNW" },
    { dir: "portland", prefix: "INDUSTSE" },
    { dir: "portland", prefix: "INDUSTSW" },
    { dir: "staunton", prefix: "COMNbtm" },
    { dir: "staunton", prefix: "COMNtop" },
    { dir: "staunton", prefix: "COMSE" },
    { dir: "staunton", prefix: "COMSW" },
    { dir: "shoreside", prefix: "LANDne" },
    { dir: "shoreside", prefix: "LANDsw" },
  ];

  const colMap = new Map<string, ColEntry>();
  for (const z of zones) {
    const colPath = join(
      cwd,
      "docs",
      "map_references",
      z.dir,
      `${z.prefix}.col.jsonl`,
    );
    const lines = (await Deno.readTextFile(colPath)).split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line) as ColEntry;
      colMap.set(entry.name.toLowerCase(), entry);
    }
  }

  const wallTris: WallTri[] = [];
  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
  ) => {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    const len = Math.hypot(cx, cy, cz);
    if (len < 2.0) return; // area = 0.5 * len >= 1.0 m^2
    const nx = cx / len;
    const ny = cy / len;
    const nz = cz / len;
    if (Math.abs(nz) > 0.25) return; // keep vertical walls only
    wallTris.push({
      ax: p0[0],
      ay: p0[1],
      az: p0[2],
      bx: p1[0],
      by: p1[1],
      bz: p1[2],
      cx: p2[0],
      cy: p2[1],
      cz: p2[2],
      nx,
      ny,
      nz,
    });
  };

  for (const z of zones) {
    const iplPath = join(
      cwd,
      "docs",
      "map_references",
      z.dir,
      `${z.prefix}.ipl`,
    );
    const lines = (await Deno.readTextFile(iplPath)).split(/\r?\n/);
    let inInst = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line === "inst") {
        inInst = true;
        continue;
      }
      if (line === "end") {
        inInst = false;
        continue;
      }
      if (!inInst) continue;

      const parts = line.split(",").map((s) => s.trim());
      if (parts.length < 12) continue;
      const name = parts[1].toLowerCase();
      if (name.startsWith("lod")) continue;
      const col = colMap.get(name);
      if (!col) continue;

      const px = Number(parts[2]);
      const py = Number(parts[3]);
      const pz = Number(parts[4]);
      const sx = Number(parts[5]);
      const sy = Number(parts[6]);
      const sz = Number(parts[7]);
      const rx = Number(parts[8]);
      const ry = Number(parts[9]);
      const rz = Number(parts[10]);
      const rw = Number(parts[11]);

      const xform = (v: [number, number, number]): [number, number, number] => {
        const [wx, wy, wz] = rotateByIplQuat(
          v[0] * sx,
          v[1] * sy,
          v[2] * sz,
          rx,
          ry,
          rz,
          rw,
        );
        return [wx + px, wy + py, wz + pz];
      };

      // Extract 4 vertical side faces from each collision box
      for (const box of col.boxes) {
        const [x0, y0, z0] = box.min;
        const [x1, y1, z1] = box.max;
        const c000 = xform([x0, y0, z0]);
        const c100 = xform([x1, y0, z0]);
        const c110 = xform([x1, y1, z0]);
        const c010 = xform([x0, y1, z0]);
        const c001 = xform([x0, y0, z1]);
        const c101 = xform([x1, y0, z1]);
        const c111 = xform([x1, y1, z1]);
        const c011 = xform([x0, y1, z1]);
        // -Y side
        pushTri(c000, c100, c101);
        pushTri(c000, c101, c001);
        // +X side
        pushTri(c100, c110, c111);
        pushTri(c100, c111, c101);
        // +Y side
        pushTri(c110, c010, c011);
        pushTri(c110, c011, c111);
        // -X side
        pushTri(c010, c000, c001);
        pushTri(c010, c001, c011);
      }

      // Extract vertical wall triangles from collision mesh
      const worldVerts = col.verts.map(xform);
      for (const f of col.faces) {
        const p0 = worldVerts[f[0]];
        const p1 = worldVerts[f[1]];
        const p2 = worldVerts[f[2]];
        if (p0 && p1 && p2) pushTri(p0, p1, p2);
      }
    }
  }

  // Build 64x64 spatial grid covering [-2048, +2048] x [-2048, +2048] (64m cells)
  const GRID = 64;
  const cells: number[][] = Array.from({ length: GRID * GRID }, () => []);
  const toCell = (v: number) =>
    Math.max(0, Math.min(GRID - 1, Math.floor((v + 2048) / 64)));

  for (let i = 0; i < wallTris.length; i++) {
    const t = wallTris[i];
    const minX = toCell(Math.min(t.ax, t.bx, t.cx));
    const maxX = toCell(Math.max(t.ax, t.bx, t.cx));
    const minY = toCell(Math.min(t.ay, t.by, t.cy));
    const maxY = toCell(Math.max(t.ay, t.by, t.cy));
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        cells[cy * GRID + cx].push(i);
      }
    }
  }

  let totalGridIndices = 0;
  for (const c of cells) totalGridIndices += c.length;

  const headerSize = 20;
  const dirSize = GRID * GRID * 8;
  const idxSize = totalGridIndices * 4;
  const triSize = wallTris.length * 48;
  const out = new Uint8Array(headerSize + dirSize + idxSize + triSize);
  const dv = new DataView(out.buffer);

  dv.setUint32(0, 0x4c415747, true); // 'GWAL'
  dv.setUint32(4, 1, true);
  dv.setUint32(8, wallTris.length, true);
  dv.setUint32(12, totalGridIndices, true);
  dv.setUint32(16, GRID, true);

  let dirOff = headerSize;
  let idxOff = headerSize + dirSize;
  let curIdx = 0;
  for (const c of cells) {
    dv.setUint32(dirOff, curIdx, true);
    dv.setUint32(dirOff + 4, c.length, true);
    dirOff += 8;
    for (const ti of c) {
      dv.setUint32(idxOff, ti, true);
      idxOff += 4;
    }
    curIdx += c.length;
  }

  let triOff = headerSize + dirSize + idxSize;
  for (const t of wallTris) {
    dv.setFloat32(triOff + 0, t.ax, true);
    dv.setFloat32(triOff + 4, t.ay, true);
    dv.setFloat32(triOff + 8, t.az, true);
    dv.setFloat32(triOff + 12, t.bx, true);
    dv.setFloat32(triOff + 16, t.by, true);
    dv.setFloat32(triOff + 20, t.bz, true);
    dv.setFloat32(triOff + 24, t.cx, true);
    dv.setFloat32(triOff + 28, t.cy, true);
    dv.setFloat32(triOff + 32, t.cz, true);
    dv.setFloat32(triOff + 36, t.nx, true);
    dv.setFloat32(triOff + 40, t.ny, true);
    dv.setFloat32(triOff + 44, t.nz, true);
    triOff += 48;
  }

  return out;
}

// ============================================================================
// 4. COL v1 Entry & Register ID 3260 in data/maps/generic.IDE
// ============================================================================
function buildGraffitiColEntry(modelName: string, modelId: number): Uint8Array {
  const bodySize = 24 + 40 + 4 + 4 + 4 + 4 + 4; // 84 bytes (no spheres/boxes/verts/faces)
  const out = new Uint8Array(8 + bodySize);
  const dv = new DataView(out.buffer);
  out.set(enc.encode("COLL"), 0);
  dv.setUint32(4, bodySize, true);
  out.set(enc.encode(modelName).subarray(0, 22), 8);
  dv.setUint16(30, modelId, true);

  // TBounds: radius, center(3f), min(3f), max(3f)
  dv.setFloat32(32, Math.hypot(0.9, 0.05, 0.6), true);
  dv.setFloat32(36, 0.0, true);
  dv.setFloat32(40, 0.0, true);
  dv.setFloat32(44, 0.0, true);
  dv.setFloat32(48, -0.9, true);
  dv.setFloat32(52, -0.05, true);
  dv.setFloat32(56, -0.6, true);
  dv.setFloat32(60, 0.9, true);
  dv.setFloat32(64, 0.05, true);
  dv.setFloat32(68, 0.6, true);
  return out;
}

const TAG_MODELS = [
  { id: GRAFFITI_TAG_ID, name: "graffiti_tag" },
  { id: GRAFFITI_TAG_TONI_ID, name: "graffiti_tag_toni" },
  { id: GRAFFITI_TAG_MARIE_ID, name: "graffiti_tag_marie" },
  { id: SPRAYCAN_MODEL_ID, name: "spraycan" },
];

async function ensureGenericColEntry(cwd: string) {
  const colPath = join(cwd, "data", "models", "coll", "generic.col");
  const raw = await Deno.readFile(colPath);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const tagNames = new Set(TAG_MODELS.map((m) => m.name));
  const kept: Uint8Array[] = [];
  let off = 0;
  while (off + 8 <= raw.length) {
    const fourcc = dec.decode(raw.subarray(off, off + 4));
    const size = dv.getUint32(off + 4, true);
    const total = 8 + size;
    if (fourcc !== "COLL" || off + total > raw.length) break;
    const nameBytes = raw.subarray(off + 8, off + 30);
    const nul = nameBytes.indexOf(0);
    const name = dec.decode(nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes).toLowerCase();
    if (!tagNames.has(name)) {
      kept.push(raw.subarray(off, off + total));
    }
    off += total;
  }
  for (const m of TAG_MODELS) {
    kept.push(buildGraffitiColEntry(m.name, m.id));
  }
  await Deno.writeFile(colPath, concat(kept));
}

async function ensureGenericIdeEntry(cwd: string) {
  const idePath = join(cwd, "data", "maps", "generic.IDE");
  const text = await Deno.readTextFile(idePath);
  const lines = text.split(/\r?\n/);
  const objsEnd = lines.findIndex((l) => l.trim() === "end");
  if (objsEnd < 0) {
    throw new Error("Could not find 'end' of objs section in generic.IDE");
  }
  let changed = false;
  let insertAt = objsEnd;
  for (const m of TAG_MODELS) {
    if (!text.includes(`${m.id}, ${m.name}`)) {
      lines.splice(insertAt, 0, `${m.id}, ${m.name}, ${m.name}, 1, 160, 4`);
      insertAt++;
      changed = true;
    }
  }
  if (changed) {
    await Deno.writeTextFile(idePath, lines.join("\r\n"));
  }
}

export async function buildGraffitiAssets(cwd: string) {
  const imgDir = join(cwd, "data", "models", "gta3.img");
  const cleoDir = join(cwd, "data", "CLEO");
  await ensureDir(imgDir);
  await ensureDir(cleoDir);

  const variants: { name: string; rgba: Uint8Array }[] = [
    { name: "graffiti_tag", rgba: createGraffitiRgba() },
    { name: "graffiti_tag_toni", rgba: createToniGraffitiRgba() },
    { name: "graffiti_tag_marie", rgba: createMarieGraffitiRgba() },
  ];
  for (const v of variants) {
    const txdBytes = buildRw33Txd([
      { name: v.name, width: 256, height: 256, rgba: v.rgba },
    ]);
    await Deno.writeFile(join(imgDir, `${v.name}.txd`), txdBytes);
    await Deno.writeFile(join(imgDir, `${v.name}.dff`), buildGraffitiQuadDff(v.name));
  }

  const sprayTxd = buildRw33Txd([
    { name: "spraycan", width: 128, height: 128, rgba: createSprayCanRgba() },
  ]);
  await Deno.writeFile(join(imgDir, "spraycan.txd"), sprayTxd);
  await Deno.writeFile(join(imgDir, "spraycan.dff"), buildSprayCanDff());

  await ensureGenericIdeEntry(cwd);
  await ensureGenericColEntry(cwd);

  const wallBytes = await buildWallIndex(cwd);
  await Deno.writeFile(join(cleoDir, "graffiti_walls.bin"), wallBytes);
}
