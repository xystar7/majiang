// 番数计算：国标麻将（雀渣 / 国际麻将联盟 MIL 口径）87 条番种、拆解枚举与不计规则
// 规则事实来源：docs/rules-fans.md（§2 番种表、§3 五大计分原则、§4 严格独听、§5 幺九刻细则、
// §6 箭刻/三元/四喜互斥、§7 杠系列与暗刻系列、§8 私货番）
import { KINDS, KIND_META, kindOfId, isFlowerId } from '../../shared/contract.js';

const K34 = KINDS.slice(0, 34);
const KIDX = Object.create(null);
K34.forEach((k, i) => { KIDX[k] = i; });

// 听牌番种名称：字与字之间是 U+30FB「・」
const WAIT_EDGE = '独听\u30fb边张';
const WAIT_CLOSED = '独听\u30fb嵌张';
const WAIT_SINGLE = '独听\u30fb单钓';

/* ---------- 番种表（与 docs/rules-fans.md §2 的 87 条一一对应，按番数升序） ---------- */
const RAW_CATALOG = [
  ['一般高', 1, '同一花色的两副序数相同的顺子；可复计，受套算一次原则约束。'],
  ['喜相逢', 1, '两种不同花色的两副序数相同的顺子；可复计，受套算一次原则约束。'],
  ['连六', 1, '同花色六张序数相连的两副顺子（123456 或 456789）；可复计，受套算一次原则约束。'],
  ['老少副', 1, '同花色的 123 与 789 两副顺子；可复计，受套算一次原则约束。'],
  ['幺九刻', 1, '一、九序数牌或字牌组成的刻子（含杠），每副 1 番；不计场合见幺九刻细则。'],
  ['明杠', 1, '直杠或加杠；杠系列按杠数只取一个番种。'],
  ['缺一门', 1, '和牌中序数牌只有两种花色；推不倒时不计。'],
  ['无字', 1, '和牌中没有字牌。'],
  [WAIT_EDGE, 1, '严格独听，且和牌张只能作 123 的 3 或 789 的 7。'],
  [WAIT_CLOSED, 1, '严格独听，且和牌张只能作顺子中间那张。'],
  [WAIT_SINGLE, 1, '严格独听，且和牌张只能作将牌。'],
  ['自摸', 1, '自己摸进牌成和。'],
  ['花牌', 1, '每花 1 番；不计入起和番，和牌后才计分；补花成和计自摸，不计杠上开花。'],
  ['箭刻', 2, '中/发/白刻子（含杠）仅一副；这副刻子不计幺九刻。'],
  ['圈风刻', 2, '与圈风相同的风牌刻子（含杠）；这副刻子不计幺九刻。'],
  ['门风刻', 2, '与本家门风相同的风牌刻子（含杠）；这副刻子不计幺九刻。'],
  ['门前清', 2, '未吃碰明杠，和他家打出的牌成和。'],
  ['平和', 2, '四副顺子加序数牌作将（字牌作将不算）；不计无字。'],
  ['四归一', 2, '4 张相同的牌归于一家的顺子/刻子/对子/将牌（不含杠），每种计 1 次。'],
  ['双同刻', 2, '两种花色序数相同的两副刻子；可复计；三同刻成立时不计。'],
  ['双暗刻', 2, '两副暗刻；杠系列成立时按杠与暗刻系列规则处理。'],
  ['暗杠', 2, '一副暗杠；杠系列按杠数只取一个番种。'],
  ['断幺', 2, '和牌中没有一、九及字牌；不计无字。'],
  ['全带幺', 4, '每副牌及将牌都含一、九序数牌或字牌。'],
  ['不求人', 4, '未吃碰明杠且自摸成和；不计自摸。'],
  ['双明杠', 4, '两副明杠；杠系列按杠数只取一个番种。'],
  ['和绝张', 4, '和牌张在场上（弃牌河与全部副露）已亮明 3 张；抢杠和时不计。'],
  ['明暗杠', 5, '一副明杠加一副暗杠；杠系列按杠数只取一个番种。'],
  ['碰碰和', 6, '四副刻子（含杠）加将牌。'],
  ['混一色', 6, '一种花色序数牌加字牌。'],
  ['三色三步高', 6, '三种花色各一副顺子，起点依次递增 1（不支持递增 2）。'],
  ['五门齐', 6, '万、筒、条、风、箭五门齐全。'],
  ['全求人', 6, '四副牌全靠吃碰明杠，且单钓和他人打出的牌；不计独听・单钓。'],
  ['双暗杠', 6, '两副暗杠；杠系列按杠数只取一个番种。'],
  ['双箭刻', 6, '两副箭刻且将牌不是第三种箭牌；不计箭刻，这两副刻子不计幺九刻。'],
  ['花龙', 8, '三种花色各一副 123 / 456 / 789 的顺子。'],
  ['推不倒', 8, '全部由中心对称牌面组成（筒 1234589、条 245689、白板）；不计缺一门。'],
  ['三色三同顺', 8, '三种花色序数相同的三副顺子；不计喜相逢。'],
  ['三色三节高', 8, '三种花色各一副刻子（含杠），序号依次递增 1。'],
  ['无番和', 8, '除花牌外数不出任何番种。'],
  ['妙手回春', 8, '摸牌墙最后一张牌成和；不计自摸。'],
  ['海底捞月', 8, '和牌墙摸完后打出的最后一张牌。'],
  ['杠上开花', 8, '开杠后补张成和；不计自摸。'],
  ['抢杠和', 8, '和他人加杠的那张牌；不计和绝张。'],
  ['全不靠', 12, '三种花色 147/258/369 不可错位的单张加字牌，共 14 张无将；不计五门齐；点和不计门前清，自摸不计不求人。'],
  ['组合龙', 12, '含三种花色 147/258/369 不可错位的九张序数牌。'],
  ['大于五', 12, '只由 6–9 的序数牌组成；不计无字。'],
  ['小于五', 12, '只由 1–4 的序数牌组成；不计无字。'],
  ['三风刻', 12, '三副风牌刻子且将牌不是第四种风牌；这三副刻子不计幺九刻。'],
  ['清龙', 16, '同花色 123、456、789 三副顺子；不计连六、老少副。'],
  ['三色双龙会', 16, '两种花色各一副 123 与 789，第三种花色的 5 作将；不计平和、老少副、喜相逢、无字。'],
  ['一色三步高', 16, '同花色三副顺子起点依次递增 1。'],
  ['一色三连环', 16, '同花色三副顺子起点依次递增 2；与一色三步高互斥，优先计步高。'],
  ['全带五', 16, '每副牌及将牌都含 5；不计断幺、无字。'],
  ['三同刻', 16, '三种花色序数相同的三副刻子（含杠）；不计双同刻。'],
  ['三暗刻', 16, '三副暗刻（含暗杠）。'],
  ['七对', 24, '七个对子；点和不计门前清，自摸不计不求人；不存在独听・单钓。'],
  ['七星不靠', 24, '七张字牌加三种花色 147/258/369 中任意七张序数牌，无将；不计全不靠、五门齐；点和不计门前清，自摸不计不求人。'],
  ['全双刻', 24, '只由 2/4/6/8 的刻子与将组成（不接受七对）；不计碰碰和、断幺、无字。'],
  ['清一色', 24, '只由一种花色序数牌组成；不计无字。'],
  ['一色三同顺', 24, '同花色三副序数相同的顺子；不计一色三节高、一般高。'],
  ['一色三节高', 24, '同花色三副刻子序号依次递增 1；不计一色三同顺。'],
  ['全大', 24, '只由 7/8/9 组成；不计大于五、无字。'],
  ['全中', 24, '只由 4/5/6 组成；不计断幺、无字。'],
  ['全小', 24, '只由 1/2/3 组成；不计小于五、无字。'],
  ['一色四步高', 32, '同花色四副顺子起点依次递增 1；不计一色三步高、连六。'],
  ['一色四连环', 32, '同花色四副顺子起点依次递增 2；不计一色三连环、老少副。'],
  ['三杠', 32, '三副杠；杠系列与暗刻系列各取一个番种。'],
  ['混幺九', 32, '一、九序数牌加字牌；不计碰碰和、全带幺、幺九刻。'],
  ['一色四同顺', 48, '同花色四副序数相同的顺子；不计一色三同顺、一色三节高、七对、四归一、一般高。'],
  ['一色四节高', 48, '同花色四副刻子序号依次递增 1；不计一色三同顺、一色三节高、碰碰和。'],
  ['清幺九', 64, '只由 1/9 序数牌组成；不计混幺九、碰碰和、全带幺、双同刻、幺九刻、无字。'],
  ['小四喜', 64, '三副风牌刻子加第四种风牌作将；不计三风刻；这三副刻子不计幺九刻，圈风刻、门风刻可另计。'],
  ['小三元', 64, '两副箭刻加第三种箭牌作将；不计双箭刻、箭刻；这两副刻子不计幺九刻。'],
  ['字一色', 64, '全部字牌；不计混幺九、碰碰和、全带幺、幺九刻。'],
  ['四暗刻', 64, '四副暗刻（含暗杠）；不计碰碰和；点和不计门前清，自摸不计不求人。'],
  ['一色双龙会', 64, '同花色两副 123、两副 789 加该花色 5 作将；不计七对、清一色、平和、一般高、老少副、无字。'],
  ['大四喜', 88, '四副风牌刻子；不计三风刻、碰碰和、圈风刻、门风刻、幺九刻。'],
  ['大三元', 88, '中发白三副刻子；不计双箭刻、箭刻；这三副刻子不计幺九刻。'],
  ['绿一色', 88, '只由 23468 条加发组成；不计混一色（无发可计清一色）。'],
  ['九莲宝灯', 88, '同花色 1112345678999 加该花色任意一张；不计清一色、无字；减计 1 个幺九刻；点和不计门前清，自摸不计不求人。'],
  ['四杠', 88, '四副杠；不计碰碰和、独听・单钓；暗刻系列另计。'],
  ['连七对', 88, '同花色七个连续对子；不计七对、清一色、无字、独听・单钓；点和不计门前清，自摸不计不求人。'],
  ['十三幺', 88, '十三种幺九牌各一张加其中一种成对；不计混幺九、五门齐；点和不计门前清，自摸不计不求人。'],
  ['天和', 8, '私货番（默认关闭）：庄家起手补花后直接成和；不计不求人、自摸及独听三类。'],
  ['地和', 8, '私货番（默认关闭）：闲家和庄家本局打出的第一张牌；不计门前清、不求人。'],
  ['人和', 8, '私货番（默认关闭）：闲家尚未摸牌即和牌，或首次摸牌即自摸成和；不计门前清、不求人，自摸成和时不计自摸。'],
];

