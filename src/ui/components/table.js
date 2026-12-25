// 牌桌渲染：输入是引擎给出的 View，输出是 DOM；这里不保存任何牌局状态。
import { PHASES, GANG_MODES } from '../api.js';
import { h } from './dom.js';
import { tileEl } from './tile.js';

const WIND_CHAR = ['東', '南', '西', '北'];
const WIND_NAME = ['东', '南', '西', '北'];
const SIDE_SEATS = new Set([1, 3]);
// 复盘里需要按牌 id 高亮的事件，以及按副露高亮的事件
const MARK_EVENTS = new Set(['discard', 'draw', 'flower', 'hu']);
const MELD_EVENTS = new Set(['chi', 'peng', 'gang']);

const signed = (n) => (n > 0 ? `+${n}` : String(n));

export function renderTable(host, view, opts = {}) {
  const o = {
    humanSeat: 0,        // 哪位的手牌画成下方的大牌；-1 表示没有可操作的手牌
    revealAll: false,    // 复盘：四家手牌全明
    handOrder: null,     // 下方手牌的排列顺序
    selectedId: null,
    hintIds: [],
    drawnId: null,
    totals: null,        // 一场多局的累计总分
    current: null,       // 复盘当前事件 { type, seat, tileId }
    actionBar: null,
    handLabel: '',
    ...opts
  };
  host.replaceChildren(h('div', { class: 'table' },
    zoneEl(view, 2, o), zoneEl(view, 3, o), fieldEl(view, o), zoneEl(view, 1, o), zoneEl(view, 0, o)));
}

function zoneEl(view, seat, o) {
  const sv = view.seats[seat];
  const active = (view.phase === PHASES.TURN && view.turnSeat === seat) ||
    (view.phase === PHASES.CLAIM && view.pending.some((p) => p.seat === seat));
  const badge = h('div', { class: `badge${active ? ' is-turn' : ''}` },
    h('div', { class: 'badge__name' },
      h('span', { class: 'badge__text', text: sv.name }),
      h('span', { class: 'badge__wind', text: WIND_NAME[sv.wind] + (seat === view.dealer ? '·庄' : '') })),
    h('div', { class: 'badge__score', text: o.totals ? `本局 ${signed(sv.score)}　累计 ${signed(o.totals[seat])}` : `本局 ${signed(sv.score)}` }));
  const hand = handEl(sv, o);
  if (SIDE_SEATS.has(seat)) {
    // 左右两家：手牌竖排贴着各自的桌沿（外侧），副露与花牌靠里侧
    const stack = h('div', { class: 'zone__side zone__side--col' }, meldsEl(sv, o), flowersEl(sv));
    const left = seat === 3;
    const body = h('div', { class: 'zone__body' }, left ? hand : stack, left ? stack : hand);
    return h('div', { class: `zone zone--${left ? 'left' : 'right'}` }, badge, body);
  }
  if (seat === 2) {
    // 上家：手牌贴着最上沿居中，名牌在手牌下方居中，副露与花牌在右侧
    return h('div', { class: 'zone zone--top' }, badge, hand,
      h('div', { class: 'zone__side' }, meldsEl(sv, o), flowersEl(sv)));
  }
  // 自己：名牌在左下角，动作栏与手牌居中贴着最下沿，副露与花牌在右侧
  const center = h('div', { class: 'zone__center' },
    o.actionBar ? h('div', { class: 'actionbar' }, o.actionBar) : null,
    hand);
  return h('div', { class: 'zone zone--bottom' }, badge, center,
    h('div', { class: 'zone__side' }, meldsEl(sv, o), flowersEl(sv)));
}

