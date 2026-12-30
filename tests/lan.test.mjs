// 局域网联机（LAN）测试：房间流程、动作校验、视角隔离、SSE 帧格式、事件过滤、人机接管、局末与离开
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createLanServer } from '../server.mjs';
import { createGame } from '../src/core/engine.js';
import { chooseAction } from '../src/core/ai.js';
import {
  LAN_PROTOCOL_VERSION, LAN_EVENTS, LAN_TOKEN_HEADER, LAN_ERRORS, LAN_ERROR_MESSAGES, LAN_ROUTES, EVENTS,
  kindOfId, idOfKind, KINDS,
} from '../shared/contract.js';
import { filterEventsFor, computeNextDealer, formatSseFrame, SSE_KEEPALIVE_MS } from '../server/lan/rooms.mjs';

/* ---------- 测试工具 ---------- */

function sleep(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function startApp() {
  const app = createLanServer({ host: '127.0.0.1', port: 0 });
  await app.start();
  return { app, base: 'http://127.0.0.1:' + app.port };
}

function httpRequest(base, method, path, { token, body, raw, headers } = {}) {
  const u = new URL(path, base);
  return new Promise((resolve, reject) => {
    const h = { ...(headers || {}) };
    if (token) h[LAN_TOKEN_HEADER] = token;
    let payload = null;
    if (raw !== undefined) {
      payload = Buffer.from(String(raw), 'utf8');
      h['Content-Type'] = h['Content-Type'] || 'application/json';
      h['Content-Length'] = payload.length;
    } else if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      h['Content-Type'] = 'application/json';
      h['Content-Length'] = payload.length;
    }
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: h, agent: false,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function parseSseBlock(block) {
  let event = 'message';
  const dataLines = [];
  for (const rawLine of block.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!line || line.startsWith(':')) continue;
    const idx = line.indexOf(':');
    const field = idx < 0 ? line : line.slice(0, idx);
    let value = idx < 0 ? '' : line.slice(idx + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') dataLines.push(value);
  }
  if (!dataLines.length) return null;
  const text = dataLines.join('\n');
  let data = text;
  try { data = JSON.parse(text); } catch (e) { data = text; }
  return { event, data };
}

function openStream(base, path, { token, headers } = {}) {
  const u = new URL(path, base);
  return new Promise((resolve, reject) => {
    const h = { Accept: 'text/event-stream', ...(headers || {}) };
    if (token) h[LAN_TOKEN_HEADER] = token;
    const req = http.get({
      hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: h, agent: false,
    }, (res) => {
      const stream = { status: res.statusCode, headers: res.headers, frames: [], raw: '', ended: false, text: '', res, req };
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (res.statusCode !== 200) { stream.text += chunk; return; }
        stream.raw += chunk;
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const frame = parseSseBlock(block);
          if (frame) stream.frames.push(frame);
        }
      });
      res.on('end', () => {
        stream.ended = true;
        resolve(stream);
      });
      res.on('error', () => { stream.ended = true; });
      if (res.statusCode !== 200) return; // 等 end 收集错误响应体
      resolve(stream);
    });
    req.on('error', (err) => {
      if (!req.destroyed) reject(err);
    });
  });
}

function closeStream(stream) {
  if (!stream) return;
  try { stream.req.destroy(); } catch (e) { /* 忽略 */ }
  try { stream.res.destroy(); } catch (e) { /* 忽略 */ }
}

async function waitFrame(stream, predicate, timeoutMs = 4000, from = 0, label = '') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (let i = from; i < stream.frames.length; i++) {
      if (predicate(stream.frames[i], i)) return stream.frames[i];
    }
    await sleep(10);
  }
  const seen = stream.frames.map((f) => f.event).join(', ');
  throw new Error('等待 SSE 帧超时' + (label ? '（' + label + '）' : '') + '；已收到帧：' + seen);
}

function lastStateFrame(stream) {
  for (let i = stream.frames.length - 1; i >= 0; i--) {
    if (stream.frames[i].event === 'state') return stream.frames[i];
  }
  return null;
}

async function createRoom(base, hostName, opts = {}) {
  const res = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, { body: { name: hostName, aiDelayMs: 60000, ...opts } });
  assert.equal(res.status, 200, '创建房间应成功：' + res.text);
  return res.json;
}

async function joinRoom(base, roomId, name) {
  const res = await httpRequest(base, 'POST', LAN_ROUTES.JOIN(roomId), { body: { name } });
  assert.equal(res.status, 200, '加入房间应成功：' + res.text);
  return res.json;
}

/** 以人类座位自动打完一局：轮到自己就打出最后一张手牌，需要响应就过 */
async function playHandAsHuman(base, roomId, token, stream, seat, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastKey = '';
  while (Date.now() < deadline) {
    const frame = lastStateFrame(stream);
    if (frame) {
      const view = frame.data.view;
      if (view.phase === 'ended') return frame;
      let action = null;
      const myTurn = view.phase === 'turn' && view.turnSeat === seat;
      const myPending = view.phase === 'claim' && Array.isArray(view.pending) && view.pending.some((p) => p.seat === seat);
      if (myTurn) {
        const hand = view.seats[seat].hand;
        if (Array.isArray(hand) && hand.length) action = { type: 'discard', tileId: hand[hand.length - 1] };
      } else if (myPending) {
        action = { type: 'pass' };
      }
      if (action) {
        const key = view.step + ':' + view.phase + ':' + view.turnSeat;
        if (key !== lastKey) {
          lastKey = key;
          const res = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), { token, body: { action } });
          if (res.status !== 200 && res.json && res.json.error
            && (res.json.error.code === LAN_ERRORS.NOT_YOUR_TURN || res.json.error.code === LAN_ERRORS.ILLEGAL_ACTION)) {
            lastKey = ''; // 局面已经变化，等下一帧再试
          } else if (res.status !== 200) {
            throw new Error('自动对局动作失败：' + res.status + ' ' + res.text);
          }
        }
      }
    }
    await sleep(5);
  }
  throw new Error('自动对局超时，未等到本局结束');
}

/* ---------- 1. info / 创建 / 加入 / 准备 / 开局 / 错误码 ---------- */

