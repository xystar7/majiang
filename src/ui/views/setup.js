// 对局设置：座位名、起和番、每场局数、自动理牌。
import { h, segmented } from '../components/dom.js';

const DEFAULT_NAMES = ['你', '电脑一', '电脑二', '电脑三'];

export function mountSetup(root, params, app) {
  const last = params.settings || {};
  let minFan = last.minFan ?? 8;
  let hands = last.hands ?? 1;

  const inputs = [1, 2, 3].map((seat) => h('input', {
    class: 'input',
    type: 'text',
    maxlength: '8',
    value: (last.names && last.names[seat]) || DEFAULT_NAMES[seat],
    'aria-label': `${seat} 号座位名称`
  }));

  const fanBox = h('div');
  const handBox = h('div');
  function drawChoices() {
    fanBox.replaceChildren(segmented([
      { value: 8, label: '8 番（标准）' },
      { value: 0, label: '0 番（练习）' }
    ], minFan, (value) => { minFan = value; drawChoices(); }, 'minFan'));
    handBox.replaceChildren(segmented([
      { value: 1, label: '1 局' },
      { value: 4, label: '4 局（一圈）' }
    ], hands, (value) => { hands = value; drawChoices(); }, 'hands'));
  }
  drawChoices();

  const sortInput = h('input', { type: 'checkbox' });
  sortInput.checked = app.prefs.autoSort;
  sortInput.addEventListener('change', () => { app.prefs.autoSort = sortInput.checked; });

  function start() {
    const names = ['你', ...inputs.map((input, i) => input.value.trim() || DEFAULT_NAMES[i + 1])];
    app.navigate('game', { mode: 'match', settings: { names, minFan, hands } });
  }

  root.append(h('div', { class: 'setup' },
    h('div', { class: 'panel' },
      h('h2', { class: 'panel__title', text: '对局设置' }),
      h('div', { class: 'form-row' },
        h('div', { class: 'form-row__label', text: '座位' }),
        h('div', { class: 'seats' },
          h('div', { class: 'seat' }, h('span', { text: '0 号（你）' }), h('div', { class: 'seat__fixed', text: '你' })),
          inputs.map((input, i) => h('div', { class: 'seat' }, h('span', { text: `${i + 1} 号（电脑）` }), input)))),
      h('div', { class: 'form-row' }, h('div', { class: 'form-row__label', text: '起和番' }), fanBox),
      h('div', { class: 'form-row' }, h('div', { class: 'form-row__label', text: '每场局数' }), handBox),
      h('div', { class: 'form-row' },
        h('div', { class: 'form-row__label', text: '自动理牌' }),
        h('label', { class: 'switch' }, sortInput, h('span', { text: '新摸的牌按牌种插入排序位置' }))),
      h('div', { class: 'panel__foot' },
        h('button', { class: 'btn', type: 'button', text: '返回', onclick: () => app.navigate('menu') }),
        h('button', { class: 'btn btn--primary', type: 'button', text: '开始对局', onclick: start })))));
  return { destroy() {} };
}
