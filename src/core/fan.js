// 番数计算：国标麻将 82 条番种、拆解枚举与不计规则（规则事实来源：docs/rules-fans.md）
import { KINDS, KIND_META, kindOfId, isFlowerId } from '../../shared/contract.js';

const K34 = KINDS.slice(0, 34);
const KIDX = Object.create(null);
K34.forEach((k, i) => { KIDX[k] = i; });

/* ---------- 番种表（与 docs/rules-fans.md 表格一一对应，按番数升序） ---------- */
const RAW_CATALOG = [
  ['花牌', 1, '春夏秋冬、梅兰竹菊各一张，每花计1分；不计入起和分，和牌后才计分；补花成和计自摸分，不计杠上开花。'],
  ['幺九刻', 1, '3张相同的一、九序数牌及字牌组成的刻子。'],
  ['自摸', 1, '自己抓进牌成和牌。'],
  ['坎张', 1, '和两张牌之间的牌（如13和2、24和3）；4556和5也算坎张，但手中有45567而和6则不算，依此类推。'],
  ['无字', 1, '和牌中没有风、箭牌。'],
  ['连六', 1, '由一种花色六张序数相连的牌组成的两副顺子（如123456或456789）。'],
  ['喜相逢', 1, '由两种不同花色的两副序数相同的顺子组成。'],
  ['缺一门', 1, '和牌中缺少一种花色的序数牌。'],
  ['明杠', 1, '自己有暗刻时，碰入他家打出的一张相同的牌开杠；或自己抓进一张与已碰明刻相同的牌开杠。'],
  ['单钓将', 1, '以手中单张牌作将牌和牌。'],
  ['边张', 1, '单和 123 的 3 及 789 的 7，或 1233 和 3、7789 和 7 都为边张。手中有 12345 和 3、56789 和 7 不算和边张。'],
  ['一般高', 1, '由一种花色的两副序数相同的顺子组成。'],
  ['老少副', 1, '由一种花色的123和789两副顺子组成。'],
  ['平和', 2, '由四副顺子和序数牌作将牌组成；边张、坎张、单钓不影响平和。'],
  ['箭刻', 2, '由中、发、白三张相同的牌组成的刻子（包括杠）。'],
  ['断幺', 2, '和牌中没有一、九及字牌。'],
  ['圈风刻', 2, '和牌中有与圈风相同的风牌刻子（包括杠）。'],
  ['门风刻', 2, '和牌中有与本人门风相同的风牌刻子（包括杠）。'],
  ['四归一', 2, '和牌中，有4张相同的牌归于一家的顺子、刻子、对子、将牌中（不包括杠牌）。'],
  ['门前清', 2, '没有吃牌、碰牌、明杠，和他家打出的牌成和。'],
  ['双同刻', 2, '两副序数相同的刻子。'],
  ['双暗刻', 2, '两副暗刻。'],
  ['暗杠', 2, '抓进4张相同的牌开杠。'],
  ['和绝张', 4, '和牌池、桌面已亮明三张所剩的第四张相同的牌；抢杠和不计和绝张。'],
  ['不求人', 4, '四副牌及将牌全部没有吃牌、碰牌和明杠，自摸和牌。'],
  ['全带幺', 4, '每副牌及将牌都含有一、九序数牌或字牌。'],
  ['双明杠', 4, '和牌中有两副明杠。'],
  ['明暗杠', 5, '和牌中同时有一副明杠和一副暗杠。'],
  ['混一色', 6, '由一种花色的序数牌和字牌组成。'],
  ['三色三步高', 6, '由三种花色的三副依次递增一位序数的顺子组成。'],
  ['五门齐', 6, '由三种花色的序数牌、风牌和箭牌组成，五门齐全。'],
  ['碰碰和', 6, '由四副刻子（包括杠）和将牌组成。'],
  ['全求人', 6, '四副牌全靠吃牌、碰牌（包括明杠）组成，单钓并和他人打出的牌；不计单钓将。'],
  ['双箭刻', 6, '碰出或抓进两副中、发、白的刻子（包括杠）。'],
  ['双暗杠', 6, '和牌中有两副暗杠。'],
  ['三色三同顺', 8, '由三种花色的三副序数相同的顺子组成。'],
  ['花龙', 8, '由三种花色的三副顺子连成1至9的序数牌（如123、456、789各在一色）。'],
  ['抢杠和', 8, '和他人自己抓进并开出的明杠牌；不计和绝张。'],
  ['杠上开花', 8, '开杠后从牌墙补进的牌成和（不包括补花）；不计自摸。'],
  ['海底捞月', 8, '和打出的最后一张牌。'],
  ['无番和', 8, '在和牌中，数不出任何番种分（花牌不计算在内）。'],
  ['妙手回春', 8, '自摸牌墙上的最后一张牌和牌；不计自摸。'],
  ['三色三节高', 8, '由三种花色的三副依次递增一位序数的刻子（包括杠）组成。'],
  ['推不倒', 8, '由牌面图形没有上下区别的牌组成的和牌。包括饼子牌1234589、条子牌245689、白板等，由其中牌的顺子、刻子、对子、将牌组成。不计缺一门分。'],
  ['大于五', 12, '由序数牌6至9的顺子、刻子（包括杠）和将牌组成；不计无字。'],
  ['小于五', 12, '由序数牌1~4的顺子、刻子、将牌组成的和牌。不计无字。'],
  ['全不靠', 12, '由三种花色按147、258、369不能错位的单张序数牌，加东南西北中发白中的单张牌，共14张且无将牌组成；不计五门齐、不求人、单钓将。'],
  ['组合龙', 12, '和牌中含有三种花色按147、258、369不能错位排列的九张序数牌。'],
  ['三风刻', 12, '和牌中有三副风牌刻子（包括杠）；圈风刻、门风刻可另行加计。'],
  ['清龙', 16, '和牌中有同一种花色123、456、789相连的九张序数牌。'],
  ['一色三步高', 16, '和牌中有一种花色的三副依次递增一位或两位序数的顺子。'],
  ['三暗刻', 16, '和牌时，手中有3副暗刻。'],
  ['三同刻', 16, '和牌中有三副序数相同的刻子（包括杠）。'],
  ['全带五', 16, '每副牌和将牌都含有5的序数牌；不计断幺。'],
  ['三色双龙会', 16, '由两种花色各一副123和789的顺子、另一种花色的5作将牌组成；不计喜相逢、老少副、无字、平和。'],
  ['清一色', 24, '由一种花色的序数牌的顺子、刻子（杠）、将牌组成的和牌。不计无字分。'],
  ['七对', 24, '由七副对子组成；不计不求人、单钓将。'],
  ['一色三节高', 24, '和牌中有一种花色的三副依次递增一位序数的刻子（包括杠）；不计一色三同顺。'],
  ['七星不靠', 24, '由七张单张的东南西北中发白，加三种花色按147、258、369中的七张序数牌组成，且没有将牌；不计五门齐、不求人、单钓将。'],
  ['全大', 24, '由序数牌7、8、9的顺子、刻子（包括杠）和将牌组成；不计无字。'],
  ['全小', 24, '由序数牌1、2、3的顺子、刻子（包括杠）和将牌组成；不计无字。'],
  ['全中', 24, '由序数牌456组成的顺子、刻子（杠）、将牌的和牌。不计断幺分。'],
  ['一色三同顺', 24, '和牌中有一种花色的三副序数相同的顺子；不计一色三节高。'],
  ['全双刻', 24, '由2、4、6、8序数牌的刻子（包括杠）和将牌组成；不计碰碰和、断幺。'],
  ['混幺九', 32, '由字牌和序数牌一、九的刻子（包括杠）和将牌组成；不计碰碰和。'],
  ['三杠', 32, '和牌中有三副杠。'],
  ['一色四步高', 32, '和牌中有一种花色的四副依次递增一位或两位序数的顺子。'],
  ['一色四节高', 48, '和牌中有一种花色的四副依次递增一位序数的刻子（包括杠）；不另计一色三节高、碰碰和。'],
  ['一色四同顺', 48, '和牌中有一种花色的四副序数相同的顺子；不另计一色三同顺、一般高、四归一。'],
  ['小三元', 64, '和牌中有箭牌的两副刻子（包括杠），另一种箭牌作将牌；不计箭刻。'],
  ['四暗刻', 64, '由四副暗刻（包括暗杠）和将牌组成；不计门前清、碰碰和。'],
  ['字一色', 64, '全部由字牌的刻子（包括杠）和将牌组成；不计碰碰和。'],
  ['小四喜', 64, '和牌中有风牌的三副刻子（包括杠），另一种风牌作将牌；圈风刻、门风刻可另行加计；不计三风刻。'],
  ['清幺九', 64, '由序数牌一、九刻子组成的和牌。不计碰碰和、双同刻、无字分。'],
  ['一色双龙会', 64, '由一种花色的两副123、两副789顺子，以5作将牌组成；不计清一色、七对、平和。'],
  ['十三幺', 88, '由1万、9万、1条、9条、1饼、9饼，东南西北中发白各一张，再有其中任何一张相同的牌作将组成的和牌。不计五门齐、不求人、单钓分。'],
  ['大三元', 88, '和牌中，有中发白3副刻子。不计箭刻分。'],
  ['绿一色', 88, '由23468条及发字中的任何牌组成的顺子、刻子、将的和牌。不计混一色。如无发字组成的和牌，可计清一色。'],
  ['四杠', 88, '由四副杠和将牌组成；不计杠、碰碰和，圈风刻、门风刻、箭刻、幺九刻均可另行加计。'],
  ['大四喜', 88, '由四副风牌刻子（包括杠）组成的和牌；不计圈风刻、门风刻、三风刻、碰碰和。'],
  ['九莲宝灯', 88, '由一种花色按1112345678999组成的特定牌型，见同花色任何一张序数牌即成和牌；不计清一色。'],
  ['连七对', 88, '由一种花色序数相连的七个对子组成；不计清一色、不求人、单钓将。'],
];