test('LAN：info、创建房间、加入、准备、开局与错误码', async () => {
  const { app, base } = await startApp();
  try {
    const info = await httpRequest(base, 'GET', LAN_ROUTES.INFO);
    assert.equal(info.status, 200);
    assert.equal(info.json.version, LAN_PROTOCOL_VERSION);
    assert.equal(info.json.host, '127.0.0.1');
    assert.equal(info.json.port, app.port);
    assert.ok(Array.isArray(info.json.addresses));
    assert.ok(info.json.addresses.every((a) => typeof a === 'string' && a.endsWith(':' + app.port)));
    const infoPost = await httpRequest(base, 'POST', LAN_ROUTES.INFO);
    assert.equal(infoPost.status, 405);

    // 创建房间：缺昵称 / 非法参数 / 畸形 JSON
    const noName = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, { body: { name: '   ' } });
    assert.equal(noName.status, 400);
    assert.equal(noName.json.error.code, LAN_ERRORS.NAME_REQUIRED);
    assert.equal(noName.json.error.message, LAN_ERROR_MESSAGES.name_required);
    const badHands = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, { body: { name: 'A', hands: 2 } });
    assert.equal(badHands.status, 400);
    assert.equal(badHands.json.error.code, LAN_ERRORS.BAD_REQUEST);
    assert.equal(badHands.json.error.message, LAN_ERROR_MESSAGES.bad_request);
    const badFan = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, { body: { name: 'A', minFan: -1 } });
    assert.equal(badFan.status, 400);
    const badDelay = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, { body: { name: 'A', aiDelayMs: 'fast' } });
    assert.equal(badDelay.status, 400);
    const badJson = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, { raw: '{not json' });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.error.code, LAN_ERRORS.BAD_REQUEST);
    const emptyBody = await httpRequest(base, 'POST', LAN_ROUTES.ROOMS, {});
    assert.equal(emptyBody.status, 400);
    assert.equal(emptyBody.json.error.code, LAN_ERRORS.NAME_REQUIRED);

    // 创建成功
    const created = await createRoom(base, '小明', { minFan: 8, hands: 4, aiDelayMs: 60000 });
    const roomId = created.roomId;
    assert.match(roomId, /^[A-Z0-9]{6}$/);
    assert.equal(typeof created.playerId, 'string');
    assert.equal(typeof created.token, 'string');
    const r0 = created.room;
    assert.equal(r0.roomId, roomId);
    assert.equal(r0.hostId, created.playerId);
    assert.equal(r0.status, 'waiting');
    assert.equal(r0.minFan, 8);
    assert.equal(r0.hands, 4);
    assert.equal(r0.aiDelayMs, 60000);
    assert.equal(r0.dealer, 0);
    assert.equal(r0.roundWind, 0);
    assert.equal(r0.handIndex, 0);
    assert.deepEqual(r0.totals, [0, 0, 0, 0]);
    assert.equal(r0.players.length, 1);
    assert.equal(r0.players[0].seat, 0);
    assert.equal(r0.players[0].connected, false);
    assert.equal(r0.players[0].isAI, false);
    assert.equal(r0.seats.length, 4);
    assert.equal(r0.seats[0].kind, 'human');
    assert.equal(r0.seats[0].playerId, created.playerId);
    assert.equal(r0.seats[1].kind, 'empty');
    assert.equal(r0.seats[1].playerId, null);
    assert.equal(typeof r0.createdAt, 'number');
    assert.ok(!('token' in r0.players[0]));
    assert.ok(!JSON.stringify(r0).includes(created.token), '房间公开信息不得泄露 token');

    // 房间列表（公开信息，无需 token）
    const list = await httpRequest(base, 'GET', LAN_ROUTES.ROOMS);
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.json.rooms));
    assert.ok(list.json.rooms.some((r) => r.roomId === roomId));
    assert.ok(!list.text.includes(created.token));

    // 加入：房号不存在 / 缺昵称 / 正常加入
    const noRoom = await httpRequest(base, 'POST', LAN_ROUTES.JOIN('ZZZZZZ'), { body: { name: 'B' } });
    assert.equal(noRoom.status, 404);
    assert.equal(noRoom.json.error.code, LAN_ERRORS.ROOM_NOT_FOUND);
    assert.equal(noRoom.json.error.message, LAN_ERROR_MESSAGES.room_not_found);
    const joinNoName = await httpRequest(base, 'POST', LAN_ROUTES.JOIN(roomId), { body: { name: '' } });
    assert.equal(joinNoName.status, 400);
    assert.equal(joinNoName.json.error.code, LAN_ERRORS.NAME_REQUIRED);
    const joined = await joinRoom(base, roomId, '小红');
    assert.equal(joined.roomId, roomId);
    assert.equal(joined.room.players.length, 2);
    assert.equal(joined.room.players[1].seat, 1);
    assert.equal(joined.room.seats[1].kind, 'human');
    assert.equal(joined.room.seats[1].playerId, joined.playerId);
    // 房号大小写不敏感
    const lower = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId.toLowerCase()), { token: created.token });
    assert.equal(lower.status, 200);
    assert.equal(lower.json.room.roomId, roomId);

    // token 校验
    const noToken = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId));
    assert.equal(noToken.status, 401);
    assert.equal(noToken.json.error.code, LAN_ERRORS.BAD_TOKEN);
    assert.equal(noToken.json.error.message, LAN_ERROR_MESSAGES.bad_token);
    const wrongToken = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: 'not-a-token' });
    assert.equal(wrongToken.status, 401);
    assert.equal(wrongToken.json.error.code, LAN_ERRORS.BAD_TOKEN);

    // 准备
    const readyNoToken = await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { body: { ready: true } });
    assert.equal(readyNoToken.status, 401);
    const readyBadBody = await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: created.token, body: { ready: 'yes' } });
    assert.equal(readyBadBody.status, 400);
    assert.equal(readyBadBody.json.error.code, LAN_ERRORS.BAD_REQUEST);
    const r1 = await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: created.token, body: { ready: true } });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.room.players[0].ready, true);
    assert.equal(r1.json.room.seats[0].ready, true);

    // 非房主不能开局；还有人没准备
    const notHost = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: joined.token });
    assert.equal(notHost.status, 403);
    assert.equal(notHost.json.error.code, LAN_ERRORS.NOT_HOST);
    assert.equal(notHost.json.error.message, LAN_ERROR_MESSAGES.not_host);
    const notReady = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: created.token });
    assert.equal(notReady.status, 409);
    assert.equal(notReady.json.error.code, LAN_ERRORS.NOT_READY);
    assert.equal(notReady.json.error.message, LAN_ERROR_MESSAGES.not_ready);

    // 第二人准备后开局
    const r2 = await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: joined.token, body: { ready: true } });
    assert.equal(r2.status, 200);
    const started = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: created.token });
    assert.equal(started.status, 200, started.text);
    const rs = started.json.room;
    assert.equal(rs.status, 'playing');
    assert.equal(rs.seats[0].kind, 'human');
    assert.equal(rs.seats[1].kind, 'human');
    assert.equal(rs.seats[2].kind, 'ai');
    assert.equal(rs.seats[2].name, '电脑3');
    assert.equal(rs.seats[2].playerId, null);
    assert.equal(rs.seats[2].ready, true);
    assert.equal(rs.seats[3].kind, 'ai');
    assert.equal(rs.players.length, 4);
    assert.ok(rs.players.some((p) => p.isAI && p.seat === 2 && p.playerId));
    assert.ok(rs.players.find((p) => p.seat === 0).playerId === created.playerId);
    const seatsOrder = rs.players.map((p) => p.seat);
    assert.deepEqual(seatsOrder, [0, 1, 2, 3]);

    // 开局后不能加入 / 不能准备 / 不能重复开局 / 不能提前 next
    const joinStarted = await httpRequest(base, 'POST', LAN_ROUTES.JOIN(roomId), { body: { name: '迟到' } });
    assert.equal(joinStarted.status, 409);
    assert.equal(joinStarted.json.error.code, LAN_ERRORS.ROOM_STARTED);
    assert.equal(joinStarted.json.error.message, LAN_ERROR_MESSAGES.room_started);
    const readyStarted = await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: created.token, body: { ready: false } });
    assert.equal(readyStarted.status, 409);
    assert.equal(readyStarted.json.error.code, LAN_ERRORS.ROOM_STARTED);
    const startAgain = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: created.token });
    assert.equal(startAgain.status, 409);
    assert.equal(startAgain.json.error.code, LAN_ERRORS.ROOM_STARTED);
    const nextTooEarly = await httpRequest(base, 'POST', LAN_ROUTES.NEXT(roomId), { token: created.token });
    assert.equal(nextTooEarly.status, 409);
    const nextNotHost = await httpRequest(base, 'POST', LAN_ROUTES.NEXT(roomId), { token: joined.token });
    assert.equal(nextNotHost.status, 403);
    assert.equal(nextNotHost.json.error.code, LAN_ERRORS.NOT_HOST);

    // 房间已满：最多 4 名真人，座位按最小空位分配
    const c2 = await createRoom(base, '甲');
    const ids = [c2];
    for (const n of ['乙', '丙', '丁']) ids.push(await joinRoom(base, c2.roomId, n));
    assert.deepEqual(ids.map((x) => x.room.players.find((p) => p.playerId === x.playerId).seat), [0, 1, 2, 3]);
    const full = await httpRequest(base, 'POST', LAN_ROUTES.JOIN(c2.roomId), { body: { name: '戊' } });
    assert.equal(full.status, 409);
    assert.equal(full.json.error.code, LAN_ERRORS.ROOM_FULL);
    assert.equal(full.json.error.message, LAN_ERROR_MESSAGES.room_full);
  } finally {
    await app.close();
  }
});

