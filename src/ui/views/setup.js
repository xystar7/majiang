// 对局设置：座位名、起和番、每场局数、人机思考、自动理牌。
import { h, segmented } from '../components/dom.js';

const DEFAULT_NAMES = ['你', '电脑一', '电脑二', '电脑三'];
// 人机思考：0 ~ 10 秒，步进 0.5，默认 3 秒；留空、乱填或超范围都按默认处理
const AI_DELAY_DEFAULT = 3;
const AI_DELAY_MIN = 0;
const AI_DELAY_MAX = 10;

// 把输入框里的文字换成秒数；不合法（空、非数字、超范围）一律回退到默认 3 秒
function readAiSeconds(text) {
  const raw = String(text == null ? '' : text).trim();
  if (raw === '') return AI_DELAY_DEFAULT;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < AI_DELAY_MIN || seconds > AI_DELAY_MAX) return AI_DELAY_DEFAULT;
  return seconds;
}

export function mountSetup(root, params, app) {
  const last = params.settings || {};
  let minFan = last.minFan ?? 8;
  let hands = last.hands ?? 1;
  const aiSeconds = Number.isFinite(Number(last.aiDelayMs)) && last.aiDelayMs != null
    ? Math.min(AI_DELAY_MAX, Math.max(AI_DELAY_MIN, Number(last.aiDelayMs) / 1000))
    : AI_DELAY_DEFAULT;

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

  const aiInput = h('input', {
    class: 'input input--num',
    type: 'number',
    min: String(AI_DELAY_MIN),
    max: String(AI_DELAY_MAX),
    step: '0.5',
    value: String(aiSeconds),
    'aria-label': '人机思考秒数'
  });

  const sortInput = h('input', { type: 'checkbox' });
  sortInput.checked = app.prefs.autoSort;
  sortInput.addEventListener('change', () => { app.prefs.autoSort = sortInput.checked; });

  // 私货番：天和 / 地和 / 人和各 8 番，不属于《98规则》，默认关闭
  const blessingInput = h('input', { type: 'checkbox' });
  blessingInput.checked = app.prefs.enableBlessings === true;
  blessingInput.addEventListener('change', () => { app.prefs.enableBlessings = blessingInput.checked; });

  function start() {
    const names = ['你', ...inputs.map((input, i) => input.value.trim() || DEFAULT_NAMES[i + 1])];
    const aiDelayMs = Math.round(readAiSeconds(aiInput.value) * 1000);
    app.navigate('game', {
      mode: 'match',
      settings: { names, minFan, hands, aiDelayMs, enableBlessings: blessingInput.checked }
    });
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
        h('div', { class: 'form-row__label', text: '人机思考' }),
        h('div', { class: 'form-row__field' }, aiInput, h('span', { class: 'form-row__unit', text: '秒（0 ~ 10，0 为电脑立刻行动）' }))),
      h('div', { class: 'form-row' },
        h('div', { class: 'form-row__label', text: '自动理牌' }),
        h('label', { class: 'switch' }, sortInput, h('span', { text: '新摸的牌按牌种插入排序位置' }))),
      h('div', { class: 'form-row' },
        h('div', { class: 'form-row__label', text: '私货番' }),
        h('label', { class: 'switch' }, blessingInput,
          h('span', { text: '天和 / 地和 / 人和，各 8 番，非《98规则》内容' }))),
      h('div', { class: 'panel__foot' },
        h('button', { class: 'btn', type: 'button', text: '返回', onclick: () => app.navigate('menu') }),
        h('button', { class: 'btn btn--primary', type: 'button', text: '开始对局', onclick: start })))));
  return { destroy() {} };
}
