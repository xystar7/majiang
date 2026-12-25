// shared/contract.js
// 国标麻将小游戏 —— 前后端唯一接口契约。
// 维护权归主 Agent：src/ui 与 src/core 只读本文件，不得修改；
// 发现缺项或与需求冲突时停手上报，由主 Agent 修订后重新派发。
// 运行环境：浏览器与 Node 均可直接 import。原生 ES Module，无打包、无第三方依赖；
// 所有 import 必须写相对路径并带 .js 扩展名。
// 规则细节见 docs/rules-fans.md。

/* ═══════════ 0. 目录与归属 ═══════════
 *  前端（frontend-writer）：index.html、styles/**、src/ui/**
 *  后端（backend-writer） ：src/core/**、server.mjs、package.json、tests/**（tests/acceptance/** 除外）
 *  主 Agent              ：shared/**、docs/**、tests/acceptance/**
 */

/* ═══════════ 1. 常量与牌 ═══════════ */

export const CONTRACT_VERSION = 1;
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
 *   isRobbingKong?: boolean     // 抢杠和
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
 * FAN_CATALOG -> [{ name: string, value: number, description: string }]   // 全部 82 条番种（含花牌），按番数升序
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