/* ---------- 2. SSE 帧格式与视角隔离 ---------- */

test('LAN：SSE 帧格式、hello/room/state 顺序与视角隔离', async () => {
  const { app, base } = await startApp();
  let streamA = null;
  let streamB = null;
  try {
    const a = await createRoom(base, '甲', { aiDelayMs: 60000 });
    const roomId = a.roomId;
    streamA = await openStream(base, LAN_ROUTES.STREAM(roomId) + '?token=' + encodeURIComponent(a.token));
    assert.equal(streamA.status, 200);
    assert.ok(streamA.headers['content-type'].startsWith('text/event-stream'));
    const helloA = await waitFrame(streamA, (f) => f.event === LAN_EVENTS.HELLO);
    assert.equal(streamA.frames[0].event, LAN_EVENTS.HELLO, 'hello 必须是连上后的第一帧');
    assert.deepEqual(helloA.data.you, { playerId: a.playerId, seat: 0, name: '甲' });
    assert.equal(helloA.data.room.roomId, roomId);
    assert.equal(helloA.data.room.status, 'waiting');
    // 原始帧格式：event: <name>\ndata: <JSON>\n\n
    assert.ok(streamA.raw.startsWith('event: hello\ndata: '), 'hello 帧应符合 event/data 格式');
    assert.ok(streamA.raw.includes('\n\n'));
    const lineEnd = streamA.raw.indexOf('\n');
    assert.equal(streamA.raw.slice(0, lineEnd), 'event: hello');
    assert.equal(streamA.raw.slice(lineEnd + 1, streamA.raw.indexOf('\n\n')).startsWith('data: {'), true);

    // 连接后标记在线并广播 room 帧
    const roomOnline = await waitFrame(streamA, (f) => f.event === LAN_EVENTS.ROOM && f.data.room.players[0].connected === true);
    assert.equal(roomOnline.data.room.seats[0].kind, 'human');
    assert.ok(streamA.raw.includes('event: room\ndata: '));

    // 第二人加入并连上 SSE
    const b = await joinRoom(base, roomId, '乙');
    await waitFrame(streamA, (f) => f.event === LAN_EVENTS.ROOM && f.data.room.players.length === 2);
    streamB = await openStream(base, LAN_ROUTES.STREAM(roomId) + '?token=' + encodeURIComponent(b.token));
    assert.equal(streamB.status, 200);
    const helloB = await waitFrame(streamB, (f) => f.event === LAN_EVENTS.HELLO);
    assert.equal(helloB.data.you.playerId, b.playerId);
    assert.equal(helloB.data.you.seat, 1);
    assert.equal(streamB.frames[0].event, LAN_EVENTS.HELLO);

    // 准备并开局
    await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: a.token, body: { ready: true } });
    await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: b.token, body: { ready: true } });
    const markA = streamA.frames.length;
    const markB = streamB.frames.length;
    const started = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: a.token });
    assert.equal(started.status, 200, started.text);

    const stateA = await waitFrame(streamA, (f) => f.event === LAN_EVENTS.STATE, 4000, markA);
    const stateB = await waitFrame(streamB, (f) => f.event === LAN_EVENTS.STATE, 4000, markB);
    assert.ok(streamA.raw.includes('event: state\ndata: '));
    assert.ok(streamA.raw.slice(streamA.raw.indexOf('event: state')).includes('\n\n'));

    const vA = stateA.data.view;
    const vB = stateB.data.view;
    assert.equal(vA.phase, 'turn');
    assert.equal(vA.dealer, 0);
    assert.equal(vA.turnSeat, 0);
    assert.equal(vA.minFan, 8);
    assert.equal(typeof vA.wallRemaining, 'number');
    assert.equal('wall' in vA, false, '视图不得包含牌墙');
    assert.equal(Array.isArray(vA.seats[0].hand), true);
    assert.equal(vA.seats[0].hand.length, 14);
    for (let s = 1; s < 4; s++) {
      assert.equal(vA.seats[s].hand, null, 'A 的视图不得包含座位 ' + s + ' 的手牌');
    }
    assert.equal(vA.seats[0].name, '甲');
    assert.equal(vA.seats[0].isHuman, true);
    assert.equal(vA.seats[1].name, '乙');
    assert.equal(vA.seats[1].isHuman, true);
    assert.equal(vA.seats[2].name, '电脑3');
    assert.equal(vA.seats[2].isHuman, false);
    assert.equal(vA.seats[3].name, '电脑4');

    assert.equal(Array.isArray(vB.seats[1].hand), true);
    assert.equal(vB.seats[1].hand.length, 13);
    for (const s of [0, 2, 3]) assert.equal(vB.seats[s].hand, null, 'B 的视图不得包含座位 ' + s + ' 的手牌');

    // actions：每位玩家只收到自己此刻的合法动作（按各自座位计算）
    assert.equal(Array.isArray(stateA.data.actions), true, 'state 帧必须带 actions 数组');
    assert.ok(stateA.data.actions.length > 0, '轮到 A 行动时 actions 应非空');
    assert.ok(stateA.data.actions.some((x) => x.type === 'discard'), 'A 是庄家，actions 至少应含一条 discard');
    for (const x of stateA.data.actions) assert.equal(typeof x.type, 'string');
    assert.deepEqual(stateB.data.actions, [], '不是 B 的回合，B 的 actions 应为空数组');

    // deal：开局 state 帧中必须存在 deal，且只发给本人：hands 长度为 4、按座位索引，
    // 只有自己座位是非 null 数组，其余座位均为 null（防泄露关键回归）
    const dealsA = stateA.data.events.filter((e) => e.type === EVENTS.DEAL);
    assert.equal(dealsA.length, 1, 'A 的开局 state 帧应含一条 deal 事件');
    assert.equal(Array.isArray(dealsA[0].hands), true, 'deal.hands 应为按座位索引的数组');
    assert.equal(dealsA[0].hands.length, 4, 'deal.hands 长度固定为 4');
    assert.equal(dealsA[0].hands.filter((h) => h !== null).length, 1, 'deal 只允许本人座位非 null');
    assert.equal(Array.isArray(dealsA[0].hands[0]), true);
    assert.equal(dealsA[0].hands[0].length, 14);
    for (const s of [1, 2, 3]) assert.equal(dealsA[0].hands[s], null, 'A 的 deal 在他人座位必须为 null');
    for (const id of dealsA[0].hands[0]) assert.ok(Number.isInteger(id) && id >= 0 && id <= 143, 'deal 本人手牌应为合法牌 id');
    const dealsB = stateB.data.events.filter((e) => e.type === EVENTS.DEAL);
    assert.equal(dealsB.length, 1, 'B 的开局 state 帧应含一条 deal 事件');
    assert.equal(Array.isArray(dealsB[0].hands), true, 'deal.hands 应为按座位索引的数组');
    assert.equal(dealsB[0].hands.length, 4, 'deal.hands 长度固定为 4');
    assert.equal(dealsB[0].hands.filter((h) => h !== null).length, 1, 'deal 只允许本人座位非 null');
    assert.equal(Array.isArray(dealsB[0].hands[1]), true);
    assert.equal(dealsB[0].hands[1].length, 13);
    for (const s of [0, 2, 3]) assert.equal(dealsB[0].hands[s], null, 'B 的 deal 在他人座位必须为 null');
    for (const id of dealsB[0].hands[1]) assert.ok(Number.isInteger(id) && id >= 0 && id <= 143, 'deal 本人手牌应为合法牌 id');
    assert.ok(stateA.data.events.some((e) => e.type === EVENTS.GAME_START));
    assert.equal(stateA.data.log, undefined, '未结束时 state 帧不带 log');

    // 交叉验证：A 的流里不出现 B 的手牌，B 的流里不出现 A 的手牌
    const bHandJson = JSON.stringify(vB.seats[1].hand);
    const aHandJson = JSON.stringify(vA.seats[0].hand);
    assert.ok(!JSON.stringify(stateA.data).includes(bHandJson), 'A 的状态帧不得包含 B 的手牌');
    assert.ok(!streamA.raw.includes(bHandJson), 'A 的 SSE 流不得包含 B 的手牌');
    assert.ok(!JSON.stringify(stateB.data).includes(aHandJson), 'B 的状态帧不得包含 A 的手牌');
    assert.ok(!streamB.raw.includes(aHandJson), 'B 的 SSE 流不得包含 A 的手牌');
    assert.ok(!JSON.stringify(dealsB[0]).includes(aHandJson));
  } finally {
    closeStream(streamA);
    closeStream(streamB);
    await app.close();
  }
});

