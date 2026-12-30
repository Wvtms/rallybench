/**
 * APEX RALLY 极速版 — 全中文主界面控制器（加载页、三大模式一键切换主菜单、6 车实时换装车库、HUD 仪表、成绩结算单）。
 */
import './typeface.css';
import './ui.css';
import type { GameModeId, HudState, Phase, Settings } from '../types';
import { isHandheld } from './device';
import { Flag, Txt, h } from './dom';
import { loadDriver, saveDriver, type Driver } from './driver';
import { EntryForm } from './entry';
import { clock, distance } from './format';
import { Hud } from './hud';
import { StageMap } from './map';
import { BRAND } from './author';
import { card, controlsPage, creditsPage, fatalPage, loadPage, slowGpuNote, type LoadPage } from './pages';
import { bell, tune } from './bell';
import type { Contact } from '../net/contact';
import type { RaceView } from '../game/race';
import { AI_TIERS, type AiTier } from '../game/ai_rival';
import { cycleCar, getCarSpec, RIVAL_SPEC } from '../game/garage';
import { cycleGameMode, GAME_MODES, getArcadeBestScore, getGameMode, MODE_ORDER, setGameMode } from '../game/modes';
import { cycleStageLaps, cycleWeather, getStageLaps, getWeatherPreset, stageLengthKm } from '../game/world_mods';
import { Mark, PLACES, agreed, changed, loadContact, means, saveContact } from './contact';
import { Arrival, Copy, FullList, Question, RaceCard, StartList, apart, begun, fitted, inLine, inside, keepName, mateOf, nameOf, orders, type RaceDesk } from './race';
import { keepRoad } from './roadmap';
import { Rest, SearchPage, crowd, discs, seeks, waited } from './seek';
import { addEntry, type Entry } from './results';
import { cut } from '../net/rules';
import { Online } from '../net/online';
import type { VoiceDesk } from '../net/voice';
import { Scores, server, type Table } from '../net/scores';
import type { Seeker } from '../net/seek';
import { isWheel } from '../game/wheel';
import { wheelPage } from './wheel';
import { saveSettings } from './settings';
import { TimesPage, standing } from './times';
import { VoiceEntry, voiceKeys } from './voice';
import { VOICE_ROWS } from './voice_rows';
import { List, SettingsRows, Switch, enter, fullButton, hint, longer, type Item, type Nav } from './widgets';

export interface UIEvents {
  start(): void;
  restart(): void;
  resume(): void;
  menu(): void;
  replay(): void;
  settings(s: Settings): void;
  fullscreen(): void;
  boostHold?(on: boolean): void;
  /** offline 1v1 competitive race against AI Car #88 */
  vsAi?(): void;
  /** a room for an online race, with contact between the cars or without */
  friend?(contact: Contact): void;
}
export interface AiDesk { readonly view: RaceView | null; readonly name: string; readonly tier: AiTier; cycle(dir?: 1 | -1): AiTier; leave(): void }
export interface UIOptions { test?: boolean; table?: Table; race?: RaceDesk | null; ai?: AiDesk | null; seek?: Seeker | null; voice?: VoiceDesk | null }
interface Page { update?(): void; live?(s: HudState): void; name: string; el: HTMLElement; nav(n: Nav, pad?: boolean): boolean; open(): void }

const KEYS: Record<string, Nav> = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', Escape: 'back', Backspace: 'back' };
const FORM: Record<string, Nav> = { ArrowUp: 'up', ArrowDown: 'down', Enter: 'ok', NumpadEnter: 'ok', Escape: 'back' };
const STAND = 1600;
const PAD: Record<number, Nav> = { 12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'ok', 1: 'back', 2: 'del', 9: 'ok' };

const key = (it: Item) => (it.note === undefined ? enter() : null);
const robot = () => navigator.webdriver || /Headless/.test(navigator.userAgent);

export class UI {
  readonly el = h('div', 'ui');
  private count = { online: 0, looking: 0 }; private online: Online | null = null;
  private hud = new Hud(); private load: LoadPage; private pages: Page[] = []; private s: Settings; private phase: Phase | '' = ''; private isReady = false; private dead = false; private map: StageMap | null = null; private raf = 0;
  private gpu: string | null = null; private entry: Entry | null = null;
  private mine = new Set<string>(); private held = new Set<Nav>(); private repeatAt = 0; private guard = 0; private moved = 0; private cursor = true; private due = 0; private driver: Driver = loadDriver(); private test: boolean; private scores: Scores; private world: Promise<unknown> | null = null;
  private race: RaceDesk | null; private ai: AiDesk | null; private seek: Seeker | null; private mate: Arrival | null; private rooms = false; private isHeld = false; private last: HudState | null = null;
  private touch: Contact = loadContact(); private voice: VoiceDesk | null;
  board: (() => number) | null = null;

  constructor(readonly root: HTMLElement, settings: Settings, private on: UIEvents, o: UIOptions = {}) {
    this.test = o.test ?? robot();
    this.race = o.race ?? null;
    this.ai = o.ai ?? null;
    this.seek = this.race?.seek ?? o.seek ?? null;
    this.voice = this.hud.voice = o.voice ?? null;
    this.hud.onBoostHold = onHold => this.on.boostHold?.(onHold);
    this.race?.called(this.driver.name);
    this.mate = this.race && new Arrival(this.race);
    this.load = loadPage(this.mate);
    this.scores = new Scores(o.table ?? server);
    this.s = { ...settings };
    if (isHandheld()) this.el.dataset.input = 'touch';
    this.el.append(this.hud.el, this.load.el);
    root.append(this.el);
    this.apply();
    this.show('loading');
    if (!this.test) this.online = new Online((n, race, looking) => { this.people(n ?? 0, looking); if (race) this.friends(); });
    this.resize();
    addEventListener('resize', this.resize);
    addEventListener('keydown', this.keydown, true);
    addEventListener('keyup', this.keyup, true);
    addEventListener('pointermove', this.pointer, true);
    addEventListener('gamepadconnected', this.plugged);
    document.addEventListener('fullscreenchange', this.whole);
    if (this.race) { if (!this.test) tune(); addEventListener('pointerdown', tune, true); addEventListener('keydown', tune, true); }
    const tick = () => {
      this.raf = this.isReady ? 0 : requestAnimationFrame(tick);
      this.load.tick();
      if (this.race && !this.dead) { this.station(); for (const q of this.pages) q.live?.(this.last!); this.pad(); }
    };
    tick();
  }

  get modal() { return !this.isReady || this.pages.length > 0 || this.dead; }

  /** Update 1v1 AI Rival desk live in 0ms without reloading the page. */
  setAi(ai: AiDesk | null) {
    this.ai = ai;
    this.refreshMenu();
  }

