import {
  AcDb2dPolyline, AcDb3dPolyline, AcDbAlignedDimension, AcDbArc, AcDbBlockReference,
  AcDbCircle, AcDbDimension, AcDbEllipse, AcDbFace, AcDbHatch, AcDbLeader, AcDbLine,
  AcDbMText, AcDbPoint, AcDbPolyline, AcDbSpline, AcDbText, AcDbTrace,
  acgeTransformOcsPointToWcs, type AcCmColor, type AcDbEntity,
} from '@mlightcad/data-model';
import type { Bounds, Entity, EntityType, Point } from '../model';

// libredwg-web exposes the DWG lineweight index, including 29/30/31 for
// ByLayer / ByBlock / Default. The shared editor contract uses millimeters.
const weights = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
export function lineWeight(index: number): number | undefined {
  if (index < 0 || !Number.isFinite(index)) return undefined;
  if (index > 31) return index / 100;
  return weights[index] == null ? undefined : weights[index] / 100;
}

export function cssColor(color?: AcCmColor): string | undefined {
  const hex = color?.hexColor?.replace(/^0x/i, '#');
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : undefined;
}

export function point(p: Point): Point {
  return p.z === undefined ? { x: p.x, y: p.y } : { x: p.x, y: p.y, z: p.z };
}

function axisEnd(center: Point, axis: Point, radius: number): Point {
  return {
    x: center.x + axis.x * radius,
    y: center.y + axis.y * radius,
    z: (center.z ?? 0) + (axis.z ?? 0) * radius,
  };
}

function degrees(radians: number) {
  return radians * 180 / Math.PI;
}

export function entityBounds(raw: AcDbEntity): Bounds | undefined {
  try {
    const { min, max } = raw.geometricExtents;
    const bounds: Bounds = [min.x, min.y, max.x, max.y];
    if (bounds.every(Number.isFinite) && min.x <= max.x && min.y <= max.y) return bounds;
  } catch {
    // Some proxy entities and unresolved external references have no usable box.
  }
}

const types: Record<string, EntityType> = {
  LINE: 'line', LWPOLYLINE: 'polyline', POLYLINE: 'polyline', POINT: 'point',
  CIRCLE: 'circle', ARC: 'arc', ELLIPSE: 'ellipse', SPLINE: 'spline', TEXT: 'text',
  MTEXT: 'text', ATTRIB: 'text', ATTDEF: 'text', HATCH: 'hatch', INSERT: 'insert',
  DIMENSION: 'dimension', LEADER: 'leader', MULTILEADER: 'leader', '3DFACE': 'face',
  SOLID: 'solid', TRACE: 'solid', '3DSOLID': 'solid',
};

export function entityType(raw: AcDbEntity): EntityType {
  return types[raw.dxfTypeName] ?? 'unknown';
}

function inXY(raw: { normal: Point }) {
  const n = raw.normal;
  return Math.abs(n.x) < 1e-9 && Math.abs(n.y) < 1e-9 && Math.abs((n.z ?? 1) - 1) < 1e-9;
}

/** Samples only the paths a simple overlay cannot draw from control points.
 * Never use a sampled path as editable geometry or serialize it back to DWG. */
export function nativePath(raw: AcDbEntity): Point[] {
  if (!(raw instanceof AcDbSpline || raw instanceof AcDbPolyline || raw instanceof AcDb2dPolyline ||
    (raw instanceof AcDbEllipse && !raw.closed))) return [];
  const segments = raw.subGetIntersectCurves();
  if (segments.every(segment => segment.kind === 'line')) return [];
  const path: Point[] = [];
  for (const segment of segments) {
    const points = segment.kind === 'line' ? [segment.line.startPoint, segment.line.endPoint]
      : segment.kind === 'spline' ? segment.spline.getPoints(128) : segment.arc.getPoints(64);
    for (const p of points) {
      const previous = path[path.length - 1];
      if (!previous || previous.x !== p.x || previous.y !== p.y || previous.z !== p.z) path.push(point(p));
    }
  }
  if (raw.closed && path.length && (path[0].x !== path[path.length - 1].x || path[0].y !== path[path.length - 1].y)) {
    path.push({ ...path[0] });
  }
  return path;
}

/** Convert the active database object to a detached, serializable WCS record.
 * Default to read-only whenever our contract cannot represent all the geometry. */