/* ---------- 3. 动作校验、错误码与动作响应视角隔离 ---------- */

test('LAN：动作校验（座位按 token 判定）、错误码与动作响应视角', async () => {
  const { app, base } = await startApp();
  let streamA = null;
  let streamB = null;
  try {
    const a = await createRoom(base, '甲', { aiDelayMs: 60000 });
    const roomId = a.roomId;
    const b = await joinRoom(base, roomId, '乙');
    streamA = await openStream(base, LAN_ROUTES.STREAM(roomId), { token: a.token });
    streamB = await openStream(base, LAN_ROUTES.STREAM(roomId), { token: b.token });
    await waitFrame(streamA, (f) => f.event === LAN_EVENTS.HELLO);
    await waitFrame(streamB, (f) => f.event === LAN_EVENTS.HELLO);
    await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: a.token, body: { ready: true } });
    await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: b.token, body: { ready: true } });
    const markA = streamA.frames.length;
    const markB = streamB.frames.length;
    const started = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: a.token });
    assert.equal(started.status, 200, started.text);
    const stateA = await waitFrame(streamA, (f) => f.event === LAN_EVENTS.STATE, 4000, markA);
    const stateB = await waitFrame(streamB, (f) => f.event === LAN_EVENTS.STATE, 4000, markB);
    const vA = stateA.data.view;
    assert.equal(vA.phase, 'turn');
    assert.equal(vA.turnSeat, 0);
    const aHand = vA.seats[0].hand.slice();
    assert.equal(aHand.length, 14);
    const step0 = vA.step;
    // state 帧带本玩家此刻的合法动作
    assert.equal(Array.isArray(stateA.data.actions), true, 'state 帧必须带 actions 数组');
    const legalDiscard = stateA.data.actions.find((x) => x.type === 'discard');
    assert.ok(legalDiscard, '轮到 A 行动时 actions 至少应含一条 discard');
    assert.deepEqual(stateB.data.actions, [], '不是 B 的回合，actions 应为空数组');

    // 非本人回合：B 冒充座位 0 提交 → 仍按 B 的 token 判座，409 not_your_turn
    const notTurn = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: b.token, body: { seat: 0, action: { type: 'discard', tileId: aHand[0] } },
    });
    assert.equal(notTurn.status, 409);
    assert.equal(notTurn.json.error.code, LAN_ERRORS.NOT_YOUR_TURN);
    assert.equal(notTurn.json.error.message, LAN_ERROR_MESSAGES.not_your_turn);

    // 缺少 action / action 不是对象 → 400 bad_request
    const noAction = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), { token: a.token, body: {} });
    assert.equal(noAction.status, 400);
    assert.equal(noAction.json.error.code, LAN_ERRORS.BAD_REQUEST);
    const badAction = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), { token: a.token, body: { action: 'discard' } });
    assert.equal(badAction.status, 400);
    assert.equal(badAction.json.error.code, LAN_ERRORS.BAD_REQUEST);

    // 非法动作 → 400 illegal_action（文案来自契约）
    // 引擎按牌种校验动作：必须挑一个「牌种」都不在手牌里的 id，
    // 否则同种牌的不同 id 会被正常受理，这条断言就会偶发失败
    const handKinds = new Set(aHand.map((id) => kindOfId(id)));
    const ghostKind = KINDS.find((kind) => !handKinds.has(kind));
    const ghost = idOfKind(ghostKind);
    const illegal1 = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: a.token, body: { action: { type: 'discard', tileId: ghost } },
    });
    assert.equal(illegal1.status, 400);
    assert.equal(illegal1.json.error.code, LAN_ERRORS.ILLEGAL_ACTION);
    assert.equal(illegal1.json.error.message, LAN_ERROR_MESSAGES.illegal_action);
    const illegal2 = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: a.token, body: { action: { type: 'fly', tileId: aHand[0] } },
    });
    assert.equal(illegal2.status, 400);
    assert.equal(illegal2.json.error.code, LAN_ERRORS.ILLEGAL_ACTION);
    const illegal3 = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: a.token, body: { action: { type: 'pass' } },
    });
    assert.equal(illegal3.status, 400, 'turn 阶段没有 pass');
    assert.equal(illegal3.json.error.code, LAN_ERRORS.ILLEGAL_ACTION);

    // 无效 token → 401
    const noAuth = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: 'bad-token', body: { action: { type: 'discard', tileId: aHand[0] } },
    });
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.json.error.code, LAN_ERRORS.BAD_TOKEN);

    // 合法动作：直接采用服务器下发的 actions 里的 discard；body 里自称 seat=3 不作数
    const tileId = legalDiscard.tileId;
    assert.ok(aHand.includes(tileId));
    const markA2 = streamA.frames.length;
    const markB2 = streamB.frames.length;
    const ok = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: a.token, body: { seat: 3, action: { type: 'discard', tileId } },
    });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(Array.isArray(ok.json.events), true);
    assert.equal(Array.isArray(ok.json.actions), true, 'action 响应必须带 actions 数组');
    assert.deepEqual(ok.json.actions, [], 'A 已打出牌，此刻没有合法动作');
    assert.equal(ok.json.view.step, step0 + 1);
    assert.equal(ok.json.view.seats[0].hand.includes(tileId), false);
    for (let s = 1; s < 4; s++) assert.equal(ok.json.view.seats[s].hand, null, '动作响应只给本人视角');
    const discEv = ok.json.events.find((e) => e.type === EVENTS.DISCARD);
    assert.ok(discEv);
    assert.equal(discEv.seat, 0, '座位必须由服务器按 token 判定');
    assert.equal(discEv.tileId, tileId);
    for (const ev of ok.json.events) {
      assert.notEqual(ev.type, EVENTS.DEAL, '动作事件不含 deal');
      if (ev.type === EVENTS.DRAW && ev.seat !== 0) assert.equal('tileId' in ev, false);
      if (ev.type === EVENTS.FLOWER && ev.seat !== 0) {
        assert.equal('tileId' in ev, false);
        assert.equal('replacementId' in ev, false);
      }
    }
    // 已不是 A 的行动方：再次提交 → 409 not_your_turn
    const again = await httpRequest(base, 'POST', LAN_ROUTES.ACTION(roomId), {
      token: a.token, body: { action: { type: 'discard', tileId: aHand[1] } },
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.error.code, LAN_ERRORS.NOT_YOUR_TURN);

    // B 通过 SSE 收到本次变化的 state 帧，且按 B 视角过滤
    const stateB2 = await waitFrame(streamB, (f) => f.event === LAN_EVENTS.STATE && f.data.view.step === step0 + 1, 4000, markB2);
    const vB2 = stateB2.data.view;
    assert.equal(vB2.seats[0].hand, null, 'B 的视图不得包含 A 的手牌');
    assert.equal(Array.isArray(vB2.seats[1].hand), true);
    // state 帧的 actions 按 B 自己的座位计算：该 B 行动时非空，否则为空数组
    assert.equal(Array.isArray(stateB2.data.actions), true, 'state 帧必须带 actions 数组');
    const bShouldAct = (vB2.phase === 'turn' && vB2.turnSeat === 1)
      || (vB2.phase === 'claim' && Array.isArray(vB2.pending) && vB2.pending.some((p) => p.seat === 1));
    if (bShouldAct) {
      assert.ok(stateB2.data.actions.length > 0, '轮到 B 行动时 actions 应非空');
      if (vB2.phase === 'turn') assert.ok(stateB2.data.actions.some((x) => x.type === 'discard'));
      if (vB2.phase === 'claim') assert.ok(stateB2.data.actions.some((x) => x.type === 'pass'));
    } else {
      assert.deepEqual(stateB2.data.actions, [], '不该 B 行动时 actions 应为空数组');
    }
    const evB = stateB2.data.events;
    const discB = evB.find((e) => e.type === EVENTS.DISCARD);
    assert.ok(discB);
    assert.equal(discB.seat, 0);
    assert.equal(discB.tileId, tileId);
    for (const ev of evB) {
      assert.notEqual(ev.type, EVENTS.DEAL);
      if (ev.type === EVENTS.DRAW) {
        if (ev.seat === 1) assert.equal(Number.isInteger(ev.tileId), true, 'B 自己的摸牌事件应带 tileId');
        else assert.equal('tileId' in ev, false, '他人摸牌事件不得带 tileId');
      }
      if (ev.type === EVENTS.FLOWER) {
        if (ev.seat === 1) assert.equal(Number.isInteger(ev.tileId), true);
        else {
          assert.equal('tileId' in ev, false);
          assert.equal('replacementId' in ev, false);
        }
      }
    }
    // B 的流里不出现 A 的完整手牌（前后都不出现）
    const aHandAfter = ok.json.view.seats[0].hand;
    assert.ok(!streamB.raw.includes(JSON.stringify(aHand)), 'B 的 SSE 流不得包含 A 的起手牌');
    assert.ok(!streamB.raw.includes(JSON.stringify(aHandAfter)), 'B 的 SSE 流不得包含 A 的当前手牌');
    // A 也收到这次变化的 state 帧
    await waitFrame(streamA, (f) => f.event === LAN_EVENTS.STATE && f.data.view.step === step0 + 1, 4000, markA2);
  } finally {
    closeStream(streamA);
    closeStream(streamB);
    await app.close();
  }
});

