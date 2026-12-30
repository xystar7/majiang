import test from 'node:test';
import assert from 'node:assert/strict';
import { idOfKind, kindOfId } from '../shared/contract.js';
import { calculateFan, FAN_CATALOG } from '../src/core/fan.js';

const W = (s) => '独听\u30fb' + s;
const WAIT_EDGE = W('边张');
const WAIT_CLOSED = W('嵌张');
const WAIT_SINGLE = W('单钓');

// 把牌种列表转成实体牌 id（同种牌依次用 copy 0,1,2,3）
function H(kinds) {
  const cnt = Object.create(null);
  return kinds.map((k) => { const c = cnt[k] || 0; cnt[k] = c + 1; return idOfKind(k, c); });
}
/** 'm1 m2' -> 牌 id 列表 */
function ids(spec) {
  return H(String(spec).trim().split(/\s+/).filter(Boolean));
}
/** 构造副露。mode: chi | peng | ming | an | bu */
function meld(mode, spec, fromSeat = -1) {
  const tiles = ids(spec);
  const type = mode === 'chi' ? 'chi' : mode === 'peng' ? 'peng' : 'gang';
  const exposed = mode === 'chi' || mode === 'peng' || mode === 'ming';
  return { type, mode, tiles, fromSeat, claimedId: exposed ? tiles[tiles.length - 1] : -1 };
}
function namesOf(res) { return res.fans.map((f) => f.name); }
function hitOf(res, name) { return res.fans.find((f) => f.name === name) || null; }

const ctxPoint = { selfDraw: false, seatWind: 1, roundWind: 0 };
const ctxSelf = { selfDraw: true, seatWind: 1, roundWind: 0 };

test('FAN_CATALOG 含全部 87 条番种，按番数升序', () => {
  assert.equal(FAN_CATALOG.length, 87);
  for (let i = 1; i < FAN_CATALOG.length; i++) assert.ok(FAN_CATALOG[i].value >= FAN_CATALOG[i - 1].value);
  const map = new Map(FAN_CATALOG.map((f) => [f.name, f.value]));
  assert.equal(map.size, 87);
  const expect = {
    '一般高': 1, '喜相逢': 1, '连六': 1, '老少副': 1, '幺九刻': 1, '明杠': 1, '缺一门': 1, '无字': 1,
    [WAIT_EDGE]: 1, [WAIT_CLOSED]: 1, [WAIT_SINGLE]: 1, '自摸': 1, '花牌': 1,
    '箭刻': 2, '圈风刻': 2, '门风刻': 2, '门前清': 2, '平和': 2, '四归一': 2, '双同刻': 2, '双暗刻': 2, '暗杠': 2, '断幺': 2,
    '全带幺': 4, '不求人': 4, '双明杠': 4, '和绝张': 4,
    '明暗杠': 5,
    '碰碰和': 6, '混一色': 6, '三色三步高': 6, '五门齐': 6, '全求人': 6, '双暗杠': 6, '双箭刻': 6,
    '花龙': 8, '推不倒': 8, '三色三同顺': 8, '三色三节高': 8, '无番和': 8, '妙手回春': 8, '海底捞月': 8, '杠上开花': 8, '抢杠和': 8,
    '天和': 8, '地和': 8, '人和': 8,
    '全不靠': 12, '组合龙': 12, '大于五': 12, '小于五': 12, '三风刻': 12,
    '清龙': 16, '三色双龙会': 16, '一色三步高': 16, '一色三连环': 16, '全带五': 16, '三同刻': 16, '三暗刻': 16,
    '七对': 24, '七星不靠': 24, '全双刻': 24, '清一色': 24, '一色三同顺': 24, '一色三节高': 24, '全大': 24, '全中': 24, '全小': 24,
    '一色四步高': 32, '一色四连环': 32, '三杠': 32, '混幺九': 32,
    '一色四同顺': 48, '一色四节高': 48,
    '清幺九': 64, '小四喜': 64, '小三元': 64, '字一色': 64, '四暗刻': 64, '一色双龙会': 64,
    '大四喜': 88, '大三元': 88, '绿一色': 88, '九莲宝灯': 88, '四杠': 88, '连七对': 88, '十三幺': 88,
  };
  for (const [name, value] of Object.entries(expect)) assert.equal(map.get(name), value, name);
  for (const old of ['坎张', '边张', '单钓将']) assert.equal(map.has(old), false, '旧番名不应保留：' + old);
  for (const f of FAN_CATALOG) assert.ok(typeof f.description === 'string' && f.description.length > 0, f.name);
});

