// shared/contract.js
// 国标麻将小游戏 —— 前后端唯一接口契约。
// 维护权归主 Agent：src/ui 与 src/core 只读本文件，不得修改；
// 发现缺项或与需求冲突时停手上报，由主 Agent 修订后重新派发。
// 运行环境：浏览器与 Node 均可直接 import。原生 ES Module，无打包、无第三方依赖；
// 所有 import 必须写相对路径并带 .js 扩展名。
// 规则细节见 docs/rules-fans.md。

/* ═══════════ 0. 目录与归属 ═══════════
 *  前端（frontend-writer）：index.html、styles/**、src/ui/**
 *  后端（backend-writer） ：server.mjs、server/**、src/core/**、package.json、tests/**（tests/acceptance/** 除外）
 *  主 Agent              ：shared/**、docs/**、tools/**、tests/acceptance/**
 */

/* ═══════════ 1. 常量与牌 ═══════════ */

export const CONTRACT_VERSION = 2;
export const SEAT_COUNT = 4;
export const TOTAL_TILES = 144;
export const HAND_SIZE = 13;
export const BASE_SCORE = 8;        // 底分：自摸三家各付 8+F；点和点炮者付 8+F、其余两家各付 8
export const DEFAULT_MIN_FAN = 8;   // 起和番

export const SUITS = Object.freeze(['m', 'p', 's', 'z', 'f']);
export const WINDS = Object.freeze(['东', '南', '西', '北']);

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_NAME = { m: '万', p: '筒', s: '条' };
const HONOR_NAME = ['东风', '南风', '西风', '北风', '红中', '发财', '白板'];
const FLOWER_NAME = ['春', '夏', '秋', '冬', '梅', '兰', '竹', '菊'];
// 推不倒可用的牌：筒 1234589、条 245689、白板
const REVERSIBLE = new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p8', 'p9', 's2', 's4', 's5', 's6', 's8', 's9', 'z7']);

function buildKinds() {
  const kinds = [];
  for (const suit of ['m', 'p', 's']) for (let r = 1; r <= 9; r++) kinds.push(suit + r);
  for (let r = 1; r <= 7; r++) kinds.push('z' + r);
  for (let r = 1; r <= 8; r++) kinds.push('f' + r);
  return kinds;
}

function buildMeta() {
  const meta = {};
  for (const kind of buildKinds()) {
    const suit = kind[0];
    const rank = Number(kind.slice(1));
    let name;
    let copies = 4;
    let honor = false;
    let flower = false;
    let terminal = false;
    if (suit === 'z') {
      name = HONOR_NAME[rank - 1];
      honor = true;
      terminal = true;
    } else if (suit === 'f') {
      name = FLOWER_NAME[rank - 1];
      copies = 1;
      flower = true;
    } else {
      name = CN_NUM[rank - 1] + SUIT_NAME[suit];
      terminal = rank === 1 || rank === 9;
    }
    meta[kind] = Object.freeze({
      kind, suit, rank, name, copies, honor, flower, terminal,
      reversible: REVERSIBLE.has(kind)
    });
  }
  return meta;
}

/** 42 种牌，顺序固定：m1..m9（万）、p1..p9（筒）、s1..s9（条）、z1..z7（东南西北中发白）、f1..f8（春夏秋冬梅兰竹菊） */
export const KINDS = Object.freeze(buildKinds());

/** 每种牌的元数据：{ kind, suit, rank, name, copies, honor, flower, terminal, reversible } */
export const KIND_META = Object.freeze(buildMeta());

/**
 * 牌 id：0..143 的整数，全局唯一标识一张实体牌。
 * 序数牌与字牌 id = 花色下标（万 0、筒 1、条 2、字 3）× 36 + (rank − 1) × 4 + copy（0..3）；
 * 花牌 id = 136 + (rank − 1)（136..143）。
 * id 的数值顺序就是理牌顺序（万 < 筒 < 条 < 字 < 花，同种牌相邻）。
 */
export function kindOfId(id) {
  if (id >= 136) return 'f' + (id - 136 + 1);
  return SUITS[Math.floor(id / 36)] + (Math.floor((id % 36) / 4) + 1);
}

