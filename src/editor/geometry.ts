/** Operations work in drawing coordinates. The registry and the UI share these signatures. */
export { parsePoint, arcGeometry } from './geometry/math';
export { makeEntity } from './geometry/entities';
export { entityBounds, entityPath, entityGrips, measureEntity, splinePoint } from './geometry/paths';
export { entityInBounds, hitTest, snapPoint } from './geometry/query';
export { editGeometry } from './geometry/edit';

export const geometryCommands:Record<string,string>={
  move:'dx, dy, dz? (relative WCS displacement)',
  copy:'dx, dy, dz? (relative WCS displacement)',
  rotate:'angle (degrees), base?:Point, axis?:x|y|z|Point (direction, default z)',
  scale:'factor>0, base?:Point (uniform XYZ)',
  mirror:'a:Point, b:Point (axis), copy?:boolean (default false)',
  array:'rows, cols, dx, dy, levels?, dz? (counts include the original)',
  polarArray:'center:Point, count, angle? (degrees, default 360), rotate?:boolean (default true)',
  offset:'distance (positive left of path or outward on conics). Ellipse/spline require segments>=8 for a polyline approximation',
  grip:'index (zero-based vertex, then segment midpoints; circle 0 center, 1-4 radius; arc 3 center; ellipse 0 center, 1-4 axes), point:Point (absolute WCS)',
  properties:'layer?, color?, lineType?, lineWeight?, text?, height?, radius?, rotation?, scale?, pattern?, attributes?',
  trim:'line/polyline/arc/circle then boundary, end?:0|1 (default 1) or point?:Point on the part to discard (required for closed shapes)',
  extend:'open line/polyline/arc then boundary, end?:0|1 (default 1) or point?:Point near the end to extend',
  break:'line/polyline/arc/circle, point:Point, point2?:Point (required for closed shapes, remove the forward interval)',
  join:'connected lines or open polylines, no parameters',
  fillet:'two coplanar lines, radius (zero joins the corner)',
  chamfer:'two coplanar lines, distance, distance2?',
  explode:'polylines to individual lines',
  reverse:'line, polyline, arc or spline',
  close:'open polyline with at least three vertices',
  extrude:'closed planar polyline, height (signed Z), keep?:boolean (default true). Returns 3D faces, not a solid',
  delete:'no parameters',
};
