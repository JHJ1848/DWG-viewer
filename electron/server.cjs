const __import_meta_url = require("url").pathToFileURL(require("path").resolve(__dirname, "..", "server.js")).href;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// server.ts
var server_exports = {};
__export(server_exports, {
  startServer: () => startServer
});
module.exports = __toCommonJS(server_exports);
var import_crypto = __toESM(require("crypto"), 1);
var import_express = __toESM(require("express"), 1);
var import_fs = __toESM(require("fs"), 1);
var import_http = __toESM(require("http"), 1);
var import_https = __toESM(require("https"), 1);
var import_os = __toESM(require("os"), 1);
var import_path = __toESM(require("path"), 1);
var import_url = require("url");
var __filename = (0, import_url.fileURLToPath)(__import_meta_url);
var __dirname = import_path.default.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var isElectronOrProduction = Boolean(process.versions?.electron) || process.env.NODE_ENV === "production";
var CACHE_DIR = isElectronOrProduction ? import_path.default.join(import_os.default.homedir(), ".dwgViewer", "cache", "dwg-gzip") : import_path.default.resolve(__dirname, ".cache", "dwg-gzip");
var INDEX_FILE = import_path.default.join(CACHE_DIR, "index.json");
var MAX_SERVER_CACHE_ENTRIES = 30;
function resolveDefaultWorkspaceDir() {
  const candidates = [
    import_path.default.resolve(__dirname, "public", "samples"),
    import_path.default.resolve(__dirname, "..", "public", "samples"),
    import_path.default.resolve(__dirname, "dist", "samples"),
    import_path.default.resolve(__dirname, "..", "dist", "samples"),
    import_path.default.resolve(process.cwd(), "public", "samples"),
    import_path.default.resolve(process.cwd(), "samples")
  ];
  for (const candidate of candidates) {
    if (import_fs.default.existsSync(candidate) && import_fs.default.statSync(candidate).isDirectory()) {
      return candidate;
    }
  }
  const fallbackUserWorkspace = import_path.default.join(import_os.default.homedir(), ".dwgViewer", "workspace");
  try {
    if (!import_fs.default.existsSync(fallbackUserWorkspace)) {
      import_fs.default.mkdirSync(fallbackUserWorkspace, { recursive: true });
    }
    return fallbackUserWorkspace;
  } catch {
    return process.cwd();
  }
}
var SAMPLES_DIR = resolveDefaultWorkspaceDir();
var PROJECT_ROOT_DIR = import_path.default.resolve(__dirname);
var USER_CONFIG_DIR = import_path.default.join(import_os.default.homedir(), ".dwgViewer");
var USER_CONFIG_FILE = import_path.default.join(USER_CONFIG_DIR, "config.json");
var MAX_USER_CONFIG_BYTES = 64 * 1024;
var MAX_WORKSPACE_HISTORY = 12;
var DEFAULT_MINIO_CONFIG = {
  endpoint: process.env.MINIO_ENDPOINT?.trim() || "",
  accessKey: process.env.MINIO_ACCESS_KEY?.trim() || "",
  secretKey: process.env.MINIO_SECRET_KEY?.trim() || "",
  bucket: process.env.MINIO_BUCKET?.trim() || "",
  region: process.env.MINIO_REGION || "us-east-1"
};
function formatFileSizeLabel(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function resolveMinioConfigFromRequest(req) {
  const headerEndpoint = String(req.headers["x-minio-endpoint"] || "").trim();
  const headerAccessKey = String(req.headers["x-minio-access-key"] || "").trim();
  const headerSecretKey = String(req.headers["x-minio-secret-key"] || "").trim();
  const headerBucket = String(req.headers["x-minio-bucket"] || "").trim();
  const queryEndpoint = String(req.query.endpoint || "").trim();
  const queryAccessKey = String(req.query.accessKey || "").trim();
  const querySecretKey = String(req.query.secretKey || "").trim();
  const queryBucket = String(req.query.bucket || "").trim();
  const rawEndpoint = headerEndpoint || queryEndpoint || DEFAULT_MINIO_CONFIG.endpoint;
  const normalizedEndpoint = rawEndpoint.replace(/\/+$/, "");
  const useServerCredentials = normalizedEndpoint === DEFAULT_MINIO_CONFIG.endpoint.replace(/\/+$/, "");
  return {
    endpoint: normalizedEndpoint,
    accessKey: headerAccessKey || queryAccessKey || (useServerCredentials ? DEFAULT_MINIO_CONFIG.accessKey : ""),
    secretKey: headerSecretKey || querySecretKey || (useServerCredentials ? DEFAULT_MINIO_CONFIG.secretKey : ""),
    bucket: headerBucket || queryBucket || DEFAULT_MINIO_CONFIG.bucket,
    region: DEFAULT_MINIO_CONFIG.region
  };
}
function hasMinioConnection(config, bucket) {
  return Boolean(config.endpoint && config.accessKey && config.secretKey && bucket);
}
function hmacSha256(key, data) {
  return import_crypto.default.createHmac("sha256", key).update(data, "utf8").digest();
}
function sha256Hex(data) {
  return import_crypto.default.createHash("sha256").update(data, "utf8").digest("hex");
}
function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}
function buildCanonicalUri(rawPathname) {
  const segments = rawPathname.split("/");
  return segments.map((seg) => {
    try {
      return encodeRfc3986(decodeURIComponent(seg));
    } catch {
      return encodeRfc3986(seg);
    }
  }).join("/");
}
function signS3RequestV4(method, canonicalUri, queryParams, config) {
  const baseUrl = new URL(config.endpoint);
  const now = /* @__PURE__ */ new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const sortedKeys = Object.keys(queryParams).sort();
  const canonicalQueryString = sortedKeys.map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k])}`).join("&");
  const hostHeader = baseUrl.host;
  const payloadHash = "UNSIGNED-PAYLOAD";
  const canonicalHeaders = `host:${hostHeader}