export function idOfKind(kind, copy = 0) {
  const suit = kind[0];
  const rank = Number(kind.slice(1));
  if (suit === 'f') return 136 + rank - 1;
  return SUITS.indexOf(suit) * 36 + (rank - 1) * 4 + copy;
}

export function isFlowerId(id) {
  return id >= 136;
}

/* ═══════════ 2. 对局状态、动作、事件 ═══════════ */

export const PHASES = Object.freeze({ TURN: 'turn', CLAIM: 'claim', ENDED: 'ended' });

export const ACTIONS = Object.freeze({
  DISCARD: 'discard', CHI: 'chi', PENG: 'peng', GANG: 'gang', HU: 'hu', PASS: 'pass'
});

export const GANG_MODES = Object.freeze({ MING: 'ming', AN: 'an', BU: 'bu' });

/**
 * Action —— 玩家或 AI 提交给引擎的动作：
 *  { type: 'discard', tileId }                 打出手牌中的一张
 *  { type: 'chi',  tileId, tiles: [id, id] }   吃入弃牌 tileId；tiles 是手牌中配成顺子的两张
 *  { type: 'peng', tileId }                    碰入弃牌 tileId
 *  { type: 'gang', tileId, mode }              mode: 'ming' 直杠（杠他人弃牌）/ 'an' 暗杠 / 'bu' 补杠（加杠）
 *  { type: 'hu',   tileId }                    和牌；tileId 为和牌张（自摸为刚摸的牌，点和为该弃牌）
 *  { type: 'pass' }                            放弃本次响应（仅 claim 阶段）
 * 同一手牌内，tileId 可用同种牌的任意一张 id 提交，引擎按牌种校验。
 */

/**
 * Meld = {
 *   type: 'chi' | 'peng' | 'gang',
 *   mode: 'chi'（吃）| 'peng'（碰）| 'ming'（明杠）| 'an'（暗杠）| 'bu'（补杠）,
 *   tiles: number[],      // 3 或 4 个 id，已按理牌顺序排好
 *   fromSeat: number,     // 牌的来源座位；自己摸牌形成的为 -1
 *   claimedId: number     // 吃碰杠进来的那张牌 id；没有则为 -1
 * }
 */

export const EVENTS = Object.freeze({
  GAME_START: 'game_start', DEAL: 'deal', DRAW: 'draw', FLOWER: 'flower', DISCARD: 'discard',
  CLAIM_OPEN: 'claim_open', CHI: 'chi', PENG: 'peng', GANG: 'gang', HU: 'hu', PASS: 'pass',
  DRAW_GAME: 'draw_game', HAND_END: 'hand_end'
});

/**
 * Event = { type: string, ...payload }，按发生顺序给出：
 *  game_start  { options, dealer, roundWind, seatWinds: number[4] }
 *  deal        { hands: number[][] }                     四家起手牌 id（下标为座位号）
 *  draw        { seat, tileId, source: 'wall' | 'flower' | 'kong', wallRemaining }
 *  flower      { seat, tileId, replacementId }           亮出一张花牌并补张
 *  discard     { seat, tileId, wallRemaining }
 *  claim_open  { fromSeat, tileId, kind: 'discard' | 'rob', eligible: number[] }
 *  chi         { seat, fromSeat, tileId, meld }
 *  peng        { seat, fromSeat, tileId, meld }
 *  gang        { seat, fromSeat, tileId, mode, meld }    fromSeat 为 -1 表示暗杠或补杠
 *  hu          { seat, fromSeat, tileId, selfDraw }      一炮多响时每位和牌者一条
 *  pass        { seat }
 *  draw_game   { reason: 'wall_empty' }
 *  hand_end    { result }
 */

/**
 * Result = {
 *   type: 'hu' | 'draw',
 *   winners: Winner[],                                   // draw 时为空数组
 *   payments: [{ from, to, amount }],                    // 全部支付明细：底分、番数、花牌
 *   scores: [number, number, number, number]             // 本局各座位净得分，四项之和为 0
 * }
 * Winner = {
 *   seat: number, fromSeat: number,                      // 点炮者；自摸为 -1
 *   tileId: number, selfDraw: boolean,
 *   fan: number,                                         // 有效番数合计，不含花牌
 *   flowerFan: number,                                   // 花牌张数
 *   fans: FanHit[],
 *   decomposition: Decomposition,
 *   payments: [{ from, to, amount }]
 * }
 */

