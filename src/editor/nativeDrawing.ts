import type { AcApDocManager, AcTrView2d } from '@mlightcad/cad-simple-viewer';
import {
  AcGeBox2d, acdbHostApplicationServices, type AcDbBlockTableRecord, type AcDbEntity,
  type AcDbLayerTableRecord, type AcDbLayerTableRecordAttrs,
} from '@mlightcad/data-model';
import type { Bounds, Entity, Layer, Point } from './model';
import { cssColor, entityType, lineWeight, nativeEntity, point } from './native/convert';
export { nativeEntity, nativePath } from './native/convert';

type Query = {
  bounds?: Bounds; layer?: string; type?: string; limit?: number;
  offset?: number; text?: string; crossing?: boolean; excludeIds?: ReadonlySet<string>;
};
type LayerState = Pick<AcDbLayerTableRecord, 'standardFlags'|'isOff'|'color'|'linetype'|'lineWeight'>;
const units = [
  'unitless', 'in', 'ft', 'mi', 'mm', 'cm', 'm', 'km', 'µin', 'mil', 'yd', 'Å', 'nm', 'µm',
  'dm', 'dam', 'hm', 'Gm', 'au', 'ly', 'pc', 'US-ft', 'US-in', 'US-yd', 'US-mi',
];

function box([a, b, c, d]: Bounds) {
  if (![a,b,c,d].every(Number.isFinite)) throw new Error('INVALID_BOUNDS');
  return new AcGeBox2d({ x: Math.min(a,c), y: Math.min(b,d) }, { x: Math.max(a,c), y: Math.max(b,d) });
}

function handleOf(id: string) {
  const handle = id.startsWith('src:') ? id.slice(4) : id;
  return /^[0-9a-f]+$/i.test(handle) ? handle.toUpperCase() : handle;
}

function layerValue(raw: AcDbLayerTableRecord): Layer {
  return {
    name: raw.name, color: cssColor(raw.color) ?? '#ffffff', visible: !raw.isOff,
    locked: raw.isLocked, frozen: raw.isFrozen, lineType: raw.linetype,
    lineWeight: lineWeight(raw.lineWeight),
  };
}

function layerState(raw: AcDbLayerTableRecord): LayerState {
  return {
    standardFlags: raw.standardFlags, isOff: raw.isOff, color: raw.color.clone(),
    linetype: raw.linetype, lineWeight: raw.lineWeight,
  };
}

/** The preview database stays a source of geometry. Edited objects are drawn
 * by the workbench, with their originals temporarily hidden in this view. */
export class NativeDrawing {
  private readonly manager: AcApDocManager;
  private readonly view: AcTrView2d;
  private readonly doc;
  private readonly db;
  private readonly layouts = new Map<string, string>();
  private readonly spaces = new Map<string, AcDbBlockTableRecord>();
  private readonly blocks: string[] = [];
  private readonly changedLayers = new Map<string, LayerState>();
  private readonly appliedWeights = new Map<string, number | undefined>();
  private readonly hidden = new Set<string>();
  private highlighted = new Set<string>();
  private disposed = false;
  private navigation = 0;

  constructor() {
    const manager = (window as Window & { __cadDocManager?: AcApDocManager }).__cadDocManager;
    if (!manager?.curDocument?.database || !(manager.mainView || manager.curView)) {
      throw new Error('DOCUMENT_NOT_READY');
    }
    this.manager = manager;
    this.doc = manager.curDocument;
    this.db = this.doc.database;
    this.view = manager.mainView || manager.curView;
    const table = this.db.tables.blockTable;
    // Imported Model can retain the synthesized block table's previous owner
    // id. Name lookup and the renderer still hold the correct geometry.
    const model = table.modelSpace.objectId;
    this.layouts.set('Model', model);
    this.spaces.set(model, table.modelSpace);
    for (const record of table.newIterator()) {
      if (record.isPaperSapce) this.spaces.set(record.objectId, record);
      if (record.name && !record.name.startsWith('*') && !record.isXref && !record.isUnresolvedXref) {
        this.blocks.push(record.name);
      }
    }
    const entries = Array.from(this.db.objects.layout.newIterator()).sort((a,b) => a.tabOrder - b.tabOrder);
    for (const entry of entries) {
      const id = entry.blockTableRecordId;
      if (id !== model && entry.layoutName && this.spaces.has(id)) this.layouts.set(entry.layoutName, id);
    }
  }

  private current() {
    return !this.disposed && this.manager.curDocument === this.doc && this.doc.database === this.db &&
      (this.manager.mainView || this.manager.curView) === this.view;
  }

  private active() {
    if (!this.current()) throw new Error('DOCUMENT_CHANGED');
    const id = this.view.activeLayoutBtrId || this.db.currentSpaceId;
    const record = this.spaces.get(id);
    const name = Array.from(this.layouts).find(([, value]) => value === id)?.[0];
    if (!record || !name) throw new Error('LAYOUT_UNAVAILABLE');
    return { name, record };
  }

