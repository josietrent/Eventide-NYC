import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  clipPolyAgainstXMax,
  clipPolyAgainstXMin,
  closestOnPolyline2D,
  densifyRoadPath,
  distToSegment2D,
  sampleAtX,
} from "./geom.ts";
import type { Vec3 } from "./core.ts";

Deno.test("densifyRoadPath preserves endpoints, monotonic s, and unit tangents", () => {
  const knots: Vec3[] = [
    [0, 0, 10],
    [25, 0, 12],
    [50, 20, 15],
  ];
  const path = densifyRoadPath(knots, 10);
  assertEquals(path.pts[0], knots[0]);
  assertEquals(path.pts[path.pts.length - 1], knots[2]);
  assertEquals(path.knotIdx.length, knots.length);
  for (let i = 1; i < path.s.length; i++) {
    assertEquals(path.s[i] >= path.s[i - 1], true);
  }
  for (const [tx, ty] of path.tangents) {
    assertAlmostEquals(Math.hypot(tx, ty), 1.0, 1e-6);
  }
});

Deno.test("distToSegment2D and closestOnPolyline2D compute exact distances & Z", () => {
  assertAlmostEquals(distToSegment2D(5, 3, 0, 0, 10, 0), 3.0, 1e-6);
  assertAlmostEquals(distToSegment2D(15, 0, 0, 0, 10, 0), 5.0, 1e-6);

  const poly: Vec3[] = [
    [0, 0, 10],
    [10, 0, 20],
  ];
  const hit = closestOnPolyline2D(5, 4, poly);
  assertAlmostEquals(hit.dist, 4.0, 1e-6);
  assertAlmostEquals(hit.z, 15.0, 1e-6);
  assertAlmostEquals(hit.t, 0.5, 1e-6);
});

Deno.test("sampleAtX interpolates and returns null outside bounds", () => {
  const pts: Vec3[] = [
    [0, 0, 10],
    [10, 20, 30],
  ];
  assertEquals(sampleAtX(pts, -1), null);
  assertEquals(sampleAtX(pts, 11), null);
  const mid = sampleAtX(pts, 5)!;
  assertAlmostEquals(mid.y, 10, 1e-6);
  assertAlmostEquals(mid.z, 20, 1e-6);
});

Deno.test("clipPolyAgainstXMin and clipPolyAgainstXMax clip quad cleanly", () => {
  const quad: Vec3[] = [
    [0, 0, 0],
    [10, 0, 0],
    [10, 10, 0],
    [0, 10, 0],
  ];
  const minClipped = clipPolyAgainstXMin(quad, 4);
  assertEquals(minClipped.every((p) => p[0] >= 4 - 1e-5), true);
  const maxClipped = clipPolyAgainstXMax(quad, 6);
  assertEquals(maxClipped.every((p) => p[0] <= 6 + 1e-5), true);
});