/* ═══════════ 3. 引擎（src/core/engine.js） ═══════════ */

/**
 * GameOptions = {
 *   seed: number,                                       // uint32，决定洗牌结果
 *   dealer: number,                                     // 本局庄家 0..3
 *   roundWind: number,                                  // 圈风 0..3（0 东）
 *   minFan: number,                                     // 起和番，标准为 8
 *   enableBlessings?: boolean,                          // 私货番开关：是否计天和/地和/人和（各 8 番），默认 false
 *   seats: [{ name: string, isHuman: boolean }]         // 4 项，下标为座位号
 * }
 *
 * createGame(options) -> Game
 *   同步完成洗牌、发牌（庄 14 张、闲 13 张）与起手补花，发出 game_start / deal / flower / draw 事件，
 *   停在第一个需要决策的位置。所有方法同步、纯逻辑，不依赖 DOM 与定时器。
 *
 * Game：
 *   game.options                GameOptions
 *   game.phase                  'turn' | 'claim' | 'ended'
 *   game.turnSeat               turn：待行动座位；claim：弃牌者（或被抢杠者）；ended：-1
 *   game.getPendingSeats()      -> number[]    claim 阶段尚未响应的座位（升序）
 *   game.getLegalActions(seat)  -> Action[]    该座位此刻可提交的动作；没有则为 []
 *                                 · turn ：每种可打出的牌一条 discard（取该种第一张的 id 作代表）、
 *                                          可选的 gang（an / bu）、可和时的 hu；没有 pass。
 *                                 · claim：hu、gang(ming)、peng、chi（每种吃法一条，tiles 已填好）、pass。
 *                                 · ended：[]
 *                                 引擎只在有效番数 ≥ minFan 时给出 hu。
 *   game.act(seat, action)      -> Event[]     校验并执行，返回本次产生的事件；非法动作抛 Error。
 *                                 · turn ：discard → 进入 claim 或由下家摸牌；gang → 补张后仍是 turn；
 *                                          hu → 结算并 ended。
 *                                 · claim：登记该座位的响应；到齐后按优先级结算
 *                                          （hu > gang/peng > chi，同级取逆时针离弃牌者最近者，多家 hu 全部和牌）。
 *   game.getView(seat)          -> View        seat = -1 表示全明（复盘用）。不包含牌墙顺序与他人暗牌。
 *   game.getEvents()            -> Event[]     开局至今的全部事件
 *   game.getLog()               -> ReplayLog   可存档的完整对局记录
 *
 * View = {
 *   phase: 'turn' | 'claim' | 'ended',
 *   turnSeat: number,
 *   dealer: number, roundWind: number, minFan: number,
 *   wallRemaining: number,                              // 牌墙剩余张数
 *   step: number,                                       // 已执行的动作条数
 *   seats: SeatView[4],                                 // 下标即座位号
 *   lastDiscard: { seat, tileId } | null,               // 最近一张仍在河里的弃牌
 *   pending: [{ seat, actions: Action[] }],             // claim 阶段尚未响应的座位及其可选动作
 *   result: Result | null
 * }
 * SeatView = {
 *   seat: number, name: string, isHuman: boolean,
 *   wind: number,                                       // 门风 0..3
 *   hand: number[] | null,                              // 手牌 id（升序）；仅本人或全明时给出，否则为 null
 *   handCount: number,
 *   melds: Meld[],                                      // 副露，按形成顺序
 *   discards: number[],                                 // 弃牌河，按打出顺序（被吃碰杠走的牌留在原位）
 *   flowers: number[],                                  // 花牌，按亮出顺序
 *   score: number                                       // 本局净得分，未结算为 0
 * }
 */

/* ═══════════ 4. 复盘（src/core/replay.js） ═══════════ */