/* ---------- 4. 事件过滤规则 / 庄家轮转 / 帧格式（纯函数） ---------- */

test('LAN：事件过滤规则、庄家轮转与帧格式（纯函数）', () => {
  const h0 = [1, 2, 3];
  const h1 = [10, 11, 12];
  const h2 = [20, 21, 22];
  const h3 = [30, 31, 32];
  const raw = [
    { type: EVENTS.GAME_START, options: { seed: 1 }, dealer: 1, roundWind: 0, seatWinds: [3, 0, 1, 2] },
    { type: EVENTS.DEAL, hands: [h0, h1, h2, h3] },
    { type: EVENTS.FLOWER, seat: 1, tileId: 140, replacementId: 55 },
    { type: EVENTS.FLOWER, seat: 2, tileId: 141, replacementId: 56 },
    { type: EVENTS.DRAW, seat: 1, tileId: 77, source: 'flower', wallRemaining: 100 },
    { type: EVENTS.DRAW, seat: 2, tileId: 78, source: 'wall', wallRemaining: 99 },
    { type: EVENTS.DISCARD, seat: 1, tileId: 10, wallRemaining: 99 },
    { type: EVENTS.CLAIM_OPEN, fromSeat: 1, tileId: 10, kind: 'discard', eligible: [2] },
    { type: EVENTS.CHI, seat: 2, fromSeat: 1, tileId: 10, meld: { type: 'chi', mode: 'chi', tiles: [10, 20, 21], fromSeat: 1, claimedId: 10 } },
    { type: EVENTS.PENG, seat: 2, fromSeat: 1, tileId: 10, meld: { type: 'peng', mode: 'peng', tiles: [10, 10, 10], fromSeat: 1, claimedId: 10 } },
    { type: EVENTS.GANG, seat: 2, fromSeat: -1, tileId: 22, mode: 'an', meld: { type: 'gang', mode: 'an', tiles: [22, 22, 22, 22], fromSeat: -1, claimedId: -1 } },
    { type: EVENTS.PASS, seat: 3 },
    { type: EVENTS.HU, seat: 3, fromSeat: 1, tileId: 10, selfDraw: false },
    { type: EVENTS.DRAW_GAME, reason: 'wall_empty' },
    { type: EVENTS.HAND_END, result: { type: 'draw', winners: [], payments: [], scores: [0, 0, 0, 0] } },
    { type: 'mystery', payload: { secret: 1 } },
  ];

  const f1 = filterEventsFor(raw, 1);
  assert.ok(!f1.some((e) => e.type === 'mystery'), '未知事件不得下发');
  assert.equal(f1.length, raw.length - 1);
  // deal：只给本人，hands 只含自己的手牌
  const deals1 = f1.filter((e) => e.type === EVENTS.DEAL);
  assert.equal(deals1.length, 1);
  assert.deepEqual(deals1[0], { type: EVENTS.DEAL, hands: [null, h1, null, null] });
  assert.equal(
    JSON.stringify(deals1[0]),
    JSON.stringify({ type: EVENTS.DEAL, hands: [null, h1, null, null] }),
    'deal 事件只含自己的手牌',
  );
  // draw：本人带 tileId，他人去掉 tileId
  const draws1 = f1.filter((e) => e.type === EVENTS.DRAW);
  assert.equal(draws1.length, 2);
  assert.deepEqual(draws1[0], { type: EVENTS.DRAW, seat: 1, tileId: 77, source: 'flower', wallRemaining: 100 });
  assert.deepEqual(draws1[1], { type: EVENTS.DRAW, seat: 2, source: 'wall', wallRemaining: 99 });
  assert.ok(!('tileId' in draws1[1]));
  // flower：本人带 tileId 与 replacementId，他人去掉两个字段
  const flowers1 = f1.filter((e) => e.type === EVENTS.FLOWER);
  assert.equal(flowers1.length, 2);
  assert.deepEqual(flowers1[0], { type: EVENTS.FLOWER, seat: 1, tileId: 140, replacementId: 55 });
  assert.deepEqual(flowers1[1], { type: EVENTS.FLOWER, seat: 2 });
  assert.ok(!('tileId' in flowers1[1]) && !('replacementId' in flowers1[1]));
  // 公开事件原样下发
  const pubTypes = [
    EVENTS.GAME_START, EVENTS.DISCARD, EVENTS.CLAIM_OPEN, EVENTS.CHI, EVENTS.PENG,
    EVENTS.GANG, EVENTS.PASS, EVENTS.HU, EVENTS.DRAW_GAME, EVENTS.HAND_END,
  ];
  for (const t of pubTypes) {
    const expected = raw.filter((e) => e.type === t);
    assert.ok(expected.length > 0);
    assert.deepEqual(f1.filter((e) => e.type === t), expected, t + ' 应原样下发');
  }
  // 其他座位视角
  const f2 = filterEventsFor(raw, 2);
  assert.deepEqual(f2.find((e) => e.type === EVENTS.DEAL).hands, [null, null, h2, null]);
  const f0 = filterEventsFor(raw, 0);
  const deal0 = f0.find((e) => e.type === EVENTS.DEAL);
  assert.deepEqual(deal0.hands, [h0, null, null, null]);
  assert.equal(
    JSON.stringify(deal0),
    JSON.stringify({ type: EVENTS.DEAL, hands: [h0, null, null, null] }),
    'deal 事件只含自己的手牌',
  );
  // 座位 -1 不接收 deal
  assert.equal(filterEventsFor(raw, -1).some((e) => e.type === EVENTS.DEAL), false);
  // 非数组与空值安全
  assert.deepEqual(filterEventsFor(null, 0), []);
  assert.deepEqual(filterEventsFor([null, 42, { nope: 1 }], 0), []);

  // 庄家轮转：庄家胡牌连庄，否则下家接庄
  assert.equal(computeNextDealer(0, { type: 'hu', winners: [{ seat: 0 }] }), 0);
  assert.equal(computeNextDealer(0, { type: 'hu', winners: [{ seat: 1 }] }), 1);
  assert.equal(computeNextDealer(3, { type: 'hu', winners: [{ seat: 0 }] }), 0);
  assert.equal(computeNextDealer(2, { type: 'hu', winners: [{ seat: 1 }, { seat: 2 }] }), 2, '一炮多响含庄家则连庄');
  assert.equal(computeNextDealer(2, { type: 'draw', winners: [] }), 3, '流局下家接庄');
  assert.equal(computeNextDealer(3, { type: 'draw', winners: [] }), 0);
  assert.equal(computeNextDealer(1, null), 2);

  // SSE 帧格式（四种事件名）与保活间隔
  for (const name of Object.values(LAN_EVENTS)) {
    assert.equal(formatSseFrame(name, { a: 1 }), 'event: ' + name + '\ndata: {"a":1}\n\n');
  }
  assert.equal(SSE_KEEPALIVE_MS, 15000);
});