test('三色三步高 + 平和 + 断幺 + 门前清（断幺不计无字；还听 s5 属多面听，不计独听）', () => {
  const hand = H(['m2', 'm3', 'm4', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's5', 's6', 's7', 's8', 's8']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  for (const n of ['三色三步高', '平和', '断幺', '门前清']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('无字')); // 断幺不计无字
  for (const n of [WAIT_EDGE, WAIT_CLOSED, WAIT_SINGLE]) assert.ok(!names.includes(n), n); // 还听 s5，多面听
  // 三色三步高 6 + 平和 2 + 断幺 2 + 门前清 2
  assert.equal(res.total, 12);
  assert.equal(res.decomposition.form, 'standard');
  assert.equal(res.flowerFan, 0);
});

test('13 张手牌配合和牌张同样可算', () => {
  const hand14 = H(['m2', 'm3', 'm4', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's5', 's6', 's7', 's8', 's8']);
  const hand13 = hand14.slice(0, 13);
  const res = calculateFan({ hand: hand13, winTile: hand14[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.total, 12); // 与 14 张手牌同分（三色三步高 6 + 平和 2 + 断幺 2 + 门前清 2）
});

test('花牌分单独计算，不计入总番', () => {
  const hand = H(['m2', 'm3', 'm4', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's5', 's6', 's7', 's8', 's8']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint, flowers: [136, 137, 138] });
  assert.equal(res.valid, true);
  assert.equal(res.flowerFan, 3);
  assert.equal(res.total, 12);
  assert.ok(!namesOf(res).includes('花牌'));
});

test('七对：点和不计门前清、自摸不计不求人，且不存在独听・单钓', () => {
  const hand = H(['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p4', 'p4', 'p5', 'p5', 'p6', 'p6', 'z1', 'z1']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'seven-pairs');
  assert.equal(res.decomposition.sets.length, 7);
  const names = namesOf(res);
  assert.ok(names.includes('七对'));
  assert.ok(names.includes('缺一门'));
  assert.ok(!names.includes('门前清'));
  assert.ok(!names.includes('不求人'));
  assert.ok(!names.includes(WAIT_SINGLE));
  assert.ok(!names.includes(WAIT_EDGE));
  assert.ok(!names.includes(WAIT_CLOSED));
  assert.equal(res.total, 25); // 七对 24 + 缺一门 1
  const res2 = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(res2.total, 26); // 七对 24 + 自摸 1 + 缺一门 1
  assert.ok(!namesOf(res2).includes('不求人'));
  assert.ok(namesOf(res2).includes('自摸'));
});

test('十三幺：点和不计门前清、自摸不计不求人；不计混幺九、五门齐', () => {
  const hand = H(['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', 'm1']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'thirteen-orphans');
  assert.equal(res.decomposition.sets.length, 1);
  assert.equal(res.decomposition.sets[0].type, 'special');
  assert.equal(res.decomposition.sets[0].tiles.length, 14);
  assert.equal(res.decomposition.sets[0].concealed, true);
  assert.equal(res.total, 88); // 十三幺 88（门前清不计）
  assert.equal(namesOf(res).includes('五门齐'), false);
  assert.equal(namesOf(res).includes('门前清'), false);
  const resSelf = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(resSelf.total, 89); // 88 + 自摸 1
  assert.equal(namesOf(resSelf).includes('不求人'), false);
  assert.equal(namesOf(resSelf).includes('混幺九'), false);
});

test('全不靠 / 七星不靠：不计门前清 / 不求人；含九张组合龙牌时组合龙与全不靠同时计', () => {
  const h1 = H(['z1', 'z2', 'z3', 'z4', 'z5', 'm1', 'm4', 'm7', 'p2', 'p5', 'p8', 's3', 's6', 's9']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.equal(r1.decomposition.form, 'lesser-honors-knitted');
  assert.equal(r1.total, 24); // 全不靠 12 + 组合龙 12（不计五门齐、门前清）
  assert.ok(namesOf(r1).includes('全不靠'));
  assert.ok(namesOf(r1).includes('组合龙'));
  assert.ok(!namesOf(r1).includes('五门齐'));
  assert.ok(!namesOf(r1).includes('门前清'));
  const r1s = calculateFan({ hand: h1, winTile: h1[13], context: ctxSelf });
  assert.equal(r1s.total, 25); // 全不靠 12 + 组合龙 12 + 自摸 1（不求人被全不靠抑制，自摸照计）
  assert.ok(namesOf(r1s).includes('自摸'));
  assert.ok(!namesOf(r1s).includes('不求人'));

  const h2 = H(['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', 'm1', 'm4', 'm7', 'p2', 'p5', 's3', 's6']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.equal(r2.decomposition.form, 'greater-honors-knitted');
  assert.equal(r2.total, 24); // 七星不靠 24（不计全不靠、五门齐、门前清；只有七张序数牌，不含组合龙）
  assert.ok(namesOf(r2).includes('七星不靠'));
  assert.ok(!namesOf(r2).includes('全不靠'));
  assert.ok(!namesOf(r2).includes('组合龙'));
  const r2s = calculateFan({ hand: h2, winTile: h2[13], context: ctxSelf });
  assert.equal(r2s.total, 25); // 24 + 自摸 1
  assert.ok(namesOf(r2s).includes('自摸'));
});

test('组合龙：九张组合龙牌 + 一组面子 + 将，基本型仍可计独听・边张', () => {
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
  assert.ok(names.includes(WAIT_EDGE));
  assert.equal(res.total, 16); // 组合龙 12 + 门前清 2 + 无字 1 + 独听・边张 1
});

test('严格独听・嵌张：234 万和 3 万', () => {
  const h1 = H(['m2', 'm3', 'm4', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const r1 = calculateFan({ hand: h1, winTile: h1[1], context: ctxPoint });
  assert.equal(r1.valid, true);
  const n1 = namesOf(r1);
  assert.ok(n1.includes(WAIT_CLOSED));
  assert.ok(!n1.includes(WAIT_EDGE));
  assert.ok(!n1.includes(WAIT_SINGLE));
  // 平和 2 + 无字 1 + 缺一门 1 + 门前清 2 + 独听・嵌张 1 + 连六 1
  assert.equal(r1.total, 7); // 平和 2 + 缺一门 1 + 门前清 2 + 独听・嵌张 1 + 连六 1
});

test('严格独听：边张优先于嵌张（123 与 234 同时存在时取边张）', () => {
  const hand = H(['m1', 'm2', 'm3', 'm2', 'm3', 'm4', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[2], context: ctxPoint }); // 和 m3
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes(WAIT_EDGE));
  assert.ok(!names.includes(WAIT_CLOSED));
  assert.ok(names.includes('三色三同顺')); // m123 / p123 / s123
  assert.ok(!names.includes('喜相逢'));      // 三色三同顺不计喜相逢
  assert.equal(res.total, 13); // 三色三同顺 8 + 平和 2 + 门前清 2 + 独听・边张 1（平和不计无字）
});

test('独听・边张：123 456 789 万 + 123 筒 + 55 筒，和 3 万；清龙不计连六、老少副', () => {
  const hand = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[2], context: ctxPoint }); // 和 m3
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes(WAIT_EDGE));
  assert.ok(!names.includes(WAIT_CLOSED));
  assert.ok(names.includes('清龙'));
  assert.ok(!names.includes('连六'));
  assert.ok(!names.includes('老少副'));
  assert.ok(names.includes('喜相逢')); // 清龙存在时四个小顺子番合计最多 1 个，按优先级取喜相逢
  assert.equal(res.total, 23); // 清龙 16 + 喜相逢 1 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・边张 1（平和不计无字）
});

test('严格独听：4556 和 5 算嵌张；45567 和 6 是多面听，不计', () => {
  const h1 = H(['m4', 'm5', 'm5', 'm6', 'p1', 'p2', 'p3', 'p7', 'p8', 'p9', 's1', 's1', 's1', 'm5']);
  const win1 = h1[13];
  assert.equal(kindOfId(win1), 'm5');
  const r1 = calculateFan({ hand: h1, winTile: win1, context: ctxPoint });
  assert.equal(r1.valid, true);
  const n1 = namesOf(r1);
  assert.ok(n1.includes(WAIT_CLOSED));
  assert.ok(!n1.includes(WAIT_SINGLE));
  assert.ok(n1.includes('幺九刻'));
  assert.ok(n1.includes('老少副'));
  assert.equal(r1.total, 6); // 无字 1 + 门前清 2 + 幺九刻 1 + 老少副 1 + 独听・嵌张 1

  const h2 = H(['m4', 'm5', 'm5', 'm6', 'm6', 'm7', 'p1', 'p2', 'p3', 'p9', 'p9', 's1', 's1', 's1']);
  const win2 = h2[4];
  assert.equal(kindOfId(win2), 'm6');
  const r2 = calculateFan({ hand: h2, winTile: win2, context: ctxPoint });
  assert.equal(r2.valid, true);
  const n2 = namesOf(r2);
  assert.ok(!n2.includes(WAIT_CLOSED));
  assert.ok(!n2.includes(WAIT_EDGE));
  assert.ok(!n2.includes(WAIT_SINGLE));
});

test('严格独听：已用满 4 张、形式上仍在听的牌也算多面听', () => {
  const hand = H(['m1', 'm2', 'm3', 'm3', 'm3', 'm3', 'm4', 'm5', 'p4', 'p5', 'p6', 's9', 's9', 's9']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint }); // 和 s9（另一面形式听 5 张 m3）
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(!names.includes(WAIT_SINGLE));
  assert.ok(!names.includes(WAIT_EDGE));
  assert.ok(!names.includes(WAIT_CLOSED));
  assert.ok(names.includes('四归一')); // m3 四张
});

test('幺九刻：箭刻 / 圈风刻 / 门风刻 / 三风刻 的刻子不计幺九刻', () => {
  // 箭刻的那副刻子不计幺九刻
  const h1 = H(['z5', 'z5', 'z5', 'm1', 'm2', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'm9', 'm9']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('箭刻'));
  assert.ok(!namesOf(r1).includes('幺九刻'));
  // 圈风刻的那副风刻不计幺九刻（圈风东、门风南）
  const h2 = H(['z1', 'z1', 'z1', 'm1', 'm2', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'p9', 'p9']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: { selfDraw: false, seatWind: 1, roundWind: 0 } });
  assert.equal(r2.valid, true);
  assert.ok(namesOf(r2).includes('圈风刻'));
  assert.ok(!namesOf(r2).includes('门风刻'));
  assert.ok(!namesOf(r2).includes('幺九刻'));
  // 三风刻的三副风刻不计幺九刻，圈风刻 / 门风刻可另计
  const h3 = H(['z1', 'z1', 'z1', 'z2', 'z2', 'z2', 'z3', 'z3', 'z3', 'm1', 'm2', 'm3', 'm5', 'm5']);
  const r3 = calculateFan({ hand: h3, winTile: h3[13], context: { selfDraw: false, seatWind: 1, roundWind: 0 } });
  assert.equal(r3.valid, true);
  const n3 = namesOf(r3);
  assert.ok(n3.includes('三风刻'));
  assert.ok(n3.includes('圈风刻'));
  assert.ok(n3.includes('门风刻'));
  assert.ok(n3.includes('三暗刻'));
  assert.ok(!n3.includes('幺九刻'));
});

