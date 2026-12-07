/**
 * [01_dwg_render Stage1] 统一文件格式注册中心 (src/shared/fileFormats.ts)
 * 保持零 DOM、纯 TypeScript / ESM 实现，供 React 前端、Node 服务端 (server.ts)、
 * Electron 主进程以及后续 OperationRegistry/HostBridge 共同引用。
 */

export type FileCategory =
  | 'cad'
  | 'pdf'
  | 'word'
  | 'excel'
  | 'text'
  | 'markdown'
  | 'model3d';

export interface FileFormatCapabilities {
  canPreview: boolean;
  canEdit: boolean;
  /** 是否允许在本地工作区直接原子覆盖保存（如 FBX 编辑后仅支持导出/另存为 GLB 等开放格式） */
  canOverwriteSave: boolean;
  exportExtensions: string[];
}

export interface FileFormatDescriptor extends FileFormatCapabilities {
  category: FileCategory;
  /** 归一化小写扩展名（含前导点号，如 `.dwg`、`.dwg.cache.gz`） */
  ext: string;
  /** 面向最终用户的简明格式名称 */
  label: string;
  mimeType: string;
  /** 是否为 DWG Gzip 压缩预览缓存 */
  isCacheArchive?: boolean;
}

const COMPOUND_FORMATS: FileFormatDescriptor[] = [
  {
    category: 'cad',
    ext: '.dwg.cache.gz',
    label: 'CAD 缓存',
    mimeType: 'application/gzip',
    canPreview: true,
    canEdit: false,
    canOverwriteSave: false,
    exportExtensions: ['.dwg.cache.gz'],
    isCacheArchive: true,
  },
  {
    category: 'cad',
    ext: '.cache.gz',
    label: 'CAD 缓存',
    mimeType: 'application/gzip',
    canPreview: true,
    canEdit: false,
    canOverwriteSave: false,
    exportExtensions: ['.dwg.cache.gz'],
    isCacheArchive: true,
  },
  {
    category: 'cad',
    ext: '.dwg.gz',
    label: 'CAD 缓存',
    mimeType: 'application/gzip',
    canPreview: true,
    canEdit: false,
    canOverwriteSave: false,
    exportExtensions: ['.dwg.cache.gz'],
    isCacheArchive: true,
  },
];