/* ---------- 5. 真实对局事件过滤 ---------- */

test('LAN：真实引擎对局事件过滤后不泄露他座暗牌', () => {
  const seats = [
    { name: 'A', isHuman: false }, { name: 'B', isHuman: false },
    { name: 'C', isHuman: false }, { name: 'D', isHuman: false },
  ];
  const game = createGame({ seed: 2026, dealer: 0, roundWind: 0, minFan: 8, seats });
  // 开局时的初始事件（game_start / deal / flower / draw）由 createGame 直接产生，先并入收集
  const all = game.getEvents().slice();
  let guard = 0;
  while (game.phase !== 'ended' && guard < 4000) {
    if (game.phase === 'claim') {
      const pending = game.getPendingSeats();
      for (const s of pending) {
        if (game.phase !== 'claim' || !game.getPendingSeats().includes(s)) continue;
        const acts = game.getLegalActions(s);
        if (!acts.length) continue;
        const res = chooseAction(game.getView(s), acts, { seat: s });
        for (const e of game.act(s, res.action)) all.push(e);
      }
    } else {
      const s = game.turnSeat;
      const acts = game.getLegalActions(s);
      const res = chooseAction(game.getView(s), acts, { seat: s });
      for (const e of game.act(s, res.action)) all.push(e);
    }
    guard++;
  }
  assert.equal(game.phase, 'ended', '对局应能结束');
  assert.ok(all.some((e) => e.type === EVENTS.DRAW));
  assert.ok(all.some((e) => e.type === EVENTS.DISCARD));
  assert.ok(all.some((e) => e.type === EVENTS.DEAL));
  const allowed = new Set(Object.values(EVENTS));
  const dealCount = all.filter((e) => e.type === EVENTS.DEAL).length;
  for (let seat = 0; seat < 4; seat++) {
    const filtered = filterEventsFor(all, seat);
    assert.equal(filtered.filter((e) => e.type === EVENTS.DEAL).length, dealCount, '每位玩家只收到发给自己的 deal');
    for (const ev of filtered) {
      assert.ok(allowed.has(ev.type), '只允许契约内事件类型');
      if (ev.type === EVENTS.DEAL) {
        assert.equal(Array.isArray(ev.hands[seat]), true, 'deal 必须带自己的手牌');
        for (let s = 0; s < 4; s++) if (s !== seat) assert.equal(ev.hands[s], null, 'deal 不得带他人手牌');
      } else if (ev.type === EVENTS.DRAW) {
        if (ev.seat === seat) assert.equal(Number.isInteger(ev.tileId), true);
        else assert.equal('tileId' in ev, false, '他人摸牌事件不得带 tileId');
      } else if (ev.type === EVENTS.FLOWER) {
        if (ev.seat === seat) {
          assert.equal(Number.isInteger(ev.tileId), true);
          assert.equal(Number.isInteger(ev.replacementId), true);
        } else {
          assert.equal('tileId' in ev, false);
          assert.equal('replacementId' in ev, false);
        }
      }
    }
  }
});