function handEl(sv, o) {
  const seat = sv.seat;
  const visible = sv.hand != null;
  const ids = visible ? sv.hand : new Array(sv.handCount).fill(null);
  let order = ids;
  if (visible && seat === o.humanSeat && o.handOrder) {
    const inHand = new Set(ids);
    order = o.handOrder.filter((id) => inHand.has(id));
  }
  const side = SIDE_SEATS.has(seat);
  const human = visible && seat === o.humanSeat;
  // 左右两家用 m 号牌整张躺平（.hand--col 里转 90°），牌面与厚度都看得全
  const size = seat === 0 ? 'xl' : seat === 2 ? (visible ? 'l' : 'm') : 'm';
  const el = h('div', { class: `hand${side ? ' hand--col' : ''}${human ? ' hand--human' : ''}` });
  const hints = new Set(o.hintIds);
  const mark = o.current && MARK_EVENTS.has(o.current.type) ? o.current.tileId : null;
  for (const id of order) {
    const tile = tileEl(visible ? id : null, { size, faceDown: !visible });
    if (!visible) { el.append(tile); continue; }
    if (human) {
      tile.dataset.tileId = String(id);
      tile.setAttribute('role', 'button');
      if (id === o.selectedId) tile.classList.add('is-selected');
      if (hints.has(id)) tile.classList.add('is-hint');
      if (id === o.drawnId) tile.classList.add('is-new');
    }
    if (id === mark) tile.classList.add('is-current');
    el.append(tile);
  }
  return el;
}

function meldsEl(sv, o) {
  const side = SIDE_SEATS.has(sv.seat);
  const own = sv.seat === o.humanSeat || o.revealAll;
  const box = h('div', { class: `melds${side ? ' melds--side' : ''}` });
  for (const meld of sv.melds) {
    const hit = o.current && MELD_EVENTS.has(o.current.type) && o.current.seat === sv.seat && meld.tiles.includes(o.current.tileId);
    const el = h('div', { class: `meld${side ? ' meld--side' : ''}` });
    meld.tiles.forEach((id, i) => {
      // 他家的暗杠只亮中间两张
      const back = meld.mode === GANG_MODES.AN && !own && (i === 0 || i === meld.tiles.length - 1);
      const tile = tileEl(back ? null : id, { size: side ? 's' : 'm', faceDown: back });
      if (!back && id === meld.claimedId) tile.classList.add('is-claimed');
      if (hit) tile.classList.add('is-current');
      el.append(tile);
    });
    box.append(el);
  }
  return box;
}

function flowersEl(sv) {
  return h('div', { class: 'flowers' }, sv.flowers.map((id) => tileEl(id, { size: 's' })));
}

function riverEl(view, seat, o) {
  const horizontal = seat === 0 || seat === 2;
  const pos = ['bottom', 'right', 'top', 'left'][seat];
  const el = h('div', { class: `river river--${horizontal ? 'h' : 'v'} river--${pos}` });
  const last = view.lastDiscard;
  const mark = o.current && o.current.type === 'discard' ? o.current.tileId : null;
  for (const id of view.seats[seat].discards) {
    const tile = tileEl(id, { size: 'm' });
    if (last && last.seat === seat && last.tileId === id) tile.classList.add('is-last');
    if (id === mark) tile.classList.add('is-current');
    el.append(tile);
  }
  return el;
}

function stat(label, value) {
  return [h('div', { class: 'disc__k', text: label }), h('div', { class: 'disc__v', text: value })];
}

function fieldEl(view, o) {
  const seats = view.seats;
  let actor = '已结束';
  if (view.phase === PHASES.TURN) actor = seats[view.turnSeat].name;
  else if (view.phase === PHASES.CLAIM) {
    actor = view.pending.length ? view.pending.map((p) => seats[p.seat].name).join('、') + ' 响应' : seats[view.turnSeat].name;
  }
  const disc = h('div', { class: 'disc' },
    h('div', { class: 'disc__wind' },
      h('div', { class: 'disc__wind-char', text: WIND_CHAR[view.roundWind] }),
      h('div', { class: 'disc__wind-label', text: WIND_NAME[view.roundWind] + '风圈' })),
    h('div', { class: 'disc__stats' },
      stat('局数', o.handLabel || '—'),
      stat('牌墙', `余 ${view.wallRemaining}`),
      stat('行动', actor),
      stat('起和', `${view.minFan} 番`)));
  return h('div', { class: 'field' }, riverEl(view, 2, o), riverEl(view, 3, o), disc, riverEl(view, 1, o), riverEl(view, 0, o));
}