  private refreshMenu(atId?: string | null) {
    const p = this.pages;
    if (this.phase !== 'menu' || !p.length || !this.last || this.race) return;
    const selectedId = atId ?? (p[0].el.querySelector('.item.sel') as HTMLElement | null)?.dataset.id ?? p[0].el.querySelector('.item.sel span')?.textContent;
    const now = this.menuPage(this.last, selectedId);
    p[0].el.replaceWith(now.el);
    if (p.length > 1) now.el.classList.add('under');
    p[0] = now;
    if (p.length < 2) now.open();
  }

  setTrack(x: ArrayLike<number>, y: ArrayLike<number>, z: ArrayLike<number>, length: number) { this.map = new StageMap(x, y, z, length); this.load.setMap(this.map); this.hud.setMap(this.map); this.road = () => keepRoad(x, y, z, length); }
  private road = () => {};
  people(online: number, looking: number) { this.count.online = online; this.count.looking = looking; }
  bell() { bell(this.s.volume); }
  setSettings(s: Settings) { this.s = { ...s }; this.apply(); }
  slowGpu(name: string) { if (this.gpu !== null) return; this.gpu = name; const p = this.pages[0]; if (p && (p.name === 'menu' || p.name === 'pause')) p.el.append(slowGpuNote(name)); }
  loading(progress: number, step: string, detail?: string) { if (this.isReady) return; this.load.set(progress, step, detail); this.race?.loads(progress); }
  ready() { this.loading(1, ''); this.isReady = true; }

  update(s: HudState, rate = 1) {
    if (this.dead || !this.isReady) return;
    this.last = s;
    if (s.phase !== this.phase || !!s.held !== this.isHeld) this.enter(s.phase, s);
    if (this.race) this.station(); else this.hunt();
    for (const q of this.pages) q.live?.(s);
    if (this.due && performance.now() > this.due) this.finish(s);
    if (this.pages.length) this.pad();
    if (!this.pages.length || this.isHeld) {
      this.hud.race = this.race?.view ?? this.ai?.view ?? null;
      if (this.race) this.hud.mate = apart(nameOf(this.race.view), this.driver.name, this.race);
      else if (this.ai) this.hud.mate = this.ai.name;
      this.hud.update(s, rate);
    }
    const cursor = this.pages.length > 0 || performance.now() - this.moved < 1500;
    if (cursor !== this.cursor) { this.cursor = cursor; document.documentElement.style.cursor = cursor ? '' : 'none'; }
  }

  fatal(title: string, text: string) { this.stop(fatalPage(title, [text])); }
  unsupported(reason = '') { this.stop(fatalPage('', [], reason)); }
  deviceLost(reason = '') { this.stop(fatalPage('显卡驱动已停止响应', ['图形驱动程序已重启，或浏览器暂时回收了 WebGPU 设备资源。', '你的历史最佳成绩已安全保存。若再次出现，请在「画面与设置」中调低渲染画质。'], reason)); }
  private stop(el: HTMLElement) { this.dead = this.isReady = true; this.online?.dispose(); this.pages = []; this.el.replaceChildren(el); this.show('fatal'); document.documentElement.style.cursor = ''; el.querySelector('button')?.focus(); }

  dispose() {
    cancelAnimationFrame(this.raf); this.online?.dispose(); this.isReady = true;
    removeEventListener('resize', this.resize); removeEventListener('keydown', this.keydown, true); removeEventListener('keyup', this.keyup, true);
    removeEventListener('pointermove', this.pointer, true); removeEventListener('gamepadconnected', this.plugged);
    removeEventListener('pointerdown', tune, true); removeEventListener('keydown', tune, true); document.removeEventListener('fullscreenchange', this.whole);
    this.el.remove(); document.documentElement.style.fontSize = document.documentElement.style.cursor = '';
  }

  // ------------------------------------------------------------------ pages
  private show(name: string) { this.el.dataset.page = name; }
  private enter(p: Phase, s: HudState) {
    const held = !!s.held, stays = held && this.isHeld && p === 'drive'; this.phase = p; this.isHeld = held; this.due = 0; this.el.dataset.phase = p; if (stays) return;
    this.at = performance.now();
    const l = this.load.el; if (l.isConnected && !l.classList.contains('gone')) { l.classList.add('gone'); setTimeout(() => l.remove(), 900); }
    for (const q of this.pages) q.el.remove(); this.pages = []; this.cover = this.asks = null;
    if (held) { this.open(this.heldPage(s)); return; }
    if (p === 'menu') this.open(this.race ? this.roomPage(this.race) : this.menuPage(s));
    else if (p === 'pause') this.open(this.pausePage(s));
    else if (p === 'finish' && this.known(s)) this.finish(s);
    else {
      this.show('drive'); (document.activeElement as HTMLElement | null)?.blur?.(); this.hud.touch();
      if (p === 'finish') { this.due = performance.now() + STAND; this.send(s); }
    }
  }
  private open(p: Page) { this.pages.at(-1)?.el.classList.add('under'); this.pages.push(p); this.el.append(p.el); this.show(p.name); this.held = this.buttons(); p.open(); }
  private close() { if (this.pages.length < 2) return; this.pages.pop()!.el.remove(); this.uncover(); }
  private uncover() { const top = this.pages.at(-1); this.held = this.buttons(); if (!top) { this.show(this.isReady ? 'drive' : 'loading'); return; } top.el.classList.remove('under'); this.show(top.name); top.open(); }
  private drop(p: Page | null | undefined) { const i = p ? this.pages.indexOf(p) : -1; if (i < 0) return; const last = i === this.pages.length - 1; this.pages.splice(i, 1)[0].el.remove(); if (last) this.uncover(); }
  private apply() { this.hud.units = this.s.units; this.hud.el.classList.toggle('off', !this.s.hud); this.el.classList.toggle('bare', !this.s.hud); }
  private change(s: Settings) { saveSettings(s, this.s); this.s = s; this.apply(); this.on.settings({ ...s }); }

  friends() { if (this.rooms || !this.on.friend) return; this.rooms = true; this.refreshMenu(); }
  private crowd() {
    const e = h('p', 'online'), t = new Txt(); e.append(t.node);
    return {
      el: e,
      live: () => {
        const c = this.count, v = this.seek?.view;
        t.set(v && seeks(v) && v.online ? crowd(v) : !c.online ? '' : `${c.online.toLocaleString('zh-CN')} 人在线${c.looking ? ` · ${c.looking.toLocaleString('zh-CN')} 人匹配中` : ''}`);
      },
    };
  }
  private get racers() { const v = this.seek?.view, n = this.count.looking; return v && seeks(v) ? '匹配中 ' + waited(v.time) : n ? `${n.toLocaleString('zh-CN')} 人匹配中` : ''; }
  private toRace: Item = { id: 'online', label: '联机双人对战', run: () => { const v = this.seek?.view; if (v && seeks(v)) this.look(); else if (this.test || this.driver.entered) this.open(this.onlinePage()); else this.open(this.entryPage(true, () => this.open(this.onlinePage()), '进入联机大厅')); } };

