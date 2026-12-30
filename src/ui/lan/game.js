// 联机适配器：实现契约 §7.6 里与 Game 同构的接口。
// 服务器是唯一权威：这里只提交动作、接收按本座位过滤后的视图与服务器算好的合法动作，
// 绝不在本地推进牌局，也不在本地推导任何动作的合法性。
import { PHASES } from '../api.js';
import { lanApi, openStream, LanError } from './client.js';

const cloneAction = (action) => {
  const out = { type: action.type };
  if (action.tileId !== undefined) out.tileId = action.tileId;
  if (Array.isArray(action.tiles)) out.tiles = action.tiles.slice();
  if (action.mode !== undefined) out.mode = action.mode;
  return out;
};

// 服务器没给 actions（字段缺失或不是数组）时按「没有可选动作」处理，绝不回退到本地推导
const cloneActions = (list) => (Array.isArray(list) ? list.map(cloneAction) : []);

/**
 * 创建联机适配器。
 * @param {{ roomId: string, token: string, playerId?: string, seat?: number, name?: string }} options
 */
export function createLanGame({ roomId, token, playerId = '', seat = -1, name = '' }) {
  const updateListeners = new Set();
  const roomListeners = new Set();
  const errorListeners = new Set();
  const statusListeners = new Set();
  let view = null;        // 最近一次从服务器收到的视图（已按本座位过滤）
  let actions = null;     // 服务器下发的本座位合法动作；还没收到过 state 帧时为 null
  let log = null;         // 一局结束时服务器下发的复盘记录
  let room = null;
  let connected = false;
  let stream = null;
  let you = { playerId, seat, name };

  const emit = (listeners, payload) => {
    for (const cb of Array.from(listeners)) {
      try {
        cb(payload);
      } catch (error) {
        console.error(error);
      }
    }
  };

  function setRoom(next) {
    if (!next) return;
    room = next;
    const me = (room.players || []).find((player) => player.playerId === you.playerId);
    if (me) you = { ...you, seat: me.seat, name: me.name };
    emit(roomListeners, room);
  }

  // state 帧与 action 响应共用：视图、合法动作、复盘记录一律以服务器给的为准
  function applyState(nextView, nextActions, nextLog) {
    if (nextView) view = nextView;
    actions = cloneActions(nextActions);
    if (nextLog) log = nextLog;
    emit(updateListeners);
  }

  function setConnected(on) {
    if (connected === on) return;
    connected = on;
    emit(statusListeners, { connected });
  }

  const game = {
    // —— 契约 §7.6：与 Game 同构的接口 ——
    isServerDriven: true,

    get phase() {
      return view ? view.phase : null;
    },

    get turnSeat() {
      return view ? view.turnSeat : -1;
    },

    getPendingSeats() {
      if (!view || view.phase !== PHASES.CLAIM) return [];
      return view.pending.map((item) => item.seat).sort((a, b) => a - b);
    },

    // 直接返回服务器 state 帧 / action 响应里的 actions；其他座位返回 []，不做任何本地推导
    getLegalActions(seat) {
      if (!actions || seat !== you.seat) return [];
      return actions.map(cloneAction);
    },

    // 提交给服务器；座位由服务器按 token 判定，这里传的 seat 只用于本地校验与日志
    async act(seat, action) {
      const data = await lanApi.act(roomId, token, action);
      const events = data && Array.isArray(data.events) ? data.events : [];
      applyState(data && data.view, data && data.actions, data && data.log);
      return events;
    },

    // 最近一次从服务器收到的视图；服务器已按本座位过滤，seat 参数只为与 Game 保持同构
    getView(seat) {
      return view;
    },

    // 复盘记录：服务器只在一局结束时下发，此前为 null
    getLog() {
      return log;
    },

    onUpdate(cb) {
      updateListeners.add(cb);
      return () => updateListeners.delete(cb);
    },

    // —— 以下是联机专用，Game 没有 ——
    getRoom() {
      return room;
    },

    getYou() {
      return { ...you };
    },

    isConnected() {
      return connected;
    },

    onRoom(cb) {
      roomListeners.add(cb);
      return () => roomListeners.delete(cb);
    },

    onError(cb) {
      errorListeners.add(cb);
      return () => errorListeners.delete(cb);
    },

    onStatus(cb) {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },

    connect() {
      if (stream) return;
      stream = openStream(roomId, token, {
        onOpen: () => setConnected(true),
        onHello: (data) => {
          if (data.you) you = { ...you, ...data.you };
          setRoom(data.room);
          emit(updateListeners);
        },
        onRoom: (data) => {
          setRoom(data.room);
          emit(updateListeners);
        },
        onState: (data) => applyState(data.view, data.actions, data.log || null),
        onServerError: (data) => emit(errorListeners, new LanError(data && data.code, data && data.message)),
        onDisconnect: () => setConnected(false)
      });
    },

    close() {
      if (stream) {
        stream.close();
        stream = null;
      }
      setConnected(false);
    },

    // 重新拉一次房间信息（刷新页面或重连后用）
    async refreshRoom() {
      const data = await lanApi.getRoom(roomId, token);
      setRoom(data && data.room);
      return room;
    }
  };

  return game;
}