x-amz-content-sha256:${payloadHash}
x-amz-date:${amzDate}
`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");
  const algorithm = "AWS4-HMAC-SHA256";
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    algorithm,
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join("\n");
  const kDate = hmacSha256(`AWS4${config.secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = import_crypto.default.createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  const authorization = `${algorithm} Credential=${config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const requestPath = canonicalQueryString ? `${canonicalUri}?${canonicalQueryString}` : canonicalUri;
  const targetUrl = new URL(requestPath, baseUrl);
  return {
    url: targetUrl,
    headers: {
      Host: hostHeader,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: authorization
    }
  };
}
function decodeXmlEntities(text) {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
function parseS3ListXml(xml, bucket) {
  const items = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match;
  while ((match = contentsRegex.exec(xml)) !== null) {
    const block = match[1];
    const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/);
    const sizeMatch = block.match(/<Size>(\d+)<\/Size>/);
    const modifiedMatch = block.match(/<LastModified>([\s\S]*?)<\/LastModified>/);
    if (!keyMatch) continue;
    const key = decodeXmlEntities(keyMatch[1].trim());
    const size = sizeMatch ? Number(sizeMatch[1]) : 0;
    const lastModified = modifiedMatch ? modifiedMatch[1].trim() : "";
    const lower = key.toLowerCase();
    if (key.endsWith("/") || !lower.endsWith(".dwg") && !lower.endsWith(".dwg.gz") && !lower.endsWith(".cache.gz")) {
      continue;
    }
    const segments = key.split("/").filter(Boolean);
    const name = segments[segments.length - 1] || key;
    const fullPath = `${bucket}/${key}`;
    items.push({
      key,
      name,
      bucket,
      path: fullPath,
      url: `/api/minio/stream?path=${encodeURIComponent(fullPath)}`,
      size,
      sizeLabel: formatFileSizeLabel(size),
      lastModified
    });
  }
  items.sort((a, b) => a.size - b.size);
  return items;
}
function parseMinioBucketAndKey(rawPath, defaultBucket) {
  const cleaned = rawPath.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").replace(/／/g, "/").replace(/^\/+/, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length === 0) {
    return { bucket: defaultBucket, objectKey: "" };
  }
  if (parts.length === 1 || parts[0].toLowerCase() === "dwg") {
    return {
      bucket: defaultBucket,
      objectKey: parts.join("/")
    };
  }
  return {
    bucket: parts[0],
    objectKey: parts.slice(1).join("/")
  };
}
function ensureCacheDir() {
  try {
    if (!import_fs.default.existsSync(CACHE_DIR)) {
      import_fs.default.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn("[ServerGzipCache] Failed to ensure cache directory:", err);
  }
}
function sanitizeFingerprint(fp) {
  return String(fp || "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 128);
}
function getGzFilePath(fingerprint) {
  const safe = sanitizeFingerprint(fingerprint);
  return import_path.default.join(CACHE_DIR, `${safe}.dwg.cache.gz`);
}
function readServerCacheIndex() {
  ensureCacheDir();
  if (!import_fs.default.existsSync(INDEX_FILE)) {
    return {};
  }
  try {
    const raw = import_fs.default.readFileSync(INDEX_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return parsed;
    }
  } catch {
  }
  return {};
}
function writeServerCacheIndex(index) {
  ensureCacheDir();
  try {
    import_fs.default.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), "utf-8");
  } catch (err) {
    console.warn("[ServerGzipCache] Failed to write index.json:", err);
  }
}
function isExistingDirectory(dirPath) {
  if (!dirPath || typeof dirPath !== "string") return false;
  try {
    const resolved = import_path.default.resolve(dirPath.trim());
    return import_fs.default.existsSync(resolved) && import_fs.default.statSync(resolved).isDirectory();
  } catch {
    return false;
  }
}
function deduplicateWorkspaceDirs(dirs, filterNonExistent = true) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const raw of dirs) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) continue;
    const resolved = import_path.default.resolve(trimmed);
    if (filterNonExistent && !isExistingDirectory(resolved)) {
      continue;
    }
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(resolved);
    }
    if (result.length >= MAX_WORKSPACE_HISTORY) break;
  }
  return result;
}
function isSameDirectoryPath(dirA, dirB) {
  const resA = import_path.default.resolve(String(dirA || "").trim());
  const resB = import_path.default.resolve(String(dirB || "").trim());
  return process.platform === "win32" ? resA.toLowerCase() === resB.toLowerCase() : resA === resB;
}
function isSamplesDirectoryPath(dirPath) {
  if (!dirPath || typeof dirPath !== "string") return false;
  const normalized = dirPath.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
  return normalized.endsWith("/public/samples") || normalized.endsWith("/dist/samples") || normalized.endsWith("/samples") || normalized.endsWith("/.dwgviewer/workspace");
}
function readUserLightweightConfig() {
  const defaultHistory = deduplicateWorkspaceDirs([SAMPLES_DIR, PROJECT_ROOT_DIR], true);
  const fallback = {
    activeWorkspaceDir: SAMPLES_DIR,
    workspaceHistory: defaultHistory,
    updatedAt: Date.now()
  };
  try {
    if (!import_fs.default.existsSync(USER_CONFIG_FILE)) {
      writeUserLightweightConfig(fallback);
      return fallback;
    }
    const stat = import_fs.default.statSync(USER_CONFIG_FILE);
    if (stat.size > MAX_USER_CONFIG_BYTES) {
      console.warn("[UserConfig] config.json exceeds 64KB cap, resetting to lightweight defaults.");
      writeUserLightweightConfig(fallback);
      return fallback;
    }
    const raw = import_fs.default.readFileSync(USER_CONFIG_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return fallback;
    }
    let activeDir = typeof parsed.activeWorkspaceDir === "string" && parsed.activeWorkspaceDir.trim() ? import_path.default.resolve(parsed.activeWorkspaceDir.trim()) : SAMPLES_DIR;
    let configMigrated = false;
    if (isSamplesDirectoryPath(activeDir) && !isSameDirectoryPath(activeDir, SAMPLES_DIR) || !isExistingDirectory(activeDir)) {
      activeDir = SAMPLES_DIR;
      configMigrated = true;
    }
    const rawHistory = Array.isArray(parsed.workspaceHistory) ? parsed.workspaceHistory : [];
    const cleanedHistory = [];
    for (const item of rawHistory) {
      if (typeof item !== "string" || !item.trim()) {
        configMigrated = true;
        continue;
      }
      const resolved = import_path.default.resolve(item.trim());
      if (isSamplesDirectoryPath(resolved) && !isSameDirectoryPath(resolved, SAMPLES_DIR)) {
        configMigrated = true;
        continue;
      }
      if (!isExistingDirectory(resolved)) {
        configMigrated = true;
        continue;
      }
      cleanedHistory.push(resolved);
    }
    const mergedHistory = deduplicateWorkspaceDirs([
      activeDir,
      ...cleanedHistory,
      SAMPLES_DIR,
      PROJECT_ROOT_DIR
    ], true);
    if (rawHistory.length !== mergedHistory.length) {
      configMigrated = true;
    }
    const resultConfig = {
      activeWorkspaceDir: activeDir,
      workspaceHistory: mergedHistory,
      updatedAt: Number(parsed.updatedAt) || Date.now()
    };
    if (configMigrated || !isSameDirectoryPath(parsed.activeWorkspaceDir, activeDir)) {
      writeUserLightweightConfig(resultConfig);
    }
    return resultConfig;
  } catch {
    return fallback;
  }
}
function writeUserLightweightConfig(config) {
  try {
    if (!import_fs.default.existsSync(USER_CONFIG_DIR)) {
      import_fs.default.mkdirSync(USER_CONFIG_DIR, { recursive: true });
    }
    const targetActive = config.activeWorkspaceDir && isExistingDirectory(config.activeWorkspaceDir) && (!isSamplesDirectoryPath(config.activeWorkspaceDir) || isSameDirectoryPath(config.activeWorkspaceDir, SAMPLES_DIR)) ? import_path.default.resolve(config.activeWorkspaceDir) : SAMPLES_DIR;
    const filteredHistory = (config.workspaceHistory || []).filter(
      (dir) => isExistingDirectory(dir) && (!isSamplesDirectoryPath(dir) || isSameDirectoryPath(dir, SAMPLES_DIR))
    );
    const cleanPayload = {
      activeWorkspaceDir: targetActive,
      workspaceHistory: deduplicateWorkspaceDirs([
        targetActive,
        ...filteredHistory,
        SAMPLES_DIR
      ], true),
      updatedAt: Date.now()
    };
    const jsonText = JSON.stringify(cleanPayload, null, 2);
    const byteLen = Buffer.byteLength(jsonText, "utf-8");
    if (byteLen > MAX_USER_CONFIG_BYTES) {
      throw new Error(`Config payload (${byteLen} bytes) exceeds 64KB safety limit`);
    }
    import_fs.default.writeFileSync(USER_CONFIG_FILE, jsonText, "utf-8");
  } catch (err) {
    console.warn("[UserConfig] Failed to persist ~/.dwgViewer/config.json:", err);
  }
}
function scanWorkspaceDwgFiles(targetDir) {
  const resolvedDir = import_path.default.resolve(targetDir);
  if (!import_fs.default.existsSync(resolvedDir)) {
    return [];
  }
  const stat = import_fs.default.statSync(resolvedDir);
  if (!stat.isDirectory()) {
    return [];
  }
  const isDefaultSamples = isSameDirectoryPath(resolvedDir, SAMPLES_DIR);
  const fileNames = import_fs.default.readdirSync(resolvedDir);
  const samples = [];
  for (const fileName of fileNames) {
    const lower = fileName.toLowerCase();
    if (!lower.endsWith(".dwg") && !lower.endsWith(".dwg.gz") && !lower.endsWith(".cache.gz")) {
      continue;
    }
    const fullPath = import_path.default.join(resolvedDir, fileName);
    try {
      const fStat = import_fs.default.statSync(fullPath);
      if (fStat.isFile()) {
        const fileUrl = isDefaultSamples ? `/samples/${fileName}` : `/api/workspace/file?name=${encodeURIComponent(fileName)}&dir=${encodeURIComponent(
          resolvedDir
        )}`;
        samples.push({
          name: fileName,
          url: fileUrl,
          size: fStat.size,
          sizeLabel: formatFileSizeLabel(fStat.size),
          workspaceDir: resolvedDir
        });
      }
    } catch {
    }
  }
  samples.sort((a, b) => a.size - b.size);
  return samples;
}
function resolveRequestedWorkspaceDir(rawDir, fallbackDir) {
  const trimmed = String(rawDir || "").trim();
  if (!trimmed || trimmed === "default" || trimmed.replace(/\\/g, "/") === "public/samples") {
    return fallbackDir;
  }
  const resolved = import_path.default.resolve(trimmed);
  if (isSamplesDirectoryPath(resolved) && !isSameDirectoryPath(resolved, fallbackDir)) {
    return fallbackDir;
  }
  return resolved;
}
async function startServer(customPort) {
  ensureCacheDir();
  const app = (0, import_express.default)();
  const listenPort = customPort ?? PORT;
  app.use((req, res, next) => {
    const host = req.headers.host;
    if (host !== `localhost:${listenPort}` && host !== `127.0.0.1:${listenPort}` || req.headers.origin && req.headers.origin !== `http://${host}`) {
      res.sendStatus(403);
      return;
    }
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS, HEAD, PATCH"
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization, Range, x-minio-endpoint, x-minio-access-key, x-minio-secret-key, x-minio-bucket, x-minio-ssl, x-dwg-cache-meta"
    );
    res.setHeader(
      "Access-Control-Expose-Headers",
      "Content-Length, Content-Range, Content-Disposition, ETag, x-dwg-cache-hit, x-dwg-device-profile"
    );
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.get("/api/network-info", (_req, res) => {
    try {
      const ip = "127.0.0.1";
      const port = listenPort;
      const lanUrl = `http://${ip}:${port}`;
      res.json({
        success: true,
        ip,
        port,
        lanUrl
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || "\u83B7\u53D6\u5C40\u57DF\u7F51\u7F51\u7EDC\u4FE1\u606F\u5931\u8D25" });
    }
  });
  if (import_fs.default.existsSync(SAMPLES_DIR)) {
    app.use("/samples", import_express.default.static(SAMPLES_DIR));
  }
  const handleGetWorkspaceAndSamples = (req, res) => {
    try {
      const userConfig = readUserLightweightConfig();
      const queryDir = typeof req.query.dir === "string" ? req.query.dir.trim() : "";
      let targetDir = queryDir ? resolveRequestedWorkspaceDir(queryDir, SAMPLES_DIR) : userConfig.activeWorkspaceDir;
      let warning;
      if (!import_fs.default.existsSync(targetDir) || !import_fs.default.statSync(targetDir).isDirectory()) {
        try {
          import_fs.default.mkdirSync(targetDir, { recursive: true });
        } catch {
          targetDir = SAMPLES_DIR;
          warning = `\u6307\u5B9A\u7684\u5DE5\u4F5C\u533A\u76EE\u5F55\u4E0D\u53EF\u8BBF\u95EE\uFF0C\u5DF2\u81EA\u52A8\u56DE\u9000\u81F3\u9ED8\u8BA4\u5DE5\u4F5C\u533A: ${targetDir}`;
        }
      }
      const isDefault = isSameDirectoryPath(targetDir, SAMPLES_DIR);
      const samples = scanWorkspaceDwgFiles(targetDir);
      if (samples.length === 0 && !warning) {
        warning = "\u5F53\u524D\u5DE5\u4F5C\u533A\u6682\u65E0 DWG \u56FE\u7EB8\uFF0C\u53EF\u70B9\u51FB\u4E0A\u65B9\u300C\u6253\u5F00\u56FE\u7EB8\u300D\u6216\u300C\u5207\u6362\u76EE\u5F55\u300D\u6DFB\u52A0\u672C\u5730\u56FE\u7EB8";
      }
      res.json({
        activeDir: targetDir,
        defaultDir: SAMPLES_DIR,
        isDefaultDir: isDefault,
        historyDirs: userConfig.workspaceHistory,
        configFilePath: USER_CONFIG_FILE,
        samples,
        ...warning ? { warning } : {}
      });
    } catch (err) {
      console.error("[DWG Workspace API] Failed to scan workspace directory:", err);
      res.status(500).json({ error: "\u626B\u63CF\u5DE5\u4F5C\u533A\u56FE\u7EB8\u76EE\u5F55\u5931\u8D25" });
    }
  };
  app.get("/api/samples", handleGetWorkspaceAndSamples);
  app.get("/api/workspace", handleGetWorkspaceAndSamples);
  app.post("/api/workspace", import_express.default.json({ limit: "64kb" }), (req, res) => {
    try {
      const rawDir = String(req.body?.dir || "").trim();
      const targetDir = resolveRequestedWorkspaceDir(rawDir, SAMPLES_DIR);
      if (!import_fs.default.existsSync(targetDir) || !import_fs.default.statSync(targetDir).isDirectory()) {
        res.status(400).json({
          error: `\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u4E0D\u662F\u6709\u6548\u7684\u6587\u4EF6\u5939: ${targetDir}`
        });
        return;
      }
      const currentConfig = readUserLightweightConfig();
      const updatedConfig = {
        activeWorkspaceDir: targetDir,
        workspaceHistory: deduplicateWorkspaceDirs([
          targetDir,
          ...currentConfig.workspaceHistory,
          SAMPLES_DIR
        ], true),
        updatedAt: Date.now()
      };
      writeUserLightweightConfig(updatedConfig);
      const samples = scanWorkspaceDwgFiles(targetDir);
      res.json({
        activeDir: targetDir,
        defaultDir: SAMPLES_DIR,
        isDefaultDir: isSameDirectoryPath(targetDir, SAMPLES_DIR),
        historyDirs: updatedConfig.workspaceHistory,
        configFilePath: USER_CONFIG_FILE,
        samples
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || "\u5207\u6362\u5DE5\u4F5C\u533A\u76EE\u5F55\u5931\u8D25" });
    }
  });
  app.delete("/api/workspace/history", import_express.default.json({ limit: "64kb" }), (req, res) => {
    try {
      const dirToRemove = String(req.query.dir || req.body?.dir || "").trim();
      const currentConfig = readUserLightweightConfig();
      const filteredHistory = currentConfig.workspaceHistory.filter(
        (d) => !isSameDirectoryPath(d, dirToRemove) || isSameDirectoryPath(d, SAMPLES_DIR)
      );
      const nextActive = isSameDirectoryPath(currentConfig.activeWorkspaceDir, dirToRemove) ? SAMPLES_DIR : currentConfig.activeWorkspaceDir;
      const updatedConfig = {
        activeWorkspaceDir: nextActive,
        workspaceHistory: deduplicateWorkspaceDirs([nextActive, ...filteredHistory, SAMPLES_DIR], true),
        updatedAt: Date.now()
      };
      writeUserLightweightConfig(updatedConfig);
      const samples = scanWorkspaceDwgFiles(nextActive);
      res.json({
        activeDir: nextActive,
        defaultDir: SAMPLES_DIR,
        isDefaultDir: isSameDirectoryPath(nextActive, SAMPLES_DIR),
        historyDirs: updatedConfig.workspaceHistory,
        configFilePath: USER_CONFIG_FILE,
        samples
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || "\u5220\u9664\u5DE5\u4F5C\u533A\u5386\u53F2\u8BB0\u5F55\u5931\u8D25" });
    }
  });
  app.get("/api/workspace/file", (req, res) => {
    try {
      const rawName = String(req.query.name || "").trim();
      const safeFileName = import_path.default.basename(rawName);
      if (!safeFileName) {
        res.status(400).json({ error: "\u7F3A\u5C11\u6709\u6548\u7684\u6587\u4EF6\u540D\u53C2\u6570 name" });
        return;
      }
      const lower = safeFileName.toLowerCase();
      if (!lower.endsWith(".dwg") && !lower.endsWith(".dwg.gz") && !lower.endsWith(".cache.gz")) {
        res.status(400).json({ error: "\u4EC5\u5141\u8BB8\u8BFB\u53D6 .dwg \u6216 .dwg.cache.gz \u683C\u5F0F\u6587\u4EF6" });
        return;
      }
      const userConfig = readUserLightweightConfig();
      const rawDir = typeof req.query.dir === "string" ? req.query.dir.trim() : "";
      const targetDir = rawDir ? resolveRequestedWorkspaceDir(rawDir, userConfig.activeWorkspaceDir) : userConfig.activeWorkspaceDir;
      const fullFilePath = import_path.default.join(targetDir, safeFileName);
      if (!import_fs.default.existsSync(fullFilePath) || !import_fs.default.statSync(fullFilePath).isFile()) {
        res.status(404).json({ error: `\u5728\u5DE5\u4F5C\u533A [${targetDir}] \u4E2D\u672A\u627E\u5230\u6587\u4EF6: ${safeFileName}` });
        return;
      }
      const stat = import_fs.default.statSync(fullFilePath);
      res.setHeader("Content-Length", String(stat.size));
      res.setHeader(
        "Content-Type",
        lower.endsWith(".gz") ? "application/gzip" : "application/acad"
      );
      res.setHeader(
        "Content-Disposition",
        `inline; filename*=UTF-8''${encodeURIComponent(safeFileName)}`
      );
      res.setHeader("Cache-Control", "no-cache");
      import_fs.default.createReadStream(fullFilePath).pipe(res);
    } catch (err) {
      res.status(500).json({ error: err?.message || "\u8BFB\u53D6\u5DE5\u4F5C\u533A\u56FE\u7EB8\u6587\u4EF6\u5931\u8D25" });
    }
  });
  app.post(
    "/api/workspace/upload",
    import_express.default.raw({ type: "*/*", limit: "150mb" }),
    (req, res) => {
      try {
        const rawName = String(req.query.name || "").trim();
        const safeFileName = import_path.default.basename(rawName);
        if (!safeFileName) {
          res.status(400).json({ error: "\u7F3A\u5C11\u6709\u6548\u7684\u6587\u4EF6\u540D\u53C2\u6570 name" });
          return;
        }
        const lower = safeFileName.toLowerCase();
        if (!lower.endsWith(".dwg") && !lower.endsWith(".dwg.gz") && !lower.endsWith(".cache.gz")) {
          res.status(400).json({ error: "\u4EC5\u5141\u8BB8\u4E0A\u4F20 .dwg \u6216 .dwg.cache.gz \u683C\u5F0F\u6587\u4EF6" });
          return;
        }
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          res.status(400).json({ error: "\u4E0A\u4F20\u6587\u4EF6\u5185\u5BB9\u4E3A\u7A7A" });
          return;
        }
        const userConfig = readUserLightweightConfig();
        const rawDir = typeof req.query.dir === "string" ? req.query.dir.trim() : "";
        const targetDir = rawDir ? resolveRequestedWorkspaceDir(rawDir, userConfig.activeWorkspaceDir) : userConfig.activeWorkspaceDir;
        if (import_path.default.resolve(targetDir) !== import_path.default.resolve(userConfig.activeWorkspaceDir)) {
          res.status(409).json({ error: "\u5DE5\u4F5C\u533A\u5DF2\u5207\u6362\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5" });
          return;
        }
        if (!import_fs.default.existsSync(targetDir)) {
          import_fs.default.mkdirSync(targetDir, { recursive: true });
        } else if (!import_fs.default.statSync(targetDir).isDirectory()) {
          res.status(400).json({ error: `\u76EE\u6807\u5DE5\u4F5C\u533A\u8DEF\u5F84\u5E76\u975E\u76EE\u5F55: ${targetDir}` });
          return;
        }
        const targetFilePath = import_path.default.join(targetDir, safeFileName);
        try {
          import_fs.default.writeFileSync(targetFilePath, buffer, { flag: "wx" });
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
          res.status(409).json({ error: "\u5DE5\u4F5C\u533A\u5DF2\u6709\u540C\u540D\u56FE\u7EB8\uFF0C\u8BF7\u91CD\u547D\u540D\u540E\u518D\u4FDD\u5B58" });
          return;
        }
        res.json({
          success: true,
          fileName: safeFileName,
          workspaceDir: targetDir,
          bytes: buffer.length
        });
      } catch (err) {
        res.status(500).json({ error: err?.message || "\u4FDD\u5B58\u6587\u4EF6\u81F3\u5DE5\u4F5C\u533A\u5931\u8D25" });
      }
    }
  );
  app.get("/api/minio/status", (req, res) => {
    const startTime = Date.now();
    try {
      const config = resolveMinioConfigFromRequest(req);
      let rawPrefix = typeof req.query.prefix === "string" ? req.query.prefix.trim() : "dwg/";
      const targetBucket = config.bucket;
      if (!hasMinioConnection(config, targetBucket)) {
        res.json({ configured: false, connected: false, files: [] });
        return;
      }
      if (rawPrefix.startsWith(`${targetBucket}/`)) {
        rawPrefix = rawPrefix.slice(targetBucket.length + 1);
      }
      const canonicalUri = buildCanonicalUri(`/${targetBucket}`);
      const queryParams = {
        "list-type": "2"
      };
      if (rawPrefix) {
        queryParams.prefix = rawPrefix;
      }
      const signed = signS3RequestV4("GET", canonicalUri, queryParams, config);
      const client = signed.url.protocol === "https:" ? import_https.default : import_http.default;
      const s3Req = client.request(
        signed.url,
        {
          method: "GET",
          headers: signed.headers,
          timeout: 8e3
        },
        (s3Res) => {
          const chunks = [];
          s3Res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          s3Res.on("end", () => {
            const latencyMs = Date.now() - startTime;
            const xmlBody = Buffer.concat(chunks).toString("utf8");
            if ((s3Res.statusCode || 500) >= 400) {
              const codeMatch = xmlBody.match(/<Code>([\s\S]*?)<\/Code>/);
              const msgMatch = xmlBody.match(/<Message>([\s\S]*?)<\/Message>/);
              res.status(s3Res.statusCode || 502).json({
                connected: false,
                latencyMs,
                endpoint: config.endpoint,
                bucket: targetBucket,
                prefix: rawPrefix,
                error: codeMatch && msgMatch ? `${codeMatch[1]}: ${msgMatch[1]}` : `MinIO S3 \u54CD\u5E94\u5F02\u5E38 (HTTP ${s3Res.statusCode})`,
                files: []
              });
              return;
            }
            const files = parseS3ListXml(xmlBody, targetBucket);
            res.json({
              connected: true,
              latencyMs,
              endpoint: config.endpoint,
              bucket: targetBucket,
              prefix: rawPrefix,
              accessKeyPreview: config.accessKey.length > 8 ? `${config.accessKey.slice(0, 4)}****${config.accessKey.slice(-4)}` : config.accessKey,
              files
            });
          });
        }
      );
      s3Req.on("timeout", () => {
        s3Req.destroy(new Error("\u8FDE\u63A5 MinIO S3 \u8D85\u65F6 (8s)"));
      });
      s3Req.on("error", (err) => {
        res.status(502).json({
          connected: false,
          latencyMs: Date.now() - startTime,
          endpoint: config.endpoint,
          bucket: targetBucket,
          prefix: rawPrefix,
          error: `\u65E0\u6CD5\u8FDE\u63A5 MinIO S3 (${config.endpoint}): ${err.message}`,
          files: []
        });
      });
      s3Req.end();
    } catch (err) {
      res.status(500).json({
        connected: false,
        latencyMs: Date.now() - startTime,
        error: err?.message || "MinIO \u72B6\u6001\u63A2\u6D4B\u5F02\u5E38",
        files: []
      });
    }
  });
  app.get("/api/minio/stream", (req, res) => {
    try {
      const rawPath = String(req.query.path || "").trim();
      if (!rawPath) {
        res.status(400).json({ error: "\u7F3A\u5C11\u5FC5\u586B\u67E5\u8BE2\u53C2\u6570 path" });
        return;
      }
      const config = resolveMinioConfigFromRequest(req);
      const { bucket, objectKey } = parseMinioBucketAndKey(rawPath, config.bucket);
      if (!hasMinioConnection(config, bucket)) {
        res.status(400).json({ error: "\u8BF7\u914D\u7F6E MinIO \u8FDE\u63A5" });
        return;
      }
      if (!objectKey) {
        res.status(400).json({ error: `\u65E0\u6548\u7684 MinIO \u5BF9\u8C61\u8DEF\u5F84: ${rawPath}` });
        return;
      }
      const canonicalUri = buildCanonicalUri(`/${bucket}/${objectKey}`);
      const signed = signS3RequestV4("GET", canonicalUri, {}, config);
      const client = signed.url.protocol === "https:" ? import_https.default : import_http.default;
      const requestHeaders = { ...signed.headers };
      if (typeof req.headers.range === "string") {
        requestHeaders.Range = req.headers.range;
      }
      const s3Req = client.request(
        signed.url,
        {
          method: "GET",
          headers: requestHeaders,
          timeout: 3e4
        },
        (s3Res) => {
          const statusCode = s3Res.statusCode || 500;
          if (statusCode >= 400) {
            const errChunks = [];
            s3Res.on("data", (c) => errChunks.push(Buffer.from(c)));
            s3Res.on("end", () => {
              const xml = Buffer.concat(errChunks).toString("utf8");
              const codeMatch = xml.match(/<Code>([\s\S]*?)<\/Code>/);
              const msgMatch = xml.match(/<Message>([\s\S]*?)<\/Message>/);
              const detail = codeMatch && msgMatch ? `${codeMatch[1]} (${msgMatch[1]})` : `HTTP ${statusCode}`;
              res.status(statusCode).json({ error: `MinIO S3 \u8BFB\u53D6\u5931\u8D25 [${bucket}/${objectKey}]: ${detail}` });
            });
            return;
          }
          res.status(statusCode);
          if (s3Res.headers["content-length"]) {
            res.setHeader("Content-Length", s3Res.headers["content-length"]);
          }
          if (s3Res.headers["content-range"]) {
            res.setHeader("Content-Range", s3Res.headers["content-range"]);
          }
          if (s3Res.headers["etag"]) {
            res.setHeader("ETag", s3Res.headers["etag"]);
          }
          const fileName = objectKey.split("/").pop() || "drawing.dwg";
          res.setHeader("Content-Type", "application/acad");
          res.setHeader(
            "Content-Disposition",
            `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`
          );
          res.setHeader("Cache-Control", "no-cache");
          s3Res.pipe(res);
        }
      );
      s3Req.on("timeout", () => {
        s3Req.destroy(new Error("MinIO S3 \u6D41\u5F0F\u4F20\u8F93\u8D85\u65F6"));
      });
      s3Req.on("error", (err) => {
        if (!res.headersSent) {
          res.status(502).json({
            error: `MinIO S3 \u6D41\u5F0F\u8FDE\u63A5\u5931\u8D25 (${config.endpoint}): ${err.message}`
          });
        } else {
          res.destroy();
        }
      });
      req.on("close", () => {
        if (!res.writableEnded) {
          s3Req.destroy();
        }
      });
      s3Req.end();
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || "MinIO S3 \u6D41\u5F0F\u8BFB\u53D6\u5F02\u5E38" });
      }
    }
  });
  app.get("/api/dwg-cache", (_req, res) => {
    const index = readServerCacheIndex();
    const validEntries = [];
    let dirty = false;
    for (const [fp, meta] of Object.entries(index)) {
      const filePath = getGzFilePath(fp);
      if (import_fs.default.existsSync(filePath)) {
        validEntries.push(meta);
      } else {
        delete index[fp];
        dirty = true;
      }
    }
    if (dirty) {
      writeServerCacheIndex(index);
    }
    validEntries.sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({
      shared: true,
      cacheDir: ".cache/dwg-gzip",
      entries: validEntries
    });
  });
  app.get("/api/dwg-cache/:fingerprint", (req, res) => {
    const fp = sanitizeFingerprint(req.params.fingerprint);
    const index = readServerCacheIndex();
    const meta = index[fp];
    const filePath = getGzFilePath(fp);
    if (!import_fs.default.existsSync(filePath)) {
      res.status(204).end();
      return;
    }
    if (meta) {
      meta.updatedAt = Date.now();
      index[fp] = meta;
      writeServerCacheIndex(index);
      res.setHeader("X-Dwg-Cache-Meta", encodeURIComponent(JSON.stringify(meta)));
    }
    const stat = import_fs.default.statSync(filePath);
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Length", String(stat.size));
    res.setHeader("Cache-Control", "no-cache");
    import_fs.default.createReadStream(filePath).pipe(res);
  });
  app.post(
    "/api/dwg-cache/:fingerprint",
    import_express.default.raw({
      type: ["application/gzip", "application/octet-stream", "*/*"],
      limit: "150mb"
    }),
    (req, res) => {
      try {
        const fp = sanitizeFingerprint(req.params.fingerprint);
        const body = req.body;
        if (!body || !Buffer.isBuffer(body) || body.byteLength < 16) {
          res.status(400).json({ error: "Invalid or empty Gzip payload" });
          return;
        }
        ensureCacheDir();
        const filePath = getGzFilePath(fp);
        import_fs.default.writeFileSync(filePath, body);
        const now = Date.now();
        let clientMeta = {};
        const rawMetaHeader = req.headers["x-dwg-cache-meta"];
        if (typeof rawMetaHeader === "string" && rawMetaHeader) {
          try {
            clientMeta = JSON.parse(decodeURIComponent(rawMetaHeader));
          } catch {
          }
        }
        const meta = {
          fingerprint: fp,
          fileName: clientMeta.fileName || `${fp}.dwg`,
          originalByteLength: Number(clientMeta.originalByteLength) || body.byteLength,
          rawJsonBytes: Number(clientMeta.rawJsonBytes) || body.byteLength * 5,
          compressedBytes: body.byteLength,
          compressionRatio: Number(clientMeta.compressionRatio) || 0,
          versionLabel: clientMeta.versionLabel || "AutoCAD DWG",
          entityCount: Number(clientMeta.entityCount) || 0,
          layerCount: Number(clientMeta.layerCount) || 0,
          wasmParseMs: Number(clientMeta.wasmParseMs) || 0,
          createdAt: Number(clientMeta.createdAt) || now,
          updatedAt: now
        };
        const index = readServerCacheIndex();
        index[fp] = meta;
        const allItems = Object.values(index).sort((a, b) => b.updatedAt - a.updatedAt);
        if (allItems.length > MAX_SERVER_CACHE_ENTRIES) {
          const toRemove = allItems.slice(MAX_SERVER_CACHE_ENTRIES);
          for (const oldItem of toRemove) {
            delete index[oldItem.fingerprint];
            const oldPath = getGzFilePath(oldItem.fingerprint);
            if (import_fs.default.existsSync(oldPath)) {
              try {
                import_fs.default.unlinkSync(oldPath);
              } catch {
              }
            }
          }
        }
        writeServerCacheIndex(index);
        res.json({ ok: true, meta });
      } catch (err) {
        res.status(500).json({ error: err?.message || "Failed to write server cache" });
      }
    }
  );
  app.delete("/api/dwg-cache/:fingerprint", (req, res) => {
    const fp = sanitizeFingerprint(req.params.fingerprint);
    const index = readServerCacheIndex();
    delete index[fp];
    writeServerCacheIndex(index);
    const filePath = getGzFilePath(fp);
    if (import_fs.default.existsSync(filePath)) {
      try {
        import_fs.default.unlinkSync(filePath);
      } catch {
      }
    }
    res.json({ ok: true });
  });
  app.delete("/api/dwg-cache", (_req, res) => {
    ensureCacheDir();
    try {
      const files = import_fs.default.readdirSync(CACHE_DIR);
      for (const f of files) {
        if (f.endsWith(".gz") || f === "index.json") {
          try {
            import_fs.default.unlinkSync(import_path.default.join(CACHE_DIR, f));
          } catch {
          }
        }
      }
    } catch {
    }
    res.json({ ok: true });
  });
  const distCandidates = [
    import_path.default.join(__dirname, "dist"),
    import_path.default.resolve(__dirname, "..", "dist"),
    import_path.default.join(process.cwd(), "dist")
  ];
  const distPath = distCandidates.find((p) => import_fs.default.existsSync(p)) || import_path.default.join(__dirname, "dist");
  const publicCandidates = [
    import_path.default.join(__dirname, "public"),
    import_path.default.resolve(__dirname, "..", "public"),
    import_path.default.join(process.cwd(), "public")
  ];
  const publicPath = publicCandidates.find((p) => import_fs.default.existsSync(p)) || import_path.default.join(__dirname, "public");
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use((req, res, next) => {
      if (req.path.startsWith("/api/") || req.path.startsWith("/samples/")) {
        next();
        return;
      }
      const staticMarkers = [
        "/assets/",
        "/workers/",
        "/wasm/",
        "/fonts/",
        "/icons/",
        "/templates/"
      ];
      let staticSubPath = null;
      for (const marker of staticMarkers) {
        const idx = req.path.indexOf(marker);
        if (idx !== -1) {
          staticSubPath = req.path.slice(idx + 1);
          break;
        }
      }
      if (!staticSubPath) {
        const basename = import_path.default.basename(req.path);
        const lower = basename.toLowerCase();
        if (lower === "favicon.ico" || lower.startsWith("logo.") || lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".css") || lower.endsWith(".wasm") || lower.endsWith(".map") || lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".svg") || lower.endsWith(".woff") || lower.endsWith(".woff2") || lower.endsWith(".ttf")) {
          staticSubPath = basename;
        }
      }
      if (staticSubPath) {
        const targetInDist = import_path.default.join(distPath, staticSubPath);
        if (import_fs.default.existsSync(targetInDist) && import_fs.default.statSync(targetInDist).isFile()) {
          res.sendFile(targetInDist);
          return;
        }
        const targetInPublic = import_path.default.join(publicPath, staticSubPath);
        if (import_fs.default.existsSync(targetInPublic) && import_fs.default.statSync(targetInPublic).isFile()) {
          res.sendFile(targetInPublic);
          return;
        }
        res.status(404).type("text/plain").send("Static asset not found");
        return;
      }
      next();
    });
    app.use(import_express.default.static(distPath));
    app.get("*", (_req, res) => {
      const indexPath = import_path.default.join(distPath, "index.html");
      if (import_fs.default.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("DWG Viewer: index.html not found, please run npm run build first.");
      }
    });
  }
  return new Promise((resolve, reject) => {
    app.listen(listenPort, "127.0.0.1", () => {
      console.log(
        `[DWG Viewer Server] Running on http://127.0.0.1:${listenPort} (Shared Gzip Cache: ${CACHE_DIR}, User Config: ${USER_CONFIG_FILE})`
      );
      resolve({ app, port: listenPort });
    }).once("error", reject);
  });
}
var isDirectExecution = process.argv[1] && import_path.default.resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase();
if (isDirectExecution) {
  void startServer();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  startServer
});
