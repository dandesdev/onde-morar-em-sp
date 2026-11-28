// Plane geometry on [lon, lat] rings. Metres come from a local flat projection: fine at city scale.
import { metres } from "@/core/format";

export type Pt = [number, number]; // [lon, lat]
export type Ring = Pt[];           // open ring: the last point is not repeated

export const kx = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);
export const KY = 110574;

/** even-odd ray casting: also does something sensible for a self-crossing freehand outline */
export function inside(x: number, y: number, r: Ring) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function areaKm2(r: Ring) {
  const k = kx(r[0][1]);
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * k * (r[i][1] * KY) - r[i][0] * k * (r[j][1] * KY);
  return Math.abs(a) / 2 / 1e6;
}

export function perimeterKm(r: Ring) {
  let p = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) p += metres(r[j][1], r[j][0], r[i][1], r[i][0]);
  return p / 1000;
}

export function bboxOf(r: Ring): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

export const centroid = (r: Ring): Pt => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];

/** the parts of segment a-b inside the ring, as [[t0, t1], ...] with t in 0..1 along a-b */
export function clip(ax: number, ay: number, bx: number, by: number, r: Ring): [number, number][] {
  const ts = [0, 1], dx = bx - ax, dy = by - ay;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [cx, cy] = r[j], ex = r[i][0] - cx, ey = r[i][1] - cy;
    const den = dx * ey - dy * ex;
    if (!den) continue;
    const t = ((cx - ax) * ey - (cy - ay) * ex) / den, u = ((cx - ax) * dy - (cy - ay) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let k = 1; k < ts.length; k++) {
    const t0 = ts[k - 1], t1 = ts[k];
    if (t1 - t0 < 1e-9) continue;
    const m = (t0 + t1) / 2;
    if (inside(ax + dx * m, ay + dy * m, r)) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[1] - t0) < 1e-9) last[1] = t1;
      else out.push([t0, t1]);
    }
  }
  return out;
}

/** Douglas-Peucker on screen points (pixels); keeps the first and last point */
export function simplify(pts: { x: number; y: number }[], tol: number): number[] {
  if (pts.length <= 2) return pts.map((_, i) => i);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      // a closed trace ends where it began: then measure from that point, not from a zero-length line
      const d = len < 1e-9 ? Math.hypot(pts[i].x - A.x, pts[i].y - A.y) : Math.abs(dy * (pts[i].x - A.x) - dx * (pts[i].y - A.y)) / len;
      if (d > bd) { bd = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const out: number[] = [];
  keep.forEach((k, i) => { if (k) out.push(i); });
  return out;
}

/** a freehand trace as an editable polygon: as few corners as possible while staying within a few pixels */
export function traceToRing(pts: { x: number; y: number }[], maxCorners = 40): number[] {
  let tol = 5, idx = simplify(pts, tol);
  while (idx.length > maxCorners && tol < 80) { tol *= 1.4; idx = simplify(pts, tol); }
  // the trace's last point usually sits on top of its first: drop it, the ring closes by itself
  if (idx.length > 3) {
    const a = pts[idx[0]], b = pts[idx[idx.length - 1]];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 12) idx.pop();
  }
  return idx;
}