  private menuPage(s: HudState, at?: string | null): Page {
    const people = this.crowd(), mode = getGameMode(), modeSpec = GAME_MODES[mode], ai = mode === 'rally' ? this.ai : null;
    const carSwatch = h('i', 'car-swatch'), carInfoTxt = new Txt();
    const syncCarBanner = () => {
      const sp = getCarSpec();
      carSwatch.style.background = sp.livery.body;
      carSwatch.style.borderColor = sp.livery.stripes;
      carInfoTxt.set(`${sp.fullName} · ${sp.tagline}`);
    };
    syncCarBanner();

    // 1-click Mode Pill Tabs in Header (拉力 / 街机 / 直达阿尔卑斯 24 公里极速公路)
    const modeTabs = h('div', 'mode-tabs');
    for (const mId of MODE_ORDER) {
      const ms = GAME_MODES[mId];
      const btn = h('button', 'mode-tab' + (mId === mode ? ' on' : ''), `${ms.icon} ${ms.label}`);
      btn.type = 'button';
      btn.dataset.mode = mId;
      btn.addEventListener('mousedown', e => e.preventDefault());
      btn.addEventListener('click', () => {
        if (getGameMode() === mId) return;
        setGameMode(mId, true);
        this.refreshMenu('start');
      });
      modeTabs.append(btn);
    }
    const alpineTab = h('button', 'mode-tab alpine', '🏔️ 极速公路 · 24公里');
    alpineTab.type = 'button';
    alpineTab.title = '一键进入阿尔卑斯 24 公里高清公路竞速与计时赛';
    alpineTab.addEventListener('mousedown', e => e.preventDefault());
    alpineTab.addEventListener('click', () => { location.href = './f1/'; });
    modeTabs.append(alpineTab);

    const startLabel = mode === 'arcade'
      ? '开始街机挑战'
      : ai ? '开始 1 对 1 对决' : '开始拉力计时赛';
    const startNote = () => {
      const km = `${stageLengthKm()} 公里`;
      if (mode === 'arcade') return `28 秒检查点续命 · 漂移连击`;
      if (ai) return `${km} · 对决 #88 (${AI_TIERS[ai.tier].label})`;
      return `${km} · 中文领航员路书`;
    };
    const startItem: Item = {
      id: 'start',
      label: startLabel,
      note: startNote(),
      run: () => { if (this.test || this.driver.entered) this.on.start(); else this.open(this.entryPage(true)); },
    };

    const modeItem: Item = {
      id: 'mode',
      label: '玩法模式',
      note: `◀ ${modeSpec.icon} ${modeSpec.label} ▶`,
      run: () => { cycleGameMode(1, true); this.refreshMenu('mode'); },
      turn: d => { cycleGameMode(d > 0 ? 1 : -1, true); this.refreshMenu('mode'); },
    };

    const garageNote = () => { const sp = getCarSpec(); return `◀ ${sp.code} ${sp.name} ▶`; };
    const garageItem: Item = {
      id: 'garage',
      label: '实时换车车库',
      note: garageNote(),
      run: () => { cycleCar(1); syncCarBanner(); list.note(list.items.indexOf(garageItem), garageNote()); },
      turn: d => { cycleCar(d > 0 ? 1 : -1); syncCarBanner(); list.note(list.items.indexOf(garageItem), garageNote()); },
    };

    const tierNote = () => { const t = AI_TIERS[ai!.tier]; return `◀ ${t.zh} · #88 银焰对手 ▶`; };
    const aiItems: Item[] = mode !== 'rally' ? [] : ai
      ? [
          {
            id: 'aitier',
            label: '对手难度',
            note: tierNote(),
            run: () => { ai.cycle(1); list.note(list.items.findIndex(q => q.id === 'aitier'), tierNote()); list.note(0, startNote()); },
            turn: d => { ai.cycle(d > 0 ? 1 : -1); list.note(list.items.findIndex(q => q.id === 'aitier'), tierNote()); list.note(0, startNote()); },
          },
          { id: 'vsai', label: '1 对 1 同屏对决', note: '已开启 · 点击切回单人', run: () => ai.leave() },
        ]
      : (this.on.vsAi ? [{ id: 'vsai', label: '1 对 1 智能对决', note: '同屏竞速 #88 银焰对手', run: () => this.on.vsAi!() }] : []);

    const weatherNote = () => { const w = getWeatherPreset(); return `◀ ${w.icon} ${w.label} ▶`; };
    const lengthNote = () => { const l = getStageLaps(); return `◀ ${l} 圈 · ${stageLengthKm(l)} 公里 · 8.8 米宽道 ▶`; };
    const weatherItem: Item = {
      id: 'weather',
      label: '动态天气',
      note: weatherNote(),
      run: () => { cycleWeather(1); list.note(list.items.indexOf(weatherItem), weatherNote()); },
      turn: d => { cycleWeather(d > 0 ? 1 : -1); list.note(list.items.indexOf(weatherItem), weatherNote()); },
    };
    const lengthItem: Item = {
      id: 'laps',
      label: '赛段长度',
      note: lengthNote(),
      run: () => { cycleStageLaps(1); list.note(list.items.indexOf(lengthItem), lengthNote()); list.note(0, startNote()); },
      turn: d => { cycleStageLaps(d > 0 ? 1 : -1); list.note(list.items.indexOf(lengthItem), lengthNote()); list.note(0, startNote()); },
    };

    const bestNote = mode === 'arcade'
      ? (getArcadeBestScore() > 0 ? `${getArcadeBestScore().toLocaleString('zh-CN')} 分` : '')
      : (s.best ? clock(s.best, 2, true) : '');

    const alpineCircuitItem: Item = {
      id: 'alpine',
      label: '🏔️ 极速公路',
      note: '24 公里 · 公路竞速 / 计时赛 ▶',
      run: () => { location.href = './f1/'; },
    };

    const list: List = new List([
      startItem,
      alpineCircuitItem,
      modeItem,
      garageItem,
      ...aiItems,
      weatherItem,
      lengthItem,
      ...(this.rooms && !ai && mode === 'rally' ? [this.toRace] : []),
      { id: 'times', label: '历史最佳', note: bestNote, run: () => this.open(this.timesPage()) },
      { id: 'driver', label: '车手登记', note: ' ', run: () => this.open(this.entryPage(!this.test && !this.driver.entered)) },
      { id: 'settings', label: '画面与设置', run: () => this.open(this.settingsPage()) },
      { id: 'controls', label: '操作说明', run: () => this.open(this.controls()) },
    ], 620, 56);

    const about = h('button', 'tocredits', '关于游戏');
    about.type = 'button';
    about.addEventListener('mousedown', e => e.preventDefault());
    about.addEventListener('click', () => this.open(this.plain('credits plate', creditsPage())));

    if (at) {
      const k = list.items.findIndex(q => q.id === at || q.label === at);
      if (k >= 0) list.select(k, false);
    }

    const carSpecLine = h('p', 'car-spec-bar', carSwatch, h('span', '', carInfoTxt.node));
    const header = h('header', 'menu-head',
      h('h1', 'brand-title', BRAND.title, h('em', 'brand-tag', BRAND.sub)),
      modeTabs,
      h('p', 'mode-desc', modeSpec.desc),
      carSpecLine,
      h('p', 'touch', '已启用防误触缩放 · 滑条 / 按键 / 陀螺仪多模式触控'),
      people.el,
    );

    const page = this.side('menu', header, list, () => {}, [this.gpu ? slowGpuNote(this.gpu) : null], [about, ...this.full()]);
    const open = page.open;
    page.el.querySelector('.hints')!.append(
      hint('← →', '切换选项', '摇杆'),
      about,
    );
    page.open = () => {
      const di = list.items.findIndex(q => q.id === 'driver');
      if (di >= 0) list.note(di, this.driver.entered ? this.driver.name : '点击登记');
      syncCarBanner();
      open();
    };
    page.live = () => {
      people.live();
      if (this.rooms && !ai && mode === 'rally') {
        const ri = list.items.findIndex(q => q.id === 'online');
        if (ri >= 0) list.note(ri, this.racers);
      }
    };
    page.live(s);
    return page;
  }

