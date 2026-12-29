/** The pages that do not need the running game: loading screen, controls, about/credits, finish card, and WebGPU diagnostic page. */
import type { HudState } from '../types';
import { getCarSpec } from '../game/garage';
import { GAME_MODES, getArcadeBestScore } from '../game/modes';
import { BRAND } from './author';
import { isHandheld } from './device';
import { Txt, h } from './dom';
import { clock, delta, distance, speed, type Units } from './format';
import type { StageMap } from './map';
import { paper } from './paper';
import { asText } from './results';
import { BigMap, keptRoad } from './roadmap';
import { driveHints } from './hud';
import { sign } from './sign';
import { count, type Standing } from './times';
import { keys, pads } from './widgets';

const p = (cls: string, ...t: (string | Node)[]) => h('p', cls, ...t);

/** Branded road sign header: APEX RALLY 极速版. */
export function titleSign(): HTMLElement {
  const e = h('div', 'titlesign');
  e.append(sign(650, 108, 42), h('span', 'place', BRAND.title), h('span', 'km', BRAND.sub));
  return e;
}

/** Pure CSS atmospheric racing backdrop (no still.avif original car #84 background). */
function still(): HTMLElement {
  return h('div', 'still on');
}

// ------------------------------------------------------------------ loading
export interface LoadPage { el: HTMLElement; set(progress: number, step: string, detail?: string): void; setMap(m: StageMap): void; tick(): void; /** Enter was pressed: true = it was meant for this page */ ok(): boolean }
/** The other player of an online race, while both pages load (Arrival in race.ts). */
export interface LoadMate { readonly el: HTMLElement; readonly numbers: readonly [string, string]; readonly met: boolean; draws(big: BigMap): void; readonly quit?: HTMLElement; tick(dt: number): void; ok(): boolean }

export function loadPage(mate: LoadMate | null = null): LoadPage {
  const step = new Txt(), detail = new Txt(), pct = new Txt(), name = h('b', 'step'), more = h('span', 'detail'), num = h('b', 'pct'), no = new Txt(), plate = h('b', 'number'), big = new BigMap(!!mate);
  name.append(step.node); more.append(detail.node); num.append(pct.node, h('small', '', '%')); plate.append(no.node);
  const el = h('section', mate ? 'load two' : 'load',
    still(),
    h('header', '', titleSign(), p('sub', mate ? '8.8m 双车超宽赛段 · 联机实时物理竞速' : '8.8m 超宽林间赛段 · WebGPU 480Hz 实时渲染')),
    big.el,
    h('div', 'state', mate ? plate : null, num, h('div', '', name, more)),
    mate?.el ?? null,
    h('footer', 'hints', ...driveHints()),
    mate?.quit ?? null,
  );
  let last = performance.now();
  const road = mate && keptRoad(); if (road) big.setMap(road, true); mate?.draws(big);
  return {
    el, ok: () => mate?.ok() ?? false,
    set(f, s, moreText) { big.own.target = Math.max(big.own.target, Math.min(1, f)); if (s) step.set(s); if (moreText !== undefined) detail.set(moreText); },
    setMap(m) { big.setMap(m); },
    tick() {
      const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
      if (mate && big.his) { mate.tick(dt); big.met = mate.met; el.classList.toggle('both', mate.met); const [a, b] = mate.numbers; big.own.no.set(a); no.set(a); big.his.no.set(b); }
      big.tick(dt); pct.set(String(Math.floor(big.own.shown * 100 + 1e-6)));
    },
  };
}

// ------------------------------------------------------------------ controls
export type Keys = [group: string, rows: [what: string, keys: string, pad: string][]];
const CONTROLS: Keys[] = [
  ['驾驶操控', [
    ['油门加速', '↑ / W', 'RT'],
    ['刹车 / 倒车（F1 动能回收）', '↓ / S', 'LT'],
    ['左右转向', '← → / A D', '左摇杆'],
    ['手刹拉烟漂移', 'Space', 'A'],
    ['释放 ERS / N2O 氮气加速', 'N / 右Shift', 'L3'],
    ['手动升挡 / 降挡', 'E Q / Shift Z', 'RB LB'],
    ['重置回赛道（+5 秒）', 'R', 'Y'],
  ]],
  ['视角与界面', [
    ['切换驾驶视角', 'C', 'X'],
    ['观察后方', 'V', 'B'],
    ['自由环顾 / 缩放', '鼠标拖拽 / 滚轮', '右摇杆'],
    ['显示 / 隐藏 HUD 仪表', 'H', ''],
    ['切换全屏模式', 'F', ''],
  ]],
  ['赛段流程', [
    ['暂停游戏', 'Esc / P', '菜单'],
    ['快速重新发车', 'Enter', '视图'],
  ]],
];

