// 一张牌的 DOM 节点：外层 .tile 负责尺寸与立体，内层 .tile__face 负责圆角裁切与牌面。
// faceDown 或没有 id 时画牌背。尺寸与点击区域和扁平版本完全一致。
import { kindOfId, KIND_META } from '../api.js';
import { h } from './dom.js';
import { tileFaceSvg, tileBackSvg } from './tile-face.js';

export function tileEl(id, { size = 'm', faceDown = false, hit = false } = {}) {
  const el = h('div', { class: `tile tile--${size}${faceDown ? ' tile--back' : ''}` });
  const face = h('div', { class: 'tile__face' });
  // 下面这处 innerHTML 只装本文件生成的静态 SVG，不含任何存档或用户文字
  if (faceDown || id == null) {
    face.innerHTML = tileBackSvg();
  } else {
    const meta = KIND_META[kindOfId(id)];
    face.innerHTML = tileFaceSvg(meta.kind);
    el.title = meta.name;
    el.setAttribute('aria-label', meta.name);
  }
  el.append(face,
    h('div', { class: 'tile__side tile__side--top' }),
    h('div', { class: 'tile__side tile__side--bottom' }),
    h('div', { class: 'tile__side tile__side--left' }),
    h('div', { class: 'tile__side tile__side--right' }),
    h('div', { class: 'tile__shadow' }));
  if (hit) addHitLayer(el);
  return el;
}

// 命中层：只给可点的手牌加，默认不加。
// preserve-3d 上下文里带 overflow:hidden 的 .tile__face 会被扁平化，Chrome 的命中区域
// 只剩牌的下半部分；命中层自己不带 overflow / opacity / filter，并反向抵消父级的 --tilt，
// 让点击判定贴近牌面在屏幕上的实际投影。事件仍冒泡到 .tile，事件委托不用改。
export function addHitLayer(el) {
  if (el.querySelector('.tile__hit')) return el;
  el.classList.add('tile--hit');
  el.append(h('div', { class: 'tile__hit' }));
  return el;
}
