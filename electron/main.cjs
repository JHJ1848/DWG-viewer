/**
 * Electron Windows 桌面端主进程入口 (electron/main.cjs)
 * 职责：
 * 1. 彻底消除 react-example 默认路径，规范化并支持可配置日志路径 (DWG_LOG_PATH / DWG_LOG_DIR)；
 * 2. 进程内安全托管 Express 本地后端，彻底解决 ENOTDIR 崩溃与 Vite 原生绑定丢失故障；
 * 3. 生产环境通过 loadFile 直载前端静态资源秒开，从根本上根除黑屏风险；
 * 4. 完备的系统托盘 (System Tray) 常驻生命周期，支持后台挂起、查看日志与安全退出；
 * 5. 拦截 file:/// 协议发往 /api/ 与 /samples/ 的数据请求，无缝反代至本地内嵌 Express 服务。
 */
const { app, BrowserWindow, ipcMain, dialog, Tray, Menu, shell, session, clipboard } = require('electron');
const { installAgentBridge } = require('./agent-host.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');

// 统一应用名称并锁定用户数据目录为 DWG-viewer，彻底消除 react-example
app.name = 'DWG-viewer';
try {
  app.setPath('userData', path.join(app.getPath('appData'), 'DWG-viewer'));
} catch {
  // 忽略已初始化后的设置异常
}

/**
 * 解析有效日志文件绝对路径（支持环境变量配置与用户家目录兜底）。
 * @returns {string} 日志绝对路径
 */
function resolveLogFilePath() {
  if (process.env.DWG_LOG_PATH && process.env.DWG_LOG_PATH.trim()) {
    return path.resolve(process.env.DWG_LOG_PATH.trim());
  }
  if (process.env.DWG_LOG_DIR && process.env.DWG_LOG_DIR.trim()) {
    return path.join(path.resolve(process.env.DWG_LOG_DIR.trim()), 'server.log');
  }
  return path.join(os.homedir(), '.dwgViewer', 'server.log');
}

const LOG_FILE = resolveLogFilePath();
try {
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
} catch {
  // 忽略创建失败
}
console.log(`[DWG-viewer] 当前日志输出路径: ${LOG_FILE}`);

const startInTray = process.argv.includes('--start-in-tray');
let mainWindow = null;
let agentBridge = null;
let tray = null;
let isQuitting = false;
let activeServerPort = 3000;
let activeServerUrl = process.env.DWG_VIEWER_URL || `http://127.0.0.1:${activeServerPort}`;
// [11_agent_refactor Phase0] 待派发的命令行/文件关联 DWG 路径（防止未定义 loadDwgPathInWindow 崩溃与刷新重开）
let pendingCliDwgPath = null;
const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;

/**
 * 追加记录调试与运行日志到磁盘文件（超过 5MB 自动轮转为 .1 备份）。
 * @param {string} msg 日志内容
 * @param {any} [err] 错误对象
 */
function logToFile(msg, err = null) {
  try {
    const timestamp = new Date().toISOString();
    let line = `[${timestamp}] ${msg}`;
    if (err) {
      line += ` | Error: ${err && err.stack ? err.stack : err}`;
    }
    line += '\n';
    console.log(msg, err || '');
    // [11_agent_refactor Phase0] 单文件日志达到 5MB 上限后自动滚动，防止长期运行膨胀占用磁盘
    try {
      if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size >= MAX_LOG_FILE_BYTES) {
        const rotatedPath = `${LOG_FILE}.1`;
        if (fs.existsSync(rotatedPath)) {
          fs.unlinkSync(rotatedPath);
        }
        fs.renameSync(LOG_FILE, rotatedPath);
      }
    } catch {
      // 忽略轮转异常，确保日志不阻断主逻辑
    }
    fs.appendFileSync(LOG_FILE, line, 'utf-8');
  } catch {
    // 忽略日志写入异常
  }
}