export function controlsPage(race = false, more: Keys[1] = []): HTMLElement {
  const body = h('div', more.length ? 'body dense' : 'body', h('header', '', h('h2', '', '操作说明'), h('span', 'th', '键盘 / 鼠标'), h('span', 'th', '手柄')));
  const groups: Keys[] = race ? [...CONTROLS.slice(0, 2), ['联机对战', [['打开菜单（比赛不暂停）', 'Esc / P', '菜单'], ...more]]] : CONTROLS;
  for (const [g, rows] of groups) {
    const f = h('div', 'group', h('h3', '', g));
    for (const [a, k, b] of rows) f.append(h('span', 'name', a), keys(k), b ? pads(b) : h('span'));
    body.append(f);
  }
  return body;
}

// ------------------------------------------------------------------ about (MIT acknowledgement only)
const ABOUT_ITEMS: [string, string][] = [
  ['游戏版本', 'APEX RALLY 极速版 — 浏览器原生 WebGPU 实时光影渲染与 480Hz 拟真物理竞速。'],
  ['三大模式', '🏁 拉力模式（中文领航员路书 / 1v1 AI 对决）、🏎️ F1 模式（S1/S2/S3 紫绿黄排位 / 自动 DRS / 刹车回收 ERS）、🔥 街机模式（28s 检查点生死续命 / 1x–5x 漂移连击 / N2O 氮气）。'],
  ['实时车库', '6 台原创涂装与差异化 480Hz 调校赛车（#33 F1-V10、#01 蓝金 WRC、#22 烈焰 Group B、#77 暗夜漂移后驱、#07 极地爬山赛、#99 翡翠霓虹 GT-R）。'],
  ['开源致谢', '拉力主引擎与 3D 方程式模块（APEX FORMULA © 2026 BridgeMind）均基于 MIT 开源许可证重构与整合，完整授权文件分别保留在根目录 LICENSE 与 public/f1/LICENSE。'],
];

export function creditsPage(): HTMLElement {
  const l = h('dl');
  for (const [who, what] of ABOUT_ITEMS) l.append(h('dt', '', who), h('dd', '', what));
  return h('div', 'body', h('header', '', h('h2', '', '关于 APEX RALLY 极速版')), l);
}

// ------------------------------------------------------------------ paper: finish settlement card
const head = (left: string, line: string | Node, right: Node) => h('header', '', h('div', '', h('h2', '', left), p('', line)), right);
export const inked = <E extends HTMLElement>(e: E, n: number): E => { e.classList.add('inked'); e.style.setProperty('--n', String(n)); return e; };
export function figures(t: string, n: number): Node[] {
  return [...t].map(c => { if (!/[0-9A-Z]/.test(c)) return h('span', 'pt', c); return h('span', 'fig', inked(h('b', '', c), n)); });
}

