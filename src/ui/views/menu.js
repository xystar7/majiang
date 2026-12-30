// 主界面：标题加三个入口，留白干净。
import { h } from '../components/dom.js';

export function mountMenu(root, params, app) {
  const entry = (label, view, primary) => h('button', {
    type: 'button',
    class: `btn${primary ? ' btn--primary' : ''}`,
    text: label,
    onclick: () => app.navigate(view)
  });
  root.append(h('div', { class: 'home' },
    h('h1', { class: 'home__title' }, '国标', h('em', { text: '麻将' })),
    h('div', { class: 'home__nav' },
      entry('开始对局', 'setup', true),
      entry('局域网联机', 'lan-home'),
      entry('番数计算器', 'calculator'),
      entry('复盘记录', 'replay-list'))));
  return { destroy() {} };
}
