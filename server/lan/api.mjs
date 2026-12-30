// 局域网联机 HTTP 路由：解析请求、鉴权 token、统一错误响应、SSE 端点
import {
  LAN_TOKEN_HEADER, LAN_ERRORS, LAN_ERROR_STATUS, lanErrorMessage,
} from '../../shared/contract.js';
import { LanError } from './rooms.mjs';

const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(res, status, data, extraHeaders) {
  if (res.writableEnded || res.destroyed) return;
  const buf = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  });
  res.end(buf);
}

/** 统一错误响应：{ error: { code, message } }，状态码与中文文案取自契约 */
function sendError(res, code) {
  if (res.headersSent) {
    try { res.end(); } catch (e) { /* 忽略 */ }
    return;
  }
  const status = LAN_ERROR_STATUS[code] || LAN_ERROR_STATUS[LAN_ERRORS.INTERNAL];
  sendJson(res, status, { error: { code, message: lanErrorMessage(code) } });
}

function sendStatusError(res, status, code, extraHeaders) {
  if (res.headersSent) {
    try { res.end(); } catch (e) { /* 忽略 */ }
    return;
  }
  sendJson(res, status, { error: { code, message: lanErrorMessage(code) } }, extraHeaders);
}

/** 请求头 x-lan-token（Node 会把请求头名转为小写） */
function headerToken(req) {
  const v = req.headers[LAN_TOKEN_HEADER];
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : '';
  return typeof v === 'string' ? v : '';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        done = true;
        reject(new LanError(LAN_ERRORS.BAD_REQUEST));
        try { req.destroy(); } catch (e) { /* 忽略 */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', () => {
      if (done) return;
      done = true;
      reject(new LanError(LAN_ERRORS.BAD_REQUEST));
    });
    req.on('aborted', () => {
      if (done) return;
      done = true;
      reject(new LanError(LAN_ERRORS.BAD_REQUEST));
    });
  });
}

async function readJson(req) {
  const text = (await readBody(req)).trim();
  if (!text) return {};
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new LanError(LAN_ERRORS.BAD_REQUEST);
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new LanError(LAN_ERRORS.BAD_REQUEST);
  return obj;
}

/**
 * 处理 /api/lan/* 请求。ctx = { manager, getInfo }；所有异常都转成契约规定的错误响应。
 */
export async function handleLanRequest(req, res, url, ctx) {
  try {
    await route(req, res, url, ctx);
  } catch (err) {
    if (err instanceof LanError) {
      sendError(res, err.code);
      return;
    }
    console.error('[LAN] 未处理的错误：', err);
    sendError(res, LAN_ERRORS.INTERNAL);
  }
}

async function route(req, res, url, ctx) {
  const manager = ctx.manager;
  const method = String(req.method || 'GET').toUpperCase();
  const segs = url.pathname.split('/').filter((s) => s.length > 0).map((s) => {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  });
  if (segs[0] !== 'api' || segs[1] !== 'lan') {
    sendStatusError(res, 404, LAN_ERRORS.BAD_REQUEST);
    return;
  }

  // /api/lan/info —— GET 返回 LanInfo，无需 token
  if (segs.length === 3 && segs[2] === 'info') {
    if (method === 'GET') {
      sendJson(res, 200, ctx.getInfo());
      return;
    }
    sendStatusError(res, 405, LAN_ERRORS.BAD_REQUEST, { Allow: 'GET' });
    return;
  }

  // /api/lan/rooms —— GET 房间列表（公开信息）；POST 创建房间
  if (segs.length === 3 && segs[2] === 'rooms') {
    if (method === 'GET') {
      sendJson(res, 200, manager.listRooms());
      return;
    }
    if (method === 'POST') {
      const body = await readJson(req);
      sendJson(res, 200, manager.createRoom(body));
      return;
    }
    sendStatusError(res, 405, LAN_ERRORS.BAD_REQUEST, { Allow: 'GET, POST' });
    return;
  }

  if (segs[2] !== 'rooms' || segs.length < 4) {
    sendStatusError(res, 404, LAN_ERRORS.BAD_REQUEST);
    return;
  }
  const roomId = segs[3];

  // /api/lan/rooms/:roomId —— GET 房间信息（需要 token）
  if (segs.length === 4) {
    if (method === 'GET') {
      sendJson(res, 200, manager.getRoom(roomId, headerToken(req)));
      return;
    }
    sendStatusError(res, 405, LAN_ERRORS.BAD_REQUEST, { Allow: 'GET' });
    return;
  }
  if (segs.length !== 5) {
    sendStatusError(res, 404, LAN_ERRORS.BAD_REQUEST);
    return;
  }
  const sub = segs[4];

  // 加入房间：无需 token
  if (sub === 'join') {
    if (method !== 'POST') {
      sendStatusError(res, 405, LAN_ERRORS.BAD_REQUEST, { Allow: 'POST' });
      return;
    }
    const body = await readJson(req);
    sendJson(res, 200, manager.joinRoom(roomId, body));
    return;
  }

  // SSE：EventSource 不能带自定义头，额外接受 ?token= 查询参数
  if (sub === 'stream') {
    if (method !== 'GET') {
      sendStatusError(res, 405, LAN_ERRORS.BAD_REQUEST, { Allow: 'GET' });
      return;
    }
    const token = headerToken(req) || url.searchParams.get('token') || '';
    manager.connectStream(roomId, token, req, res);
    return;
  }

  // 以下均为 POST 且需要 x-lan-token
  const known = sub === 'ready' || sub === 'start' || sub === 'next' || sub === 'action' || sub === 'leave';
  if (!known) {
    sendStatusError(res, 404, LAN_ERRORS.BAD_REQUEST);
    return;
  }
  if (method !== 'POST') {
    sendStatusError(res, 405, LAN_ERRORS.BAD_REQUEST, { Allow: 'POST' });
    return;
  }
  const token = headerToken(req);
  const body = await readJson(req);
  if (sub === 'ready') {
    sendJson(res, 200, manager.setReady(roomId, token, body.ready));
    return;
  }
  if (sub === 'start') {
    sendJson(res, 200, manager.start(roomId, token));
    return;
  }
  if (sub === 'next') {
    sendJson(res, 200, manager.next(roomId, token));
    return;
  }
  if (sub === 'action') {
    sendJson(res, 200, manager.act(roomId, token, body.action));
    return;
  }
  sendJson(res, 200, manager.leave(roomId, token));
}