export function card(s: HudState, map: StageMap | null, units: Units, driver = '', ranked = false): { el: HTMLElement; text: string; world(w: Standing | null, known?: boolean): void } {
  const spec = getCarSpec();
  const r = s.result ?? { time: s.time, splits: [], penalties: 0, best: false, previousBest: null, topSpeed: 0, mode: s.mode ?? 'rally', carCode: spec.code, carName: spec.name };
  const mode = r.mode ?? s.mode ?? 'rally';
  const carBadge = (r.carCode ?? spec.code).replace('#', '');
  const carTitle = `${r.carCode ?? spec.code} ${r.carName ?? spec.name}`;
  const laps = s.totalLaps ?? 1;
  const way = (map ? map.finish - map.start : 1490) * laps;
  const whole = !r.arcadeTimedOut && r.splits.length >= (map?.splits.length ?? 3);
  const best = r.best ? r.time : r.previousBest;

  const colHeaders = mode === 'f1'
    ? ['排位赛段', '分段用时', '排位标色']
    : mode === 'arcade'
      ? ['街机考核项', '达成成绩', '积分结算']
      : ['赛段计时点', '阶段用时', '对比最佳'];

  const rows = h('div', 'rows', h('span', 'th', colHeaders[0]), h('span', 'th', colHeaders[1]), h('span', 'th', colHeaders[2]));
  let n = 0;
  const row = (cls: string, a: string, b: string, timeNodes: Node[], diff: Node | string) => {
    rows.append(
      h('span', 'name ' + cls, a, h('small', '', b)),
      h('span', 'time ' + cls, ...timeNodes),
      h('span', 'diff ' + cls, typeof diff !== 'string' ? diff : diff ? inked(h('b', '', diff), n) : null),
    );
    n++;
  };

  if (mode === 'f1' && r.f1Sectors) {
    for (const sec of r.f1Sectors) {
      const badgeLabel = sec.color === 'purple' ? '紫标最快' : sec.color === 'green' ? '个人绿标' : '黄标分段';
      const badgeNode = h('span', `sec-pill ${sec.color}`, badgeLabel, sec.delta !== null ? ` ${delta(sec.delta, 2)}` : '');
      row('', `S${sec.index} 排位段`, `第 ${sec.index} 计时区`, figures(sec.time !== null ? clock(sec.time, 2, true) : '0:00.00', n), badgeNode);
    }
    if (r.penalties) row('red', '罚时', '', [inked(h('b', '', `+${r.penalties.toFixed(0)} 秒`), n)], h('small', '', '已计入总分'));
    row('total', '排位总用时', distance(way, units), figures(clock(r.time, 2, true), n), r.previousBest !== null ? delta(r.time - r.previousBest) : '');
  } else if (mode === 'arcade') {
    const cpCount = r.arcadeCheckpoints ?? 0;
    const driftPts = r.arcadeDriftScore ?? 0;
    const totalScore = r.arcadeScore ?? 0;
    row('', '检查点续命', `通过 ${cpCount} 站`, [inked(h('b', '', `×${cpCount}`), n)], `+${(cpCount * 1500).toLocaleString('zh-CN')} 分`);
    row('', '漂移连击分', '侧滑自动结算', [inked(h('b', '', `${driftPts.toLocaleString('zh-CN')}`), n)], '480Hz 漂移');
    row('', '行驶总时长', r.arcadeTimedOut ? '倒计时归零结束' : '完赛时间奖励', figures(clock(r.time, 2, true), n), r.arcadeTimedOut ? '超时' : '顺利冲线');
    row('total', '街机总积分', `${r.arcadeMedal ?? 'C'} · ${r.arcadeMedalTitle ?? '新锐车手'}`, figures(String(totalScore), n), `${r.arcadeMedal ?? 'C'} 级`);
  } else {
    r.splits.forEach((t, i) => {
      const d = s.splits[i]?.delta;
      const segDist = map && map.splits[i] !== undefined ? distance(map.splits[i] - map.start, units) : '';
      row('', '分段 ' + (i + 1), segDist, figures(clock(t, 2, true), n), d == null ? '' : delta(d));
    });
    if (r.penalties) row('red', '切弯 / 重置罚时', '', [inked(h('b', '', `+${r.penalties.toFixed(0)} 秒`), n)], h('small', '', '已计入总用时'));
    row('total', '冲线总用时', distance(way, units), figures(clock(r.time, 2, true), n), r.previousBest !== null ? delta(r.time - r.previousBest) : '');
  }

  const foot = (a: string, b: string) => h('div', '', h('small', '', a), h('b', '', b));
  const stampText = mode === 'arcade'
    ? `${r.arcadeMedal ?? 'C'} 级勋章`
    : r.best ? (r.previousBest === null ? '首创纪录' : '刷新最佳') : '';
  const stamp = stampText ? h('div', 'stamp', stampText) : null;
  stamp?.style.setProperty('--n', String(n + 1));

  const place = ranked && mode !== 'arcade' ? [foot('全球排名', ''), foot('距第一名', ''), foot('距前一名', '')] : [];
  const cardHeading = mode === 'f1'
    ? 'F1 排位成绩单'
    : mode === 'arcade'
      ? (r.arcadeTimedOut ? '街机挑战 · 时间耗尽' : '街机挑战成绩单')
      : '完赛计时卡';
  const subLine = driver
    ? h('span', 'who', '车手', inked(h('bdi', '', driver), 3), h('small', '', ` · ${carTitle}`))
    : `${GAME_MODES[mode].label} · ${carTitle}`;

  paper(document.documentElement);
  const el = h('div', 'paper card',
    head(cardHeading, subLine, h('span', 'box', carBadge)),
    rows,
    h('div', 'foot',
      foot('最高车速', `${speed(r.topSpeed, units)} ${units}`),
      foot('平均车速', whole ? `${speed(way / Math.max(1, r.time - r.penalties), units)} ${units}` : '–'),
      mode === 'arcade'
        ? foot('街机最高纪录', `${getArcadeBestScore().toLocaleString('zh-CN')} 分`)
        : foot('历史最佳', best === null ? '–' : clock(best, 2, true)),
      ...place,
    ),
    h('footer', '', `${BRAND.full} · ${GAME_MODES[mode].label}`, h('span', '', carTitle)),
    stamp,
  );

  const fill = (i: number, a: string, b: string) => {
    if (!place[i]) return;
    place[i].firstElementChild!.textContent = a;
    place[i].lastElementChild!.replaceChildren(...b ? [inked(h('span', '', b), i + 5)] : []);
  };
  return {
    el,
    text: asText(r, way, units, driver),
    world(w, known = false) {
      if (!ranked || !place.length) return;
      if (!w) {
        place[0].replaceChildren(h('small', 'later', '暂时无法连接全球排行榜，你的最佳成绩将在联网后自动同步。'));
        place[1].remove(); place[2].remove(); return;
      }
      fill(0, known ? '个人全球最佳排名' : '全球排名', `第 ${count(w.place)} / ${count(w.of)} 名`);
      fill(1, '距全球第一', w.first ? delta(w.first) : '–');
      fill(2, !w.next ? '距前一名' : w.next.top ? `距前 ${w.next.place} 名` : `距第 ${count(w.next.place)} 名`, w.next ? delta(w.next.behind) : '–');
      if (stamp && !known && w.place === 1 && w.of > 1) stamp.textContent = '全球最快';
    },
  };
}

