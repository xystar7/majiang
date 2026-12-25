import test from 'node:test';
import assert from 'node:assert/strict';
import { idOfKind, kindOfId } from '../shared/contract.js';
import { createGame } from '../src/core/engine.js';
import { chooseAction } from '../src/core/ai.js';
import { shanten } from '../src/core/shanten.js';

function H(kinds) {
  const cnt = Object.create(null);
  return kinds.map((k) => { const c = cnt[k] || 0; cnt[k] = c + 1; return idOfKind(k, c); });
}

function makeView(phase, ownSeat, handKinds, extra = {}) {
  const hand = handKinds ? H(handKinds) : null;
  const seats = [];
  for (let s = 0; s < 4; s++) {
    seats.push({
      seat: s, name: 'P' + s, isHuman: s === ownSeat, wind: s,
      hand: s === ownSeat ? hand : null,
      handCount: s === ownSeat ? (hand ? hand.length : 0) : 13,
      melds: [], discards: [], flowers: [], score: 0,
    });
  }
  return {
    phase, turnSeat: extra.turnSeat !== undefined ? extra.turnSeat : ownSeat,
    dealer: 0, roundWind: 0, minFan: extra.minFan !== undefined ? extra.minFan : 8,
    wallRemaining: 60, step: 3, seats,
    lastDiscard: extra.lastDiscard || null, pending: [], result: null,
  };
}

