/**
 * Electron 生产后端打包构建脚本 (electron/build-server.cjs)
 * 将根目录的 server.ts 编译为可在 Electron 生产环境脱离 tsx 独立运行的 CommonJS 模块 (electron/server.cjs)。
 */
const esbuild = require('esbuild');
const path = require('path');

try {
  esbuild.buildSync({
    entryPoints: [path.resolve(__dirname, '../server.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    // Electron's installed dependency tree may flatten transitive Express modules
    // differently from the development workspace. Ship a self-contained server.
    external: ['vite'],
    target: 'node20',
    // Escape control characters in bundled code-page tables so checkouts with
    // CRLF conversion preserve all bytes in those mappings.
    supported: {'template-literal': false},
    minify: true,
    legalComments: 'eof',
    outfile: path.resolve(__dirname, 'server.cjs'),
    banner: {
      js: 'const __import_meta_url = require("url").pathToFileURL(require("path").resolve(__dirname, "..", "server.js")).href;',
    },
    define: {
      'import.meta.url': '__import_meta_url',
      'process.env.NODE_ENV': '"production"',
    },
  });
  console.log('[build-server] Successfully compiled server.ts to electron/server.cjs');
} catch (err) {
  console.error('[build-server] Failed to compile server.ts:', err);
  process.exit(1);
}
