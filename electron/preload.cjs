/**
 * Electron 安全预加载桥接脚本 (electron/preload.cjs)
 * 职责：
 * 1. 向渲染进程暴露受控的 window.electronAPI 接口；
 * 2. 注入应用服务端口获取能力 (getServerUrl) 与命令行图纸关联监听 (onOpenDwgFile)；
 * 3. 增强类型与调用容错，保障文件选择与工作区切换原生能力稳定。
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

let cachedServerUrl = 'http://127.0.0.1:3000';
ipcRenderer.invoke('app:getServerUrl').then((url) => {
  if (url) cachedServerUrl = url;
}).catch(() => {});

contextBridge.exposeInMainWorld('electronAPI', {
  resourceUsage: () => ipcRenderer.invoke('app:resourceUsage'),
  language: ipcRenderer.sendSync('settings:getLanguage'),
  setLanguage: value => ipcRenderer.invoke('settings:setLanguage', value),
  onLanguage: callback => {
    const handler = (_event, value) => callback(value);
    ipcRenderer.on('settings:language', handler);
    return () => ipcRenderer.removeListener('settings:language', handler);
  },
  isElectron: true,
  platform: process.platform,
  /**
   * 调用原生文件对话框选择并读取本地 .dwg / .dwg.cache.gz 文件 (向后兼容)
   */
  openDwgFileDialog: async () => {
    try {
      return await ipcRenderer.invoke('dialog:openDwgFile');
    } catch (err) {
      console.error('[Preload] openDwgFileDialog error:', err);
      return null;
    }
  },
  /**
   * [01_dwg_render Stage1] 调用原生多格式文件对话框（支持多选）
   */
  openFilesDialog: async (options) => {
    try {
      return await ipcRenderer.invoke('dialog:openFile', options);
    } catch (err) {
      console.error('[Preload] openFilesDialog error:', err);
      return null;
    }
  },
  /**
   * [01_dwg_render Stage1] 通过 Electron webUtils 解析拖放 File 对象的真实磁盘路径
   */
  getPathForFile: (file) => {
    try {
      if (!file || typeof webUtils?.getPathForFile !== 'function') return null;
      const p = webUtils.getPathForFile(file);
      return p || null;
    } catch {
      return null;
    }
  },
  /**
   * [01_dwg_render Stage1] 原路径安全原子覆盖保存本地文件（支持 expectedMtimeMs 乐观锁）
   */
  saveFileDirect: async (payload) => {
    try {
      return await ipcRenderer.invoke('file:saveDirect', payload);
    } catch (err) {
      return { ok: false, error: err?.message || 'saveFileDirect IPC failed' };
    }
  },
  /**
   * [01_dwg_render Stage1] 唤起原生「另存为」对话框并原子落盘
   */
  saveFileAsDialog: async (payload) => {
    try {
      return await ipcRenderer.invoke('file:saveAsDialog', payload);
    } catch (err) {
      return { ok: false, error: err?.message || 'saveFileAsDialog IPC failed' };
    }
  },
  saveCadCopy: payload => ipcRenderer.invoke('file:saveCadCopy', payload),
  /**
   * 调用原生文件夹对话框选择自定义工作区目录
   */
  selectDirectory: async () => {
    try {
      return await ipcRenderer.invoke('dialog:selectDirectory');
    } catch (err) {
      console.error('[Preload] selectDirectory error:', err);
      return null;
    }
  },
  /**
   * 获取本地内嵌 Express 服务基础 URL (如 http://127.0.0.1:3000)
   */
  getServerUrl: async () => {
    try {
      const url = await ipcRenderer.invoke('app:getServerUrl');
      if (url) cachedServerUrl = url;
      return cachedServerUrl;
    } catch {
      return cachedServerUrl;
    }
  },
  /**
   * 监听来自主进程的命令行/双击打开图纸通知，并返回取消订阅函数（对齐 onLanguage 模式）
   */
  onOpenDwgFile: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('app:openDwgFile', handler);
    return () => ipcRenderer.removeListener('app:openDwgFile', handler);
  },
  /**
   * [01_dwg_render Stage1] 监听多格式命令行/文件关联打开通知，并返回取消订阅函数
   */
  onOpenFile: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('app:openFile', handler);
    return () => ipcRenderer.removeListener('app:openFile', handler);
  },
});

// The page gets a small callback API, never an IPC object, pipe locator or
// permission-grant method. The main process independently checks frame & origin.
if (process.isMainFrame) {
  const subscribe = (channel, callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, value) => callback(value);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  };
  contextBridge.exposeInMainWorld('dwgAgent', {
    onRequest: callback => subscribe('agent:request', callback),
    onCancel: callback => subscribe('agent:cancel', callback),
    respond: (id, result) => ipcRenderer.send('agent:result', id, result),
    status: () => ipcRenderer.invoke('agent:status'),
    showSession: () => ipcRenderer.invoke('agent:showSession'),
    onStatus: callback => subscribe('agent:statusChanged', callback),
    documentChanged: id => ipcRenderer.send('agent:document', id),
    revoke: () => ipcRenderer.invoke('agent:revoke'),
  });

  // Only the named, visible targets can be captured. Arbitrary selectors, file
  // paths, script expressions and screen coordinates never cross this API.
  const targets = new Map([
    ['canvas','[data-testid="mlightcad-viewport"]'],
    ['toolbar','.app-toolbar'],
    ['review','[data-cad-panel="review"]'],
    ['history','[data-cad-panel="history"]'],
    ['properties','[data-cad-panel="properties"]'],
  ]);
  ipcRenderer.on('agent:target', (_event, id, target) => {
    const selector = targets.get(target);
    const el = selector && document.querySelector(selector);
    const blocked = document.hidden || document.querySelector('dialog[open],[aria-modal="true"]') ||
      (target === 'canvas' && document.querySelector('[data-testid="home-workspace-hub"]'));
    let rect = null;
    if (el && !blocked && el.checkVisibility({opacityProperty:true,visibilityProperty:true})) {
      const box = el.getBoundingClientRect();
      const x = Math.max(0, Math.ceil(box.left));
      const y = Math.max(0, Math.ceil(box.top));
      const width = Math.min(innerWidth, Math.floor(box.right)) - x;
      const height = Math.min(innerHeight, Math.floor(box.bottom)) - y;
      if (width > 0 && height > 0) rect = {x,y,width,height};
    }
    ipcRenderer.send('agent:result', id, {ok:true, data:rect});
  });
}