  info() {
    return {
      layout: this.active().name, layouts: Array.from(this.layouts.keys()),
      units: units[this.db.insunits] ?? 'unitless', blocks: [...this.blocks],
    };
  }

  layers(): Layer[] {
    if (!this.current()) throw new Error('DOCUMENT_CHANGED');
    return Array.from(this.db.tables.layerTable.newIterator(), record => {
      const layer = layerValue(record);
      if (this.appliedWeights.has(layer.name)) layer.lineWeight = this.appliedWeights.get(layer.name);
      return layer;
    });
  }

  get(id: string): Entity | undefined {
    const { name, record } = this.active();
    const raw = record.getIdAt(handleOf(id));
    return raw ? nativeEntity(raw, name) : undefined;
  }

  private visible(raw: AcDbEntity) {
    const layer = this.db.tables.layerTable.getAt(raw.layer);
    return raw.visibility && !this.hidden.has(raw.objectId) && !this.doc.isObjectHidden(raw.objectId) &&
      !layer?.isFrozen && !layer?.isOff && this.view.getEntityVisible(raw.objectId) !== false;
  }

  private inBounds(bounds: Bounds, crossing: boolean) {
    const shape = box(bounds);
    const mode = crossing ? 'crossing' : 'window';
    // This protected collector also refines sparse polyline hits against the
    // geometry. The public selectByBoxWithMode changes the user's selection.
    const collector = this.view as unknown as {
      collectSelectionIdsByBox?: (area: AcGeBox2d, mode: 'crossing'|'window') => string[];
    };
    if (collector.collectSelectionIdsByBox) return collector.collectSelectionIdsByBox(shape, mode);
    return this.view.search(shape, { selectionMode: mode }).filter(h => h.children?.length !== 0).map(h => h.id);
  }

  query(options: Query = {}): { items: Entity[]; total: number } {
    const { name, record } = this.active();
    const items: Entity[] = [];
    const { bounds, crossing = true, type, layer, excludeIds } = options;
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const limit = Math.max(0, Math.floor(options.limit ?? 100));
    const needle = options.text?.trim().toLowerCase();
    // Iterate the native table for a complete inventory, but query the spatial
    // index for window selection. Avoid allocating every entity of a large DWG.
    const records = bounds
      ? Array.from(new Set(this.inBounds(bounds, crossing)), handle => record.getIdAt(handle))
      : record.newIterator();
    let total = 0;
    for (const raw of records) {
      if (!raw || (bounds && !this.visible(raw))) continue;
      if (excludeIds?.size && excludeIds.has('src:' + raw.objectId)) continue;
      if (layer && raw.layer !== layer) continue;
      if (type && entityType(raw) !== type.toLowerCase() && raw.dxfTypeName !== type.toUpperCase()) continue;
      let entity: Entity | undefined;
      if (needle) {
        if (!['text', 'insert', 'dimension'].includes(entityType(raw))) continue;
        entity = nativeEntity(raw, name);
        if (![entity.text, entity.block, ...Object.values(entity.attributes ?? {})]
          .some(s => s?.toLowerCase().includes(needle))) continue;
      }
      if (total++ >= offset && items.length < limit) items.push(entity ?? nativeEntity(raw, name));
    }
    return { items, total };
  }

  pick(p: Point, tolerancePx = 5): Entity | undefined {
    const { name, record } = this.active();
    for (const hit of this.view.pick(p, tolerancePx, false)) {
      // A drill-through hit in a paper viewport is in model coordinates.
      // Do not edit or highlight it as if it were a paper entity.
      if (hit.viewportId) continue;
      const raw = record.getIdAt(hit.id);
      if (raw && this.visible(raw)) return nativeEntity(raw, name);
    }
  }

  highlight(ids: string[]) {
    if (!this.current()) return;
    const next = new Set(ids.map(handleOf).filter(id => !this.hidden.has(id) && this.view.hasEntity(id)));
    const remove = [...this.highlighted].filter(id => !next.has(id));
    const add = [...next].filter(id => !this.highlighted.has(id));
    if (remove.length) this.view.unhighlight(remove);
    if (add.length) this.view.highlight(add);
    this.highlighted = next;
  }

  hide(ids: string[]) {
    if (!this.current()) return;
    const target = new Set(ids.map(handleOf));
    const restore = [...this.hidden].filter(id => !target.has(id));
    if (restore.length) {
      // MLightCAD only exposes a take-all operation. Reinsert unrelated
      // HIDEOBJECTS entries so an undo cannot unhide someone else's geometry.
      const removed = new Set(restore);
      for (const id of this.doc.takeHiddenObjects()) if (!removed.has(id)) this.doc.addHiddenObject(id);
      for (const id of restore) {
        this.hidden.delete(id);
        const raw = this.db.tables.blockTable.getEntityById(id);
        if (raw) this.view.setEntitySceneVisible(id, raw.visibility);
      }
    }
    for (const id of target) {
      if (this.hidden.has(id) || this.doc.isObjectHidden(id)) continue;
      if (!this.db.tables.blockTable.getEntityById(id)) continue;
      if (this.highlighted.delete(id)) this.view.unhighlight([id]);
      this.doc.addHiddenObject(id);
      this.hidden.add(id);
      this.view.setEntitySceneVisible(id, false);
    }
  }

