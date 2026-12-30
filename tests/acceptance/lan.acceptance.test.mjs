// 局域网联机端到端验收：起真实服务器，两个玩家走完「创建 → 加入 → 准备 → 开局 → 对局」全流程。
// 验收标准见 shared/contract.js 第 7 节。只依赖 Node 内置模块。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 5231 + (process.pid % 200);
const BASE = `http://127.0.0.1:${PORT}`;

function startServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  const logs = [];
  child.stdout.on('data', (d) => logs.push(d));
  child.stderr.on('data', (d) => logs.push(d));
  return { child, logs };
}

async function waitReady(logs, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (logs.join('').includes(String(PORT))) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

async function api(pathname, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-lan-token'] = token;
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON 响应 */ }
  return { status: res.status, json, text };
}

// 读取 SSE 帧：返回一个取帧器，按事件名等待下一帧
async function openStream(roomId, token) {
  const controller = new AbortController();
  const res = await fetch(`${BASE}/api/lan/rooms/${roomId}/stream?token=${encodeURIComponent(token)}`, {
    headers: { accept: 'text/event-stream' },
    signal: controller.signal
  });
  assert.equal(res.status, 200, 'SSE 端点应返回 200');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const queue = [];
  const waiters = [];
  const frames = [];
  let buffer = '';

  // 有等待者时只交给事件名匹配的那个，其余仍入队
  const push = (frame) => {
    const index = waiters.findIndex((w) => !w.eventName || w.eventName === frame.event);
    if (index === -1) { queue.push(frame); return; }
    const waiter = waiters.splice(index, 1)[0];
    clearTimeout(waiter.timer);
    waiter.resolve(frame);
  };

  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf('\n\n')) !== -1) {
          const raw = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          let name = 'message';
          const dataLines = [];
          for (const line of raw.split(/\r?\n/)) {
            if (line.startsWith('event:')) name = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (!dataLines.length) continue;      // keepalive 注释
          let data = null;
          try { data = JSON.parse(dataLines.join('\n')); } catch { /* 忽略 */ }
          const frame = { event: name, data, raw };
          frames.push(frame);
          push(frame);
        }
      }
    } catch { /* 连接被取消 */ }
  })();

  return {
    next: (eventName, timeoutMs = 8000) => new Promise((resolve, reject) => {
      const index = queue.findIndex((f) => !eventName || f.event === eventName);
      if (index !== -1) return resolve(queue.splice(index, 1)[0]);
      const timer = setTimeout(() => {
        const at = waiters.findIndex((w) => w.resolve === resolve);
        if (at !== -1) waiters.splice(at, 1);
        reject(new Error(`等待 SSE 帧 ${eventName || '*'} 超时`));
      }, timeoutMs);
      waiters.push({ eventName, resolve, reject, timer });
    }),
    close: () => controller.abort(),
    frames
  };
}

const seatKinds = (room) => room.seats.map((s) => s.kind);