  // ---- online matchmaking & friend room
  private onlinePage(): Page {
    const people = this.crowd();
    const rows = (): Item[] => {
      const n = this.count.looking;
      return [
        { label: '随机匹配对手', note: n ? `与在线车手实时匹配（当前 ${n.toLocaleString('zh-CN')} 人正在匹配）` : '自动匹配正在寻找对决的在线车手', run: () => this.look() },
        { label: '创建好友房间', note: '生成专属对决链接，发送给好友即可同场竞速', run: () => { this.road(); this.on.friend!(this.touch); } },
        { id: 'touch', label: '碰撞规则', note: means(this.touch), run: () => pick(Switch.turned(PLACES, this.touch, 1, true)), turn: d => pick(Switch.turned(PLACES, this.touch, d)), size: [1130, 116, 20] },
        ...(talk ? [{ ...talk.item(true), size: [1130, 116, 0] as const }] : []),
      ];
    };
    const pick = (t: Contact) => { saveContact(this.touch = t); way.set(t); };
    const way = new Switch(PLACES, pick), talk = this.voice && new VoiceEntry(this.voice);
    way.set(this.touch);
    const myBadge = getCarSpec().badge;
    const list = new List(rows(), 1130, 176, it => (it.id === 'touch' ? way.el : it.id ? talk!.el : discs(myBadge, it.label === '创建好友房间' ? RIVAL_SPEC.badge : '?')));
    const page = this.side('online', h('header', '', h('h1', '', '联机双人对战'), people.el, h('p', 'touch', '已支持触屏与外设控制器联机竞速')), list, () => this.close(), [], [...this.full()]);
    list.el.classList.add('roads');
    page.el.querySelector('.hints')!.append(this.backHint());
    page.live = () => { people.live(); talk?.live(); list.set(rows()); };
    page.live(this.last!);
    return page;
  }

  private look() {
    const S = this.seek!; tune();
    if (!seeks(S.view)) S.start(this.driver.name, this.touch);
    if (this.pages.some(q => q.name === 'search')) return;
    const p = this.phase;
    const page: Page = new SearchPage({
      seek: S, me: this.driver.name, contact: this.touch, map: this.map,
      drive: () => (p === 'pause' ? this.on.resume() : p === 'finish' ? this.on.restart() : this.on.start()),
      stop: () => { S.stop(); this.drop(page); },
    });
    this.open(page);
  }

  private was = 'off'; private asks: Page | null = null; private at = 0;
  private hunt() {
    const S = this.seek, v = S?.view; if (!S || !v) return;
    const is = v.state, was = this.was, top = this.pages.at(-1); this.was = is;
    this.hud.quest.set(is === 'looking' || is === 'line' ? `正在匹配对手 · ${waited(v.time)}` : '');
    if (is !== was) {
      if (is === 'found') this.bell();
      if (is === 'go') { this.road(); keepName(v.room, v.name); }
      if (is === 'off') this.drop(this.pages.find(q => q.name === 'search'));
      if (is === 'off' && v.news === 'silent') this.ask();
    }
    if (is === 'found' && !v.me && !this.due && !this.asks) {
      if (top?.name === 'search') { if (!document.hidden) S.yes(); } else this.ask();
    }
  }

  private ask() {
    const S = this.seek!, v = S.view, who = v.name, bar = new Rest(), mark = new Mark(), marked = new Flag(mark.el, 'on'), title = new Txt(), text = new Txt(), a = h('h1'), b = h('p');
    a.append(fitted(h('bdi', '', who), who, 1.04, 9), h('br'), title.node); b.append(text.node);
    if (this.asks) this.drop(this.asks);
    const stopped = this.phase === 'pause' && performance.now() - this.at < 500;
    const end = () => { this.asks = null; this.drop(page); };
    const on = () => { end(); if (stopped && this.phase === 'pause') this.on.resume(); };
    const is = () => (v.state === 'found' ? 'asks' : v.state === 'off' ? 'silent' : 'lost');
    const items = (): Item[] => ({
      asks: [{ label: '立即应战', run: () => { end(); this.look(); S.yes(); } }, { label: '暂不应战', run: () => { S.stop(); on(); } }],
      lost: [{ label: '继续驾驶', run: on }, { label: '停止匹配', run: () => { S.stop(); on(); } }],
      silent: [{ label: '重新匹配', run: () => { end(); this.look(); } }, { label: '关闭提示', run: end }],
    })[is()];
    const hisBadge = v.side ? getCarSpec().badge : RIVAL_SPEC.badge;
    const list = new List(items());
    const page: Page = this.side('asked', h('header', '', h('b', 'number his', hisBadge), a, b, mark.el, bar.el), list, () => items()[1].run());
    page.live = () => {
      const k = is(); if (k !== 'asks' && v.state === 'go') return;
      if (list.set(items())) this.guard = performance.now() + 500;
      page.el.dataset.is = k;
      title.set(k === 'asks' ? '向你发起对决挑战' : k === 'lost' ? '已离开匹配队列' : '曾向你发起对决');
      text.set(k === 'asks' ? (this.phase === 'pause' ? '当前赛段已自动暂停，等待你的决定。' : '已为你匹配到在线竞速对手。') : k === 'lost' ? '系统正在继续为你寻找下一位对手。' : '由于超时未确认，本次匹配已自动结束。');
      bar.set(k === 'asks' ? v.left : 0);
      const both = agreed(this.touch, v);
      marked.set(k === 'asks' && !!both && both !== 'auto');
      mark.set(both === 'on');
    };
    this.asks = page; page.live(this.last!); this.guard = performance.now() + 800; this.open(page);
  }

