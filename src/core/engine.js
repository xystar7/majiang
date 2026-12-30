// 对局引擎：发牌、补花、摸打、吃碰杠、和牌结算、流局
import { TOTAL_TILES, BASE_SCORE, DEFAULT_MIN_FAN, PHASES, EVENTS, kindOfId, isFlowerId } from '../../shared/contract.js';
import { mulberry32 } from './rng.js';
import { calculateFan } from './fan.js';

const asc = (a, b) => a - b;
const clone = (v) => JSON.parse(JSON.stringify(v));
const cloneMeld = (m) => ({ type: m.type, mode: m.mode, tiles: m.tiles.slice(), fromSeat: m.fromSeat, claimedId: m.claimedId });
const cloneAction = (a) => { const o = { type: a.type }; if (a.tileId !== undefined) o.tileId = a.tileId; if (a.tiles !== undefined) o.tiles = a.tiles.slice(); if (a.mode !== undefined) o.mode = a.mode; return o; };
const cloneOptions = (o) => ({ seed: o.seed, dealer: o.dealer, roundWind: o.roundWind, minFan: o.minFan, enableBlessings: !!o.enableBlessings, seats: o.seats.map((s) => ({ name: s.name, isHuman: s.isHuman })) });

function normalizeOptions(raw) {
  const r = (raw && typeof raw === 'object') ? raw : {};
  const seed = (typeof r.seed === 'number' && Number.isFinite(r.seed)) ? (r.seed >>> 0) : 0;
  const dealer = r.dealer === undefined ? 0 : r.dealer;
  if (!Number.isInteger(dealer) || dealer < 0 || dealer > 3) throw new Error('庄家座位不合法（应为 0..3）');
  const roundWind = r.roundWind === undefined ? 0 : r.roundWind;
  if (!Number.isInteger(roundWind) || roundWind < 0 || roundWind > 3) throw new Error('圈风不合法（应为 0..3）');
  const minFan = r.minFan === undefined ? DEFAULT_MIN_FAN : r.minFan;
  if (typeof minFan !== 'number' || !Number.isFinite(minFan) || minFan < 0) throw new Error('起和番不合法');
  const enableBlessings = !!r.enableBlessings; // 私货番开关：缺省 false
  const rawSeats = Array.isArray(r.seats) ? r.seats : [];
  const seats = [];
  for (let i = 0; i < 4; i++) {
    const s = (rawSeats[i] && typeof rawSeats[i] === 'object') ? rawSeats[i] : {};
    seats.push({ name: typeof s.name === 'string' ? s.name : '玩家' + (i + 1), isHuman: s.isHuman === undefined ? true : !!s.isHuman });
  }
  return { seed, dealer, roundWind, minFan, enableBlessings, seats };
}

function sameKindId(a, b) {
  return Number.isInteger(a) && a >= 0 && a <= 143 && kindOfId(a) === kindOfId(b);
}

function matchAction(opt, act) {
  if (!act || typeof act !== 'object' || act.type !== opt.type) return false;
  switch (opt.type) {
    case 'discard': case 'hu': case 'peng':
      return sameKindId(act.tileId, opt.tileId);
    case 'gang':
      return act.mode === opt.mode && sameKindId(act.tileId, opt.tileId);
    case 'chi': {
      if (!Array.isArray(act.tiles) || act.tiles.length !== 2) return false;
      if (!act.tiles.every((x) => Number.isInteger(x) && x >= 0 && x <= 143)) return false;
      const a = act.tiles.map(kindOfId).sort();
      const b = opt.tiles.map(kindOfId).sort();
      return a[0] === b[0] && a[1] === b[1] && sameKindId(act.tileId, opt.tileId);
    }
    case 'pass':
      return true;
    default:
      return false;
  }
}

export function createGame(options) {
  return new Game(options);
}

