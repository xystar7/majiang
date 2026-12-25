// 人机：只使用 view 中的可见信息，返回合法且确定的动作
import { KINDS, KIND_META, kindOfId } from '../../shared/contract.js';
import { shantenOfCounts } from './shanten.js';

const K34 = KINDS.slice(0, 34);
const IDX = Object.create(null);
K34.forEach((k, i) => { IDX[k] = i; });

function countsOfIds(ids) {
  const c = new Array(34).fill(0);
  for (const id of ids) { const k = kindOfId(id); if (IDX[k] !== undefined) c[IDX[k]]++; }
  return c;
}

// 场上已公开的牌（弃牌河与副露，按实体牌去重）
function viewPublicCounts(view) {
  const ids = new Set();
  for (const s of view.seats) {
    for (const id of (s.discards || [])) ids.add(id);
    for (const m of (s.melds || [])) for (const id of (m.tiles || [])) ids.add(id);
  }
  const c = new Map();
  for (const id of ids) { const k = kindOfId(id); c.set(k, (c.get(k) || 0) + 1); }
  return c;
}

// 番种潜力（粗略）：花色集中度、断幺、碰碰和、杠、门前清等
function potentialOf(counts, melds) {
  const suits = new Set();
  let hasHonor = false, hasTerminal = false, hasWind = false, hasDragon = false;
  const addKind = (k) => {
    if (k[0] === 'z') { hasHonor = true; if (Number(k[1]) <= 4) hasWind = true; else hasDragon = true; }
    else { suits.add(k[0]); if (k[1] === '1' || k[1] === '9') hasTerminal = true; }
  };
  for (let i = 0; i < 34; i++) for (let c = 0; c < counts[i]; c++) addKind(K34[i]);
  let openMelds = 0, pungs = 0, kongs = 0;
  for (const m of (melds || [])) {
    if (m.type === 'chi') { for (const id of m.tiles) addKind(kindOfId(id)); }
    else if (m.type === 'peng') { pungs++; addKind(kindOfId(m.tiles[0])); }
    else if (m.type === 'gang') { pungs++; kongs++; addKind(kindOfId(m.tiles[0])); }
    if (!(m.type === 'gang' && m.mode === 'an')) openMelds++;
  }
  let p = 0;
  if (openMelds === 0) p += 2; else p -= 0.5;
  if (suits.size === 1 && !hasHonor) p += openMelds === 0 ? 10 : 5;
  else if (suits.size === 1 && hasHonor) p += 5;
  if (!hasHonor && !hasTerminal) p += 2;
  if (pungs >= 2) p += 1.2 * pungs;
  if (kongs > 0) p += 1.5 * kongs;
  if (suits.size === 3 && hasWind && hasDragon) p += 1;
  return p;
}

// 危险度：中张 > 边张/字牌；已公开越多越安全；对手打过或对手副露门类更集中时调整
function dangerOf(kind, view, ownSeat, pub) {
  const meta = KIND_META[kind];
  let base;
  if (meta.honor) base = 2;
  else { const r = meta.rank; base = r === 5 ? 5 : (r === 4 || r === 6) ? 4 : (r === 3 || r === 7) ? 3 : 2; }
  const visible = pub.get(kind) || 0;
  const outside = Math.max(0, 4 - visible);
  let d = base * (outside / 4);
  let inOppRiver = 0;
  for (const s of view.seats) {
    if (s.seat === ownSeat) continue;
    if ((s.discards || []).some((id) => kindOfId(id) === kind)) inOppRiver++;
  }
  d *= 1 - 0.1 * Math.min(inOppRiver, 2);
  if (!meta.honor) {
    for (const s of view.seats) {
      if (s.seat === ownSeat) continue;
      const ms = s.melds || [];
      if (!ms.length) continue;
      for (const m of ms) { if (m.type === 'chi' && kindOfId(m.tiles[0])[0] === kind[0]) { d *= 1.15; break; } }
    }
  }
  return d;
}

