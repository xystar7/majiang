// 复盘记录列表：进入或删除存档。
import { h, setChildren } from '../components/dom.js';

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso || '');
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function mountReplayList(root, params, app) {
  const listBox = h('div', { class: 'rlist' });
  const timers = new Set();

  function row(item) {
    let armed = 0;
    const removeBtn = h('button', { class: 'btn btn--sm btn--danger', type: 'button', text: '删除' });
    removeBtn.addEventListener('click', () => {
      if (armed) {
        clearTimeout(armed);
        timers.delete(armed);
        app.store.remove(item.id);
        refresh();
        return;
      }
      // 二次确认：再点一次才真正删除
      removeBtn.textContent = '确认删除';
      armed = setTimeout(() => {
        timers.delete(armed);
        armed = 0;
        removeBtn.textContent = '删除';
      }, 2500);
      timers.add(armed);
    });
    return h('div', { class: 'rlist__item' },
      h('div', { class: 'rlist__main' },
        h('div', { class: 'rlist__title', text: item.title || '对局记录' }),
        h('div', { class: 'rlist__meta', text: formatTime(item.createdAt) }),
        h('div', { class: 'rlist__summary', text: item.summary || '' })),
      h('div', { class: 'rlist__actions' },
        h('button', {
          class: 'btn btn--sm btn--blue',
          type: 'button',
          text: '进入',
          onclick: () => app.navigate('replay-player', { id: item.id })
        }),
        removeBtn));
  }

  function refresh() {
    let items = [];
    try {
      items = app.store.list();
    } catch {
      items = [];
    }
    if (!items.length) {
      setChildren(listBox, h('div', { class: 'empty', text: '还没有复盘记录，对局结束后会自动保存。' }));
      return;
    }
    setChildren(listBox, items.map(row));
  }

  root.append(h('div', { class: 'page page--rlist' },
    h('header', { class: 'topbar' },
      h('button', { class: 'btn btn--sm', type: 'button', text: '返回', onclick: () => app.navigate('menu') }),
      h('div', { class: 'topbar__title', text: '复盘记录' }),
      h('div', { class: 'topbar__spacer' })),
    listBox));
  refresh();

  return {
    destroy() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    }
  };
}
