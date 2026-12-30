// 局域网联机：房间管理、权威对局、人机托管与 SSE 推送
// 本模块不处理 HTTP 细节：校验失败抛 LanError(code)，由 api.mjs 转成统一错误响应。
// 安全要点：每个玩家只收到 game.getView(自己座位)；事件必须经 filterEventsFor 过滤后才可下发。
import crypto from 'node:crypto';
import {
  LAN_MAX_PLAYERS, LAN_DEFAULT_AI_DELAY_MS, LAN_DEFAULT_MIN_FAN, LAN_DEFAULT_HANDS,
  LAN_STATUS, LAN_EVENTS, LAN_ERRORS, PHASES, EVENTS, lanErrorMessage,
} from '../../shared/contract.js';
import { createGame } from '../../src/core/engine.js';
import { chooseAction } from '../../src/core/ai.js';

export const SSE_KEEPALIVE_MS = 15000;
const ROOM_ID_LEN = 6;
const ROOM_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** 联机错误：code 取自 LAN_ERRORS，message 使用契约中的中文文案 */
export class LanError extends Error {
  constructor(code, message) {
    super(message || lanErrorMessage(code));
    this.name = 'LanError';
    this.code = code;
  }
}

/* ---------- 通用小工具 ---------- */

function hexId(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomSeed() {
  return crypto.randomBytes(4).readUInt32BE(0);
}

function roomCode() {
  const bytes = crypto.randomBytes(ROOM_ID_LEN);
  let s = '';
  for (let i = 0; i < ROOM_ID_LEN; i++) s += ROOM_ID_ALPHABET[bytes[i] % ROOM_ID_ALPHABET.length];
  return s;
}

function aiName(seat) {
  return '电脑' + (seat + 1);
}

function clonePlain(v) {
  return JSON.parse(JSON.stringify(v));
}

/** SSE 帧格式：event: <name>\ndata: <JSON>\n\n */
export function formatSseFrame(event, payload) {
  return 'event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n';
}

/* ---------- 事件过滤（契约 §7.5，安全关键） ---------- */

function filterEvent(ev, seat) {
  if (!ev || typeof ev !== 'object' || typeof ev.type !== 'string') return null;
  switch (ev.type) {
    case EVENTS.DEAL: {
      // deal 只发给本人：hands 只含自己的手牌，其他座位为 null，保持按座位号索引的形状
      if (!Number.isInteger(seat) || seat < 0 || seat >= 4) return null;
      const hands = Array.isArray(ev.hands) ? ev.hands : [];
      const own = Array.isArray(hands[seat]) ? hands[seat].slice() : [];
      const masked = [null, null, null, null];
      masked[seat] = own;
      return { type: EVENTS.DEAL, hands: masked };
    }
    case EVENTS.DRAW: {
      // draw：本人带 tileId；他人去掉 tileId
      const out = { type: EVENTS.DRAW, seat: ev.seat, source: ev.source, wallRemaining: ev.wallRemaining };
      if (ev.seat === seat) out.tileId = ev.tileId;
      return out;
    }
    case EVENTS.FLOWER: {
      // flower：本人带 tileId 与 replacementId；他人去掉这两个字段
      const out = { type: EVENTS.FLOWER, seat: ev.seat };
      if (ev.seat === seat) {
        out.tileId = ev.tileId;
        out.replacementId = ev.replacementId;
      }
      return out;
    }
    case EVENTS.GAME_START: case EVENTS.DISCARD: case EVENTS.CLAIM_OPEN: case EVENTS.CHI:
    case EVENTS.PENG: case EVENTS.GANG: case EVENTS.PASS: case EVENTS.HU:
    case EVENTS.DRAW_GAME: case EVENTS.HAND_END:
      // 公开信息原样下发（克隆一份，绝不下发引擎内部对象引用）
      return clonePlain(ev);
    default:
      // 其余未知类型：不下发
      return null;
  }
}

/** 把一束引擎原始事件按接收者座位过滤；seat 为该玩家自己的座位号 */
export function filterEventsFor(events, seat) {
  const out = [];
  if (!Array.isArray(events)) return out;
  for (const ev of events) {
    const f = filterEvent(ev, seat);
    if (f) out.push(f);
  }
  return out;
}

/** 下一局庄家：庄家（任意一位和牌者含庄家）胡牌则连庄，否则下家接庄 */
export function computeNextDealer(dealer, result) {
  const d = Number.isInteger(dealer) && dealer >= 0 && dealer < 4 ? dealer : 0;
  const dealerWon = !!(result && result.type === 'hu' && Array.isArray(result.winners)
    && result.winners.some((w) => w && w.seat === d));
  return dealerWon ? d : (d + 1) % 4;
}

/* ---------- 入参校验 ---------- */

function normalizeName(name) {
  if (typeof name !== 'string') throw new LanError(LAN_ERRORS.NAME_REQUIRED);
  const n = name.trim();
  if (!n) throw new LanError(LAN_ERRORS.NAME_REQUIRED);
  return n;
}

function parseMinFan(v) {
  if (v === undefined || v === null) return LAN_DEFAULT_MIN_FAN;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new LanError(LAN_ERRORS.BAD_REQUEST);
  return v;
}

function parseHands(v) {
  if (v === undefined || v === null) return LAN_DEFAULT_HANDS;
  if (v !== 1 && v !== 4) throw new LanError(LAN_ERRORS.BAD_REQUEST);
  return v;
}

function parseAiDelay(v) {
  if (v === undefined || v === null) return LAN_DEFAULT_AI_DELAY_MS;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new LanError(LAN_ERRORS.BAD_REQUEST);
  return Math.floor(v);
}

/* ---------- 房间管理器 ---------- */

export function createRoomManager() {
  const rooms = new Map(); // roomId -> room（内部结构，含 token、连接与定时器）

  /* ----- 公开视图 ----- */

  function publicPlayer(p) {
    return {
      playerId: p.playerId, name: p.name, seat: p.seat,
      ready: p.ready, connected: p.connected, isAI: false,
    };
  }

  /** 对外公开的 LanRoom（不含 token、连接、定时器等内部信息） */
  function publicRoom(room) {
    const hasGame = !!room.game; // 已开过局：空座位由人机代打
    const seats = [];
    const players = [];
    for (let s = 0; s < 4; s++) {
      const pid = room.seats[s];
      const p = pid ? room.players.get(pid) : null;
      if (p) {
        seats.push({ seat: s, kind: 'human', name: p.name, playerId: p.playerId, ready: p.ready });
        players.push(publicPlayer(p));
      } else if (hasGame) {
        const name = aiName(s);
        seats.push({ seat: s, kind: 'ai', name, playerId: null, ready: true });
        players.push({ playerId: 'ai-' + s, name, seat: s, ready: true, connected: true, isAI: true });
      } else {
        seats.push({ seat: s, kind: 'empty', name: '', playerId: null, ready: false });
      }
    }
    return {
      roomId: room.roomId,
      hostId: room.hostId,
      status: room.status,
      minFan: room.minFan,
      hands: room.hands,
      aiDelayMs: room.aiDelayMs,
      dealer: room.dealer,
      roundWind: room.roundWind,
      handIndex: room.handIndex,
      totals: room.totals.slice(),
      players,
      seats,
      createdAt: room.createdAt,
    };
  }

  /* ----- 房间与玩家基础操作 ----- */

  function requireRoom(roomId) {
    const id = String(roomId || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(id)) throw new LanError(LAN_ERRORS.ROOM_NOT_FOUND);
    const room = rooms.get(id);
    if (!room) throw new LanError(LAN_ERRORS.ROOM_NOT_FOUND);
    return room;
  }

  function addPlayerToRoom(room, name, seat) {
    const playerId = 'p' + hexId(6);
    const token = hexId(24);
    const player = { playerId, name, seat, ready: false, connected: false, isAI: false };
    room.players.set(playerId, player);
    room.seats[seat] = playerId;
    room.tokens.set(token, playerId);
    return { player, token };
  }

  function authenticate(room, token) {
    if (typeof token !== 'string' || !token) throw new LanError(LAN_ERRORS.BAD_TOKEN);
    const playerId = room.tokens.get(token);
    if (!playerId) throw new LanError(LAN_ERRORS.BAD_TOKEN);
    const player = room.players.get(playerId);
    if (!player) throw new LanError(LAN_ERRORS.BAD_TOKEN);
    return player;
  }

  /* ----- SSE 发送与广播 ----- */

  function sendFrame(conn, event, payload) {
    try {
      if (conn.res.writableEnded || conn.res.destroyed) return;
      conn.res.write(formatSseFrame(event, payload));
    } catch (e) {
      // 写入失败时忽略，连接回收由 close 事件负责
    }
  }

  function broadcastRoom(room) {
    const payload = { room: publicRoom(room) };
    for (const set of room.conns.values()) {
      for (const conn of set) sendFrame(conn, LAN_EVENTS.ROOM, payload);
    }
  }

  function broadcastState(room, rawEvents, log) {
    const game = room.game;
    if (!game) return;
    for (const p of room.players.values()) {
      const set = room.conns.get(p.playerId);
      if (!set || set.size === 0) continue;
      const payload = {
        view: game.getView(p.seat),
        events: filterEventsFor(rawEvents, p.seat),
        actions: game.getLegalActions(p.seat),
      };
      if (log) payload.log = log;
      for (const conn of set) sendFrame(conn, LAN_EVENTS.STATE, payload);
    }
  }

  function closePlayerConns(room, playerId) {
    const set = room.conns.get(playerId);
    if (!set) return;
    room.conns.delete(playerId);
    for (const conn of set) {
      if (conn.timer) { clearInterval(conn.timer); conn.timer = null; }
      try { conn.res.end(); } catch (e) { /* 忽略 */ }
    }
  }

  /* ----- 人机托管 ----- */

  function clearAITimers(room) {
    for (const timer of room.aiTimers.values()) clearTimeout(timer);
    room.aiTimers.clear();
  }

  // 空座位或已离线（connected=false）的真人座位，在开局后都由服务器人机接管
  function isAIDriven(room, seat) {
    const pid = room.seats[seat];
    const p = pid ? room.players.get(pid) : null;
    if (!p) return true;
    return !p.connected;
  }

  function fallbackAction(legal) {
    if (!Array.isArray(legal) || legal.length === 0) return null;
    return legal.find((a) => a.type === 'pass') || legal.find((a) => a.type === 'discard') || legal[0];
  }

  /** 重新计算当前需要人机行动的座位，并以 setTimeout 延迟（不阻塞事件循环） */
  function scheduleAI(room) {
    clearAITimers(room);
    if (rooms.get(room.roomId) !== room) return;
    if (room.status !== LAN_STATUS.PLAYING || !room.game) return;
    const game = room.game;
    if (game.phase === PHASES.ENDED) return;
    const seats = [];
    if (game.phase === PHASES.TURN) {
      if (Number.isInteger(game.turnSeat) && isAIDriven(room, game.turnSeat)) seats.push(game.turnSeat);
    } else if (game.phase === PHASES.CLAIM) {
      for (const s of game.getPendingSeats()) if (isAIDriven(room, s)) seats.push(s);
    }
    const delay = Math.max(0, Number(room.aiDelayMs) || 0);
    for (const seat of seats) {
      if (game.getLegalActions(seat).length === 0) continue;
      const timer = setTimeout(() => { runAISeat(room.roomId, seat, game); }, delay);
      if (typeof timer.unref === 'function') timer.unref();
      room.aiTimers.set(seat, timer);
    }
  }

  function runAISeat(roomId, seat, expectedGame) {
    const room = rooms.get(roomId);
    if (!room || room.game !== expectedGame) return;
    room.aiTimers.delete(seat);
    if (room.status !== LAN_STATUS.PLAYING || !room.game) return;
    const game = room.game;
    if (game.phase === PHASES.ENDED) return;
    if (!isAIDriven(room, seat)) return; // 玩家已重连
    const needs = (game.phase === PHASES.TURN && game.turnSeat === seat)
      || (game.phase === PHASES.CLAIM && game.getPendingSeats().includes(seat));
    if (!needs) return;
    const legal = game.getLegalActions(seat);
    if (legal.length === 0) return;
    let action = null;
    try {
      const res = chooseAction(game.getView(seat), legal, { seat });
      action = res && res.action;
    } catch (e) {
      action = null;
    }
    let raw;
    try {
      raw = game.act(seat, action || fallbackAction(legal));
    } catch (e) {
      const fb = fallbackAction(game.getLegalActions(seat));
      if (!fb) return;
      try { raw = game.act(seat, fb); } catch (e2) { return; }
    }
    afterAction(room, seat, raw);
  }

  /* ----- 对局流程 ----- */

  function startHand(room) {
    clearAITimers(room);
    const seats = [];
    for (let s = 0; s < 4; s++) {
      const pid = room.seats[s];
      const p = pid ? room.players.get(pid) : null;
      seats.push(p ? { name: p.name, isHuman: true } : { name: aiName(s), isHuman: false });
    }
    const game = createGame({
      seed: randomSeed(),
      dealer: room.dealer,
      roundWind: room.roundWind,
      minFan: room.minFan,
      seats,
    });
    room.game = game;
    room.status = LAN_STATUS.PLAYING;
    return game.getEvents();
  }

  /** 一次动作执行后的统一收尾：结算房间、按视角广播状态、继续调度人机 */
  function afterAction(room, seat, rawEvents) {
    const game = room.game;
    if (game.phase === PHASES.ENDED) {
      const result = game.result;
      const scores = result && Array.isArray(result.scores) ? result.scores : [0, 0, 0, 0];
      for (let s = 0; s < 4; s++) room.totals[s] += Number(scores[s]) || 0;
      room.handIndex += 1;
      room.status = LAN_STATUS.ENDED;
      const log = game.getLog();
      broadcastRoom(room);
      broadcastState(room, rawEvents, log);
    } else {
      broadcastState(room, rawEvents, null);
    }
    scheduleAI(room);
  }

  function destroyRoom(room) {
    clearAITimers(room);
    for (const set of room.conns.values()) {
      for (const conn of set) {
        if (conn.timer) { clearInterval(conn.timer); conn.timer = null; }
        try { conn.res.end(); } catch (e) { /* 忽略 */ }
      }
    }
    room.conns.clear();
    rooms.delete(room.roomId);
  }

  /* ----- 对外操作（HTTP 接口直接调用） ----- */

  function listRooms() {
    const list = Array.from(rooms.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(publicRoom);
    return { rooms: list };
  }

  function createRoom(body) {
    const b = body && typeof body === 'object' ? body : {};
    const name = normalizeName(b.name);
    const minFan = parseMinFan(b.minFan);
    const hands = parseHands(b.hands);
    const aiDelayMs = parseAiDelay(b.aiDelayMs);
    let roomId;
    do { roomId = roomCode(); } while (rooms.has(roomId));
    const room = {
      roomId,
      hostId: '',
      status: LAN_STATUS.WAITING,
      minFan,
      hands,
      aiDelayMs,
      dealer: 0,
      roundWind: 0,
      handIndex: 0,
      totals: [0, 0, 0, 0],
      createdAt: Date.now(),
      players: new Map(),          // playerId -> player
      seats: [null, null, null, null], // seat -> playerId | null
      tokens: new Map(),           // token -> playerId
      game: null,
      conns: new Map(),            // playerId -> Set<conn>
      aiTimers: new Map(),         // seat -> timeout
    };
    const { player, token } = addPlayerToRoom(room, name, 0);
    room.hostId = player.playerId;
    rooms.set(roomId, room);
    return { roomId, playerId: player.playerId, token, room: publicRoom(room) };
  }

  function joinRoom(roomId, body) {
    const room = requireRoom(roomId);
    const b = body && typeof body === 'object' ? body : {};
    const name = normalizeName(b.name);
    if (room.status !== LAN_STATUS.WAITING) throw new LanError(LAN_ERRORS.ROOM_STARTED);
    if (room.players.size >= LAN_MAX_PLAYERS) throw new LanError(LAN_ERRORS.ROOM_FULL);
    const seat = room.seats.indexOf(null);
    if (seat < 0) throw new LanError(LAN_ERRORS.ROOM_FULL);
    const { player, token } = addPlayerToRoom(room, name, seat);
    broadcastRoom(room);
    return { roomId: room.roomId, playerId: player.playerId, token, room: publicRoom(room) };
  }

  function getRoom(roomId, token) {
    const room = requireRoom(roomId);
    authenticate(room, token);
    return { room: publicRoom(room) };
  }

  function setReady(roomId, token, ready) {
    const room = requireRoom(roomId);
    const player = authenticate(room, token);
    if (typeof ready !== 'boolean') throw new LanError(LAN_ERRORS.BAD_REQUEST);
    if (room.status !== LAN_STATUS.WAITING) throw new LanError(LAN_ERRORS.ROOM_STARTED);
    player.ready = ready;
    broadcastRoom(room);
    return { room: publicRoom(room) };
  }

  function start(roomId, token) {
    const room = requireRoom(roomId);
    const player = authenticate(room, token);
    if (player.playerId !== room.hostId) throw new LanError(LAN_ERRORS.NOT_HOST);
    if (room.status !== LAN_STATUS.WAITING) throw new LanError(LAN_ERRORS.ROOM_STARTED);
    for (const p of room.players.values()) {
      if (!p.ready) throw new LanError(LAN_ERRORS.NOT_READY);
    }
    const initEvents = startHand(room);
    broadcastRoom(room);
    broadcastState(room, initEvents, null);
    scheduleAI(room);
    return { room: publicRoom(room) };
  }

  function next(roomId, token) {
    const room = requireRoom(roomId);
    const player = authenticate(room, token);
    if (player.playerId !== room.hostId) throw new LanError(LAN_ERRORS.NOT_HOST);
    if (room.status !== LAN_STATUS.ENDED || !room.game) throw new LanError(LAN_ERRORS.ROOM_STARTED);
    room.dealer = computeNextDealer(room.dealer, room.game.result);
    const initEvents = startHand(room);
    broadcastRoom(room);
    broadcastState(room, initEvents, null);
    scheduleAI(room);
    return { room: publicRoom(room) };
  }

  function act(roomId, token, action) {
    const room = requireRoom(roomId);
    const player = authenticate(room, token);
    if (!action || typeof action !== 'object' || Array.isArray(action)) throw new LanError(LAN_ERRORS.BAD_REQUEST);
    const game = room.game;
    if (room.status !== LAN_STATUS.PLAYING || !game || game.phase === PHASES.ENDED) {
      throw new LanError(LAN_ERRORS.ILLEGAL_ACTION);
    }
    // 座位只按 token 判定的玩家来，客户端自称的座位一律不作数
    const seat = player.seat;
    const legal = game.getLegalActions(seat);
    if (legal.length === 0) throw new LanError(LAN_ERRORS.NOT_YOUR_TURN);
    let raw;
    try {
      raw = game.act(seat, action);
    } catch (e) {
      throw new LanError(LAN_ERRORS.ILLEGAL_ACTION);
    }
    afterAction(room, seat, raw);
    // actions：该玩家此刻的合法动作（客户端必须以此为准）
    return { view: game.getView(seat), events: filterEventsFor(raw, seat), actions: game.getLegalActions(seat) };
  }

  function leave(roomId, token) {
    const room = requireRoom(roomId);
    const player = authenticate(room, token);
    const seat = player.seat;
    room.players.delete(player.playerId);
    room.tokens.delete(token);
    room.seats[seat] = null;
    closePlayerConns(room, player.playerId);
    if (room.players.size === 0) {
      destroyRoom(room);
      return { ok: true };
    }
    if (room.hostId === player.playerId) {
      // 房主转移给座位顺序上的下一位真人
      for (let d = 1; d < 4; d++) {
        const s = (seat + d) % 4;
        const pid = room.seats[s];
        if (pid && room.players.has(pid)) { room.hostId = pid; break; }
      }
    }
    if (room.status === LAN_STATUS.PLAYING) scheduleAI(room);
    broadcastRoom(room);
    return { ok: true };
  }

  function connectStream(roomId, token, req, res) {
    const room = requireRoom(roomId);
    const player = authenticate(room, token);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    const conn = { res, timer: null, playerId: player.playerId };
    let set = room.conns.get(player.playerId);
    if (!set) { set = new Set(); room.conns.set(player.playerId, set); }
    set.add(conn);
    const wasConnected = player.connected;
    player.connected = true;

    // 第一帧：hello { room, you }
    sendFrame(conn, LAN_EVENTS.HELLO, {
      room: publicRoom(room),
      you: { playerId: player.playerId, seat: player.seat, name: player.name },
    });
    if (!wasConnected) broadcastRoom(room);
    if (room.game) {
      // 补发当前快照（事件为空）；一局结束时附带 log 供存复盘；始终附带本人此刻的合法动作
      const payload = {
        view: room.game.getView(player.seat),
        events: [],
        actions: room.game.getLegalActions(player.seat),
      };
      if (room.status === LAN_STATUS.ENDED) payload.log = room.game.getLog();
      sendFrame(conn, LAN_EVENTS.STATE, payload);
    }

    // 每 15 秒一行 :keepalive 注释保活
    conn.timer = setInterval(() => {
      try {
        if (conn.res.writableEnded || conn.res.destroyed) return;
        conn.res.write(':keepalive\n\n');
      } catch (e) {
        // 由 close 事件回收连接
      }
    }, SSE_KEEPALIVE_MS);
    if (typeof conn.timer.unref === 'function') conn.timer.unref();

    scheduleAI(room);

    let closed = false;
    const onClose = () => {
      if (closed) return;
      closed = true;
      if (conn.timer) { clearInterval(conn.timer); conn.timer = null; }
      const cur = room.conns.get(player.playerId);
      if (cur) {
        cur.delete(conn);
        if (cur.size === 0) room.conns.delete(player.playerId);
      }
      if (rooms.get(room.roomId) !== room) return; // 房间已销毁
      if (room.conns.has(player.playerId)) return; // 同一玩家还有别的连接
      const p = room.players.get(player.playerId);
      if (p && p.connected) {
        p.connected = false;
        broadcastRoom(room);
        scheduleAI(room); // 其座位由服务器人机接管，牌局继续
      }
    };
    req.on('close', onClose);
    res.on('close', onClose);
    res.on('error', () => { /* 忽略 */ });
  }

  function closeAll() {
    for (const room of Array.from(rooms.values())) destroyRoom(room);
  }

  return {
    listRooms, createRoom, joinRoom, getRoom, setReady, start, next, act, leave, connectStream, closeAll,
  };
}