const SIMPLE_FORMAT_MAP: Record<string, FileFormatDescriptor> = {
  '.dwg': {
    category: 'cad',
    ext: '.dwg',
    label: 'DWG 图纸',
    mimeType: 'application/acad',
    canPreview: true,
    canEdit: false,
    canOverwriteSave: false,
    exportExtensions: ['.dwg.cache.gz'],
  },
  '.gz': {
    category: 'cad',
    ext: '.gz',
    label: 'CAD 缓存',
    mimeType: 'application/gzip',
    canPreview: true,
    canEdit: false,
    canOverwriteSave: false,
    exportExtensions: ['.dwg.cache.gz'],
    isCacheArchive: true,
  },
  '.pdf': {
    category: 'pdf',
    ext: '.pdf',
    label: 'PDF 文档',
    mimeType: 'application/pdf',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.pdf'],
  },
  '.docx': {
    category: 'word',
    ext: '.docx',
    label: 'Word 文档',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.docx', '.html'],
  },
  '.xlsx': {
    category: 'excel',
    ext: '.xlsx',
    label: 'Excel 表格',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.xlsx', '.csv'],
  },
  '.csv': {
    category: 'excel',
    ext: '.csv',
    label: 'CSV 表格',
    mimeType: 'text/csv; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.csv', '.xlsx'],
  },
  '.md': {
    category: 'markdown',
    ext: '.md',
    label: 'Markdown',
    mimeType: 'text/markdown; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.md', '.html'],
  },
  '.markdown': {
    category: 'markdown',
    ext: '.markdown',
    label: 'Markdown',
    mimeType: 'text/markdown; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.md', '.html'],
  },
  '.txt': {
    category: 'text',
    ext: '.txt',
    label: '纯文本',
    mimeType: 'text/plain; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.txt'],
  },
  '.json': {
    category: 'text',
    ext: '.json',
    label: 'JSON',
    mimeType: 'application/json; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.json', '.txt'],
  },
  '.log': {
    category: 'text',
    ext: '.log',
    label: '日志',
    mimeType: 'text/plain; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.log', '.txt'],
  },
  '.xml': {
    category: 'text',
    ext: '.xml',
    label: 'XML',
    mimeType: 'application/xml; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.xml', '.txt'],
  },
  '.yaml': {
    category: 'text',
    ext: '.yaml',
    label: 'YAML',
    mimeType: 'text/yaml; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.yaml', '.txt'],
  },
  '.yml': {
    category: 'text',
    ext: '.yml',
    label: 'YAML',
    mimeType: 'text/yaml; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.yml', '.txt'],
  },
  '.ini': {
    category: 'text',
    ext: '.ini',
    label: '配置文本',
    mimeType: 'text/plain; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.ini', '.txt'],
  },
  '.ts': {
    category: 'text',
    ext: '.ts',
    label: 'TypeScript',
    mimeType: 'text/plain; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.ts', '.txt'],
  },
  '.js': {
    category: 'text',
    ext: '.js',
    label: 'JavaScript',
    mimeType: 'text/plain; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.js', '.txt'],
  },
  '.css': {
    category: 'text',
    ext: '.css',
    label: 'CSS',
    mimeType: 'text/css; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.css', '.txt'],
  },
  '.html': {
    category: 'text',
    ext: '.html',
    label: 'HTML',
    mimeType: 'text/html; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.html', '.txt'],
  },
  '.glb': {
    category: 'model3d',
    ext: '.glb',
    label: '3D 模型 (GLB)',
    mimeType: 'model/gltf-binary',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.glb', '.gltf', '.obj', '.stl'],
  },
  '.gltf': {
    category: 'model3d',
    ext: '.gltf',
    label: '3D 模型 (glTF)',
    mimeType: 'model/gltf+json',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.gltf', '.glb', '.obj', '.stl'],
  },
  '.fbx': {
    category: 'model3d',
    ext: '.fbx',
    label: '3D 模型 (FBX)',
    mimeType: 'application/octet-stream',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: false,
    exportExtensions: ['.glb', '.gltf', '.obj', '.stl'],
  },
  '.obj': {
    category: 'model3d',
    ext: '.obj',
    label: '3D 模型 (OBJ)',
    mimeType: 'text/plain; charset=utf-8',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.obj', '.glb', '.stl'],
  },
  '.stl': {
    category: 'model3d',
    ext: '.stl',
    label: '3D 模型 (STL)',
    mimeType: 'model/stl',
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.stl', '.glb', '.obj'],
  },
};

const CATEGORY_CAPABILITIES_MAP: Record<FileCategory, FileFormatCapabilities> = {
  cad: {
    canPreview: true,
    canEdit: false,
    canOverwriteSave: false,
    exportExtensions: ['.dwg.cache.gz'],
  },
  pdf: {
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.pdf'],
  },
  word: {
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.docx', '.html'],
  },
  excel: {
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.xlsx', '.csv'],
  },
  markdown: {
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.md', '.html'],
  },
  text: {
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.txt'],
  },
  model3d: {
    canPreview: true,
    canEdit: true,
    canOverwriteSave: true,
    exportExtensions: ['.glb', '.gltf', '.obj', '.stl'],
  },
};

export const SUPPORTED_EXTENSIONS: string[] = [
  ...COMPOUND_FORMATS.map((f) => f.ext),
  ...Object.keys(SIMPLE_FORMAT_MAP),
];

export const CATEGORY_LABELS: Record<FileCategory, string> = {
  cad: 'CAD 图纸',
  pdf: 'PDF',
  word: 'Word',
  excel: '表格',
  markdown: 'Markdown',
  text: '文本',
  model3d: '3D 模型',
};

/**
 * 提取归一化小写扩展名（优先识别复合扩展名如 `.dwg.cache.gz`，自动兼容 `?name=...`/`?path=...` 代理 URL 并剥离查询与哈希）。
 */