/**
 * ReplayLog = {
 *   version: 1,
 *   options: GameOptions,
 *   createdAt: string,                                  // ISO 时间
 *   actions: [{ seat: number, action: Action, t: number }],   // t 为距开局的毫秒数，引擎忽略
 *   result: Result | null
 * }
 *
 * restoreGame(log, steps) -> Game
 *   用 log.options 重新开局，依次执行 log.actions 的前 steps 条（默认全部），返回停在第 steps 步之后的 Game。
 *   复盘定位与"从此处接管对局"都用它：接管后直接对返回的 Game 调 act，getLog() 会延续原记录。
 *
 * createReplayStore(storage?) -> {
 *   list() -> [{ id, createdAt, title, summary }],      // 按 createdAt 倒序
 *   save(log) -> id,                                    // 最多保留最近 50 条
 *   load(id) -> ReplayLog | null,
 *   remove(id) -> void,
 *   serialize(log) -> string,
 *   parse(text) -> ReplayLog                            // 版本不符或内容损坏时抛 Error
 * }
 *   storage 需实现 getItem / setItem / removeItem；缺省用 globalThis.localStorage；
 *   不可用时退化为内存存储，不抛错。title 与 summary 由调用方给出或由 result 生成。
 */

/* ═══════════ 5. 番数计算（src/core/fan.js、src/core/shanten.js） ═══════════ */

/**
 * FanContext = {
 *   selfDraw: boolean,          // 自摸（补花成和也置 true）
 *   seatWind: number,           // 门风 0..3
 *   roundWind: number,          // 圈风 0..3
 *   isLastTile?: boolean,       // 和绝张
 *   isLastDiscard?: boolean,    // 海底捞月
 *   isLastDraw?: boolean,       // 妙手回春
 *   isKongBloom?: boolean,      // 杠上开花（开杠后的补张成和；补花成和不置此位）
 *   isRobbingKong?: boolean,    // 抢杠和
 *   blessing?: 'tian' | 'di' | 'ren' | null   // 私货番：天和/地和/人和；null＝不计（细则见 docs/rules-fans.md）
 * }
 *
 * calculateFan(input) -> FanResult
 *   input = { hand: number[], winTile: number, melds?: Meld[], flowers?: number[], context: FanContext }
 *     hand    手牌 id，不含副露与花牌。两种形式都接受：
 *             · 14 − 3k 张（k 为副露数）且 winTile 在 hand 中 —— 和牌张已在手牌里，自摸与点和通用；
 *             · 13 − 3k 张且 winTile 不在 hand 中 —— 点和，和牌张来自弃牌或被抢的杠牌。
 *     winTile 和牌张 id。点数相同时按牌种判断，和牌张相关的坎张、边张、单钓将都以它为准。
 *   FanResult = {
 *     valid: boolean,                                    // 是否构成合法和牌牌型
 *     reason: string,                                    // 不合法时的中文原因，可直接展示
 *     total: number,                                     // 有效番数合计，不含花牌，已按不计规则去重
 *     flowerFan: number,                                 // 花牌分，等于花牌张数
 *     fans: FanHit[],                                    // 按番数从高到低；重复命中的番种合并为一条
 *     decomposition: Decomposition | null,               // 总分最高的拆解
 *     alternatives: [{ total, fans, decomposition }]     // 其余合法拆解，按总分降序，最多 5 个
 *   }
 *   FanHit = { name: string, value: number, count: number, tiles: number[] }   // tiles 为构成该番的牌 id，可为空
 *   Decomposition = {
 *     form: 'standard' | 'seven-pairs' | 'thirteen-orphans' | 'lesser-honors-knitted' | 'greater-honors-knitted',
 *     sets: [{ type: 'chow' | 'pung' | 'kong' | 'pair' | 'knitted' | 'special', tiles: number[], concealed: boolean }]
 *       standard：四组面子（顺子 / 刻子 / 杠）加一对将；组合龙的九张牌合成一组 knitted；
 *       seven-pairs：七组 pair；thirteen-orphans、lesser-honors-knitted、greater-honors-knitted：一组 special（全部 14 张）。
 *   }
 *
 * FAN_CATALOG -> [{ name: string, value: number, description: string }]   // 全部 87 条番种（含花牌与天和/地和/人和增补番），按番数升序
 *
 * shanten(hand, melds?) -> number   // 向听数：-1 已成和牌型，0 听牌，n 还差 n 张；hand 不含花牌
 */

