import test from 'node:test';
import assert from 'node:assert/strict';
import { idOfKind, kindOfId } from '../shared/contract.js';
import { calculateFan, FAN_CATALOG } from '../src/core/fan.js';

// 把牌种列表转成实体牌 id（同种牌依次用 copy 0,1,2,3）
function H(kinds) {
  const cnt = Object.create(null);
  return kinds.map((k) => { const c = cnt[k] || 0; cnt[k] = c + 1; return idOfKind(k, c); });
}
function namesOf(res) { return res.fans.map((f) => f.name); }
const ctxPoint = { selfDraw: false, seatWind: 1, roundWind: 0 };
const ctxSelf = { selfDraw: true, seatWind: 1, roundWind: 0 };

test('FAN_CATALOG 含全部 82 条番种，按番数升序', () => {
  assert.equal(FAN_CATALOG.length, 82);
  for (let i = 1; i < FAN_CATALOG.length; i++) assert.ok(FAN_CATALOG[i].value >= FAN_CATALOG[i - 1].value);
  const map = new Map(FAN_CATALOG.map((f) => [f.name, f.value]));
  assert.equal(map.size, 82);
  const expect = {
    '花牌': 1, '幺九刻': 1, '自摸': 1, '坎张': 1, '无字': 1, '连六': 1, '喜相逢': 1, '缺一门': 1, '明杠': 1, '单钓将': 1, '边张': 1, '一般高': 1, '老少副': 1,
    '平和': 2, '箭刻': 2, '断幺': 2, '圈风刻': 2, '门风刻': 2, '四归一': 2, '门前清': 2, '双同刻': 2, '双暗刻': 2, '暗杠': 2,
    '和绝张': 4, '不求人': 4, '全带幺': 4, '双明杠': 4, '明暗杠': 5,
    '混一色': 6, '三色三步高': 6, '五门齐': 6, '碰碰和': 6, '全求人': 6, '双箭刻': 6, '双暗杠': 6,
    '三色三同顺': 8, '花龙': 8, '抢杠和': 8, '杠上开花': 8, '海底捞月': 8, '无番和': 8, '妙手回春': 8, '三色三节高': 8, '推不倒': 8,
    '大于五': 12, '小于五': 12, '全不靠': 12, '组合龙': 12, '三风刻': 12,
    '清龙': 16, '一色三步高': 16, '三暗刻': 16, '三同刻': 16, '全带五': 16, '三色双龙会': 16,
    '清一色': 24, '七对': 24, '一色三节高': 24, '七星不靠': 24, '全大': 24, '全小': 24, '全中': 24, '一色三同顺': 24, '全双刻': 24,
    '混幺九': 32, '三杠': 32, '一色四步高': 32,
    '一色四节高': 48, '一色四同顺': 48,
    '小三元': 64, '四暗刻': 64, '字一色': 64, '小四喜': 64, '清幺九': 64, '一色双龙会': 64,
    '十三幺': 88, '大三元': 88, '绿一色': 88, '四杠': 88, '大四喜': 88, '九莲宝灯': 88, '连七对': 88,
  };
  for (const [name, value] of Object.entries(expect)) assert.equal(map.get(name), value, name);
  for (const f of FAN_CATALOG) assert.ok(typeof f.description === 'string' && f.description.length > 0);
});