  // ---- online race room
  private cover: { page: Page; is: string } | null = null;
  private station() {
    const R = this.race!, v = R.seek.view, idle = !this.isReady || this.phase === 'menu' || this.phase === 'finish';
    const is = !idle ? '' : R.away ? 'away' : seeks(v) ? (this.isReady ? 'search' : '') : v.news === 'silent' && !R.code ? 'silent' : R.link === 'full' ? 'full' : '';
    if (v.state === 'found' && this.was !== 'found') this.bell();
    this.was = v.state;
    if (is === (this.cover?.is ?? '')) return;
    if (this.cover) { const p = this.cover.page; this.cover = null; this.drop(p); }
    if (!is) return;
    const page = is === 'search' ? this.nextPage(R) : this.closedPage(R, is as 'away');
    this.cover = { page, is }; this.open(page);
  }

  private nextPage(R: RaceDesk): Page {
    const m = this.mate, o = { seek: R.seek, me: this.driver.name, contact: null, map: this.map, drive: null, stop: () => R.leave() };
    const page = m?.big && m.lights && this.phase === 'menu' ? new SearchPage(o, m.big, m.lights, true) : new SearchPage(o);
    if (m) m.big = m.lights = null;
    return page;
  }

  private closedPage(R: RaceDesk, is: 'away' | 'full' | 'silent'): Page {
    const sheet = is === 'full' ? new FullList(R) : null, a = new Txt(), b = new Txt(), p = (t: Txt) => { const e = h('p'); e.append(t.node); return e; };
    const other: Item[] = [{ label: '随机匹配对手', run: () => R.next() }, { label: '新建专属房间', run: () => R.fresh(this.touch) }, { label: '返回单人模式', run: () => R.leave() }];
    const list = new List(is === 'away' ? [{ label: '重新回到房间', run: () => R.back() }, ...other] : is === 'silent' ? [{ ...other[0], label: '重新开始匹配' }, ...other.slice(1)] : [other[1], other[0], other[2]]);
    const page = this.side('closed', h('header', '', h('div', 'tape'), h('h1', '', is === 'full' ? '当前房间已满员' : is === 'away' ? '因长时间未操作已让出车位' : '匹配超时未确认'), p(a), p(b)), list, () => {}, [sheet?.el ?? null], [...this.full()]);
    page.live = () => {
      sheet?.update(this.driver.name);
      a.set(is === 'full' ? inside(R.full) : is === 'away' ? '页面长时间处于后台，其他等候的车手已替补进入房间。' : `${R.seek.view.name || '匹配对手'} 曾准备与你对决，但当前页面未及时响应。`);
      b.set(is === 'full' ? inLine(R.full) : is === 'away' ? '点击「重新回到房间」即可恢复排队或重返赛场。' : '本次匹配已结束。');
    };
    page.live(this.last!);
    return page;
  }

  private roomPage(R: RaceDesk): Page {
    const v = R.view, sheet = new StartList(R, this.voice), title = new Txt(), text = new Txt(), a = h('h1'), b = h('p', 'now'), long = new Flag(a, 'long'), bad = new Flag(b, 'bad'), bar = new Rest(), copy = new Copy(R);
    const pick = (t: Contact) => { if (t === v.choice) return; saveContact(this.touch = t); sheet.field.chosen(t); R.touch(t); };
    const way = new Switch(PLACES, pick), talk = this.voice && new VoiceEntry(this.voice);
    const wait = (p: () => Page) => () => { if (v.starts) R.ready(false); this.open(p()); };
    a.append(title.node); b.append(text.node);
    const items = (): Item[] => {
      const nobody = v.there === 'nobody';
      const start: Item = v.other
        ? { id: 'reload', label: '刷新同步版本', run: () => location.reload() }
        : { id: 'ready', label: v.starts ? '立即发车' : v.me ? '取消准备' : '准备就绪', run: () => { if (v.me) R.ready(false); else if (this.test || this.driver.entered) R.ready(true); else this.open(this.entryPage(true)); } };
      return [
        ...(nobody ? [] : [start]),
        ...(v.starts ? [{ label: '暂停倒计时', run: () => R.ready(false) }] : []),
        ...(R.random ? [{ label: '更换下一位对手', run: () => R.next() }] : nobody ? [{ id: 'copy', label: copy.label, run: copy.run }] : []),
        { id: 'touch', label: '碰撞规则', run: () => pick(Switch.turned(PLACES, v.choice, 1, true)), turn: d => pick(Switch.turned(PLACES, v.choice, d)) },
        ...(talk ? [talk.item()] : []),
        ...(R.random ? [] : [{ label: '车手署名', note: this.driver.entered ? this.driver.name : '', run: () => this.open(this.entryPage(!this.test && !this.driver.entered)) }]),
        { label: '画面与设置', run: wait(() => this.settingsPage()) },
        { label: '操作说明', run: wait(() => this.controls()) },
        { label: '离开联机房间', run: () => R.leave() },
      ];
    };
    const list = new List(items(), 700, R.random ? 62 : 68, it => (it.id === 'touch' ? way.el : it.id === 'voice' ? talk!.el : key(it)));
    const page = this.side('menu', h('header', '', a, b, bar.el, h('p', 'touch', '已启用多模式触控与外设操控')), list, () => {}, [sheet.el, this.gpu ? slowGpuNote(this.gpu) : null], [...this.full()]);
    page.el.classList.add('room');
    const going = new Flag(page.el, 'going'); let was = v.there, me = v.me, undone = '';
    page.live = () => {
      if (v.there !== was) { if (was === 'nobody') this.bell(); was = v.there; undone = ''; }
      way.set(v.choice); talk?.live();
      const why = sheet.update(this.driver.name);
      if (why === 'he' || sheet.talks) this.bell();
      if (why && me && !v.me) undone = changed(why, v, apart(mateOf(R), this.driver.name, R));
      if (v.me) undone = ''; me = v.me;
      const o = orders(R, this.driver.name, undone);
      title.set(o.title); long.set(o.title.length > 10); text.set(o.text); bad.set(o.bad);
      const go = begun(R); going.set(go);
      if (go) this.guard = performance.now() + 150; else { bar.set(v.starts); if (list.set(items())) this.guard = performance.now() + 500; }
    };
    page.live(this.last!);
    return page;
  }