// 全局未捕获异常与 Promise 拒绝兜底记录与弹窗告警
process.on('uncaughtException', (err) => {
  logToFile('全局未捕获异常 (uncaughtException):', err);
  if(startInTray)return;
  try {
    dialog.showErrorBox(
      'DWG-viewer 运行异常',
      `应用遇到未捕获异常：\n${err && err.stack ? err.stack : String(err)}\n\n日志详情请查看：\n${LOG_FILE}`
    );
  } catch {
    // 忽略弹窗异常
  }
});

process.on('unhandledRejection', (reason) => {
  logToFile('全局未捕获 Promise 拒绝 (unhandledRejection):', reason);
});

// Windows 单实例锁保证单机互斥，二次唤醒时复用已有窗口
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  logToFile('检测到已存在运行中实例，当前进程退出。');
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if(commandLine.includes('--start-in-tray'))return;
    logToFile('接收到二次实例唤醒请求');
    if (mainWindow) {
      mainWindow.show();
      mainWindow.restore();
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(true);
      mainWindow.setAlwaysOnTop(false);

      const cliPath = extractCliDwgFilePath(commandLine);
      if (cliPath) {
        logToFile(`通过二次实例打开图纸: ${cliPath}`);
        dispatchOrQueueDwgPath(cliPath);
      }
    }
  });
}

/**
 * 进程内安全托管 Express 本地后端服务。
 * @returns {Promise<string>} 最终就绪的服务根地址
 */
async function startInProcessServer() {
  if (process.env.DWG_VIEWER_URL) {
    activeServerUrl = process.env.DWG_VIEWER_URL;
    logToFile(`使用外部指定 DWG_VIEWER_URL: ${activeServerUrl}`);
    return activeServerUrl;
  }

  const serverScript = path.join(__dirname, 'server.cjs');
  if (!fs.existsSync(serverScript)) {
    logToFile(`未在预定路径找到内置后端脚本: ${serverScript}`);
    throw new Error('Missing desktop backend');
  }

  process.env.NODE_ENV = 'production';
  const { startServer } = require(serverScript);
  logToFile('内置服务已载入，开始分配端口');
  for (let port = 3000; ; port++) {
    try {
      await startServer(port);
      activeServerPort = port;
      activeServerUrl = `http://127.0.0.1:${port}`;
      break;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || port >= 65535) throw error;
    }
  }
  return activeServerUrl;
}

// [01_dwg_render Stage1] 与 src/shared/fileFormats.ts 对齐的桌面端受支持文件扩展名白名单
const SUPPORTED_ELECTRON_COMPOUND_EXTS = ['.dwg.cache.gz', '.cache.gz', '.dwg.gz'];
const SUPPORTED_ELECTRON_EXT_SET = new Set([
  '.dwg', '.gz', '.pdf', '.docx', '.xlsx', '.csv', '.md', '.markdown',
  '.txt', '.json', '.log', '.xml', '.yaml', '.yml', '.ini', '.ts', '.js', '.css', '.html',
  '.glb', '.gltf', '.fbx', '.obj', '.stl',
]);

function isSupportedElectronFilePath(targetPath) {
  const lower = String(targetPath || '').trim().toLowerCase();
  if (!lower) return false;
  if (SUPPORTED_ELECTRON_COMPOUND_EXTS.some((ext) => lower.endsWith(ext))) {
    return true;
  }
  return SUPPORTED_ELECTRON_EXT_SET.has(path.extname(lower));
}

// [01_dwg_render Stage1] 与 src/shared/fileFormats.ts (canOverwriteSave: false) 及 server.ts 保持一致：禁止原路径覆写 CAD/缓存与 FBX 文件
const OVERWRITE_FORBIDDEN_ELECTRON_EXTS = new Set(['.dwg', '.dxf', '.gz', '.fbx']);

function isOverwriteForbiddenElectronPath(targetPath) {
  const baseLower = path.basename(String(targetPath || '').trim()).toLowerCase();
  if (!baseLower) return true;
  if (SUPPORTED_ELECTRON_COMPOUND_EXTS.some((ext) => baseLower.endsWith(ext))) {
    return true;
  }
  return OVERWRITE_FORBIDDEN_ELECTRON_EXTS.has(path.extname(baseLower));
}