class Game {
  constructor(rawOptions) {
    const o = normalizeOptions(rawOptions);
    this.options = o;
    this.dealer = o.dealer;
    this.roundWind = o.roundWind;
    this.minFan = o.minFan;
    const rng = mulberry32(o.seed);
    const wall = [];
    for (let i = 0; i < TOTAL_TILES; i++) wall.push(i);
    for (let i = wall.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = wall[i]; wall[i] = wall[j]; wall[j] = t;
    }
    this.wall = wall;
    this.wallPos = 0;
    this.hands = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.discards = [[], [], [], []];
    this.flowers = [[], [], [], []];
    this.scores = [0, 0, 0, 0];
    this.events = [];
    this.logActions = [];
    this.logCreatedAt = new Date().toISOString();
    this.result = null;
    this.claim = null;
    this.turnFlags = null;
    this.discardSeq = [];
    // 私货番判定状态（见 docs/rules-fans.md §8）
    this.anyMeld = false;                        // 本局是否有人鸣牌（吃/碰/杠；补花不算）
    this.dealerAnGang = false;                   // 庄家本局是否开过暗杠
    this.firstDrawDone = [false, false, false, false]; // 各座位是否已完成首次摸牌
    this.dealerFirstDiscardDone = false;         // 庄家本局是否已打出第一张牌
    this.discardCount = [0, 0, 0, 0];            // 各座位弃牌次数
    this.firstDiscardTileId = [-1, -1, -1, -1];  // 各座位本局打出的第一张牌 id（未打出为 -1）
    this.phase = PHASES.TURN;
    this.turnSeat = o.dealer;

    const seatWinds = [0, 1, 2, 3].map((s) => (s - o.dealer + 4) % 4);
    this._emit({ type: EVENTS.GAME_START, options: cloneOptions(o), dealer: o.dealer, roundWind: o.roundWind, seatWinds });
    // 发牌：从庄家开始每家 13 张，庄家再摸第 14 张
    for (let round = 0; round < 13; round++) {
      for (let k = 0; k < 4; k++) {
        const s = (o.dealer + k) % 4;
        this.hands[s].push(this.wall[this.wallPos++]);
      }
    }
    const dealer14 = this.wall[this.wallPos++];
    this.hands[o.dealer].push(dealer14);
    for (const h of this.hands) h.sort(asc);
    this._emit({ type: EVENTS.DEAL, hands: this.hands.map((h) => h.slice()) });
    this.firstDrawDone[o.dealer] = true; // 庄家起手 14 张即完成首次摸牌
    // 起手补花（从庄家起逐家处理），摸到花牌立即亮出并补张
    const initLast = [-1, -1, -1, -1];
    for (let k = 0; k < 4; k++) {
      const s = (o.dealer + k) % 4;
      while (true) {
        const fl = this.hands[s].find((id) => isFlowerId(id));
        if (fl === undefined) break;
        this.hands[s].splice(this.hands[s].indexOf(fl), 1);
        this.flowers[s].push(fl);
        const next = this.wallPos < TOTAL_TILES ? this.wall[this.wallPos] : -1;
        this._emit({ type: EVENTS.FLOWER, seat: s, tileId: fl, replacementId: next });
        if (next === -1) { this._endDraw(); return; }
        const res = this._drawReplacements(s, 'flower');
        if (res.empty) { this._endDraw(); return; }
        initLast[s] = res.tileId;
      }
    }
    const drawnTile = isFlowerId(dealer14) ? initLast[o.dealer] : dealer14;
    this._enterTurn(o.dealer, { justDrew: true, kongBloom: false, isLastDraw: false, drawnTile, firstDraw: false, fromFlower: false });
  }

  /* ---------- 基础访问 ---------- */
  wallRemaining() { return TOTAL_TILES - this.wallPos; }
  _emit(ev) { this.events.push(ev); }

  getPendingSeats() {
    if (this.phase !== PHASES.CLAIM || !this.claim) return [];
    return this.claim.pending.slice().sort((a, b) => a - b);
  }

  getEvents() { return this.events.slice(); }

  getLog() {
    return {
      version: 1,
      options: cloneOptions(this.options),
      createdAt: this.logCreatedAt,
      actions: this.logActions.map((a) => ({ seat: a.seat, action: cloneAction(a.action), t: a.t })),
      result: this.result ? clone(this.result) : null,
    };
  }

  // 供 restoreGame 延续原记录的创建时间与 t（非契约接口，仅复盘使用）
  _adoptLog(createdAt, times) {
    if (typeof createdAt === 'string') this.logCreatedAt = createdAt;
    if (Array.isArray(times)) {
      const n = Math.min(times.length, this.logActions.length);
      for (let i = 0; i < n; i++) if (typeof times[i] === 'number') this.logActions[i].t = times[i];
    }
  }