  private heldPage(s: HudState): Page {
    const R = this.race!, text = new Txt(), line = h('p'), talk = this.voice && new VoiceEntry(this.voice);
    line.append(text.node);
    const list = new List([
      { label: '返回驾驶', run: () => this.on.resume() },
      ...(talk ? [talk.item()] : []),
      { label: '画面与设置', run: () => this.open(this.settingsPage()) },
      { label: '操作说明', run: () => this.open(this.controls()) },
      { label: '放弃本局返回房间', run: () => R.lobby() },
    ], talk ? 700 : 500, 72, it => (it.id === 'voice' ? talk!.el : null));
    const page = this.side('pause', h('header', '', h('h1', '', '联机比赛进行中'), line), list, () => this.on.resume());
    page.el.classList.add('held');
    page.live = q => {
      talk?.live();
      const v = R.view, g = v.gap, name = apart(nameOf(v), this.driver.name, R);
      text.set(v.left ? `${name} 已退出本局比赛` : g === null ? '联机对战不会暂停，赛车仍在赛道中' : `${g > 0 ? '落后' : '领先'} ${name} ${clock(Math.abs(g))} 秒 · 剩余 ${distance(q.toGo, this.s.units)}`);
    };
    page.live(s);
    return page;
  }

  private resultPage(R: RaceDesk, s: HudState): Page {
    const v = R.view, c = new RaceCard(R, s, this.driver.name, this.map, this.s.units), ask = new Question(R, this.voice), title = new Txt(), text = new Txt(), a = h('h1'), b = h('p'), copy = new Copy(R), talk = this.voice && new VoiceEntry(this.voice);
    a.append(title.node); b.append(text.node);
    const items = (): Item[] => {
      const is = ask.is, gone = is === 'left' || is === 'no';
      const yes: Item = { id: 'yes', label: v.me ? '取消重赛准备' : is === 'new' || is === 'comes' ? '同意发车' : '再来一局', run: () => { tune(); R.ready(!v.me); } };
      const next: Item = { label: '匹配下一位对手', run: () => R.next() };
      const link: Item = { id: 'copy', label: copy.label, run: copy.run };
      return [
        ...(gone ? [] : [yes]),
        ...(R.random ? [next] : gone ? [link] : v.me ? [] : [{ label: '暂不重赛', run: () => R.decline() }]),
        ...(talk ? [talk.item()] : []),
        { label: '观看精彩回放', run: () => this.on.replay() },
        ...(R.random ? [] : [{ label: '返回房间大厅', run: () => R.lobby() }]),
        { label: '离开房间', run: () => R.leave() },
      ];
    };
    ask.update(this.driver.name);
    const list = new List(items(), 700, 56, it => (it.id === 'voice' ? talk!.el : key(it)));
    const page = this.side('finish', h('header', '', a, b), list, () => (R.random ? undefined : R.lobby()), [c.el]);
    page.el.insertBefore(ask.el, list.el);
    page.el.classList.add('rematch');
    const going = new Flag(page.el, 'going'); let was = ask.is, me = v.me, said = '';
    page.live = () => {
      const go = begun(R); going.set(go);
      if (go) { ask.update(this.driver.name); me = v.me; this.guard = performance.now() + 150; return; }
      talk?.live(); c.update();
      const [x, y] = c.words(), is = ask.update(this.driver.name);
      if (x !== said) { said = x; a.style.fontSize = ''; fitted(a, x, .86, this.el.classList.contains('narrow') ? 6.2 : 8.2, .4); }
      title.set(x); text.set(y);
      if (is !== was) { if (is === 'wants' || is === 'new') this.bell(); was = is; }
      if (ask.changed === 'he' || ask.talks) this.bell();
      if (list.set(items()) && v.me === me) this.guard = performance.now() + 500;
      me = v.me;
    };
    page.live(s);
    return page;
  }

  /** Offline 1v1 AI finish screen: side-by-side paper RaceCard + difficulty & weather switcher. */
  private aiResultPage(ai: AiDesk, s: HudState): Page {
    const fakeDesk = { side: 0, view: ai.view!, name: ai.name } as unknown as RaceDesk;
    const c = new RaceCard(fakeDesk, s, this.driver.name || '本方车手', this.map, this.s.units);
    const title = new Txt(), text = new Txt(), a = h('h1'), b = h('p'); a.append(title.node); b.append(text.node);
    const tierNote = () => { const t = AI_TIERS[ai.tier]; return `◀ ${t.zh} · #88 银焰 ▶`; };
    const wNote = () => { const w = getWeatherPreset(); return `◀ ${w.icon} ${w.label} ▶`; };
    const list: List = new List([
      { label: '再来一局', run: () => this.on.restart() },
      { label: 'AI 对手难度', note: tierNote(), run: () => { ai.cycle(1); list.note(1, tierNote()); }, turn: d => { ai.cycle(d > 0 ? 1 : -1); list.note(1, tierNote()); } },
      { label: '动态天气', note: wNote(), run: () => { cycleWeather(1); list.note(2, wNote()); }, turn: d => { cycleWeather(d > 0 ? 1 : -1); list.note(2, wNote()); } },
      { label: '观看精彩回放', run: () => this.on.replay() },
      { label: '返回主菜单', run: () => this.on.menu() },
      { label: '切回单人模式', run: () => ai.leave() },
    ], 540, 64);
    const page = this.side('finish', h('header', '', a, b), list, () => this.on.menu(), [c.el]);
    let said = '';
    page.live = () => {
      c.update();
      const [x, y] = c.words();
      if (x !== said) { said = x; a.style.fontSize = ''; fitted(a, x, .86, this.el.classList.contains('narrow') ? 6.2 : 8.2, .4); }
      title.set(x); text.set(y);
    };
    page.live(s);
    return page;
  }

  private timesPage(mark: Entry | null = null): Page { this.table(); return new TimesPage({ map: this.map, units: this.s.units, mark, driver: this.driver, scores: this.scores, back: this.backHint(), close: () => this.close() }); }
  private table() { if (this.scores.board < 0 && this.board) this.scores.board = this.board(); }

