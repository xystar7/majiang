// 零依赖静态文件服务器 + 局域网联机 API：
// 以项目根目录为站点根，默认监听 0.0.0.0:5173（HOST / PORT 环境变量可覆盖），
// 启动时把本机与局域网访问地址打印到控制台。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LAN_PROTOCOL_VERSION, LAN_ERRORS, lanErrorMessage } from './shared/contract.js';
import { createRoomManager } from './server/lan/rooms.mjs';
import { handleLanRequest } from './server/lan/api.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_PORT = 5173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function isLanIPv4(addr) {
  if (typeof addr !== 'string') return false;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(addr)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(addr)) return true;
  const m = /^172\.(\d{1,2})\.\d{1,3}\.\d{1,3}$/.exec(addr);
  if (m) {
    const n = Number(m[1]);
    if (n >= 16 && n <= 31) return true;
  }
  return false;
}

/** 列出本机局域网 IPv4 访问地址（192.168.*、10.*、172.16~31.*），形如 192.168.1.10:5173 */
export function listLanAddresses(port) {
  const out = [];
  const seen = new Set();
  let ifaces;
  try {
    ifaces = os.networkInterfaces();
  } catch (e) {
    ifaces = {};
  }
  for (const name of Object.keys(ifaces || {})) {
    for (const info of (ifaces[name] || [])) {
      if (!info || info.internal) continue;
      const fam = info.family === 4 || info.family === 'IPv4' || info.family === '4';
      if (!fam) continue;
      if (!isLanIPv4(info.address)) continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);
      out.push(info.address + ':' + port);
    }
  }
  return out;
}

function sendText(res, status, body, headers = {}) {
  const buf = Buffer.from(body, 'utf8');
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': buf.length, ...headers });
  res.end(buf);
}

function handleStatic(req, res, url) {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch (e) {
      sendText(res, 400, 'Bad Request');
      return;
    }
    if (pathname.includes('\0')) { sendText(res, 400, 'Bad Request'); return; }
    if (pathname.endsWith('/')) pathname += 'index.html';
    // 拒绝目录穿越：解析后必须仍在站点根目录内
    const resolved = path.resolve(ROOT, '.' + pathname);
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
      sendText(res, 403, 'Forbidden');
      return;
    }
    fs.stat(resolved, (err, st) => {
      if (err || !st.isFile()) { sendText(res, 404, 'Not Found'); return; }
      const ext = path.extname(resolved).toLowerCase();
      const type = MIME[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(resolved);
      stream.on('error', () => { res.destroy(); });
      stream.pipe(res);
    });
  } catch (e) {
    sendText(res, 500, 'Internal Server Error');
  }
}

/**
 * 创建服务器（不自动监听，调用 start() 后开始监听）。
 * options.host / options.port 优先于 HOST / PORT 环境变量；port 传 0 时由系统分配。
 */
export function createLanServer(options = {}) {
  const host = typeof options.host === 'string' && options.host.trim()
    ? options.host.trim()
    : (process.env.HOST || DEFAULT_HOST);
  const rawPort = options.port !== undefined && options.port !== null
    ? Number(options.port)
    : (process.env.PORT ? Number(process.env.PORT) : DEFAULT_PORT);
  const port = Number.isInteger(rawPort) && rawPort >= 0 ? rawPort : DEFAULT_PORT;
  const manager = createRoomManager();
  let actualPort = port;
  const ctx = {
    manager,
    getInfo: () => ({
      version: LAN_PROTOCOL_VERSION,
      host,
      port: actualPort,
      addresses: listLanAddresses(actualPort),
    }),
  };

  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch (e) {
      sendText(res, 400, 'Bad Request');
      return;
    }
    if (url.pathname === '/api/lan' || url.pathname.startsWith('/api/lan/')) {
      handleLanRequest(req, res, url, ctx).catch((err) => {
        console.error('[LAN] 请求处理失败：', err);
        try {
          if (res.headersSent) { res.end(); return; }
          const body = JSON.stringify({
            error: { code: LAN_ERRORS.INTERNAL, message: lanErrorMessage(LAN_ERRORS.INTERNAL) },
          });
          const buf = Buffer.from(body, 'utf8');
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
          res.end(buf);
        } catch (e2) { /* 忽略 */ }
      });
      return;
    }
    handleStatic(req, res, url);
  });

  const app = {
    server,
    manager,
    host,
    get port() { return actualPort; },
    get addresses() { return listLanAddresses(actualPort); },
    start() {
      return new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          const addr = server.address();
          if (addr && typeof addr === 'object' && Number.isInteger(addr.port)) actualPort = addr.port;
          resolve(app);
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    close() {
      manager.closeAll();
      return new Promise((resolve) => {
        if (!server.listening) { resolve(); return; }
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    },
  };
  return app;
}

function isEntryPoint() {
  if (!process.argv[1]) return false;
  const entryHref = pathToFileURL(path.resolve(process.argv[1])).href;
  if (process.platform === 'win32') return entryHref.toLowerCase() === import.meta.url.toLowerCase();
  return entryHref === import.meta.url;
}

if (isEntryPoint()) {
  const app = createLanServer();
  app.start().then(() => {
    const port = app.port;
    console.log('国标麻将小游戏已启动：http://127.0.0.1:' + port + '/');
    if (app.host === '0.0.0.0' || app.host === '::') {
      const addrs = app.addresses;
      if (addrs.length) {
        console.log('局域网联机地址（同一局域网内的设备可访问）：');
        for (const a of addrs) console.log('  http://' + a + '/');
      } else {
        console.log('未检测到局域网 IPv4 地址，本机仍可访问');
      }
    } else {
      console.log('当前监听地址：http://' + app.host + ':' + port + '/');
    }
  }).catch((err) => {
    console.error('服务器启动失败：' + (err && err.message ? err.message : String(err)));
    process.exitCode = 1;
  });
}