/* ═══════════ 6. 人机（src/core/ai.js） ═══════════ */

/**
 * chooseAction(view, actions, options?) -> { action: Action, reason: string }
 *   view    game.getView(seat) 的返回值，只含该座位可见的信息（自己的手牌、场上已公开的牌）
 *   actions game.getLegalActions(seat) 的返回值
 *   options.seat  决策者座位号。给出时人机只读 view.seats[seat] 的手牌，忽略其他座位的 hand 字段；
 *                 省略时按“唯一带手牌的座位”推断。
 *   返回的 action 必须是 actions 中的一条（牌 id 可换成同种牌的另一张）。
 *   纯函数：不修改入参，同样的输入必得同样的输出。
 *   reason 是一句简短中文，用于"提示"功能展示。
 */

/* ═══════════ 7. 局域网联机（LAN） ═══════════ */

/**
 * 7.1 总体结构
 *   服务器是唯一权威。房主在本机执行 `node server.mjs` 起服务，服务器持有完整牌局状态；
 *   浏览器只做两件事：提交动作、接收按自己座位过滤后的视图。
 *   · 传输：HTTP JSON（客户端→服务器）+ SSE（服务器→客户端），零第三方依赖。
 *   · 认证：每位玩家持有一个 token，创建/加入房间时下发；此后每个请求都要带 token。
 *   · 视角：服务器只把 game.getView(该玩家座位) 发给该玩家，他人暗牌永不外泄。
 *   · 人机：空座位由服务器调用 src/core/ai.js 代打，延迟 aiDelayMs 毫秒。
 *   · 断线：SSE 断开即标记 connected = false；人机座位由服务器接管继续打完本局。
 *
 * 7.2 常量
 */

export const LAN_PROTOCOL_VERSION = 1;
export const LAN_MAX_PLAYERS = 4;            // 房间最多 4 名真人
export const LAN_TOKEN_HEADER = 'x-lan-token';// 携带 token 的请求头（小写）
export const LAN_DEFAULT_AI_DELAY_MS = 1500;  // 服务器代打人机座位时的思考延迟
export const LAN_DEFAULT_MIN_FAN = 8;         // 起和番
export const LAN_DEFAULT_HANDS = 1;           // 房间总局数：1 或 4（一圈）

/** 房间状态：waiting 等人 / playing 开局中 / ended 本局已结束（可开下一局） */
export const LAN_STATUS = Object.freeze({ WAITING: 'waiting', PLAYING: 'playing', ENDED: 'ended' });

/** SSE 帧的事件名 */
export const LAN_EVENTS = Object.freeze({
  HELLO: 'hello',   // 连上后的第一帧：{ room, you }
  ROOM: 'room',     // 房间信息变化：{ room }
  STATE: 'state',   // 对局状态变化：{ view, events, log }
  ERROR: 'error'    // 服务端错误：{ code, message }
});

/** 错误码。响应体统一为 { error: { code, message } } */
export const LAN_ERRORS = Object.freeze({
  BAD_REQUEST: 'bad_request',
  NAME_REQUIRED: 'name_required',
  ROOM_NOT_FOUND: 'room_not_found',
  ROOM_FULL: 'room_full',
  ROOM_STARTED: 'room_started',
  BAD_TOKEN: 'bad_token',
  NOT_HOST: 'not_host',
  NOT_READY: 'not_ready',
  NOT_YOUR_TURN: 'not_your_turn',
  ILLEGAL_ACTION: 'illegal_action',
  INTERNAL: 'internal'
});

/** 错误码 → 对应 HTTP 状态码 */
export const LAN_ERROR_STATUS = Object.freeze({
  bad_request: 400, name_required: 400, illegal_action: 400,
  room_not_found: 404, bad_token: 401, not_host: 403,
  room_full: 409, room_started: 409, not_ready: 409, not_your_turn: 409,
  internal: 500
});

