// 局域网联机的网络层：HTTP JSON 请求与 SSE 订阅。
// 只负责传输与错误翻译，不保存任何牌局状态；牌局状态由 src/ui/lan/game.js 持有。
import { LAN_ROUTES, LAN_EVENTS, LAN_TOKEN_HEADER, lanErrorMessage } from '../api.js';

// 会话存 sessionStorage：刷新页面后凭 token 回到原房间
const SESSION_KEY = 'mj-lan-session';
// EventSource 被服务器直接断开（它不再自动重连）时，自己重连的间隔
const RETRY_MS = 2000;

export function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data.roomId !== 'string' || typeof data.token !== 'string') return null;
    return data;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // 隐私模式下 sessionStorage 不可用：本次照常联机，只是刷新后回不到房间
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // 同上，忽略
  }
}

// 联机错误：code 是契约里的错误码，message 是可以直接展示的中文
export class LanError extends Error {
  constructor(code, detail = '', message = '') {
    super(message || lanErrorMessage(code));
    this.name = 'LanError';
    this.code = code || 'internal';
    this.detail = detail || '';
  }
}

// 把任意异常统一成 LanError，方便界面统一展示中文提示
export function toLanError(error) {
  if (error instanceof LanError) return error;
  return new LanError('internal', error && error.message ? error.message : String(error));
}

// 房间号统一成大写、去空白
export function normalizeRoomId(text) {
  return String(text == null ? '' : text).trim().toUpperCase();
}

async function request(path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers[LAN_TOKEN_HEADER] = token;
  if (body !== null) headers['content-type'] = 'application/json';
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body)
    });
  } catch (error) {
    throw new LanError('internal', String(error && error.message ? error.message : error),
      '连不上服务器，请确认主机已启动 server.mjs');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = data && data.error ? data.error : null;
    throw new LanError(err && err.code, err && err.message);
  }
  if (data === null) throw new LanError('internal', '响应不是 JSON');
  return data;
}

// 契约 §7.4 的 HTTP 接口。除 info、创建、加入外都要带 token
export const lanApi = {
  info() {
    return request(LAN_ROUTES.INFO);
  },
  listRooms() {
    return request(LAN_ROUTES.ROOMS);
  },
  createRoom({ name, minFan, hands }) {
    return request(LAN_ROUTES.ROOMS, { method: 'POST', body: { name, minFan, hands } });
  },
  joinRoom(roomId, { name }) {
    return request(LAN_ROUTES.JOIN(normalizeRoomId(roomId)), { method: 'POST', body: { name } });
  },
  getRoom(roomId, token) {
    return request(LAN_ROUTES.ROOM(normalizeRoomId(roomId)), { token });
  },
  setReady(roomId, token, ready) {
    return request(LAN_ROUTES.READY(normalizeRoomId(roomId)), { method: 'POST', token, body: { ready: !!ready } });
  },
  startRoom(roomId, token) {
    return request(LAN_ROUTES.START(normalizeRoomId(roomId)), { method: 'POST', token });
  },
  nextHand(roomId, token) {
    return request(LAN_ROUTES.NEXT(normalizeRoomId(roomId)), { method: 'POST', token });
  },
  // 响应体 { view, events, actions }：整包交给适配器，actions 是服务器算好的本座位合法动作
  act(roomId, token, action) {
    return request(LAN_ROUTES.ACTION(normalizeRoomId(roomId)), { method: 'POST', token, body: { action } });
  },
  leaveRoom(roomId, token) {
    return request(LAN_ROUTES.LEAVE(normalizeRoomId(roomId)), { method: 'POST', token });
  }
};

// 订阅房间的 SSE 流（契约 §7.5）。EventSource 不能带请求头，token 走 ?token= 查询参数。
// handlers: { onOpen, onHello, onRoom, onState, onServerError, onDisconnect }
export function openStream(roomId, token, handlers = {}) {
  const url = `${LAN_ROUTES.STREAM(normalizeRoomId(roomId))}?token=${encodeURIComponent(token)}`;
  let source = null;
  let closed = false;
  let retryTimer = 0;

  const parse = (event) => {
    try {
      return JSON.parse(event.data);
    } catch {
      return null;
    }
  };

  function connect() {
    source = new EventSource(url);
    source.addEventListener('open', () => {
      if (!closed && handlers.onOpen) handlers.onOpen();
    });
    const onFrame = (name, handler) => {
      source.addEventListener(name, (event) => {
        if (closed || !handler) return;
        const data = parse(event);
        if (data) handler(data);
      });
    };
    // 整帧透传：state 帧的 { view, events, log, actions } 由适配器自己取用
    onFrame(LAN_EVENTS.HELLO, handlers.onHello);
    onFrame(LAN_EVENTS.ROOM, handlers.onRoom);
    onFrame(LAN_EVENTS.STATE, handlers.onState);
    // 服务端的 error 帧与连接错误用的是同一个事件名：带 data 的是错误帧，不带的是断线
    source.addEventListener('error', (event) => {
      if (closed) return;
      if (event && typeof event.data === 'string') {
        if (handlers.onServerError) handlers.onServerError(parse(event) || { code: 'internal' });
        return;
      }
      if (handlers.onDisconnect) handlers.onDisconnect();
      // EventSource 自己会重连；只有它彻底关闭（服务器拒绝、类型不对）时才由这里重开
      if (source.readyState === EventSource.CLOSED) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { if (!closed) connect(); }, RETRY_MS);
      }
    });
  }

  connect();
  return {
    close() {
      closed = true;
      clearTimeout(retryTimer);
      if (source) source.close();
      source = null;
    }
  };
}
