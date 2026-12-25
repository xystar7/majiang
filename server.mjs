// 零依赖静态文件服务器：以项目根目录为站点根，默认 http://127.0.0.1:5173（PORT 可覆盖）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = process.env.PORT ? Number(process.env.PORT) : 5173;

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

function send(res, status, body, headers = {}) {
  const buf = Buffer.from(body, 'utf8');
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': buf.length, ...headers });
  res.end(buf);
}

const server = http.createServer((req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
      return;
    }
    const rawUrl = req.url || '/';
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname);
    } catch (e) {
      send(res, 400, 'Bad Request');
      return;
    }
    if (pathname.includes('\0')) { send(res, 400, 'Bad Request'); return; }
    if (pathname.endsWith('/')) pathname += 'index.html';
    // 拒绝目录穿越：解析后必须仍在站点根目录内
    const resolved = path.resolve(ROOT, '.' + pathname);
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
      send(res, 403, 'Forbidden');
      return;
    }
    fs.stat(resolved, (err, st) => {
      if (err || !st.isFile()) { send(res, 404, 'Not Found'); return; }
      const ext = path.extname(resolved).toLowerCase();
      const type = MIME[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(resolved);
      stream.on('error', () => { res.destroy(); });
      stream.pipe(res);
    });
  } catch (e) {
    send(res, 500, 'Internal Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log('国标麻将小游戏已启动：http://' + HOST + ':' + PORT + '/');
});