/** 错误码 → 中文提示（前端可直接展示） */
export const LAN_ERROR_MESSAGES = Object.freeze({
  bad_request: '请求格式不对',
  name_required: '请先填写昵称',
  room_not_found: '房间不存在或已解散',
  room_full: '房间已满',
  room_started: '对局已经开始，无法加入',
  bad_token: '身份凭证无效，请重新加入房间',
  not_host: '只有房主可以执行这个操作',
  not_ready: '还有玩家没有准备',
  not_your_turn: '还没轮到你行动',
  illegal_action: '这个动作不合法',
  internal: '服务器出错了'
});

/** 按错误码取中文提示；未知码返回通用文案 */
export function lanErrorMessage(code) {
  return LAN_ERROR_MESSAGES[code] || LAN_ERROR_MESSAGES.internal;
}

/** 路由表。roomId 为 6 位大写字母数字串 */
export const LAN_ROUTES = Object.freeze({
  INFO: '/api/lan/info',
  ROOMS: '/api/lan/rooms',
  ROOM: (roomId) => `/api/lan/rooms/${roomId}`,
  JOIN: (roomId) => `/api/lan/rooms/${roomId}/join`,
  READY: (roomId) => `/api/lan/rooms/${roomId}/ready`,
  START: (roomId) => `/api/lan/rooms/${roomId}/start`,
  NEXT: (roomId) => `/api/lan/rooms/${roomId}/next`,
  ACTION: (roomId) => `/api/lan/rooms/${roomId}/action`,
  LEAVE: (roomId) => `/api/lan/rooms/${roomId}/leave`,
  STREAM: (roomId) => `/api/lan/rooms/${roomId}/stream`
});