  getView(seat) {
    const all = seat === -1;
    const showOwn = Number.isInteger(seat) && seat >= 0 && seat < 4;
    const seats = [];
    for (let s = 0; s < 4; s++) {
      const info = this.options.seats[s];
      seats.push({
        seat: s, name: info.name, isHuman: info.isHuman,
        wind: (s - this.dealer + 4) % 4,
        hand: (all || (showOwn && s === seat)) ? this.hands[s].slice() : null,
        handCount: this.hands[s].length,
        melds: this.melds[s].map(cloneMeld),
        discards: this.discards[s].slice(),
        flowers: this.flowers[s].slice(),
        score: this.scores[s],
      });
    }
    let lastDiscard = null;
    for (let i = this.discardSeq.length - 1; i >= 0; i--) {
      if (!this.discardSeq[i].claimed) { lastDiscard = { seat: this.discardSeq[i].seat, tileId: this.discardSeq[i].tileId }; break; }
    }
    let pending = [];
    if (this.phase === PHASES.CLAIM && this.claim) {
      pending = this.claim.pending.slice().sort((a, b) => a - b).map((s) => ({ seat: s, actions: this.getLegalActions(s) }));
    }
    return {
      phase: this.phase, turnSeat: this.turnSeat, dealer: this.dealer, roundWind: this.roundWind, minFan: this.minFan,
      wallRemaining: this.wallRemaining(), step: this.logActions.length, seats,
      lastDiscard, pending, result: this.result ? clone(this.result) : null,
    };
  }

  getLegalActions(seat) {
    if (this.phase === PHASES.ENDED || !Number.isInteger(seat) || seat < 0 || seat > 3) return [];
    if (this.phase === PHASES.CLAIM) {
      const c = this.claim;
      if (!c || !c.pending.includes(seat)) return [];
      const opts = c.options.get(seat) || [];
      return [...opts.map(cloneAction), { type: 'pass' }];
    }
    if (seat !== this.turnSeat) return [];
    const list = [];
    const hand = this.hands[seat];
    const seen = new Set();
    for (const id of hand) {
      const k = kindOfId(id);
      if (!seen.has(k)) { seen.add(k); list.push({ type: 'discard', tileId: id }); }
    }
    if (this.turnFlags && this.turnFlags.justDrew) {
      if (this.wallRemaining() > 0) {
        // 暗杠
        const counts = new Map();
        for (const id of hand) { const k = kindOfId(id); counts.set(k, (counts.get(k) || 0) + 1); }
        for (const [k, c] of counts) {
          if (c === 4) list.push({ type: 'gang', tileId: hand.find((id) => kindOfId(id) === k), mode: 'an' });
        }
        // 补杠
        for (const m of this.melds[seat]) {
          if (m.type !== 'peng') continue;
          const k = kindOfId(m.tiles[0]);
          const id = hand.find((x) => kindOfId(x) === k);
          if (id !== undefined) list.push({ type: 'gang', tileId: id, mode: 'bu' });
        }
      }
      const dt = this.turnFlags.drawnTile;
      if (dt >= 0 && this._canHuOnTile(seat, dt, {
        selfDraw: true, isLastTile: this._countVisible(kindOfId(dt), -1) === 3,
        isLastDraw: this.turnFlags.isLastDraw, isKongBloom: this.turnFlags.kongBloom,
        firstDraw: !!this.turnFlags.firstDraw, fromFlower: !!this.turnFlags.fromFlower,
      })) list.push({ type: 'hu', tileId: dt });
    }
    return list;
  }

  /* ---------- 和牌判定 ---------- */
  _canHuOnTile(seat, tileId, flags) {
    const ctx = {
      selfDraw: !!flags.selfDraw,
      seatWind: (seat - this.dealer + 4) % 4,
      roundWind: this.roundWind,
      isLastTile: !!flags.isLastTile,
      isLastDiscard: !!flags.isLastDiscard,
      isLastDraw: !!flags.isLastDraw,
      isKongBloom: !!flags.isKongBloom,
      isRobbingKong: !!flags.isRobbingKong,
      blessing: this._blessingFor(seat, tileId, flags),
    };
    const r = calculateFan({ hand: this.hands[seat], winTile: tileId, melds: this.melds[seat], flowers: this.flowers[seat], context: ctx });
    return r.valid && r.total >= this.minFan;
  }

