// 模态弹窗：挂在当前视图容器里，关闭时移除自己的键盘监听。
import { h } from './dom.js';

// actions: [{ label, kind, onClick }]；onClick 返回 false 时弹窗不关闭。
export function openDialog(root, { title, body, actions = [], dismissable = false, wide = false, onClose }) {
  let closed = false;
  const buttons = actions.map((action) => h('button', {
    type: 'button',
    class: `btn${action.kind ? ` btn--${action.kind}` : ''}`,
    text: action.label,
    onclick: () => { if (action.onClick?.() !== false) close(); }
  }));
  const box = h('div', { class: `dialog${wide ? ' dialog--wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'dialog__head', text: title }),
    h('div', { class: 'dialog__body' }, body),
    buttons.length ? h('div', { class: 'dialog__foot' }, buttons) : null);
  const overlay = h('div', { class: 'dialog-overlay' }, box);

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    if (onClose) onClose();
  }

  function onKey(event) {
    if (event.key === 'Escape' && dismissable) {
      event.stopPropagation();
      close();
    }
  }

  overlay.addEventListener('click', (event) => { if (dismissable && event.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);
  root.append(overlay);
  return { close, el: box };
}