/**
 * 7.3 数据结构
 *
 * LanInfo = {                                     // GET /api/lan/info，无需 token
 *   version: number,                              // LAN_PROTOCOL_VERSION
 *   host: string,                                 // 服务器绑定地址，如 '0.0.0.0'
 *   port: number,
 *   addresses: string[]                           // 局域网可访问地址，如 ['192.168.1.10:5173']
 * }
 *
 * LanPlayer = {
 *   playerId: string,                             // 玩家唯一 id
 *   name: string,                                 // 昵称
 *   seat: number,                                 // 座位号 0..3
 *   ready: boolean,                               // 是否已准备
 *   connected: boolean,                           // 是否在线
 *   isAI: boolean                                 // true 表示服务器代打的空位
 * }
 *
 * LanSeat = {
 *   seat: number,                                 // 座位号 0..3
 *   kind: 'human' | 'ai' | 'empty',               // 座位类型
 *   name: string,                                 // 展示名（人机为 '电脑N'）
 *   playerId: string | null,                      // 真人玩家 id
 *   ready: boolean
 * }
 *
 * LanRoom = {
 *   roomId: string,                               // 6 位房间号
 *   hostId: string,                               // 房主的 playerId
 *   status: 'waiting' | 'playing' | 'ended',
 *   minFan: number,                               // 起和番
 *   hands: number,                                // 总局数 1 或 4
 *   aiDelayMs: number,                            // 服务器人机思考延迟
 *   dealer: number,                               // 当前庄家座位
 *   roundWind: number,                            // 圈风 0..3
 *   handIndex: number,                            // 已完成局数，从 0 开始
 *   totals: number[4],                            // 各座位累计净得分
 *   players: LanPlayer[],                         // 按座位号升序
 *   seats: LanSeat[4],                            // 4 个座位槽（含空位与人机）
 *   createdAt: number                             // 创建时间戳（毫秒）
 * }
 *
 * 7.4 HTTP 接口
 *   除 INFO 与 ROOM 创建、加入外，都要求请求头 x-lan-token: <token>。
 *   SSE 的 EventSource 不能带自定义头，STREAM 端点额外接受 ?token=<token> 查询参数。
 *   所有响应均为 application/json（STREAM 除外，为 text/event-stream）。
 *
 *   POST   /api/lan/info                          → 无
 *   GET    /api/lan/info                          → LanInfo
 *   GET    /api/lan/rooms                         → { rooms: LanRoom[] }   房间列表（只含公开信息）
 *   POST   /api/lan/rooms                         body { name, minFan?, hands?, aiDelayMs? }
 *                                                  → { roomId, playerId, token, room }
 *   POST   /api/lan/rooms/:roomId/join            body { name }
 *                                                  → { roomId, playerId, token, room }
 *   GET    /api/lan/rooms/:roomId                 → { room }
 *   POST   /api/lan/rooms/:roomId/ready           body { ready: boolean } → { room }
 *   POST   /api/lan/rooms/:roomId/start           → { room }   仅房主；所有真人已准备才可开始
 *   POST   /api/lan/rooms/:roomId/next            → { room }   仅房主；开下一局，庄家轮转
 *   POST   /api/lan/rooms/:roomId/action          body { action: Action } → { view, events, actions }
 *   POST   /api/lan/rooms/:roomId/leave           → { ok: true }
 *   GET    /api/lan/rooms/:roomId/stream          → SSE 流
 *
 *   action 请求体只带动作本身，座位由服务器按 token 判定，客户端说的座位不作数。
 *   引擎拒绝的动作 → 400 { error: { code: 'illegal_action', message } }。
 *   不是你的回合 → 409 { error: { code: 'not_your_turn' } }。
 *
 * 7.5 SSE 帧
 *   每帧格式：event: <LAN_EVENTS 中的名字>\ndata: <JSON>\n\n
 *   hello → { room, you }                 you = { playerId, seat, name }
 *   room  → { room }
 *   state → { view, events, log, actions } view 是本玩家视角的 View（§3）；
 *                                       events 是本次变化产生的事件数组；
 *                                       log 仅在一局结束时给出（ReplayLog，供存复盘）；
 *                                       actions 是该玩家此刻的合法动作数组（引擎 getLegalActions 的结果，
 *                                       没有则为 []）。客户端必须以此为准判断能否和/杠，不得本地推导。
 *   error → { code, message }
 *
 *   服务器每 15 秒发一行 `:keepalive` 注释保活。
 *
 *   事件过滤（必须遵守，防止泄露他人暗牌）：
 *   服务器不得直接下发 engine.getEvents() 的原文，必须按接收者过滤后下发。
 *   · deal      ：只发给本人，hands 只含自己的手牌；其他人不收到 deal。
 *   · draw      ：本人事件带 tileId；他人事件去掉 tileId（只留 seat、source、wallRemaining）。
 *   · flower    ：本人事件带 tileId 与 replacementId；他人事件去掉这两个字段。
 *   · game_start、discard、claim_open、chi、peng、gang、pass、hu、draw_game、hand_end：公开信息，原样下发。
 *   · 其余未知类型：不下发。
 *
 * 7.6 前端适配器（src/ui/lan/）必须提供与 Game 同构的接口
 *   phase, turnSeat,
 *   getPendingSeats() -> number[]
 *   getLegalActions(seat) -> Action[]  // 必须直接返回服务器 state 帧里的 actions（自己座位），
 *                                                其他座位返回 []；不得在客户端自行推导合法动作
 *   act(seat, action) -> Promise<Event[]>  // 提交给服务器，本地不推进牌局
 *   getView(seat) -> View                  // 最近一次从服务器收到的视图
 *   getLog() -> ReplayLog
 *   onUpdate(cb) -> () => void             // 服务器推送新状态时回调，返回取消订阅函数
 *   isServerDriven: boolean                // 恒为 true：人机由服务器代打
 *   联机模式下客户端不得自行推进牌局，不得本地推演他人动作。
 *
 * 7.7 新增文件（两端互不重叠）
 *   前端：src/ui/lan/client.js、src/ui/lan/game.js、src/ui/views/lan-home.js、
 *         src/ui/views/lan-game.js、styles/lan.css；并改 index.html、src/ui/main.js、src/ui/views/menu.js
 *   后端：server/lan/rooms.mjs、server/lan/api.mjs；并改 server.mjs
 *   主机默认监听 0.0.0.0，启动时把局域网访问地址打印到控制台；HOST / PORT 环境变量仍可覆盖。
 */