  applyLayers(layers: Layer[]) {
    if (!this.current()) throw new Error('DOCUMENT_CHANGED');
    for (const value of layers) {
      const raw = this.db.tables.layerTable.getAt(value.name);
      if (!raw) continue; // New overlay-only layers belong to the workbench.
      const original = this.changedLayers.get(raw.name) ?? layerState(raw);
      const changes: Partial<AcDbLayerTableRecordAttrs> = {};
      // Older isFrozen/isLocked setters only OR the bits, so clear them
      // explicitly on thaw / unlock while preserving all unrelated DWG flags.
      const flags = (raw.standardFlags & ~5) | (value.frozen ? 1 : 0) | (value.locked ? 4 : 0);
      if (raw.standardFlags !== flags) changes.standardFlags = flags;
      if (raw.isOff === value.visible) changes.isOff = !value.visible;
      const hex = value.color?.toLowerCase();
      if (/^#[\da-f]{6}$/.test(hex) && cssColor(raw.color) !== hex) {
        changes.color = cssColor(original.color) === hex ? original.color.clone()
          : raw.color.clone().setRGBValue(parseInt(hex.slice(1), 16));
      }
      if (value.lineType && value.lineType !== raw.linetype) changes.linetype = value.lineType;
      const previous = this.appliedWeights.has(raw.name) ? this.appliedWeights.get(raw.name) : lineWeight(raw.lineWeight);
      if (previous !== value.lineWeight) {
        changes.lineWeight = value.lineWeight === lineWeight(original.lineWeight)
          ? original.lineWeight : value.lineWeight == null ? -3 : Math.round(value.lineWeight * 100);
        this.appliedWeights.set(raw.name, value.lineWeight);
      }
      if (!Object.keys(changes).length) continue;
      this.changedLayers.set(raw.name, original);
      Object.assign(raw, changes);
      this.view.updateLayer(raw, changes);
    }
  }

  async setLayout(name: string) {
    if (!this.current()) throw new Error('DOCUMENT_CHANGED');
    const id = this.layouts.get(name);
    if (!id) throw new Error('LAYOUT_UNAVAILABLE');
    const token = ++this.navigation;
    if (this.view.activeLayoutBtrId !== id) {
      this.highlight([]);
      const table = this.db.tables.blockTable;
      const model = table.modelSpace;
      // MLightCAD checks ownerId when assigning db.currentSpaceId. For the
      // imported Model record only, temporarily align that id when both public
      // lookups prove identity. Restore the unmodified source on any outcome.
      const repair = model.objectId === id && model.ownerId !== table.objectId &&
        this.db.getObjectById(id) === model && table.getAt(model.name) === model;
      const owner = model.ownerId;
      try {
        if (repair) model.ownerId = table.objectId;
        if (table.getIdAt(id) !== this.spaces.get(id)) throw new Error('LAYOUT_UNAVAILABLE');
        acdbHostApplicationServices().layoutManager.setCurrentLayoutBtrId(id, this.db);
      } finally {
        if (repair) model.ownerId = owner;
      }
    }
    const ready = await this.view.waitUntilIdle(15000);
    if (token !== this.navigation || !this.current()) throw new Error('DOCUMENT_CHANGED');
    if (!ready || this.view.activeLayoutBtrId !== id || this.db.currentSpaceId !== id) {
      throw new Error('LAYOUT_UNAVAILABLE');
    }
  }

  screenToWorld(p: Point): Point {
    const offset = this.view.canvasToContainer({ x: 0, y: 0 });
    return point(this.view.screenToWorld({ x: p.x - offset.x, y: p.y - offset.y }));
  }

  worldToScreen(p: Point): Point {
    return point(this.view.canvasToContainer(this.view.worldToScreen(p)));
  }

  zoom(bounds: Bounds, margin = 1.2) {
    if (!this.current()) throw new Error('DOCUMENT_CHANGED');
    this.view.zoomTo(box(bounds), margin);
  }

  dispose() {
    if (this.current()) {
      this.highlight([]);
      this.hide([]);
      for (const [name, saved] of this.changedLayers) {
        const raw = this.db.tables.layerTable.getAt(name);
        if (!raw) continue;
        Object.assign(raw, saved);
        this.view.updateLayer(raw, saved);
      }
    }
    this.disposed = true;
    this.changedLayers.clear();
    this.appliedWeights.clear();
  }
}