// 进张数：摸到哪些牌可以让向听数下降（按场上可见信息估算剩余张数）
function ukeireOf(counts13, meldCount, pub, memo) {
  const s0 = shantenOfCounts(counts13, meldCount, memo);
  const c = counts13.slice();
  let total = 0;
  for (let i = 0; i < 34; i++) {
    const k = K34[i];
    const rem = 4 - (pub.get(k) || 0) - counts13[i];
    if (rem <= 0 || counts13[i] >= 4) continue;
    c[i]++;
    const s1 = shantenOfCounts(c, meldCount, memo);
    c[i]--;
    if (s1 < s0) total += rem;
  }
  return total;
}

function decideTurn(view, actions, ownSeat, memo) {
  const hu = actions.find((a) => a.type === 'hu');
  if (hu) return { action: hu, reason: '可以和牌，直接和出' };
  const me = view.seats[ownSeat];
  const hand = Array.isArray(me.hand) ? me.hand : [];
  const melds = me.melds || [];
  const base = countsOfIds(hand);
  const pub = viewPublicCounts(view);
  const discards = actions.filter((a) => a.type === 'discard');
  const gangs = actions.filter((a) => a.type === 'gang');
  const cands = [];
  for (const d of discards) {
    const k = kindOfId(d.tileId);
    const c2 = base.slice();
    c2[IDX[k]]--;
    const s = shantenOfCounts(c2, melds.length, memo);
    cands.push({ action: d, kind: k, ki: IDX[k], counts: c2, shanten: s, ukeire: 0, pot: potentialOf(c2, melds), danger: dangerOf(k, view, ownSeat, pub) });
  }
  let minS = Infinity;
  for (const c of cands) if (c.shanten < minS) minS = c.shanten;
  if (minS <= 3) {
    const pool = cands.filter((c) => c.shanten === minS);
    pool.sort((a, b) => (b.pot - a.pot) || (a.danger - b.danger) || (a.ki - b.ki));
    for (const c of pool.slice(0, 6)) c.ukeire = ukeireOf(c.counts, melds.length, pub, memo);
  }
  const scoreOf = (c) => c.ukeire * 1 + c.pot * 1.5 - c.danger * 0.8;
  cands.sort((a, b) => (a.shanten - b.shanten) || (scoreOf(b) - scoreOf(a)) || (a.ki - b.ki));
  const best = cands.length ? cands[0] : null;

  // 开杠：仅在向听不劣于最佳弃牌、且能提高番种潜力（或直接改善向听）时执行
  let bestGang = null;
  for (const g of gangs) {
    const k = kindOfId(g.tileId);
    const c2 = base.slice();
    let melds2;
    if (g.mode === 'an') {
      c2[IDX[k]] -= 4;
      melds2 = [...melds, { type: 'gang', mode: 'an', tiles: [g.tileId, g.tileId, g.tileId, g.tileId] }];
    } else {
      c2[IDX[k]] -= 1;
      melds2 = melds.map((m) => (m.type === 'peng' && kindOfId(m.tiles[0]) === k) ? { type: 'gang', mode: 'bu', tiles: [...m.tiles, g.tileId] } : m);
    }
    const s = shantenOfCounts(c2, melds2.length, memo);
    const pot = potentialOf(c2, melds2);
    let improves;
    if (!best) improves = true;
    else if (s < best.shanten) improves = true;
    else if (s === best.shanten && pot > best.pot + 0.5) improves = true;
    else improves = false;
    if (!improves) continue;
    if (!bestGang || s < bestGang.s || (s === bestGang.s && pot > bestGang.pot)) {
      bestGang = { action: g, s, pot, reason: g.mode === 'an' ? '暗杠不损牌型并能增加番数' : '补杠不损牌型并能增加番数' };
    }
  }
  if (bestGang) return { action: bestGang.action, reason: bestGang.reason };
  if (!best) return { action: actions[0], reason: '按规则执行可用动作' };
  const nm = KIND_META[best.kind] ? KIND_META[best.kind].name : best.kind;
  let reason;
  if (best.shanten <= 0) reason = '打出' + nm + '后听牌';
  else if (best.pot >= 8) reason = '打出' + nm + '，保持' + best.shanten + '向听并保留番种潜力';
  else reason = '打出' + nm + '，向听数最小（' + best.shanten + '向听）';
  return { action: best.action, reason };
}

