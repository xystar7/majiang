// 番种明细与拆解的展示（结算弹窗与计算器共用）。
import { h } from './dom.js';
import { tileEl } from './tile.js';

const SET_NAME = { chow: '顺子', pung: '刻子', kong: '杠', pair: '将牌', knitted: '组合龙', special: '特殊牌型' };
// 这两种 set 不是一个面子或一对将，直接列出牌，不标暗 / 明
const PLAIN_SETS = new Set(['knitted', 'special']);

// 按面子与将牌分组展示一副拆解
export function renderDecomposition(decomp, size = 's') {
  return h('div', { class: 'decomp' }, decomp.sets.map((set) => {
    const plain = PLAIN_SETS.has(set.type);
    return h('div', { class: `decomp__set${!plain && !set.concealed ? ' is-open' : ''}` },
      h('div', { class: 'decomp__label', text: SET_NAME[set.type] + (!plain && !set.concealed ? '（明）' : '') }),
      h('div', { class: 'decomp__tiles' }, set.tiles.map((id) => tileEl(id, { size }))));
  }));
}

// 番种列表：番种名、番数、数量；showTiles 时附带构成该番的牌
export function fanRows(fans, { showTiles = false } = {}) {
  return h('div', { class: 'fans' }, fans.map((fan) => h('div', { class: 'fan' },
    h('span', { class: 'fan__name', text: fan.name }),
    h('span', { class: 'fan__val', text: String(fan.value) }),
    h('span', { class: 'fan__count', text: fan.count > 1 ? `×${fan.count}` : '' }),
    showTiles && fan.tiles && fan.tiles.length
      ? h('span', { class: 'fan__tiles' }, fan.tiles.map((id) => tileEl(id, { size: 'xs' })))
      : null)));
}
