import type { Annotation, HighlightAnnotation, UnderlineAnnotation } from '../types';

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function segmentToSegmentDist(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    pointToSegmentDist(ax, ay, cx, cy, dx, dy),
    pointToSegmentDist(bx, by, cx, cy, dx, dy),
    pointToSegmentDist(cx, cy, ax, ay, bx, by),
    pointToSegmentDist(dx, dy, ax, ay, bx, by),
  );
}

function polylineLength(pts: Array<[number, number]>): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

/**
 * Splits a polyline by removing only the portion inside the eraser capsule (ax,ay)-(bx,by) with radius.
 * Untouched polylines are returned intact with changed=false.
 */
export function splitPolylineByCapsule(
  points: Array<[number, number]>,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): { changed: boolean; pieces: Array<Array<[number, number]>> } {
  if (points.length < 2) return { changed: false, pieces: [points] };

  // Fast check: does any segment come within radius of the eraser capsule?
  let hit = false;
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    if (segmentToSegmentDist(x1, y1, x2, y2, ax, ay, bx, by) <= radius) {
      hit = true;
      break;
    }
  }
  if (!hit) return { changed: false, pieces: [points] };

  const pieces: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];

  const pushPoint = (x: number, y: number, force = false) => {
    if (current.length === 0) {
      current.push([x, y]);
      return;
    }
    const last = current[current.length - 1];
    if (force || Math.hypot(x - last[0], y - last[1]) >= 1.2) {
      current.push([x, y]);
    }
  };

  const flushCurrent = () => {
    if (current.length >= 2 && polylineLength(current) >= 1.5) {
      pieces.push(current);
    }
    current = [];
  };

  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    const segLen = Math.hypot(x2 - x1, y2 - y1);

    // If this segment is far from the eraser, keep its endpoints directly without dense sampling
    if (segmentToSegmentDist(x1, y1, x2, y2, ax, ay, bx, by) > radius + 1.5) {
      if (current.length === 0) pushPoint(x1, y1, true);
      pushPoint(x2, y2, true);
      continue;
    }

    const steps = Math.max(2, Math.ceil(segLen / 1.4));
    for (let s = 0; s <= steps; s++) {
      // Avoid duplicating the shared vertex between consecutive segments
      if (i > 1 && s === 0) continue;
      const t = s / steps;
      const sx = x1 + (x2 - x1) * t;
      const sy = y1 + (y2 - y1) * t;
      const inside = pointToSegmentDist(sx, sy, ax, ay, bx, by) <= radius;
      if (inside) {
        flushCurrent();
      } else {
        pushPoint(sx, sy, s === 0 || s === steps);
      }
    }
  }
  flushCurrent();

  return { changed: true, pieces };
}

/**
 * Splits a straight or wavy underline segment, removing only the portion touched by the eraser.
 */
function splitUnderlineByCapsule(
  annot: UnderlineAnnotation,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): { changed: boolean; pieces: UnderlineAnnotation[] } {
  const hitRadius = radius + Math.max(1.5, annot.thickness * 0.4);
  if (segmentToSegmentDist(annot.x1, annot.y1, annot.x2, annot.y2, ax, ay, bx, by) > hitRadius) {
    return { changed: false, pieces: [annot] };
  }

  const dx = annot.x2 - annot.x1;
  const dy = annot.y2 - annot.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return { changed: true, pieces: [] };

  const steps = Math.max(4, Math.ceil(len / 1.4));
  const pieces: UnderlineAnnotation[] = [];
  let runStart: number | null = null;
  let lastOutsideT = 0;

  const commitRun = (t0: number, t1: number) => {
    const segLength = (t1 - t0) * len;
    if (segLength < 2) return;
    pieces.push({
      ...annot,
      id: crypto.randomUUID(),
      x1: annot.x1 + dx * t0,
      y1: annot.y1 + dy * t0,
      x2: annot.x1 + dx * t1,
      y2: annot.y1 + dy * t1,
    });
  };

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const sx = annot.x1 + dx * t;
    const sy = annot.y1 + dy * t;
    const inside = pointToSegmentDist(sx, sy, ax, ay, bx, by) <= hitRadius;
    if (inside) {
      if (runStart !== null) {
        commitRun(runStart, lastOutsideT);
        runStart = null;
      }
    } else {
      if (runStart === null) runStart = t;
      lastOutsideT = t;
    }
  }
  if (runStart !== null) {
    commitRun(runStart, lastOutsideT);
  }

  return { changed: true, pieces };
}

/**
 * Subtracts the eraser region from a rectangular highlight box, leaving only the untouched parts.
 */
