export interface ElectronOpenedDwgFile {
  filePath: string;
  fileName: string;
  dirPath: string;
  byteLength: number;
  mtimeMs?: number;
  buffer: ArrayBuffer;
}

export interface ElectronOpenDwgFileNotice {
  filePath: string;
  fileName: string;
  dir: string;
}

export interface ElectronDialogFilter {
  name: string;
  extensions: string[];
}

export interface ElectronSaveFileResult {
  ok: boolean;
  canceled?: boolean;
  conflict?: boolean;
  error?: string;
  filePath?: string;
  fileName?: string;
  dirPath?: string;
  byteLength?: number;
  mtimeMs?: number;
  currentMtimeMs?: number | null;
}

export interface ElectronBridgeAPI {
  resourceUsage: () => Promise<{ cpu: number; memoryMiB: number }>;
  language: 'zh' | 'en';
  setLanguage: (value: 'zh' | 'en') => Promise<void>;
  onLanguage: (callback: (value: 'zh' | 'en') => void) => () => void;
  isElectron: boolean;
  platform: string;
  /** 打开原生文件对话框选择 .dwg 或 .dwg.cache.gz 文件 */
  openDwgFileDialog: () => Promise<ElectronOpenedDwgFile | null>;
  /** [01_dwg_render Stage1] 打开多格式原生文件对话框（默认支持多选） */
  openFilesDialog?: (options?: {
    title?: string;
    multiSelections?: boolean;
    filters?: ElectronDialogFilter[];
  }) => Promise<ElectronOpenedDwgFile[] | null>;
  /** [01_dwg_render Stage1] 通过 Electron webUtils 解析拖放 File 对象的真实磁盘路径 */
  getPathForFile?: (file: File) => string | null;
  /** [01_dwg_render Stage1] 原路径安全原子覆盖保存（含 expectedMtimeMs 乐观锁） */
  saveFileDirect?: (payload: {
    filePath: string;
    buffer: ArrayBuffer;
    expectedMtimeMs?: number;
  }) => Promise<ElectronSaveFileResult>;
  /** [01_dwg_render Stage1] 唤起原生「另存为」对话框并原子落盘 */
  saveFileAsDialog?: (payload: {
    title?: string;
    defaultFileName: string;
    filters?: ElectronDialogFilter[];
    buffer: ArrayBuffer;
  }) => Promise<ElectronSaveFileResult>;
  /** CAD 副本仅可写入用户选择的新路径，禁止覆盖已有文件。 */
  saveCadCopy?: (payload: {
    defaultFileName: string;
    buffer: ArrayBuffer;
    format: 'dwg' | 'dxf';
  }) => Promise<{ok:boolean; canceled?:boolean; error?:string}>;
  /** 打开原生文件夹对话框选择自定义工作区目录 */
  selectDirectory: () => Promise<string | null>;
  /** 获取本地内嵌 Express 服务基础 URL */
  getServerUrl: () => Promise<string>;
  /** 监听命令行或文件关联打开图纸事件，返回取消订阅函数 */
  onOpenDwgFile: (callback: (data: ElectronOpenDwgFileNotice) => void) => () => void;
  /** [01_dwg_render Stage1] 监听多格式命令行或文件关联打开事件，返回取消订阅函数 */
  onOpenFile?: (callback: (data: ElectronOpenDwgFileNotice) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronBridgeAPI;
  }
}
