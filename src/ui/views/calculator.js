// 番数计算器：牌盘 → 手牌 / 副露 / 花牌，番数全部交给 core/fan.js 计算。
import { calculateFan, shanten, FAN_CATALOG, KIND_META, KINDS, idOfKind, kindOfId } from '../api.js';
import { h, setChildren, segmented } from '../components/dom.js';
import { tileEl } from '../components/tile.js';
import { openDialog } from '../components/dialog.js';
import { renderDecomposition, fanRows } from '../components/decomposition.js';

const GROUPS = [['m', '万'], ['p', '筒'], ['s', '条'], ['z', '字'], ['f', '花']];
const MELD_TYPES = [
  { key: 'chi', label: '吃', size: 3 },
  { key: 'peng', label: '碰', size: 3 },
  { key: 'ming', label: '明杠', size: 4 },
  { key: 'an', label: '暗杠', size: 4 }
];
const WIND_OPTIONS = ['东', '南', '西', '北'].map((label, value) => ({ value, label }));

// 示例牌型：14 张自摸，和牌张取最后一张
const EXAMPLES = [
  { key: 'big3', label: '大三元', tiles: ['z5', 'z5', 'z5', 'z6', 'z6', 'z6', 'z7', 'z7', 'z7', 'm1', 'm2', 'm3', 'm5', 'm5'] },
  { key: 'dragon', label: '清龙', tiles: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'p2', 'p3', 'p4', 's7', 's7'] },
  { key: 'pairs', label: '七对', tiles: ['m1', 'm1', 'm3', 'm3', 'm5', 'm5', 'p2', 'p2', 'p4', 'p4', 's6', 's6', 's9', 's9'] },
  { key: 'orphans', label: '十三幺', tiles: ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', 'z1'] },
  { key: 'flush', label: '清一色', tiles: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm1', 'm1', 'm1', 'm5', 'm5'] }
];

export function mountCalculator(root, params, app) {
  const state = {
    hand: [],
    winTile: null,
    melds: [],        // { key, tiles }
    flowers: [],
    pending: null,    // { key, tiles }：正在编辑的副露
    pendingMsg: '',
    ctx: {
      selfDraw: true,
      roundWind: 0,
      seatWind: 0,
      isLastTile: false,
      isLastDiscard: false,
      isLastDraw: false,
      isKongBloom: false,
      isRobbingKong: false
    }
  };
  let dialog = null;

  const paletteBox = h('div', { class: 'card' });
  const handBox = h('div', { class: 'card' });
  const meldBox = h('div', { class: 'card' });
  const flowerBox = h('div', { class: 'card' });
  const ctxBox = h('div', { class: 'card' });
  const resultBox = h('div', { class: 'card result' });

  const allIds = () => [
    ...state.hand,
    ...state.melds.flatMap((meld) => meld.tiles),
    ...(state.pending ? state.pending.tiles : []),
    ...state.flowers
  ];
  const countOf = (kind) => allIds().filter((id) => kindOfId(id) === kind).length;

  // 给新加入的牌分配一个还没用过的实体牌 id
  function allocId(kind) {
    const used = new Set(allIds());
    for (let copy = 0; copy < KIND_META[kind].copies; copy++) {
      const id = idOfKind(kind, copy);
      if (!used.has(id)) return id;
    }
    return null;
  }

  function addKind(kind) {
    const meta = KIND_META[kind];
    state.pendingMsg = '';
    if (countOf(kind) >= meta.copies) return;
    const id = allocId(kind);
    if (id == null) return;
    if (meta.flower) {
      state.flowers.push(id);
      refresh();
      return;
    }
    if (state.pending) {
      const def = MELD_TYPES.find((type) => type.key === state.pending.key);
      if (state.pending.tiles.length >= def.size) return;
      state.pending.tiles.push(id);
      commitPending();
      refresh();
      return;
    }
    if (state.hand.length >= 14) return;
    state.hand.push(id);
    state.winTile = id;
    refresh();
  }

  // 副露凑满后校验：吃要同花色连续三张，碰 / 杠要同种牌
  function commitPending() {
    const pending = state.pending;
    const def = MELD_TYPES.find((type) => type.key === pending.key);
    if (pending.tiles.length < def.size) return;
    const kinds = pending.tiles.map(kindOfId).sort();
    let ok;
    if (pending.key === 'chi') {
      const ranks = kinds.map((kind) => Number(kind.slice(1)));
      ok = kinds[0][0] !== 'z' && kinds.every((kind) => kind[0] === kinds[0][0]) &&
        ranks[1] === ranks[0] + 1 && ranks[2] === ranks[1] + 1;
    } else {
      ok = kinds.every((kind) => kind === kinds[0]);
    }
    if (!ok) {
      state.pendingMsg = pending.key === 'chi'
        ? '吃需要同花色连续的三张序数牌，点牌可移除'
        : '需要三张相同的牌（杠为四张），点牌可移除';
      return;
    }
    state.melds.push({ key: pending.key, tiles: pending.tiles.slice().sort((a, b) => a - b) });
    state.pending = null;
  }

  function removeFromHand(id) {
    state.hand = state.hand.filter((other) => other !== id);
    if (state.winTile === id) state.winTile = state.hand.length ? state.hand[state.hand.length - 1] : null;
    refresh();
  }

  // 计算器里的副露：吃来自上家，碰 / 明杠来自下家，暗杠无来源
  function toMeld(meld) {
    const wind = state.ctx.seatWind;
    const type = meld.key === 'chi' ? 'chi' : meld.key === 'peng' ? 'peng' : 'gang';
    const mode = meld.key === 'chi' ? 'chi' : meld.key === 'peng' ? 'peng' : meld.key === 'an' ? 'an' : 'ming';
    const fromSeat = meld.key === 'chi' ? (wind + 3) % 4 : meld.key === 'an' ? -1 : (wind + 1) % 4;
    return { type, mode, tiles: meld.tiles.slice(), fromSeat, claimedId: meld.key === 'an' ? -1 : meld.tiles[0] };
  }

  function compute() {
    const total = state.hand.length + state.melds.length * 3;
    if (total !== 13 && total !== 14) return { kind: 'incomplete', total };
    if (state.winTile == null || !state.hand.includes(state.winTile)) return { kind: 'nowin' };
    const melds = state.melds.map(toMeld);
    try {
      const result = calculateFan({
        hand: state.hand.slice(),
        winTile: state.winTile,
        melds,
        flowers: state.flowers.slice(),
        context: { ...state.ctx }
      });
      return { kind: 'result', result, melds };
    } catch (error) {
      return { kind: 'error', message: error && error.message ? error.message : '未知错误' };
    }
  }

  // 不合法时给向听数：14 张时按去掉和牌张后的 13 张算
  function shantenText(melds) {
    const base = state.hand.length === 14 ? state.hand.filter((id) => id !== state.winTile) : state.hand;
    try {
      const n = shanten(base, melds);
      if (n < 0) return '向听数：已成和牌型';
      if (n === 0) return '向听数：0（已听牌）';
      return `向听数：${n}（还差 ${n} 张）`;
    } catch {
      return '';
    }
  }

  function renderPalette() {
    const rows = GROUPS.map(([suit, label]) => {
      const row = h('div', { class: 'palette__row' }, h('span', { class: 'palette__label', text: label }));
      for (const kind of KINDS) {
        if (kind[0] !== suit) continue;
        const meta = KIND_META[kind];
        const blocked = countOf(kind) >= meta.copies || (!meta.flower && !state.pending && state.hand.length >= 14);
        row.append(h('button', {
          type: 'button',
          class: 'pick',
          disabled: blocked,
          title: meta.name,
          'aria-label': `加入${meta.name}`,
          onclick: () => addKind(kind)
        }, tileEl(idOfKind(kind, 0), { size: 'l' })));
      }
      return row;
    });
    setChildren(paletteBox,
      h('div', { class: 'card__title' }, h('b', { text: '牌盘' }), h('span', { text: '点选加入；花牌进入花牌区，同种牌用满后禁用' })),
      rows);
  }

  function renderHand() {
    const tiles = state.hand.map((id) => {
      const tile = tileEl(id, { size: 'l' });
      tile.addEventListener('click', () => removeFromHand(id));
      if (id === state.winTile) tile.classList.add('is-win');
      return tile;
    });
    const winRow = h('div', { class: 'winrow' }, h('span', { class: 'winrow__label', text: '和牌张' }));
    for (const id of state.hand) {
      const tile = tileEl(id, { size: 'xs' });
      tile.addEventListener('click', () => { state.winTile = id; refresh(); });
      if (id === state.winTile) tile.classList.add('is-selected');
      winRow.append(tile);
    }
    setChildren(handBox,
      h('div', { class: 'card__title' },
        h('b', { text: '手牌' }),
        h('span', { text: `${state.hand.length} 张（手牌加副露共需 13 或 14 张，点牌移除）` })),
      h('div', { class: 'handarea' }, tiles.length ? tiles : h('span', { class: 'note', text: '从牌盘点选加入' })),
      winRow);
  }

  function renderMelds() {
    const typeButtons = MELD_TYPES.map((type) => {
      const on = state.pending && state.pending.key === type.key;
      return h('button', {
        type: 'button',
        class: `btn btn--sm${on ? ' btn--blue' : ''}`,
        text: type.label,
        disabled: !state.pending && state.melds.length >= 4,
        onclick: () => {
          state.pending = on ? null : { key: type.key, tiles: [] };
          state.pendingMsg = '';
          refresh();
        }
      });
    });
    const list = h('div', { class: 'meld-list' }, state.melds.map((meld) => {
      const def = MELD_TYPES.find((type) => type.key === meld.key);
      return h('div', { class: 'meld-item' },
        h('span', { class: 'meld-item__label', text: def.label }),
        meld.tiles.map((id) => tileEl(id, { size: 's' })),
        h('button', {
          type: 'button',
          class: 'btn btn--sm btn--danger',
          text: '删除',
          onclick: () => { state.melds = state.melds.filter((other) => other !== meld); refresh(); }
        }));
    }));
    const parts = [
      h('div', { class: 'card__title' }, h('b', { text: '副露' }), h('span', { text: '先选类型，再从牌盘点牌；凑满自动加入' })),
      h('div', { class: 'meld-edit' }, typeButtons)
    ];
    if (state.pending) {
      const def = MELD_TYPES.find((type) => type.key === state.pending.key);
      const pendingBox = h('div', { class: 'pending' },
        h('span', { class: 'meld-item__label', text: `${def.label} ${state.pending.tiles.length}/${def.size}` }));
      for (const id of state.pending.tiles) {
        const tile = tileEl(id, { size: 's' });
        tile.addEventListener('click', () => {
          state.pending.tiles = state.pending.tiles.filter((other) => other !== id);
          state.pendingMsg = '';
          refresh();
        });
        pendingBox.append(tile);
      }
      parts.push(h('div', { class: 'meld-edit' },
        pendingBox,
        h('button', {
          type: 'button',
          class: 'btn btn--sm',
          text: '取消',
          onclick: () => { state.pending = null; state.pendingMsg = ''; refresh(); }
        }),
        state.pendingMsg ? h('span', { class: 'msg', text: state.pendingMsg }) : null));
    }
    parts.push(list);
    setChildren(meldBox, parts);
  }

  function renderFlowers() {
    const area = h('div', { class: 'flowers-area' });
    for (const id of state.flowers) {
      const tile = tileEl(id, { size: 's' });
      tile.addEventListener('click', () => { state.flowers = state.flowers.filter((other) => other !== id); refresh(); });
      area.append(tile);
    }
    setChildren(flowerBox,
      h('div', { class: 'card__title' }, h('b', { text: '花牌' }), h('span', { text: `${state.flowers.length} 张，每张 1 分，点牌移除` })),
      area);
  }

  function renderCtx() {
    const ctx = state.ctx;
    const set = (key, value) => { ctx[key] = value; refresh(); };
    const check = (key, label) => {
      const input = h('input', { type: 'checkbox' });
      input.checked = ctx[key];
      // 只重绘结果区：开关节点本身保留，键盘焦点不会丢
      input.addEventListener('change', () => { ctx[key] = input.checked; renderResult(); });
      return h('label', { class: 'check' }, input, h('span', { text: label }));
    };
    setChildren(ctxBox,
      h('div', { class: 'card__title' }, h('b', { text: '情境' })),
      h('div', { class: 'ctx' },
        h('div', { class: 'ctx__label', text: '和牌方式' }),
        segmented([{ value: true, label: '自摸' }, { value: false, label: '点和' }], ctx.selfDraw, (value) => set('selfDraw', value), 'selfDraw'),
        h('div', { class: 'ctx__label', text: '圈风' }),
        segmented(WIND_OPTIONS, ctx.roundWind, (value) => set('roundWind', value), 'roundWind'),
        h('div', { class: 'ctx__label', text: '门风' }),
        segmented(WIND_OPTIONS, ctx.seatWind, (value) => set('seatWind', value), 'seatWind'),
        h('div', { class: 'ctx__label', text: '特殊' }),
        h('div', { class: 'checks' },
          check('isLastTile', '和绝张'),
          check('isLastDiscard', '海底捞月'),
          check('isLastDraw', '妙手回春'),
          check('isKongBloom', '杠上开花'),
          check('isRobbingKong', '抢杠和'))));
  }

  function renderResult() {
    const parts = [h('div', { class: 'card__title' }, h('b', { text: '结果' }))];
    const outcome = compute();
    if (outcome.kind === 'incomplete') {
      parts.push(h('div', { class: 'note', text: `手牌加副露需共 13 或 14 张（当前 ${outcome.total} 张）。` }));
    } else if (outcome.kind === 'nowin') {
      parts.push(h('div', { class: 'note', text: '请指定和牌张。' }));
    } else if (outcome.kind === 'error') {
      parts.push(h('div', { class: 'result__invalid' }, h('div', { class: 'result__reason', text: `无法计算：${outcome.message}` })));
    } else {
      const result = outcome.result;
      if (!result.valid) {
        const shanten = shantenText(outcome.melds);
        parts.push(h('div', { class: 'result__invalid' },
          h('div', { class: 'result__reason', text: result.reason || '不构成和牌牌型' }),
          shanten ? h('div', { class: 'result__shanten', text: shanten }) : null));
      } else {
        parts.push(h('div', { class: 'result__total' },
          h('span', { class: 'result__num', text: String(result.total) }),
          h('span', { text: '番' }),
          result.flowerFan ? h('span', { class: 'result__flower', text: `＋花牌 ${result.flowerFan} 分` }) : null,
          result.total < 8 ? h('span', { class: 'result__warn', text: '未达 8 番起和' }) : null));
        parts.push(fanRows(result.fans, { showTiles: true }));
        if (result.decomposition) {
          parts.push(h('div', { class: 'result__label', text: '最高分拆解' }), renderDecomposition(result.decomposition));
        }
        if (result.alternatives && result.alternatives.length) {
          parts.push(h('div', { class: 'result__label', text: '其余拆解' }));
          for (const alt of result.alternatives) {
            const text = alt.fans
              .map((fan) => (fan.count > 1 ? `${fan.name} ${fan.value}×${fan.count}` : `${fan.name} ${fan.value}`))
              .join('　');
            parts.push(h('div', { class: 'alt' },
              h('div', { class: 'alt__head', text: `${alt.total} 番` }),
              h('div', { class: 'alt__fans', text }),
              alt.decomposition ? renderDecomposition(alt.decomposition, 'xs') : null));
          }
        }
      }
    }
    setChildren(resultBox, parts);
  }

  function refresh() {
    renderPalette();
    renderHand();
    renderMelds();
    renderFlowers();
    renderCtx();
    renderResult();
  }

  function reset() {
    state.hand = [];
    state.winTile = null;
    state.melds = [];
    state.flowers = [];
    state.pending = null;
    state.pendingMsg = '';
    Object.assign(state.ctx, {
      selfDraw: true,
      roundWind: 0,
      seatWind: 0,
      isLastTile: false,
      isLastDiscard: false,
      isLastDraw: false,
      isKongBloom: false,
      isRobbingKong: false
    });
  }

  function loadExample(example) {
    reset();
    const used = {};
    for (const kind of example.tiles) {
      const copy = used[kind] || 0;
      used[kind] = copy + 1;
      state.hand.push(idOfKind(kind, copy));
    }
    state.winTile = state.hand[state.hand.length - 1];
    refresh();
  }

  function openCatalog() {
    const rows = FAN_CATALOG.map((fan) => h('tr', null,
      h('td', { text: fan.name }),
      h('td', { text: String(fan.value) }),
      h('td', { text: fan.description })));
    const table = h('table', { class: 'catalog' },
      h('thead', null, h('tr', null, h('th', { text: '番种' }), h('th', { text: '番数' }), h('th', { text: '说明' }))),
      h('tbody', null, rows));
    dialog = openDialog(root, {
      title: `番种速查表（${FAN_CATALOG.length} 条）`,
      wide: true,
      dismissable: true,
      body: table,
      actions: [{ label: '关闭' }],
      onClose: () => { dialog = null; }
    });
  }

  const exampleSelect = h('select', { class: 'input input--select', 'aria-label': '示例牌型' },
    h('option', { value: '', text: '示例牌型…' }),
    EXAMPLES.map((example) => h('option', { value: example.key, text: example.label })));
  exampleSelect.addEventListener('change', () => {
    const example = EXAMPLES.find((item) => item.key === exampleSelect.value);
    exampleSelect.value = '';
    if (example) loadExample(example);
  });

  root.append(h('div', { class: 'page page--calc' },
    h('header', { class: 'topbar' },
      h('button', { class: 'btn btn--sm', type: 'button', text: '返回', onclick: () => app.navigate('menu') }),
      h('div', { class: 'topbar__title', text: '番数计算器' }),
      h('div', { class: 'topbar__spacer' }),
      exampleSelect,
      h('button', { class: 'btn btn--sm', type: 'button', text: '番种速查表', onclick: openCatalog }),
      h('button', { class: 'btn btn--sm btn--danger', type: 'button', text: '清空', onclick: () => { reset(); refresh(); } })),
    h('div', { class: 'calc' },
      h('div', { class: 'calc__left' }, paletteBox, handBox, meldBox, flowerBox),
      h('div', { class: 'calc__right' }, ctxBox, resultBox))));

  refresh();
  return { destroy() { if (dialog) dialog.close(); } };
}