export const FAN_CATALOG = Object.freeze(
  RAW_CATALOG.map(([name, value, description]) => Object.freeze({ name, value, description }))
    .sort((a, b) => a.value - b.value)
);
const FAN_VALUE = Object.create(null);
const FAN_ORDER = Object.create(null);
FAN_CATALOG.forEach((f, i) => { FAN_VALUE[f.name] = f.value; FAN_ORDER[f.name] = i; });

/* ---------- 不计 / 不另计（只列 docs/rules-fans.md 明确写出的条款） ---------- */
const SUPPRESS = {
  '全求人': ['单钓将'],
  '抢杠和': ['和绝张'],
  '杠上开花': ['自摸'],
  '妙手回春': ['自摸'],
  '推不倒': ['缺一门'],
  '大于五': ['无字'],
  '小于五': ['无字'],
  '全不靠': ['五门齐', '不求人', '单钓将'],
  '全带五': ['断幺'],
  '三色双龙会': ['喜相逢', '老少副', '无字', '平和'],
  '清一色': ['无字'],
  '七对': ['不求人', '单钓将'],
  '一色三节高': ['一色三同顺'],
  '七星不靠': ['五门齐', '不求人', '单钓将'],
  '全大': ['无字'],
  '全小': ['无字'],
  '全中': ['断幺'],
  '一色三同顺': ['一色三节高'],
  '全双刻': ['碰碰和', '断幺'],
  '混幺九': ['碰碰和'],
  '一色四节高': ['一色三节高', '碰碰和'],
  '一色四同顺': ['一色三同顺', '一般高', '四归一'],
  '小三元': ['箭刻', '双箭刻'],
  '四暗刻': ['门前清', '碰碰和'],
  '字一色': ['碰碰和'],
  '小四喜': ['三风刻'],
  '清幺九': ['碰碰和', '双同刻', '无字', '混幺九'],
  '一色双龙会': ['清一色', '七对', '平和'],
  '十三幺': ['五门齐', '不求人', '单钓将'],
  '大三元': ['箭刻', '双箭刻'],
  '绿一色': ['混一色'],
  '四杠': ['明杠', '暗杠', '双明杠', '双暗杠', '明暗杠', '三杠', '碰碰和'],
  '大四喜': ['圈风刻', '门风刻', '三风刻', '碰碰和'],
  '九莲宝灯': ['清一色'],
  '连七对': ['清一色', '不求人', '单钓将'],
};

