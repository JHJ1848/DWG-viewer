import { AcDbBaseWorker } from '@mlightcad/data-model';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';

const BIG_FONTS = new Set([
  'hztxt',
  'gbcbig',
  'gbhzfs',
  'tssdchn',
  'pkpmeng',
  'intecad',
  'hzfs',
  'china',
  'hz',
  'dxf_hztxt',
]);

/**
 * Strips path and extension, returning lowercase base font name
 */
function cleanFontName(name?: string): string {
  if (!name || typeof name !== 'string') return '';
  let str = name.trim();
  const lastSlash = Math.max(str.lastIndexOf('/'), str.lastIndexOf('\\'));
  if (lastSlash >= 0) {
    str = str.substring(lastSlash + 1);
  }
  const dotIndex = str.lastIndexOf('.');
  if (dotIndex > 0) {
    str = str.substring(0, dotIndex);
  }
  return str.toLowerCase().trim();
}

/**
 * Extracts TrueType font name from ACAD XData (Group 1000)
 */
function extractExtendedFontFromXData(xdata: any): string | undefined {
  if (!xdata || typeof xdata !== 'object') return undefined;

  const acad = xdata['ACAD'] || xdata['acad'];
  if (acad) {
    if (Array.isArray(acad)) {
      for (const item of acad) {
        if (!item) continue;
        if (
          (item.code === 1000 || item.group === 1000) &&
          typeof item.value === 'string' &&
          item.value.trim()
        ) {
          return item.value.trim();
        }
        if (typeof item === 'string' && item.trim()) {
          return item.trim();
        }
      }
    } else if (typeof acad === 'string' && acad.trim()) {
      return acad.trim();
    }
  }

  for (const key of Object.keys(xdata)) {
    const val = xdata[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (!item) continue;
        if (
          (item.code === 1000 || item.group === 1000) &&
          typeof item.value === 'string' &&
          item.value.trim()
        ) {
          return item.value.trim();
        }
      }
    }
  }
  return undefined;
}

/**
 * Enriches STYLE table entries directly from raw DWG objects in WASM memory before freeing:
 * 1. Reads TrueType extendedFont from ACAD XData (Group 1000).
 * 2. Reads fixed text height from DWG_TYPE_STYLE text_size.
 */
