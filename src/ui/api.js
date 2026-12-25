// 前端唯一的后端出口：UI 文件只从这里取引擎、复盘、番数、人机与契约常量。
export { createGame } from '../core/engine.js';
export { restoreGame, createReplayStore } from '../core/replay.js';
export { calculateFan, FAN_CATALOG } from '../core/fan.js';
export { shanten } from '../core/shanten.js';
export { chooseAction } from '../core/ai.js';
export * from '../../shared/contract.js';
