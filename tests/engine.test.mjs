import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/core/engine.js';
import { restoreGame } from '../src/core/replay.js';
import { kindOfId, isFlowerId, idOfKind } from '../shared/contract.js';

const SEATS = [{ name: 'A', isHuman: true }, { name: 'B', isHuman: false }, { name: 'C', isHuman: false }, { name: 'D', isHuman: false }];
const OPTS = { seed: 20261224, dealer: 2, roundWind: 1, minFan: 0, seats: SEATS };

// 简单确定性策略：能和就和，其次开杠，其次碰，否则打最后一张（按理牌顺序最右）
function stepOnce(game) {
  if (game.phase === 'ended') return false;
  if (game.phase === 'claim') {
    const seat = game.getPendingSeats()[0];
    const acts = game.getLegalActions(seat);
    const hu = acts.find((a) => a.type === 'hu');
    const peng = acts.find((a) => a.type === 'peng');
    game.act(seat, hu || peng || { type: 'pass' });
    return true;
  }
  const seat = game.turnSeat;
  const acts = game.getLegalActions(seat);
  const hu = acts.find((a) => a.type === 'hu');
  const gang = acts.find((a) => a.type === 'gang');
  const disc = acts.filter((a) => a.type === 'discard');
  game.act(seat, hu || gang || disc[disc.length - 1]);
  return true;
}
function playAll(game, maxSteps = 4000) {
  let n = 0;
  while (game.phase !== 'ended' && n < maxSteps) { stepOnce(game); n++; }
  return n;
}
function uniqueTileCount(game) {
  const view = game.getView(-1);
  const ids = new Set();
  for (const s of view.seats) {
    for (const id of s.hand) ids.add(id);
    for (const m of s.melds) for (const id of m.tiles) ids.add(id);
    for (const id of s.discards) ids.add(id);
    for (const id of s.flowers) ids.add(id);
  }
  return ids.size;
}

test('createGame：洗牌发牌与起手补花、事件序列', () => {
  const game = createGame(OPTS);
  assert.equal(game.phase, 'turn');
  assert.equal(game.turnSeat, 2);
  assert.equal(game.options.seed, 20261224);
  const evs = game.getEvents();
  assert.equal(evs[0].type, 'game_start');
  assert.deepEqual(evs[0].seatWinds, [2, 3, 0, 1]);
  assert.equal(evs[0].dealer, 2);
  assert.equal(evs[0].roundWind, 1);
  assert.equal(evs[1].type, 'deal');
  const deal = evs[1];
  for (let s = 0; s < 4; s++) {
    assert.equal(deal.hands[s].length, s === 2 ? 14 : 13);
    for (let i = 1; i < deal.hands[s].length; i++) assert.ok(deal.hands[s][i] > deal.hands[s][i - 1]);
  }
  const view = game.getView(-1);
  const flowerCount = view.seats.reduce((a, s) => a + s.flowers.length, 0);
  assert.equal(view.wallRemaining, 144 - 53 - flowerCount);
  assert.equal(uniqueTileCount(game) + view.wallRemaining, 144);
  for (const s of view.seats) {
    assert.equal(s.hand.length, s.seat === 2 ? 14 : 13);
    assert.ok(s.hand.every((id) => !isFlowerId(id)));
    assert.ok(s.flowers.every((id) => isFlowerId(id)));
    assert.equal(s.handCount, s.hand.length);
    assert.equal(s.wind, (s.seat - 2 + 4) % 4);
  }
  // 补花事件都紧跟对应补张的 draw
  for (let i = 0; i < evs.length; i++) {
    if (evs[i].type === 'flower') {
      assert.equal(evs[i + 1].type, 'draw');
      assert.equal(evs[i + 1].tileId, evs[i].replacementId);
      assert.equal(evs[i + 1].source, 'flower');
    }
  }
});

