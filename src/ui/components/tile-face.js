// 牌面 SVG：全部用代码画出的平面图形。
// 传统配色：萬红、筒蓝红相间、条绿、中红、發绿、白板蓝框；牌背墨绿配细线纹样。
// 画布固定 40×56，由 CSS 缩放；牌面底色由外层 CSS 提供。
const INK = '#2A2D2B';
const RED = '#C8372D';
const BLUE = '#1F5FA8';
const GREEN = '#2E7D5B';
const IVORY = '#FBF8F0';
const BACK_GREEN = '#27584A';

// 牌面文字优先用系统里的楷体，没有就退回宋体或默认衬线体
const FONT = ['Kaiti SC', 'STKaiti', 'KaiTi', '楷体', 'Noto Serif CJK SC', 'Source Han Serif SC', 'Songti SC', 'SimSun', 'serif'].join(',');

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR_CHAR = ['東', '南', '西', '北', '中', '發', '白'];
const FLOWER_CHAR = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

function svg(body) {
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 56' aria-hidden='true' focusable='false'>${body}</svg>`;
}

function text(x, y, size, fill, ch, weight) {
  const bold = weight ? ` font-weight='${weight}'` : '';
  return `<text x='${x}' y='${y}' text-anchor='middle' font-size='${size}' font-family='${FONT}'${bold} fill='${fill}'>${ch}</text>`;
}

// 万子：上为汉字数字（墨色），下为「萬」（红）
function wan(rank) {
  return svg(text(20, 24, 21, INK, CN_NUM[rank - 1]) + text(20, 49, 23, RED, '萬'));
}

// 筒子：圆点，蓝红相间
function dot(x, y, r, color) {
  return `<circle cx='${x}' cy='${y}' r='${r}' fill='${color}'/>` +
    `<circle cx='${x}' cy='${y}' r='${(r * 0.56).toFixed(2)}' fill='${IVORY}'/>` +
    `<circle cx='${x}' cy='${y}' r='${(r * 0.24).toFixed(2)}' fill='${color}'/>`;
}

// [x, y, 半径, 颜色]
const PIN = {
  1: [[20, 28, 13, RED]],
  2: [[20, 14, 8, BLUE], [20, 42, 8, RED]],
  3: [[10.5, 12, 6.2, BLUE], [20, 28, 6.2, RED], [29.5, 44, 6.2, BLUE]],
  4: [[12, 14, 6.6, BLUE], [28, 14, 6.6, BLUE], [12, 42, 6.6, RED], [28, 42, 6.6, RED]],
  5: [[11, 12, 5.6, BLUE], [29, 12, 5.6, BLUE], [20, 28, 5.6, RED], [11, 44, 5.6, BLUE], [29, 44, 5.6, BLUE]],
  6: [[12, 11, 5.4, BLUE], [28, 11, 5.4, BLUE], [12, 28, 5.4, RED], [28, 28, 5.4, RED], [12, 45, 5.4, RED], [28, 45, 5.4, RED]],
  7: [[9.5, 9, 4.4, BLUE], [20, 13, 4.4, BLUE], [30.5, 17, 4.4, BLUE], [12, 31, 5, RED], [28, 31, 5, RED], [12, 45, 5, RED], [28, 45, 5, RED]],
  8: [[12, 8, 4.6, BLUE], [28, 8, 4.6, BLUE], [12, 21, 4.6, BLUE], [28, 21, 4.6, BLUE], [12, 35, 4.6, BLUE], [28, 35, 4.6, BLUE], [12, 48, 4.6, BLUE], [28, 48, 4.6, BLUE]],
  9: [[9, 10, 4.3, BLUE], [20, 10, 4.3, BLUE], [31, 10, 4.3, BLUE], [9, 28, 4.3, RED], [20, 28, 4.3, RED], [31, 28, 4.3, RED], [9, 46, 4.3, BLUE], [20, 46, 4.3, BLUE], [31, 46, 4.3, BLUE]]
};

function pin(rank) {
  return svg(PIN[rank].map(([x, y, r, color]) => dot(x, y, r, color)).join(''));
}

// 条子：竹节，绿色为主，5、7、9 条的居中一节用红。1 条画一只小鸟。
function stick(x, y, height, color) {
  return `<rect x='${x - 2.5}' y='${y}' width='5' height='${height}' rx='2.5' fill='${color}'/>` +
    `<rect x='${x - 2.5}' y='${y + height / 2 - 0.9}' width='5' height='1.8' fill='${IVORY}'/>`;
}