/* ---------- 6. SSE 断开 → 人机接管 → 重连恢复 ---------- */

test('LAN：SSE 断开标记离线并由服务器人机接管，重连后恢复在线', async () => {
  const { app, base } = await startApp();
  let stream = null;
  try {
    const created = await createRoom(base, '房主', { aiDelayMs: 15 });
    const roomId = created.roomId;
    stream = await openStream(base, LAN_ROUTES.STREAM(roomId) + '?token=' + encodeURIComponent(created.token));
    assert.equal(stream.status, 200);
    await waitFrame(stream, (f) => f.event === LAN_EVENTS.HELLO && f.data.you.playerId === created.playerId);
    await waitFrame(stream, (f) => f.event === LAN_EVENTS.ROOM && f.data.room.players[0].connected === true);

    await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: created.token, body: { ready: true } });
    const started = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: created.token });
    assert.equal(started.status, 200, started.text);
    assert.equal(started.json.room.status, 'playing');
    await waitFrame(stream, (f) => f.event === LAN_EVENTS.STATE);

    // 断开 SSE
    closeStream(stream);
    stream = null;
    let offline = false;
    for (let i = 0; i < 150; i++) {
      const r = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: created.token });
      if (r.status === 200 && r.json.room.players[0].connected === false) { offline = true; break; }
      await sleep(10);
    }
    assert.ok(offline, 'SSE 断开后玩家应标记 connected=false');

    // 服务器人机接管并推进牌局
    await sleep(150);
    stream = await openStream(base, LAN_ROUTES.STREAM(roomId) + '?token=' + encodeURIComponent(created.token), {});
    assert.equal(stream.status, 200);
    const hello = await waitFrame(stream, (f) => f.event === LAN_EVENTS.HELLO);
    assert.equal(hello.data.you.playerId, created.playerId);
    const snap = await waitFrame(stream, (f) => f.event === LAN_EVENTS.STATE);
    assert.ok(snap.data.view.step >= 1, '断开期间服务器应已代打至少一步，实际 step=' + snap.data.view.step);
    assert.ok(Array.isArray(snap.data.events));
    assert.equal(Array.isArray(snap.data.actions), true, '重连快照 state 帧必须带 actions 数组');
    assert.equal(snap.data.view.seats[0].hand !== null, true, '重连快照仍是本人视角');
    for (let s = 1; s < 4; s++) assert.equal(snap.data.view.seats[s].hand, null);

    const r2 = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: created.token });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.room.players[0].connected, true);

    // 错误 token / 无 token 的 SSE 请求 → 401 JSON 错误
    const badStream = await openStream(base, LAN_ROUTES.STREAM(roomId) + '?token=wrong');
    assert.equal(badStream.status, 401);
    assert.equal(JSON.parse(badStream.text).error.code, LAN_ERRORS.BAD_TOKEN);
    const noTok = await openStream(base, LAN_ROUTES.STREAM(roomId));
    assert.equal(noTok.status, 401);
    assert.equal(JSON.parse(noTok.text).error.code, LAN_ERRORS.BAD_TOKEN);
  } finally {
    closeStream(stream);
    await app.close();
  }
});

/* ---------- 7. 一局结束、下一局与庄家轮转 ---------- */

test('LAN：一局结束（state 带 log、totals/handIndex 更新）与下一局庄家轮转', async () => {
  const { app, base } = await startApp();
  let stream = null;
  try {
    const created = await createRoom(base, '人类', { aiDelayMs: 1, minFan: 8, hands: 4 });
    const roomId = created.roomId;
    stream = await openStream(base, LAN_ROUTES.STREAM(roomId) + '?token=' + encodeURIComponent(created.token));
    await waitFrame(stream, (f) => f.event === LAN_EVENTS.HELLO);
    await httpRequest(base, 'POST', LAN_ROUTES.READY(roomId), { token: created.token, body: { ready: true } });
    const started = await httpRequest(base, 'POST', LAN_ROUTES.START(roomId), { token: created.token });
    assert.equal(started.status, 200, started.text);
    const dealer0 = started.json.room.dealer;
    assert.equal(dealer0, 0);

    const endFrame = await playHandAsHuman(base, roomId, created.token, stream, 0);
    const view = endFrame.data.view;
    assert.equal(view.phase, 'ended');
    assert.ok(view.result);
    assert.equal(view.result.scores.reduce((a, b) => a + b, 0), 0);
    assert.ok(endFrame.data.log, '一局结束时 state 帧应带 log');
    assert.deepEqual(endFrame.data.actions, [], '一局结束后 actions 应为空数组');
    assert.equal(endFrame.data.log.version, 1);
    assert.ok(Array.isArray(endFrame.data.log.actions));
    assert.equal(endFrame.data.log.actions.length, view.step);
    assert.ok(endFrame.data.log.result);
    assert.equal(endFrame.data.log.options.dealer, dealer0);
    assert.equal(view.minFan, 8);
    assert.equal(Array.isArray(view.seats[0].hand), true, '结束时自己的手牌仍可见');
    assert.equal(view.seats[1].hand, null, '结束时他人手牌仍不可见');

    await waitFrame(stream, (f) => f.event === LAN_EVENTS.ROOM && f.data.room.status === 'ended');
    const rEnd = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: created.token });
    assert.equal(rEnd.status, 200);
    const roomEnd = rEnd.json.room;
    assert.equal(roomEnd.status, 'ended');
    assert.equal(roomEnd.handIndex, 1);
    assert.deepEqual(roomEnd.totals, view.result.scores);
    assert.equal(roomEnd.dealer, dealer0);

    // 开下一局：庄家轮转
    const mark = stream.frames.length;
    const nextRes = await httpRequest(base, 'POST', LAN_ROUTES.NEXT(roomId), { token: created.token });
    assert.equal(nextRes.status, 200, nextRes.text);
    const roomNext = nextRes.json.room;
    assert.equal(roomNext.status, 'playing');
    assert.equal(roomNext.handIndex, 1);
    assert.equal(roomNext.dealer, computeNextDealer(dealer0, view.result));
    assert.deepEqual(roomNext.totals, view.result.scores);
    assert.equal(roomNext.seats[0].kind, 'human');
    assert.equal(roomNext.seats[1].kind, 'ai');

    // 新一局初始状态：step 0，不带 log
    const newState = await waitFrame(stream, (f) => f.event === LAN_EVENTS.STATE && f.data.view.step === 0, 4000, mark);
    assert.equal(newState.data.log, undefined, '未结束时 state 帧不带 log');
    assert.equal(newState.data.view.dealer, roomNext.dealer);
    assert.equal(newState.data.view.phase, 'turn');
    assert.equal(Array.isArray(newState.data.view.seats[0].hand), true);
    assert.equal(newState.data.view.seats[1].hand, null);
    assert.equal(newState.data.events.filter((e) => e.type === EVENTS.DEAL).length, 1);
    assert.equal(Array.isArray(newState.data.actions), true, '新一局 state 帧应带 actions 数组');
    const newDealerIsMe = newState.data.view.phase === 'turn' && newState.data.view.turnSeat === 0;
    assert.equal(newState.data.actions.length > 0, newDealerIsMe, 'actions 应与是否轮到本人行动一致');
    if (newDealerIsMe) assert.ok(newState.data.actions.some((x) => x.type === 'discard'));
    // 新一局由服务器继续推进（新庄家为电脑座位）
    if (roomNext.dealer !== 0) {
      await waitFrame(stream, (f) => f.event === LAN_EVENTS.STATE && f.data.view.step >= 1, 5000, mark);
    }
  } finally {
    closeStream(stream);
    await app.close();
  }
});

