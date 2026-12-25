// 引擎、人机、复盘验收测试（主 Agent 维护）。运行：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../src/core/engine.js';
import { restoreGame, createReplayStore } from '../../src/core/replay.js';
import { chooseAction } from '../../src/core/ai.js';
import { kindOfId, TOTAL_TILES, BASE_SCORE } from '../../shared/contract.js';

const SEATS = [
  { name: '你', isHuman: true },
  { name: '电脑一', isHuman: false },
  { name: '电脑二', isHuman: false },
  { name: '电脑三', isHuman: false }
];

function options(seed, minFan = 8) {
  return { seed, dealer: seed % 4, roundWind: 0, minFan, seats: SEATS };
}

function isLegal(actions, action) {
  return actions.some((a) => {
    if (a.type !== action.type) return false;
    if (a.type === 'pass') return true;
    if (a.type === 'chi') return kindOfId(a.tileId) === kindOfId(action.tileId) && a.tiles.map(kindOfId).sort().join() === action.tiles.map(kindOfId).sort().join();
    if (a.type === 'gang') return a.mode === action.mode && kindOfId(a.tileId) === kindOfId(action.tileId);
    return kindOfId(a.tileId) === kindOfId(action.tileId);
  });
}

function checkInvariants(game) {
  const full = game.getView(-1);
  const claimed = new Set();
  for (const s of full.seats) for (const m of s.melds) if (m.claimedId >= 0) claimed.add(m.claimedId);
  // 自摸的和牌者手里多一张；点和的和牌张不在手里
  const winners = new Set(full.phase === 'ended' && full.result ? full.result.winners.filter((w) => w.selfDraw).map((w) => w.seat) : []);
  const seen = new Set();
  let count = 0;
  for (const s of full.seats) {
    // 被吃碰杠走的牌同时留在弃牌河里，统计时只算副露中的那一份
    const all = [...(s.hand || []), ...s.flowers, ...s.melds.flatMap((m) => m.tiles), ...s.discards.filter((id) => !claimed.has(id))];
    for (const id of all) {
      assert.ok(!seen.has(id), '牌 ' + id + ' 出现两次');
      seen.add(id);
      count++;
    }
    const holding = (full.phase === 'turn' && full.turnSeat === s.seat) || winners.has(s.seat);
    const expected = 13 - s.melds.length * 3 + (holding ? 1 : 0);
    assert.equal(s.hand.length, expected, '座位 ' + s.seat + ' 手牌张数不符');
    assert.equal(s.handCount, s.hand.length);
    for (const id of s.hand) assert.ok(kindOfId(id)[0] !== 'f', '手牌里不应有花牌');
  }
  assert.equal(count + full.wallRemaining, TOTAL_TILES, '牌的总数应恒为 144');
  return full;
}

function playOut(game, onDecision) {
  let steps = 0;
  while (game.phase !== 'ended') {
    if (++steps > 2000) throw new Error('对局未在 2000 步内结束');
    const seat = game.phase === 'claim' ? game.getPendingSeats()[0] : game.turnSeat;
    assert.ok(Number.isInteger(seat) && seat >= 0 && seat < 4, '没有待行动座位');
    const actions = game.getLegalActions(seat);
    assert.ok(actions.length > 0, '座位 ' + seat + ' 在 ' + game.phase + ' 阶段没有合法动作');
    const view = game.getView(seat);
    const decision = chooseAction(view, actions, { seat });
    assert.ok(decision && isLegal(actions, decision.action), '人机返回了非法动作 ' + JSON.stringify(decision));
    if (onDecision) onDecision(game, seat, view, actions, decision);
    game.act(seat, decision.action);
    checkInvariants(game);
  }
  return steps;
}

function checkResult(result, minFan, full) {
  assert.ok(result.type === 'hu' || result.type === 'draw');
  assert.equal(result.scores.reduce((a, b) => a + b, 0), 0, '得分之和应为 0');
  if (result.type === 'draw') {
    assert.equal(result.winners.length, 0);
    assert.deepEqual(result.scores, [0, 0, 0, 0]);
    return;
  }
  const expected = [0, 0, 0, 0];
  for (const w of result.winners) {
    assert.ok(w.fan >= minFan, '和牌番数低于起和番');
    assert.equal(w.fans.reduce((a, f) => a + f.value * f.count, 0), w.fan, '番数应等于各番之和');
    assert.equal(w.flowerFan, full.seats[w.seat].flowers.length, '花牌分应等于该座位的花牌张数');
    for (let from = 0; from < 4; from++) {
      if (from === w.seat) continue;
      let amount = w.flowerFan;
      if (w.selfDraw) amount += BASE_SCORE + w.fan;
      else if (from === w.fromSeat) amount += BASE_SCORE + w.fan;
      else amount += BASE_SCORE;
      expected[from] -= amount;
      expected[w.seat] += amount;
    }
  }
  assert.deepEqual(result.scores, expected, '支付与番数不一致');
}