  // 场上已公开的某一种牌的张数（弃牌河 + 全部副露，按实体牌去重；排除 excludeId）
  _countVisible(kind, excludeId) {
    const seen = new Set();
    for (let s = 0; s < 4; s++) {
      for (const id of this.discards[s]) if (id !== excludeId) seen.add(id);
      for (const m of this.melds[s]) for (const id of m.tiles) if (id !== excludeId) seen.add(id);
    }
    let n = 0;
    for (const id of seen) if (kindOfId(id) === kind) n++;
    return n;
  }
  _countInHand(seat, kind) {
    let n = 0;
    for (const id of this.hands[seat]) if (kindOfId(id) === kind) n++;
    return n;
  }

  /* ---------- 手牌/摸牌操作 ---------- */
  _takeKind(seat, kind) {
    const h = this.hands[seat];
    const i = h.findIndex((x) => kindOfId(x) === kind);
    if (i < 0) throw new Error('手牌中没有该牌');
    return h.splice(i, 1)[0];
  }
  _takeFromHand(seat, id) {
    const h = this.hands[seat];
    const i = h.indexOf(id);
    if (i >= 0) return h.splice(i, 1)[0];
    return this._takeKind(seat, kindOfId(id));
  }

  // 从牌墙摸一张；摸到花牌则亮出并继续补张（source：首张来源 'wall'|'flower'|'kong'）
  _drawReplacements(seat, firstSource) {
    let src = firstSource;
    let flowerOccurred = false;
    while (true) {
      if (this.wallPos >= TOTAL_TILES) return { empty: true, kongBloom: false, tileId: -1, source: src };
      const tile = this.wall[this.wallPos++];
      this._emit({ type: EVENTS.DRAW, seat, tileId: tile, source: src, wallRemaining: this.wallRemaining() });
      if (isFlowerId(tile)) {
        this.flowers[seat].push(tile);
        const next = this.wallPos < TOTAL_TILES ? this.wall[this.wallPos] : -1;
        this._emit({ type: EVENTS.FLOWER, seat, tileId: tile, replacementId: next });
        if (next === -1) return { empty: true, kongBloom: false, tileId: -1, source: src };
        flowerOccurred = true;
        src = 'flower';
        continue;
      }
      this.hands[seat].push(tile);
      this.hands[seat].sort(asc);
      return { empty: false, kongBloom: firstSource === 'kong' && !flowerOccurred, tileId: tile, source: src };
    }
  }

  _enterTurn(seat, flags) {
    this.phase = PHASES.TURN;
    this.turnSeat = seat;
    this.claim = null;
    this.turnFlags = flags;
  }
  _afterDrawTurn(seat, res) {
    if (res.empty) { this._endDraw(); return; }
    const wasFirstDraw = !this.firstDrawDone[seat];
    this.firstDrawDone[seat] = true; // 补花换牌不是独立的一次摸牌完成，整个摸牌过程只记一次
    this._enterTurn(seat, {
      justDrew: true, kongBloom: res.kongBloom, isLastDraw: this.wallRemaining() === 0, drawnTile: res.tileId,
      firstDraw: wasFirstDraw, fromFlower: res.source === 'flower',
    });
  }
  _endDraw() {
    this.phase = PHASES.ENDED;
    this.turnSeat = -1;
    this.claim = null;
    this.turnFlags = null;
    this._emit({ type: EVENTS.DRAW_GAME, reason: 'wall_empty' });
    const result = { type: 'draw', winners: [], payments: [], scores: [0, 0, 0, 0] };
    this.result = result;
    this.scores = [0, 0, 0, 0];
    this._emit({ type: EVENTS.HAND_END, result: clone(result) });
  }

/* ---------- 动作执行 ---------- */
  act(seat, action) {
    if (!Number.isInteger(seat) || seat < 0 || seat > 3) throw new Error('座位号不合法');
    if (this.phase === PHASES.ENDED) throw new Error('对局已结束');
    const legal = this.getLegalActions(seat);
    if (!legal.length) throw new Error(this.phase === PHASES.CLAIM ? '该座位当前无需响应' : '当前不是该座位的回合');
    const opt = legal.find((o) => matchAction(o, action));
    if (!opt) throw new Error('非法动作：' + JSON.stringify(action));
    const phase = this.phase;
    const start = this.events.length;
    this.logActions.push({ seat, action: cloneAction(opt), t: 0 });
    const logRef = this.logActions[this.logActions.length - 1];
    if (phase === PHASES.TURN) this._execTurn(seat, opt, logRef);
    else this._execClaim(seat, opt);
    return this.events.slice(start);
  }

