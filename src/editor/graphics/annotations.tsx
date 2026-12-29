import type {Entity, Point} from '../model';
import {arrow, distance, matrix, offset, radians, straightPath, vector, type Project} from './paths';

const family = 'Arial, "Microsoft YaHei", sans-serif';

export function cadText(e: Entity, project: Project, color: string) {
  const point = e.points[0], origin = project(point);
  const h = e.height || 2.5;
  const angle = radians(e.rotation), dx = h * Math.cos(angle), dy = h * Math.sin(angle);
  const base = vector(origin, project(offset(point, dx, dy)));
  const down = vector(origin, project(offset(point, dy, -dx)));
  // Arial cap height is about 72% of an em. Keep the insertion point on the baseline.
  const scale = .01;
  const width = e.textWidthFactor ?? 1;
  const m = matrix(origin, {x: base.x * scale * width, y: base.y * scale * width},
    {x: down.x * scale, y: down.y * scale});
  const lines = (e.text ?? '').replace(/\\P/g, '\n').replace(/\\~/g, '\u00a0').split(/\r?\n/);
  const attach = e.textAttachment;
  const anchor = attach ? (['start', 'middle', 'end'] as const)[(attach - 1) % 3] : 'start';
  const firstBaseline = attach ? 100 - Math.floor((attach - 1) / 3) * (100 + (lines.length - 1) * 152) / 2 : 0;
  return <text transform={m} textAnchor={anchor} fontFamily={family} fontSize={100 / .72} fill={color}
    stroke="none" textRendering="geometricPrecision" xmlSpace="preserve">
    {lines.map((line, i) => <tspan key={i} x={0} y={firstBaseline + i * 152}>{line}</tspan>)}
  </text>;
}

export function leader(e: Entity, points: Point[], color: string) {
  if (points.length < 2) return null;
  const tip = points[0], tail = points[points.length - 1];
  const direction = points[points.length - 2].x <= tail.x ? 1 : -1;
  return <>
    <path d={straightPath(points)}/>
    <path d={arrow(tip, points[1], Math.min(10, distance(tip, points[1]) * .6))} stroke="none" fill={color}/>
    {e.text && <text x={tail.x + 5 * direction} y={tail.y - 3}
      textAnchor={direction > 0 ? 'start' : 'end'} fontSize={13} fontFamily={family}
      fill={color} stroke="none">{e.text}</text>}
  </>;
}

function extension(at: Point, end: Point) {
  const d = distance(at, end);
  if (d < 2) return '';
  const ux = (end.x - at.x) / d, uy = (end.y - at.y) / d;
  return straightPath([offset(at, ux * 2, uy * 2), offset(end, ux * 4, uy * 4)]);
}

/** Aligned dimension. Point three fixes the signed offset of the dimension line. */
export function dimension(e: Entity, project: Project, color: string, units?: string) {
  const [a, b, side] = e.points;
  if (!a || !b) return null;
  const length = distance(a, b);
  if (!length || !side) return <path d={straightPath([project(a), project(b)])}/>;
  const nx = (a.y - b.y) / length, ny = (b.x - a.x) / length;
  const d = (side.x - a.x) * nx + (side.y - a.y) * ny;
  const left = project(offset(a, nx * d, ny * d)), right = project(offset(b, nx * d, ny * d));
  const span = distance(left, right);
  if (span < .001) return null;
  const label = e.text?.replace('<>', length.toFixed(2)) || length.toFixed(2);
  const ux = (right.x - left.x) / span, uy = (right.y - left.y) / span;
  const external = span < 28 + label.length * 7;
  const outside = external ? 15 : 0;
  const from = offset(left, -ux * outside, -uy * outside);
  const to = offset(right, ux * outside, uy * outside);
  const mid = offset(left, ux * span / 2, uy * span / 2);
  const degrees = Math.atan2(uy, ux) * 180 / Math.PI;
  const rotation = Math.abs(degrees) > 90 ? degrees + 180 : degrees;
  return <>
    <title>{label}{units ? ' ' + units : ''}</title>
    <path d={extension(project(a), left) + extension(project(b), right) + straightPath([from, to])}/>
    <path d={arrow(left, external ? from : right, 9) + arrow(right, external ? to : left, 9)}
      stroke="none" fill={color}/>
    <text transform={`translate(${mid.x} ${mid.y}) rotate(${rotation})`} y={-5} textAnchor="middle"
      fontSize={13} fontFamily={family} stroke="none" fill={color}>{label}</text>
  </>;
}
