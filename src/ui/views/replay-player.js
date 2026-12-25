// 复盘播放：四家手牌全明，可按动作步数定位、播放、中途操作，并从任意一步接管对局。
import { restoreGame, kindOfId, KIND_META, PHASES, WINDS } from '../api.js';
import { h, setChildren } from '../components/dom.js';
import { renderTable } from '../components/table.js';

const SPEEDS = [1, 2, 4];
const BASE_INTERVAL = 900;
// 事件列表里不显示这两类：它们不改变局面，只会拉长列表
const SKIP_EVENTS = new Set(['claim_open', 'hand_end']);
const CURRENT_ORDER = ['hu', 'gang', 'peng', 'chi', 'discard', 'flower', 'draw'];
const GANG_TEXT = { ming: '明杠', an: '暗杠', bu: '补杠' };

const tileName = (id) => KIND_META[kindOfId(id)].name;

// 返回 tail 中不属于 head 的尾部：两个相邻步数之间新增的事件
function diffTail(head, tail) {
  let i = 0;
  while (i < head.length && i < tail.length && JSON.stringify(head[i]) === JSON.stringify(tail[i])) i++;
  return tail.slice(i);
}

export function mountReplayPlayer(root, params, app) {
  const log = params.log || (params.id ? app.store.load(params.id) : null);
  if (!log) {
    root.append(h('div', { class: 'page page--rlist' },
      h('div', { class: 'empty', text: '这条复盘记录已不存在。' }),
      h('div', { class: 'panel__foot' },
        h('button', { class: 'btn', type: 'button', text: '返回', onclick: () => app.navigate('replay-list') }))));
    return { destroy() {} };
  }

  const total = log.actions.length;
  const names = log.options.seats.map((seat) => seat.name);
  const who = (seat) => (names[seat] == null ? `座位${seat}` : names[seat]);
  const state = {
    steps: 0,
    playing: false,
    speed: 1,
    timer: 0,
    disposed: false,
    game: null,
    prev: null,        // { steps, events }：上一步的事件，用来求当前步新增的事件
    currentText: ''
  };

  function eventText(event) {
    switch (event.type) {
      case 'game_start':
        return `开局：${WINDS[event.roundWind]}风圈，庄家${who(event.dealer)}，起和 ${event.options.minFan} 番`;
      case 'deal':
        return '发牌';
      case 'draw': {
        const from = event.source === 'kong' ? '（杠后补张）' : event.source === 'flower' ? '（补花）' : '';
        return `${who(event.seat)} 摸 ${tileName(event.tileId)}${from}`;
      }
      case 'flower':
        return `${who(event.seat)} 亮出花牌 ${tileName(event.tileId)}`;
      case 'discard':
        return `${who(event.seat)} 打出 ${tileName(event.tileId)}`;
      case 'chi':
        return `${who(event.seat)} 吃 ${who(event.fromSeat)} 的 ${tileName(event.tileId)}`;
      case 'peng':
        return `${who(event.seat)} 碰 ${who(event.fromSeat)} 的 ${tileName(event.tileId)}`;
      case 'gang':
        return `${who(event.seat)} ${GANG_TEXT[event.mode] || '杠'} ${tileName(event.tileId)}`;
      case 'hu':
        return `${who(event.seat)} ${event.selfDraw ? '自摸' : `和 ${who(event.fromSeat)} 的`} ${tileName(event.tileId)}`;
      case 'pass':
        return `${who(event.seat)} 过`;
      case 'draw_game':
        return '流局';
      default:
        return event.type;
    }
  }

  const tableHost = h('div', { class: 'replay-table' });
  const slider = h('input', {
    class: 'replay-slider', type: 'range', min: '0', max: String(total), step: '1', value: '0',
    'aria-label': '按动作步数定位'
  });
  const stepLabel = h('span', { class: 'replay-step' });
  const playBtn = h('button', { class: 'btn btn--primary', type: 'button', text: '播放' });
  const prevBtn = h('button', { class: 'btn', type: 'button', text: '上一步' });
  const nextBtn = h('button', { class: 'btn', type: 'button', text: '下一步' });
  const speedBtn = h('button', { class: 'btn', type: 'button', text: '速度 1×' });
  const takeBtn = h('button', { class: 'btn btn--blue', type: 'button', text: '从此处接管对局' });
  const currentLine = h('div', { class: 'replay-current' });
  const eventList = h('div', { class: 'replay-events__list' });

  // 手动定位（拖滑块、上下步）会先暂停，播放中随时可以接管操作
  slider.addEventListener('input', () => { pause(); setStep(Number(slider.value)); });
  playBtn.addEventListener('click', togglePlay);
  prevBtn.addEventListener('click', () => { pause(); setStep(state.steps - 1); });
  nextBtn.addEventListener('click', () => { pause(); setStep(state.steps + 1); });
  speedBtn.addEventListener('click', () => {
    state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length];
    updateControls();
    if (state.playing) schedule();
  });
  takeBtn.addEventListener('click', () => {
    pause();
    app.navigate('game', { mode: 'takeover', log, steps: state.steps, originId: params.id || null });
  });

  root.append(h('div', { class: 'page page--replay' },
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar__title', text: '复盘' }),
      h('div', { class: 'topbar__info', text: `${WINDS[log.options.roundWind]}风圈 · 庄家 ${who(log.options.dealer)} · 起和 ${log.options.minFan} 番 · 共 ${total} 步` }),
      h('div', { class: 'topbar__spacer' }),
      h('button', { class: 'btn btn--sm', type: 'button', text: '退出', onclick: () => app.navigate('replay-list') })),
    h('div', { class: 'replay' },
      h('div', { class: 'replay__main' },
        tableHost,
        h('div', { class: 'replay-controls' },
          h('div', { class: 'replay-row' }, slider, stepLabel),
          h('div', { class: 'replay-row' }, playBtn, prevBtn, nextBtn, speedBtn, takeBtn),
          currentLine)),
      h('div', { class: 'replay-events' },
        h('div', { class: 'replay-events__title', text: '事件' }),
        eventList))));

  function updateControls() {
    slider.value = String(state.steps);
    stepLabel.textContent = `第 ${state.steps} / ${total} 步`;
    playBtn.textContent = state.playing ? '暂停' : '播放';
    prevBtn.disabled = state.steps <= 0;
    nextBtn.disabled = state.steps >= total;
    speedBtn.textContent = `速度 ${state.speed}×`;
    takeBtn.disabled = state.game.phase === PHASES.ENDED;
    currentLine.textContent = state.currentText;
  }

  function render() {
    const view = state.game.getView(-1);
    const events = state.game.getEvents();
    const before = state.steps === 0
      ? []
      : state.prev && state.prev.steps === state.steps - 1
        ? state.prev.events
        : restoreGame(log, state.steps - 1).getEvents();
    const current = diffTail(before, events);
    state.prev = { steps: state.steps, events: events.slice() };

    let marked = null;
    for (const event of current) if (CURRENT_ORDER.includes(event.type)) marked = event;
    renderTable(tableHost, view, { humanSeat: -1, revealAll: true, current: marked, handLabel: '复盘' });

    const texts = current.filter((event) => !SKIP_EVENTS.has(event.type)).map(eventText);
    state.currentText = texts.length ? `第 ${state.steps} 步：${texts.join('；')}` : `第 ${state.steps} 步`;

    const items = [];
    for (const event of events) {
      if (SKIP_EVENTS.has(event.type)) continue;
      items.push(h('div', { class: `ev${current.includes(event) ? ' is-current' : ''}`, text: eventText(event) }));
    }
    setChildren(eventList, items);
    eventList.scrollTop = eventList.scrollHeight;
    updateControls();
  }

  function setStep(step) {
    state.steps = Math.max(0, Math.min(total, step));
    state.game = restoreGame(log, state.steps);
    render();
  }

  function pause() {
    state.playing = false;
    clearTimeout(state.timer);
    state.timer = 0;
  }

  function schedule() {
    clearTimeout(state.timer);
    if (!state.playing) return;
    state.timer = setTimeout(() => {
      state.timer = 0;
      if (state.disposed || !state.playing) return;
      setStep(state.steps + 1);
      if (state.steps >= total) {
        pause();
        updateControls();
      } else {
        schedule();
      }
    }, BASE_INTERVAL / state.speed);
  }

  function togglePlay() {
    if (state.playing) {
      pause();
      updateControls();
      return;
    }
    // 播到末尾再按播放：从头再来
    if (state.steps >= total) setStep(0);
    state.playing = true;
    updateControls();
    schedule();
  }

  setStep(0);
  return {
    destroy() {
      state.disposed = true;
      pause();
    }
  };
}