function getElectronFileDialogFilters() {
  return [
    {
      name: '所有支持的文件 (CAD / 办公 / 文本 / 3D)',
      extensions: [
        'dwg', 'gz', 'pdf', 'docx', 'xlsx', 'csv', 'md', 'markdown',
        'txt', 'json', 'log', 'xml', 'yaml', 'yml', 'ini', 'ts', 'js', 'css', 'html',
        'glb', 'gltf', 'fbx', 'obj', 'stl',
      ],
    },
    { name: 'CAD 图纸与缓存文件', extensions: ['dwg', 'gz'] },
    { name: '办公文档 (PDF / Word / Excel)', extensions: ['pdf', 'docx', 'xlsx', 'csv'] },
    { name: '文本与 Markdown', extensions: ['md', 'markdown', 'txt', 'json', 'log', 'xml', 'yaml', 'yml'] },
    { name: '三维模型 (GLB / FBX / OBJ / STL)', extensions: ['glb', 'gltf', 'fbx', 'obj', 'stl'] },
    { name: '所有文件', extensions: ['*'] },
  ];
}

let electronTmpSeq = 0;

/**
 * [01_dwg_render Stage1] 异步写入同目录 .tmp 临时文件后原子 rename 覆盖目标文件，异常时自动清理 .tmp。
 */