test('getView 不泄露牌墙顺序与他人暗牌', () => {
  const game = createGame(OPTS);
  const v0 = game.getView(0);
  assert.ok(Array.isArray(v0.seats[0].hand));
  for (let s = 1; s < 4; s++) assert.equal(v0.seats[s].hand, null);
  assert.equal(v0.seats[2].handCount, 14);
  assert.equal(v0.pending.length, 0);
  assert.equal(v0.result, null);
  assert.equal(v0.step, 0);
  const all = game.getView(-1);
  for (let s = 0; s < 4; s++) assert.ok(Array.isArray(all.seats[s].hand));
  assert.ok(!('wall' in v0));
});

test('getLegalActions 与非法动作抛 Error', () => {
  const game = createGame(OPTS);
  const legal = game.getLegalActions(2);
  assert.ok(legal.length >= 4);
  assert.ok(legal.every((a) => a.type === 'discard' || a.type === 'gang' || a.type === 'hu'));
  const kinds = legal.filter((a) => a.type === 'discard').map((a) => kindOfId(a.tileId));
  assert.equal(new Set(kinds).size, kinds.length);
  const dealerHand = game.getView(2).seats[2].hand;
  assert.equal(kinds.length, new Set(dealerHand.map(kindOfId)).size);
  assert.deepEqual(game.getLegalActions(0), []);
  assert.deepEqual(game.getLegalActions(-1), []);
  assert.throws(() => game.act(0, legal[0]), Error);
  const handKinds = new Set(kinds);
  const allKinds = ['m1','m2','m3','m4','m5','m6','m7','m8','m9','p1','p2','p3','p4','p5','p6','p7','p8','p9','s1','s2','s3','s4','s5','s6','s7','s8','s9','z1','z2','z3','z4','z5','z6','z7'];
  const notInHand = allKinds.find((kk) => !handKinds.has(kk));
  assert.throws(() => game.act(2, { type: 'discard', tileId: idOfKind(notInHand, 0) }), Error);
  assert.throws(() => game.act(2, { type: 'pass' }), Error);
  assert.throws(() => game.act(2, { type: 'chi', tileId: 0, tiles: [1, 2] }), Error);
  assert.throws(() => game.act(9, legal[0]), Error);
  // 合法动作可以提交同种牌的另一张 id
  const d0 = legal.find((a) => a.type === 'discard');
  const k = kindOfId(d0.tileId);
  const otherCopy = [0, 1, 2, 3].map((c) => idOfKind(k, c)).find((id) => id !== d0.tileId);
  const evs = game.act(2, { type: 'discard', tileId: otherCopy });
  assert.ok(evs.some((e) => e.type === 'discard' && e.seat === 2 && kindOfId(e.tileId) === k));
  assert.equal(game.getView(-1).step, 1);
});

