#!/usr/bin/env node
/**
 * 本地开发服务器
 *
 * 把 edge-functions/ 下的文件按「文件路径即路由」挂到一个本地 HTTP 服务上，
 * 同时托管仓库根目录的静态文件。用于在没有 EdgeOne 账号的情况下本地联调。
 *
 *   node scripts/dev-server.mjs              默认 http://127.0.0.1:8088
 *   node scripts/dev-server.mjs --port 9000
 *   API_KEY=xxx node scripts/dev-server.mjs  指定密钥（默认 dev-key）
 *
 * 改完边缘函数不用重启：服务器会按文件修改时间自动重新加载。
 *
 * 注意：这是本地联调工具，不替代 edgeone makers dev（后者会跑真正的中间件链
 * 和平台路由规则）。部署前建议再用官方 dev 跑一次。
 */
import { createServer } from "node:http";
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
const FUNCTIONS_DIR = join(ROOT, "edge-functions");
const ENV = { API_KEY: process.env.API_KEY || "dev-key" };

const portArg = process.argv.indexOf("--port");
const PORT = Number(portArg > -1 ? process.argv[portArg + 1] : process.env.PORT || 8088);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

// ---------------------------------------------------------------- 路由与模块加载

/** 扫描 edge-functions/，把文件路径映射成 URL 路径 */
async function collectRoutes(dir, base = "") {
  const routes = new Map();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [key, value] of await collectRoutes(full, `${base}/${entry.name}`)) routes.set(key, value);
    } else if (entry.name.endsWith(".js")) {
      routes.set(`${base}/${entry.name.slice(0, -3)}`, full);
    }
  }
  return routes;
}

const moduleCache = new Map();

/** 按文件修改时间做热重载，改完代码不用重启 */
async function loadModule(path) {
  const info = await stat(path);
  const cached = moduleCache.get(path);
  if (cached && cached.mtimeMs === info.mtimeMs) return cached.module;
  const module = await import(`${pathToFileURL(path).href}?v=${info.mtimeMs}`);
  moduleCache.set(path, { mtimeMs: info.mtimeMs, module });
  console.log(`  ↻ 加载 ${relative(ROOT, path)}`);
  return module;
}

// ---------------------------------------------------------------- HTTP

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

function toHeaders(nodeHeaders) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(nodeHeaders)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(key, item);
    else headers.set(key, value);
  }
  return headers;
}

async function sendResponse(res, response) {
  res.statusCode = response.status;
  for (const [key, value] of response.headers) res.setHeader(key, value);
  if (!response.body) {
    res.end();
    return;
  }
  // 流中途出错（比如上游失败）时，必须在这里接住，否则 Node 会抛未处理的 'error' 事件把进程干掉
  const nodeStream = Readable.fromWeb(response.body);
  nodeStream.on("error", (err) => {
    console.error("响应流中断：", err.message);
    res.destroy();
  });
  res.on("error", () => nodeStream.destroy());
  nodeStream.pipe(res);
}

async function serveStatic(res, pathname) {
  const relativePath = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  const target = resolve(join(ROOT, normalize(relativePath)));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  if (!existsSync(target)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("404 Not Found");
    return;
  }
  const body = await readFile(target);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[extname(target).toLowerCase()] || "application/octet-stream",
    "Content-Length": body.byteLength,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const routes = await collectRoutes(FUNCTIONS_DIR);

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${PORT}`}`);
  const route = routes.get(url.pathname);

  try {
    if (!route) {
      await serveStatic(res, url.pathname);
      return;
    }
    const module = await loadModule(route);
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
    const request = new Request(url, { method: req.method, headers: toHeaders(req.headers), body });
    const response = await module.default({
      request,
      env: ENV,
      params: {},
      waitUntil: (promise) => Promise.resolve(promise).catch(() => {}),
    });
    await sendResponse(res, response);
  } catch (err) {
    console.error(`${req.method} ${url.pathname} →`, err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    }
    res.end(JSON.stringify({ error: { message: String(err && err.message), type: "dev_server_error" } }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n本地开发服务器：http://127.0.0.1:${PORT}`);
  console.log(`API 密钥（API_KEY）：${ENV.API_KEY}   —— 不带密钥的请求走匿名档`);
  console.log("边缘函数路由：");
  for (const route of [...routes.keys()].sort()) console.log(`  ${route}`);
  console.log("");
});