function decideClaim(view, actions, ownSeat, memo) {
  const hu = actions.find((a) => a.type === 'hu');
  if (hu) return { action: hu, reason: '可以和牌，直接和出' };
  const pass = actions.find((a) => a.type === 'pass');
  const me = view.seats[ownSeat];
  const hand = Array.isArray(me.hand) ? me.hand : [];
  const melds = me.melds || [];
  const base = countsOfIds(hand);
  const s0 = shantenOfCounts(base, melds.length, memo);
  const p0 = potentialOf(base, melds);
  let best = null;
  for (const a of actions) {
    if (a.type !== 'peng' && a.type !== 'gang' && a.type !== 'chi') continue;
    const k = kindOfId(a.tileId);
    const c2 = base.slice();
    let melds2;
    if (a.type === 'peng') {
      if (c2[IDX[k]] < 2) continue;
      c2[IDX[k]] -= 2;
      melds2 = [...melds, { type: 'peng', mode: 'peng', tiles: [a.tileId, a.tileId, a.tileId] }];
    } else if (a.type === 'gang') {
      if (c2[IDX[k]] < 3) continue;
      c2[IDX[k]] -= 3;
      melds2 = [...melds, { type: 'gang', mode: 'ming', tiles: [a.tileId, a.tileId, a.tileId, a.tileId] }];
    } else {
      if (!Array.isArray(a.tiles) || a.tiles.length !== 2) continue;
      const k1 = kindOfId(a.tiles[0]), k2 = kindOfId(a.tiles[1]);
      if (c2[IDX[k1]] < 1 || c2[IDX[k2]] < 1) continue;
      c2[IDX[k1]]--; c2[IDX[k2]]--;
      melds2 = [...melds, { type: 'chi', mode: 'chi', tiles: [a.tiles[0], a.tiles[1], a.tileId] }];
    }
    let s1 = shantenOfCounts(c2, melds2.length, memo);
    // 吃/碰之后必须打出一张牌，成和牌型也会被拆成听牌
    if ((a.type === 'peng' || a.type === 'chi') && s1 < 0) s1 = 0;
    const p1 = potentialOf(c2, melds2);
    const improves = s1 < s0 || (s1 === s0 && p1 > p0 + 0.5);
    if (!improves) continue;
    if (!best || s1 < best.s || (s1 === best.s && p1 > best.p)) best = { action: a, s: s1, p: p1 };
  }
  if (best) {
    const rs = best.action.type === 'peng' ? '碰牌可以改善牌型' : best.action.type === 'gang' ? '明杠可以改善牌型并增加番数' : '吃牌可以改善牌型';
    return { action: best.action, reason: rs };
  }
  return { action: pass || actions[0], reason: '副露不能改善局面，选择过' };
}

export function chooseAction(view, actions, options = {}) {
  if (!Array.isArray(actions) || actions.length === 0) return { action: null, reason: '当前没有可选动作' };
  const fallback = actions.find((a) => a.type === 'pass') || actions[0];
  try {
    if (!view || !Array.isArray(view.seats)) return { action: fallback, reason: '按规则执行可用动作' };
    let ownSeat = -1;
    const optSeat = options ? options.seat : undefined;
    if (Number.isInteger(optSeat)) {
      // 显式给出决策者座位：只读该座位的手牌，忽略其他座位的 hand 字段
      if (optSeat >= 0 && optSeat < view.seats.length && view.seats[optSeat] && Array.isArray(view.seats[optSeat].hand)) ownSeat = optSeat;
    } else {
      if (view.phase === 'turn' && Number.isInteger(view.turnSeat) && view.seats[view.turnSeat] && Array.isArray(view.seats[view.turnSeat].hand)) {
        ownSeat = view.turnSeat;
      }
      if (ownSeat < 0) {
        for (let s = 0; s < view.seats.length; s++) if (view.seats[s] && Array.isArray(view.seats[s].hand)) { ownSeat = s; break; }
      }
    }
    if (ownSeat < 0) return { action: fallback, reason: '按规则执行可用动作' };
    const memo = new Map();
    const res = view.phase === 'claim' ? decideClaim(view, actions, ownSeat, memo) : decideTurn(view, actions, ownSeat, memo);
    if (!res || !res.action) return { action: fallback, reason: '按规则执行可用动作' };
    return res;
  } catch (e) {
    return { action: fallback, reason: '按规则执行可用动作' };
  }
}