test('平和 + 断幺 + 无字 + 门前清 + 三色三步高', () => {
  const hand = H(['m2', 'm3', 'm4', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's5', 's6', 's7', 's8', 's8']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  // 三色三步高6（345万/456筒/567条）+ 平和2 + 断幺2 + 门前清2 + 无字1
  assert.equal(res.total, 13);
  const names = namesOf(res);
  for (const n of ['平和', '断幺', '无字', '门前清', '三色三步高']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('单钓将')); // 去掉和牌张后还听三筒（345筒 + 456筒），不是单钓
  assert.equal(res.decomposition.form, 'standard');
  assert.equal(res.flowerFan, 0);
});

test('13 张手牌配合和牌张同样可算', () => {
  const hand14 = H(['m2', 'm3', 'm4', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's5', 's6', 's7', 's8', 's8']);
  const hand13 = hand14.slice(0, 13);
  const res = calculateFan({ hand: hand13, winTile: hand14[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.total, 13);
});

test('七对：不计不求人、单钓将', () => {
  const hand = H(['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p4', 'p4', 'p5', 'p5', 'p6', 'p6', 'z1', 'z1']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'seven-pairs');
  assert.equal(res.decomposition.sets.length, 7);
  assert.equal(res.total, 27); // 七对24 + 门前清2 + 缺一门1
  const names = namesOf(res);
  assert.ok(names.includes('七对'));
  assert.ok(names.includes('缺一门')); // 恰好两门序数牌
  assert.ok(!names.includes('单钓将'));
  assert.ok(!names.includes('不求人'));
  // 自摸时不计不求人
  const res2 = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(res2.total, 26); // 七对24 + 自摸1 + 缺一门1
  assert.ok(!namesOf(res2).includes('不求人'));
});

test('十三幺：不计五门齐、不求人、单钓将', () => {
  const kinds = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', 'm1'];
  const hand = H(kinds);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'thirteen-orphans');
  assert.equal(res.decomposition.sets.length, 1);
  assert.equal(res.decomposition.sets[0].type, 'special');
  assert.equal(res.decomposition.sets[0].tiles.length, 14);
  assert.equal(res.decomposition.sets[0].concealed, true);
  assert.equal(res.total, 90); // 88 + 门前清2
  assert.equal(namesOf(res).includes('五门齐'), false);
  const resSelf = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(resSelf.total, 89); // 88 + 自摸1
  assert.equal(namesOf(resSelf).includes('不求人'), false);
});

test('大三元不计箭刻', () => {
  const hand = H(['z5', 'z5', 'z5', 'z6', 'z6', 'z6', 'z7', 'z7', 'z7', 'm1', 'm2', 'm3', 'z1', 'z1']);
  const res = calculateFan({ hand, winTile: hand[11], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('大三元'));
  assert.ok(!names.includes('箭刻'));
  assert.ok(names.includes('三暗刻'));
  assert.ok(!names.includes('小三元'));
});

test('大四喜不计圈风刻、门风刻、三风刻、碰碰和', () => {
  const hand = H(['z1', 'z1', 'z1', 'z2', 'z2', 'z2', 'z3', 'z3', 'z3', 'z4', 'z4', 'z4', 'z5', 'z5']);
  const res = calculateFan({ hand, winTile: hand[13], context: { selfDraw: false, seatWind: 0, roundWind: 0 } });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('大四喜'));
  assert.ok(names.includes('字一色'));
  assert.ok(names.includes('四暗刻'));
  assert.ok(!names.includes('缺一门')); // 字一色没有序数牌，不计缺一门
  for (const n of ['圈风刻', '门风刻', '三风刻', '碰碰和', '箭刻']) assert.ok(!names.includes(n), n);
});

test('小三元不计箭刻；小四喜不计三风刻', () => {
  const h1 = H(['z5', 'z5', 'z5', 'z6', 'z6', 'z6', 'z7', 'z7', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
  const r1 = calculateFan({ hand: h1, winTile: h1[12], context: ctxPoint });
  assert.equal(r1.valid, true);
  const n1 = namesOf(r1);
  assert.ok(n1.includes('小三元'));
  assert.ok(!n1.includes('箭刻'));
  assert.ok(!n1.includes('双箭刻')); // 小三元不计箭刻与双箭刻
  const h2 = H(['z1', 'z1', 'z1', 'z2', 'z2', 'z2', 'z3', 'z3', 'z3', 'z4', 'z4', 'p5', 'p6', 'p7']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  const n2 = namesOf(r2);
  assert.ok(n2.includes('小四喜'));
  assert.ok(!n2.includes('三风刻'));
});

test('四暗刻不计门前清、碰碰和；清一色不计无字', () => {
  const hand = H(['m1', 'm1', 'm1', 'm3', 'm3', 'm3', 'm5', 'm5', 'm5', 'm7', 'm7', 'm7', 'm9', 'm9']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('四暗刻'));
  assert.ok(names.includes('清一色'));
  assert.ok(!names.includes('门前清'));
  assert.ok(!names.includes('碰碰和'));
  assert.ok(!names.includes('无字'));
  assert.ok(!names.includes('缺一门')); // 只有一门序数牌，不计缺一门
  assert.ok(!names.includes('单钓将')); // 还听八万（七八九万 + 七七万将），不是单钓
  // 四暗刻64 + 清一色24 + 幺九刻1
  assert.equal(res.total, 89);
});

test('推不倒不计缺一门（七对拆解分更高时取七对）', () => {
  const hand = H(['p1', 'p1', 'p2', 'p2', 'p3', 'p3', 's4', 's4', 's5', 's5', 's6', 's6', 'z7', 'z7']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'seven-pairs');
  assert.equal(res.total, 34); // 七对24 + 推不倒8 + 门前清2
  const names = namesOf(res);
  assert.ok(names.includes('推不倒'));
  assert.ok(!names.includes('缺一门'));
  assert.ok(res.alternatives.length >= 1);
  assert.ok(res.alternatives[0].total < res.total);
});

test('全不靠 / 七星不靠', () => {
  const h1 = H(['z1', 'z2', 'z3', 'z4', 'z5', 'm1', 'm4', 'm7', 'p2', 'p5', 'p8', 's3', 's6', 's9']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.equal(r1.decomposition.form, 'lesser-honors-knitted');
  assert.equal(r1.decomposition.sets.length, 1);
  assert.equal(r1.decomposition.sets[0].type, 'special');
  assert.equal(r1.decomposition.sets[0].tiles.length, 14);
  assert.equal(r1.total, 14); // 全不靠12 + 门前清2
  assert.ok(namesOf(r1).includes('全不靠'));
  assert.ok(!namesOf(r1).includes('五门齐'));
  const h2 = H(['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', 'm1', 'm4', 'm7', 'p2', 'p5', 's3', 's6']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.equal(r2.decomposition.form, 'greater-honors-knitted');
  assert.equal(r2.decomposition.sets.length, 1);
  assert.equal(r2.decomposition.sets[0].type, 'special');
  assert.equal(r2.decomposition.sets[0].tiles.length, 14);
  assert.equal(r2.total, 26); // 七星不靠24 + 门前清2
  assert.ok(namesOf(r2).includes('七星不靠'));
  assert.ok(!namesOf(r2).includes('全不靠'));
});

test('组合龙：九张组合龙牌 + 一组面子 + 将', () => {
  const hand = H(['m1', 'm4', 'm7', 'p2', 'p5', 'p8', 's3', 's6', 's9', 'm1', 'm2', 'm3', 'p5', 'p5']);
  const win = hand[11]; // m3
  const res = calculateFan({ hand, winTile: win, context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'standard');
  assert.equal(res.decomposition.sets.length, 3);
  assert.equal(res.decomposition.sets[0].type, 'knitted');
  assert.equal(res.decomposition.sets[0].tiles.length, 9);
  assert.equal(res.decomposition.sets[0].concealed, true);
  assert.equal(res.decomposition.sets[1].type, 'chow');
  assert.equal(res.decomposition.sets[2].type, 'pair');
  const names = namesOf(res);
  assert.ok(names.includes('组合龙'));
  assert.ok(names.includes('无字'));
  assert.ok(names.includes('边张'));
  assert.equal(res.total, 16); // 组合龙12 + 门前清2 + 无字1 + 边张1
});

test('和牌张判定：坎张 / 边张', () => {
  // 234 456 789 m + 123p + 55p，和 3m：坎张
  const h1 = H(['m2', 'm3', 'm4', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const r1 = calculateFan({ hand: h1, winTile: h1[1], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('坎张'));
  assert.ok(!namesOf(r1).includes('边张'));
  assert.ok(!namesOf(r1).includes('单钓将'));
  // 123 456 789 m + 123p + 55p，和 3m：边张
  const h2 = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const r2 = calculateFan({ hand: h2, winTile: h2[2], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.ok(namesOf(r2).includes('边张'));
  assert.ok(!namesOf(r2).includes('坎张'));
});

test('和牌张判定：4556 和 5 算坎张；45567 和 6 不算坎张', () => {
  const h1 = H(['m4', 'm5', 'm5', 'm6', 'p1', 'p2', 'p3', 'p7', 'p8', 'p9', 's1', 's1', 's1', 'm5']);
  const win1 = h1[13];
  assert.equal(kindOfId(win1), 'm5');
  const r1 = calculateFan({ hand: h1, winTile: win1, context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('坎张'));
  assert.ok(!namesOf(r1).includes('单钓将'));
  const h2 = H(['m4', 'm5', 'm5', 'm6', 'm6', 'm7', 'p1', 'p2', 'p3', 'p9', 'p9', 's1', 's1', 's1']);
  const win2 = h2[4];
  assert.equal(kindOfId(win2), 'm6');
  const r2 = calculateFan({ hand: h2, winTile: win2, context: ctxPoint });
  assert.equal(r2.valid, true);
  const n2 = namesOf(r2);
  assert.ok(!n2.includes('坎张'));
  assert.ok(!n2.includes('边张'));
  assert.ok(!n2.includes('单钓将'));
});

test('花牌分单独计算，不计入总番', () => {
  const hand = H(['m2', 'm3', 'm4', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's5', 's6', 's7', 's8', 's8']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint, flowers: [136, 137, 138] });
  assert.equal(res.valid, true);
  assert.equal(res.flowerFan, 3);
  assert.equal(res.total, 13);
  assert.ok(!namesOf(res).includes('花牌'));
});

test('不合法输入返回 valid:false 与中文原因，不抛异常', () => {
  const bad1 = calculateFan({ hand: H(['m1', 'm2', 'm4', 'm5', 'm7', 'm8', 'p1', 'p3', 'p5', 'p7', 'p9', 's2', 's4', 's6']), winTile: 0, context: ctxPoint });
  assert.equal(bad1.valid, false);
  assert.ok(typeof bad1.reason === 'string' && bad1.reason.length > 0);
  assert.equal(bad1.total, 0);
  assert.equal(bad1.decomposition, null);
  const h = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const bad2 = calculateFan({ hand: h, winTile: idOfKind('z7', 0), context: ctxPoint });
  assert.equal(bad2.valid, false);
  assert.ok(bad2.reason.includes('和牌张'));
  const five = [idOfKind('m1', 0), idOfKind('m1', 1), idOfKind('m1', 2), idOfKind('m1', 3), idOfKind('m1', 0)];
  const bad3 = calculateFan({ hand: five.concat(H(['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1'])), winTile: 0, context: ctxPoint });
  assert.equal(bad3.valid, false);
  assert.ok(bad3.reason.includes('4 张'));
  assert.equal(calculateFan(null).valid, false);
  assert.equal(calculateFan({ hand: 'x', winTile: 0 }).valid, false);
  const bad4 = calculateFan({ hand: H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']), winTile: 0, flowers: [0] });
  assert.equal(bad4.valid, false);
});

test('缺一门：恰好两门序数牌才计（清一色 / 混一色不计）', () => {
  // 清一色：只有一门序数牌
  const h1 = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm1', 'm2', 'm3', 'm5', 'm5']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('清一色'));
  assert.ok(!namesOf(r1).includes('缺一门'));
  // 混一色：一门序数牌 + 字牌
  const h2 = H(['z5', 'z5', 'z5', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'z1', 'z1']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.ok(namesOf(r2).includes('混一色'));
  assert.ok(!namesOf(r2).includes('缺一门'));
});

test('箭刻 / 双箭刻 / 小三元 / 大三元 互斥计法', () => {
  // 1 副箭刻 → 箭刻
  const h1 = H(['z5', 'z5', 'z5', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p5', 'p5']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('箭刻'));
  assert.ok(!namesOf(r1).includes('双箭刻'));
  // 恰好 2 副箭刻且非箭牌作将 → 双箭刻，不计箭刻
  const h2 = H(['z5', 'z5', 'z5', 'z6', 'z6', 'z6', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'z1', 'z1']);
  const r2 = calculateFan({ hand: h2, winTile: h2[11], context: ctxPoint });
  assert.equal(r2.valid, true);
  const n2 = namesOf(r2);
  assert.ok(n2.includes('双箭刻'));
  assert.ok(!n2.includes('箭刻'));
  assert.ok(!n2.includes('小三元'));
  assert.ok(n2.includes('双暗刻'));
  assert.ok(n2.includes('混一色'));
  assert.ok(!n2.includes('缺一门')); // 混一色只有一门序数牌
  // 双箭刻6 + 门前清2 + 混一色6 + 幺九刻2 + 连六1 + 双暗刻2
  assert.equal(r2.total, 19);
});

test('清幺九：四副一、九刻子 + 将牌可为字牌；不计混幺九', () => {
  const hand = H(['m1', 'm1', 'm1', 'm9', 'm9', 'm9', 'p1', 'p1', 'p1', 'p9', 'p9', 'p9', 'z1', 'z1']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('清幺九'));
  assert.ok(!names.includes('混幺九'));
  assert.ok(!names.includes('碰碰和'));
  assert.ok(!names.includes('双同刻'));
  assert.ok(names.includes('四暗刻'));
  assert.ok(names.includes('全带幺'));
  assert.ok(names.includes('缺一门'));
  // 清幺九64 + 四暗刻64 + 全带幺4 + 幺九刻4 + 缺一门1 + 单钓将1
  assert.equal(res.total, 138);
  // 将牌是二～八序数牌时不成清幺九
  const h2 = H(['m1', 'm1', 'm1', 'm9', 'm9', 'm9', 'p1', 'p1', 'p1', 'p9', 'p9', 'p9', 'm5', 'm5']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.ok(!namesOf(r2).includes('清幺九'));
  assert.ok(!namesOf(r2).includes('混幺九'));
});

test('三色三步高：三门顺子起点依次递增 1', () => {
  const hand = H(['m1', 'm2', 'm3', 'p2', 'p3', 'p4', 's3', 's4', 's5', 's7', 's8', 's9', 'z1', 'z1']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('三色三步高'));
  assert.ok(names.includes('门前清'));
  assert.ok(names.includes('单钓将'));
  assert.equal(res.total, 9); // 三色三步高6 + 门前清2 + 单钓将1
});

test('一色三步高 / 一色四步高：每一步增 1 或 2 均可', () => {
  // 123、234、456（+1、+2），789p + 99p 和 9p（另可和 6p，非单钓）
  const h1 = H(['m1', 'm2', 'm3', 'm2', 'm3', 'm4', 'm4', 'm5', 'm6', 'p7', 'p8', 'p9', 'p9', 'p9']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('一色三步高'));
  assert.ok(!namesOf(r1).includes('单钓将'));
  // 一色三步高16 + 门前清2 + 平和2 + 无字1 + 连六1 + 缺一门1
  assert.equal(r1.total, 23);
  // 123、234、456、567（+1、+2、+1）
  const h2 = H(['m1', 'm2', 'm3', 'm2', 'm3', 'm4', 'm4', 'm5', 'm6', 'm5', 'm6', 'm7', 'p9', 'p9']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.ok(namesOf(r2).includes('一色四步高'));
  assert.ok(namesOf(r2).includes('一色三步高'));
});
