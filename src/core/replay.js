// 复盘：从记录恢复对局、存档读写（存储不可用时退化为内存）
import { WINDS } from '../../shared/contract.js';
import { createGame } from './engine.js';

const INDEX_KEY = 'gbmj.replays.index.v1';
const LOG_PREFIX = 'gbmj.replay.v1.';
const MAX_LOGS = 50;

function validateLog(log) {
  if (!log || typeof log !== 'object') throw new Error('复盘记录无效：不是对象');
  if (log.version !== 1) throw new Error('复盘记录版本不符：' + String(log.version));
  if (!log.options || typeof log.options !== 'object') throw new Error('复盘记录无效：缺少对局选项');
  if (!Array.isArray(log.actions)) throw new Error('复盘记录无效：缺少动作列表');
  for (const a of log.actions) {
    if (!a || !Number.isInteger(a.seat) || !a.action || typeof a.action !== 'object') throw new Error('复盘记录无效：动作格式错误');
  }
  return log;
}

/** 用 log.options 重新开局并依次执行前 steps 条动作（默认全部） */
export function restoreGame(log, steps) {
  validateLog(log);
  const total = log.actions.length;
  const n = steps === undefined || steps === null ? total : Math.max(0, Math.min(total, Math.floor(Number(steps) || 0)));
  const game = createGame(log.options);
  for (let i = 0; i < n; i++) {
    const a = log.actions[i];
    game.act(a.seat, a.action);
  }
  if (typeof game._adoptLog === 'function') game._adoptLog(log.createdAt, log.actions.slice(0, n).map((a) => a.t));
  return game;
}

function genId() {
  genId.counter = (genId.counter || 0) + 1;
  return 'r' + Date.now().toString(36) + '-' + genId.counter.toString(36);
}

function makeTitle(log) {
  if (typeof log.title === 'string' && log.title) return log.title;
  const o = log.options || {};
  const seats = Array.isArray(o.seats) ? o.seats : [];
  const rw = Number.isInteger(o.roundWind) ? (WINDS[o.roundWind] || '东') : '东';
  const dn = seats[o.dealer] && typeof seats[o.dealer].name === 'string' ? seats[o.dealer].name : ('座位' + (o.dealer || 0));
  return '圈风' + rw + ' · 庄家' + dn;
}
function makeSummary(log) {
  if (typeof log.summary === 'string' && log.summary) return log.summary;
  const r = log.result;
  if (!r) return '未完成';
  if (r.type === 'draw') return '流局';
  const seats = (log.options && Array.isArray(log.options.seats)) ? log.options.seats : [];
  const names = (r.winners || []).map((w) => {
    const n = seats[w.seat] && seats[w.seat].name ? seats[w.seat].name : ('座位' + w.seat);
    return n + (w.selfDraw ? ' 自摸 ' : ' 和牌 ') + w.fan + ' 番';
  });
  return names.length ? names.join('；') : '和牌';
}

export function createReplayStore(storage) {
  let backing = null;
  try {
    if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function' && typeof storage.removeItem === 'function') backing = storage;
    else if (storage === undefined && typeof globalThis !== 'undefined' && globalThis.localStorage) backing = globalThis.localStorage;
  } catch (e) { backing = null; }
  const mem = new Map();
  const getItem = (k) => {
    if (backing) { try { const v = backing.getItem(k); if (v !== null && v !== undefined) return String(v); } catch (e) { /* 退化为内存 */ } }
    return mem.has(k) ? mem.get(k) : null;
  };
  const setItem = (k, v) => {
    mem.set(k, v);
    if (backing) { try { backing.setItem(k, v); } catch (e) { /* 写入失败时仅保留内存副本 */ } }
  };
  const removeItem = (k) => {
    mem.delete(k);
    if (backing) { try { backing.removeItem(k); } catch (e) { /* 忽略 */ } }
  };

  const readIndex = () => {
    const text = getItem(INDEX_KEY);
    if (!text) return [];
    try {
      const arr = JSON.parse(text);
      return Array.isArray(arr) ? arr.filter((x) => x && typeof x.id === 'string') : [];
    } catch (e) { return []; }
  };
  const writeIndex = (arr) => { setItem(INDEX_KEY, JSON.stringify(arr)); };

  const serialize = (log) => JSON.stringify(log);
  const parse = (text) => {
    if (typeof text !== 'string') throw new Error('复盘记录已损坏：内容不是文本');
    let obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('复盘记录已损坏：无法解析'); }
    return validateLog(obj);
  };

  return {
    list() {
      return readIndex()
        .slice()
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .map((x) => ({ id: x.id, createdAt: x.createdAt, title: x.title, summary: x.summary }));
    },
    save(log) {
      if (!log || typeof log !== 'object') throw new Error('保存失败：复盘记录无效');
      const id = genId();
      const createdAt = typeof log.createdAt === 'string' && log.createdAt ? log.createdAt : new Date().toISOString();
      const entry = { id, createdAt, title: makeTitle(log), summary: makeSummary(log) };
      setItem(LOG_PREFIX + id, serialize(log));
      const idx = readIndex();
      idx.push(entry);
      idx.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      while (idx.length > MAX_LOGS) {
        const drop = idx.pop();
        removeItem(LOG_PREFIX + drop.id);
      }
      writeIndex(idx);
      return id;
    },
    load(id) {
      if (typeof id !== 'string' || !id) return null;
      const text = getItem(LOG_PREFIX + id);
      if (!text) return null;
      try { return parse(text); } catch (e) { return null; }
    },
    remove(id) {
      if (typeof id !== 'string' || !id) return;
      removeItem(LOG_PREFIX + id);
      const idx = readIndex().filter((x) => x.id !== id);
      writeIndex(idx);
    },
    serialize,
    parse,
  };
}