  _execTurn(seat, opt, logRef) {
    if (opt.type === 'discard') {
      const removed = this._takeFromHand(seat, opt.tileId);
      logRef.action.tileId = removed;
      this.discards[seat].push(removed);
      this.discardSeq.push({ seat, tileId: removed, claimed: false });
      if (this.discardCount[seat] === 0) {
        this.firstDiscardTileId[seat] = removed;
        if (seat === this.dealer) this.dealerFirstDiscardDone = true;
      }
      this.discardCount[seat] += 1;
      this.turnFlags = null;
      this._emit({ type: EVENTS.DISCARD, seat, tileId: removed, wallRemaining: this.wallRemaining() });
      this._openDiscardClaim(seat, removed);
      return;
    }
    if (opt.type === 'hu') {
      const tf = this.turnFlags;
      this._concludeHu([{
        seat, tileId: opt.tileId,
        flags: {
          selfDraw: true, fromSeat: -1, isLastTile: this._countVisible(kindOfId(opt.tileId), -1) === 3,
          isLastDiscard: false, isLastDraw: tf.isLastDraw, isKongBloom: tf.kongBloom, isRobbingKong: false,
          firstDraw: !!(tf && tf.firstDraw), fromFlower: !!(tf && tf.fromFlower),
        },
      }]);
      return;
    }
    if (opt.type === 'gang') {
      if (opt.mode === 'an') this._execAnGang(seat, opt.tileId);
      else if (opt.mode === 'bu') this._execBuGangStart(seat, opt.tileId);
      return;
    }
    throw new Error('非法动作');
  }

  _chiCombos(seat, kind) {
    if (kind[0] === 'z') return [];
    const su = kind[0], r = Number(kind.slice(1));
    const hand = this.hands[seat];
    const firstOf = (kk) => hand.find((x) => kindOfId(x) === kk);
    const pairs = [];
    if (r >= 3) pairs.push([su + (r - 2), su + (r - 1)]);
    if (r >= 2 && r <= 8) pairs.push([su + (r - 1), su + (r + 1)]);
    if (r <= 7) pairs.push([su + (r + 1), su + (r + 2)]);
    const res = [];
    for (const [a, b] of pairs) {
      const ia = firstOf(a), ib = firstOf(b);
      if (ia !== undefined && ib !== undefined) res.push([ia, ib].sort(asc));
    }
    return res;
  }

  _openDiscardClaim(discarder, tileId) {
    const kind = kindOfId(tileId);
    const wallEmpty = this.wallRemaining() === 0;
    const isLastTile = this._countVisible(kind, tileId) === 3;
    const opts = new Map();
    for (let d = 1; d < 4; d++) {
      const s = (discarder + d) % 4;
      const list = [];
      if (this._canHuOnTile(s, tileId, { selfDraw: false, fromSeat: discarder, isLastDiscard: wallEmpty, isLastTile })) list.push({ type: 'hu', tileId });
      const c = this._countInHand(s, kind);
      if (c >= 3 && !wallEmpty) list.push({ type: 'gang', tileId, mode: 'ming' });
      if (c >= 2) list.push({ type: 'peng', tileId });
      if (d === 1) for (const combo of this._chiCombos(s, kind)) list.push({ type: 'chi', tileId, tiles: combo });
      if (list.length) opts.set(s, list);
    }
    if (opts.size === 0) { this._afterDiscardNoClaim(discarder); return; }
    const eligible = Array.from(opts.keys()).sort((a, b) => a - b);
    this.phase = PHASES.CLAIM;
    this.turnSeat = discarder;
    this.turnFlags = null;
    this.claim = { kind: 'discard', tileId, fromSeat: discarder, options: opts, pending: eligible.slice(), responses: new Map(), rob: null };
    this._emit({ type: EVENTS.CLAIM_OPEN, fromSeat: discarder, tileId, kind: 'discard', eligible });
  }

