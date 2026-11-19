import { worldPixel } from './osm';

type Point = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };

// Keep these rectangles in sync with draw_maneuver() in navigation.c.
export function maneuverCornerRects(width: number, height: number): Rect[] {
  const round2 = width === 260, round = width === 180;
  const left = round2 ? 30 : round ? 18 : 2;
  const top = round2 ? 64 : round ? 48 : 22;
  const right = round2 || round ? width - 54 - left : width - 78;
  const bottom = height - 62 - 48 - (round2 ? 30 : round ? 20 : 0) - 2;
  return [left, right, left, right].map((x, i) => ({ x, y: i < 2 ? top : bottom, width: 54, height: 62 }));
}

function intersects(a: Point, b: Point, rect: Rect): boolean {
  // Expand the rectangle to include line thickness and rounding while the
  // bitmap is rotated. Liang-Barsky avoids sampling gaps on long segments.
  const minX = rect.x - 3, maxX = rect.x + rect.width + 3;
  const minY = rect.y - 3, maxY = rect.y + rect.height + 3;
  const dx = b.x - a.x, dy = b.y - a.y;
  let lo = 0, hi = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - minX, maxX - a.x, a.y - minY, maxY - a.y];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) lo = Math.max(lo, t); else hi = Math.min(hi, t);
    if (lo > hi) return false;
  }
  return true;
}

/** Four-bit mask: upper left, upper right, lower left, lower right. */
export function trackOccupancy(
  segments: [number, number][][] | undefined,
  center: {lat: number; lng: number}, zoom: number,
  width: number, height: number, rotation: number | undefined,
  outputUserOffsetY: number | undefined,
): number {
  if (!segments || !segments.length) return 0;
  const origin = worldPixel(center.lat, center.lng, zoom);
  const theta = (rotation || 0) * Math.PI / 180;
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const cy = rotation != null && rotation !== 0 ? (outputUserOffsetY ?? height / 2) : height / 2;
  const project = (p: [number, number]): Point => {
    const pixel = worldPixel(p[1], p[0], zoom);
    const dx = pixel.wx - origin.wx, dy = pixel.wy - origin.wy;
    return { x: width / 2 + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  };
  const rects = maneuverCornerRects(width, height);
  let mask = 0;
  for (const segment of segments) {
    for (let i = 1; i < segment.length; i++) {
      const a = project(segment[i - 1]), b = project(segment[i]);
      for (let corner = 0; corner < 4; corner++) {
        if (!(mask & (1 << corner)) && intersects(a, b, rects[corner])) mask |= 1 << corner;
      }
      if (mask === 15) return mask;
    }
  }
  return mask;
}