/* ---------- 基础工具 ---------- */
const isSuitedKind = (k) => k[0] !== 'z';
const isHonorKind = (k) => k[0] === 'z';
const rankOfKind = (k) => Number(k.slice(1));
const isTerminalKind = (k) => k[0] !== 'z' && (k[1] === '1' || k[1] === '9');
const isTermOrHonor = (k) => k[0] === 'z' || k[1] === '1' || k[1] === '9';
const isDragonKind = (k) => k[0] === 'z' && k[1] >= '5';
const isWindKind = (k) => k[0] === 'z' && k[1] <= '4';
const ascending = (a, b) => a - b;
const ORPHANS = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
const KNITTED_GROUPS = [[1, 4, 7], [2, 5, 8], [3, 6, 9]];
const KNITTED_PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const GREEN_SET = new Set(['s2', 's3', 's4', 's6', 's8', 'z6']);

function fail(reason, flowerFan = 0) {
  return { valid: false, reason, total: 0, flowerFan, fans: [], decomposition: null, alternatives: [] };
}

function parseMelds(melds) {
  if (melds === undefined || melds === null) return { sets: [] };
  if (!Array.isArray(melds)) return { error: '副露必须是数组' };
  const sets = [];
  for (const m of melds) {
    if (!m || typeof m !== 'object' || !Array.isArray(m.tiles)) return { error: '副露数据不合法' };
    for (const id of m.tiles) if (!Number.isInteger(id) || id < 0 || id > 143 || isFlowerId(id)) return { error: '副露中含有不合法的牌' };
    const tiles = m.tiles.slice().sort(ascending);
    const t = m.type;
    const type = (t === 'chi' || t === 'chow') ? 'chow' : (t === 'peng' || t === 'pung') ? 'pung' : (t === 'gang' || t === 'kong') ? 'kong' : null;
    if (!type) return { error: '副露类型不合法' };
    const kinds = tiles.map(kindOfId);
    if (type === 'chow') {
      if (tiles.length !== 3) return { error: '吃牌副露必须为 3 张' };
      if (kinds.some((k) => k[0] === 'z')) return { error: '吃牌副露不能含字牌' };
      if (kinds[0][0] !== kinds[2][0] || rankOfKind(kinds[1]) !== rankOfKind(kinds[0]) + 1 || rankOfKind(kinds[2]) !== rankOfKind(kinds[0]) + 2) return { error: '吃牌副露必须为同花色连续三张' };
      sets.push({ type: 'chow', suit: kinds[0][0], start: rankOfKind(kinds[0]), kind: kinds[0], concealed: false, tiles, fromMeld: true });
    } else {
      if (kinds.some((k) => k !== kinds[0])) return { error: '碰/杠副露必须为同一种牌' };
      if (tiles.length !== (type === 'pung' ? 3 : 4)) return { error: type === 'pung' ? '碰牌副露必须为 3 张' : '杠牌副露必须为 4 张' };
      const concealed = m.mode === 'an' || m.concealed === true;
      sets.push({ type, kind: kinds[0], concealed, tiles, fromMeld: true });
    }
  }
  return { sets };
}

/* ---------- 牌的构成（与拆解无关） ---------- */
function computeComp(allCounts) {
  const suits = new Set();
  let hasHonor = false, hasWind = false, hasDragon = false, hasSuited = false, hasSuitedTerm = false;
  let allSimples = true, allTermHonor = true, allTerminalsOnly = true, allHonors = true, reversible = true, green = true;
  let upperFour = true, lowerFour = true, upperTiles = true, lowerTiles = true, middleTiles = true, allEven = true, hasNumber = false;
  for (let i = 0; i < 34; i++) {
    if (!allCounts[i]) continue;
    const k = K34[i];
    const meta = KIND_META[k];
    const r = meta.rank;
    if (meta.honor) {
      hasHonor = true; allSimples = false; if (r <= 4) hasWind = true; else hasDragon = true;
    } else {
      hasSuited = true; hasNumber = true; suits.add(k[0]);
      if (meta.terminal) { hasSuitedTerm = true; allSimples = false; } else { allTermHonor = false; }
      if (!(r % 2 === 0)) allEven = false;
    }
    if (!(meta.honor || meta.terminal)) allTermHonor = false;
    if (!(meta.honor || meta.terminal)) { /* allTermHonor already false above for suited non-terminal */ }
    if (meta.honor || !meta.terminal) allTerminalsOnly = false;
    if (!meta.honor) allHonors = false;
    if (!meta.reversible) reversible = false;
    if (!GREEN_SET.has(k)) green = false;
    if (meta.honor || r < 6) upperFour = false;
    if (meta.honor || r > 4) lowerFour = false;
    if (meta.honor || r < 7) upperTiles = false;
    if (meta.honor || r > 3) lowerTiles = false;
    if (meta.honor || r < 4 || r > 6) middleTiles = false;
  }
  if (hasHonor) allEven = false;
  return {
    suits, hasHonor, hasWind, hasDragon, hasSuited, hasSuitedTerm, hasNumber,
    allSimples, allTermHonor, allTerminalsOnly, allHonors, reversible, green,
    upperFour, lowerFour, upperTiles, lowerTiles, middleTiles, allEven,
  };
}

/* ---------- 辅助：和牌张是否“单钓”（只有这一种牌能成和） ---------- */
function computeSoleWait(before, meldCount, winKind) {
  const H = before.slice();
  const winIdx = KIDX[winKind];
  // 全不靠型：13 张已全是候选单张且互不相同 ⇒ 听至少三种牌，不可能是单钓
  if (meldCount === 0 && knittedDistinct(H) >= 13) return false;
  for (let i = 0; i < 34; i++) {
    if (i === winIdx || H[i] >= 4) continue;
    H[i]++;
    let ok = isStdComplete(H, meldCount);
    if (!ok && meldCount === 0) ok = isSevenPairsCounts(H) || isThirteenCounts(H) || knittedDistinct(H) >= 14;
    H[i]--;
    if (ok) return false;
  }
  return true;
}