  _afterDiscardNoClaim(discarder) {
    const next = (discarder + 1) % 4;
    if (this.wallRemaining() === 0) { this._endDraw(); return; }
    const res = this._drawReplacements(next, 'wall');
    this._afterDrawTurn(next, res);
  }

  _markClaimed(tileId) {
    for (let i = this.discardSeq.length - 1; i >= 0; i--) {
      if (this.discardSeq[i].tileId === tileId) { this.discardSeq[i].claimed = true; return; }
    }
  }

  _execClaim(seat, opt) {
    const c = this.claim;
    const idx = c.pending.indexOf(seat);
    if (idx >= 0) c.pending.splice(idx, 1);
    c.responses.set(seat, opt);
    if (opt.type === 'pass') this._emit({ type: EVENTS.PASS, seat });
    if (c.pending.length > 0) return;
    this._resolveClaim();
  }

  _resolveClaim() {
    const c = this.claim;
    if (c.kind === 'rob') { this._resolveRob(c); return; }
    const discarder = c.fromSeat;
    const tileId = c.tileId;
    const kind = kindOfId(tileId);
    const huSeats = [];
    for (let s = 0; s < 4; s++) { const r = c.responses.get(s); if (r && r.type === 'hu') huSeats.push(s); }
    if (huSeats.length) {
      const isLastDiscard = this.wallRemaining() === 0;
      const isLastTile = this._countVisible(kind, tileId) === 3;
      this.claim = null;
      this._concludeHu(huSeats.map((s) => ({
        seat: s, tileId,
        flags: { selfDraw: false, fromSeat: discarder, isLastTile, isLastDiscard, isLastDraw: false, isKongBloom: false, isRobbingKong: false },
      })));
      return;
    }
    // 杠/碰 优先于吃；同级取逆时针离弃牌者最近者
    let claimer = -1;
    let act = null;
    for (let d = 1; d < 4; d++) {
      const s = (discarder + d) % 4;
      const r = c.responses.get(s);
      if (r && (r.type === 'gang' || r.type === 'peng')) { claimer = s; act = r; break; }
    }
    if (claimer < 0) {
      const cs = (discarder + 1) % 4;
      const r = c.responses.get(cs);
      if (r && r.type === 'chi') { claimer = cs; act = r; }
    }
    this.claim = null;
    if (claimer < 0) { this._afterDiscardNoClaim(discarder); return; }
    this._markClaimed(tileId);
    if (act.type === 'peng') {
      const t1 = this._takeKind(claimer, kind);
      const t2 = this._takeKind(claimer, kind);
      const meld = { type: 'peng', mode: 'peng', tiles: [t1, t2, tileId].sort(asc), fromSeat: discarder, claimedId: tileId };
      this.melds[claimer].push(meld);
      this.anyMeld = true;
      this._emit({ type: EVENTS.PENG, seat: claimer, fromSeat: discarder, tileId, meld: cloneMeld(meld) });
      this._enterTurn(claimer, { justDrew: false, kongBloom: false, isLastDraw: false, drawnTile: -1, firstDraw: false, fromFlower: false });
      return;
    }
    if (act.type === 'gang') {
      const t1 = this._takeKind(claimer, kind);
      const t2 = this._takeKind(claimer, kind);
      const t3 = this._takeKind(claimer, kind);
      const meld = { type: 'gang', mode: 'ming', tiles: [t1, t2, t3, tileId].sort(asc), fromSeat: discarder, claimedId: tileId };
      this.melds[claimer].push(meld);
      this.anyMeld = true;
      this._emit({ type: EVENTS.GANG, seat: claimer, fromSeat: discarder, tileId, mode: 'ming', meld: cloneMeld(meld) });
      if (this.wallRemaining() === 0) { this._endDraw(); return; }
      const res = this._drawReplacements(claimer, 'kong');
      this._afterDrawTurn(claimer, res);
      return;
    }
    if (act.type === 'chi') {
      const t1 = this._takeKind(claimer, kindOfId(act.tiles[0]));
      const t2 = this._takeKind(claimer, kindOfId(act.tiles[1]));
      const meld = { type: 'chi', mode: 'chi', tiles: [t1, t2, tileId].sort(asc), fromSeat: discarder, claimedId: tileId };
      this.melds[claimer].push(meld);
      this.anyMeld = true;
      this._emit({ type: EVENTS.CHI, seat: claimer, fromSeat: discarder, tileId, meld: cloneMeld(meld) });
      this._enterTurn(claimer, { justDrew: false, kongBloom: false, isLastDraw: false, drawnTile: -1, firstDraw: false, fromFlower: false });
    }
  }