export const FAN_CATALOG = Object.freeze(
  RAW_CATALOG.map(([name, value, description]) => Object.freeze({ name, value, description }))
    .sort((a, b) => a.value - b.value)
);
const FAN_VALUE = Object.create(null);
const FAN_ORDER = Object.create(null);
FAN_CATALOG.forEach((f, i) => { FAN_VALUE[f.name] = f.value; FAN_ORDER[f.name] = i; });

/* ---------- 3.1-1 整体不计：左侧番种成立时，右侧番种整条删除（逐条照 §2「不计」列） ---------- */
const SUPPRESS = {
  '平和': ['无字'],
  '不求人': ['自摸'],
  '双箭刻': ['箭刻'],
  '全求人': [WAIT_SINGLE],
  '三色三同顺': ['喜相逢'],
  '抢杠和': ['和绝张'],
  '杠上开花': ['自摸'],
  '妙手回春': ['自摸'],
  '推不倒': ['缺一门'],
  '全不靠': ['五门齐'],
  '大于五': ['无字'],
  '小于五': ['无字'],
  '清龙': ['连六', '老少副'],
  '三色双龙会': ['平和', '老少副', '喜相逢', '无字'],
  '一色三步高': ['一色三连环'],
  '全带五': ['断幺', '无字'],
  '三同刻': ['双同刻'],
  '七星不靠': ['全不靠', '五门齐'],
  '全双刻': ['碰碰和', '断幺', '无字'],
  '清一色': ['无字'],
  '一色三同顺': ['一色三节高', '一般高'],
  '一色三节高': ['一色三同顺'],
  '全大': ['大于五', '无字'],
  '全中': ['断幺', '无字'],
  '全小': ['小于五', '无字'],
  '一色四步高': ['一色三步高', '一色四连环', '连六'],
  '一色四连环': ['一色三连环', '老少副'],
  '混幺九': ['碰碰和', '全带幺', '幺九刻'],
  '一色四同顺': ['一色三同顺', '一色三节高', '七对', '四归一', '一般高'],
  '一色四节高': ['一色三同顺', '一色三节高', '碰碰和'],
  '清幺九': ['混幺九', '碰碰和', '全带幺', '双同刻', '幺九刻', '无字'],
  '小四喜': ['三风刻'],
  '小三元': ['双箭刻', '箭刻'],
  '字一色': ['混幺九', '碰碰和', '全带幺', '幺九刻'],
  '四暗刻': ['碰碰和'],
  '一色双龙会': ['七对', '清一色', '平和', '一般高', '老少副', '无字'],
  '大四喜': ['三风刻', '碰碰和', '圈风刻', '门风刻', '幺九刻'],
  '大三元': ['双箭刻', '箭刻'],
  '绿一色': ['混一色'],
  '九莲宝灯': ['清一色', '无字'],
  '四杠': ['碰碰和', WAIT_SINGLE],
  '连七对': ['七对', '清一色', '无字', WAIT_SINGLE],
  '十三幺': ['混幺九', '五门齐'],
};

