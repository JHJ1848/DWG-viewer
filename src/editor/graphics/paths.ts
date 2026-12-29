import type {Entity, Point} from '../model';
import {arcGeometry, polar, sweep, TAU} from '../geometry/math';
import {ellipseAxes, ellipsePoint, splinePoint} from '../geometry/paths';

export type Project = (point: Point) => Point;
export const xy = (p: Point) => `${p.x},${p.y}`;
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const radians = (degrees = 0) => degrees * Math.PI / 180;
export const vector = (a: Point, b: Point) => ({x: b.x - a.x, y: b.y - a.y});
export const offset = (p: Point, dx: number, dy: number): Point => ({x: p.x + dx, y: p.y + dy, z: p.z});
export const matrix = (origin: Point, u: Point, v: Point) =>
  `matrix(${u.x} ${u.y} ${v.x} ${v.y} ${origin.x} ${origin.y})`;

export function straightPath(points: Point[], closed = false) {
  return points.length < 2 ? '' : 'M' + points.map(xy).join('L') + (closed ? 'Z' : '');
}

/** Perspective is not affine: project points on the curve, not its control polygon. */
export function projectedCurve(e: Entity, project: Project) {
  let at: (t: number) => Point;
  let intervals = 8;
  try {
    if (e.type === 'arc') {
      const arc = arcGeometry(e.points), angle = sweep(arc);
      at = t => project(polar(arc.center, arc.radius, arc.start + angle * t));
    } else if (e.type === 'circle' && e.radius) {
      at = t => project(polar(e.points[0], e.radius!, TAU * t));
    } else if (e.type === 'ellipse' && e.points.length >= 3) {
      const axes = ellipseAxes(e);
      at = t => project(ellipsePoint(axes, TAU * t));
    } else if (e.type === 'spline' && e.points.length >= 3) {
      // Split cubic spans before checking midpoints so an inflection cannot hide a whole S-curve.
      intervals = 4 * Math.max(1, e.points.length - 3);
      at = t => project(splinePoint(e.points, t));
    } else return;
  } catch {
    return; // An unfinished arc or ellipse can collapse to one line during creation.
  }
  const valid = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y);
  let path = '';
  function append(t0:number, a:Point, t1:number, b:Point, depth:number) {
    if (!valid(a) || !valid(b)) return;
    const mid = (t0+t1)/2, m = at(mid);
    if (!valid(m)) return;
    const error = Math.hypot(m.x-(a.x+b.x)/2, m.y-(a.y+b.y)/2);
    if (depth < 8 && error > .3) {
      append(t0,a,mid,m,depth+1);
      append(mid,m,t1,b,depth+1);
    } else path += 'L' + xy(b);
  }
  let p = at(0);
  if (valid(p)) path = 'M' + xy(p);
  for (let i = 1; i <= intervals; i++) {
    const q = at(i/intervals);
    if (valid(p)) append((i-1)/intervals,p,i/intervals,q,0);
    else if (valid(q)) path += 'M' + xy(q);
    p = q;
  }
  return path;
}

/** An affine image of the WCS unit circle. This also preserves mirrored block arcs. */
export function conic(e: Entity, project: Project) {
  const [first, second, third] = e.points;
  if (!first) return;
  let center = first;
  let radius = e.radius ?? (second ? distance(first, second) : 0);
  let path = '';
  if (e.type === 'arc') {
    if (!third) return;
    try {
      const arc = arcGeometry(e.points);
      center = arc.center;
      radius = arc.radius;
      const turn = (arc.ccw ? arc.end - arc.start : arc.start - arc.end);
      const large = (turn + Math.PI * 2) % (Math.PI * 2) > Math.PI;
      const unit = (theta: number) => xy({x: Math.cos(theta), y: Math.sin(theta)});
      path = `M${unit(arc.start)} A1 1 0 ${Number(large)} ${Number(arc.ccw)} ${unit(arc.end)}`;
    } catch {
      // During a drag the three arc points can be collinear.
      return;
    }
  }
  if (radius <= 0 || !Number.isFinite(radius)) return;
  let x = offset(center, radius, 0), y = offset(center, 0, radius);
  if (e.type === 'ellipse') {
    if (!second || !third) return;
    const major = vector(center, second);
    const coef = (major.x * (third.y - center.y) - major.y * (third.x - center.x)) /
      (major.x ** 2 + major.y ** 2);
    if (!Number.isFinite(coef) || !coef) return;
    x = second;
    y = offset(center, -major.y * coef, major.x * coef);
  }
  const origin = project(center);
  const transform = matrix(origin, vector(origin, project(x)), vector(origin, project(y)));
  return {path, transform};
}

/**
 * A clamped uniform cubic B-spline is a cubic polynomial on each knot interval.
 * Recover its Bézier controls from samples at 1/3 and 2/3 inside that interval.
 * Sample projected control points to avoid subtracting large survey coordinates.
 */
export function splinePath(points: Point[], closed: boolean) {
  if (points.length < 3) return straightPath(points);
  const end = closed ? 'Z' : '';
  if (points.length === 3) return `M${xy(points[0])}Q${xy(points[1])} ${xy(points[2])}` + end;
  if (points.length === 4) return `M${xy(points[0])}C${points.slice(1).map(xy).join(' ')}` + end;
  const spans = points.length - 3;
  let p0 = points[0], path = 'M' + xy(p0);
  for (let i = 0; i < spans; i++) {
    const a = splinePoint(points, (i + 1 / 3) / spans);
    const b = splinePoint(points, (i + 2 / 3) / spans);
    const p3 = splinePoint(points, (i + 1) / spans);
    const controls = (coord: 'x' | 'y') => {
      const h = 27 * a[coord] - 8 * p0[coord] - p3[coord];
      const k = 27 * b[coord] - p0[coord] - 8 * p3[coord];
      return [(2 * h - k) / 18, (2 * k - h) / 18];
    };
    const [x1, x2] = controls('x'), [y1, y2] = controls('y');
    path += `C${x1},${y1} ${x2},${y2} ${xy(p3)}`;
    p0 = p3;
  }
  return path + end;
}

/** Tip and direction are CSS canvas coordinates. Arrow size stays legible while zooming. */
export function arrow(tip: Point, toward: Point, size: number) {
  const d = distance(tip, toward);
  if (!d) return '';
  const x = (toward.x - tip.x) * size / d, y = (toward.y - tip.y) * size / d;
  return straightPath([tip, offset(tip, x - y * .22, y + x * .22),
    offset(tip, x + y * .22, y - x * .22)], true);
}

export function dashArray(lineType?: string) {
  const t = lineType?.toUpperCase() ?? '';
  const scale = t.endsWith('X2') ? 2 : t.endsWith('2') ? .5 : 1;
  let d: number[] | undefined;
  if (t.includes('CENTER')) d = [18, 4, 4, 4];
  else if (t.includes('PHANTOM')) d = [17, 4, 4, 4, 4, 4];
  else if (t.includes('DASHDOT')) d = [10, 4, 1, 4];
  else if (t.includes('DOT')) d = [1, 4];
  else if (t.includes('HIDDEN')) d = [5, 3];
  else if (t.includes('DASH') || t.includes('BROKEN')) d = [10, 5];
  return d?.map(x => x * scale).join(' ');
}
