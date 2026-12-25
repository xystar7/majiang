// 验收用例的公共工具。主 Agent 维护，不属于子代理交付范围。
import { idOfKind, kindOfId, KIND_META } from '../../shared/contract.js';

/** 'm1 m1 p5' -> 牌 id 列表（同种牌依次取第 0、1、2… 张） */
export function ids(spec) {
  const used = new Map();
  return String(spec).trim().split(/\s+/).filter(Boolean).map((kind) => {
    if (!KIND_META[kind]) throw new Error('未知牌种 ' + kind);
    const c = used.get(kind) || 0;
    if (c >= KIND_META[kind].copies) throw new Error('超出张数 ' + kind);
    used.set(kind, c + 1);
    return idOfKind(kind, c);
  });
}

/** 构造副露。mode: chi | ming | an | bu */
export function meld(mode, spec, fromSeat = -1) {
  const tiles = ids(spec);
  const exposed = mode === 'chi' || mode === 'ming';
  return {
    type: mode === 'chi' ? 'chi' : mode === 'an' ? 'gang' : mode === 'bu' ? 'gang' : mode === 'ming' ? 'gang' : 'peng',
    mode,
    tiles,
    fromSeat,
    claimedId: exposed ? tiles[tiles.length - 1] : -1
  };
}

/**
 * 用例 -> calculateFan 的输入。
 * hand 是和牌前的 13-3k 张手牌，win 是和牌张的牌种；
 * 自摸时把和牌张并入 hand（14-3k 张），点和时和牌张留在 hand 之外。
 */
export function buildInput(c) {
  const hand = ids(c.hand);
  const used = new Map();
  for (const id of hand) {
    const kind = kindOfId(id);
    used.set(kind, (used.get(kind) || 0) + 1);
  }
  const winKind = String(c.win).trim();
  const copy = used.get(winKind) || 0;
  if (copy >= KIND_META[winKind].copies) throw new Error('和牌张超出张数 ' + winKind);
  const winTile = idOfKind(winKind, copy);
  const selfDraw = c.selfDraw !== false;
  if (selfDraw) hand.push(winTile);
  return {
    hand,
    winTile,
    melds: c.melds || [],
    flowers: ids(c.flowers || ''),
    context: {
      selfDraw,
      seatWind: c.seatWind ?? 0,
      roundWind: c.roundWind ?? 0,
      isLastTile: !!c.isLastTile,
      isLastDiscard: !!c.isLastDiscard,
      isLastDraw: !!c.isLastDraw,
      isKongBloom: !!c.isKongBloom,
      isRobbingKong: !!c.isRobbingKong
    }
  };
}

/** 82 条番种的名称与番数（抄自 docs/rules-fans.md） */
export const FAN_VALUES = {
  '花牌': 1, '幺九刻': 1, '自摸': 1, '坎张': 1, '无字': 1, '连六': 1, '喜相逢': 1, '缺一门': 1, '明杠': 1, '单钓将': 1, '边张': 1, '一般高': 1, '老少副': 1,
  '平和': 2, '箭刻': 2, '断幺': 2, '圈风刻': 2, '门风刻': 2, '四归一': 2, '门前清': 2, '双同刻': 2, '双暗刻': 2, '暗杠': 2,
  '和绝张': 4, '不求人': 4, '全带幺': 4, '双明杠': 4,
  '明暗杠': 5,
  '混一色': 6, '三色三步高': 6, '五门齐': 6, '碰碰和': 6, '全求人': 6, '双箭刻': 6, '双暗杠': 6,
  '三色三同顺': 8, '花龙': 8, '抢杠和': 8, '杠上开花': 8, '海底捞月': 8, '无番和': 8, '妙手回春': 8, '三色三节高': 8, '推不倒': 8,
  '大于五': 12, '小于五': 12, '全不靠': 12, '组合龙': 12, '三风刻': 12,
  '清龙': 16, '一色三步高': 16, '三暗刻': 16, '三同刻': 16, '全带五': 16, '三色双龙会': 16,
  '清一色': 24, '七对': 24, '一色三节高': 24, '七星不靠': 24, '全大': 24, '全小': 24, '全中': 24, '一色三同顺': 24, '全双刻': 24,
  '混幺九': 32, '三杠': 32, '一色四步高': 32,
  '一色四节高': 48, '一色四同顺': 48,
  '小三元': 64, '四暗刻': 64, '字一色': 64, '小四喜': 64, '清幺九': 64, '一色双龙会': 64,
  '十三幺': 88, '大三元': 88, '绿一色': 88, '四杠': 88, '大四喜': 88, '九莲宝灯': 88, '连七对': 88
};
