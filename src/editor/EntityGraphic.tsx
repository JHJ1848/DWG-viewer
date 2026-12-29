import {useId, type ReactNode} from 'react';
import type {AcDbBlockTableRecord} from '@mlightcad/data-model';
import type {AcApDocManager} from '@mlightcad/cad-simple-viewer';
import type {Entity, Point} from './model';
import {cadText, dimension, leader} from './graphics/annotations';
import {expandInsert} from './graphics/blocks';
import {conic, dashArray, matrix, offset, projectedCurve, splinePath, straightPath, vector, type Project} from './graphics/paths';

export interface EntityGraphicProps {
  entity: Entity;
  /** Converts model coordinates into local CSS pixels of the live viewer. */
  project: Project;
  selected?: boolean;
  preview?: boolean;
  color?: string;
  strokeWidth?: number;
  units?: string;
}

function Hatch({entity, project, color}: EntityGraphicProps & {color: string}) {
  const id = 'cadHatch' + useId().replace(/[^\w-]/g, '');
  const path = straightPath(entity.points.map(project), true);
  if (entity.pattern?.toUpperCase() !== 'ANSI31') return <path d={path} fill={color} stroke="none"/>;
  const first = entity.points[0];
  let l = first.x, b = first.y, r = l, t = b;
  for (const p of entity.points) {
    l = Math.min(l, p.x); r = Math.max(r, p.x);
    b = Math.min(b, p.y); t = Math.max(t, p.y);
  }
  const step = Math.max(.001, (r - l) / 20, (t - b) / 20) / Math.SQRT2;
  const origin = project(first);
  const u = vector(origin, project(offset(first, step, step)));
  const v = vector(origin, project(offset(first, -step, step)));
  const spacing = Math.hypot(v.x, v.y);
  // A subpixel tile is easy to alias and can force a very large offscreen texture.
  if (spacing < 2) return <path d={path} stroke="none" fill={color} fillOpacity={.5}/>;
  const tile = matrix(origin, u, v);
  return <>
    <defs><pattern id={id} width={1} height={1} patternUnits="userSpaceOnUse" patternTransform={tile}>
      <path d="M0 .5H1" stroke={color} strokeWidth={1 / spacing} strokeLinecap="butt" strokeDasharray="none"/>
    </pattern></defs>
    <path d={path} fill={`url(#${id})`} stroke="none"/>
  </>;
}

// Drafts may have just one point or a degenerate last edge while the cursor is moving.
function graphic(props: EntityGraphicProps, ancestors: AcDbBlockTableRecord[], perspective: boolean, scales?: Point): ReactNode {
  const {entity: e, project, selected, preview, units} = props;
  const points = e.points.map(project);
  if (!points.length || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  const color = props.color ?? (selected ? '#7dd3fc' : preview ? '#95e9c7' : e.color || '#eceef2');
  const weight = e.lineWeight && e.lineWeight > 0 ? Math.max(1, e.lineWeight * 96 / 25.4) : 1.25;
  const width = props.strokeWidth ?? (selected ? Math.max(2, weight + .75) : weight);
  const dashed = preview ? '6 4' : dashArray(e.lineType);
  const first = points[0];
  const fallback = points.length < 2
    ? <circle cx={first.x} cy={first.y} r={2.25} stroke="none" fill={color}/>
    : <path d={straightPath(points, e.closed)}/>;

  function shape(): ReactNode {
    if (perspective) {
      const path = projectedCurve(e, project);
      if (path !== undefined) return path ? <path d={path}/> : null;
    }
    switch (e.type) {
      case 'arc': case 'ellipse': case 'circle': {
        const curve = conic(e, project);
        if (!curve) return fallback;
        return curve.path
          ? <path d={curve.path} transform={curve.transform} vectorEffect="non-scaling-stroke"/>
          : <circle cx={0} cy={0} r={1} transform={curve.transform} vectorEffect="non-scaling-stroke"/>;
      }
      case 'spline':
        return points.length >= 3 ? <path d={splinePath(points, !!e.closed)}/> : fallback;
      case 'text':
        return e.text ? cadText(e, project, color) : fallback;
      case 'dimension':
        return points.length >= 3 ? dimension(e, project, color, units) : fallback;
      case 'leader':
        return points.length > 1 ? leader(e, points, color) : fallback;
      case 'hatch':
        return points.length >= 3 ? <Hatch entity={e} project={project} color={color}/> : fallback;
      case 'face': case 'solid':
        return points.length >= 3
          ? <path d={straightPath(points, true)} fill={color} fillOpacity={e.type === 'face' ? .18 : 1}/>
          : fallback;
      case 'insert': {
        const frame = expandInsert(e, project, ancestors, scales);
        if (!frame?.members.length) {
          return <g transform={`translate(${first.x} ${first.y})`}>
            <path d="M-6 0h12 M0-6v12"/>
            <text x={9} y={-4} fontSize={12} fill={color} stroke="none">{e.block}</text>
          </g>;
        }
        const stack = [...ancestors, frame.definition];
        return frame.members.map(({entity, byBlock, scales, tag, fixed}, i) => {
          const child = tag && !fixed ? {...entity, text: e.attributes?.[tag] ?? entity.text} : entity;
          const childColor = byBlock || selected || preview ? color : child.color ?? color;
          return <g key={i}>{graphic({...props, entity:child, color:childColor, project:frame.project}, stack, perspective, scales)}</g>;
        });
      }
      case 'point': {
        const r = Math.max(2.5, width);
        return <circle cx={first.x} cy={first.y} r={r} fill={color} stroke="none"/>;
      }
      case 'unknown': {
        if (!e.bounds) return null;
        const [l,b,r,t] = e.bounds;
        return <path d={straightPath([{x:l,y:b},{x:r,y:b},{x:r,y:t},{x:l,y:t}].map(project), true)}
          strokeDasharray="3 4"/>;
      }
      default: return fallback;
    }
  }
  return <g stroke={color} fill="none" strokeWidth={width} strokeDasharray={dashed}
    strokeLinecap="round" strokeLinejoin="round" opacity={preview && !ancestors.length ? .85 : undefined}
    pointerEvents="none">{shape()}</g>;
}

/** Read-only SVG overlay for pending geometry; input and picking stay on the CAD canvas. */
export function EntityGraphic(props: EntityGraphicProps) {
  const manager = typeof window === 'undefined' ? undefined :
    (window as Window & {__cadDocManager?: AcApDocManager}).__cadDocManager;
  const view = manager?.mainView || manager?.curView;
  return graphic(props, [], view?.internalCamera?.type === 'PerspectiveCamera');
}
