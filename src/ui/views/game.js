// 对局桌面：只按 game.getView() 渲染，规则判断全部交给引擎。
import {
  createGame, restoreGame, chooseAction, kindOfId, KIND_META, ACTIONS, PHASES, EVENTS, SEAT_COUNT
} from '../api.js';
import { h } from '../components/dom.js';
import { renderTable } from '../components/table.js';
import { tileEl, addHitLayer } from '../components/tile.js';
import { openDialog } from '../components/dialog.js';
import { renderDecomposition, fanRows } from '../components/decomposition.js';

// 电脑（人机）每步行动前的默认思考时长：3 秒；玩家操作不受影响
const AI_DELAY = 3000;
const AI_DELAY_MAX = 10000;

// 从对局设置里取人机思考时长（毫秒）。接管复盘时没有设置，或设置值不合法（非数字、
// 负数、超过 10 秒）都回退到默认 3000 毫秒，牌局不会因此卡住或崩掉。
function resolveAiDelay(settings) {
  const raw = settings ? settings.aiDelayMs : null;
  if (raw == null || raw === '') return AI_DELAY;
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms < 0 || ms > AI_DELAY_MAX) return AI_DELAY;
  return Math.round(ms);
}
const GANG_LABEL = { ming: '明杠', an: '暗杠', bu: '补杠' };

const tileName = (id) => KIND_META[kindOfId(id)].name;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function scoreTable(rows, ranked) {
  const list = ranked ? rows.slice().sort((a, b) => b.value - a.value) : rows;
  return h('div', { class: 'scores' }, list.map((row, i) => h('div', { class: 'score' },
    ranked ? h('div', { class: 'score__rank', text: `第 ${i + 1} 名` }) : null,
    h('div', { class: 'score__name', text: row.name }),
    h('div', { class: `score__val${row.value < 0 ? ' is-neg' : ''}`, text: signed(row.value) }))));
}

