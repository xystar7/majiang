import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/core/engine.js';
import { restoreGame, createReplayStore } from '../src/core/replay.js';

const SEATS = [{ name: 'A', isHuman: true }, { name: 'B', isHuman: false }, { name: 'C', isHuman: false }, { name: 'D', isHuman: false }];
const OPTS = { seed: 31415926, dealer: 1, roundWind: 0, minFan: 0, seats: SEATS };

function stepOnce(game) {
  if (game.phase === 'ended') return false;
  if (game.phase === 'claim') {
    const seat = game.getPendingSeats()[0];
    const acts = game.getLegalActions(seat);
    const hu = acts.find((a) => a.type === 'hu');
    const peng = acts.find((a) => a.type === 'peng');
    game.act(seat, hu || peng || { type: 'pass' });
    return true;
  }
  const seat = game.turnSeat;
  const acts = game.getLegalActions(seat);
  const hu = acts.find((a) => a.type === 'hu');
  const gang = acts.find((a) => a.type === 'gang');
  const disc = acts.filter((a) => a.type === 'discard');
  game.act(seat, hu || gang || disc[disc.length - 1]);
  return true;
}

test('restoreGame：按步数截断恢复，视图与事件完全一致；可从此处接管对局', () => {
  const game = createGame(OPTS);
  const shots = new Map();
  const shotAt = [1, 5, 17, 40];
  let count = 0;
  while (game.phase !== 'ended' && count < 4000) {
    stepOnce(game);
    count++;
    if (shotAt.includes(count)) shots.set(count, JSON.stringify(game.getView(-1)));
  }
  assert.equal(game.phase, 'ended');
  const log = game.getLog();
  assert.equal(log.version, 1);
  assert.equal(log.actions.length, count);
  assert.ok(log.result);
  for (const k of shotAt) {
    if (!shots.has(k)) continue;
    const g = restoreGame(log, k);
    assert.equal(JSON.stringify(g.getView(-1)), shots.get(k), 'step ' + k);
    assert.equal(g.getLog().actions.length, k);
    assert.equal(g.getLog().createdAt, log.createdAt);
  }
  // 全量恢复
  const full = restoreGame(log);
  assert.equal(JSON.stringify(full.getEvents()), JSON.stringify(game.getEvents()));
  assert.equal(JSON.stringify(full.getLog()), JSON.stringify(log));
  assert.equal(full.phase, 'ended');
  // steps 越界按全部处理，steps=0 等价于新开局
  assert.equal(JSON.stringify(restoreGame(log, 999999).getEvents()), JSON.stringify(game.getEvents()));
  const zero = restoreGame(log, 0);
  assert.equal(JSON.stringify(zero.getEvents()), JSON.stringify(createGame(log.options).getEvents()));
  // 从中间接管：继续按同一策略走完，结果应与原局一致
  const mid = 17;
  const g2 = restoreGame(log, mid);
  let guard = 0;
  while (g2.phase !== 'ended' && guard < 4000) { stepOnce(g2); guard++; }
  assert.equal(JSON.stringify(g2.getEvents()), JSON.stringify(game.getEvents()));
  assert.equal(JSON.stringify(g2.getLog()), JSON.stringify(log));
  // 篡改后的动作序列会抛错
  const bad = JSON.parse(JSON.stringify(log));
  bad.actions[0].action = { type: 'chi', tileId: 0, tiles: [1, 2] };
  assert.throws(() => restoreGame(bad), Error);
  assert.throws(() => restoreGame({ version: 2, options: OPTS, actions: [] }), Error);
});

class MemStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

function sampleLog(createdAt, seed) {
  return {
    version: 1, createdAt, title: '测试对局-' + seed,
    options: { ...OPTS, seed },
    actions: [{ seat: 1, action: { type: 'discard', tileId: 0 }, t: 0 }],
    result: { type: 'hu', winners: [{ seat: 0, fromSeat: -1, tileId: 0, selfDraw: true, fan: 12, flowerFan: 1, fans: [], decomposition: { form: 'standard', sets: [] }, payments: [] }], payments: [], scores: [0, 0, 0, 0] },
  };
}

test('createReplayStore：存档读写、列表倒序、删除与容量上限', () => {
  const storage = new MemStorage();
  const store = createReplayStore(storage);
  const log1 = sampleLog('2026-01-01T00:00:00.000Z', 1);
  const log2 = sampleLog('2026-01-02T00:00:00.000Z', 2);
  const id1 = store.save(log1);
  const id2 = store.save(log2);
  assert.ok(typeof id1 === 'string' && id1 !== id2);
  const list = store.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, id2);
  assert.equal(list[1].id, id1);
  assert.equal(list[0].title, '测试对局-2');
  assert.ok(typeof list[0].summary === 'string' && list[0].summary.length > 0);
  assert.deepEqual(store.load(id1), log1);
  assert.equal(store.load('no-such-id'), null);
  store.remove(id1);
  assert.equal(store.load(id1), null);
  assert.equal(store.list().length, 1);
  // 序列化往返
  const text = store.serialize(log2);
  assert.deepEqual(store.parse(text), log2);
  // 最多保留最近 50 条
  const s2 = createReplayStore(new MemStorage());
  const ids = [];
  for (let i = 0; i < 55; i++) ids.push(s2.save(sampleLog('2026-02-' + String(i + 1).padStart(2, '0') + 'T00:00:00.000Z', 100 + i)));
  const l2 = s2.list();
  assert.equal(l2.length, 50);
  assert.equal(l2[0].id, ids[54]);
  assert.equal(s2.load(ids[0]), null);
  assert.equal(s2.load(ids[54]).options.seed, 154);
});

test('createReplayStore：缺省或损坏的存储退化为内存，不抛错', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  const store = createReplayStore(broken);
  const log = sampleLog('2026-03-01T00:00:00.000Z', 7);
  const id = store.save(log);
  assert.equal(store.list().length, 1);
  assert.deepEqual(store.load(id), log);
  store.remove(id);
  assert.equal(store.list().length, 0);
  // 未提供 storage 且无 localStorage：仍可用
  const memStore = createReplayStore();
  const id2 = memStore.save(log);
  assert.deepEqual(memStore.load(id2), log);
});

test('parse 拒绝版本不符或损坏的内容', () => {
  const store = createReplayStore(new MemStorage());
  assert.throws(() => store.parse('not json'), Error);
  assert.throws(() => store.parse('{}'), Error);
  assert.throws(() => store.parse(JSON.stringify({ version: 2, options: OPTS, actions: [] })), Error);
  assert.throws(() => store.parse(JSON.stringify({ version: 1, options: OPTS, actions: 'x' })), Error);
  assert.throws(() => store.parse(JSON.stringify({ version: 1, options: OPTS, actions: [{ seat: 1 }] })), Error);
  const ok = store.parse(JSON.stringify({ version: 1, options: OPTS, actions: [{ seat: 1, action: { type: 'pass' } }], createdAt: '2026-01-01T00:00:00.000Z', result: null }));
  assert.equal(ok.version, 1);
});