  private entryPage(first: boolean, then?: () => void, text?: string): Page {
    if (first) this.guard = performance.now() + 500;
    const spec = getCarSpec(), mode = GAME_MODES[getGameMode()], w = getWeatherPreset();
    return new EntryForm(
      this.driver,
      first,
      [
        ['当前座驾', `${spec.code} ${spec.name}`],
        ['竞赛模式', `${mode.icon} ${mode.label}`],
        ['赛段天气', `${stageLengthKm()} km · ${w.label}`],
      ],
      {
        text: text ?? (this.race ? '准备就绪' : undefined),
        save: name => {
          this.driver = { ...this.driver, name, entered: true };
          if (!this.test) saveDriver(this.driver);
          this.race?.called(name);
        },
        go: () => {
          if (then) { this.close(); then(); return; }
          if (first && !this.race) { this.on.start(); return; }
          this.close();
          if (first) this.race!.ready(true);
        },
        back: () => this.close(),
      },
      this.el.dataset.input !== 'touch',
      this.scores.any ? () => this.scores.remove(this.driver.id) : undefined,
    );
  }

  private pausePage(s: HudState): Page {
    const people = this.crowd();
    const modeLabel = GAME_MODES[(s.mode ?? getGameMode()) as GameModeId].label;
    const items = (): Item[] => {
      const v = this.seek?.view, on = !!v && seeks(v);
      return [
        { label: '继续比赛', run: () => this.on.resume() },
        { label: '重新发车', run: () => this.on.restart() },
        ...(on ? [{ label: '停止联机匹配', note: waited(v.time), run: () => this.seek!.stop() }] : []),
        { label: '画面与设置', run: () => this.open(this.settingsPage()) },
        { label: '操作说明', run: () => this.open(this.controls()) },
        { label: '返回主菜单', run: () => this.on.menu() },
      ];
    };
    const list = new List(items(), 500, 70);
    const sub = s.mode === 'arcade' && s.arcade
      ? `${modeLabel} · 倒计时 ${s.arcade.timeLeft.toFixed(1)} 秒 · 总分 ${s.arcade.score.toLocaleString('zh-CN')}`
      : `${modeLabel} · 已用时 ${clock(s.time, 1, true)} · 剩余 ${distance(s.toGo, this.s.units)}`;
    const page = this.side('pause', h('header', '', h('h1', '', '比赛已暂停'), h('p', '', sub), people.el), list, () => this.on.resume(), [this.gpu ? slowGpuNote(this.gpu) : null]);
    page.live = () => { people.live(); list.set(items()); };
    page.live(s);
    return page;
  }

  private send(s: HudState) {
    const r = s.result; this.world = null;
    if (!r || r.driver === 'computer' || r.arcadeTimedOut || r.mode === 'arcade' || this.test || this.race || this.ai) return;
    this.table();
    this.world = this.scores.send(r, this.driver.id, this.driver.name, this.s.gearbox, this.s.steeringHelp);
  }

  private known(s: HudState) { const r = s.result, e = this.entry; return !!r && !!e && r.time === e.time && r.topSpeed === e.topSpeed; }

  private finish(s: HudState) {
    const r = s.result, again = this.known(s); this.due = 0;
    if (r && !again) {
      this.entry = { time: r.time, splits: [...r.splits], penalties: r.penalties, topSpeed: r.topSpeed, gearbox: this.s.gearbox, date: Date.now(), name: this.driver.name, help: this.s.steeringHelp, car: r.carCode };
      if (r.driver !== 'computer' && !r.arcadeTimedOut && !this.race) addEntry(this.entry);
    }
    if (this.race && r) { const page = this.resultPage(this.race, s); page.el.classList.toggle('fresh', !again); if (!again) this.guard = performance.now() + 800; this.open(page); return; }
    if (this.ai && this.ai.view && r && (r.mode ?? 'rally') === 'rally') { const page = this.aiResultPage(this.ai, s); page.el.classList.toggle('fresh', !again); if (!again) this.guard = performance.now() + 800; this.open(page); return; }
    const c = card(s, this.map, this.s.units, r?.driver === 'computer' ? 'AI 自动演示' : this.driver.name, !!this.world);
    void this.world?.then(() => {
      const b = this.scores.table, t = r ? cut(r.time) : 0, best = this.scores.best(this.driver.name), tag = this.scores.tag(this.driver.id, this.driver.name);
      if (!b) return c.world(null);
      const known = best !== null && best < t, w = standing(b, known ? best : t, tag);
      c.world(w, known);
    });
    let copied = '复制成绩单';
    const say = (t: string) => { copied = t; setTimeout(() => { copied = '复制成绩单'; }, 1600); };
    const items = (): Item[] => [
      { label: '再来一局', run: () => this.on.restart() },
      ...(this.rooms && this.racers ? [{ ...this.toRace, note: this.racers }] : []),
      { label: '观看精彩回放', run: () => this.on.replay() },
      { id: 'copy', label: copied, run: () => { (navigator.clipboard?.writeText(c.text) ?? Promise.reject()).then(() => say('已复制到剪贴板'), () => say('当前环境不支持复制')); } },
      { label: '历史最佳排行榜', run: () => this.open(this.timesPage(this.entry)) },
      { label: '返回主菜单', run: () => this.on.menu() },
    ];
    const list = new List(items(), 500, 68);
    const page = this.side('finish', null, list, () => this.on.menu(), [c.el]);
    page.live = () => { list.set(items()); };
    page.el.classList.toggle('fresh', !again);
    if (!again) this.guard = performance.now() + 800;
    this.open(page);
  }

  private side(name: string, title: Node | null, list: List, back: () => void, extra: (Node | null)[] = [], links: HTMLElement[] = []): Page {
    let on: HTMLElement | null = null;
    const last = () => list.items.length - 1, to = (i: number) => links[i]?.focus({ preventScroll: true });
    list.el.addEventListener('focusin', () => { on = null; });
    for (const l of links) { l.onfocus = () => { on = l; list.el.classList.add('away'); }; l.onblur = () => list.el.classList.remove('away'); }
    const nav = (n: Nav) => {
      const at = links.indexOf(document.activeElement as HTMLElement), k = at + (n === 'up' ? -1 : 1);
      if (n === 'back') back();
      else if (at < 0 && (n === 'left' || n === 'right') && list.items[list.index].turn) return list.nav(n);
      else if (at >= 0) {
        if (n === 'ok') links[at].click();
        else if (n === 'left') list.select(list.index);
        else if (n !== 'right') { if (links[k]) to(k); else list.select(k < 0 ? last() : 0); }
      } else if (links.length && n === 'down' && list.index === last()) to(0);
      else if (links.length && ((n === 'up' && !list.index) || n === 'right')) to(n === 'up' ? links.length - 1 : 0);
      else return list.nav(n);
      return true;
    };
    return {
      name,
      el: h('section', 'page side ' + name, title, list.el, h('footer', 'hints', hint('↑ ↓', '上下选择', '摇杆'), hint('Enter', '确认', 'A')), ...extra, ...links.filter(l => !l.classList.contains('tocredits'))),
      open: () => { if (on) on.focus({ preventScroll: true }); else list.select(list.index); },
      nav,
    };
  }