test('完整对局（起和 0 番）：事件完整、分数守恒、支付正确', () => {
  for (const seed of [1, 7, 20261224]) {
    const game = createGame({ ...OPTS, seed });
    const n = playAll(game);
    assert.ok(n < 4000);
    assert.equal(game.phase, 'ended');
    assert.equal(game.turnSeat, -1);
    assert.deepEqual(game.getLegalActions(0), []);
    assert.equal(game.getPendingSeats().length, 0);
    const evs = game.getEvents();
    assert.equal(evs[0].type, 'game_start');
    assert.equal(evs[evs.length - 1].type, 'hand_end');
    const res = game.getView(-1).result;
    assert.ok(res);
    const sum = res.scores.reduce((a, b) => a + b, 0);
    assert.equal(sum, 0);
    // scores 与支付明细一致
    const calc = [0, 0, 0, 0];
    for (const p of res.payments) { calc[p.from] -= p.amount; calc[p.to] += p.amount; assert.ok(p.amount > 0); }
    assert.deepEqual(calc, res.scores);
    if (res.type === 'draw') {
      assert.equal(res.winners.length, 0);
      assert.equal(res.payments.length, 0);
      assert.deepEqual(res.scores, [0, 0, 0, 0]);
      assert.ok(evs.some((e) => e.type === 'draw_game' && e.reason === 'wall_empty'));
    } else {
      assert.equal(res.type, 'hu');
      assert.ok(res.winners.length >= 1);
      assert.equal(res.payments.length, 3 * res.winners.length);
      for (const w of res.winners) {
        assert.ok(w.fan >= 0);
        assert.equal(w.payments.length, 3);
        let got = 0;
        for (const p of w.payments) {
          assert.equal(p.to, w.seat);
          got += p.amount;
          if (w.selfDraw) assert.equal(p.amount, 8 + w.fan + w.flowerFan);
          else if (p.from === w.fromSeat) assert.equal(p.amount, 8 + w.fan + w.flowerFan);
          else assert.equal(p.amount, 8 + w.flowerFan);
        }
        const expect = w.selfDraw ? 3 * (8 + w.fan + w.flowerFan) : (8 + w.fan + w.flowerFan) + 2 * (8 + w.flowerFan);
        assert.equal(got, expect);
        assert.ok(w.fans.length >= 1);
        assert.ok(w.decomposition);
        // 只有有效番数达到起和番才会和牌
        assert.ok(w.fan >= 0);
      }
      const huEvents = evs.filter((e) => e.type === 'hu');
      assert.equal(huEvents.length, res.winners.length);
      assert.equal(game.getView(-1).seats.reduce((a, s) => a + s.score, 0), 0);
    }
  }
});

test('起和番门槛：默认 8 番时和牌者有效番数均 ≥ 8', () => {
  for (const seed of [3, 11, 99]) {
    const game = createGame({ ...OPTS, seed, minFan: 8 });
    playAll(game);
    const res = game.getView(-1).result;
    assert.ok(res);
    for (const w of res.winners || []) assert.ok(w.fan >= 8, 'fan=' + w.fan);
    // 花牌不计入起和
    if (res.type === 'hu') assert.equal(res.payments.length, 3 * res.winners.length);
  }
});

test('相同 seed 与动作序列产生完全相同的事件序列与日志', () => {
  const g1 = createGame(OPTS);
  const g2 = createGame(OPTS);
  playAll(g1);
  playAll(g2);
  assert.equal(JSON.stringify(g1.getEvents()), JSON.stringify(g2.getEvents()));
  // createdAt 是各局各自的创建时刻（两局可能跨毫秒），比较日志时忽略，单独校验其 ISO 格式
  const stripCreatedAt = (log) => {
    const rest = { ...log };
    delete rest.createdAt;
    return rest;
  };
  const log1 = g1.getLog();
  const log2 = g2.getLog();
  assert.equal(JSON.stringify(stripCreatedAt(log1)), JSON.stringify(stripCreatedAt(log2)));
  for (const log of [log1, log2]) {
    assert.equal(typeof log.createdAt, 'string');
    assert.ok(!Number.isNaN(Date.parse(log.createdAt)), 'createdAt 应为合法的 ISO 时间字符串');
    assert.equal(new Date(log.createdAt).toISOString(), log.createdAt, 'createdAt 应为标准 ISO 格式');
  }
  const g3 = createGame({ ...OPTS, seed: 555 });
  playAll(g3);
  assert.notEqual(JSON.stringify(g3.getEvents()), JSON.stringify(g1.getEvents()));
  // 已结束的对局不能再提交动作
  assert.throws(() => g1.act(0, { type: 'pass' }), Error);
});

