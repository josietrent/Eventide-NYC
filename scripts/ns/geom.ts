/**
 * ns/geom.ts — 2D/3D path helpers shared by the terrain, route and tile code.
 */

import { clamp, lerp, type Vec3 } from "./core.ts";

export interface DensePath {
  pts: Vec3[];
  s: number[];
  tangents: [number, number][];
  /** Index into `pts` of each input knot. */
  knotIdx: number[];
}

export function densifyRoadPath(knots: Vec3[], maxStep = 10.0): DensePath {
  const dense: Vec3[] = [];
  const knotIdx: number[] = [];
  for (let i = 0; i < knots.length - 1; i++) {
    const p0 = knots[Math.max(0, i - 1)],
      p1 = knots[i],
      p2 = knots[i + 1],
      p3 = knots[Math.min(knots.length - 1, i + 2)];
    const steps = Math.max(
      2,
      Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / maxStep),
    );
    const zMin = Math.min(p1[2], p2[2]),
      zMax = Math.max(p1[2], p2[2]);
    knotIdx.push(dense.length);
    for (let k = 0; k < steps; k++) {
      const t = k / steps,
        t2 = t * t,
        t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3);
      dense.push([
        cr(p0[0], p1[0], p2[0], p3[0]),
        cr(p0[1], p1[1], p2[1], p3[1]),
        clamp(cr(p0[2], p1[2], p2[2], p3[2]), zMin, zMax),
      ]);
    }
  }
  knotIdx.push(dense.length);
  dense.push([...knots[knots.length - 1]]);

  const s: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    s.push(
      s[i - 1] +
        Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]),
    );
  }
  const tangents: [number, number][] = dense.map((_, i) => {
    const a = dense[Math.max(0, i - 1)],
      b = dense[Math.min(dense.length - 1, i + 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  });
  return { pts: dense, s, tangents, knotIdx };
}

export function distToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax,
    dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export function closestOnPolyline2D(
  px: number,
  py: number,
  poly: Vec3[],
): { dist: number; z: number; t: number } {
  let best = Infinity,
    bestZ = poly[0][2],
    bestIdx = 0;
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1],
      b = poly[i];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      lenSq = dx * dx + dy * dy;
    const t =
      lenSq <= 1e-9 ? 0 : clamp(((px - a[0]) * dx + (py - a[1]) * dy) / lenSq, 0, 1);
    const d = Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t));
    if (d < best) {
      best = d;
      bestZ = lerp(a[2], b[2], t);
      bestIdx = i - 1 + t;
    }
  }
  return { dist: best, z: bestZ, t: bestIdx };
}

/** Sample a path whose X is monotonic increasing. */
export function sampleAtX(
  pts: Vec3[],
  x: number,
): { y: number; z: number } | null {
  if (x < pts[0][0] || x > pts[pts.length - 1][0]) return null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    if (x >= a[0] && x <= b[0]) {
      const den = b[0] - a[0];
      const t = Math.abs(den) < 1e-9 ? 0 : (x - a[0]) / den;
      return { y: lerp(a[1], b[1], t), z: lerp(a[2], b[2], t) };
    }
  }
  const last = pts[pts.length - 1];
  return { y: last[1], z: last[2] };
}

export function clipPolyAgainstXMin(poly: Vec3[], xMin: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const aIn = a[0] >= xMin - 1e-5,
      bIn = b[0] >= xMin - 1e-5;
    if (aIn && bIn) out.push(b);
    else if (aIn && !bIn) {
      const t = (xMin - a[0]) / (b[0] - a[0]);
      out.push([xMin, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    } else if (!aIn && bIn) {
      const t = (xMin - a[0]) / (b[0] - a[0]);
      out.push([xMin, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
      out.push(b);
    }
  }
  return out;
}

export function clipPolyAgainstXMax(poly: Vec3[], xMax: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const aIn = a[0] <= xMax + 1e-5,
      bIn = b[0] <= xMax + 1e-5;
    if (aIn && bIn) out.push(b);
    else if (aIn && !bIn) {
      const t = (xMax - a[0]) / (b[0] - a[0]);
      out.push([xMax, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    } else if (!aIn && bIn) {
      const t = (xMax - a[0]) / (b[0] - a[0]);
      out.push([xMax, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
      out.push(b);
    }
  }
  return out;
}
