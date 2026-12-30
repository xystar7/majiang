// 入口：舞台等比缩放、视图切换，以及共享的偏好与复盘存储。
import { createReplayStore } from './api.js';
import { h } from './components/dom.js';
import { mountMenu } from './views/menu.js';
import { mountSetup } from './views/setup.js';
import { mountGame } from './views/game.js';
import { mountCalculator } from './views/calculator.js';
import { mountReplayList } from './views/replay-list.js';
import { mountReplayPlayer } from './views/replay-player.js';
import { mountLanHome } from './views/lan-home.js';
import { mountLanGame } from './views/lan-game.js';

const STAGE_W = 1280;
const STAGE_H = 800;

const stage = document.getElementById('stage');

const VIEWS = {
  menu: mountMenu,
  setup: mountSetup,
  game: mountGame,
  calculator: mountCalculator,
  'replay-list': mountReplayList,
  'replay-player': mountReplayPlayer,
  'lan-home': mountLanHome,
  'lan-game': mountLanGame
};

let current = null;

const app = {
  prefs: { autoSort: true, enableBlessings: false },
  store: createReplayStore(),
  // 切换视图：先让旧视图拆掉定时器与监听，再挂新视图
  navigate(name, params = {}) {
    if (current) current.destroy();
    current = null;
    const container = h('div', { class: 'view' });
    stage.replaceChildren(container);
    current = VIEWS[name](container, params, app) || null;
  }
};

function fit() {
  const k = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stage.style.setProperty('--k', String(k));
}

window.addEventListener('resize', fit);
fit();
app.navigate('menu');