function knittedDistinct(counts) {
  let best = 0;
  for (const perm of KNITTED_PERMS) {
    let d = 0;
    for (let i = 0; i < 34; i++) if (counts[i] > 0 && knittedAllowed(K34[i], perm)) d++;
    if (d > best) best = d;
  }
  return best;
}
function knittedAllowed(kind, perm) {
  if (kind[0] === 'z') return true;
  const si = kind[0] === 'm' ? 0 : kind[0] === 'p' ? 1 : 2;
  return KNITTED_GROUPS[perm[si]].includes(rankOfKind(kind));
}

/* ---------- 副露/和牌结构判定 ---------- */
function isStdComplete(counts, meldCount) {
  const c = counts.slice();
  const need = 4 - meldCount;
  if (need < 0) return false;
  function rec(setsLeft, pairUsed) {
    let i = 0; while (i < 34 && c[i] === 0) i++;
    if (i === 34) return setsLeft === 0 && pairUsed;
    if (!pairUsed && c[i] >= 2) { c[i] -= 2; const ok = rec(setsLeft, true); c[i] += 2; if (ok) return true; }
    if (setsLeft > 0) {
      if (c[i] >= 3) { c[i] -= 3; const ok = rec(setsLeft - 1, pairUsed); c[i] += 3; if (ok) return true; }
      const k = K34[i];
      if (isSuitedKind(k) && rankOfKind(k) <= 7 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--;
        const ok = rec(setsLeft - 1, pairUsed);
        c[i]++; c[i + 1]++; c[i + 2]++;
        if (ok) return true;
      }
    }
    return false;
  }
  return rec(need, false);
}
function isSevenPairsCounts(counts) {
  let total = 0; let pairs = 0;
  for (let i = 0; i < 34; i++) { total += counts[i]; if (counts[i] % 2 !== 0) return false; pairs += counts[i] / 2; }
  return total === 14 && pairs === 7;
}
function isThirteenCounts(counts) {
  let total = 0; let kinds = 0;
  for (const k of ORPHANS) { const c = counts[KIDX[k]]; if (c < 1) return false; total += c; kinds++; }
  if (kinds !== 13) return false;
  for (let i = 0; i < 34; i++) if (!ORPHANS.includes(K34[i]) && counts[i] > 0) return false;
  return total === 14;
}

/* ---------- 标准牌型枚举：4 副面子（副露固定）+ 一对将 ---------- */
function enumerateStd(counts, setsNeeded, cb) {
  const cnt = counts.slice();
  function rec(sets, pair) {
    let i = 0; while (i < 34 && cnt[i] === 0) i++;
    if (i === 34) { if (sets.length === setsNeeded && pair) cb(sets, pair); return; }
    let remain = 0; for (let j = i; j < 34; j++) remain += cnt[j];
    if (remain !== (setsNeeded - sets.length) * 3 + (pair ? 0 : 2)) return;
    if (!pair && cnt[i] >= 2) { cnt[i] -= 2; rec(sets, { type: 'pair', kind: K34[i] }); cnt[i] += 2; }
    if (sets.length < setsNeeded) {
      if (cnt[i] >= 3) { cnt[i] -= 3; rec([...sets, { type: 'pung', kind: K34[i] }], pair); cnt[i] += 3; }
      const k = K34[i];
      if (isSuitedKind(k) && rankOfKind(k) <= 7 && cnt[i + 1] > 0 && cnt[i + 2] > 0) {
        cnt[i]--; cnt[i + 1]--; cnt[i + 2]--;
        rec([...sets, { type: 'chow', suit: k[0], start: rankOfKind(k), kind: k }], pair);
        cnt[i]++; cnt[i + 1]++; cnt[i + 2]++;
      }
    }
  }
  rec([], null);
}

/* ---------- 拆解对象构建 ---------- */
function makePool(full) {
  const pools = new Map();
  for (const id of full) { const k = kindOfId(id); if (!pools.has(k)) pools.set(k, []); pools.get(k).push(id); }
  for (const arr of pools.values()) arr.sort(ascending);
  return (k) => {
    const arr = pools.get(k);
    if (!arr || !arr.length) throw new Error('内部错误：牌张分配失败');
    return arr.shift();
  };
}

function finalizeD(form, handSets, pair, meldSets, aux, knitted, extra) {
  const sets = [...handSets, ...meldSets];
  let openMelds = 0;
  for (const s of meldSets) if (!(s.type === 'kong' && s.concealed)) openMelds++;
  return Object.assign({
    form, sets, pair, knitted: !!knitted, meldCount: meldSets.length, openMelds,
    comp: aux.comp, allTiles: aux.allTiles, meldTiles: aux.meldTiles,
  }, extra || {});
}

function buildHandSets(handSetsStruct, take, ctx, aux) {
  return handSetsStruct.map((st) => {
    if (st.type === 'chow') {
      const r = st.start;
      const tiles = [take(st.suit + r), take(st.suit + (r + 1)), take(st.suit + (r + 2))].sort(ascending);
      return { type: 'chow', suit: st.suit, start: r, kind: st.kind, concealed: true, tiles };
    }
    const tiles = [take(st.kind), take(st.kind), take(st.kind)].sort(ascending);
    const concealed = !!ctx.selfDraw || aux.before[KIDX[st.kind]] >= 3;
    return { type: 'pung', kind: st.kind, concealed, tiles };
  });
}
function buildPair(pairStruct, take) {
  return { type: 'pair', kind: pairStruct.kind, concealed: true, tiles: [take(pairStruct.kind), take(pairStruct.kind)].sort(ascending) };
}