test('事件字段结构符合契约', () => {
  const game = createGame({ ...OPTS, seed: 4 });
  playAll(game);
  const evs = game.getEvents();
  const allowed = new Set(['game_start', 'deal', 'draw', 'flower', 'discard', 'claim_open', 'chi', 'peng', 'gang', 'hu', 'pass', 'draw_game', 'hand_end']);
  let claimOpen = 0;
  for (const e of evs) {
    assert.ok(allowed.has(e.type), e.type);
    if (e.type === 'draw') { assert.ok(Number.isInteger(e.seat) && Number.isInteger(e.tileId) && ['wall', 'flower', 'kong'].includes(e.source) && Number.isInteger(e.wallRemaining)); }
    if (e.type === 'discard') { assert.ok(Number.isInteger(e.seat) && Number.isInteger(e.tileId) && Number.isInteger(e.wallRemaining)); }
    if (e.type === 'claim_open') { claimOpen++; assert.ok(['discard', 'rob'].includes(e.kind)); assert.ok(Array.isArray(e.eligible)); }
    if (e.type === 'chi' || e.type === 'peng' || e.type === 'gang') {
      assert.ok(Array.isArray(e.meld.tiles) && e.meld.tiles.length >= 3);
      assert.deepEqual(e.meld.tiles, e.meld.tiles.slice().sort((a, b) => a - b));
    }
    if (e.type === 'hu') assert.equal(typeof e.selfDraw, 'boolean');
    if (e.type === 'pass') assert.ok(Number.isInteger(e.seat));
  }
  assert.ok(claimOpen >= 1);
});

test('私货番开关：默认关闭不出现天和/地和/人和，选项随日志与复盘还原', () => {
  const game = createGame(OPTS);
  assert.equal(game.options.enableBlessings, false);
  assert.equal(game.getLog().options.enableBlessings, false);
  for (const seed of [1, 7, 20261224]) {
    const g = createGame({ ...OPTS, seed });
    playAll(g);
    const res = g.getView(-1).result;
    assert.ok(res);
    for (const w of res.winners || []) {
      for (const f of w.fans) {
        assert.ok(!['天和', '地和', '人和'].includes(f.name), '默认关闭不应计 ' + f.name);
      }
    }
  }
  const gOn = createGame({ ...OPTS, enableBlessings: true });
  assert.equal(gOn.options.enableBlessings, true);
  const log = gOn.getLog();
  assert.equal(log.options.enableBlessings, true);
  const restored = restoreGame(log, 0);
  assert.equal(restored.options.enableBlessings, true);
});

test('私货番：开启后庄家起手直接成和判为天和', () => {
  const dealer = 2;
  // 一手已成的和牌：m1m1m1 m2m2m2 m3m3m3 p1p1p1 s1s1
  const winningHand = [
    idOfKind('m1', 0), idOfKind('m1', 1), idOfKind('m1', 2),
    idOfKind('m2', 0), idOfKind('m2', 1), idOfKind('m2', 2),
    idOfKind('m3', 0), idOfKind('m3', 1), idOfKind('m3', 2),
    idOfKind('p1', 0), idOfKind('p1', 1), idOfKind('p1', 2),
    idOfKind('s1', 0), idOfKind('s1', 1),
  ].sort((a, b) => a - b);
  const setup = (enableBlessings) => {
    const g = createGame({ ...OPTS, dealer, minFan: 0, enableBlessings });
    // 真实发牌初始化后，把庄家起手牌替换为已成和的 14 张（模拟起手成和）
    g.hands[dealer] = winningHand.slice();
    g.turnFlags = { ...g.turnFlags, drawnTile: winningHand[winningHand.length - 1] };
    return g;
  };
  const on = setup(true);
  const huOn = on.getLegalActions(dealer).find((a) => a.type === 'hu');
  assert.ok(huOn, '庄家起手应可和牌');
  on.act(dealer, huOn);
  const resOn = on.getView(-1).result;
  assert.equal(resOn.type, 'hu');
  const wOn = resOn.winners[0];
  assert.ok(wOn.fans.some((f) => f.name === '天和'), '开启后应判为天和');

  const off = setup(false);
  const huOff = off.getLegalActions(dealer).find((a) => a.type === 'hu');
  assert.ok(huOff, '关闭私货番时起手也应可和牌');
  off.act(dealer, huOff);
  const wOff = off.getView(-1).result.winners[0];
  assert.ok(!wOff.fans.some((f) => f.name === '天和'), '关闭时不应计天和');
});