function enrichStylesFromRawDwg(instance: any, dwg: any, database: any) {
  if (!instance || !dwg || !database?.tables?.STYLE?.entries) return;
  const styleEntries = database.tables.STYLE.entries as any[];
  if (!Array.isArray(styleEntries) || styleEntries.length === 0) return;

  try {
    const wasm = instance.wasmInstance || instance;
    const getNumObjects = wasm.dwg_get_num_objects || instance.dwg_get_num_objects;
    const getObject = wasm.dwg_get_object || instance.dwg_get_object;
    const getFixedType = wasm.dwg_object_get_fixedtype || instance.dwg_object_get_fixedtype;
    const toObjectTio = wasm.dwg_object_to_object_tio || instance.dwg_object_to_object_tio;
    const getXData = wasm.dwg_object_entity_get_xdata || instance.dwg_object_entity_get_xdata;
    const dynApi =
      instance.dwg_dynapi_entity_data?.bind(instance) ||
      wasm.dwg_dynapi_entity_data?.bind(wasm);

    if (typeof getNumObjects !== 'function' || typeof getObject !== 'function') {
      return;
    }

    const numObjects = getNumObjects.call(wasm, dwg);
    const styleMap = new Map<string, any>();
    for (const entry of styleEntries) {
      if (entry.handle) styleMap.set(String(entry.handle).toUpperCase(), entry);
      if (entry.name) styleMap.set(String(entry.name).toUpperCase(), entry);
    }

    for (let i = 0; i < numObjects; i++) {
      const obj = getObject.call(wasm, dwg, i);
      if (!obj) continue;
      const fixedType = getFixedType ? getFixedType.call(wasm, obj) : 0;
      if (fixedType === 53) {
        // DWG_TYPE_STYLE
        const tio = toObjectTio ? toObjectTio.call(wasm, obj) : obj;
        let styleName = '';
        let fixedHeight = 0;
        if (dynApi && tio) {
          try {
            styleName = dynApi(tio, 'name') || '';
            fixedHeight = Number(dynApi(tio, 'text_size')) || 0;
          } catch {
            // ignore
          }
        }

        let extendedFont: string | undefined;
        if (getXData) {
          try {
            const xdata = getXData.call(wasm, obj);
            extendedFont = extractExtendedFontFromXData(xdata);
          } catch {
            // ignore
          }
        }

        const matched = styleMap.get(String(styleName).toUpperCase());
        if (matched) {
          if (extendedFont && !matched.extendedFont) {
            matched.extendedFont = extendedFont;
          }
          if (fixedHeight > 0 && (!matched.fixedTextHeight || matched.fixedTextHeight === 0)) {
            matched.fixedTextHeight = fixedHeight;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[ParserWorker] enrichStylesFromRawDwg skipped:', err);
  }
}

/**
 * Normalizes font settings in STYLE table:
 * Enforces unified pure single-line vector font (simplex.shx) for ALL western/numeric text,
 * paired with standard single-line Chinese bigfont (hztxt.shx).
 * Ensures numbers and letters are pure lines (not filled solid meshes) and have 100% consistent height with Chinese characters.
 */
function normalizeStyleEntries(styles: any[] | undefined) {
  if (!Array.isArray(styles)) return;
  for (const style of styles) {
    if (!style || typeof style !== 'object') continue;

    const fontClean = cleanFontName(style.font);
    const bigFontClean = cleanFontName(style.bigFont);

    // 1. Unify western/numeric font to 'simplex' (standard single-line vector font, pure stroke, no mesh fill)
    style.font = 'simplex';
    style.extendedFont = 'simplex';

    // 2. Ensure standard Chinese single-line BigFont (hztxt / gbcbig)
    if (BIG_FONTS.has(fontClean) && !bigFontClean) {
      style.bigFont = fontClean;
    } else if (bigFontClean) {
      style.bigFont = bigFontClean;
    } else {
      style.bigFont = 'hztxt';
    }
  }
}

/**
 * Converts Unicode superscript characters (³, ², ¹, ⁰) and legacy AutoCAD symbol codes (%%179, %%178)
 * into native AutoCAD MText single-line stacking syntax (e.g. m³ -> m{\S3^;}).
 * This ensures they are rendered directly by simplex.shx using pure vector single-stroke numbers,
 * completely preventing glyph-miss fallback to right arrows (→).
 */
function normalizeSpecialTextSymbols(str: string): string {
  if (!str || typeof str !== 'string') return str;

  return str
    // 立方米上标 ³ (\u00B3, \u2073, %%179) -> {\S3^;}
    .replace(/(?:[\u00B3\u2073]|%%179)/g, '{\\S3^;}')
    // 平方米上标 ² (\u00B2, \u2072, %%178) -> {\S2^;}
    .replace(/(?:[\u00B2\u2072]|%%178)/g, '{\\S2^;}')
    // 上标 ¹ (\u00B9, \u2071) -> {\S1^;}
    .replace(/[\u00B9\u2071]/g, '{\\S1^;}')
    // 上标 ⁰ (\u2070) -> {\S0^;}
    .replace(/\u2070/g, '{\\S0^;}')
    // 矫正若图纸中已存在的下标写法 \S^3; -> {\S3^;}
    .replace(/\\S\^([0-9]+);/g, '{\\S$1^;}');
}

/**
 * Normalizes inline font override codes and special symbols in MTEXT, TEXT, and ATTRIB strings.
 * 1. Converts superscript symbols (³, ²) to native AutoCAD single-line stacking syntax ({\S3^;}).
 * 2. Redirects all inline font overrides to pure single-line vector font \Fsimplex;.
 */
function normalizeInlineMTextFontCodes(ent: any) {
  if (!ent) return;
  const fields = ['text', 'value', 'dimensionText'];
  for (const field of fields) {
    let val = ent[field];
    if (typeof val === 'string' && val.length > 0) {
      // 1. 转义立方米/平方米等上标字符为 AutoCAD 原生纯单线上标堆叠语法
      val = normalizeSpecialTextSymbols(val);

      // 2. 将内联字体全部替换为纯单线西文字体 simplex
      if (/\\[Ff]/i.test(val)) {
        val = val.replace(/\\[Ff][^;]*;/gi, '\\Fsimplex;');
      }
      ent[field] = val;
    }
  }

  if (Array.isArray(ent.attribs)) {
    for (const attr of ent.attribs) {
      normalizeInlineMTextFontCodes(attr);
    }
  }
}

export interface DwgZStats {
  minZ: number;
  maxZ: number;
  medianZ: number;
  count: number;
  hasNonZeroZ: boolean;
  clampedBadPoints: number;
}

const MAX_SAFE_ENGINEERING_Z = 1e9;

/**
 * [01_dwg_render Stage2] 仅清洗非有限值 (NaN/Infinity) 或超限异常飞点 (|z| > 1e9)，
 * 保留真实三维高程与 Z 轴坐标，同时采集有限 Z 样本用于动态安全裁剪面计算。
 */
function sanitizeZCoordinate(
  rawValue: unknown,
  zAccumulator: number[],
  statsState: { clampedBadPoints: number }
): number | undefined {
  if (typeof rawValue !== 'number') return undefined;
  if (!Number.isFinite(rawValue) || Math.abs(rawValue) > MAX_SAFE_ENGINEERING_Z) {
    statsState.clampedBadPoints++;
    return 0;
  }
  if (zAccumulator.length < 40000) {
    zAccumulator.push(rawValue);
  }
  return rawValue;
}

function sanitizePointZ(
  pt: any,
  zAccumulator: number[],
  statsState: { clampedBadPoints: number }
): void {
  if (!pt || typeof pt !== 'object') return;
  if ('z' in pt && typeof pt.z === 'number') {
    const cleaned = sanitizeZCoordinate(pt.z, zAccumulator, statsState);
    if (cleaned !== undefined) pt.z = cleaned;
  }
}

function computeZStats(
  zSamples: number[],
  minZ: number,
  maxZ: number,
  totalCount: number,
  clampedBadPoints: number
): DwgZStats {
  if (totalCount === 0 || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
    return {
      minZ: 0,
      maxZ: 0,
      medianZ: 0,
      count: 0,
      hasNonZeroZ: false,
      clampedBadPoints,
    };
  }
  const sorted = zSamples.slice().sort((a, b) => a - b);
  const medianZ = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;
  const hasNonZeroZ = Math.abs(minZ) > 1e-4 || Math.abs(maxZ) > 1e-4;
  return {
    minZ,
    maxZ,
    medianZ,
    count: totalCount,
    hasNonZeroZ,
    clampedBadPoints,
  };
}

/**
 * [01_dwg_render Stage2] 保留真实有限 Z 高程并维持所有历史 2D/文本/XData 优化：
 * 1. Keeps non-plottable layers (plotFlag = 0) visible on screen.
 * 2. Preserves finite Z elevations (e.g., 3D geometry & surveying contours) while clamping NaN/Infinity/|Z|>1e9 bad outliers.
 * 3. Strips entity.xdata for memory/JSON efficiency.
 * 4. Maps LibreDWG LWPOLYLINE closed bit (512) -> DXF closed bit (1) and repairs spline-control POLYLINE2D flags.
 */
function normalizeEntityList(
  entities: any[] | undefined,
  zAccumulator: number[],
  extentsTracker: { minZ: number; maxZ: number; count: number; clampedBadPoints: number }
) {
  if (!Array.isArray(entities)) return;

  const trackZ = (raw: unknown): number | undefined => {
    const cleaned = sanitizeZCoordinate(raw, zAccumulator, extentsTracker);
    if (cleaned !== undefined) {
      if (cleaned < extentsTracker.minZ) extentsTracker.minZ = cleaned;
      if (cleaned > extentsTracker.maxZ) extentsTracker.maxZ = cleaned;
      extentsTracker.count++;
    }
    return cleaned;
  };

  const trackPoint = (pt: any) => {
    if (!pt || typeof pt !== 'object') return;
    if ('z' in pt && typeof pt.z === 'number') {
      const cleaned = trackZ(pt.z);
      if (cleaned !== undefined) pt.z = cleaned;
    }
  };

  for (let i = 0; i < entities.length; i++) {
    const ent = entities[i];
    if (!ent || typeof ent !== 'object') continue;

    // Strip entity-level XData (Extended Data binary/handle blobs).
    // AcDbLibreDwgConverter only copies entity.xdata for DXF export and never uses it for WebGL rendering.
    if ('xdata' in ent) {
      delete ent.xdata;
    }

    if (typeof ent.elevation === 'number') {
      const cleanedElev = trackZ(ent.elevation);
      if (cleanedElev !== undefined) ent.elevation = cleanedElev;
    }

    switch (ent.type) {
      case 'LWPOLYLINE': {
        if (typeof ent.flag === 'number' && (ent.flag & 512) !== 0) {
          ent.flag |= 1;
        }
        break;
      }
      case 'POLYLINE2D':
      case 'POLYLINE3D': {
        const verts = ent.vertices;
        if (Array.isArray(verts) && verts.length > 0) {
          let hasNonControl = false;
          for (let vIdx = 0; vIdx < verts.length; vIdx++) {
            const v = verts[vIdx];
            if (v && ((v.flag ?? 0) & 16) === 0) {
              hasNonControl = true;
              break;
            }
          }
          for (let vIdx = 0; vIdx < verts.length; vIdx++) {
            const v = verts[vIdx];
            if (!v) continue;
            if (!hasNonControl && typeof v.flag === 'number') {
              v.flag &= ~16;
            }
            if (typeof v.z === 'number') {
              const cleaned = trackZ(v.z);
              if (cleaned !== undefined) v.z = cleaned;
            }
            if (v.point) trackPoint(v.point);
          }
        }
        break;
      }
      case 'LINE': {
        trackPoint(ent.startPoint);
        trackPoint(ent.endPoint);
        break;
      }
      case 'SPLINE': {
        if (Array.isArray(ent.controlPoints)) {
          for (const pt of ent.controlPoints) {
            trackPoint(pt);
          }
        }
        if (Array.isArray(ent.fitPoints)) {
          for (const pt of ent.fitPoints) {
            trackPoint(pt);
          }
        }
        break;
      }
      case 'ARC':
      case 'CIRCLE':
      case 'ELLIPSE': {
        trackPoint(ent.center);
        break;
      }
      case 'INSERT': {
        trackPoint(ent.insertionPoint);
        if (Array.isArray(ent.attribs)) {
          for (const attr of ent.attribs) {
            trackPoint(attr?.startPoint);
            trackPoint(attr?.endPoint);
            trackPoint(attr?.insertionPoint);
            normalizeInlineMTextFontCodes(attr);
          }
        }
        break;
      }
      case 'DIMENSION':
      case 'ARC_DIMENSION':
      case 'LARGE_RAD_DIMENSION': {
        normalizeInlineMTextFontCodes(ent);
        break;
      }
      case 'TEXT':
      case 'MTEXT': {
        trackPoint(ent.startPoint);
        trackPoint(ent.endPoint);
        trackPoint(ent.insertionPoint);
        normalizeInlineMTextFontCodes(ent);
        break;
      }
      case 'POINT': {
        trackPoint(ent.position);
        break;
      }
      case '3DFACE':
      case 'SOLID':
      case 'TRACE': {
        trackPoint(ent.corner1);
        trackPoint(ent.corner2);
        trackPoint(ent.corner3);
        trackPoint(ent.corner4);
        break;
      }
      case 'RAY':
      case 'XLINE': {
        trackPoint(ent.basePoint);
        break;
      }
      default: {
        // 兜底保留未知实体中已存在的有限 Z 字段采样（如 MESH/3DSOLID 锚点）
        sanitizePointZ(ent.position, zAccumulator, extentsTracker);
        break;
      }
    }
  }
}

function normalizeDwgDatabase(db: any): DwgZStats {
  const emptyStats: DwgZStats = {
    minZ: 0,
    maxZ: 0,
    medianZ: 0,
    count: 0,
    hasNonZeroZ: false,
    clampedBadPoints: 0,
  };
  if (!db || typeof db !== 'object') return emptyStats;

  // 1. Ensure non-plottable layers (plotFlag === 0) are still visible on screen
  const layerEntries = db.tables?.LAYER?.entries;
  if (Array.isArray(layerEntries)) {
    for (const layer of layerEntries) {
      if (layer && typeof layer === 'object') {
        layer.plotFlag = 1;
      }
    }
  }

  // 2. Normalize text styles: strip path/extension, fix bigfont hijacking, fallback to simplex
  normalizeStyleEntries(db.tables?.STYLE?.entries);

  const zAccumulator: number[] = [];
  const extentsTracker = {
    minZ: Infinity,
    maxZ: -Infinity,
    count: 0,
    clampedBadPoints: 0,
  };

  // 3. Normalize Block table records and deduplicate top-level db.entities
  const blockEntries = db.tables?.BLOCK_RECORD?.entries;
  let hasModelSpaceBlockEntities = false;
  if (Array.isArray(blockEntries)) {
    for (const block of blockEntries) {
      if (block && Array.isArray(block.entities)) {
        normalizeEntityList(block.entities, zAccumulator, extentsTracker);
        const bName = String(block.name || '').toUpperCase();
        if (bName.includes('MODEL_SPACE') && block.entities.length > 0) {
          hasModelSpaceBlockEntities = true;
        }
      }
    }
  }

  if (hasModelSpaceBlockEntities) {
    db.entities = [];
  } else {
    normalizeEntityList(db.entities, zAccumulator, extentsTracker);
  }

  return computeZStats(
    zAccumulator,
    extentsTracker.minZ,
    extentsTracker.maxZ,
    extentsTracker.count,
    extentsTracker.clampedBadPoints
  );
}

let libreDwgInstancePromise: Promise<any> | null = null;

function getLibreDwgInstance() {
  if (!libreDwgInstancePromise) {
    libreDwgInstancePromise = LibreDwg.create('/wasm').catch((err) => {
      // [11_agent_refactor Phase0] 初始化失败时清空缓存的 Promise，避免单次加载抖动导致 Worker 永久不可用
      libreDwgInstancePromise = null;
      throw err;
    });
  }
  return libreDwgInstancePromise;
}

/**
 * Official @mlightcad/libredwg-converter Web Worker entry point
 * configured to load libredwg-web.wasm from the local /wasm directory.
 * Note: Gzip persistent caching (IndexedDB + .dwg.cache.gz file export/import)
 * is intercepted upstream in CachedLibreDwgConverter before worker invocation.
 */
class AcDbLibreDwgParserWorker extends AcDbBaseWorker<ArrayBuffer, unknown> {
  protected async executeTask(data: ArrayBuffer) {
    const instance = await getLibreDwgInstance();
    const dwg = instance.dwg_read_data(data, Dwg_File_Type.DWG);
    if (dwg == null) {
      throw new Error('LibreDWG 无法解析该 DWG 文件头或实体结构。');
    }
    const result = instance.convertEx(dwg);
    enrichStylesFromRawDwg(instance, dwg, result.database);
    instance.dwg_free(dwg);
    const zStats = normalizeDwgDatabase(result.database);
    const statsData =
      result.stats && typeof result.stats === 'object'
        ? { ...result.stats, zStats }
        : { zStats };
    return {
      model: result.database,
      data: statsData,
    };
  }
}

new AcDbLibreDwgParserWorker();


