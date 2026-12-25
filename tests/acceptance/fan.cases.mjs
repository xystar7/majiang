// 番数验收用例：期望值由主 Agent 按 docs/rules-fans.md 手工推算。
// 字段：hand 和牌前手牌（13-3k 张，不含和牌张）、win 和牌张牌种、selfDraw（默认 true）、
//       melds / flowers / 情境位、total 期望番数（不含花牌）、
//       include {番种: 次数}、exclude [不得出现的番种]。
import { meld } from './helpers.mjs';

const P = (spec, from) => meld('peng', spec, from);
const C = (spec, from) => meld('chi', spec, from);
const K = (spec, from) => meld('ming', spec, from);
const FLAGS = 'm1 m2 m3 m4 m5 m6 m7 m8 m9 s1 s2 s5 s5';   // 清龙牌型：万 123 456 789、条 123（和 s3）、将 55
const FLAGS_BASE = { '清龙': 1, '平和': 1, '无字': 1, '缺一门': 1, '连六': 2, '老少副': 1, '喜相逢': 1 };

export const cases = [
  {
    name: '清龙+平和+无字+缺一门+连六×2+老少副+喜相逢（自摸）',
    hand: 'm1 m2 m3 m4 m5 m6 m7 m8 p1 p2 p3 p5 p5', win: 'm9', total: 29,
    include: { ...FLAGS_BASE, '自摸': 1, '不求人': 1 },
    exclude: ['门前清', '断幺', '坎张', '边张', '单钓将']
  },
  {
    name: '四暗刻+箭刻+圈风刻+门风刻（东风圈东风位）',
    hand: 'm1 m1 p9 p9 p9 z1 z1 z1 z5 z5 z5 m5 m5', win: 'm1', total: 80,
    include: { '四暗刻': 1, '箭刻': 1, '圈风刻': 1, '门风刻': 1, '幺九刻': 4, '缺一门': 1, '自摸': 1, '不求人': 1 },
    exclude: ['碰碰和', '门前清', '双暗刻', '三暗刻']
  },
  {
    name: '大三元（不计箭刻、双箭刻）',
    hand: 'm1 m2 z5 z5 z5 z6 z6 z6 z7 z7 z7 p5 p5', win: 'm3', total: 114,
    include: { '大三元': 1, '三暗刻': 1, '幺九刻': 3, '缺一门': 1, '边张': 1, '自摸': 1, '不求人': 1 },
    exclude: ['箭刻', '双箭刻']
  },
  {
    name: '双箭刻（不计箭刻）',
    hand: 'z5 z5 z5 z6 z6 z6 m1 m2 m3 p1 p2 s5 s5', win: 'p3', total: 17,
    include: { '双箭刻': 1, '双暗刻': 1, '幺九刻': 2, '喜相逢': 1, '边张': 1, '自摸': 1, '不求人': 1 },
    exclude: ['箭刻', '大三元', '小三元']
  },
  {
    name: '清一色+清龙+一色三步高+平和',
    hand: 'm1 m2 m2 m3 m3 m4 m5 m5 m5 m6 m7 m8 m9', win: 'm4', total: 66,
    include: { '清一色': 1, '清龙': 1, '一色三步高': 1, '平和': 1, '连六': 2, '老少副': 1, '自摸': 1, '不求人': 1 },
    exclude: ['无字', '一般高', '缺一门']
  },
  {
    name: '七对（不计不求人、单钓将）',
    hand: 'm1 m1 m3 m3 m5 m5 p2 p2 p4 p4 s6 s6 s7', win: 's7', total: 26,
    include: { '七对': 1, '无字': 1, '自摸': 1 },
    exclude: ['不求人', '单钓将']
  },
  {
    name: '十三幺（不计五门齐、不求人、单钓将）',
    hand: 'm1 m9 p1 p9 s1 s9 z1 z2 z3 z4 z5 z6 z7', win: 'm1', total: 89,
    include: { '十三幺': 1, '自摸': 1 },
    exclude: ['五门齐', '不求人', '单钓将']
  },
  {
    name: '全不靠',
    hand: 'm1 m4 m7 p2 p5 p8 s3 s6 s9 z1 z2 z3 z4', win: 'z5', total: 13,
    include: { '全不靠': 1, '自摸': 1 },
    exclude: ['五门齐', '不求人', '单钓将']
  },
  {
    name: '七星不靠',
    hand: 'm1 m4 m7 p2 p5 p8 s3 z1 z2 z3 z4 z5 z6', win: 'z7', total: 25,
    include: { '七星不靠': 1, '自摸': 1 },
    exclude: ['五门齐', '不求人', '单钓将']
  },
  {
    name: '组合龙+箭刻+五门齐',
    hand: 'm1 m4 m7 p2 p5 p8 s3 s6 s9 z5 z5 z1 z1', win: 'z5', total: 26,
    include: { '组合龙': 1, '箭刻': 1, '幺九刻': 1, '五门齐': 1, '自摸': 1, '不求人': 1 },
    exclude: ['平和', '单钓将']
  },
  {
    name: '平和点和边张+门前清',
    hand: FLAGS, win: 's3', selfDraw: false, total: 27,
    include: { ...FLAGS_BASE, '边张': 1, '门前清': 1 },
    exclude: ['自摸', '不求人', '坎张']
  },
  {
    name: '抢杠和不计和绝张',
    hand: FLAGS, win: 's3', selfDraw: false, isRobbingKong: true, isLastTile: true, total: 35,
    include: { ...FLAGS_BASE, '抢杠和': 1, '门前清': 1, '边张': 1 },
    exclude: ['和绝张', '自摸']
  },
  {
    name: '杠上开花不计自摸',
    hand: FLAGS, win: 's3', isKongBloom: true, total: 37,
    include: { ...FLAGS_BASE, '杠上开花': 1, '不求人': 1, '边张': 1 },
    exclude: ['自摸']
  },
  {
    name: '妙手回春不计自摸',
    hand: FLAGS, win: 's3', isLastDraw: true, total: 37,
    include: { ...FLAGS_BASE, '妙手回春': 1, '不求人': 1, '边张': 1 },
    exclude: ['自摸']
  },
  {
    name: '海底捞月',
    hand: FLAGS, win: 's3', selfDraw: false, isLastDiscard: true, total: 35,
    include: { ...FLAGS_BASE, '海底捞月': 1, '门前清': 1, '边张': 1 },
    exclude: ['自摸', '妙手回春']
  },
  {
    name: '和绝张',
    hand: FLAGS, win: 's3', selfDraw: false, isLastTile: true, total: 31,
    include: { ...FLAGS_BASE, '和绝张': 1, '门前清': 1, '边张': 1 },
    exclude: ['抢杠和']
  },
  {
    name: '坎张（平和不受影响）',
    hand: 'm1 m2 m3 m4 m5 m6 p3 p5 p6 p7 p8 s5 s5', win: 'p4', selfDraw: false, total: 8,
    include: { '平和': 1, '无字': 1, '连六': 2, '坎张': 1, '门前清': 1 },
    exclude: ['边张', '单钓将', '缺一门']
  },
  {
    name: '单钓将+喜相逢×2',
    hand: 'm1 m2 m3 m4 m5 m6 p1 p2 p3 p4 p5 p6 s5', win: 's5', selfDraw: false, total: 10,
    include: { '平和': 1, '无字': 1, '连六': 2, '喜相逢': 2, '单钓将': 1, '门前清': 1 },
    exclude: ['坎张', '边张', '缺一门']
  },
  {
    name: '混一色（缺两门不计缺一门）',
    hand: 'm1 m2 m3 m4 m5 m6 m7 m8 z1 z1 z1 z5 z5', win: 'm9', seatWind: 1, total: 33,
    include: { '清龙': 1, '混一色': 1, '圈风刻': 1, '幺九刻': 1, '连六': 2, '老少副': 1, '自摸': 1, '不求人': 1 },
    exclude: ['缺一门', '门风刻', '清一色']
  },
  {
    name: '字一色+三风刻+三暗刻+明杠',
    melds: [K('z5 z5 z5 z5', 2)],
    hand: 'z1 z1 z2 z2 z2 z3 z3 z3 z7 z7', win: 'z1', total: 108,
    include: { '字一色': 1, '三风刻': 1, '三暗刻': 1, '全带幺': 1, '箭刻': 1, '圈风刻': 1, '门风刻': 1, '幺九刻': 4, '明杠': 1, '自摸': 1 },
    exclude: ['碰碰和', '门前清', '不求人', '暗杠', '缺一门']
  },
  {
    name: '全求人（不计单钓将）',
    melds: [C('m1 m2 m3', 3), C('p1 p2 p3', 3), P('s5 s5 s5', 2), P('z5 z5 z5', 1)],
    hand: 'm9', win: 'm9', selfDraw: false, total: 10,
    include: { '全求人': 1, '箭刻': 1, '幺九刻': 1, '喜相逢': 1 },
    exclude: ['单钓将', '门前清', '不求人']
  },
  {
    name: '四归一+一般高',
    hand: 'm1 m2 m3 m1 m2 m3 p1 p2 p3 p4 p5 m1 m1', win: 'p6', total: 15,
    include: { '一般高': 1, '四归一': 1, '无字': 1, '缺一门': 1, '平和': 1, '连六': 1, '喜相逢': 2, '自摸': 1, '不求人': 1 },
    exclude: ['一色三同顺']
  },
  {
    name: '推不倒（不计缺一门）',
    hand: 'p1 p2 p3 p2 p3 p4 p3 p4 s4 s5 s6 z7 z7', win: 'p5', total: 29,
    include: { '推不倒': 1, '一色三步高': 1, '自摸': 1, '不求人': 1 },
    exclude: ['缺一门', '无字', '平和', '喜相逢', '连六']
  },
  {
    name: '绿一色+四暗刻',
    hand: 's2 s3 s4 s6 s6 s6 s8 s8 z6 z6 z6 s2 s2', win: 's8', total: 112,
    include: { '绿一色': 1, '三暗刻': 1, '箭刻': 1, '幺九刻': 1, '自摸': 1, '不求人': 1 },
    exclude: ['混一色', '碰碰和', '清一色', '断幺']
  },
  {
    name: '九莲宝灯（不计清一色）',
    hand: 'm1 m1 m1 m2 m3 m4 m5 m6 m7 m8 m9 m9 m9', win: 'm5', minTotal: 88,
    include: { '九莲宝灯': 1 },
    exclude: ['清一色', '缺一门']
  },
  {
    name: '无番和',
    melds: [P('p5 p5 p5', 1)],
    hand: 'm2 m3 m4 p6 p7 p8 s3 s4 z5 z5', win: 's5', selfDraw: false, total: 8,
    include: { '无番和': 1 },
    exclude: ['平和', '无字', '缺一门', '断幺', '门前清', '碰碰和', '幺九刻', '箭刻', '自摸', '边张', '坎张', '单钓将', '喜相逢', '连六', '一般高', '老少副']
  },
  {
    name: '一色四同顺（不计一色三同顺、一般高、四归一）',
    hand: 'm1 m1 m1 m2 m2 m2 m2 m3 m3 m3 m3 m5 m5', win: 'm1', total: 79,
    include: { '一色四同顺': 1, '清一色': 1, '平和': 1, '自摸': 1, '不求人': 1 },
    exclude: ['一色三同顺', '一般高', '四归一', '七对', '缺一门']
  },
  {
    name: '三色三同顺+喜相逢×3',
    hand: 'm1 m2 m3 p1 p2 p3 s1 s2 s3 m4 m5 p5 p5', win: 'm6', total: 20,
    include: { '三色三同顺': 1, '喜相逢': 3, '连六': 1, '无字': 1, '平和': 1, '自摸': 1, '不求人': 1 },
    exclude: ['花龙']
  },
  {
    name: '花龙',
    hand: 'm1 m2 m3 p4 p5 p6 s7 s8 s9 m2 m3 p5 p5', win: 'm4', total: 16,
    include: { '花龙': 1, '无字': 1, '平和': 1, '自摸': 1, '不求人': 1 },
    exclude: ['三色三同顺']
  },
  {
    name: '三色三步高',
    hand: 'm1 m2 m3 p2 p3 p4 s3 s4 s5 m6 m7 p5 p5', win: 'm8', total: 14,
    include: { '三色三步高': 1, '无字': 1, '平和': 1, '自摸': 1, '不求人': 1 },
    exclude: ['喜相逢']
  },
  {
    name: '花龙+五门齐+圈风刻+门风刻',
    hand: 'm1 m2 m3 p4 p5 p6 s7 s8 z1 z1 z1 z5 z5', win: 's9', total: 24,
    include: { '花龙': 1, '五门齐': 1, '圈风刻': 1, '门风刻': 1, '幺九刻': 1, '自摸': 1, '不求人': 1 },
    exclude: ['无字', '缺一门']
  },
  {
    name: '断幺+平和',
    hand: 'm2 m3 m4 m5 m6 m7 p6 p7 p8 s3 s4 p5 p5', win: 's5', total: 11,
    include: { '断幺': 1, '平和': 1, '无字': 1, '连六': 1, '自摸': 1, '不求人': 1 },
    exclude: ['三色三步高', '喜相逢']
  },
  {
    name: '全带幺+老少副',
    hand: 'm1 m2 m3 m7 m8 m9 p1 p1 s9 s9 s9 z1 z1', win: 'p1', total: 14,
    include: { '全带幺': 1, '老少副': 1, '幺九刻': 2, '双暗刻': 1, '自摸': 1, '不求人': 1 },
    exclude: ['碰碰和', '断幺', '无字', '圈风刻', '门风刻']
  },
  {
    name: '小三元（不计箭刻、双箭刻）',
    hand: 'z5 z5 z5 z6 z6 z6 z7 m1 m2 m3 p4 p5 z7', win: 'p6', total: 74,
    include: { '小三元': 1, '双暗刻': 1, '幺九刻': 2, '缺一门': 1, '自摸': 1, '不求人': 1 },
    exclude: ['箭刻', '双箭刻', '大三元']
  },
  {
    name: '大四喜+四暗刻',
    hand: 'z1 z1 z1 z2 z2 z2 z3 z3 z3 z4 z4 p5 p5', win: 'z4', total: 167,
    include: { '大四喜': 1, '四暗刻': 1, '混一色': 1, '幺九刻': 4, '自摸': 1, '不求人': 1 },
    exclude: ['圈风刻', '门风刻', '三风刻', '碰碰和', '缺一门']
  },
  {
    name: '清幺九（不计碰碰和、双同刻、无字；不计混幺九）',
    hand: 'm1 m1 m1 m9 m9 m9 p1 p1 p1 p9 p9 p9 z5', win: 'z5', total: 143,
    include: { '清幺九': 1, '四暗刻': 1, '幺九刻': 4, '全带幺': 1, '缺一门': 1, '单钓将': 1, '自摸': 1, '不求人': 1 },
    exclude: ['碰碰和', '双同刻', '无字', '混幺九']
  },
  {
    name: '混幺九+四暗刻',
    hand: 'm1 m1 m1 p9 p9 p9 z1 z1 z1 z5 z5 z7 z7', win: 'z5', total: 116,
    include: { '混幺九': 1, '四暗刻': 1, '全带幺': 1, '幺九刻': 4, '圈风刻': 1, '门风刻': 1, '箭刻': 1, '缺一门': 1, '自摸': 1, '不求人': 1 },
    exclude: ['碰碰和', '字一色']
  },
  {
    name: '三色双龙会（不计喜相逢、老少副、无字、平和）',
    hand: 'm1 m2 m3 m7 m8 m9 p1 p2 p3 p7 p8 s5 s5', win: 'p9', total: 21,
    include: { '三色双龙会': 1, '自摸': 1, '不求人': 1 },
    exclude: ['喜相逢', '老少副', '无字', '平和']
  },
  {
    name: '一色双龙会（不计清一色、七对、平和）',
    hand: 'm1 m2 m3 m1 m2 m3 m7 m8 m9 m7 m8 m9 m5', win: 'm5', minTotal: 69,
    include: { '一色双龙会': 1 },
    exclude: ['清一色', '七对', '平和', '缺一门']
  },
  {
    name: '全带五（不计断幺）',
    hand: 'm3 m4 m5 m5 m6 p3 p4 p5 s5 s5 s5 p5 p5', win: 'm7', total: 23,
    include: { '全带五': 1, '无字': 1, '喜相逢': 1, '自摸': 1, '不求人': 1 },
    exclude: ['断幺', '连六', '平和']
  },
  {
    name: '大于五（不计无字）',
    hand: 'm6 m7 m8 m7 m8 m9 p6 p7 p8 p7 p8 p9 p6', win: 'p6', total: 22,
    include: { '大于五': 1, '缺一门': 1, '平和': 1, '喜相逢': 2, '自摸': 1, '不求人': 1 },
    exclude: ['无字', '全大', '连六']
  },
  {
    name: '全双刻+四暗刻（不计碰碰和、断幺）',
    hand: 'm2 m2 m2 m4 m4 m4 p6 p6 p6 p8 p8 s2 s2', win: 'p8', total: 94,
    include: { '全双刻': 1, '四暗刻': 1, '无字': 1, '自摸': 1, '不求人': 1 },
    exclude: ['碰碰和', '断幺']
  },
  {
    name: '全中+全带五+四归一+一般高×2+喜相逢×4',
    hand: 'm4 m5 m6 m4 m5 m6 p4 p5 p6 p4 p5 m5 m5', win: 'p6', total: 57,
    include: { '全中': 1, '全带五': 1, '一般高': 2, '四归一': 1, '喜相逢': 4, '平和': 1, '无字': 1, '缺一门': 1, '自摸': 1, '不求人': 1 },
    exclude: ['断幺']
  },
  {
    name: '点和成刻：和牌张凑成的刻子算明刻（不计双暗刻）',
    hand: 'm1 m1 p9 p9 p9 z1 z1 z1 z5 z5 z5 m5 m5', win: 'm1', selfDraw: false, total: 35,
    include: { '三暗刻': 1, '碰碰和': 1, '门前清': 1, '箭刻': 1, '圈风刻': 1, '门风刻': 1, '幺九刻': 4, '缺一门': 1 },
    exclude: ['双暗刻', '四暗刻', '自摸']
  },
  {
    name: '花牌分单列，不计入番数',
    hand: 'm1 m2 m3 m4 m5 m6 m7 m8 p1 p2 p3 p5 p5', win: 'm9', flowers: 'f1 f2 f3 f4 f5 f6 f7 f8', total: 29, flowerFan: 8,
    include: { '清龙': 1, '平和': 1, '自摸': 1 },
    exclude: ['花牌']
  }
];