test('shanten：基本牌型、七对、十三幺与副露', () => {
  const complete = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  assert.equal(shanten(complete), -1);
  assert.equal(shanten(complete.slice(0, 13)), 0);
  assert.equal(shanten(H(['m1', 'm2', 'm4', 'm5', 'm7', 'm8', 'p1', 'p3', 'p5', 'p7', 'p9', 's2', 's4'])), 4);
  const qidui = H(['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p4', 'p4', 'p5', 'p5', 'p6', 'p6', 'z1']);
  assert.equal(shanten(qidui), 0);
  assert.equal(shanten(qidui.concat(H(['z1']))), -1);
  const orphans = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
  assert.equal(shanten(H(orphans)), 0);
  assert.equal(shanten(H(orphans.concat(['m1']))), -1);
  const meld = [{ type: 'chi', mode: 'chi', tiles: [0, 1, 2], fromSeat: 1, claimedId: 2 }];
  assert.equal(shanten(H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p5']), meld), 0);
  assert.equal(shanten(H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p5', 'p5']), meld), -1);
});

test('人机弃牌：选择向听数最小、更安全的一张', () => {
  // 123m 456m 789m 123p 5p 9s：打 9s 或 5p 都能听牌，9s 更安全
  const hand = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 's9']);
  const view = makeView('turn', 1, null);
  view.seats[1].hand = hand;
  view.seats[1].handCount = 14;
  view.minFan = 0;
  const actions = hand.map((id) => ({ type: 'discard', tileId: id }));
  const res = chooseAction(view, actions);
  assert.ok(actions.includes(res.action));
  assert.equal(res.action.type, 'discard');
  assert.equal(kindOfId(res.action.tileId), 's9');
  assert.ok(typeof res.reason === 'string' && res.reason.length > 0);
});

test('人机响应：能改善牌型才碰，否则过；可和必和', () => {
  const disc = idOfKind('z7', 3);
  // 碰后仍为 0 向听且损失门前清/番种潜力：应当过
  const v1 = makeView('claim', 1, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p5', 'p5', 'z7', 'z7'], { turnSeat: 0, lastDiscard: { seat: 0, tileId: disc } });
  const a1 = [{ type: 'peng', tileId: disc }, { type: 'pass' }];
  const r1 = chooseAction(v1, a1);
  assert.equal(r1.action.type, 'pass');
  assert.ok(a1.includes(r1.action));
  // 碰后向听数由 1 降到 0：应当碰
  const v2 = makeView('claim', 1, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm9', 'p5', 'z7', 'z7'], { turnSeat: 0, lastDiscard: { seat: 0, tileId: disc } });
  const a2 = [{ type: 'peng', tileId: disc }, { type: 'pass' }];
  const r2 = chooseAction(v2, a2);
  assert.equal(r2.action.type, 'peng');
  assert.ok(a2.includes(r2.action));
  // 能和先和
  const v3 = makeView('claim', 1, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p5', 'p5', 'z7', 'z7'], { turnSeat: 0, lastDiscard: { seat: 0, tileId: disc } });
  const a3 = [{ type: 'hu', tileId: disc }, { type: 'peng', tileId: disc }, { type: 'pass' }];
  const r3 = chooseAction(v3, a3);
  assert.equal(r3.action.type, 'hu');
});

test('chooseAction 是纯函数且结果确定', () => {
  const seats = [{ name: 'A', isHuman: false }, { name: 'B', isHuman: false }, { name: 'C', isHuman: false }, { name: 'D', isHuman: false }];
  const game = createGame({ seed: 5, dealer: 0, roundWind: 0, minFan: 8, seats });
  const view = game.getView(0);
  const acts = game.getLegalActions(0);
  const snapV = JSON.stringify(view);
  const snapA = JSON.stringify(acts);
  const r1 = chooseAction(view, acts);
  assert.equal(JSON.stringify(view), snapV);
  assert.equal(JSON.stringify(acts), snapA);
  assert.ok(acts.includes(r1.action));
  assert.ok(typeof r1.reason === 'string' && r1.reason.length > 0);
  const r2 = chooseAction(JSON.parse(snapV), JSON.parse(snapA));
  assert.deepEqual(r1, r2);
  // 空动作列表不抛错
  const r3 = chooseAction(view, []);
  assert.equal(r3.action, null);
});

test('chooseAction：options.seat 指定决策者，只读该座位手牌', () => {
  const view = makeView('turn', 1, null);
  view.minFan = 0;
  view.turnSeat = 1;
  // 座位 1 的 hand 与 actions 无关（用于验证不会被误读）；决策者为座位 2
  view.seats[1].hand = H(['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'm4', 'm4', 'm5', 'm5', 'm6', 'm6', 'm7', 'm7']);
  view.seats[1].handCount = 14;
  const hand2 = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 's9']);
  view.seats[2].hand = hand2;
  view.seats[2].handCount = 14;
  const actions = hand2.map((id) => ({ type: 'discard', tileId: id }));
  const snap = JSON.stringify(view);
  const res = chooseAction(view, actions, { seat: 2 });
  assert.equal(JSON.stringify(view), snap);
  assert.ok(actions.includes(res.action));
  assert.equal(res.action.type, 'discard');
  assert.equal(kindOfId(res.action.tileId), 's9');
  // 指定座位没有手牌时安全兜底，不读其他座位的手牌
  const v2 = JSON.parse(snap);
  v2.seats[2].hand = null;
  const res2 = chooseAction(v2, actions, { seat: 2 });
  assert.ok(actions.includes(res2.action));
});

test('四家人机全自动对局：动作始终合法、确定、可结束且决策足够快', () => {
  const seats = [{ name: 'A', isHuman: false }, { name: 'B', isHuman: false }, { name: 'C', isHuman: false }, { name: 'D', isHuman: false }];
  const cases = [{ seed: 5, minFan: 0 }, { seed: 42, minFan: 8 }, { seed: 2026, minFan: 8 }];
  let totalDecisions = 0;
  let totalMs = 0;
  for (const c of cases) {
    const game = createGame({ seed: c.seed, dealer: c.seed % 4, roundWind: 1, minFan: c.minFan, seats });
    let guard = 0;
    while (game.phase !== 'ended' && guard < 4000) {
      if (game.phase === 'claim') {
        const pending = game.getPendingSeats();
        for (const seat of pending) {
          const v = game.getView(seat);
          assert.equal(v.seats[seat].hand !== null, true);
          const acts = game.getLegalActions(seat);
          const t0 = process.hrtime.bigint();
          const res = chooseAction(v, acts);
          totalMs += Number(process.hrtime.bigint() - t0) / 1e6;
          totalDecisions++;
          assert.ok(res.action && acts.includes(res.action), 'AI 返回的动作必须合法');
          game.act(seat, res.action);
        }
      } else {
        const seat = game.turnSeat;
        const v = game.getView(seat);
        const acts = game.getLegalActions(seat);
        const t0 = process.hrtime.bigint();
        const res = chooseAction(v, acts);
        totalMs += Number(process.hrtime.bigint() - t0) / 1e6;
        totalDecisions++;
        assert.ok(res.action && acts.includes(res.action), 'AI 返回的动作必须合法');
        game.act(seat, res.action);
      }
      guard++;
    }
    assert.equal(game.phase, 'ended', '对局应能结束');
    const result = game.getView(-1).result;
    assert.ok(result);
    assert.equal(result.scores.reduce((a, b) => a + b, 0), 0);
    for (const w of result.winners || []) assert.ok(w.fan >= c.minFan);
  }
  const avg = totalMs / Math.max(1, totalDecisions);
  assert.ok(avg < 30, '平均单次决策耗时应小于 30ms，实际 ' + avg.toFixed(2) + 'ms');
});