function makeStandardD(handSetsStruct, pairStruct, meldSets, full, aux, ctx) {
  const take = makePool(full);
  const handSets = buildHandSets(handSetsStruct, take, ctx, aux);
  const pair = buildPair(pairStruct, take);
  return finalizeD('standard', handSets, pair, meldSets, aux, false, null);
}
function makeKnittedD(reqKinds, handSetsStruct, pairStruct, meldSets, full, aux, ctx) {
  const take = makePool(full);
  const knittedSets = [];
  for (const su of ['m', 'p', 's']) {
    const ks = reqKinds.filter((k) => k[0] === su);
    knittedSets.push({ type: 'knitted', suit: su, tiles: ks.map((k) => take(k)).sort(ascending) });
  }
  const handSets = buildHandSets(handSetsStruct, take, ctx, aux);
  const pair = buildPair(pairStruct, take);
  return finalizeD('standard', [...knittedSets, ...handSets], pair, meldSets, aux, true, null);
}
function makeSevenPairsD(counts, aux) {
  const sets = [];
  const pairKinds = [];
  for (let i = 0; i < 34; i++) {
    const c = counts[i];
    if (!c) continue;
    pairKinds.push(K34[i]);
    const ids = aux.handByKind.get(K34[i]).slice().sort(ascending);
    for (let j = 0; j < c; j += 2) sets.push({ type: 'pair', kind: K34[i], concealed: true, tiles: [ids[j], ids[j + 1]].sort(ascending) });
  }
  return finalizeD('seven-pairs', sets, null, [], aux, false, { pairKinds });
}

function buildDecompositions(full, meldSets, aux, ctx) {
  const out = [];
  const m = meldSets.length;
  const counts = aux.counts;
  enumerateStd(counts, 4 - m, (handSets, pair) => { out.push(makeStandardD(handSets, pair, meldSets, full, aux, ctx)); });
  if (m <= 1) {
    for (const perm of KNITTED_PERMS) {
      const req = [];
      ['m', 'p', 's'].forEach((su, si) => { for (const r of KNITTED_GROUPS[perm[si]]) req.push(su + r); });
      const idxs = req.map((k) => KIDX[k]);
      if (!idxs.every((i) => counts[i] >= 1)) continue;
      const rest = counts.slice();
      for (const i of idxs) rest[i]--;
      if (m === 0) {
        enumerateStd(rest, 1, (handSets, pair) => { out.push(makeKnittedD(req, handSets, pair, meldSets, full, aux, ctx)); });
      } else {
        const nz = [];
        for (let i = 0; i < 34; i++) if (rest[i] > 0) nz.push([i, rest[i]]);
        if (nz.length === 1 && nz[0][1] === 2) out.push(makeKnittedD(req, [], { kind: K34[nz[0][0]] }, meldSets, full, aux, ctx));
      }
    }
  }
  if (m === 0) {
    let total = 0; for (let i = 0; i < 34; i++) total += counts[i];
    if (total === 14 && isSevenPairsCounts(counts)) out.push(makeSevenPairsD(counts, aux));
    if (total === 14 && isThirteenCounts(counts)) out.push(finalizeD('thirteen-orphans', [], null, [], aux, false, null));
    let maxD = 0; for (const perm of KNITTED_PERMS) { let d = 0; for (let i = 0; i < 34; i++) if (counts[i] > 0 && knittedAllowed(K34[i], perm)) d++; if (d > maxD) maxD = d; }
    // 全不靠/七星不靠：14 张全部互不相同且落在“九张组合龙牌 + 七张字牌”之内
    let allDistinct = true; for (let i = 0; i < 34; i++) if (counts[i] > 1) allDistinct = false;
    if (total === 14 && allDistinct && maxD === 14) {
      let honors = 0; for (const k of ['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7']) if (counts[KIDX[k]] > 0) honors++;
      out.push(finalizeD(honors === 7 ? 'greater-honors-knitted' : 'lesser-honors-knitted', [], null, [], aux, false, null));
    }
  }
  return out;
}

/* ---------- 对外接口：calculateFan ---------- */
export function calculateFan(input) {
  if (!input || typeof input !== 'object') return fail('输入不合法：缺少计算参数');
  const { hand, winTile, melds, flowers, context } = input;
  const c0 = (context && typeof context === 'object') ? context : {};
  const ctx = {
    selfDraw: !!c0.selfDraw,
    seatWind: Number.isInteger(c0.seatWind) ? c0.seatWind : 0,
    roundWind: Number.isInteger(c0.roundWind) ? c0.roundWind : 0,
    isLastTile: !!c0.isLastTile, isLastDiscard: !!c0.isLastDiscard, isLastDraw: !!c0.isLastDraw,
    isKongBloom: !!c0.isKongBloom, isRobbingKong: !!c0.isRobbingKong,
  };
  let flowerFan = 0;
  if (flowers !== undefined && flowers !== null) {
    if (!Array.isArray(flowers)) return fail('花牌必须是数组');
    for (const id of flowers) if (!Number.isInteger(id) || id < 136 || id > 143) return fail('花牌数据不合法');
    flowerFan = flowers.length;
  }
  if (!Array.isArray(hand)) return fail('手牌必须是数组', flowerFan);
  for (const id of hand) if (!Number.isInteger(id) || id < 0 || id > 143 || isFlowerId(id)) return fail('手牌中含有不合法的牌（手牌不应包含花牌）', flowerFan);
  if (!Number.isInteger(winTile) || winTile < 0 || winTile > 143) return fail('和牌张不合法', flowerFan);
  if (isFlowerId(winTile)) return fail('和牌张不能是花牌', flowerFan);
  const winKind = kindOfId(winTile);
  const pm = parseMelds(melds);
  if (pm.error) return fail(pm.error, flowerFan);
  const meldSets = pm.sets;
  const m = meldSets.length;
  if (m > 4) return fail('副露数量不能超过 4 副', flowerFan);
  const need = 14 - 3 * m;
  let full = hand.slice();
  if (full.length === need - 1) full.push(winTile);
  else if (full.length === need) { if (!full.some((id) => kindOfId(id) === winKind)) return fail('和牌张不在手牌中', flowerFan); }
  else return fail('手牌张数不符：' + m + ' 副露时手牌应为 ' + (need - 1) + ' 或 ' + need + ' 张，实际 ' + full.length + ' 张', flowerFan);
  full.sort(ascending);
  // 每种牌总数不超过 4
  const counts = new Array(34).fill(0);
  for (const id of full) counts[KIDX[kindOfId(id)]]++;
  const allCounts = counts.slice();
  for (const s of meldSets) for (const id of s.tiles) allCounts[KIDX[kindOfId(id)]]++;
  for (let i = 0; i < 34; i++) if (allCounts[i] > 4) return fail('同一种牌（' + KIND_META[K34[i]].name + '）超过 4 张', flowerFan);
  // 辅助信息
  const handByKind = new Map();
  const byKind = new Map();
  const pushKind = (map, k, id) => { if (!map.has(k)) map.set(k, []); map.get(k).push(id); };
  for (const id of full) pushKind(handByKind, kindOfId(id), id);
  for (const id of full) pushKind(byKind, kindOfId(id), id);
  for (const s of meldSets) for (const id of s.tiles) pushKind(byKind, kindOfId(id), id);
  const before = counts.slice();
  before[KIDX[winKind]]--;
  const kongKinds = new Set();
  for (const s of meldSets) if (s.type === 'kong') kongKinds.add(s.kind);
  const kindsWith4 = [];
  for (let i = 0; i < 34; i++) if (allCounts[i] === 4 && !kongKinds.has(K34[i])) kindsWith4.push(K34[i]);
  const allTiles = [];
  for (const s of meldSets) allTiles.push(...s.tiles);
  allTiles.push(...full);
  allTiles.sort(ascending);
  const meldTiles = [];
  for (const s of meldSets) meldTiles.push(...s.tiles);
  const aux = {
    counts, allCounts, before, handByKind, byKind, kindsWith4, kongKinds, allTiles, meldTiles,
    comp: computeComp(allCounts), winKind, winTileId: winTile,
    soleWait: computeSoleWait(before, m, winKind),
  };
  const decomps = buildDecompositions(full, meldSets, aux, ctx);
  if (!decomps.length) return fail('手牌无法组成合法和牌牌型（四组面子加一对将，或七对、十三幺、全不靠、组合龙、七星不靠等特殊牌型）', flowerFan);
  const scored = decomps.map((D, i) => { const r = evaluateD(D, ctx, aux); r._i = i; return r; });
  scored.sort((a, b) => (b.total - a.total) || (a._i - b._i));
  const best = scored[0];
  const alternatives = scored.slice(1, 6).map((r) => ({ total: r.total, fans: r.fans, decomposition: r.decomposition }));
  return { valid: true, reason: '', total: best.total, flowerFan, fans: best.fans, decomposition: best.decomposition, alternatives };
}