test('四人机自对局：牌数守恒、合法动作、支付正确', () => {
  const summary = { hu: 0, draw: 0, steps: 0, maxFan: 0 };
  for (let seed = 1; seed <= 40; seed++) {
    const minFan = seed % 5 === 0 ? 0 : 8;
    const game = createGame(options(seed, minFan));
    checkInvariants(game);
    const steps = playOut(game);
    const full = game.getView(-1);
    const result = full.result;
    checkResult(result, minFan, full);
    summary[result.type]++;
    summary.steps += steps;
    if (result.type === 'hu') summary.maxFan = Math.max(summary.maxFan, ...result.winners.map((w) => w.fan));
  }
  console.log('自对局 40 局：和牌 ' + summary.hu + '，流局 ' + summary.draw + '，平均 ' + Math.round(summary.steps / 40) + ' 步，最高 ' + summary.maxFan + ' 番');
  assert.ok(summary.hu > 0, '40 局里应至少有一局和牌');
});

test('确定性：同种子同动作得到相同事件；复盘重放与原局一致', () => {
  for (const seed of [7, 23]) {
    const a = createGame(options(seed));
    playOut(a);
    const log = a.getLog();
    const b = restoreGame(log);
    assert.deepEqual(b.getEvents(), a.getEvents(), '重放事件应与原局一致');
    assert.deepEqual(b.getView(-1).result, a.getView(-1).result);
    assert.deepEqual(restoreGame(log).getLog().actions, log.actions);
  }
});

test('截断恢复与接管续玩', () => {
  const a = createGame(options(11));
  playOut(a);
  const log = a.getLog();
  const total = log.actions.length;
  assert.ok(total > 20);
  for (const k of [0, 1, Math.floor(total / 2), total - 1]) {
    const g = restoreGame(log, k);
    assert.equal(g.getView(-1).step, k);
    assert.equal(g.getLog().actions.length, k);
    playOut(g);
    assert.deepEqual(g.getEvents(), a.getEvents(), '从第 ' + k + ' 步接管后应走出与原局相同的结果');
    assert.equal(g.getLog().actions.length, total);
  }
});

test('人机不越权：看不到他人暗牌，也不受他人暗牌影响', () => {
  const game = createGame(options(5));
  playOut(game, (g, seat, view, actions, decision) => {
    for (const s of view.seats) {
      if (s.seat !== seat) assert.equal(s.hand, null, '他人手牌不应出现在视图里');
    }
    const doctored = JSON.parse(JSON.stringify(view));
    for (const s of doctored.seats) {
      if (s.seat !== seat) s.hand = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    }
    const again = chooseAction(doctored, actions, { seat });
    assert.deepEqual(again, decision, '改变他人暗牌后决策不应变化');
  });
});

test('人机决策耗时', () => {
  const game = createGame(options(9));
  let n = 0;
  let total = 0;
  let max = 0;
  playOut(game, (g, seat, view, actions) => {
    const t0 = performance.now();
    chooseAction(view, actions, { seat });
    const dt = performance.now() - t0;
    n++;
    total += dt;
    max = Math.max(max, dt);
  });
  console.log('人机决策 ' + n + ' 次：平均 ' + (total / n).toFixed(2) + ' ms，最慢 ' + max.toFixed(2) + ' ms');
  assert.ok(total / n < 30, '平均耗时应低于 30 ms');
  assert.ok(max < 500, '单次耗时应低于 500 ms');
});

test('非法动作抛错', () => {
  const game = createGame(options(3));
  assert.throws(() => game.act((game.turnSeat + 1) % 4, { type: 'discard', tileId: 0 }));
  const tileId = game.getLegalActions(game.turnSeat).find((a) => a.type === 'discard').tileId;
  assert.throws(() => game.act(game.turnSeat, { type: 'pass' }));
  assert.throws(() => game.act(game.turnSeat, { type: 'hu', tileId }));
});

test('存档读写', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
  const game = createGame(options(2));
  playOut(game);
  const log = game.getLog();
  const store = createReplayStore(storage);
  const id = store.save(log);
  assert.deepEqual(store.load(id), log);
  assert.equal(store.list().length, 1);
  assert.ok(store.list()[0].title && store.list()[0].summary);
  const text = store.serialize(log);
  assert.deepEqual(store.parse(text), log);
  assert.throws(() => store.parse('{"version":99}'));
  assert.throws(() => store.parse('not json'));
  store.remove(id);
  assert.equal(store.load(id), null);
  const fallback = createReplayStore(null);
  const id2 = fallback.save(log);
  assert.deepEqual(fallback.load(id2), log);
});