  private full() { return document.fullscreenEnabled ? [fullButton(() => this.on.fullscreen())] : []; }
  private settingsPage(): Page {
    const help = h('p', 'help'), rows = new SettingsRows(this.s, s => this.change(s), r => { help.textContent = r.help; }, this.voice ? [] : VOICE_ROWS);
    return {
      name: 'settings',
      el: h('section', 'page plate settings', h('header', '', h('h2', '', '画面与驾驶设置'), help), longer(h('div', 'body', rows.el)), h('footer', 'hints', hint('↑ ↓', '选择设置项', '摇杆'), hint('← →', '调节数值', '摇杆'), this.backHint())),
      open: () => rows.select(rows.index),
      nav: n => n === 'back' ? (this.close(), true) : rows.nav(n),
    };
  }
  private controls(): Page { return this.plain('controls plate', controlsPage(!!this.race, this.voice ? voiceKeys(this.voice.view) : [])); }
  private plain(cls: string, body: HTMLElement): Page {
    const footer = h('footer', 'hints', this.backHint());
    if (cls === 'controls plate') {
      const wheel = h('button', 'wheel-link', hint('W', '校准外设方向盘'));
      wheel.onclick = () => this.open(wheelPage(() => this.close()));
      footer.append(wheel);
    }
    const el = h('section', 'page ' + cls, longer(body), footer); el.tabIndex = -1;
    return { name: cls.split(' ')[0], el, open: () => el.focus({ preventScroll: true }), nav: n => { if (n === 'back' || n === 'ok') this.close(); return true; } };
  }
  private backHint() { const e = h('button', 'back', hint('Esc', '返回', 'B')); e.type = 'button'; e.tabIndex = -1; e.addEventListener('click', () => this.close()); return e; }

  // ------------------------------------------------------------------ input
  private device(pad: boolean) { const n = pad ? 'pad' : 'keys'; if (this.el.dataset.input !== n) { this.el.dataset.input = n; this.hud.pad = pad; } }
  private plugged = () => this.device(true);
  private whole = () => { this.el.classList.toggle('whole', !!document.fullscreenElement); };
  private keydown = (e: KeyboardEvent) => {
    this.device(false); this.hud.touch(); const top = this.pages.at(-1); if (top instanceof EntryForm) return this.write(top, e); const n = KEYS[e.code], own = this.mine.has(e.code), stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (top?.name === 'wheel') {
      if (e.code === 'Escape') { stop(); if (!e.repeat) this.close(); }
      else if (e.repeat && (e.key === 'Enter' || e.code === 'Space')) stop();
      return;
    }
    if (top?.name === 'controls' && e.code === 'KeyW' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
      stop(); this.open(wheelPage(() => this.close())); return;
    }
    if (e.repeat && own && !top) return stop();
    if (e.metaKey || e.altKey || (e.ctrlKey && top)) return;
    if (!e.repeat && this.isReady && !this.dead) {
      if (e.code === 'KeyF') { stop(); this.mine.add(e.code); this.on.fullscreen(); return; }
      if (e.code === 'KeyH' && this.pages.length < 2) { stop(); this.mine.add(e.code); this.change({ ...this.s, hud: !this.s.hud }); return; }
    }
    if (!top && n && !this.isReady && !e.repeat && this.early(n)) { stop(); this.mine.add(e.code); return; }
    if (!top || !n) return; stop();
    const link = document.activeElement; if (n === 'ok' && link instanceof HTMLAnchorElement) { if (!e.repeat) { this.mine.add(e.code); link.click(); } return; }
    if (e.repeat && (!own || n === 'ok' || n === 'back')) return;
    this.mine.add(e.code); if (performance.now() > this.guard) top.nav(n);
  };
  private write(form: EntryForm, e: KeyboardEvent) {
    e.stopImmediatePropagation();
    const n = FORM[e.code] ?? (e.code === 'Space' && !form.writing ? 'ok' : undefined), command = e.metaKey || e.ctrlKey || e.altKey;
    if (e.isComposing || e.keyCode === 229) return;
    if (command || !n) { this.mine.add(e.code); if (!e.metaKey && !(e.ctrlKey && !e.altKey) && (e.key.length === 1 || e.code === 'Backspace')) form.write(); return; }
    e.preventDefault(); if (e.repeat && (!this.mine.has(e.code) || n === 'ok' || n === 'back')) return; this.mine.add(e.code); if (performance.now() > this.guard) form.nav(n);
  }
  private early(n: Nav) { if (n === 'ok') return this.load.ok(); if (n === 'back' && this.race && seeks(this.race.seek.view)) { this.race.leave(); return true; } return false; }
  private keyup = (e: KeyboardEvent) => { if (this.mine.delete(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); } };
  private pointer = () => { this.moved = performance.now(); this.hud.touch(); };

  private buttons(): Set<Nav> {
    const down = new Set<Nav>();
    for (const g of navigator.getGamepads?.() ?? []) {
      if (!g) continue;
      for (const i in PAD) if (g.buttons[+i]?.pressed) down.add(PAD[i]);
      if (isWheel(g)) continue;
      const x = g.axes[0] ?? 0, y = g.axes[1] ?? 0;
      if (Math.abs(y) > .6 && Math.abs(y) > Math.abs(x)) down.add(y < 0 ? 'up' : 'down');
      else if (Math.abs(x) > .6) down.add(x < 0 ? 'left' : 'right');
    }
    return down;
  }
  private pad() {
    const page = this.pages.at(-1);
    if (page?.update) { page.update(); return; }
    const now = performance.now(), down = this.buttons(), before = this.held; this.held = down; if (down.size) this.device(true);
    for (const n of down) {
      const first = !before.has(n);
      if (first || (now > this.repeatAt && n !== 'ok' && n !== 'back')) {
        this.repeatAt = now + (first ? 400 : 110);
        if (now > this.guard) { if (page) page.nav(n, true); else if (!this.isReady && first) this.early(n); }
        return;
      }
    }
  }

  private resize = () => {
    const w = innerWidth, narrow = w < 760 && innerHeight > w * 1.35, k = Math.min(w / 1920, innerHeight / 1080);
    const u = narrow ? Math.min(w / 760, innerHeight / 1600) : Math.min(w / 1800, Math.max(12, Math.round(k * 24)) / 24);
    document.documentElement.style.fontSize = 100 * u + 'px';
    this.el.classList.toggle('narrow', narrow);
    this.el.classList.toggle('tight', w / u < 1420);
    this.el.classList.toggle('slim', w / u < 1915);
    this.el.classList.toggle('high', innerHeight / u > 1230);
    this.el.classList.toggle('low', !narrow && innerHeight / u < 1072);
    this.el.classList.toggle('short', !narrow && innerHeight / u < 940);
  };
}