/* ---------- 计分 ---------- */
function makeHits() {
  const map = new Map();
  return {
    map,
    add(name, tiles, count = 1) {
      if (!(name in FAN_VALUE)) throw new Error('内部错误：未知番种 ' + name);
      let h = map.get(name);
      if (!h) { h = { name, count: 0, tiles: new Set() }; map.set(name, h); }
      h.count += count;
      if (tiles) for (const id of tiles) h.tiles.add(id);
    },
  };
}

function addContext(hits, ctx, openMelds) {
  if (ctx.selfDraw) hits.add('自摸');
  if (ctx.isKongBloom) hits.add('杠上开花');
  if (ctx.isLastDraw) hits.add('妙手回春');
  if (ctx.isLastDiscard) hits.add('海底捞月');
  if (ctx.isLastTile) hits.add('和绝张');
  if (ctx.isRobbingKong) hits.add('抢杠和');
  if (openMelds === 0) { if (ctx.selfDraw) hits.add('不求人'); else hits.add('门前清'); }
}

function addComposition(hits, comp) {
  if (comp.suits.size === 2) hits.add('缺一门');
  if (!comp.hasHonor) hits.add('无字');
  if (comp.allSimples) hits.add('断幺');
  if (comp.suits.size === 3 && comp.hasWind && comp.hasDragon) hits.add('五门齐');
  if (comp.reversible) hits.add('推不倒');
  if (comp.upperFour) hits.add('大于五');
  if (comp.lowerFour) hits.add('小于五');
  if (comp.upperTiles) hits.add('全大');
  if (comp.lowerTiles) hits.add('全小');
  if (comp.middleTiles) hits.add('全中');
  if (comp.suits.size === 1 && comp.hasHonor) hits.add('混一色');
  if (comp.suits.size === 1 && !comp.hasHonor) hits.add('清一色');
  if (comp.allHonors) hits.add('字一色');
  if (comp.green) hits.add('绿一色');
}

function forEachPair(arr, fn) {
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) fn(arr[i], arr[j]);
}
function forEachTriple(arr, fn) {
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) for (let k = j + 1; k < arr.length; k++) fn(arr[i], arr[j], arr[k]);
}
const flatTiles = (...sets) => sets.flatMap((s) => s.tiles);