export function nativeEntity(raw: AcDbEntity, layout = 'Model'): Entity {
  const handle = String(raw.objectId);
  const entity: Entity = {
    id: 'src:' + handle, handle, layout, sourceType: raw.dxfTypeName, type: entityType(raw),
    layer: raw.layer, points: [], bounds: entityBounds(raw), readOnly: true,
    color: raw.color?.isByLayer ? undefined : cssColor(raw.color),
    lineType: raw.lineType, lineWeight: lineWeight(raw.lineWeight),
  };
  const points = (...values: Point[]) => { entity.points = values.map(point); };
  if (raw instanceof AcDbLine) {
    points(raw.startPoint, raw.endPoint);
    entity.readOnly = !!raw.thickness;
  } else if (raw instanceof AcDbArc) {
    points(raw.startPoint, raw.midPoint, raw.endPoint);
    entity.readOnly = !inXY(raw) || !!raw.thickness;
  } else if (raw instanceof AcDbCircle) {
    points(raw.center);
    entity.radius = raw.radius;
    entity.readOnly = !inXY(raw) || !!raw.thickness;
  } else if (raw instanceof AcDbPolyline) {
    entity.points = Array.from({ length: raw.numberOfVertices }, (_, i) => point(raw.getPoint3dAt(i)));
    entity.closed = raw.closed;
    // This version of AcDbPolyline has no public width/bulge accessors. A
    // missing vertex profile on future engines must never allow flattening.
    type Vertex = { bulge?: number; startWidth?: number; endWidth?: number };
    const vertices = (raw as unknown as { _geo?: { vertices?: Vertex[] } })._geo?.vertices;
    entity.readOnly = !inXY(raw) || !!raw.thickness || vertices?.length !== raw.numberOfVertices ||
      !!vertices?.some(v => v.bulge || v.startWidth || v.endWidth);
  } else if (raw instanceof AcDb2dPolyline) {
    entity.points = Array.from({ length: raw.numberOfVertices }, (_, i) => {
      const p = raw.getPointAt(i);
      return point(acgeTransformOcsPointToWcs({ x: p.x, y: p.y, z: raw.elevation }, raw.normal));
    });
    entity.closed = raw.closed;
  } else if (raw instanceof AcDb3dPolyline) {
    entity.points = Array.from({ length: raw.numberOfVertices }, (_, i) => point(raw.getPointAt(i)));
    entity.closed = raw.closed;
  } else if (raw instanceof AcDbEllipse) {
    const curve = raw.subGetIntersectCurves()[0];
    if (curve?.kind === 'ellipseArc') {
      const axis = curve.arc;
      points(raw.center, axisEnd(raw.center, axis.majorAxis, raw.majorAxisRadius),
        axisEnd(raw.center, axis.minorAxis, raw.minorAxisRadius));
      entity.closed = raw.closed;
      entity.readOnly = !raw.closed || !inXY(raw);
    }
  } else if (raw instanceof AcDbSpline) {
    entity.points = raw.subGetGripPoints().map(point);
    entity.closed = raw.closed;
  } else if (raw instanceof AcDbText) {
    // For aligned TEXT the second point is the stable alignment anchor; its
    // first point shifts when the string or its width factor changes.
    const x = raw.horizontalMode;
    const y = raw.verticalMode;
    const aligned = raw.hasAlignmentPoint && x <= 2 && y >= 1 && y <= 3;
    points(aligned ? raw.alignmentPoint : raw.position);
    entity.text = raw.textString;
    entity.height = raw.height;
    entity.rotation = degrees(raw.rotation);
    entity.textWidthFactor = raw.widthFactor;
    if (aligned) entity.textAttachment = 3 * (3 - y) + x + 1;
    entity.readOnly = raw.dxfTypeName !== 'TEXT' || !inXY(raw) || (!aligned && (x !== 0 || y !== 0)) ||
      raw.isBackward || raw.isUpsideDown || !!raw.oblique || !(raw.widthFactor > 0) || !(raw.height > 0);
  } else if (raw instanceof AcDbMText) {
    points(raw.location);
    entity.text = raw.contents;
    entity.height = raw.height;
    entity.rotation = degrees(raw.rotation);
    entity.textAttachment = raw.attachmentPoint;
    // Never flatten formatting directives, fields, columns, or vertical text.
    entity.readOnly = !inXY(raw) || !(raw.height > 0) || raw.columnCount > 1 || raw.columnType !== 0 ||
      raw.backgroundFill || raw.drawingDirection !== 1 || raw.attachmentPoint < 1 || raw.attachmentPoint > 9 ||
      /\\(?!P|~)|[{}]|%<|>%/.test(raw.contents);
  } else if (raw instanceof AcDbBlockReference) {
    points(raw.position);
    entity.block = raw.blockName;
    entity.rotation = degrees(raw.rotation);
    const s = raw.scaleFactors;
    if (s.x > 0 && s.x === s.y && s.x === s.z) entity.scale = s.x;
    entity.attributes = Object.fromEntries(Array.from(raw.attributeIterator(), a => [a.tag, a.textString]));
    entity.readOnly = !entity.scale || !inXY(raw) || raw.columnCount > 1 || raw.rowCount > 1 ||
      !raw.blockTableRecord || raw.blockTableRecord.isXref;
  } else if (raw instanceof AcDbDimension) {
    if (raw instanceof AcDbAlignedDimension) points(raw.xLine1Point, raw.xLine2Point, raw.dimLinePoint);
    else points(raw.textPosition);
    entity.text = raw.dimensionText || String(raw.measurement ?? '');
  } else if (raw instanceof AcDbHatch) {
    entity.pattern = raw.patternName;
    entity.rotation = degrees(raw.patternAngle);
    // An associative HATCH has no grips. Only show a single exact boundary
    // in a block preview; flattening holes into the outer loop would be wrong.
    type Loop = { tessellate(): Point[] };
    const loops = (raw as unknown as { _geo?: { loops?: Loop[] } })._geo?.loops;
    if (loops?.length === 1 && typeof loops[0].tessellate === 'function') {
      entity.points = loops[0].tessellate().map(p =>
        point(acgeTransformOcsPointToWcs({ x: p.x, y: p.y, z: raw.elevation }, raw.normal)));
      entity.closed = true;
    }
  } else if (raw instanceof AcDbLeader) {
    entity.points = raw.vertices.map(point);
  } else if (raw instanceof AcDbPoint) {
    points(raw.position);
    entity.readOnly = false;
  } else if (raw instanceof AcDbFace) {
    entity.points = [0, 1, 2, 3].map(i => point(raw.getVertexAt(i)));
    entity.closed = true;
  } else if (raw instanceof AcDbTrace) {
    entity.points = [0, 1, 3, 2].map(i => point(raw.getPointAt(i)));
    entity.closed = true;
  }
  if (!entity.points.length || entity.points.some(p =>
    !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z ?? 0))) {
    entity.points = [];
    entity.readOnly = true;
  }
  return entity;
}
