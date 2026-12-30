// 番数验收测试（主 Agent 维护）。运行：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFan, FAN_CATALOG } from '../../src/core/fan.js';
import { buildInput, ids, FAN_VALUES, meld } from './helpers.mjs';
import { cases } from './fan.cases.mjs';

function fanMap(result) {
  const map = new Map();
  for (const f of result.fans) map.set(f.name, f.value * f.count);
  return map;
}

function describe(result) {
  return 'total=' + result.total + ' [' + result.fans.map((f) => f.name + '×' + f.count + '=' + f.value * f.count).join(', ') + ']';
}

test('FAN_CATALOG 与规则表的 87 条番种一一对应', () => {
  const got = new Map(FAN_CATALOG.map((f) => [f.name, f.value]));
  for (const [name, value] of Object.entries(FAN_VALUES)) {
    assert.equal(got.get(name), value, '番种 ' + name + ' 缺失或番数不符');
  }
  assert.equal(FAN_CATALOG.length, 87, '番种总数应为 87');
  for (const f of FAN_CATALOG) {
    assert.ok(typeof f.description === 'string' && f.description.length > 0, f.name + ' 缺少说明');
  }
});

for (const c of cases) {
  test('番例：' + c.name, () => {
    const input = buildInput(c);
    const expectLen = 13 - input.melds.length * 3 + (input.context.selfDraw ? 1 : 0);
    assert.equal(input.hand.length, expectLen, '用例本身的手牌张数写错了');
    const r = calculateFan(input);
    assert.equal(r.valid, true, '应为合法和牌牌型，实际：' + r.reason);
    const map = fanMap(r);
    const sum = r.fans.reduce((a, f) => a + f.value * f.count, 0);
    assert.equal(sum, r.total, 'total 应等于各番之和：' + describe(r));
    if (c.total !== undefined) assert.equal(r.total, c.total, '番数不符：' + describe(r));
    if (c.minTotal !== undefined) assert.ok(r.total >= c.minTotal, '番数偏低：' + describe(r));
    for (const [name, count] of Object.entries(c.include || {})) {
      const value = FAN_VALUES[name];
      assert.equal(map.get(name), value * count, '应有 ' + name + '×' + count + '：' + describe(r));
    }
    for (const name of c.exclude || []) {
      assert.ok(!map.has(name), '不应有 ' + name + '：' + describe(r));
    }
    assert.equal(r.flowerFan, (c.flowers ? c.flowers.trim().split(/\s+/).length : 0), '花牌分不符');
    assert.ok(r.decomposition && Array.isArray(r.decomposition.sets), '缺少拆解');
  });
}

test('同一手牌取总分最高的拆解', () => {
  // 111222333万 456筒 99筒：可拆为三刻（碰碰和方向）或三顺（平和+一色三同顺方向）
  const hand = ids('m1 m1 m1 m2 m2 m2 m3 m3 m3 p4 p5 p6');
  const winTile = ids('p9')[0];
  const r = calculateFan({ hand: [...hand, winTile], winTile, context: { selfDraw: true, seatWind: 0, roundWind: 0 } });
  assert.equal(r.valid, true);
  const map = fanMap(r);
  // 刻子拆法（一色三节高 24 + 三暗刻 16…）分数更高，应被选中；顺子拆法（一色三同顺 24…）列在备选里
  assert.ok(!map.has('一色三同顺'), '应取分数最高的拆解：' + describe(r));
  assert.ok(r.alternatives.some((alt) => alt.fans.some((f) => f.name === '一色三同顺')), '备选拆解里应有一色三同顺');
  for (const alt of r.alternatives) assert.ok(alt.total <= r.total, '备选拆解不应高于最高分');
});

test('不合法输入返回原因而不抛异常', () => {
  const ctx = { selfDraw: true, seatWind: 0, roundWind: 0 };
  const base = { melds: [], flowers: [] };
  const notWin = ids('m1 m2 m3 m4 m5 m6 p1 p2 p3 p4 p5 p6 s5');
  const wrongTile = ids('s9')[0];
  const tooFew = ids('m1 m2 m3 m4 m5 m6 p1 p2 p3 s5');
  const tooMany = ids('m1 m2 m3 m4 m5 m6 p1 p2 p3 p4 p5 p6 s5 s5 s5 s5');
  const withFlower = ids('m1 m2 m3 m4 m5 m6 m7 m8 m9 p1 p2 p3 p5 f1');
  const withMeld = { ...base, melds: [meld('peng', 'p5 p5 p5', 1)] };

  const r1 = calculateFan({ ...base, hand: notWin, winTile: wrongTile, context: ctx });
  assert.equal(r1.valid, false);
  assert.ok(typeof r1.reason === 'string' && r1.reason.length > 0);

  const r2 = calculateFan({ ...base, hand: [...tooFew, tooFew[tooFew.length - 1]], winTile: tooFew[tooFew.length - 1], context: ctx });
  assert.equal(r2.valid, false);

  const r3 = calculateFan({ ...base, hand: tooMany, winTile: tooMany[0], context: ctx });
  assert.equal(r3.valid, false);

  const r4 = calculateFan({ ...base, hand: withFlower, winTile: withFlower[withFlower.length - 2], context: ctx });
  assert.equal(r4.valid, false);

  const r5 = calculateFan({ ...withMeld, hand: notWin, winTile: wrongTile, context: ctx });
  assert.equal(r5.valid, false, '有副露时手牌应为 10 或 11 张');
});