// ------------------------------------------------------------------ slow integrated GPU switch prompt
export function slowGpuNote(name: string): HTMLElement {
  const way = h('span', 'path');
  for (const w of ['Windows 设置', '系统', '屏幕', '图形设置']) way.append(h('span', '', w));
  const gpuName = name.replace(/\s*\((TM|R|C)\)/gi, '').trim();
  return h('aside', 'gpu',
    p('', `当前浏览器正在使用集成显卡（${gpuName || '内置核显'}）。若设备配有独立显卡，可按以下步骤切换至满帧画质：`),
    way,
    p('', '添加当前浏览器并选择「高性能」，保存后重启浏览器即可生效。'),
  );
}

// ------------------------------------------------------------------ WebGPU unsupported / fatal error page
const HAVE = [
  ['Chrome / Edge', 'Windows 与 macOS 需 113 及以上版本'],
  ['Safari', 'macOS / iOS / iPadOS 26 及以上版本'],
  ['Android Chrome', 'Android 12+ 且 Chrome 121 及以上版本'],
  ['Firefox', 'Windows 需 141+，Apple 芯片 Mac 需 147+'],
];
const MOBILE_HAVE = [
  ['iPhone / iPad', '请升级至 iOS / iPadOS 26+ 并使用系统 Safari 打开'],
  ['Android 手机', 'Android 12+，推荐使用 Chrome 121+ 或 Edge 最新版'],
  ['微信 / 应用内置浏览器', '请点击右上角选择「在默认浏览器中打开」'],
  ['安卓 WebGPU 实验开关', 'Chrome 地址栏输入 chrome://flags/#enable-unsafe-webgpu 并设为 Enabled'],
];
const LINUX = [
  ['Intel 显卡', '第 11 代酷睿及以上，使用 Chrome 144+'],
  ['NVIDIA 显卡', '驱动 535+，Wayland 环境下使用 Chrome 147+'],
  ['Firefox', '需使用 Firefox Nightly 并启用 WebGPU'],
];
const SWITCHES = ['chrome://flags/#enable-unsafe-webgpu', 'chrome://flags/#enable-vulkan'];
const onLinux = () => /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);

export function fatalPage(title: string, text: string[], reason = ''): HTMLElement {
  const again = h('button', 'again', '重新加载');
  again.type = 'button';
  again.addEventListener('click', () => location.reload());
  const body = h('div', 'words', h('h1', '', title || '当前浏览器暂不支持 WebGPU 渲染'));
  if (title) {
    for (const t of text) { if (t) body.append(p('', t)); }
  } else {
    const linux = onLinux(), mob = isHandheld(), t = h('div', 'table');
    for (const [b, v] of mob ? MOBILE_HAVE : linux ? LINUX : HAVE) t.append(h('b', '', b), h('span', '', v));
    body.append(p('', mob ? 'APEX RALLY 极速版基于原生 WebGPU 实时渲染，当前手机浏览器尚未启用或不支持 WebGPU：' : `APEX RALLY 极速版采用 WebGPU 次世代实时渲染。${linux ? 'Linux 平台支持情况如下：' : '支持 WebGPU 的浏览器版本要求：'}`), t);
    if (linux) {
      const s = h('div', 'switches');
      for (const a of SWITCHES) s.append(h('code', '', a));
      body.append(p('', '若使用其他显卡（含 AMD），请在 Chrome 中依次打开以下两个地址并设为 Enabled，随后重启浏览器：'), s);
    }
    body.append(p('small', '若浏览器版本已满足要求，请在浏览器设置中开启「使用图形加速（硬件加速）」并更新显卡驱动。'));
  }
  if (reason) body.append(p('small', reason));
  body.append(again);
  return h('section', 'fatal', still(), h('div', 'tape'), body, h('div', 'tape'));
}