test('幺九刻：字一色 / 混幺九 / 清幺九 成立时不计任何幺九刻', () => {
  const h1 = H(['z1', 'z1', 'z1', 'z2', 'z2', 'z2', 'z5', 'z5', 'z5', 'z6', 'z6', 'z6', 'z7', 'z7']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  const n1 = namesOf(r1);
  assert.ok(n1.includes('字一色'));
  assert.ok(n1.includes('小三元')); // 两副箭刻 + 第三种箭牌作将
  assert.ok(n1.includes('四暗刻'));
  assert.ok(n1.includes('圈风刻'));
  assert.ok(n1.includes('门风刻'));
  assert.ok(n1.includes(WAIT_SINGLE));
  for (const n of ['幺九刻', '全带幺', '箭刻', '双箭刻', '大三元', '碰碰和', '门前清']) assert.ok(!n1.includes(n), n);

  const h2 = H(['m1', 'm1', 'm1', 'm9', 'm9', 'm9', 'p1', 'p1', 'p1', 'p9', 'p9', 'p9', 'z5', 'z5']);
  const r2 = calculateFan({ hand: h2, winTile: h2[13], context: ctxPoint });
  assert.equal(r2.valid, true);
  const n2 = namesOf(r2);
  assert.ok(n2.includes('清幺九'));
  assert.ok(n2.includes('四暗刻'));
  assert.ok(n2.includes(WAIT_SINGLE));
  assert.ok(!n2.includes('幺九刻'));
  assert.ok(!n2.includes('全带幺'));
  assert.ok(!n2.includes('碰碰和'));
  assert.ok(!n2.includes('双同刻'));
  assert.equal(r2.total, 130); // 清幺九 64 + 四暗刻 64 + 缺一门 1 + 独听・单钓 1（门前清被四暗刻不计）
});

test('九莲宝灯：不计清一色 / 无字，减计 1 个幺九刻；自摸不计不求人', () => {
  const hand = H(['m1', 'm1', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm9', 'm9', 'm5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('九莲宝灯'));
  assert.ok(!names.includes('清一色'));
  assert.ok(!names.includes('无字'));
  assert.ok(!names.includes('不求人'));
  assert.ok(names.includes('双暗刻')); // 111 与 999 两副暗刻
  assert.ok(names.includes('自摸'));     // 不求人被九莲宝灯抑制，自摸照计
  const wj = hitOf(res, '幺九刻');
  assert.ok(wj && wj.count === 1, '九莲宝灯应只剩 1 个幺九刻');
  assert.equal(res.total, 92); // 九莲宝灯 88 + 双暗刻 2 + 幺九刻 1 + 自摸 1
});

test('就高不就低：m123×2 + p123×2 + 将 55 本身是七对，七对 26 高于平和方向 9', () => {
  // 同一来源 6 种牌各 2 张，恰好构成 7 个对子：七对 24 + 缺一门 1 + 无字 1 = 26
  const hand = H(['m1', 'm2', 'm3', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'seven-pairs');
  const names = namesOf(res);
  assert.ok(names.includes('七对'));
  assert.ok(names.includes('缺一门'));
  assert.ok(names.includes('无字'));
  for (const n of ['一般高', '喜相逢', '平和', '门前清']) assert.ok(!names.includes(n), n);
  assert.equal(res.total, 26); // 七对 24 + 缺一门 1 + 无字 1
});

test('小顺子番复计：喜相逢×2 + 连六×1（单钓）；连六×2（嵌张）', () => {
  // 万123 / 万456 / 筒123 / 筒456 + 将 条55，和 条5
  const h1 = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 's5', 's5']);
  const r1 = calculateFan({ hand: h1, winTile: h1[13], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.equal(hitOf(r1, '喜相逢').count, 2);
  assert.equal(hitOf(r1, '连六').count, 1);
  assert.ok(namesOf(r1).includes(WAIT_SINGLE));
  assert.equal(r1.total, 8); // 喜相逢 2 + 连六 1 + 平和 2 + 独听・单钓 1 + 门前清 2

  // 万123 / 万456 / 筒345 / 筒678 + 将 条55，和 筒4
  const h2 = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 's5', 's5']);
  const r2 = calculateFan({ hand: h2, winTile: h2[7], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.equal(hitOf(r2, '连六').count, 2);
  assert.ok(namesOf(r2).includes(WAIT_CLOSED));
  assert.equal(r2.total, 7); // 连六 2 + 平和 2 + 独听・嵌张 1 + 门前清 2
});

test('小顺子番复计：全中 + 全带五（一般高×2 + 喜相逢×1）；不求人成立时不计自摸', () => {
  const hand = H(['m4', 'm5', 'm6', 'm4', 'm5', 'm6', 'p4', 'p5', 'p6', 'p4', 'p5', 'p6', 'm5', 'm5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('全中'));
  assert.ok(names.includes('全带五'));
  assert.ok(names.includes('四归一'));
  assert.ok(names.includes('不求人'));
  assert.equal(hitOf(res, '一般高').count, 2);
  assert.equal(hitOf(res, '喜相逢').count, 1);
  assert.ok(!names.includes('自摸'));
  assert.ok(!names.includes('断幺'));
  assert.ok(!names.includes('无字'));
  assert.equal(res.total, 52); // 全中24 + 全带五16 + 四归一2 + 平和2 + 一般高2 + 喜相逢1 + 缺一门1 + 不求人4
});

test('小顺子番复计：大于五（喜相逢×2，678/789 不是连六）', () => {
  const hand = H(['m6', 'm7', 'm8', 'm7', 'm8', 'm9', 'p6', 'p7', 'p8', 'p7', 'p8', 'p9', 'p6', 'p6']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('大于五'));
  assert.ok(names.includes('不求人'));
  assert.equal(hitOf(res, '喜相逢').count, 2);
  assert.ok(!names.includes('连六'));
  assert.ok(!names.includes('自摸'));
  assert.equal(res.total, 21); // 大于五12 + 平和2 + 缺一门1 + 喜相逢2 + 不求人4
});

test('套算一次：4 副顺子最多计 3 个（一般高 + 喜相逢 + 连六）', () => {
  const hand = H(['m1', 'm2', 'm3', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p1', 'p2', 'p3', 'p9', 'p9']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.equal(hitOf(res, '一般高').count, 1);
  assert.equal(hitOf(res, '喜相逢').count, 1);
  assert.equal(hitOf(res, '连六').count, 1);
  assert.ok(!names.includes('老少副'));
  assert.equal(res.total, 9); // 一般高 1 + 喜相逢 1 + 连六 1 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・单钓 1（平和不计无字）
});

test('套算一次：存在三副顺子番时四个小顺子番合计最多 1 个，按优先级取喜相逢', () => {
  // 花龙（m123 / p456 / s789）+ p123 + 将 55
  const hand = H(['m1', 'm2', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'p1', 'p2', 'p3', 's5', 's5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('花龙'));
  assert.equal(hitOf(res, '喜相逢').count, 1); // 优先于连六（p123 + p456）
  assert.ok(!names.includes('连六'));
  assert.ok(!names.includes('一般高'));
  assert.equal(res.total, 14); // 花龙 8 + 喜相逢 1 + 平和 2 + 门前清 2 + 独听・单钓 1（平和不计无字）
});

test('三色三同顺不计喜相逢；三副顺子番每类最多 1 个，小顺子番合计最多 1 个', () => {
  const hand = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[2], context: ctxPoint }); // 和 m3
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('三色三同顺'));
  assert.ok(!names.includes('喜相逢'));
  assert.equal(hitOf(res, '连六').count, 1); // m123 + m456
  assert.ok(names.includes(WAIT_EDGE));
  assert.equal(res.total, 14); // 三色三同顺 8 + 连六 1 + 平和 2 + 门前清 2 + 独听・边张 1（平和不计无字）
});

test('三副顺子番互斥：一色三步高优先于一色三连环', () => {
  // m123 / m234 / m345 / m567：既有步高（1,2,3）也有连环（1,3,5）
  const hand = H(['m1', 'm2', 'm2', 'm3', 'm3', 'm3', 'm4', 'm4', 'm5', 'm5', 'm6', 'm7', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色三步高'));
  assert.ok(!names.includes('一色三连环'));
  assert.equal(hitOf(res, '连六').count, 1); // m234 + m567
  assert.equal(res.total, 23); // 一色三步高 16 + 连六 1 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・单钓 1（平和不计无字）
});

test('一色三连环（起点依次递增 2）', () => {
  const hand = H(['m1', 'm2', 'm3', 'm3', 'm4', 'm5', 'm5', 'm6', 'm7', 'p1', 'p2', 'p3', 'p9', 'p9']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色三连环'));
  assert.ok(!names.includes('一色三步高'));
  assert.equal(hitOf(res, '喜相逢').count, 1); // m123 + p123
  assert.equal(res.total, 23); // 一色三连环 16 + 喜相逢 1 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・单钓 1（平和不计无字）
});

test('一色四步高：不计一色三步高与连六；存在四副顺子番时四个小顺子番都不计', () => {
  const hand = H(['m1', 'm2', 'm3', 'm2', 'm3', 'm4', 'm3', 'm4', 'm5', 'm4', 'm5', 'm6', 'p9', 'p9']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色四步高'));
  assert.ok(!names.includes('一色三步高'));
  assert.ok(!names.includes('连六'));
  assert.equal(res.total, 38); // 一色四步高 32 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・单钓 1（平和不计无字）
});

test('一色四连环：不计一色三连环与老少副', () => {
  const hand = H(['m1', 'm2', 'm3', 'm3', 'm4', 'm5', 'm5', 'm6', 'm7', 'm7', 'm8', 'm9', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色四连环'));
  assert.ok(!names.includes('一色三连环'));
  assert.ok(!names.includes('老少副'));
  assert.ok(names.includes('平和')); // 四副顺子 + 序数牌作将
  assert.equal(res.total, 38); // 一色四连环 32 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・单钓 1（平和不计无字）
});

test('一色双龙会：不计清一色 / 七对 / 平和 / 一般高 / 老少副 / 无字', () => {
  const hand = H(['m1', 'm2', 'm3', 'm1', 'm2', 'm3', 'm7', 'm8', 'm9', 'm7', 'm8', 'm9', 'm5', 'm5']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色双龙会'));
  assert.ok(names.includes('门前清'));
  assert.ok(names.includes(WAIT_SINGLE));
  for (const n of ['清一色', '七对', '平和', '一般高', '老少副', '无字']) assert.ok(!names.includes(n), n);
  assert.equal(res.total, 67); // 64 + 门前清 2 + 独听・单钓 1
});

test('三色双龙会：不计平和 / 老少副 / 喜相逢 / 无字；四副顺子番存在时四个小顺子番都不计', () => {
  const hand = H(['m1', 'm2', 'm3', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p7', 'p8', 'p9', 's5', 's5']);
  const res = calculateFan({ hand, winTile: hand[11], context: ctxSelf }); // 自摸 p9
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('三色双龙会'));
  assert.ok(names.includes('不求人'));
  for (const n of ['平和', '老少副', '喜相逢', '无字', '一般高', '连六', '自摸']) assert.ok(!names.includes(n), n);
  assert.equal(res.total, 20); // 三色双龙会 16 + 不求人 4
});

test('一色四同顺：不计一色三同顺 / 一般高 / 四归一 / 七对', () => {
  const hand = H(['m1', 'm1', 'm1', 'm2', 'm2', 'm2', 'm2', 'm3', 'm3', 'm3', 'm3', 'm5', 'm5', 'm1']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxSelf });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色四同顺'));
  assert.ok(names.includes('清一色'));
  assert.ok(names.includes('平和'));
  assert.ok(names.includes('不求人'));
  for (const n of ['自摸', '一色三同顺', '一般高', '四归一', '七对', '缺一门', '无字']) assert.ok(!names.includes(n), n);
  assert.equal(res.total, 78); // 48 + 24 + 平和 2 + 不求人 4
});

test('推不倒七对：不计缺一门；七对拆解总分高于基本牌型', () => {
  const hand = H(['p1', 'p1', 'p2', 'p2', 'p3', 'p3', 's4', 's4', 's5', 's5', 's6', 's6', 'z7', 'z7']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  assert.equal(res.decomposition.form, 'seven-pairs');
  const names = namesOf(res);
  assert.ok(names.includes('推不倒'));
  assert.ok(!names.includes('缺一门'));
  assert.ok(!names.includes('门前清'));
  assert.equal(res.total, 32); // 七对 24 + 推不倒 8
  assert.ok(res.alternatives.length >= 1);
  assert.ok(res.alternatives[0].total < res.total);
});

test('就高不就低：同一手牌取总分最高的拆解（一色三节高方向优于一色三同顺方向）', () => {
  const hand = H(['m1', 'm1', 'm1', 'm2', 'm2', 'm2', 'm3', 'm3', 'm3', 'p4', 'p5', 'p6', 'p9', 'p9']);
  const res = calculateFan({ hand, winTile: hand[13], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('一色三节高'));
  assert.ok(names.includes('三暗刻'));
  assert.ok(!names.includes('一色三同顺'));
  assert.equal(res.total, 46); // 一色三节高 24 + 三暗刻 16 + 幺九刻 1 + 缺一门 1 + 无字 1 + 门前清 2 + 独听・单钓 1
  assert.ok(res.alternatives.some((alt) => alt.fans.some((f) => f.name === '一色三同顺')));
  for (const alt of res.alternatives) assert.ok(alt.total <= res.total);
});

test('杠系列：杠数 1 时明杠(1) 或 暗杠(2) 只取一个', () => {
  const hand = H(['m1', 'm2', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'z1', 'z1']);
  const winTile = idOfKind('m3', 0);
  const r1 = calculateFan({ hand, winTile, melds: [meld('ming', 'm5 m5 m5 m5', 3)], context: ctxPoint });
  assert.equal(r1.valid, true);
  assert.ok(namesOf(r1).includes('明杠'));
  assert.ok(!namesOf(r1).includes('暗杠'));
  assert.ok(namesOf(r1).includes('花龙'));
  assert.ok(!namesOf(r1).includes('门前清'));
  assert.ok(namesOf(r1).includes(WAIT_EDGE));
  assert.equal(r1.total, 10); // 花龙 8 + 明杠 1 + 独听・边张 1

  const r2 = calculateFan({ hand, winTile, melds: [meld('an', 'm5 m5 m5 m5')], context: ctxPoint });
  assert.equal(r2.valid, true);
  assert.ok(namesOf(r2).includes('暗杠'));
  assert.ok(!namesOf(r2).includes('明杠'));
  assert.ok(namesOf(r2).includes('门前清'));
  assert.equal(r2.total, 13); // 花龙 8 + 暗杠 2 + 门前清 2 + 独听・边张 1
});

test('杠系列与暗刻系列各取一个：双暗杠 + 双暗刻', () => {
  const hand = H(['m2', 'm3', 'm4', 'p5', 'p6', 'p7', 's9', 's9']);
  const melds = [meld('an', 'm1 m1 m1 m1'), meld('an', 'm9 m9 m9 m9')];
  const res = calculateFan({ hand, winTile: hand[7], melds, context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('双暗杠'));
  assert.ok(names.includes('双暗刻'));
  assert.ok(!names.includes('暗杠'));
  assert.equal(hitOf(res, '幺九刻').count, 2);
  assert.equal(res.total, 14); // 双暗杠 6 + 双暗刻 2 + 门前清 2 + 幺九刻 2 + 无字 1 + 独听・单钓 1
});

test('三杠 + 三暗刻（暗杠计入暗刻数）', () => {
  const hand = H(['s3', 's3', 's3', 's7', 's7']);
  const melds = [meld('an', 'm1 m1 m1 m1'), meld('an', 'm9 m9 m9 m9'), meld('ming', 'p5 p5 p5 p5', 3)];
  const res = calculateFan({ hand, winTile: hand[4], melds, context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('三杠'));
  assert.ok(names.includes('三暗刻'));
  assert.ok(names.includes('碰碰和'));
  assert.ok(!names.includes('双暗刻'));
  assert.ok(!names.includes('双暗杠'));
  assert.ok(!names.includes('门前清'));
  assert.equal(res.total, 58); // 三杠 32 + 三暗刻 16 + 碰碰和 6 + 幺九刻 2 + 无字 1 + 独听・单钓 1
});

test('四杠：不计碰碰和与独听・单钓；清幺九不计混幺九、幺九刻与全带幺', () => {
  const hand = H(['z1', 'z1']);
  const melds = [meld('ming', 'm1 m1 m1 m1', 2), meld('ming', 'm9 m9 m9 m9', 2), meld('ming', 'p1 p1 p1 p1', 2), meld('an', 's1 s1 s1 s1')];
  const res = calculateFan({ hand, winTile: hand[0], melds, context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('四杠'));
  assert.ok(names.includes('清幺九'));
  assert.ok(names.includes('三同刻')); // 万1 / 筒1 / 条1
  for (const n of ['混幺九', '碰碰和', '幺九刻', '全带幺', WAIT_SINGLE, '三杠', '明杠', '暗杠']) assert.ok(!names.includes(n), n);
  assert.equal(res.total, 168); // 四杠 88 + 清幺九 64 + 三同刻 16
});

test('无番和：除花牌外数不出任何番种', () => {
  const hand = H(['m2', 'm3', 'm4', 'p6', 'p7', 'p8', 's3', 's4', 'z5', 'z5']);
  const res = calculateFan({ hand, winTile: idOfKind('s5', 0), melds: [meld('peng', 'p5 p5 p5', 1)], context: ctxPoint });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('无番和'));
  for (const n of ['平和', '无字', '缺一门', '断幺', '门前清', '碰碰和', '幺九刻', '箭刻', WAIT_EDGE, WAIT_CLOSED, WAIT_SINGLE]) {
    assert.ok(!names.includes(n), n);
  }
  assert.equal(res.total, 8);
});

test('私货番：天和不计不求人 / 自摸 / 独听三类', () => {
  const hand = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[13], context: { ...ctxSelf, blessing: 'tian' } });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('天和'));
  assert.ok(names.includes('清龙'));
  assert.ok(names.includes('喜相逢'));
  for (const n of ['自摸', '不求人', '门前清', WAIT_EDGE, WAIT_CLOSED, WAIT_SINGLE]) assert.ok(!names.includes(n), n);
  assert.equal(res.total, 28); // 天和 8 + 清龙 16 + 喜相逢 1 + 平和 2 + 缺一门 1（平和不计无字）
});

test('私货番：地和 / 人和（点和）不计门前清，且不影响其他番种', () => {
  const hand = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const base = calculateFan({ hand, winTile: hand[2], context: ctxPoint });
  assert.equal(base.total, 23); // 清龙 16 + 喜相逢 1 + 平和 2 + 缺一门 1 + 门前清 2 + 独听・边张 1（平和不计无字）
  const di = calculateFan({ hand, winTile: hand[2], context: { ...ctxPoint, blessing: 'di' } });
  assert.equal(di.valid, true);
  assert.ok(namesOf(di).includes('地和'));
  assert.ok(!namesOf(di).includes('门前清'));
  assert.ok(namesOf(di).includes(WAIT_EDGE));
  assert.equal(di.total, 29); // 23 - 门前清 2 + 地和 8
  const ren = calculateFan({ hand, winTile: hand[2], context: { ...ctxPoint, blessing: 'ren' } });
  assert.equal(ren.valid, true);
  assert.ok(namesOf(ren).includes('人和'));
  assert.ok(!namesOf(ren).includes('门前清'));
  assert.equal(ren.total, 29);
});

test('私货番：人和（自摸）不计门前清 / 不求人 / 自摸', () => {
  const hand = H(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p1', 'p2', 'p3', 'p5', 'p5']);
  const res = calculateFan({ hand, winTile: hand[13], context: { ...ctxSelf, blessing: 'ren' } });
  assert.equal(res.valid, true);
  const names = namesOf(res);
  assert.ok(names.includes('人和'));
  for (const n of ['自摸', '不求人', '门前清']) assert.ok(!names.includes(n), n);
  assert.ok(names.includes(WAIT_SINGLE)); // 形式只听筒5，单钓成立
  assert.equal(res.total, 29); // 人和 8 + 清龙 16 + 喜相逢 1 + 平和 2 + 缺一门 1 + 独听・单钓 1（平和不计无字）
  // 默认（blessing 缺省或 null）不计私货番
  const plain = calculateFan({ hand, winTile: hand[13], context: { ...ctxSelf, blessing: null } });
  assert.ok(!namesOf(plain).includes('人和'));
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
  const bad4 = calculateFan({ hand: h, winTile: 0, flowers: [0] });
  assert.equal(bad4.valid, false);
});