export function mountGame(root, params, app) {
  const takeover = params.mode === 'takeover';
  // 联机：牌局由服务器推进，params.adapter 是 src/ui/lan/game.js 的适配器
  const lan = params.mode === 'lan' && !!params.adapter;
  const settings = takeover || lan ? null : params.settings;
  // 人机思考时长：设置页可调，接管模式下回退到默认 3 秒
  const aiDelayMs = resolveAiDelay(settings);
  const humanSeat = lan
    ? params.seat
    : takeover
      ? Math.max(0, params.log.options.seats.findIndex((seat) => seat.isHuman))
      : 0;

  const state = {
    game: null,
    handIndex: 0,
    totalHands: lan ? (params.totalHands || 1) : takeover ? 1 : settings.hands,
    totals: [0, 0, 0, 0],
    dealer: 0,
    handOrder: [],      // 下方手牌的排列顺序，由 UI 维护
    selectedId: null,
    drawnId: null,
    hintIds: [],
    hintText: '',
    hintAction: null,
    chiOptions: null,   // 非空时动作栏显示吃法选择
    timer: 0,
    dialog: null,
    halted: false,
    resultShown: false,
    savedId: null,
    disposed: false,
    serverDriven: lan,   // 联机：牌局由服务器推进
    busy: false,        // 联机：动作已提交、服务器还没回话
    offUpdate: null
  };

  const host = h('div', { class: 'table-host' });
  const info = h('div', { class: 'topbar__info' });

  const sortInput = h('input', { type: 'checkbox' });
  sortInput.checked = app.prefs.autoSort;
  sortInput.addEventListener('change', () => setAutoSort(sortInput.checked));

  const menuBtn = h('button', { class: 'btn btn--sm', type: 'button', text: '菜单' });
  const menuPanel = h('div', { class: 'menu__panel' },
    lan
      ? h('button', { class: 'menu__item', type: 'button', text: '回到大厅', onclick: backToLobby })
      : h('button', { class: 'menu__item', type: 'button', text: '返回主菜单', onclick: askLeave }),
    lan
      ? h('button', { class: 'menu__item', type: 'button', text: '离开房间', onclick: askLeave })
      : (takeover ? null : h('button', { class: 'menu__item', type: 'button', text: '重新开始本场', onclick: askRestart })));
  menuPanel.hidden = true;
  menuBtn.addEventListener('click', () => { menuPanel.hidden = !menuPanel.hidden; menuBtn.blur(); });

  const onDocClick = (event) => {
    if (menuPanel.hidden) return;
    if (menuPanel.contains(event.target) || menuBtn.contains(event.target)) return;
    menuPanel.hidden = true;
  };
  const onKey = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (state.dialog || state.selectedId == null || state.busy) return;
    event.preventDefault();
    if (myTurn() && state.game.phase === PHASES.TURN) discard(state.selectedId);
  };

  root.append(h('div', { class: 'page page--game' },
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar__title', text: '国标麻将' }),
      info,
      params.topbar || null,
      h('div', { class: 'topbar__spacer' }),
      h('label', { class: 'switch' }, sortInput, h('span', { text: '自动理牌' })),
      h('div', { class: 'menu' }, menuBtn, menuPanel)),
    host));

  // 手牌区只挂一个事件委托，渲染时整体重建，不会重复绑定
  host.addEventListener('click', (event) => {
    const tile = event.target.closest('.hand--human .tile');
    if (tile) onTileClick(Number(tile.dataset.tileId));
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', onDocClick);

  // 当前该谁行动：turn 阶段是行动者，claim 阶段取第一个尚未响应的座位
  function actorSeat() {
    const game = state.game;
    if (game.phase === PHASES.TURN) return game.turnSeat;
    if (game.phase === PHASES.CLAIM) {
      const pending = game.getPendingSeats();
      return pending.length ? pending[0] : -1;
    }
    return -1;
  }

  // 是否轮到本人操作。单机沿用 actorSeat 的判定（行为不变）；联机时只要自己在待响应名单里就算轮到
  function myTurn() {
    if (!state.serverDriven) return actorSeat() === humanSeat;
    const game = state.game;
    if (game.phase === PHASES.TURN) return game.turnSeat === humanSeat;
    if (game.phase === PHASES.CLAIM) return game.getPendingSeats().includes(humanSeat);
    return false;
  }

  // 手牌顺序由 UI 维护：自动理牌开时新牌按牌种插入，关时留在最右，其余牌保持原顺序
  function syncHand(view) {
    const hand = view.seats[humanSeat].hand || [];
    const inHand = new Set(hand);
    const order = state.handOrder.filter((id) => inHand.has(id));
    const have = new Set(order);
    for (const id of hand) {
      if (have.has(id)) continue;
      have.add(id);
      let at = order.length;
      if (app.prefs.autoSort) {
        const found = order.findIndex((other) => other > id);
        if (found !== -1) at = found;
      }
      order.splice(at, 0, id);
    }
    state.handOrder = order;
  }

  function setAutoSort(on) {
    app.prefs.autoSort = on;
    // 打开时立即按牌种理好；关闭时保持当前顺序
    if (on) state.handOrder.sort((a, b) => a - b);
    render();
  }

  function clearHint() {
    state.hintIds = [];
    state.hintText = '';
    state.hintAction = null;
  }

  function pause() {
    clearTimeout(state.timer);
    state.timer = 0;
  }

  function waitingText(view) {
    if (view.phase === PHASES.ENDED) return '本局结束';
    const seat = actorSeat();
    if (seat < 0) return '';
    if (state.serverDriven) {
      return view.phase === PHASES.CLAIM
        ? `等待其他玩家响应 · ${view.seats[seat].name}`
        : `等待其他玩家行动 · ${view.seats[seat].name}`;
    }
    return view.phase === PHASES.CLAIM ? `等待 ${view.seats[seat].name} 响应` : `等待 ${view.seats[seat].name} 行动`;
  }

  function isHinted(action) {
    const hint = state.hintAction;
    if (!hint || hint.type !== action.type) return false;
    if (action.type === ACTIONS.GANG) return hint.mode === action.mode && kindOfId(hint.tileId) === kindOfId(action.tileId);
    return true;
  }

  function actButton(label, onClick, extra = '') {
    const btn = h('button', { type: 'button', class: `btn${extra ? ` ${extra}` : ''}`, text: label });
    btn.addEventListener('click', onClick);
    return btn;
  }

  function buildActionBar(view, legal, mine) {
    const bar = h('div', { class: 'actions' });
    // 点完按钮把焦点还给页面，免得之后的空格 / 回车再次触发按钮
    bar.addEventListener('click', (event) => { const btn = event.target.closest('button'); if (btn) btn.blur(); });
    if (!mine) {
      bar.append(h('span', { class: 'actions__text', text: waitingText(view) }));
      return bar;
    }
    const hinted = (action) => (isHinted(action) ? ' is-hint' : '');
    if (state.chiOptions) {
      bar.append(h('span', { class: 'actions__text', text: '选择吃法' }));
      for (const action of state.chiOptions) {
        const label = `${action.tiles.map(tileName).join('')} 吃 ${tileName(action.tileId)}`;
        bar.append(actButton(label, () => apply(humanSeat, action), hinted(action)));
      }
      bar.append(actButton('取消', () => { state.chiOptions = null; render(); }));
      return bar;
    }
    const hu = legal.find((action) => action.type === ACTIONS.HU);
    const gangs = legal.filter((action) => action.type === ACTIONS.GANG);
    if (view.phase === PHASES.TURN) {
      for (const action of gangs) {
        bar.append(actButton(`${GANG_LABEL[action.mode]} ${tileName(action.tileId)}`, () => apply(humanSeat, action), hinted(action)));
      }
      if (hu) bar.append(actButton('和', () => apply(humanSeat, hu), `btn--primary${hinted(hu)}`));
      bar.append(actButton('提示', showHint));
      bar.append(h('span', { class: 'actions__text', text: state.hintText || '轮到你：点选一张牌，再点一次或按 Enter / 空格打出' }));
      return bar;
    }
    const last = view.lastDiscard;
    bar.append(h('span', { class: 'actions__text', text: last ? `${view.seats[last.seat].name} 打出 ${tileName(last.tileId)}` : '他家开杠，可抢杠和' }));
    if (hu) bar.append(actButton('和', () => apply(humanSeat, hu), `btn--primary${hinted(hu)}`));
    for (const action of gangs) bar.append(actButton('杠', () => apply(humanSeat, action), hinted(action)));
    const peng = legal.find((action) => action.type === ACTIONS.PENG);
    if (peng) bar.append(actButton('碰', () => apply(humanSeat, peng), hinted(peng)));
    const chis = legal.filter((action) => action.type === ACTIONS.CHI);
    if (chis.length === 1) {
      bar.append(actButton('吃', () => apply(humanSeat, chis[0]), hinted(chis[0])));
    } else if (chis.length > 1) {
      // 多种吃法：先选吃法，再提交
      bar.append(actButton('吃', () => { state.chiOptions = chis; render(); }, isHinted(chis[0]) ? ' is-hint' : ''));
    }
    const pass = legal.find((action) => action.type === ACTIONS.PASS);
    if (pass) bar.append(actButton('过', () => apply(humanSeat, pass), hinted(pass)));
    bar.append(actButton('提示', showHint));
    if (state.hintText) bar.append(h('span', { class: 'actions__text', text: state.hintText }));
    return bar;
  }

  function render() {
    const view = state.game.getView(humanSeat);
    if (!view) {
      // 联机：服务器的第一帧还没到
      host.replaceChildren(h('div', { class: 'lan-waiting', text: '正在等待服务器同步牌局…' }));
      return;
    }
    syncHand(view);
    const mine = myTurn() && view.phase !== PHASES.ENDED;
    const legal = mine ? state.game.getLegalActions(humanSeat) : [];
    renderTable(host, view, {
      humanSeat,
      handOrder: state.handOrder,
      selectedId: state.selectedId,
      hintIds: state.hintIds,
      drawnId: state.drawnId,
      totals: takeover ? null : state.totals,
      handLabel: takeover ? '接管' : `第 ${state.handIndex + 1}/${state.totalHands} 局`,
      actionBar: buildActionBar(view, legal, mine)
    });
    // 手牌的点击判定交给命中层：牌面在 preserve-3d 下被扁平化，只有下半部分点得到
    for (const tile of host.querySelectorAll('.hand--human .tile')) addHitLayer(tile);
    info.textContent = takeover
      ? '复盘接管：从此局面继续'
      : `第 ${state.handIndex + 1}/${state.totalHands} 局　·　累计　${view.seats.map((seat, i) => `${seat.name} ${signed(state.totals[i])}`).join('　')}`;
  }

  // 联机：服务器推来新状态或房间信息变化
  function onServerUpdate() {
    if (state.disposed) return;
    const view = state.game.getView(humanSeat);
    const room = state.game.getRoom ? state.game.getRoom() : null;
    if (room) {
      if (Array.isArray(room.totals)) state.totals = room.totals.slice();
      if (Number.isInteger(room.hands)) state.totalHands = room.hands;
    }
    // 新的一局：庄家轮转后 handIndex 变化，或上一局的结算已经看过而牌局又开始了
    const newHand = !!(room && Number.isInteger(room.handIndex) && room.handIndex !== state.handIndex) ||
      !!(view && view.phase !== PHASES.ENDED && state.resultShown);
    if (newHand) {
      if (room && Number.isInteger(room.handIndex)) state.handIndex = room.handIndex;
      resetHandUi();
    }
    if (view && view.phase === PHASES.ENDED && !state.resultShown) { finishHand(); return; }
    render();
  }

  // 新的一局：清掉上一局的选中、提示与结算弹窗
  function resetHandUi() {
    state.resultShown = false;
    state.savedId = null;
    state.handOrder = [];
    state.selectedId = null;
    state.drawnId = null;
    state.chiOptions = null;
    clearHint();
    if (state.dialog) {
      state.dialog.close();
      state.dialog = null;
    }
  }

  // 推进牌局：轮到电脑就延迟后由人机决定，轮到玩家就等界面操作
  function advance() {
    if (state.disposed || state.halted) return;
    // 联机：牌局由服务器推进，这里不排人机定时器，也不本地结算
    if (state.serverDriven) { render(); return; }
    const game = state.game;
    if (game.phase === PHASES.ENDED) { finishHand(); return; }
    const seat = actorSeat();
    if (seat < 0) return;
    if (seat === humanSeat) { render(); return; }
    pause();
    state.timer = setTimeout(() => {
      state.timer = 0;
      if (state.disposed || state.halted) return;
      if (state.dialog || actorSeat() !== seat) { advance(); return; }
      aiAct(seat);
    }, aiDelayMs);
  }

  function aiAct(seat) {
    const view = state.game.getView(seat);
    const legal = state.game.getLegalActions(seat);
    if (!legal.length) { showError(new Error('该座位没有可执行的动作')); return; }
    let action;
    try {
      action = chooseAction(view, legal, { seat }).action;
    } catch {
      action = legal[0];   // 人机出错时退化为第一个合法动作，牌局不卡死
    }
    apply(seat, action);
  }

  function apply(seat, action) {
    if (state.serverDriven) { submit(seat, action); return; }
    let events;
    try {
      events = state.game.act(seat, action);
    } catch (error) {
      showError(error);
      return;
    }
    afterAction(events);
    render();
    advance();
  }

  // 一次动作之后的界面收尾：清选中、清提示，记下自己刚摸的牌
  function afterAction(events) {
    state.selectedId = null;
    state.drawnId = null;
    state.chiOptions = null;
    clearHint();
    for (const event of events || []) {
      if (event.type === EVENTS.DRAW && event.seat === humanSeat) state.drawnId = event.tileId;
    }
  }

  // 联机：动作交给服务器，等它返回（或推送新状态）后再重绘；提交期间不重复提交
  async function submit(seat, action) {
    if (state.busy) return;
    state.busy = true;
    let events;
    try {
      events = await state.game.act(seat, action);
    } catch (error) {
      state.busy = false;
      if (params.onError) params.onError(error);
      else showError(error);
      return;
    }
    state.busy = false;
    afterAction(events);
    render();
  }

  function discard(id) {
    const kind = kindOfId(id);
    const legal = state.game.getLegalActions(humanSeat);
    const action = legal.find((item) => item.type === ACTIONS.DISCARD && kindOfId(item.tileId) === kind);
    if (!action) return;
    // 提交玩家选中的那张实体牌；引擎按牌种校验
    apply(humanSeat, { ...action, tileId: id });
  }

  function onTileClick(id) {
    if (!myTurn() || state.busy || state.game.phase !== PHASES.TURN) return;
    if (state.selectedId === id) { discard(id); return; }
    state.selectedId = id;
    render();
  }

  function showHint() {
    const view = state.game.getView(humanSeat);
    const legal = state.game.getLegalActions(humanSeat);
    let advice;
    try {
      advice = chooseAction(view, legal, { seat: humanSeat });
    } catch {
      return;
    }
    const action = advice.action;
    state.hintAction = action;
    state.hintText = advice.reason ? `提示：${advice.reason}` : '提示：见高亮';
    // 联机时服务器可能还没下发合法动作（actions 为空），人机给不出动作：只显示文字，不高亮
    if (!action) {
      state.hintIds = [];
      render();
      return;
    }
    const inHand = (id) => state.handOrder.includes(id);
    if (action.type === ACTIONS.DISCARD) {
      const exact = inHand(action.tileId) ? action.tileId : state.handOrder.find((id) => kindOfId(id) === kindOfId(action.tileId));
      state.hintIds = exact == null ? [] : [exact];
    } else if (action.type === ACTIONS.CHI) {
      state.hintIds = action.tiles.filter(inHand);
    } else if (action.type === ACTIONS.PENG || action.type === ACTIONS.GANG || action.type === ACTIONS.HU) {
      const kind = kindOfId(action.tileId);
      state.hintIds = state.handOrder.filter((id) => kindOfId(id) === kind);
    } else {
      state.hintIds = [];
    }
    render();
  }

  function showError(error) {
    state.halted = true;
    pause();
    if (state.dialog) state.dialog.close();
    state.dialog = openDialog(root, {
      title: '对局出现异常',
      body: h('div', { text: `引擎拒绝了本次动作：${error && error.message ? error.message : '未知错误'}` }),
      actions: [{ label: '返回主菜单', kind: 'primary', onClick: () => app.navigate('menu') }],
      onClose: () => { state.dialog = null; }
    });
  }

  function finishHand() {
    if (state.resultShown) return;
    const view = state.game.getView(humanSeat);
    if (!view) return;
    state.resultShown = true;
    const result = view.result;
    // 联机的累计总分由服务器给出，不在本地累加
    if (result && !takeover && !state.serverDriven) for (let i = 0; i < SEAT_COUNT; i++) state.totals[i] += result.scores[i];
    const log = state.game.getLog();
    // 接管的对局：原记录被延续后的新记录取代
    if (takeover && params.originId) app.store.remove(params.originId);
    try {
      state.savedId = log ? app.store.save(log) : null;
    } catch {
      state.savedId = null;
    }
    render();
    showResult(view, log);
  }

  function resultBody(view, last) {
    const result = view.result;
    const name = (seat) => view.seats[seat].name;
    const body = h('div', { class: 'settle' });
    if (result && result.type === 'hu') {
      for (const winner of result.winners) {
        body.append(h('div', { class: 'winner' },
          h('div', { class: 'winner__head' },
            h('span', { class: 'winner__name', text: name(winner.seat) }),
            h('span', { class: 'winner__how', text: winner.selfDraw ? '自摸' : `点和 · ${name(winner.fromSeat)} 点炮` }),
            tileEl(winner.tileId, { size: 'm' }),
            h('span', { class: 'winner__fan', text: `${winner.fan} 番` }),
            winner.flowerFan ? h('span', { class: 'winner__flower', text: `花牌 ${winner.flowerFan} 分` }) : null),
          fanRows(winner.fans),
          winner.decomposition ? renderDecomposition(winner.decomposition) : null));
      }
    } else {
      body.append(h('div', { text: '牌墙摸空，无人和牌，本局不计分。' }));
    }
    if (result && result.payments.length) {
      body.append(h('div', { class: 'result__label', text: '支付明细' }));
      body.append(h('div', { class: 'pay' }, result.payments.map((payment) => h('div', { class: 'pay__row' },
        h('span', { text: name(payment.from) }),
        h('span', { class: 'pay__arrow', text: '→' }),
        h('span', { text: name(payment.to) }),
        h('span', { class: 'pay__amt', text: `${payment.amount} 分` })))));
    }
    if (result) {
      body.append(h('div', { class: 'result__label', text: '本局得分' }));
      body.append(scoreTable(view.seats.map((seat) => ({ name: seat.name, value: result.scores[seat.seat] })), false));
    }
    if (!takeover && state.totalHands > 1) {
      body.append(h('div', { class: 'result__label', text: last ? '总成绩' : '累计总分' }));
      body.append(scoreTable(view.seats.map((seat) => ({ name: seat.name, value: state.totals[seat.seat] })), last));
    }
    return body;
  }

  // 联机结算：下一局由房主开，其余玩家等房主；复盘记录用服务器下发的 log
  function showLanResult(view, log) {
    const room = state.game.getRoom ? state.game.getRoom() : null;
    const you = state.game.getYou ? state.game.getYou() : null;
    const isHost = !!(room && you && room.hostId === you.playerId);
    const more = !!(room && room.handIndex + 1 < room.hands);
    const actions = [];
    if (isHost && more) {
      actions.push({
        label: `下一局（第 ${room.handIndex + 2}/${room.hands} 局）`,
        kind: 'primary',
        // 返回 false：弹窗留着，等服务器推来新一局再由 onServerUpdate 关掉；请求失败时可以再点
        onClick: () => { if (params.onNext) params.onNext(); return false; }
      });
    }
    if (log) actions.push({ label: '复盘本局', onClick: () => app.navigate('replay-player', { log, id: state.savedId }) });
    actions.push({ label: '回到大厅', onClick: () => { if (params.onBack) params.onBack(); } });
    actions.push({ label: '离开房间', onClick: () => { if (params.onLeave) params.onLeave(); } });
    const body = resultBody(view, !more);
    if (!isHost) body.append(h('div', { class: 'note', text: more ? '等待房主开始下一局。' : '本场对局已结束。' }));
    if (state.dialog) state.dialog.close();
    state.dialog = openDialog(root, {
      title: view.result && view.result.type === 'hu' ? '和牌结算' : '流局',
      wide: true,
      body,
      actions,
      onClose: () => { state.dialog = null; advance(); }
    });
  }

  function showResult(view, log) {
    if (state.serverDriven) { showLanResult(view, log); return; }
    const more = !takeover && state.handIndex + 1 < state.totalHands;
    const actions = [];
    if (!takeover) {
      actions.push({
        label: more ? `下一局（第 ${state.handIndex + 2}/${state.totalHands} 局）` : '再来一局',
        kind: 'primary',
        onClick: () => { if (more) nextHand(); else startMatch(); }
      });
    }
    actions.push({ label: '复盘本局', onClick: () => app.navigate('replay-player', { log, id: state.savedId }) });
    actions.push({ label: '返回主菜单', onClick: () => app.navigate('menu') });
    if (state.dialog) state.dialog.close();
    state.dialog = openDialog(root, {
      title: view.result && view.result.type === 'hu' ? '和牌结算' : '流局',
      wide: true,
      body: resultBody(view, !more),
      actions,
      onClose: () => { state.dialog = null; advance(); }
    });
  }

  function startHand() {
    state.resultShown = false;
    state.savedId = null;
    state.handOrder = [];
    state.selectedId = null;
    state.drawnId = null;
    state.chiOptions = null;
    clearHint();
    state.game = createGame({
      seed: Math.floor(Math.random() * 0x100000000) >>> 0,
      dealer: state.dealer,
      roundWind: 0,
      minFan: settings.minFan,
      // 私货番开关：设置页给出，联机与接管复盘不走这条路径（联机房间固定不启用）
      enableBlessings: settings.enableBlessings === true,
      seats: settings.names.map((name, i) => ({ name, isHuman: i === 0 }))
    });
    render();
    advance();
  }

  function startMatch() {
    state.handIndex = 0;
    state.totals = [0, 0, 0, 0];
    state.dealer = 0;
    startHand();
  }

  function nextHand() {
    // 庄家胡牌则连庄，否则下家接庄
    const result = state.game.getView(humanSeat).result;
    const dealerWon = result && result.type === 'hu' && result.winners.some((winner) => winner.seat === state.dealer);
    state.dealer = dealerWon ? state.dealer : (state.dealer + 1) % SEAT_COUNT;
    state.handIndex += 1;
    startHand();
  }

  function askLeave() {
    menuPanel.hidden = true;
    const leave = lan
      ? () => { if (params.onLeave) params.onLeave(); }
      : () => app.navigate('menu');
    if (state.game.phase === PHASES.ENDED) { leave(); return; }
    pause();
    state.dialog = openDialog(root, {
      title: lan ? '离开房间' : '返回主菜单',
      dismissable: true,
      body: h('div', {
        text: lan
          ? '离开后座位由电脑接管，本局由服务器继续打完。'
          : '本局尚未结束，返回主菜单后本局进度不会保留。'
      }),
      actions: [{ label: '继续对局' }, { label: lan ? '离开房间' : '返回主菜单', kind: 'primary', onClick: leave }],
      onClose: () => { state.dialog = null; advance(); }
    });
  }

  function backToLobby() {
    menuPanel.hidden = true;
    if (params.onBack) params.onBack();
  }

  function askRestart() {
    menuPanel.hidden = true;
    pause();
    state.dialog = openDialog(root, {
      title: '重新开始本场',
      dismissable: true,
      body: h('div', { text: '将丢弃当前进度，从第 1 局重新开始本场。' }),
      actions: [{ label: '取消' }, { label: '重新开始', kind: 'primary', onClick: () => startMatch() }],
      onClose: () => { state.dialog = null; advance(); }
    });
  }

  if (lan) {
    // 联机：牌局由适配器持有，服务器每推一次状态就重绘一次
    state.game = params.adapter;
    state.offUpdate = state.game.onUpdate(onServerUpdate);
    render();
  } else if (takeover) {
    state.game = restoreGame(params.log, params.steps);
    render();
    advance();
  } else {
    startMatch();
  }

  return {
    destroy() {
      state.disposed = true;
      pause();
      if (state.offUpdate) state.offUpdate();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onDocClick);
      if (state.dialog) state.dialog.close();
    }
  };
}