function evaluateStandard(D, ctx, aux, hits) {
  const sets = D.sets;
  const pair = D.pair;
  const chows = sets.filter((s) => s.type === 'chow');
  const pungs = sets.filter((s) => s.type === 'pung' || s.type === 'kong');
  const kongs = sets.filter((s) => s.type === 'kong');
  const comp = D.comp;
  addContext(hits, ctx, D.openMelds);
  addComposition(hits, comp);

  // 全带幺 / 全带五
  const outside = sets.every((s) => s.type === 'chow' ? (s.start === 1 || s.start === 7) : (s.type === 'knitted' ? false : isTermOrHonor(s.kind))) && isTermOrHonor(pair.kind);
  if (outside) hits.add('全带幺', aux.allTiles);
  const allFives = sets.every((s) => s.type === 'chow' ? (s.start >= 3 && s.start <= 5) : (s.type === 'knitted' ? false : (!isHonorKind(s.kind) && rankOfKind(s.kind) === 5))) && (!isHonorKind(pair.kind) && rankOfKind(pair.kind) === 5);
  if (allFives) hits.add('全带五', aux.allTiles);

  const allPungs = pungs.length === 4;
  if (chows.length === 4 && !isHonorKind(pair.kind)) hits.add('平和', aux.allTiles);
  if (allPungs) hits.add('碰碰和', aux.allTiles);
  if (allPungs && comp.allEven) hits.add('全双刻', aux.allTiles);
  if (allPungs && comp.allTermHonor && comp.hasHonor && comp.hasSuitedTerm) hits.add('混幺九', aux.allTiles);
  // 清幺九：四副面子全是一、九序数牌的刻子或杠，将牌为一、九或字牌
  if (allPungs && pungs.every((s) => isTerminalKind(s.kind)) && isTermOrHonor(pair.kind)) hits.add('清幺九', aux.allTiles);

  // 刻子相关
  const suitedPungs = pungs.filter((s) => isSuitedKind(s.kind));
  for (const s of pungs) if (isTermOrHonor(s.kind)) hits.add('幺九刻', s.tiles);
  const roundKind = 'z' + (ctx.roundWind + 1);
  const seatKind = 'z' + (ctx.seatWind + 1);
  for (const s of pungs) {
    if (s.kind === roundKind) hits.add('圈风刻', s.tiles);
    if (s.kind === seatKind) hits.add('门风刻', s.tiles);
  }
  forEachPair(suitedPungs, (a, b) => {
    if (a.kind[0] !== b.kind[0] && rankOfKind(a.kind) === rankOfKind(b.kind)) hits.add('双同刻', flatTiles(a, b));
  });
  forEachTriple(suitedPungs, (a, b, c) => {
    const ranks = [rankOfKind(a.kind), rankOfKind(b.kind), rankOfKind(c.kind)].sort(ascending);
    const suits = new Set([a.kind[0], b.kind[0], c.kind[0]]);
    if (ranks[0] === ranks[2]) hits.add('三同刻', flatTiles(a, b, c));
    if (suits.size === 3 && ranks[1] === ranks[0] + 1 && ranks[2] === ranks[1] + 1) hits.add('三色三节高', flatTiles(a, b, c));
    if (suits.size === 1 && ranks[1] === ranks[0] + 1 && ranks[2] === ranks[1] + 1) hits.add('一色三节高', flatTiles(a, b, c));
  });
  if (suitedPungs.length === 4) {
    const suits = new Set(suitedPungs.map((s) => s.kind[0]));
    const rs = suitedPungs.map((s) => rankOfKind(s.kind)).sort(ascending);
    if (suits.size === 1 && rs[1] === rs[0] + 1 && rs[2] === rs[1] + 1 && rs[3] === rs[2] + 1) hits.add('一色四节高', flatTiles(...suitedPungs));
  }
  // 顺子相关
  forEachPair(chows, (a, b) => {
    if (a.suit === b.suit && a.start === b.start) hits.add('一般高', flatTiles(a, b));
    if (a.suit !== b.suit && a.start === b.start) hits.add('喜相逢', flatTiles(a, b));
    if (a.suit === b.suit && Math.abs(a.start - b.start) === 3) hits.add('连六', flatTiles(a, b));
    if (a.suit === b.suit && ((a.start === 1 && b.start === 7) || (a.start === 7 && b.start === 1))) hits.add('老少副', flatTiles(a, b));
  });
  forEachTriple(chows, (a, b, c) => {
    const starts = [a.start, b.start, c.start].sort(ascending);
    const suits = new Set([a.suit, b.suit, c.suit]);
    if (suits.size === 1 && starts[0] === starts[2]) hits.add('一色三同顺', flatTiles(a, b, c));
    if (suits.size === 3 && starts[0] === starts[2]) hits.add('三色三同顺', flatTiles(a, b, c));
    if (suits.size === 3 && starts[0] === 1 && starts[1] === 4 && starts[2] === 7) hits.add('花龙', flatTiles(a, b, c));
    if (suits.size === 1 && starts[0] === 1 && starts[1] === 4 && starts[2] === 7) hits.add('清龙', flatTiles(a, b, c));
    const stepOk = (x, y) => { const d = y - x; return d === 1 || d === 2; };
    if (suits.size === 1 && stepOk(starts[0], starts[1]) && stepOk(starts[1], starts[2])) hits.add('一色三步高', flatTiles(a, b, c));
    if (suits.size === 3 && starts[1] === starts[0] + 1 && starts[2] === starts[1] + 1) hits.add('三色三步高', flatTiles(a, b, c));
  });
  if (chows.length === 4) {
    const sameSuit = chows.every((c) => c.suit === chows[0].suit);
    const starts = chows.map((c) => c.start).sort(ascending);
    if (sameSuit) {
      const stepOk = (x, y) => { const d = y - x; return d === 1 || d === 2; };
      if (stepOk(starts[0], starts[1]) && stepOk(starts[1], starts[2]) && stepOk(starts[2], starts[3])) hits.add('一色四步高', flatTiles(...chows));
      if (starts[0] === starts[3]) hits.add('一色四同顺', flatTiles(...chows));
    }
  }
  // 三色双龙会 / 一色双龙会
  if (chows.length === 4 && !isHonorKind(pair.kind) && rankOfKind(pair.kind) === 5) {
    const has = (su, st) => chows.some((c) => c.suit === su && c.start === st);
    for (const C of ['m', 'p', 's']) {
      const others = ['m', 'p', 's'].filter((x) => x !== C);
      if (pair.kind === C + '5' && has(others[0], 1) && has(others[0], 7) && has(others[1], 1) && has(others[1], 7)) hits.add('三色双龙会', aux.allTiles);
    }
    const ps = pair.kind[0];
    if (chows.every((c) => c.suit === ps) && chows.filter((c) => c.start === 1).length === 2 && chows.filter((c) => c.start === 7).length === 2) hits.add('一色双龙会', aux.allTiles);
  }
  // 三元 / 四喜 / 三风刻
  const dragonPungs = pungs.filter((s) => isDragonKind(s.kind));
  const windPungs = pungs.filter((s) => isWindKind(s.kind));
  // 箭刻 / 双箭刻 / 小三元 / 大三元 互斥：1 副计箭刻；恰 2 副计双箭刻（若另一箭牌作将则计小三元）；3 副计大三元
  if (dragonPungs.length === 1) hits.add('箭刻', dragonPungs[0].tiles);
  else if (dragonPungs.length === 2) {
    if (isDragonKind(pair.kind) && !dragonPungs.some((s) => s.kind === pair.kind)) hits.add('小三元', [...flatTiles(...dragonPungs), ...pair.tiles]);
    else hits.add('双箭刻', flatTiles(...dragonPungs));
  } else if (dragonPungs.length === 3) hits.add('大三元', flatTiles(...dragonPungs));
  if (windPungs.length === 4) hits.add('大四喜', flatTiles(...windPungs));
  const windPairFourth = windPungs.length === 3 && isWindKind(pair.kind) && !windPungs.some((s) => s.kind === pair.kind);
  if (windPairFourth) hits.add('小四喜', [...flatTiles(...windPungs), ...pair.tiles]);
  if (windPungs.length === 3 && !windPairFourth) hits.add('三风刻', flatTiles(...windPungs));
  // 暗刻
  const cp = pungs.filter((s) => s.concealed);
  if (cp.length === 2) hits.add('双暗刻', flatTiles(...cp));
  else if (cp.length === 3) hits.add('三暗刻', flatTiles(...cp));
  else if (cp.length === 4) hits.add('四暗刻', flatTiles(...cp));
  // 杠
  const nk = kongs.length;
  const openKongs = kongs.filter((s) => !s.concealed);
  const closedKongs = kongs.filter((s) => s.concealed);
  if (nk === 4) hits.add('四杠', flatTiles(...kongs));
  else {
    if (openKongs.length) hits.add('明杠', flatTiles(...openKongs), openKongs.length);
    if (closedKongs.length) hits.add('暗杠', flatTiles(...closedKongs), closedKongs.length);
    if (nk === 3) hits.add('三杠', flatTiles(...kongs));
    else if (nk === 2) {
      if (openKongs.length === 2) hits.add('双明杠', flatTiles(...kongs));
      else if (closedKongs.length === 2) hits.add('双暗杠', flatTiles(...kongs));
      else hits.add('明暗杠', flatTiles(...kongs));
    }
  }
  // 四归一
  for (const k of aux.kindsWith4) hits.add('四归一', aux.byKind.get(k));
  // 九莲宝灯
  if (D.meldCount === 0 && comp.suits.size === 1 && !comp.hasHonor) {
    const su = Array.from(comp.suits)[0];
    const c = (r) => aux.counts[KIDX[su + r]];
    if (c(1) >= 3 && c(9) >= 3 && [2, 3, 4, 5, 6, 7, 8].every((r) => c(r) >= 1)) hits.add('九莲宝灯', aux.allTiles);
  }
  if (D.knitted) hits.add('组合龙', aux.allTiles);
  if (D.meldCount === 4 && D.openMelds === 4 && !ctx.selfDraw) hits.add('全求人', D.meldTiles);
  // 和牌张：坎张 / 边张 / 单钓将
  if (aux.soleWait) {
    const wk = aux.winKind;
    const ws = wk[0], wr = rankOfKind(wk);
    const canClosed = chows.some((c) => c.suit === ws && wr >= 2 && wr <= 8 && c.start === wr - 1);
    const canEdge = !isHonorKind(wk) && chows.some((c) => c.suit === ws && ((c.start === 1 && wr === 3) || (c.start === 7 && wr === 7)));
    const canPair = pair.kind === wk;
    if (canClosed) hits.add('坎张', [aux.winTileId]);
    else if (canEdge) hits.add('边张', [aux.winTileId]);
    else if (canPair) hits.add('单钓将', pair.tiles);
  }
}

