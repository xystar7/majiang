// 联机对局：把服务器驱动的适配器交给对局桌面渲染，自己只管连接状态、房间信息与离开 / 下一局。
import { h } from '../components/dom.js';
import { lanApi, loadSession, saveSession, clearSession, toLanError } from '../lan/client.js';
import { createLanGame } from '../lan/game.js';
import { mountGame } from './game.js';

// 等 hello / room 帧确认自己座位的最长等待
const SEAT_WAIT_MS = 5000;

function roomText(room, you) {
  if (!room) return '';
  return `房间 ${room.roomId} · ${you.name || '玩家'}（${you.seat} 号座位）`;
}

export function mountLanGame(root, params, app) {
  const session = params.session || loadSession();
  const state = { disposed: false, adapter: null, table: null, toastTimer: 0, seatTimer: 0 };

  const toast = h('div', { class: 'lan-toast', hidden: true });
  const statusEl = h('span', { class: 'lan-status', text: '连接中…' });
  const roomEl = h('span', { class: 'lan-roomtag' });
  const shell = h('div', { class: 'view' });

  function showMessage(text) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
  }

  function showFatal(text) {
    root.replaceChildren(h('div', { class: 'lan-loading' },
      h('div', { class: 'panel' },
        h('h2', { class: 'panel__title', text: '无法进入房间' }),
        h('div', { class: 'note', text }),
        h('div', { class: 'panel__foot' },
          h('button', {
            class: 'btn btn--primary', type: 'button', text: '返回联机大厅',
            onclick: () => app.navigate('lan-home')
          })))));
  }

  function setStatus(connected) {
    statusEl.textContent = connected ? '已连接' : '连接中断，正在重连';
    statusEl.classList.toggle('is-off', !connected);
  }

  function backToLobby() {
    if (state.adapter) state.adapter.close();
    app.navigate('lan-home');
  }

  async function leaveRoom() {
    const current = session;
    if (state.adapter) state.adapter.close();
    clearSession();
    app.navigate('lan-home');
    if (!current) return;
    try {
      await lanApi.leaveRoom(current.roomId, current.token);
    } catch {
      // 房间可能已经解散，忽略
    }
  }

  async function nextHand() {
    try {
      await lanApi.nextHand(session.roomId, session.token);
    } catch (error) {
      showMessage(toLanError(error).message);
    }
  }

  async function start() {
    if (!session) {
      showFatal('没有房间信息，请先在联机大厅创建或加入房间。');
      return;
    }
    let room;
    try {
      const data = await lanApi.getRoom(session.roomId, session.token);
      room = data && data.room;
    } catch (error) {
      const err = toLanError(error);
      if (err.code === 'bad_token' || err.code === 'room_not_found') clearSession();
      showFatal(err.message);
      return;
    }
    if (state.disposed) return;

    const me = (room.players || []).find((player) => player.playerId === session.playerId);
    const adapter = createLanGame({
      roomId: session.roomId,
      token: session.token,
      playerId: session.playerId,
      seat: me ? me.seat : (Number.isInteger(session.seat) ? session.seat : -1),
      name: me ? me.name : (session.name || '')
    });
    state.adapter = adapter;
    adapter.onStatus(({ connected }) => setStatus(connected));
    adapter.onError((error) => showMessage(error.message));
    adapter.onRoom((next) => { roomEl.textContent = roomText(next, adapter.getYou()); });
    adapter.connect();

    // 座位还没确认（GET 房间里没有自己）时，等 hello / room 帧
    if (!Number.isInteger(adapter.getYou().seat) || adapter.getYou().seat < 0) {
      await new Promise((resolve) => {
        const off = adapter.onRoom(() => {
          const seat = adapter.getYou().seat;
          if (Number.isInteger(seat) && seat >= 0) {
            off();
            resolve();
          }
        });
        state.seatTimer = setTimeout(() => { off(); resolve(); }, SEAT_WAIT_MS);
      });
      clearTimeout(state.seatTimer);
    }
    if (state.disposed) {
      adapter.close();
      return;
    }

    const you = adapter.getYou();
    if (!Number.isInteger(you.seat) || you.seat < 0) {
      adapter.close();
      showFatal('没能确认自己的座位，请返回联机大厅重新加入房间。');
      return;
    }
    saveSession({ ...session, seat: you.seat, name: you.name || session.name });
    roomEl.textContent = roomText(adapter.getRoom() || room, you);

    root.replaceChildren(shell, toast);
    state.table = mountGame(shell, {
      mode: 'lan',
      adapter,
      seat: you.seat,
      totalHands: room.hands,
      topbar: [roomEl, statusEl],
      onLeave: leaveRoom,
      onBack: backToLobby,
      onNext: nextHand,
      onError: (error) => showMessage(toLanError(error).message)
    }, app);
    if (state.disposed) state.table.destroy();
  }

  root.append(h('div', { class: 'lan-loading' },
    h('div', { class: 'panel' },
      h('h2', { class: 'panel__title', text: '正在进入房间…' }),
      h('div', { class: 'note', text: '正在连接服务器并同步牌局。' }))), toast);

  start();

  return {
    destroy() {
      state.disposed = true;
      clearTimeout(state.toastTimer);
      clearTimeout(state.seatTimer);
      if (state.adapter) state.adapter.close();
      if (state.table) state.table.destroy();
    }
  };
}
