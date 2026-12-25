// 向听数：-1 已成和牌型，0 听牌，n 还差 n 张；hand 不含花牌
import { KINDS, kindOfId, isFlowerId } from '../../shared/contract.js';

const K34 = KINDS.slice(0, 34);
const KIDX = Object.create(null);
K34.forEach((k, i) => { KIDX[k] = i; });
const ORPHANS = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
const GROUPS = [[1, 4, 7], [2, 5, 8], [3, 6, 9]];
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

function checkStd(cIn, setsNeeded, pairUsed) {
  const c = cIn;
  function rec(setsLeft, used) {
    let i = 0; while (i < 34 && c[i] === 0) i++;
    if (i === 34) return setsLeft === 0 && used;
    if (!used && c[i] >= 2) { c[i] -= 2; const ok = rec(setsLeft, true); c[i] += 2; if (ok) return true; }
    if (setsLeft > 0) {
      if (c[i] >= 3) { c[i] -= 3; const ok = rec(setsLeft - 1, used); c[i] += 3; if (ok) return true; }
      const k = K34[i];
      if (k[0] !== 'z' && Number(k[1]) <= 7 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--;
        const ok = rec(setsLeft - 1, used);
        c[i]++; c[i + 1]++; c[i + 2]++;
        if (ok) return true;
      }
    }
    return false;
  }
  return rec(setsNeeded, pairUsed);
}

function stdShanten(cntIn, meldCount, memo) {
  const need = 4 - meldCount;
  if (need < 0) return 8;
  const c = cntIn.slice();
  const prefix = meldCount + '|';
  function rec(s, t, h) {
    let i = 0; while (i < 34 && c[i] === 0) i++;
    if (i === 34) return 2 * s + t + h;
    const key = prefix + String.fromCharCode.apply(null, c) + s + t + h;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let best = -1000;
    // 1) 孤张（最终会被打出）
    c[i]--; best = Math.max(best, rec(s, t, h)); c[i]++;
    // 2) 刻子
    if (c[i] >= 3 && s < need) { c[i] -= 3; best = Math.max(best, rec(s + 1, t, h)); c[i] += 3; }
    // 3) 顺子
    const k = K34[i];
    if (k[0] !== 'z' && s < need) {
      const r = Number(k[1]);
      if (r <= 7 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--;
        best = Math.max(best, rec(s + 1, t, h));
        c[i]++; c[i + 1]++; c[i + 2]++;
      }
    }
    // 4) 将（雀头）
    if (c[i] >= 2 && h === 0) { c[i] -= 2; best = Math.max(best, rec(s, t, 1)); c[i] += 2; }
    // 5) 搭子
    if (s + t < need) {
      if (c[i] >= 2) { c[i] -= 2; best = Math.max(best, rec(s, t + 1, h)); c[i] += 2; }
      if (k[0] !== 'z') {
        const r = Number(k[1]);
        if (r <= 8 && c[i + 1] > 0) { c[i]--; c[i + 1]--; best = Math.max(best, rec(s, t + 1, h)); c[i]++; c[i + 1]++; }
        if (r <= 7 && c[i + 2] > 0) { c[i]--; c[i + 2]--; best = Math.max(best, rec(s, t + 1, h)); c[i]++; c[i + 2]++; }
      }
    }
    memo.set(key, best);
    return best;
  }
  const score = rec(0, 0, 0);
  return 8 - 2 * meldCount - score;
}

function knittedAllowed(kind, perm) {
  if (kind[0] === 'z') return true;
  const si = kind[0] === 'm' ? 0 : kind[0] === 'p' ? 1 : 2;
  return GROUPS[perm[si]].includes(Number(kind[1]));
}
function knittedDistinctMax(cnt) {
  let best = 0;
  for (const perm of PERMS) {
    let d = 0;
    for (let i = 0; i < 34; i++) if (cnt[i] > 0 && knittedAllowed(K34[i], perm)) d++;
    if (d > best) best = d;
  }
  return best;
}
function isKnittedStraightComplete(cnt, meldCount) {
  if (meldCount > 1) return false;
  for (const perm of PERMS) {
    const rest = cnt.slice();
    let ok = true;
    ['m', 'p', 's'].forEach((su, si) => {
      for (const r of GROUPS[perm[si]]) {
        const idx = KIDX[su + r];
        if (rest[idx] < 1) ok = false; else rest[idx]--;
      }
    });
    if (!ok) continue;
    if (checkStd(rest, 1 - meldCount, false)) return true;
  }
  return false;
}

/** 从 34 种牌的张数数组计算向听数（memo 可选，用于人机多次决策复用） */
export function shantenOfCounts(countsIn, meldCount = 0, memo = new Map()) {
  const cnt = new Array(34);
  for (let i = 0; i < 34; i++) cnt[i] = countsIn[i] | 0;
  const m = meldCount | 0;
  if (m <= 1 && isKnittedStraightComplete(cnt, m)) return -1;
  let best = stdShanten(cnt, m, memo);
  if (m === 0) {
    let pairs = 0;
    for (let i = 0; i < 34; i++) pairs += cnt[i] >> 1;
    best = Math.min(best, 6 - pairs);
    let d = 0; let hasPair = false;
    for (const k of ORPHANS) { const c = cnt[KIDX[k]]; if (c >= 1) d++; if (c >= 2) hasPair = true; }
    best = Math.min(best, 13 - d - (hasPair ? 1 : 0));
    best = Math.min(best, 13 - knittedDistinctMax(cnt));
  }
  return best;
}

/** hand：手牌 id 数组（不含花牌）；melds：副露数组 */
export function shanten(hand, melds = []) {
  const counts = new Array(34).fill(0);
  if (Array.isArray(hand)) {
    for (const id of hand) {
      if (!Number.isInteger(id) || id < 0 || id > 143 || isFlowerId(id)) continue;
      counts[KIDX[kindOfId(id)]]++;
    }
  }
  const m = Array.isArray(melds) ? melds.length : 0;
  return shantenOfCounts(counts, m, new Map());
}