function evaluateSevenPairs(D, ctx, aux, hits) {
  addContext(hits, ctx, 0);
  addComposition(hits, D.comp);
  let lian = false;
  if (!D.comp.hasHonor && D.comp.suits.size === 1 && D.pairKinds.length === 7) {
    const rs = D.pairKinds.map(rankOfKind).sort(ascending);
    lian = rs.every((r, i) => i === 0 || r === rs[i - 1] + 1);
  }
  if (lian) hits.add('连七对', aux.allTiles); else hits.add('七对', aux.allTiles);
  if (D.comp.allTermHonor) hits.add('全带幺', aux.allTiles);
  for (const k of aux.kindsWith4) hits.add('四归一', aux.byKind.get(k));
}

function evaluateD(D, ctx, aux) {
  const hits = makeHits();
  if (D.form === 'standard') evaluateStandard(D, ctx, aux, hits);
  else if (D.form === 'seven-pairs') evaluateSevenPairs(D, ctx, aux, hits);
  else if (D.form === 'thirteen-orphans') { addContext(hits, ctx, 0); hits.add('十三幺', aux.allTiles); }
  else { addContext(hits, ctx, 0); hits.add(D.form === 'greater-honors-knitted' ? '七星不靠' : '全不靠', aux.allTiles); }
  for (const name of Array.from(hits.map.keys())) {
    const sup = SUPPRESS[name];
    if (sup) for (const t of sup) hits.map.delete(t);
  }
  if (hits.map.size === 0) hits.add('无番和', aux.allTiles);
  let total = 0;
  const fans = [];
  for (const h of hits.map.values()) {
    total += FAN_VALUE[h.name] * h.count;
    fans.push({ name: h.name, value: FAN_VALUE[h.name], count: h.count, tiles: Array.from(h.tiles).sort(ascending) });
  }
  fans.sort((a, b) => (b.value - a.value) || (FAN_ORDER[a.name] - FAN_ORDER[b.name]));
  return { total, fans, decomposition: toPublic(D) };
}

function toPublic(D) {
  const sets = [];
  if (D.form === 'standard') {
    if (D.knitted) {
      // 组合龙：九张牌合成一组 knitted
      const knitTiles = [];
      for (const s of D.sets) if (s.type === 'knitted') knitTiles.push(...s.tiles);
      sets.push({ type: 'knitted', tiles: knitTiles.sort(ascending), concealed: true });
      for (const s of D.sets) if (s.type !== 'knitted') sets.push({ type: s.type, tiles: s.tiles.slice().sort(ascending), concealed: !!s.concealed });
    } else {
      for (const s of D.sets) sets.push({ type: s.type, tiles: s.tiles.slice().sort(ascending), concealed: !!s.concealed });
    }
    sets.push({ type: 'pair', tiles: D.pair.tiles.slice().sort(ascending), concealed: true });
  } else if (D.form === 'seven-pairs') {
    for (const p of D.sets) sets.push({ type: 'pair', tiles: p.tiles.slice().sort(ascending), concealed: true });
  } else {
    // 十三幺、全不靠、七星不靠：整手 14 张作为一组 special
    sets.push({ type: 'special', tiles: D.allTiles.slice().sort(ascending), concealed: true });
  }
  return { form: D.form, sets };
}