async function writeFileAtomically(targetPath, nodeBuffer) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.tmp.${base}.${process.pid}.${Date.now()}.${++electronTmpSeq}`);
  try {
    await fs.promises.writeFile(tmpPath, nodeBuffer);
    await fs.promises.rename(tmpPath, targetPath);
    return await fs.promises.stat(targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) await fs.promises.unlink(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

/**
 * 安全派发命令行或二次唤醒传入的受支持文件路径：若窗口仍在加载则入队等待 did-finish-load，否则直接发送。
 * [01_dwg_render Stage1] 同步派发 app:openFile 与向下兼容的 app:openDwgFile。
 * @param {string | null} filePath 本地文件绝对路径
 */
function dispatchOrQueueDwgPath(filePath) {
  if (!filePath) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    const payload = {
      filePath,
      fileName: path.basename(filePath),
      dir: path.dirname(filePath),
    };
    mainWindow.webContents.send('app:openDwgFile', payload);
    mainWindow.webContents.send('app:openFile', payload);
    return;
  }
  pendingCliDwgPath = filePath;
}

/**
 * 解析命令行启动参数中携带的受支持本地文件路径（涵盖 DWG/缓存/PDF/Office/文本/3D）。
 * @param {string[]} argv 命令行参数数组
 * @returns {string | null} 解析出的合法本地文件绝对路径
 */
function extractCliDwgFilePath(argv) {
  if (!Array.isArray(argv)) return null;
  for (const rawArg of argv.slice(1)) {
    if (!rawArg) continue;
    const cleanArg = rawArg.trim().replace(/^["']|["']$/g, '');
    if (cleanArg.startsWith('-') || cleanArg.startsWith('--')) continue;

    if (isSupportedElectronFilePath(cleanArg)) {
      try {
        const resolved = path.resolve(cleanArg);
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          return resolved;
        }
      } catch {
        // 忽略非合法路径
      }
    }
  }
  return null;
}

const extractCliFilePath = extractCliDwgFilePath;

/**
 * 拦截本地 file:// 静态页面向 /api/ 与 /samples/ 发起的请求，
 * 自动反向代理至内嵌 Express 端口（支持 Windows 盘符形式）。
 */
function setupRequestInterception() {
  try {
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      // 增强匹配 file:///api/、file:///samples/ 以及 Windows 盘符形式 file:///C:/api/、file:///C:/samples/
      const match = details.url.match(/^file:\/\/\/(?:[a-zA-Z]:\/)?(api|samples)\/(.*)$/i);
      if (match) {
        const endpoint = match[1];
        const rest = match[2];
        const targetUrl = `${activeServerUrl}/${endpoint}/${rest}`;
        logToFile(`拦截并重定向本地请求 [${details.url}] -> [${targetUrl}]`);
        callback({ redirectURL: targetUrl });
        return;
      }
      callback({});
    });
    logToFile('请求网络拦截器注册成功 (支持 file:/// 与 Windows 盘符自动路由)');
  } catch (err) {
    logToFile('注册请求网络拦截器异常', err);
  }
}

/**
 * 创建主应用桌面窗口。
 */
const languageFile = path.join(app.getPath('userData'), 'language.txt');
let language = 'zh';
if (fs.existsSync(languageFile) && fs.readFileSync(languageFile, 'utf8').trim() === 'en') language = 'en';

function setLanguage(value) {
  if (value !== 'en' && value !== 'zh') return;
  fs.writeFileSync(languageFile, value);
  language = value;
  installMenu();
  mainWindow?.webContents.send('settings:language', value);
}

function installMenu() {
  const en = language === 'en';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'fileMenu', label: en ? 'File' : '文件' },
    { role: 'editMenu', label: en ? 'Edit' : '编辑' },
    { role: 'viewMenu', label: en ? 'View' : '视图' },
    { role: 'windowMenu', label: en ? 'Window' : '窗口' },
    { label: en ? 'Settings' : '设置', submenu: [
      { label: en ? 'Language' : '语言', submenu: [
        { label: '简体中文', type: 'radio', checked: !en, click: () => setLanguage('zh') },
        { label: 'English', type: 'radio', checked: en, click: () => setLanguage('en') },
      ] },
      { label: 'Agent', submenu: [
        { label: en ? 'Copy MCP configuration' : '复制 MCP 配置', click: () => {
          const script = app.isPackaged ? path.join(process.resourcesPath, 'dwg-mcp.cjs')
            : path.join(__dirname, '..', 'scripts', 'dwg-mcp.cjs');
          clipboard.writeText(JSON.stringify({mcpServers:{'dwg-viewer':{command:'node',args:[script]}}},null,2));
        } },
        { label: en ? 'Session permissions' : '会话授权', click: () => void agentBridge?.showSession() },
        { label: en ? 'Revoke access' : '撤销授权', click: () => agentBridge?.revoke() },
      ] },
    ] },
    { role: 'help', label: en ? 'Help' : '帮助', submenu: [{ role: 'about' }] },
  ]));
}

ipcMain.on('settings:getLanguage', event => { event.returnValue = language; });
ipcMain.handle('settings:setLanguage', (_event, value) => setLanguage(value));

function createMainWindow() {
  const appIconPath = path.join(__dirname, '../public/icons/icon-256x256.png');
  const distIndexPath = path.join(__dirname, '../dist/index.html');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0F1117',
    title: 'DWG-viewer',
    icon: fs.existsSync(appIconPath) ? appIconPath : undefined,
    show: !startInTray,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 加载错误防护与重试（服务端口连接被拒时降级为 loadFile 兜底）
  agentBridge = installAgentBridge(mainWindow, activeServerUrl, () => language);
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logToFile(`页面加载失败 [${validatedURL}]: ${errorDescription} (${errorCode})`);
    if (errorCode === -102 /* ERR_CONNECTION_REFUSED */) {
      if (fs.existsSync(distIndexPath)) {
        logToFile(`本地服务连接被拒，降级载入本地静态文件兜底: ${distIndexPath}`);
        void mainWindow.loadFile(distIndexPath);
      }
    }
  });

  let hasShownTrayBalloon = startInTray;

  // 拦截关闭事件：默认最小化到系统托盘后台常驻
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      logToFile('主窗口已隐藏并最小化至系统托盘');
      if (!hasShownTrayBalloon && tray) {
        hasShownTrayBalloon = true;
        try {
          tray.displayBalloon({
            title: 'DWG-viewer',
            content: '应用已最小化到系统托盘，后台持续运行。单击托盘图标可重新打开。',
          });
        } catch {
          // 忽略某些系统不支持气泡通知的异常
        }
      }
    }
  });

  mainWindow.on('closed', () => {
    agentBridge = null;
    mainWindow = null;
  });

  const cliDwgPath = extractCliDwgFilePath(process.argv);
  if (cliDwgPath) {
    pendingCliDwgPath = cliDwgPath;
  }

  // 页面载入完成事件：安全消费并清空待派发命令行文件，避免页面刷新重复触发
  mainWindow.webContents.on('did-finish-load', () => {
    logToFile('页面载入完成 (did-finish-load)');
    if (pendingCliDwgPath) {
      const targetPath = pendingCliDwgPath;
      pendingCliDwgPath = null;
      logToFile(`通过 did-finish-load 派发命令行文件: ${targetPath}`);
      const payload = {
        filePath: targetPath,
        fileName: path.basename(targetPath),
        dir: path.dirname(targetPath),
      };
      mainWindow.webContents.send('app:openDwgFile', payload);
      mainWindow.webContents.send('app:openFile', payload);
    }
  });

  // [11_agent_refactor Phase0] 移除未定义的 loadDwgPathInWindow 调用，统一采用同源 HTTP 载入并由 did-finish-load 派发文件事件
  if (activeServerUrl) {
    logToFile(`主窗口载入本地服务 HTTP 根路径 (同源无跨域): ${activeServerUrl}`);
    void mainWindow.loadURL(activeServerUrl);
  } else if (fs.existsSync(distIndexPath)) {
    logToFile(`本地服务未就绪，降级使用 loadFile 兜底呈现: ${distIndexPath}`);
    void mainWindow.loadFile(distIndexPath);
  }
}

/**
 * 创建系统托盘图标与上下文菜单。
 */
function createTray() {
  if (tray) return;

  const trayIcon32 = path.join(__dirname, '../public/icons/icon-32x32.png');
  const trayIcon256 = path.join(__dirname, '../public/icons/icon-256x256.png');
  const iconPath = fs.existsSync(trayIcon32)
    ? trayIcon32
    : (fs.existsSync(trayIcon256) ? trayIcon256 : undefined);

  if (!iconPath) {
    logToFile('未找到托盘图标资源，跳过托盘初始化');
    return;
  }

  tray = new Tray(iconPath);
  tray.setToolTip('DWG-viewer (后台运行中)');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '打开主窗口',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        } else {
          createMainWindow();
        }
      },
    },
    {
      label: '最小化到托盘',
      click: () => {
        if (mainWindow) {
          mainWindow.hide();
        }
      },
    },
    { type: 'separator' },
    {
      label: '查看后台日志',
      click: () => {
        if (fs.existsSync(LOG_FILE)) {
          shell.openPath(LOG_FILE);
        } else {
          dialog.showMessageBox({
            type: 'info',
            title: '后台日志',
            message: `暂未生成日志文件：\n${LOG_FILE}`,
          });
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出应用',
      click: () => {
        logToFile('用户通过托盘菜单请求彻底退出应用');
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  // 单击托盘图标切换窗口显隐
  tray.on('click', () => {
    if (!mainWindow) {
      createMainWindow();
      return;
    }
    if (mainWindow.isVisible()) {
      if (mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        mainWindow.focus();
      }
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// IPC 1: 打开 Windows 原生文件选择框读取 .dwg 或 .dwg.cache.gz (保留旧通道向后兼容)
ipcMain.handle('dialog:openDwgFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择 AutoCAD DWG 图纸或 Gzip 缓存文件',
    properties: ['openFile'],
    filters: [
      { name: 'CAD 图纸与缓存文件', extensions: ['dwg', 'gz'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }

  const filePath = result.filePaths[0];
  const fileName = path.basename(filePath);
  // [11_agent_refactor Phase0] 改用异步文件读取，避免打开数十 MB 大图时阻塞 Electron 主进程事件循环
  const [buffer, stat] = await Promise.all([
    fs.promises.readFile(filePath),
    fs.promises.stat(filePath),
  ]);
  return {
    filePath,
    fileName,
    dirPath: path.dirname(filePath),
    byteLength: buffer.byteLength,
    mtimeMs: stat.mtimeMs,
    buffer: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  };
});

// IPC 1b [01_dwg_render Stage1]: 多格式多选原生打开对话框 (CAD / PDF / Word / Excel / 文本 / MD / 3D)
ipcMain.handle('dialog:openFile', async (_event, options = {}) => {
  const allowMulti = options?.multiSelections !== false;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: options?.title || '打开本地文件',
    properties: allowMulti ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: Array.isArray(options?.filters) && options.filters.length > 0
      ? options.filters
      : getElectronFileDialogFilters(),
  });

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }

  const opened = [];
  for (const filePath of result.filePaths) {
    const [buffer, stat] = await Promise.all([
      fs.promises.readFile(filePath),
      fs.promises.stat(filePath),
    ]);
    opened.push({
      filePath,
      fileName: path.basename(filePath),
      dirPath: path.dirname(filePath),
      byteLength: buffer.byteLength,
      mtimeMs: stat.mtimeMs,
      buffer: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    });
  }
  return opened;
});

// IPC 1c [01_dwg_render Stage1]: 本地已打开文件原路径安全原子覆盖保存（含 expectedMtimeMs 乐观锁）
ipcMain.handle('file:saveDirect', async (_event, payload) => {
  try {
    const rawPath = String(payload?.filePath || '').trim();
    if (!rawPath) {
      return { ok: false, error: '缺少目标文件路径' };
    }
    const targetPath = path.resolve(rawPath);
    if (!isSupportedElectronFilePath(targetPath)) {
      return { ok: false, error: `不支持写入该文件类型: ${path.basename(targetPath)}` };
    }
    if (isOverwriteForbiddenElectronPath(targetPath)) {
      return { ok: false, error: `${path.basename(targetPath)} 暂不支持直接覆写原文件，请使用另存为导出` };
    }
    if (!payload?.buffer) {
      return { ok: false, error: '缺少待写入的文件数据' };
    }

    const expectedMtimeMs = payload?.expectedMtimeMs;
    if (typeof expectedMtimeMs === 'number' && Number.isFinite(expectedMtimeMs)) {
      if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
        return { ok: false, conflict: true, error: '原文件已被删除或移动，无法直接覆盖', currentMtimeMs: null };
      }
      const curStat = await fs.promises.stat(targetPath);
      if (Math.abs(curStat.mtimeMs - expectedMtimeMs) > 1) {
        return {
          ok: false,
          conflict: true,
          error: '文件已被其他程序修改，请另存为新副本',
          currentMtimeMs: curStat.mtimeMs,
        };
      }
    }

    const nodeBuffer = Buffer.from(payload.buffer);
    const nextStat = await writeFileAtomically(targetPath, nodeBuffer);
    return {
      ok: true,
      filePath: targetPath,
      fileName: path.basename(targetPath),
      dirPath: path.dirname(targetPath),
      byteLength: nodeBuffer.byteLength,
      mtimeMs: nextStat.mtimeMs,
    };
  } catch (err) {
    return { ok: false, error: err?.message || '保存本地文件失败' };
  }
});

// Use an exclusive create, including through the old Save As dialog. A user's
// choice in the native dialog cannot authorize overwriting an existing CAD file.
async function writeNewCadCopy(targetPath, bytes) {
  const handle = await fs.promises.open(targetPath, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    const stat = await handle.stat();
    await handle.close();
    return stat;
  } catch (error) {
    await handle.close().catch(() => {});
    await fs.promises.unlink(targetPath).catch(() => {});
    throw error;
  }
}

ipcMain.handle('file:saveCadCopy', async (event, payload) => {
  const en = language === 'en';
  const invalid = { ok:false, error:en ? 'Invalid drawing copy.' : '图纸副本无效。' };
  try {
    const owner = mainWindow;
    const trusted = () => owner && owner === mainWindow && !owner.isDestroyed() &&
      event.sender === owner.webContents && event.senderFrame === owner.webContents.mainFrame &&
      new URL(event.senderFrame.url).origin === new URL(activeServerUrl).origin &&
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(event.senderFrame.url).hostname);
    if (!trusted() || !['dwg', 'dxf'].includes(payload?.format) ||
        !(payload.buffer instanceof ArrayBuffer) || !payload.buffer.byteLength) return invalid;
    const {format} = payload;
    const bytes = Buffer.from(payload.buffer);
    if (format === 'dwg' && !/^AC10\d\d/.test(bytes.toString('ascii', 0, 6))) return invalid;
    const name = path.basename(String(payload.defaultFileName || 'drawing-copy'))
      .replace(/\.(dwg|dxf)$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,180);
    const result = await dialog.showSaveDialog(owner, {
      title: en ? 'Save a new drawing copy' : '保存图纸副本',
      defaultPath: (name || 'drawing-copy') + '.' + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (result.canceled || !result.filePath) return { ok:false, canceled:true };
    if (!trusted() || path.extname(result.filePath).toLowerCase() !== '.' + format) return invalid;
    await writeNewCadCopy(result.filePath, bytes);
    return { ok:true };
  } catch (error) {
    if (error.code === 'EEXIST') {
      return {ok:false,error:en ? 'File already exists. Choose a new name.' : '文件已存在，请使用新文件名。'};
    }
    return {ok:false,error:en ? 'Could not save the drawing copy.' : '图纸副本保存失败。'};
  }
});

// IPC 1d [01_dwg_render Stage1]: 原生「另存为」对话框并原子落盘
ipcMain.handle('file:saveAsDialog', async (_event, payload) => {
  try {
    const defaultFileName = String(payload?.defaultFileName || 'untitled.txt').trim();
    const filters =
      Array.isArray(payload?.filters) && payload.filters.length > 0
        ? payload.filters
        : getElectronFileDialogFilters();
    const result = await dialog.showSaveDialog(mainWindow, {
      title: payload?.title || '另存为',
      defaultPath: defaultFileName,
      filters,
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    const targetPath = path.resolve(result.filePath);
    if (!isSupportedElectronFilePath(targetPath)) {
      return { ok: false, error: `不支持保存为该扩展名: ${path.basename(targetPath)}` };
    }
    if (!payload?.buffer) {
      return { ok: false, error: '缺少待写入的文件数据' };
    }

    const nodeBuffer = Buffer.from(payload.buffer);
    const nextStat = /\.(dwg|dxf)$/i.test(targetPath.trim())
      ? await writeNewCadCopy(targetPath, nodeBuffer)
      : await writeFileAtomically(targetPath, nodeBuffer);
    return {
      ok: true,
      filePath: targetPath,
      fileName: path.basename(targetPath),
      dirPath: path.dirname(targetPath),
      byteLength: nodeBuffer.byteLength,
      mtimeMs: nextStat.mtimeMs,
    };
  } catch (err) {
    return { ok: false, error: err?.message || '另存为文件失败' };
  }
});

// IPC 2: 打开 Windows 原生文件夹选择框切换自定义工作区目录
ipcMain.handle('dialog:selectDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择文件工作区文件夹',
    properties: ['openDirectory'],
  });

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }

  return result.filePaths[0];
});

// IPC 3: 获取本地 Express 服务 URL
ipcMain.handle('app:resourceUsage', () => {
  const processes = app.getAppMetrics();
  return {
    cpu: processes.reduce((sum, item) => sum + item.cpu.percentCPUUsage, 0),
    memoryMiB: processes.reduce((sum, item) => sum + item.memory.workingSetSize, 0) / 1024,
  };
});

ipcMain.handle('app:getServerUrl', () => {
  return activeServerUrl;
});

// 应用就绪生命周期
app.whenReady().then(async () => {
  if (!gotTheLock) return;
  logToFile('Electron app.whenReady 触发');
  installMenu();
  setupRequestInterception();
  try {
    await startInProcessServer();
  } catch (error) {
    logToFile('内置服务启动失败',error?.stack || String(error));
    if(!startInTray)dialog.showErrorBox('DWG-viewer', String(error.message || error));
    app.quit();
    return;
  }
  createMainWindow();
  createTray();
  if(startInTray&&!tray)mainWindow.showInactive();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

// 应用退出前置钩子
app.on('before-quit', () => {
  logToFile('Electron app.before-quit 触发');
  isQuitting = true;
});

app.on('window-all-closed', () => {
  logToFile('Electron app.window-all-closed 触发');
  if (isQuitting || process.platform === 'darwin') {
    app.quit();
  }
});