// [x, 顶端 y, 长度, 颜色]
const BAMBOO = {
  2: [[20, 6, 18, GREEN], [20, 32, 18, GREEN]],
  3: [[20, 6, 18, GREEN], [12, 32, 18, GREEN], [28, 32, 18, GREEN]],
  4: [[12, 6, 18, GREEN], [28, 6, 18, GREEN], [12, 32, 18, GREEN], [28, 32, 18, GREEN]],
  5: [[9, 6, 18, GREEN], [31, 6, 18, GREEN], [20, 19, 18, RED], [9, 32, 18, GREEN], [31, 32, 18, GREEN]],
  6: [[10, 6, 18, GREEN], [20, 6, 18, GREEN], [30, 6, 18, GREEN], [10, 32, 18, GREEN], [20, 32, 18, GREEN], [30, 32, 18, GREEN]],
  7: [[20, 3, 14, RED], [10, 21, 14, GREEN], [20, 21, 14, GREEN], [30, 21, 14, GREEN], [10, 39, 14, GREEN], [20, 39, 14, GREEN], [30, 39, 14, GREEN]],
  8: [[7, 6, 18, GREEN], [15.5, 6, 18, GREEN], [24.5, 6, 18, GREEN], [33, 6, 18, GREEN], [7, 32, 18, GREEN], [15.5, 32, 18, GREEN], [24.5, 32, 18, GREEN], [33, 32, 18, GREEN]],
  9: [[10, 4, 14, GREEN], [20, 4, 14, RED], [30, 4, 14, GREEN], [10, 21, 14, GREEN], [20, 21, 14, RED], [30, 21, 14, GREEN], [10, 38, 14, GREEN], [20, 38, 14, RED], [30, 38, 14, GREEN]]
};

function bird() {
  return svg(
    `<ellipse cx='20' cy='35' rx='9' ry='10.5' fill='${GREEN}'/>` +
    `<circle cx='20' cy='17' r='6.5' fill='${GREEN}'/>` +
    `<polygon points='25.5,14.5 33,17.5 25.5,20' fill='${RED}'/>` +
    `<circle cx='21.6' cy='16' r='1.4' fill='${IVORY}'/>` +
    `<path d='M12.5 36 Q20 28 27.5 36 Q20 46 12.5 36 Z' fill='${RED}'/>` +
    `<rect x='16.5' y='45' width='7' height='5' rx='1.5' fill='${GREEN}'/>`
  );
}

function bamboo(rank) {
  if (rank === 1) return bird();
  return svg(BAMBOO[rank].map(([x, y, height, color]) => stick(x, y, height, color)).join(''));
}

// 字牌：风牌墨色，中红，發绿，白板画蓝框
function honor(rank) {
  if (rank === 7) return svg(`<rect x='8' y='10' width='24' height='36' rx='2.5' fill='none' stroke='${BLUE}' stroke-width='2.6'/>`);
  const fill = rank === 5 ? RED : rank === 6 ? GREEN : INK;
  return svg(text(20, 39.5, 30, fill, HONOR_CHAR[rank - 1], 700));
}

// 花牌：细框加一个字，四季用圆点标记（红），花草用菱形标记（绿）
function flower(rank) {
  const color = rank <= 4 ? RED : GREEN;
  const mark = rank <= 4
    ? `<circle cx='20' cy='10.5' r='2.2' fill='${color}'/>`
    : `<polygon points='20,7 23,10.5 20,14 17,10.5' fill='${color}'/>`;
  return svg(
    `<rect x='4.5' y='4.5' width='31' height='47' rx='3.5' fill='none' stroke='${color}' stroke-width='1.2'/>` +
    mark +
    text(20, 40, 23, color, FLOWER_CHAR[rank - 1])
  );
}

export function tileFaceSvg(kind) {
  const suit = kind[0];
  const rank = Number(kind.slice(1));
  if (suit === 'm') return wan(rank);
  if (suit === 'p') return pin(rank);
  if (suit === 's') return bamboo(rank);
  if (suit === 'z') return honor(rank);
  return flower(rank);
}

// 牌背：米白底上一块墨绿，里头一道细框与一个菱形
export function tileBackSvg() {
  return svg(
    `<rect x='0' y='0' width='40' height='56' fill='${IVORY}'/>` +
    `<rect x='3.5' y='3.5' width='33' height='49' rx='3.5' fill='${BACK_GREEN}'/>` +
    `<rect x='6.5' y='6.5' width='27' height='43' rx='2.5' fill='none' stroke='rgba(251,248,240,0.32)' stroke-width='0.9'/>` +
    `<path d='M20 20 L27 28 L20 36 L13 28 Z' fill='none' stroke='rgba(251,248,240,0.42)' stroke-width='1'/>`
  );
}
