import type {
  AcDbAttributeDefinition, AcDbBlockReference, AcDbBlockTableRecord, AcDbDatabase, AcDbEntity,
} from '@mlightcad/data-model';
import type {Entity, Point} from '../model';
import {cssColor, nativeEntity, nativePath} from '../native/convert';
import {radians, type Project} from './paths';

type Member = {
  entity: Entity; byBlock: boolean; tag?: string; fixed?: boolean; scales?: Point;
};
type Frame = {definition: AcDbBlockTableRecord; members: Member[]; project: Project};
// The runtime owns immutable source definitions. A new drawing gets new record identities.
const definitions = new WeakMap<AcDbBlockTableRecord, Member[]>();

function blockMember(raw: AcDbEntity): Member | null {
  if (raw.visibility === false) return null;
  const byBlock = raw.color.isByBlock || (raw.color.isByLayer && raw.layer === '0');
  if (raw.dxfTypeName === 'ATTDEF') {
    const def = raw as AcDbAttributeDefinition;
    if (def.isInvisible) return null;
    const entity: Entity = {
      id: String(def.objectId), layer: def.layer, type: 'text', points: [def.position],
      rotation: def.rotation * 180 / Math.PI, height: def.height, text: def.textString,
    };
    return {entity, byBlock, tag: def.tag, fixed: def.isConst};
  }
  if (raw.dxfTypeName === 'INSERT') {
    const ref = raw as AcDbBlockReference;
    const attributes: Record<string, string> = {};
    for (const a of ref.attributeIterator()) attributes[a.tag] = a.textString;
    return {byBlock, scales: ref.scaleFactors, entity: {
      id: String(ref.objectId), layer: ref.layer, type: 'insert', block: ref.blockName,
      points: [ref.position], rotation: ref.rotation * 180 / Math.PI, attributes,
    }};
  }
  const entity = nativeEntity(raw);
  if (!byBlock && !entity.color) entity.color = cssColor(raw.resolvedColor);
  const samples = nativePath(raw);
  if (samples.length > 1) {
    return {byBlock, entity: {...entity, type: 'polyline', points: samples, closed: false}};
  }
  if (entity.type === 'unknown' || !entity.points.length) return null;
  return {entity, byBlock};
}

function readDefinition(definition: AcDbBlockTableRecord): Member[] {
  const cached = definitions.get(definition);
  if (cached) return cached;
  const members: Member[] = [];
  for (const raw of definition.newIterator()) {
    const member = blockMember(raw);
    if (member) members.push(member);
  }
  definitions.set(definition, members);
  return members;
}

export function expandInsert(ref: Entity, project: Project, ancestors: AcDbBlockTableRecord[],
    scales?: Point): Frame | undefined {
  if (!ref.block || !ref.points[0] || ancestors.length > 16 || typeof window === 'undefined') return;
  const manager = (window as Window & {__cadDocManager?: {curDocument?: {database?: AcDbDatabase}}}).__cadDocManager;
  const tables = manager?.curDocument?.database?.tables;
  const definition = tables?.blockTable.getAt(ref.block);
  if (!definition || definition.isModelSapce || definition.isPaperSapce ||
      definition.isUnresolvedXref || ancestors.includes(definition)) return;
  const origin = definition.origin;
  const anchor = ref.points[0];
  const sx = scales?.x ?? ref.scale ?? 1, sy = scales?.y ?? ref.scale ?? 1;
  const rotation = radians(ref.rotation), cos = Math.cos(rotation), sin = Math.sin(rotation);
  // INSERT transforms child geometry relative to the block base point, not WCS zero.
  const nested: Project = p => {
    const u = (p.x - origin.x) * sx, v = (p.y - origin.y) * sy;
    return project({x: anchor.x + cos * u - sin * v, y: anchor.y + sin * u + cos * v,
      z: (anchor.z ?? 0) + ((p.z ?? 0) - (origin.z ?? 0)) * (scales?.z ?? ref.scale ?? 1)});
  };
  const members = readDefinition(definition).filter(({entity}) => {
    if (entity.layer === '0') return true;
    const layer = tables?.layerTable.getAt(entity.layer);
    return !layer?.isOff && !layer?.isFrozen;
  });
  return {definition, members, project: nested};
}
