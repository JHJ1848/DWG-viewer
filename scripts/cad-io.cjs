'use strict';

// No paths or shell commands cross the renderer boundary. Input is the authorized
// original plus the edit delta, output is a NEW file in memory only.
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

const MAX_SOURCE = 256 * 1024 * 1024;
const MAX_EDITS = 64 * 1024 * 1024;
const MAX_RESULT = 512 * 1024 * 1024;
const MAX_REPORT = 2 * 1024 * 1024;
let running = 0;
function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

function resolveWriter() {
  const executable = process.platform === 'win32' ? 'CadIo.exe' : 'CadIo';
  const packaged = !!process.resourcesPath && /[\\/]app\.asar([\\/]|$)/i.test(__dirname);
  const directories = packaged ? [path.join(process.resourcesPath,'cad-io')] : [
    process.env.DWG_CAD_IO_DIR,
    process.resourcesPath && path.join(process.resourcesPath,'cad-io'),
    path.resolve(__dirname, '../tools/cad-io/bin/Release/net10.0'),
    path.resolve(process.cwd(), 'tools/cad-io/bin/Release/net10.0'),
  ].filter(Boolean);

  for (const folder of directories) {
    const exe = path.join(folder, executable);
    const assembly = path.join(folder, 'CadIo.dll');
    if (existsSync(exe)) return [exe, []];
    if (existsSync(assembly)) return ['dotnet', [assembly]];
  }
  throw failure('CAD_WRITER_UNAVAILABLE', '未安装 CAD 副本写入工具。');
}

function isAvailable() {
  try { resolveWriter(); return true; }
  catch { return false; }
}

/**
 * Requested bytes are never persisted or overwritten. Each process owns exactly
 * one document. Input and output frames: UInt32LE JSON byte length, UTF-8 JSON,
 * then the exact binary payload declared in JSON.byteLength.
 * @param {{source:Buffer, format:'dwg'|'dxf', delta:import('../src/editor/model').EditDelta,signal?:AbortSignal}} request
 * @returns {Promise<{bytes: Buffer, warnings: string[], report: object}>}
 */
async function exportCopy({ source, format, delta, signal }) {
  if (!Buffer.isBuffer(source) || !['dwg','dxf'].includes(format) ||
      !delta || !Array.isArray(delta.upserts) || !Array.isArray(delta.removed)) {
    throw failure('INVALID_CAD_REQUEST', '图纸或编辑参数无效。');
  }
  if (signal?.aborted) throw failure('ABORTED', '已取消副本导出。');
  if (source.length > MAX_SOURCE) throw failure('CAD_SIZE_LIMIT','原图超过写入工具支持的范围。');
  const metadata = Buffer.from(JSON.stringify({ format, byteLength: source.length, delta }));
  if (metadata.length > MAX_EDITS) throw failure('CAD_SIZE_LIMIT','本次修改数据过大。');
  if (running >= 2) throw failure('CAD_BUSY', '正在导出其他图纸，请稍后再试。');
  const length = Buffer.alloc(4);
  length.writeUInt32LE(metadata.length);
  const [exe, args] = resolveWriter();
  running++;
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(exe, args, {
        windowsHide: true, shell: false, stdio: ['pipe','pipe','ignore'],
      });
      const output = [];
      let size = 0;
      let problem;
      const cancel = (code, message) => {
        problem ||= failure(code, message);
        child.kill();
      };
      const abort = () => cancel('ABORTED','已取消副本导出。');
      signal?.addEventListener('abort',abort,{once:true});
      const timeout = setTimeout(() => cancel('CAD_WRITER_TIMEOUT', '导出副本超时。'), 180000);
      child.on('error', () => { problem ||= failure('CAD_WRITER_UNAVAILABLE','无法启动 CAD 副本写入工具。'); });
      child.stdin.on('error', () => { /* Early structured validation errors close stdin. */ });
      child.stdout.on('data',chunk => {
        size += chunk.length;
        if (size > MAX_RESULT + MAX_REPORT + 4) {
          cancel('CAD_SIZE_LIMIT','导出的图纸过大。');
        } else output.push(chunk);
      });
      child.once('close',code=>{
        clearTimeout(timeout);
        signal?.removeEventListener('abort',abort);
        if (problem) return reject(problem);
        try {
          const data = Buffer.concat(output,size);
          const n = data.readUInt32LE(0);
          if (!n || n > MAX_REPORT || data.length < n + 4) throw Error();
          const result = JSON.parse(data.toString('utf8',4,4+n));
          if (result.error) return reject(failure(result.error, result.message));
          const bytes = data.subarray(4+n);
          if (code !== 0 || bytes.length !== result.byteLength || !bytes.length ||
              !result.report?.reopened || !Array.isArray(result.warnings)) throw Error();
          resolve({ bytes, warnings:result.warnings, report:result.report });
        } catch {
          reject(failure('CAD_WRITER_FAILED','写入工具退出或输出异常，未生成可用副本。'));
        }
      });
      child.stdin.write(length);
      child.stdin.write(metadata);
      child.stdin.end(source);
    });
  } finally {
    running--;
  }
}

module.exports = { exportCopy, isAvailable };
