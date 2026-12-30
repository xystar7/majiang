// 联机大厅：局域网访问地址、创建 / 加入房间、房间列表、房间内准备与开局。
import { h, segmented } from '../components/dom.js';
import { LAN_STATUS, lanErrorMessage } from '../api.js';
import {
  lanApi, openStream, loadSession, saveSession, clearSession, normalizeRoomId, toLanError
} from '../lan/client.js';

const NAME_KEY = 'mj-lan-name';
const STATUS_TEXT = { waiting: '等待中', playing: '对局中', ended: '本局结束' };
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function readName() {
  try {
    return sessionStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

function writeName(name) {
  try {
    sessionStorage.setItem(NAME_KEY, name);
  } catch {
    // 忽略：存不了只是下次要重新填
  }
}

export function mountLanHome(root, params, app) {
  const state = {
    disposed: false,
    session: loadSession(),
    room: null,
    prevStatus: null,
    stream: null,
    info: null,
    rooms: [],
    minFan: 8,
    hands: 1,
    toastTimer: 0
  };

  const toast = h('div', { class: 'lan-toast', hidden: true });
  const infoText = h('div', { class: 'topbar__info', text: '正在读取服务器信息…' });
  // 标题由 renderAddr 自己画：读不到服务器信息时换成「联机需要本地服务器」的说明，不留空标题
  const addrBox = h('div', { class: 'lan-addrs' },
    h('h2', { class: 'panel__title', text: '局域网访问地址' }),
    h('div', { class: 'note', text: '正在读取服务器信息…' }));
  const listBox = h('div', { class: 'lan-list' });
  const roomBox = h('div', { class: 'lan-roombox' });

  const nameInput = h('input', {
    class: 'input', type: 'text', maxlength: '12', value: readName(),
    placeholder: '你的昵称', 'aria-label': '昵称'
  });
  const roomIdInput = h('input', {
    class: 'input input--room', type: 'text', maxlength: '6',
    placeholder: '6 位房间号', 'aria-label': '房间号'
  });
  const fanBox = h('div');
  const handBox = h('div');

  function showMessage(text) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
  }

  function drawChoices() {
    fanBox.replaceChildren(segmented([
      { value: 8, label: '8 番（标准）' },
      { value: 0, label: '0 番（练习）' }
    ], state.minFan, (value) => { state.minFan = value; drawChoices(); }, 'lanMinFan'));
    handBox.replaceChildren(segmented([
      { value: 1, label: '1 局' },
      { value: 4, label: '4 局（一圈）' }
    ], state.hands, (value) => { state.hands = value; drawChoices(); }, 'lanHands'));
  }

  // —— 局域网地址 ——
  function renderAddr() {
    const info = state.info;
    if (!info) {
      // 读不到服务器信息：多半是直接双击打开了 HTML（单文件版没有服务器），给一段常驻说明
      addrBox.replaceChildren(
        h('h2', { class: 'panel__title', text: '联机需要本地服务器' }),
        h('div', { class: 'note', text: '联机要通过本地服务器访问，直接打开的网页连不上。' }),
        h('div', { class: 'note', text: '做法：在项目目录执行下面的命令（或者 npm start），' }),
        h('div', { class: 'lan-addr', text: 'node server.mjs' }),
        h('div', { class: 'note', text: '然后用浏览器打开：' }),
        h('div', { class: 'lan-addr', text: 'http://127.0.0.1:5173/' }),
        h('div', { class: 'note', text: '双击打开的单文件版没有服务器，不支持联机；单机对局、番数计算器与复盘照常可用。' }));
      return;
    }
    // 字段缺失时不当成有效地址，避免拼出 http://undefined 之类的脏内容
    const addresses = Array.isArray(info.addresses)
      ? info.addresses.filter((addr) => typeof addr === 'string' && addr)
      : [];
    const host = typeof info.host === 'string' && info.host ? info.host : '';
    const port = Number.isFinite(info.port) ? info.port : null;
    const list = addresses.map((addr) => h('div', { class: 'lan-addr', text: `http://${addr}` }));
    if (!list.length && host && port !== null) {
      list.push(h('div', { class: 'lan-addr', text: `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}` }));
    }
    const title = h('h2', { class: 'panel__title', text: '局域网访问地址' });
    if (!list.length) {
      addrBox.replaceChildren(title,
        h('div', { class: 'note', text: '服务器没有报告可用的局域网地址，请确认主机已联网，并让朋友用它给出的地址访问。' }));
      return;
    }
    addrBox.replaceChildren(title, ...list,
      h('div', { class: 'note', text: '把上面的地址发给局域网里的朋友，对方用浏览器打开就能加入。' }));
  }

  async function loadInfo() {
    try {
      const info = await lanApi.info();
      state.info = info && typeof info === 'object' ? info : null;
      if (state.info) {
        const { version, host, port } = state.info;
        infoText.textContent = `协议版本 ${version == null ? '—' : version} · 监听 ${host == null ? '—' : host}:${port == null ? '—' : port}`;
      } else {
        infoText.textContent = '读取服务器信息失败';
        showMessage('服务器没有返回可用的信息');
      }
    } catch (error) {
      state.info = null;
      infoText.textContent = '读取服务器信息失败';
      showMessage(toLanError(error).message);
    }
    renderAddr();
  }

  // —— 房间列表 ——
  function renderList() {
    if (!state.rooms.length) {
      listBox.replaceChildren(h('div', { class: 'note', text: '暂时没有房间。' }));
      return;
    }
    listBox.replaceChildren(...state.rooms.map((room) => {
      const humans = (room.players || []).length;
      const joinable = room.status === LAN_STATUS.WAITING && humans < 4;
      return h('div', { class: 'lan-item' },
        h('div', { class: 'lan-item__main' },
          h('div', { class: 'lan-item__title', text: `房间 ${room.roomId}` }),
          h('div', {
            class: 'lan-item__meta',
            text: `${STATUS_TEXT[room.status] || room.status} · 玩家 ${humans}/4 · 起和 ${room.minFan} 番 · 共 ${room.hands} 局`
          })),
        h('button', {
          class: 'btn btn--sm', type: 'button', text: '加入', disabled: !joinable,
          onclick: () => joinRoom(room.roomId)
        }));
    }));
  }

  async function refreshRooms() {
    try {
      const data = await lanApi.listRooms();
      state.rooms = (data && data.rooms) || [];
    } catch (error) {
      state.rooms = [];
      showMessage(toLanError(error).message);
    }
    renderList();
  }

  // —— 房间面板 ——
  function myPlayer() {
    if (!state.room || !state.session) return null;
    return (state.room.players || []).find((player) => player.playerId === state.session.playerId) || null;
  }

  function seatSlot(seat) {
    const mine = !!(state.session && seat.playerId && seat.playerId === state.session.playerId);
    const host = !!(state.room && seat.playerId && seat.playerId === state.room.hostId);
    const kind = seat.kind;
    const stateText = kind === 'empty' ? '空位' : kind === 'ai' ? '电脑代打' : (seat.ready ? '已准备' : '未准备');
    return h('div', { class: `lan-seat${mine ? ' is-me' : ''}${kind === 'empty' ? ' is-empty' : ''}` },
      h('div', { class: 'lan-seat__name', text: seat.name || '空位' }),
      h('div', { class: 'lan-seat__meta' },
        h('span', { class: `lan-tag${kind === 'human' && seat.ready ? ' is-ready' : ''}`, text: stateText }),
        host ? h('span', { class: 'lan-tag is-host', text: '房主' }) : null,
        mine ? h('span', { class: 'lan-tag is-me', text: '你' }) : null));
  }

  function renderRoom() {
    const room = state.room;
    if (!room || !state.session) {
      roomBox.replaceChildren(h('div', { class: 'panel' },
        h('h2', { class: 'panel__title', text: '我的房间' }),
        h('div', { class: 'note', text: '还没有加入房间。创建或加入一个房间后，这里显示座位、准备状态与开局按钮。' })));
      return;
    }
    const me = myPlayer();
    const isHost = room.hostId === state.session.playerId;
    const humans = room.players || [];
    const allReady = humans.length > 0 && humans.every((player) => player.ready);
    const more = room.handIndex + 1 < room.hands;
    const foot = [];

    if (room.status === LAN_STATUS.WAITING) {
      if (me) {
        foot.push(h('button', {
          class: me.ready ? 'btn' : 'btn btn--primary', type: 'button',
          text: me.ready ? '取消准备' : '准备', onclick: toggleReady
        }));
      }
      if (isHost) {
        foot.push(h('button', {
          class: 'btn btn--primary', type: 'button', text: '开始对局', disabled: !allReady, onclick: startGame
        }));
        if (!allReady) foot.push(h('span', { class: 'lan-room__note', text: '还有玩家没有准备' }));
      } else {
        foot.push(h('span', { class: 'lan-room__note', text: '等待房主开始对局' }));
      }
    } else if (room.status === LAN_STATUS.PLAYING) {
      foot.push(h('button', {
        class: 'btn btn--primary', type: 'button', text: '进入对局',
        onclick: () => app.navigate('lan-game', { session: state.session })
      }));
    } else {
      if (isHost && more) {
        foot.push(h('button', {
          class: 'btn btn--primary', type: 'button', text: `下一局（第 ${room.handIndex + 2}/${room.hands} 局）`,
          onclick: nextHand
        }));
      } else if (!isHost) {
        foot.push(h('span', { class: 'lan-room__note', text: more ? '等待房主开下一局' : '本场对局已结束' }));
      } else {
        foot.push(h('span', { class: 'lan-room__note', text: '本场对局已结束' }));
      }
      foot.push(h('button', {
        class: 'btn', type: 'button', text: '查看牌局',
        onclick: () => app.navigate('lan-game', { session: state.session })
      }));
    }
    foot.push(h('button', { class: 'btn btn--danger', type: 'button', text: '离开房间', onclick: leaveRoom }));

    roomBox.replaceChildren(h('div', { class: 'panel lan-room' },
      h('h2', { class: 'panel__title', text: `房间 ${room.roomId}` }),
      h('div', {
        class: 'lan-room__meta',
        text: `${STATUS_TEXT[room.status] || room.status} · 起和 ${room.minFan} 番 · 共 ${room.hands} 局 · 已完成 ${room.handIndex} 局`
      }),
      h('div', { class: 'lan-seats' }, (room.seats || []).map(seatSlot)),
      h('div', {
        class: 'lan-room__totals',
        text: `累计　${(room.seats || []).map((seat) => `${seat.name} ${signed((room.totals || [])[seat.seat] || 0)}`).join('　')}`
      }),
      h('div', { class: 'lan-room__foot' }, foot)));
  }

  function applyRoom(room) {
    if (!room) return;
    const prev = state.prevStatus;
    state.room = room;
    state.prevStatus = room.status;
    renderRoom();
    // 房主开了局：自动进入对局（刷新页面回到大厅时不自动跳，留在大厅点「进入对局」）
    if (prev && prev !== LAN_STATUS.PLAYING && room.status === LAN_STATUS.PLAYING) {
      app.navigate('lan-game', { session: state.session });
    }
  }

  function closeStream() {
    if (state.stream) {
      state.stream.close();
      state.stream = null;
    }
  }

  function connect() {
    closeStream();
    if (!state.session) return;
    state.stream = openStream(state.session.roomId, state.session.token, {
      onHello: (data) => {
        if (data.you && state.session) {
          state.session = {
            ...state.session,
            playerId: data.you.playerId || state.session.playerId,
            seat: data.you.seat,
            name: data.you.name || state.session.name
          };
          saveSession(state.session);
        }
        applyRoom(data.room);
      },
      onRoom: (data) => applyRoom(data.room),
      onServerError: (data) => showMessage(lanErrorMessage(data && data.code))
    });
  }

  function currentName() {
    const name = nameInput.value.trim();
    writeName(name);
    return name;
  }

  function enterRoom(data, name) {
    const room = data.room;
    const me = (room.players || []).find((player) => player.playerId === data.playerId);
    state.session = {
      roomId: data.roomId,
      playerId: data.playerId,
      token: data.token,
      seat: me ? me.seat : -1,
      name
    };
    saveSession(state.session);
    state.prevStatus = null;
    applyRoom(room);
    connect();
  }

  async function createRoom() {
    const name = currentName();
    try {
      const data = await lanApi.createRoom({ name, minFan: state.minFan, hands: state.hands });
      enterRoom(data, name);
      refreshRooms();
    } catch (error) {
      showMessage(toLanError(error).message);
    }
  }

  async function joinRoom(roomId) {
    const id = normalizeRoomId(roomId);
    if (!id) {
      showMessage('请先填写 6 位房间号');
      return;
    }
    const name = currentName();
    try {
      const data = await lanApi.joinRoom(id, { name });
      enterRoom(data, name);
      refreshRooms();
    } catch (error) {
      showMessage(toLanError(error).message);
    }
  }

  async function toggleReady() {
    const me = myPlayer();
    if (!me) return;
    try {
      const data = await lanApi.setReady(state.session.roomId, state.session.token, !me.ready);
      applyRoom(data.room);
    } catch (error) {
      showMessage(toLanError(error).message);
    }
  }

  async function startGame() {
    try {
      const data = await lanApi.startRoom(state.session.roomId, state.session.token);
      applyRoom(data.room);
    } catch (error) {
      showMessage(toLanError(error).message);
    }
  }

  async function nextHand() {
    try {
      const data = await lanApi.nextHand(state.session.roomId, state.session.token);
      applyRoom(data.room);
    } catch (error) {
      showMessage(toLanError(error).message);
    }
  }

  async function leaveRoom() {
    const current = state.session;
    closeStream();
    clearSession();
    state.session = null;
    state.room = null;
    state.prevStatus = null;
    renderRoom();
    if (!current) return;
    try {
      await lanApi.leaveRoom(current.roomId, current.token);
    } catch {
      // 房间可能已经解散，忽略
    }
    refreshRooms();
  }

  // 刷新页面后凭 sessionStorage 里的 token 回到原房间
  async function restore() {
    const current = state.session;
    if (!current) return;
    try {
      const data = await lanApi.getRoom(current.roomId, current.token);
      if (state.disposed) return;
      state.prevStatus = data.room.status;   // 不因为刷新前的状态自动跳进对局
      applyRoom(data.room);
      connect();
    } catch (error) {
      const err = toLanError(error);
      if (err.code === 'bad_token' || err.code === 'room_not_found') {
        clearSession();
        state.session = null;
        state.room = null;
      }
      showMessage(err.message);
      renderRoom();
    }
  }

  root.append(h('div', { class: 'page page--lan' },
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar__title', text: '局域网联机' }),
      infoText,
      h('div', { class: 'topbar__spacer' }),
      h('button', { class: 'btn btn--sm', type: 'button', text: '返回主菜单', onclick: () => app.navigate('menu') })),
    h('div', { class: 'lan' },
      h('div', { class: 'lan__col' },
        h('div', { class: 'panel' }, addrBox),
        h('div', { class: 'panel' },
          h('h2', { class: 'panel__title', text: '创建或加入房间' }),
          h('div', { class: 'form-row' }, h('div', { class: 'form-row__label', text: '昵称' }), nameInput),
          h('div', { class: 'form-row' }, h('div', { class: 'form-row__label', text: '起和番' }), fanBox),
          h('div', { class: 'form-row' }, h('div', { class: 'form-row__label', text: '局数' }), handBox),
          h('div', { class: 'panel__foot' },
            h('button', { class: 'btn btn--primary', type: 'button', text: '创建房间', onclick: createRoom })),
          h('div', { class: 'form-row lan-join' },
            h('div', { class: 'form-row__label', text: '房间号' }),
            h('div', { class: 'form-row__field' }, roomIdInput,
              h('button', { class: 'btn', type: 'button', text: '加入房间', onclick: () => joinRoom(roomIdInput.value) })))),
        roomBox),
      h('div', { class: 'lan__col' },
        h('div', { class: 'panel lan-rooms' },
          h('div', { class: 'lan-rooms__head' },
            h('h2', { class: 'panel__title', text: '房间列表' }),
            h('button', { class: 'btn btn--sm', type: 'button', text: '刷新', onclick: refreshRooms })),
          listBox)))), toast);

  drawChoices();
  renderList();
  renderRoom();
  loadInfo();
  refreshRooms();
  restore();

  return {
    destroy() {
      state.disposed = true;
      clearTimeout(state.toastTimer);
      closeStream();
    }
  };
}