function splitHighlightBoxByCapsule(
  annot: HighlightAnnotation,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): { changed: boolean; pieces: HighlightAnnotation[] } {
  const rx = annot.width >= 0 ? annot.x : annot.x + annot.width;
  const ry = annot.height >= 0 ? annot.y : annot.y + annot.height;
  const rw = Math.abs(annot.width);
  const rh = Math.abs(annot.height);

  const ex1 = Math.min(ax, bx) - radius;
  const ex2 = Math.max(ax, bx) + radius;
  const ey1 = Math.min(ay, by) - radius;
  const ey2 = Math.max(ay, by) + radius;

  const ix1 = Math.max(rx, ex1);
  const ix2 = Math.min(rx + rw, ex2);
  const iy1 = Math.max(ry, ey1);
  const iy2 = Math.min(ry + rh, ey2);

  if (ix2 <= ix1 || iy2 <= iy1) {
    return { changed: false, pieces: [annot] };
  }

  const pieces: HighlightAnnotation[] = [];
  const pushBox = (x: number, y: number, w: number, h: number) => {
    if (w < 2.5 || h < 2.5) return;
    pieces.push({
      ...annot,
      id: crypto.randomUUID(),
      x,
      y,
      width: w,
      height: h,
    });
  };

  // Top remainder
  pushBox(rx, ry, rw, iy1 - ry);
  // Bottom remainder
  pushBox(rx, iy2, rw, ry + rh - iy2);
  // Left remainder (within erased vertical band)
  pushBox(rx, iy1, ix1 - rx, iy2 - iy1);
  // Right remainder (within erased vertical band)
  pushBox(ix2, iy1, rx + rw - ix2, iy2 - iy1);

  return { changed: true, pieces };
}

/**
 * Partially erases annotations along the eraser stroke segment (ax, ay) -> (bx, by) with radius.
 * Pen strokes, freeform highlights, highlight boxes, and underlines are sliced so only the
 * touched part is removed. Text and scale annotations are removed when touched.
 */
export function eraseAnnotationsAlongSegment(
  annotations: Annotation[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): { next: Annotation[]; changed: boolean } {
  let changed = false;
  const next: Annotation[] = [];

  for (const item of annotations) {
    if (item.type === 'pen') {
      const res = splitPolylineByCapsule(item.points, ax, ay, bx, by, radius);
      if (!res.changed) {
        next.push(item);
      } else {
        changed = true;
        for (const pts of res.pieces) {
          next.push({
            ...item,
            id: crypto.randomUUID(),
            points: pts,
          });
        }
      }
      continue;
    }

    if (item.type === 'highlight') {
      if (item.points && item.points.length >= 2) {
        const res = splitPolylineByCapsule(item.points, ax, ay, bx, by, radius);
        if (!res.changed) {
          next.push(item);
        } else {
          changed = true;
          for (const pts of res.pieces) {
            next.push({
              ...item,
              id: crypto.randomUUID(),
              points: pts,
            });
          }
        }
      } else {
        const res = splitHighlightBoxByCapsule(item, ax, ay, bx, by, radius);
        if (!res.changed) {
          next.push(item);
        } else {
          changed = true;
          next.push(...res.pieces);
        }
      }
      continue;
    }

    if (item.type === 'underline') {
      const res = splitUnderlineByCapsule(item, ax, ay, bx, by, radius);
      if (!res.changed) {
        next.push(item);
      } else {
        changed = true;
        next.push(...res.pieces);
      }
      continue;
    }

    if (item.type === 'text') {
      const lines = item.text.split('\n');
      const approxW = Math.max(54, Math.max(...lines.map((l) => l.length)) * item.fontSize * 0.62);
      const approxH = Math.max(item.fontSize * 1.3, lines.length * item.fontSize * 1.35);
      const ex1 = Math.min(ax, bx) - radius;
      const ex2 = Math.max(ax, bx) + radius;
      const ey1 = Math.min(ay, by) - radius;
      const ey2 = Math.max(ay, by) + radius;
      const overlaps =
        ex2 >= item.x && ex1 <= item.x + approxW && ey2 >= item.y && ey1 <= item.y + approxH;
      if (overlaps) {
        changed = true;
      } else {
        next.push(item);
      }
      continue;
    }

    if (item.type === 'scale') {
      const hit = segmentToSegmentDist(item.x1, item.y1, item.x2, item.y2, ax, ay, bx, by) <= radius + 4;
      if (hit) {
        changed = true;
      } else {
        next.push(item);
      }
      continue;
    }

    next.push(item);
  }

  return { next, changed };
}