export function extractNormalizedExtension(fileName: string): string {
  const raw = String(fileName || '').trim();
  if (!raw) return '';
  let candidate = raw.split(/[?#]/)[0];
  const basePath = candidate.split(/[\\/]/).pop() || '';
  if (!basePath.includes('.') && raw.includes('?')) {
    const queryStr = raw.slice(raw.indexOf('?') + 1).split('#')[0];
    try {
      const params = new URLSearchParams(queryStr);
      const inner = params.get('name') || params.get('path');
      if (inner) candidate = inner;
    } catch {
      // ignore invalid query params
    }
  }
  const base = candidate.split(/[\\/]/).pop() || '';
  const lower = base.toLowerCase();
  for (const compound of COMPOUND_FORMATS) {
    if (lower.endsWith(compound.ext)) {
      return compound.ext;
    }
  }
  const dotIdx = lower.lastIndexOf('.');
  return dotIdx > 0 ? lower.slice(dotIdx) : '';
}

/**
 * 依据文件二进制头部魔数嗅探受支持格式（用于无扩展名或需强特征校验的场景）。
 */
export function sniffFormatFromMagicBytes(
  headerBytes?: Uint8Array | ArrayBuffer | null
): FileFormatDescriptor | null {
  if (!headerBytes) return null;
  const bytes = headerBytes instanceof Uint8Array ? headerBytes : new Uint8Array(headerBytes);
  if (bytes.byteLength < 4) return null;

  // PDF: "%PDF"
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return SIMPLE_FORMAT_MAP['.pdf'];
  }
  // GLB: "glTF"
  if (bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
    return SIMPLE_FORMAT_MAP['.glb'];
  }
  // DWG: "AC10"
  if (bytes[0] === 0x41 && bytes[1] === 0x43 && bytes[2] === 0x31 && bytes[3] === 0x30) {
    return SIMPLE_FORMAT_MAP['.dwg'];
  }
  // GZIP: 0x1F 0x8B
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return COMPOUND_FORMATS[0];
  }
  // Kaydara FBX Binary
  if (bytes.byteLength >= 18) {
    let ascii = '';
    for (let i = 0; i < 18; i++) ascii += String.fromCharCode(bytes[i]);
    if (ascii.startsWith('Kaydara FBX Binary')) {
      return SIMPLE_FORMAT_MAP['.fbx'];
    }
  }
  return null;
}

/**
 * 探测文件格式描述符：优先匹配文件名扩展名，扩展名缺失或未知时回退魔数嗅探。
 */
export function detectFileFormat(
  fileName: string,
  headerBytes?: Uint8Array | ArrayBuffer | null
): FileFormatDescriptor | null {
  const ext = extractNormalizedExtension(fileName);
  if (ext) {
    for (const compound of COMPOUND_FORMATS) {
      if (compound.ext === ext) return compound;
    }
    if (SIMPLE_FORMAT_MAP[ext]) {
      return SIMPLE_FORMAT_MAP[ext];
    }
  }
  return sniffFormatFromMagicBytes(headerBytes);
}

export function isSupportedFileName(fileName: string): boolean {
  return detectFileFormat(fileName) !== null;
}

export function isDwgCacheFileName(fileName: string): boolean {
  const fmt = detectFileFormat(fileName);
  return Boolean(fmt?.isCacheArchive);
}

export function getMimeType(fileName: string): string {
  return detectFileFormat(fileName)?.mimeType || 'application/octet-stream';
}

export const getMimeTypeForFile = getMimeType;

export function getFormatCapabilities(category: FileCategory): FileFormatCapabilities {
  const caps = CATEGORY_CAPABILITIES_MAP[category];
  return {
    canPreview: caps.canPreview,
    canEdit: caps.canEdit,
    canOverwriteSave: caps.canOverwriteSave,
    exportExtensions: [...caps.exportExtensions],
  };
}

export function getFileInputAcceptAttribute(): string {
  return Object.keys(SIMPLE_FORMAT_MAP).join(',');
}

/**
 * 替换文件扩展名为指定目标扩展名（正确处理 `.dwg.cache.gz` 等复合后缀）。
 */
export function replaceFileExtension(fileName: string, targetExt: string): string {
  const normalizedTarget = targetExt.startsWith('.') ? targetExt : `.${targetExt}`;
  const currentExt = extractNormalizedExtension(fileName);
  const base = String(fileName || '').trim() || 'untitled';
  if (!currentExt) return `${base}${normalizedTarget}`;
  return `${base.slice(0, base.length - currentExt.length)}${normalizedTarget}`;
}
