/** The rows of the settings page, and persistent browser storage for settings. */
import { DEFAULT_SETTINGS, type Settings } from '../types';
import { clamp } from './format';
import { VOICE_ROWS } from './voice_rows';

const KEY = 'apexrally.settings';
let own = false;
export const chosen = () => own;

/** Settings of the last visit, or the defaults. Unknown or damaged values are ignored. */
export function loadSettings(): Settings {
  const s: any = { ...DEFAULT_SETTINGS };
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    own = o.v === 2 ? 'quality' in o : o.quality === 'ultra' || (o.maxPixels ?? 2560) !== 2560;
    for (const r of ROWS) if (r.key in o && r.valid(o[r.key]) && (own || (r.key !== 'quality' && r.key !== 'maxPixels'))) s[r.key] = o[r.key];
  } catch { /* private window */ }
  return s;
}
/** before = what they were: tells whether somebody has just chosen the graphics or the sharpness */
export function saveSettings(s: Settings, before = s) {
  own ||= s.quality !== before.quality || s.maxPixels !== before.maxPixels;
  const { quality, maxPixels, ...rest } = s;
  try { localStorage.setItem(KEY, JSON.stringify({ v: 2, ...(own ? s : rest) })); } catch { /* private window */ }
}

interface Base { key: keyof Settings; label: string; help: string; group?: string }
export interface Choice extends Base { kind: 'choice'; options: [value: any, label: string][]; valid(v: any): boolean }
export interface Scale extends Base { kind: 'scale'; min: number; max: number; step: number; text(v: number): string; valid(v: any): boolean }
export type Row = Choice | Scale;

const choice = (key: keyof Settings, label: string, options: [any, string][], help: string, group?: string): Choice => ({ kind: 'choice', key, label, options, help, group, valid: v => options.some(o => o[0] === v) });
const scale = (key: keyof Settings, label: string, min: number, max: number, step: number, text: (v: number) => string, help: string, group?: string): Scale => ({ kind: 'scale', key, label, min, max, step, text, help, group, valid: v => typeof v === 'number' && v >= min && v <= max });
const percent = (v: number) => v < .005 ? '关闭' : Math.round(v * 100) + ' %';

export const ROWS: Row[] = [
  choice('quality', '渲染画质', [['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '极致']], '控制林间植被密度、水面实时反射与体积光照精度。', '画面与特效'),
  choice('maxPixels', '分辨率上限', [[1280, '1280 px'], [1600, '1600 px'], [1920, '1920 px'], [2560, '2560 px'], [3840, '3840 px']], '渲染画面的长边像素上限；帧率不足时建议优先调低此项。'),
  scale('motionBlur', '动态模糊', 0, 1, .1, percent, '模拟高速行驶时的电影级快门速度感（100 % 为标准快门）。'),
  scale('grain', '胶片颗粒', 0, 1, .1, percent, '画面胶片质感颗粒强度，设为 0 % 可获得纯净数码画面。'),
  scale('fov', '驾驶视野 (FOV)', 50, 90, 2, v => v + '°', '调整座舱与追尾摄像机广角视野，默认标准值为 66°。'),
  scale('cameraShake', '镜头震动', 0, 1, .1, percent, '模拟防滚架刚性机位在颠簸路面与飞跳落地时的震动反馈。'),
  choice('gearbox', '变速箱模式', [['auto', '自动挡'], ['manual', '手动挡']], '6 速序列式变速箱；选择手动挡可由自己掌控最佳换挡转速。', '驾驶与辅助'),
  scale('steeringHelp', '转向救车辅助', 0, 1, .1, percent, '辅助反打方向稳定侧滑车身；使用拟真方向盘或高阶漂移可调低。'),
  choice('units', '速度单位', [['km/h', '公里/时 (km/h)'], ['mph', '英里/时 (mph)']], '仪表盘车速与赛段距离显示单位。'),
  choice('ghost', '最佳幽灵车', [[true, '开启'], [false, '关闭']], '在拉力与 F1 模式中，将个人最快纪录化作光影幽灵车同场领跑。'),
  choice('hud', '车载 HUD 仪表', [[true, '开启'], [false, '关闭']], '关闭后隐藏屏幕仪表与路书，享受沉浸式纯净驾驶画面。'),
  scale('volume', '主音量', 0, 1, .1, percent, '控制游戏全部音频输出总音量。', '音效与混音'),
  scale('engineVolume', '引擎与涡轮', 0, 1, .1, percent, '发动机咆哮、涡轮泄压阀、回火放炮与序列式变速箱齿音。'),
  scale('effectsVolume', '路面与风雨', 0, 1, .1, percent, '轮胎抓地尖叫、碎石飞溅、积水破浪与雨刮器环境声效。'),
  ...VOICE_ROWS,
];

/** One step to the left or right; choices stop at the ends. */
export function change(s: Settings, r: Row, dir: number): Settings {
  const v: any = s[r.key]; let n: any;
  if (r.kind === 'choice') { const i = r.options.findIndex(o => o[0] === v); n = r.options[clamp(i + dir, 0, r.options.length - 1)][0]; }
  else n = clamp(Math.round((Math.round(v / r.step) + dir) * r.step * 1000) / 1000, r.min, r.max);
  return { ...s, [r.key]: n };
}