/* ---------- 3.1-2 按和牌方式不计 ---------- */
const MODE_FANS = ['七对', '七星不靠', '全不靠', '十三幺', '连七对', '九莲宝灯', '四暗刻'];

/* ---------- §8 私货番：天和 / 地和 / 人和 ---------- */
const BLESSING_FANS = { tian: '天和', di: '地和', ren: '人和' };
const BLESSING_SUPPRESS = {
  tian: [WAIT_EDGE, WAIT_CLOSED, WAIT_SINGLE, '不求人', '自摸', '门前清'],
  di: ['不求人', '门前清'],
  ren: ['不求人', '门前清', '自摸'],
};

/* ---------- 顺子番分组（§3.2 / §3.5） ---------- */
const SMALL_CHOW_FANS = ['一般高', '喜相逢', '连六', '老少副'];   // 类型优先级从高到低
const THREE_CHOW_FANS = ['清龙', '一色三同顺', '一色三节高', '一色三步高', '一色三连环', '花龙', '三色三同顺', '三色三节高', '三色三步高'];
const FOUR_CHOW_FANS = ['一色双龙会', '三色双龙会', '一色四同顺', '一色四步高', '一色四连环'];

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

/* ---------- 辅助：严格独听（§4）——整手牌形式上只听一种牌 ---------- */
function computeSoleWait(before, meldCount, winKind) {
  const winIdx = KIDX[winKind];
  const H = before.slice();
  for (let i = 0; i < 34; i++) {
    if (i === winIdx) continue;
    // 已用满 4 张、形式上仍在听的牌也算多面听，不跳过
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
// 14 张（无副露）里是否含三种花色 147/258/369 不可错位的九张序数牌
function knittedNinePresent(counts) {
  const suits = ['m', 'p', 's'];
  for (const perm of KNITTED_PERMS) {
    let ok = true;
    for (let si = 0; si < 3 && ok; si++) {
      for (const r of KNITTED_GROUPS[perm[si]]) {
        if (counts[KIDX[suits[si] + r]] < 1) { ok = false; break; }
      }
    }
    if (ok) return true;
  }
  return false;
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
    blessing: (c0.blessing === 'tian' || c0.blessing === 'di' || c0.blessing === 'ren') ? c0.blessing : null,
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
  scored.sort((a, b) => (b.total - a.total) || comparePref(a._pref, b._pref) || (a._i - b._i));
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

function addOnce(hits, name, tiles) {
  if (!hits.map.has(name)) hits.add(name, tiles);
}

function addContext(hits, ctx, openMelds) {
  if (ctx.selfDraw) hits.add('自摸');
  if (ctx.isKongBloom) hits.add('杠上开花');
  if (ctx.isLastDraw) hits.add('妙手回春');
  if (ctx.isLastDiscard) hits.add('海底捞月');
  if (ctx.isLastTile) hits.add('和绝张');
  if (ctx.isRobbingKong) hits.add('抢杠和');
  if (openMelds === 0) { if (ctx.selfDraw) hits.add('不求人'); else hits.add('门前清'); }
  const bf = ctx.blessing ? BLESSING_FANS[ctx.blessing] : null;
  if (bf) hits.add(bf);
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

/* ---------- 一般高 / 喜相逢 / 连六 / 老少副：套算一次（§3.5） ---------- */
function chowPairMatches(type, a, b) {
  if (type === '一般高') return a.suit === b.suit && a.start === b.start;
  if (type === '喜相逢') return a.suit !== b.suit && a.start === b.start;
  if (type === '连六') return a.suit === b.suit && Math.abs(a.start - b.start) === 3;
  if (type === '老少副') return a.suit === b.suit && ((a.start === 1 && b.start === 7) || (a.start === 7 && b.start === 1));
  return false;
}

// 每多计一个，至少用上一副尚未参与过组合的顺子（套算一次）
function canOrderMasks(masks) {
  function rec(rest, used) {
    if (!rest.length) return true;
    for (let i = 0; i < rest.length; i++) {
      const m = rest[i];
      if ((m & ~used) === 0) continue;
      const next = rest.slice(0, i).concat(rest.slice(i + 1));
      if (rec(next, used | m)) return true;
    }
    return false;
  }
  return rec(masks, 0);
}

// 同一类型的所有「两两不相交的顺子对」组合（同一副顺子不得参与两个同类型番），含空组合
function matchingsOfPairs(pairs) {
  const out = [[]];
  const cur = [];
  const rec = (start, usedMask) => {
    for (let k = start; k < pairs.length; k++) {
      const p = pairs[k];
      if (p.mask & usedMask) continue;
      cur.push(p);
      out.push(cur.slice());
      rec(k + 1, usedMask | p.mask);
      cur.pop();
    }
  };
  rec(0, 0);
  return out;
}

function addSmallChowFans(hits, chows) {
  if (chows.length < 2) return;
  const present = hits.map;
  // 整体不计：已被已成立番种排除的类型不参与选择
  const blocked = new Set();
  for (const name of present.keys()) {
    const sup = SUPPRESS[name];
    if (sup) for (const t of sup) blocked.add(t);
  }
  // 上限：存在四副顺子番 → 一个都不计；存在三副顺子番 → 合计最多 1 个；否则 顺子数 − 1
  const hasFour = FOUR_CHOW_FANS.some((n) => present.has(n));
  const hasThree = THREE_CHOW_FANS.some((n) => present.has(n));
  const limit = hasFour ? 0 : hasThree ? 1 : Math.min(chows.length - 1, 3);
  if (limit <= 0) return;
  const groups = [];
  for (const type of SMALL_CHOW_FANS) {
    if (blocked.has(type)) continue;
    const pairs = [];
    for (let i = 0; i < chows.length; i++) for (let j = i + 1; j < chows.length; j++) {
      if (chowPairMatches(type, chows[i], chows[j])) pairs.push({ type, i, j, mask: (1 << i) | (1 << j) });
    }
    if (!pairs.length) continue;
    groups.push({ type, options: matchingsOfPairs(pairs) });
  }
  if (!groups.length) return;
  let best = null;
  const chosen = [];
  // 择优：先比总个数（最多者胜），再比各类型次数字典序 一般高 ＞ 喜相逢 ＞ 连六 ＞ 老少副
  const scoreOf = (items) => {
    const s = [items.length];
    for (const t of SMALL_CHOW_FANS) s.push(items.filter((c) => c.type === t).length);
    return s;
  };
  const isBetter = (a, b) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
  };
  const rec = (idx) => {
    if (idx === groups.length) {
      if (!chosen.length || chosen.length > limit) return;
      if (!canOrderMasks(chosen.map((c) => c.mask))) return;
      const sc = scoreOf(chosen);
      if (!best || isBetter(sc, best.score)) best = { score: sc, items: chosen.slice() };
      return;
    }
    for (const opt of groups[idx].options) {
      const before = chosen.length;
      for (const p of opt) chosen.push(p);
      rec(idx + 1);
      chosen.length = before;
    }
  };
  rec(0);
  if (!best) return;
  for (const item of best.items) hits.add(item.type, flatTiles(chows[item.i], chows[item.j]));
}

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

  // 九莲宝灯（幺九刻要减计 1 个，先判定）
  let nineGates = false;
  if (D.meldCount === 0 && comp.suits.size === 1 && !comp.hasHonor) {
    const su = Array.from(comp.suits)[0];
    const cnt = (r) => aux.counts[KIDX[su + r]];
    nineGates = cnt(1) >= 3 && cnt(9) >= 3 && [2, 3, 4, 5, 6, 7, 8].every((r) => cnt(r) >= 1);
  }

  // 三元 / 四喜 / 三风刻 互斥（§6）
  const dragonPungs = pungs.filter((s) => isDragonKind(s.kind));
  const windPungs = pungs.filter((s) => isWindKind(s.kind));
  if (dragonPungs.length === 1) hits.add('箭刻', dragonPungs[0].tiles);
  else if (dragonPungs.length === 2) {
    if (isDragonKind(pair.kind) && !dragonPungs.some((s) => s.kind === pair.kind)) hits.add('小三元', [...flatTiles(...dragonPungs), ...pair.tiles]);
    else hits.add('双箭刻', flatTiles(...dragonPungs));
  } else if (dragonPungs.length === 3) hits.add('大三元', flatTiles(...dragonPungs));
  if (windPungs.length === 4) hits.add('大四喜', flatTiles(...windPungs));
  const windPairFourth = windPungs.length === 3 && isWindKind(pair.kind) && !windPungs.some((s) => s.kind === pair.kind);
  if (windPairFourth) hits.add('小四喜', [...flatTiles(...windPungs), ...pair.tiles]);
  if (windPungs.length === 3 && !windPairFourth) hits.add('三风刻', flatTiles(...windPungs));

  // 圈风刻 / 门风刻
  const roundKind = 'z' + (ctx.roundWind + 1);
  const seatKind = 'z' + (ctx.seatWind + 1);
  for (const s of pungs) {
    if (s.kind === roundKind) hits.add('圈风刻', s.tiles);
    if (s.kind === seatKind) hits.add('门风刻', s.tiles);
  }

  // 幺九刻（§5）：整体不计 + 按牌组局部不计 + 九莲宝灯减计 1 个
  const zeroWaiji = hits.map.has('字一色') || hits.map.has('清幺九') || hits.map.has('混幺九');
  if (!zeroWaiji) {
    const waiji = [];
    for (const s of pungs) {
      if (!isTermOrHonor(s.kind)) continue;
      if (isDragonKind(s.kind)) continue;                              // 箭刻 / 双箭刻 / 小三元 / 大三元 的刻子
      if (s.kind === roundKind || s.kind === seatKind) continue;       // 圈风刻 / 门风刻 的那一副风刻
      if (windPungs.length >= 3) continue;                             // 三风刻 / 小四喜 / 大四喜 的刻子
      waiji.push(s);
    }
    if (nineGates && waiji.length) waiji.pop();
    if (waiji.length) hits.add('幺九刻', flatTiles(...waiji), waiji.length);
  }

  // 刻子相关：双同刻逐对计；三同刻 / 三色三节高 / 一色三节高 / 一色四节高 每个最多计一次
  const suitedPungs = pungs.filter((s) => isSuitedKind(s.kind));
  forEachPair(suitedPungs, (a, b) => {
    if (a.kind[0] !== b.kind[0] && rankOfKind(a.kind) === rankOfKind(b.kind)) hits.add('双同刻', flatTiles(a, b));
  });
  forEachTriple(suitedPungs, (a, b, c) => {
    const ranks = [rankOfKind(a.kind), rankOfKind(b.kind), rankOfKind(c.kind)].sort(ascending);
    const suits = new Set([a.kind[0], b.kind[0], c.kind[0]]);
    if (suits.size === 3 && ranks[0] === ranks[2]) addOnce(hits, '三同刻', flatTiles(a, b, c));
    if (suits.size === 3 && ranks[1] === ranks[0] + 1 && ranks[2] === ranks[1] + 1) addOnce(hits, '三色三节高', flatTiles(a, b, c));
    if (suits.size === 1 && ranks[1] === ranks[0] + 1 && ranks[2] === ranks[1] + 1) addOnce(hits, '一色三节高', flatTiles(a, b, c));
  });
  if (suitedPungs.length === 4) {
    const suits = new Set(suitedPungs.map((s) => s.kind[0]));
    const rs = suitedPungs.map((s) => rankOfKind(s.kind)).sort(ascending);
    if (suits.size === 1 && rs[1] === rs[0] + 1 && rs[2] === rs[1] + 1 && rs[3] === rs[2] + 1) addOnce(hits, '一色四节高', flatTiles(...suitedPungs));
  }

  // 顺子相关：三副 / 四副顺子番，每个最多计一次（§3.3）
  for (let i = 0; i < chows.length; i++) for (let j = i + 1; j < chows.length; j++) for (let k = j + 1; k < chows.length; k++) {
    const a = chows[i], b = chows[j], c = chows[k];
    const starts = [a.start, b.start, c.start].sort(ascending);
    const suits = new Set([a.suit, b.suit, c.suit]);
    const tiles = flatTiles(a, b, c);
    if (suits.size === 1) {
      if (starts[0] === starts[2]) addOnce(hits, '一色三同顺', tiles);
      if (starts[0] === 1 && starts[1] === 4 && starts[2] === 7) addOnce(hits, '清龙', tiles);
      if (starts[1] === starts[0] + 1 && starts[2] === starts[1] + 1) addOnce(hits, '一色三步高', tiles);
      if (starts[1] === starts[0] + 2 && starts[2] === starts[1] + 2) addOnce(hits, '一色三连环', tiles);
    } else if (suits.size === 3) {
      if (starts[0] === starts[2]) addOnce(hits, '三色三同顺', tiles);
      if (starts[0] === 1 && starts[1] === 4 && starts[2] === 7) addOnce(hits, '花龙', tiles);
      if (starts[1] === starts[0] + 1 && starts[2] === starts[1] + 1) addOnce(hits, '三色三步高', tiles);
    }
  }
  if (chows.length === 4) {
    const sameSuit = chows.every((c) => c.suit === chows[0].suit);
    const starts = chows.map((c) => c.start).sort(ascending);
    const tiles = flatTiles(...chows);
    if (sameSuit) {
      if (starts[1] === starts[0] + 1 && starts[2] === starts[1] + 1 && starts[3] === starts[2] + 1) addOnce(hits, '一色四步高', tiles);
      if (starts[1] === starts[0] + 2 && starts[2] === starts[1] + 2 && starts[3] === starts[2] + 2) addOnce(hits, '一色四连环', tiles);
      if (starts[0] === starts[3]) addOnce(hits, '一色四同顺', tiles);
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

  // 暗刻系列（§7）：暗杠计入暗刻；按暗刻总数 2 / 3 / 4 → 双暗刻 / 三暗刻 / 四暗刻
  const cp = pungs.filter((s) => s.concealed);
  if (cp.length === 4) hits.add('四暗刻', flatTiles(...cp));
  else if (cp.length === 3) hits.add('三暗刻', flatTiles(...cp));
  else if (cp.length === 2) hits.add('双暗刻', flatTiles(...cp));

  // 杠系列（§7）：按杠数只取一个番种
  const nk = kongs.length;
  const openKongs = kongs.filter((s) => !s.concealed);
  const closedKongs = kongs.filter((s) => s.concealed);
  if (nk === 4) hits.add('四杠', flatTiles(...kongs));
  else if (nk === 3) hits.add('三杠', flatTiles(...kongs));
  else if (nk === 2) {
    if (openKongs.length === 2) hits.add('双明杠', flatTiles(...kongs));
    else if (closedKongs.length === 2) hits.add('双暗杠', flatTiles(...kongs));
    else hits.add('明暗杠', flatTiles(...kongs));
  } else if (nk === 1) {
    if (closedKongs.length === 1) hits.add('暗杠', flatTiles(...kongs));
    else hits.add('明杠', flatTiles(...kongs));
  }

  // 四归一（每种计 1 次）
  for (const k of aux.kindsWith4) hits.add('四归一', aux.byKind.get(k));
  if (nineGates) hits.add('九莲宝灯', aux.allTiles);
  if (D.knitted) hits.add('组合龙', aux.allTiles);
  if (D.meldCount === 4 && D.openMelds === 4 && !ctx.selfDraw) hits.add('全求人', D.meldTiles);

  // 一般高 / 喜相逢 / 连六 / 老少副：套算一次（§3.5）
  addSmallChowFans(hits, chows);

  // 独听・边张 / 独听・嵌张 / 独听・单钓：严格独听（§4），互斥，优先级 边张 ＞ 嵌张 ＞ 单钓
  // 组合龙基本型例外：按拆解中的和牌张角色判定，仍可计
  if (aux.soleWait || D.knitted) {
    const wk = aux.winKind;
    const ws = wk[0], wr = rankOfKind(wk);
    const canEdge = !isHonorKind(wk) && chows.some((c) => c.suit === ws && ((c.start === 1 && wr === 3) || (c.start === 7 && wr === 7)));
    const canClosed = !isHonorKind(wk) && wr >= 2 && wr <= 8 && chows.some((c) => c.suit === ws && c.start === wr - 1);
    const canPair = pair.kind === wk;
    if (canEdge) hits.add(WAIT_EDGE, [aux.winTileId]);
    else if (canClosed) hits.add(WAIT_CLOSED, [aux.winTileId]);
    else if (canPair) hits.add(WAIT_SINGLE, pair.tiles);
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

/* ---------- 不计规则应用 ----------
 * 先求「最终保留的番种集合」，再由最终集合决定谁抑制谁：
 * 例如 不求人 只有在最终仍被保留时才删 自摸；不求人本身被七对 / 十三幺 / 不靠 / 九莲宝灯 / 四暗刻
 * 这类牌型强制抑制时，自摸照计。按「orig \ 抑制(当前保留集合)」迭代到不动点。 */
function applySuppression(hits, ctx) {
  const orig = Array.from(hits.map.keys());
  const deletionsFor = (kept) => {
    const del = new Set();
    for (const name of kept) {
      const sup = SUPPRESS[name];
      if (sup) for (const t of sup) del.add(t);
    }
    if (MODE_FANS.some((n) => kept.has(n))) { del.add('门前清'); del.add('不求人'); }
    const bs = ctx.blessing ? BLESSING_SUPPRESS[ctx.blessing] : null;
    if (bs) for (const t of bs) del.add(t);
    return del;
  };
  const sameSet = (a, b) => {
    if (a.size !== b.size) return false;
    for (const n of a) if (!b.has(n)) return false;
    return true;
  };
  let kept = new Set(orig);
  for (let round = 0; round < 12; round++) {
    const del = deletionsFor(kept);
    const next = new Set();
    for (const n of orig) if (!del.has(n)) next.add(n);
    if (sameSet(next, kept)) { kept = next; break; }
    kept = next;
  }
  for (const n of Array.from(hits.map.keys())) if (!kept.has(n)) hits.map.delete(n);
}

/* ---------- 3.4 就高不就低：总分相同时的择一顺序 ---------- */
function decompositionPref(D, hits) {
  const has = (n) => hits.map.has(n);
  return [
    D.form === 'standard' ? 0 : D.form === 'seven-pairs' ? 1 : 2,          // 基本和牌型优先于七对计法
    has('一色三同顺') ? 0 : has('一色三节高') ? 1 : 2,                      // 一色三同顺 优先 一色三节高
    has('三同刻') ? 0 : has('三暗刻') ? 1 : 2,                              // 三同刻 优先 三暗刻
    has('一色三步高') ? 0 : has('一色三连环') ? 1 : 2,                      // 一色三步高 优先 一色三连环
    D.pair ? -rankOfKind(D.pair.kind) : 0,                                  // 将牌数值越大越好
  ];
}
function comparePref(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function evaluateD(D, ctx, aux) {
  const hits = makeHits();
  if (D.form === 'standard') evaluateStandard(D, ctx, aux, hits);
  else if (D.form === 'seven-pairs') evaluateSevenPairs(D, ctx, aux, hits);
  else if (D.form === 'thirteen-orphans') { addContext(hits, ctx, 0); hits.add('十三幺', aux.allTiles); }
  else {
    addContext(hits, ctx, 0);
    hits.add(D.form === 'greater-honors-knitted' ? '七星不靠' : '全不靠', aux.allTiles);
    // 雀渣「全不靠」牌例：手牌含 147/258/369 九张序数牌时，组合龙与全不靠同时计
    if (knittedNinePresent(aux.counts)) hits.add('组合龙', aux.allTiles);
  }
  applySuppression(hits, ctx);
  const pref = decompositionPref(D, hits);
  if (hits.map.size === 0) hits.add('无番和', aux.allTiles);
  let total = 0;
  const fans = [];
  for (const h of hits.map.values()) {
    total += FAN_VALUE[h.name] * h.count;
    fans.push({ name: h.name, value: FAN_VALUE[h.name], count: h.count, tiles: Array.from(h.tiles).sort(ascending) });
  }
  fans.sort((a, b) => (b.value - a.value) || (FAN_ORDER[a.name] - FAN_ORDER[b.name]));
  return { total, fans, decomposition: toPublic(D), _pref: pref };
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