/* ---------- 8. 离开、房主转移与房间销毁 ---------- */

test('LAN：离开房间、房主转移给下一位真人、最小空位复用与房间销毁', async () => {
  const { app, base } = await startApp();
  let sE = null;
  let sF = null;
  try {
    const a = await createRoom(base, '甲');
    const roomId = a.roomId;
    const b = await joinRoom(base, roomId, '乙');
    const c = await joinRoom(base, roomId, '丙');
    assert.deepEqual([a.room.players[0].seat, b.room.players[1].seat, c.room.players[2].seat], [0, 1, 2]);

    // 甲离开 → 房主转移给下一位真人乙；甲的 token 失效；座位 0 变空
    const leaveA = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(roomId), { token: a.token });
    assert.equal(leaveA.status, 200);
    assert.deepEqual(leaveA.json, { ok: true });
    const afterA = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: b.token });
    assert.equal(afterA.json.room.hostId, b.playerId);
    assert.equal(afterA.json.room.players.length, 2);
    assert.equal(afterA.json.room.seats[0].kind, 'empty');
    assert.equal(afterA.json.room.seats[0].playerId, null);
    const staleA = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: a.token });
    assert.equal(staleA.status, 401);
    assert.equal(staleA.json.error.code, LAN_ERRORS.BAD_TOKEN);

    // 新玩家加入复用最小空座位 0
    const d = await joinRoom(base, roomId, '丁');
    assert.equal(d.room.players.find((p) => p.playerId === d.playerId).seat, 0);
    assert.equal(d.room.seats[0].playerId, d.playerId);

    // 乙（座位 1，房主）离开 → 下一位真人是座位 2 的丙（不是座位 0 的丁）
    const leaveB = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(roomId), { token: b.token });
    assert.equal(leaveB.status, 200);
    const afterB = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: c.token });
    assert.equal(afterB.json.room.hostId, c.playerId);
    assert.equal(afterB.json.room.players.length, 2);
    const staleB = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(roomId), { token: b.token });
    assert.equal(staleB.status, 401);

    // 丙（座位 2，房主）离开 → 下一位真人是座位 0 的丁
    const leaveC = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(roomId), { token: c.token });
    assert.equal(leaveC.status, 200);
    const afterC = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: d.token });
    assert.equal(afterC.json.room.hostId, d.playerId);
    assert.equal(afterC.json.room.players.length, 1);

    // 最后一位真人离开 → 房间销毁
    const leaveD = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(roomId), { token: d.token });
    assert.equal(leaveD.status, 200);
    const gone = await httpRequest(base, 'GET', LAN_ROUTES.ROOM(roomId), { token: d.token });
    assert.equal(gone.status, 404);
    assert.equal(gone.json.error.code, LAN_ERRORS.ROOM_NOT_FOUND);
    const list = await httpRequest(base, 'GET', LAN_ROUTES.ROOMS);
    assert.ok(!list.json.rooms.some((r) => r.roomId === roomId));

    // 无效 token 离开
    const t = await createRoom(base, '测试');
    const badLeave = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(t.roomId), { token: 'wrong' });
    assert.equal(badLeave.status, 401);
    assert.equal(badLeave.json.error.code, LAN_ERRORS.BAD_TOKEN);

    // 对局中离开：座位变电脑并由服务器接管继续推进，房主转移
    const e = await createRoom(base, '戊', { aiDelayMs: 20 });
    const f = await joinRoom(base, e.roomId, '己');
    sE = await openStream(base, LAN_ROUTES.STREAM(e.roomId), { token: e.token });
    sF = await openStream(base, LAN_ROUTES.STREAM(e.roomId), { token: f.token });
    await waitFrame(sE, (x) => x.event === LAN_EVENTS.HELLO);
    await waitFrame(sF, (x) => x.event === LAN_EVENTS.HELLO);
    await httpRequest(base, 'POST', LAN_ROUTES.READY(e.roomId), { token: e.token, body: { ready: true } });
    await httpRequest(base, 'POST', LAN_ROUTES.READY(e.roomId), { token: f.token, body: { ready: true } });
    const started = await httpRequest(base, 'POST', LAN_ROUTES.START(e.roomId), { token: e.token });
    assert.equal(started.status, 200, started.text);
    const markF = sF.frames.length;
    const leaveE = await httpRequest(base, 'POST', LAN_ROUTES.LEAVE(e.roomId), { token: e.token });
    assert.equal(leaveE.status, 200);
    const roomF = await waitFrame(
      sF,
      (x) => x.event === LAN_EVENTS.ROOM && x.data.room.hostId === f.playerId && x.data.room.seats[0].kind === 'ai',
      4000, markF,
    );
    assert.equal(roomF.data.room.status, 'playing');
    assert.equal(roomF.data.room.seats[0].name, '电脑1');
    assert.ok(roomF.data.room.players.some((p) => p.isAI && p.seat === 0));
    assert.ok(!roomF.data.room.players.some((p) => p.playerId === e.playerId));
    // 离开者的座位由服务器人机接管，牌局继续推进
    const advanced = await waitFrame(sF, (x) => x.event === LAN_EVENTS.STATE && x.data.view.step >= 1, 5000);
    assert.equal(advanced.data.view.seats[0].hand, null);
  } finally {
    closeStream(sE);
    closeStream(sF);
    await app.close();
  }
});