  _execAnGang(seat, tileId) {
    const kind = kindOfId(tileId);
    const tiles = [];
    for (let i = 0; i < 4; i++) tiles.push(this._takeKind(seat, kind));
    tiles.sort(asc);
    const meld = { type: 'gang', mode: 'an', tiles, fromSeat: -1, claimedId: -1 };
    this.melds[seat].push(meld);
    this.anyMeld = true;
    if (seat === this.dealer) this.dealerAnGang = true;
    this._emit({ type: EVENTS.GANG, seat, fromSeat: -1, tileId: tiles[0], mode: 'an', meld: cloneMeld(meld) });
    if (this.wallRemaining() === 0) { this._endDraw(); return; }
    const res = this._drawReplacements(seat, 'kong');
    this._afterDrawTurn(seat, res);
  }

  // 补杠：先检查他家能否抢杠和
  _execBuGangStart(seat, tileId) {
    const kind = kindOfId(tileId);
    const meldIndex = this.melds[seat].findIndex((m) => m.type === 'peng' && kindOfId(m.tiles[0]) === kind);
    if (meldIndex < 0) throw new Error('没有可补杠的碰牌');
    const handTile = this.hands[seat].find((x) => kindOfId(x) === kind);
    if (handTile === undefined) throw new Error('手牌中没有可补杠的牌');
    const opts = new Map();
    for (let d = 1; d < 4; d++) {
      const s = (seat + d) % 4;
      if (this._canHuOnTile(s, handTile, { selfDraw: false, isRobbingKong: true })) opts.set(s, [{ type: 'hu', tileId: handTile }]);
    }
    if (opts.size > 0) {
      const eligible = Array.from(opts.keys()).sort((a, b) => a - b);
      this.phase = PHASES.CLAIM;
      this.turnSeat = seat;
      this.turnFlags = null;
      this.claim = { kind: 'rob', tileId: handTile, fromSeat: seat, options: opts, pending: eligible.slice(), responses: new Map(), rob: { seat, tileId: handTile, meldIndex } };
      this._emit({ type: EVENTS.CLAIM_OPEN, fromSeat: seat, tileId: handTile, kind: 'rob', eligible });
      return;
    }
    this._executeBuGang(seat, handTile, meldIndex);
  }

  _executeBuGang(seat, tileId, meldIndex) {
    const actual = this._takeKind(seat, kindOfId(tileId));
    const meld = this.melds[seat][meldIndex];
    meld.tiles = [...meld.tiles, actual].sort(asc);
    meld.type = 'gang';
    meld.mode = 'bu';
    this.anyMeld = true;
    this._emit({ type: EVENTS.GANG, seat, fromSeat: -1, tileId: actual, mode: 'bu', meld: cloneMeld(meld) });
    if (this.wallRemaining() === 0) { this._endDraw(); return; }
    const res = this._drawReplacements(seat, 'kong');
    this._afterDrawTurn(seat, res);
  }

  _resolveRob(c) {
    const rob = c.rob;
    const huSeats = [];
    for (let s = 0; s < 4; s++) { const r = c.responses.get(s); if (r && r.type === 'hu') huSeats.push(s); }
    this.claim = null;
    if (huSeats.length) {
      // 抢杠和：原杠作废，被抢的牌从原杠者手中拿走
      this._takeKind(rob.seat, kindOfId(rob.tileId));
      this._concludeHu(huSeats.map((s) => ({
        seat: s, tileId: rob.tileId,
        flags: { selfDraw: false, fromSeat: rob.seat, isLastTile: false, isLastDiscard: false, isLastDraw: false, isKongBloom: false, isRobbingKong: true },
      })));
      return;
    }
    this._executeBuGang(rob.seat, rob.tileId, rob.meldIndex);
  }