test('局域网联机全流程：创建 → 加入 → 准备 → 开局 → 对局 → 视角隔离', async (t) => {
  const { child, logs } = startServer();
  t.after(() => { try { child.kill(); } catch { /* 已退出 */ } });

  assert.ok(await waitReady(logs), `服务器未在预期时间内启动，输出：\n${logs.join('')}`);

  // 1) 服务器信息
  const info = await api('/api/lan/info');
  assert.equal(info.status, 200);
  assert.equal(info.json.version, 1);
  assert.ok(Array.isArray(info.json.addresses));

  // 2) 创建房间
  const created = await api('/api/lan/rooms', { method: 'POST', body: { name: '甲', minFan: 0 } });
  assert.ok(created.status === 200 || created.status === 201, `创建房间失败：${created.text}`);
  const { roomId, playerId: hostId, token: hostToken } = created.json;
  assert.match(roomId, /^[A-Z0-9]{6}$/);
  assert.ok(hostToken);
  assert.equal(created.json.room.status, 'waiting');
  assert.equal(created.json.room.seats.length, 4);

  // 3) 第二人加入
  const joined = await api(`/api/lan/rooms/${roomId}/join`, { method: 'POST', body: { name: '乙' } });
  assert.equal(joined.status, 200, `加入房间失败：${joined.text}`);
  const { playerId: guestId, token: guestToken } = joined.json;
  assert.notEqual(guestId, hostId);
  assert.equal(joined.json.room.players.length, 2);

  // 4) 错误路径：token 不对、房间不存在、人数上限
  const badToken = await api(`/api/lan/rooms/${roomId}`, { token: 'wrong-token' });
  assert.equal(badToken.status, 401);
  assert.equal(badToken.json.error.code, 'bad_token');
  const noRoom = await api('/api/lan/rooms/ZZZZZZ', { token: hostToken });
  assert.equal(noRoom.status, 404);
  assert.equal(noRoom.json.error.code, 'room_not_found');

  // 5) 非房主不能开局
  const notHost = await api(`/api/lan/rooms/${roomId}/start`, { method: 'POST', token: guestToken });
  assert.equal(notHost.status, 403);
  assert.equal(notHost.json.error.code, 'not_host');

  // 6) 未全部准备不能开局
  const notReady = await api(`/api/lan/rooms/${roomId}/start`, { method: 'POST', token: hostToken });
  assert.equal(notReady.status, 409);
  assert.equal(notReady.json.error.code, 'not_ready');

  // 7) 先连 SSE（真人未连上会被判离线并由电脑接管），再准备并开局
  const hostStream = await openStream(roomId, hostToken);
  const guestStream = await openStream(roomId, guestToken);
  t.after(() => { hostStream.close(); guestStream.close(); });

  const hostHello = await hostStream.next('hello');
  assert.equal(hostHello.data.you.playerId, hostId);
  const guestHello = await guestStream.next('hello');
  assert.equal(guestHello.data.you.playerId, guestId);

  assert.equal((await api(`/api/lan/rooms/${roomId}/ready`, { method: 'POST', body: { ready: true }, token: hostToken })).status, 200);
  assert.equal((await api(`/api/lan/rooms/${roomId}/ready`, { method: 'POST', body: { ready: true }, token: guestToken })).status, 200);
  const started = await api(`/api/lan/rooms/${roomId}/start`, { method: 'POST', token: hostToken });
  assert.equal(started.status, 200, `开局失败：${started.text}`);
  assert.equal(started.json.room.status, 'playing');

  // 8) 两人各自收到 state 帧
  const hostState = await hostStream.next('state');
  const hostView = hostState.data.view;
  assert.ok(hostView, 'state 帧应带 view');
  assert.equal(hostView.seats.length, 4);
  assert.ok(Array.isArray(hostState.data.actions), 'state 帧应带本座位的合法动作数组');

  const guestState = await guestStream.next('state');
  const guestView = guestState.data.view;
  assert.ok(guestView);

  // 9) 视角隔离：自己的手牌可见，别人的手牌必须是 null
  const hostSeat = hostHello.data.you.seat;
  const guestSeat = guestHello.data.you.seat;
  assert.notEqual(hostSeat, guestSeat);
  assert.ok(Array.isArray(hostView.seats[hostSeat].hand), '本人手牌应可见');
  assert.equal(hostView.seats[guestSeat].hand, null, '他人手牌必须不可见');
  assert.equal(hostView.seats[guestSeat].handCount, 13);

  assert.ok(Array.isArray(guestView.seats[guestSeat].hand));
  assert.equal(guestView.seats[hostSeat].hand, null);
  const guestHand = guestView.seats[guestSeat].hand;
  const hostHand = hostView.seats[hostSeat].hand;
  for (const id of hostHand) {
    assert.ok(!guestHand.includes(id), '两家的手牌不能重叠');
  }

  // 10) 事件过滤：deal 事件按座位过滤后下发——本人手牌在，其他座位为 null
  const hostDeal = (hostState.data.events || []).find((ev) => ev && ev.type === 'deal');
  assert.ok(hostDeal, '开局 state 帧应含 deal 事件');
  assert.equal(hostDeal.hands.length, 4, 'deal.hands 仍按座位索引，长度为 4');
  assert.ok(Array.isArray(hostDeal.hands[hostSeat]), 'deal 必须带自己的手牌');
  for (let s = 0; s < 4; s++) {
    if (s !== hostSeat) assert.equal(hostDeal.hands[s], null, 'deal 不得带他人手牌');
  }
  const guestDeal = (guestState.data.events || []).find((ev) => ev && ev.type === 'deal');
  assert.ok(guestDeal, '开局 state 帧应含 deal 事件');
  assert.ok(Array.isArray(guestDeal.hands[guestSeat]), 'deal 必须带自己的手牌');
  for (let s = 0; s < 4; s++) {
    if (s !== guestSeat) assert.equal(guestDeal.hands[s], null, 'deal 不得带他人手牌');
  }
  assert.notDeepEqual(hostDeal.hands[hostSeat], guestDeal.hands[guestSeat], '两家的起手牌必须不同');

  // 11) 事件过滤：下发的帧里不能出现别家的 deal 手牌
  const leak = JSON.stringify(hostState.data).includes(JSON.stringify(guestHand));
  assert.equal(leak, false, 'state 帧里不能出现对方的手牌');
  const dealLeak = (hostState.data.events || []).some((event) =>
    event && event.type === 'deal' && Array.isArray(event.hands) &&
    event.hands.some((hand) => Array.isArray(hand) && hand.length && JSON.stringify(hand) === JSON.stringify(guestHand)));
  assert.equal(dealLeak, false, 'deal 事件里不能出现对方手牌');

  // 12) 非法动作被服务器拒绝
  const illegal = await api(`/api/lan/rooms/${roomId}/action`, {
    method: 'POST', body: { action: { type: 'discard', tileId: 9999 } }, token: hostToken
  });
  assert.equal(illegal.status, 400, `非法动作应被拒绝：${illegal.text}`);
  assert.equal(illegal.json.error.code, 'illegal_action');

  // 13) 合法动作能被受理并推进牌局
  const legalAction = hostState.data.actions.find((action) => action.type === 'discard');
  assert.ok(legalAction, '轮到庄家时应给出可打的牌');
  const accepted = await api(`/api/lan/rooms/${roomId}/action`, {
    method: 'POST', body: { action: { type: 'discard', tileId: legalAction.tileId } }, token: hostToken
  });
  assert.equal(accepted.status, 200, `合法动作应被受理：${accepted.text}`);
  assert.ok(accepted.json.view, '动作响应应带新的 view');
  assert.ok(Array.isArray(accepted.json.actions));

  // 14) 牌局状态能从服务器读到
  const room = await api(`/api/lan/rooms/${roomId}`, { token: hostToken });
  assert.equal(room.status, 200);
  assert.equal(room.json.room.status, 'playing');
  assert.ok(room.json.room.players.length >= 2);
});

test('房间人数上限为 4 人', async (t) => {
  const { child, logs } = startServer();
  t.after(() => { try { child.kill(); } catch { /* 已退出 */ } });
  assert.ok(await waitReady(logs), '服务器未启动');

  const created = await api('/api/lan/rooms', { method: 'POST', body: { name: '甲' } });
  const { roomId } = created.json;
  const codes = [];
  for (let i = 0; i < 5; i++) {
    const res = await api(`/api/lan/rooms/${roomId}/join`, { method: 'POST', body: { name: `客${i}` } });
    codes.push(res.status);
  }
  assert.equal(codes[0], 200);
  assert.equal(codes[1], 200);
  assert.equal(codes[2], 200);
  assert.equal(codes[3], 409, '第 5 位玩家应被拒绝');
  assert.equal(codes[4], 409);
  const room = await api(`/api/lan/rooms/${roomId}`, { token: created.json.token });
  assert.equal(room.json.room.players.length, 4);
  assert.equal(seatKinds(room.json.room).filter((k) => k !== 'empty').length, 4);
});
