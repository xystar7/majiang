// 极小的 DOM 工具：一律用 createElement / textContent，不拼 innerHTML。
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key === 'onclick') el.addEventListener('click', value);
      else if (key === 'onchange') el.addEventListener('change', value);
      else if (key === 'oninput') el.addEventListener('input', value);
      else if (value === true) el.setAttribute(key, '');
      else el.setAttribute(key, value);
    }
  }
  append(el, children);
  return el;
}

export function setChildren(el, ...children) {
  el.replaceChildren();
  append(el, children);
}

function append(el, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
}

// 分段按钮：options = [{ value, label }]，只有值变化时才回调。
export function segmented(options, value, onChange, key) {
  const el = h('div', { class: 'seg', 'data-seg-key': key || '' });
  for (const option of options) {
    const on = option.value === value;
    el.append(h('button', {
      type: 'button',
      class: `seg__btn${on ? ' is-on' : ''}`,
      text: option.label,
      'data-seg-value': String(option.value),
      'aria-pressed': String(on),
      onclick: () => {
        if (on) return;
        if (key) pendingSegFocus = { key, value: option.value };
        onChange(option.value);
        if (key) restoreSegFocus();
      }
    }));
  }
  return el;
}

// 整块重绘会让被点击的分段按钮失去键盘焦点，重绘后按 key/value 找回焦点。
let pendingSegFocus = null;

function restoreSegFocus() {
  const pending = pendingSegFocus;
  pendingSegFocus = null;
  if (!pending) return;
  const group = document.querySelector(`.seg[data-seg-key="${pending.key}"]`);
  if (!group) return;
  for (const button of group.querySelectorAll('.seg__btn')) {
    if (button.dataset.segValue === String(pending.value)) {
      button.focus();
      return;
    }
  }
}