  // 私货番判定：天和 / 地和 / 人和（docs/rules-fans.md §8）；未开启或条件不成立返回 null
  _blessingFor(seat, tileId, flags) {
    if (!this.options.enableBlessings) return null;
    const dealer = this.dealer;
    if (flags.selfDraw) {
      if (seat === dealer) {
        // 天和：庄家起手补花后首个回合自摸成和，且本局尚未打过牌、未开过暗杠
        if (!this.dealerFirstDiscardDone && this.discardCount[dealer] === 0 && !this.dealerAnGang) return 'tian';
        return null;
      }
      // 人和Ⅱ：闲家本局首次摸牌即自摸成和，此前全场无人鸣牌，且和牌张不是补花换来的牌
      if (!this.anyMeld && flags.firstDraw && !flags.fromFlower) return 'ren';
      return null;
    }
    if (flags.isRobbingKong) return null;
    const from = flags.fromSeat;
    if (from === dealer) {
      // 地和：闲家和庄家本局打出的第一张牌，且庄家此前没有开过暗杠
      if (seat !== dealer && !this.dealerAnGang && this.discardCount[dealer] === 1
        && this.firstDiscardTileId[dealer] === tileId) return 'di';
      return null;
    }
    // 人和Ⅰ：闲家在首次摸牌前和了另一闲家本局打出的第一张牌，且此前全场无人吃碰杠
    if (seat !== dealer && from >= 0 && from !== seat && !this.anyMeld && !this.firstDrawDone[seat]
      && this.discardCount[from] === 1 && this.firstDiscardTileId[from] === tileId) return 'ren';
    return null;
  }

  _settleHu(seat, tileId, flags) {
    const ctx = {
      selfDraw: !!flags.selfDraw,
      seatWind: (seat - this.dealer + 4) % 4,
      roundWind: this.roundWind,
      isLastTile: !!flags.isLastTile,
      isLastDiscard: !!flags.isLastDiscard,
      isLastDraw: !!flags.isLastDraw,
      isKongBloom: !!flags.isKongBloom,
      isRobbingKong: !!flags.isRobbingKong,
      blessing: this._blessingFor(seat, tileId, flags),
    };
    const fr = calculateFan({
      hand: this.hands[seat].slice(), winTile: tileId,
      melds: this.melds[seat].map(cloneMeld), flowers: this.flowers[seat].slice(), context: ctx,
    });
    return {
      seat, fromSeat: flags.selfDraw ? -1 : flags.fromSeat, tileId, selfDraw: !!flags.selfDraw,
      fan: fr.total, flowerFan: fr.flowerFan, fans: fr.fans, decomposition: fr.decomposition, payments: [],
    };
  }

  // entries: [{ seat, tileId, flags }]，依次发 hu 事件并结算
  _concludeHu(entries) {
    const winners = [];
    for (const e of entries) {
      const w = this._settleHu(e.seat, e.tileId, e.flags);
      winners.push(w);
      this._emit({ type: EVENTS.HU, seat: w.seat, fromSeat: w.fromSeat, tileId: w.tileId, selfDraw: w.selfDraw });
    }
    const payments = [];
    const scores = [0, 0, 0, 0];
    for (const w of winners) {
      for (let s = 0; s < 4; s++) {
        if (s === w.seat) continue;
        let amount;
        if (w.selfDraw || s === w.fromSeat) amount = BASE_SCORE + w.fan + w.flowerFan;
        else amount = BASE_SCORE + w.flowerFan;
        const p = { from: s, to: w.seat, amount };
        w.payments.push(p);
        payments.push(p);
        scores[s] -= amount;
        scores[w.seat] += amount;
      }
    }
    const result = { type: 'hu', winners, payments, scores };
    this.scores = scores.slice();
    this.result = result;
    this.phase = PHASES.ENDED;
    this.turnSeat = -1;
    this.claim = null;
    this.turnFlags = null;
    this._emit({ type: EVENTS.HAND_END, result: clone(result) });
  }
}
