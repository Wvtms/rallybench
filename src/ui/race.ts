/** Online & 1v1 AI duel interface components: loading mate, start list, HUD rival gap line, side-by-side duel RaceCard, and rematch sheet. */
import { getCarSpec, RIVAL_SPEC } from '../game/garage';
import type { RaceView } from '../game/race';
import type { LinkState } from '../net/link';
import type { Seeker } from '../net/seek';
import type { VoiceDesk } from '../net/voice';
import type { HudState } from '../types';
import type { Contact } from '../net/contact';
import { BRAND } from './author';
import { Field, Mark, type Change } from './contact';
import { Flag, Txt, h } from './dom';
import { clock, delta, distance, speed, type Units } from './format';
import { Lights } from './lights';
import type { StageMap } from './map';
import { figures, inked, type LoadMate } from './pages';
import { paper } from './paper';
import type { BigMap } from './roadmap';
import { Quest, seeks } from './seek';
import { VoiceField, VoiceSign } from './voice';
import { Plate, hint, keys } from './widgets';

export interface Full { readonly names: readonly string[]; readonly racing: boolean; readonly ahead: number }
export interface RaceDesk {
  readonly random: boolean; readonly seek: Seeker;
  readonly full: Full | null; readonly away: boolean; back(): void;
  readonly waiting: number;
  decline(): void; next(): void; fresh(contact?: Contact): void; touch(choice: Contact): void;
  readonly code: string; readonly address: string;
  readonly link: LinkState; readonly side: number; readonly state: 'lobby' | 'go' | 'race' | 'over'; readonly view: RaceView;
  readonly far: number; readonly name: string; loads(part: number): void;
  ready(on: boolean): void; lobby(): void; leave(): void; called(name: string): void;
}

/** Dynamic car badges by side: player's chosen garage car vs #88 Silver Flame rival. */
export const raceNumbers = (): [string, string] => [getCarSpec().badge, RIVAL_SPEC.badge];

export const nameOf = (v: RaceView) => v.rival || v.name || '竞速对手';
export const mateOf = (d: RaceDesk) => d.name || (d.random ? '匹配对手' : '好友车手');
export const apart = (name: string, me: string, d: RaceDesk) => {
  const nums = raceNumbers();
  return name.toLowerCase() === me.toLowerCase() ? `#${nums[d.side ? 0 : 1]} 车手` : name;
};
export const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export class Copy {
  label = '复制房间链接'; private timer = 0;
  constructor(private desk: RaceDesk, private changed: () => void = () => {}) {}
  run = () => {
    const say = (t: string) => { this.label = t; this.changed(); };
    (navigator.clipboard?.writeText(this.desk.address) ?? Promise.reject()).then(() => say('链接已复制'), () => say('当前环境不支持自动复制'));
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => say('复制房间链接'), 1800);
  };
}

let ruler: CanvasRenderingContext2D | null = null;
export function fitted<T extends HTMLElement>(e: T, t: string, size: number, room: number, least = .5): T {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = "700 100px Trollvei, 'PingFang SC', 'Microsoft YaHei', sans-serif";
  const w = ruler.measureText(t).width / 100 * size;
  if (w > room) e.style.fontSize = Math.max(room / w, least) * size + 'rem';
  return e;
}
const named = (t: string, n: number, size: number, room: number): HTMLElement => fitted(inked(h('bdi', '', t), n), t, size, room);

class Cell {
  readonly el: HTMLElement; private last = '\0';
  constructor(cls: string, private make: (t: string) => Node | string = t => t) { this.el = h('span', cls); }
  set(t: string) { if (t === this.last) return; this.last = t; this.el.replaceChildren(...(t ? [this.make(t)] : [])); }
}
const answer = (yes: string[], no: string[] = []) => (t: string) => (yes.includes(t) ? h('b', 'ok', t) : no.includes(t) ? h('b', 'ok not', t) : t);

// ------------------------------------------------------------------ the loading screen
const KEY = 'apexrally.opponent';
export const keepName = (room: string, name: string) => { try { sessionStorage.setItem(KEY, JSON.stringify([room, name])); } catch { /* ignore */ } };
const keptName = (room: string): string => { try { const [r, n] = JSON.parse(sessionStorage.getItem(KEY) ?? ''); return r === room && typeof n === 'string' ? n : ''; } catch { return ''; } };

export class Arrival implements LoadMate {
  readonly el: HTMLElement; readonly plate: Plate; private quest: Quest; private shown = 0; private free: Flag; big: BigMap | null = null; lights: Lights | null = null; private who = '';
  constructor(private desk: RaceDesk) {
    const label = h('span', '', '复制房间链接'), b = h('button', 'tolink', label, keys('Enter')), copy = this.copy = new Copy(desk, () => { label.textContent = copy.label; });
    b.type = 'button'; b.addEventListener('mousedown', e => e.preventDefault()); b.addEventListener('click', () => this.ok());
    this.quit.addEventListener('click', () => { if (seeks(desk.seek.view)) desk.leave(); });
    this.plate = new Plate('mate', b); this.el = this.plate.el; this.quest = new Quest(this.plate); this.free = new Flag(this.el, 'free');
    if (desk.random && desk.code) this.who = keptName(desk.code);
  }
  private copy: Copy; readonly quit = h('div', 'hints quit', hint('Esc', '停止匹配', 'B')); private looks = new Flag(this.quit, 'on');
  get numbers() {
    const nums = raceNumbers();
    const k = (seeks(this.desk.seek.view) ? this.desk.seek.view.side : this.desk.side) ? 1 : 0;
    return [nums[k], nums[1 - k]] as const;
  }
  private get here() { return this.desk.link === 'linked'; }
  get met() { return this.here || !!this.who || !!this.lights?.met; }
  draws(big: BigMap) { this.big = big; }
  tick(dt: number) {
    if (!this.big) return;
    const d = this.desk, v = d.seek.view, at = d.link, no = this.numbers[1], his = this.big.his!;
    this.looks.set(seeks(v));
    if (seeks(v)) {
      this.lights ??= new Lights(this.big!); this.free.set(false);
      this.quest.tick(v, dt, no); this.lights.tick(v, dt);
      this.who = v.state === 'go' ? v.name : ''; this.el.dataset.link = 'seek'; return;
    }
    this.lights?.tick(v, dt); this.el.dataset.seek = '';
    const f = this.here ? d.far : 0, name = d.name || this.who || mateOf(d), comes = !this.here && d.random && at !== 'off';
    this.shown = f ? this.shown + (f - this.shown) * (1 - Math.exp(-dt * 5)) : 0;
    if (Math.abs(f - this.shown) < 5e-4) this.shown = f;
    his.pace = 5; his.target = f;
    this.free.set(at === 'alone' && !d.random); this.el.dataset.link = comes ? 'comes' : at;
    const say = (big: string, unit: string, a: string, b: string) => this.plate.set(no, big, unit, a, b, !this.here && !comes);
    if (this.here) say(String(Math.floor(this.shown * 100 + 1e-6)), '%', name, d.far < 1 ? '正在加载赛段资源…' : '已在房间内就绪');
    else if (at === 'off') say('', '', '连接中断', '正在尝试重连联机服务器…');
    else if (comes) say('', '', name, '正在进入房间…');
    else if (at === 'alone') say('', '', '等待好友加入', '复制房间链接发给好友即可同场对决');
    else say('', '', at === 'full' ? '房间已满员' : '', at === 'full' ? '当前已有两位车手在房间内' : '');
  }
  ok() { if (seeks(this.desk.seek.view) || this.desk.link !== 'alone' || this.desk.random) return false; this.copy.run(); return true; }
}

export const begun = (d: RaceDesk) => d.state === 'go' || d.state === 'race';

// ------------------------------------------------------------------ the room
export function orders(d: RaceDesk, me: string, undone = ''): { title: string; text: string; bad: boolean } {
  const v = d.view, name = apart(mateOf(d), me, d), here = v.there === 'here', say = (title: string, text: string, bad = false) => ({ title, text, bad });
  if (v.there === 'nobody') {
    if (d.link === 'off') return say('未连接服务器', '无法连接至联机节点，正在自动重试…', true);
    if (d.random) return say('对手正在进入', `${name} 已确认应战，正在加载赛段。`);
    return d.link === 'opening' ? say('正在创建房间', '联机房间初始化中，请稍候…') : say('邀请好友对决', '复制房间链接发送给好友，对方打开即可同屏发车。');
  }
  if (here && v.other) return say('游戏版本不一致', `${name} 的客户端版本不同，请双方刷新页面后重试。`, true);
  if (begun(d) || (v.me && v.ready)) return say('即将发车！', '请握紧方向盘，准备全油门起步！');
  if (!here) return say(`${name} 正在加载`, v.me ? '你已准备就绪，对方加载完成后立即发车。' : '对方正在加载赛段资源…');
  if (v.starts) return say(`${Math.ceil(v.starts)} 秒后发车`, `对决 ${name}，倒计时即将开始。`);
  if (undone && !v.me) return say('请重新确认准备', undone);
  return v.me ? say('你已准备就绪', `等待 ${name} 点击「准备就绪」。`) : v.ready ? say('轮到你准备了', `${name} 已准备就绪，等待你确认发车。`) : say('准备发车？', '双方均点击「准备就绪」后比赛立即开始。');
}

export class StartList {
  readonly el: HTMLElement; private rows: { no: Txt; name: Cell; is: Cell; mine: Flag; you: Flag }[]; readonly field = new Field(); private talk: VoiceField | null; talks = false; private wait = new Txt(); private code: Cell; private link: Cell;

  constructor(private desk: RaceDesk, voice: VoiceDesk | null) {
    paper(document.documentElement);
    const nums = raceNumbers();
    const rows = h('div', 'rows', h('span', 'th', '车号'), h('span', 'th', '车手'), h('span', 'th', '状态')), p = (cls: string, x: Txt) => { const e = h('p', cls); e.append(x.node); return e; };
    this.rows = nums.map((n, i) => {
      const no = new Txt(); no.set(n);
      const noEl = h('b', 'no'); noEl.append(no.node);
      const name = new Cell('name', t => named(t, i + 2, .42, 2.9)), is = new Cell('is', answer(['已就绪']));
      const line = h('div', 'line', noEl, name.el, is.el);
      rows.append(line);
      return { no, name, is, mine: new Flag(line, 'mine'), you: new Flag(line, 'you') };
    });
    this.code = new Cell('code', t => h('span', '', ...figures(t, 5)));
    this.link = new Cell('link');
    this.talk = voice && new VoiceField(voice);
    this.el = h('div', 'paper card startlist',
      h('header', '', h('div', '', h('h2', '', '发车名单'), h('p', '', `${BRAND.full} · ${BRAND.stage}`)), h('span', 'box', '1V1')),
      rows,
      this.field.el,
      this.talk?.el ?? null,
      h('div', 'room', h('div', '', h('small', '', '房间邀请链接'), this.link.el), this.code.el),
      p('wait', this.wait),
    );
  }

  update(me: string): Change {
    const nums = raceNumbers();
    this.rows[0].no.set(nums[0]);
    this.rows[1].no.set(nums[1]);
    const d = this.desk, v = d.view, k = d.side ? 1 : 0, own = this.rows[k], other = this.rows[1 - k], here = v.there === 'here', nobody = v.there === 'nobody', go = begun(d);
    own.mine.set(true); other.mine.set(false); own.you.set(true); other.you.set(false);
    own.name.set(me);
    own.is.set(v.me || go ? '已就绪' : v.ready ? '等你确认' : nobody ? '' : v.starts || (d.random && !here) ? '已在房内' : '未准备');
    other.name.set(nobody ? (d.random ? mateOf(d) : '') : mateOf(d));
    other.is.set(nobody ? (d.random ? '正在进入' : d.link === 'opening' || d.link === 'off' ? '' : '空位待加入') : !here ? `加载中 ${Math.floor(d.far * 100)}%` : v.ready || go ? '已就绪' : v.starts ? '已在房内' : '未准备');
    this.code.set(d.random ? '' : d.code);
    this.link.set(d.random ? '' : d.address.replace(/^https?:\/\/(www\.)?/, ''));
    this.el.classList.toggle('strangers', d.random);
    this.wait.set(d.waiting ? `另有 ${d.waiting} 位车手正在排队等候空位` : '');
    const name = apart(mateOf(d), me, d);
    this.talks = !!this.talk?.update(name);
    return this.field.update(v, name);
  }
}

export class FullList {
  readonly el: HTMLElement; private names: Cell[]; private is: Cell[]; private own = new Cell('name', t => named(t, 5, .42, 2.9)); private place = new Cell('is');
  constructor(private desk: RaceDesk) {
    paper(document.documentElement);
    const nums = raceNumbers();
    this.names = nums.map((_, i) => new Cell('name', t => named(t, i + 2, .42, 2.9)));
    this.is = nums.map(() => new Cell('is'));
    const rows = h('div', 'rows', h('span', 'th', '车号'), h('span', 'th', '车手'), h('span', 'th', '状态'));
    nums.forEach((n, i) => rows.append(h('div', 'line', h('b', 'no', n), this.names[i].el, this.is[i].el)));
    rows.append(h('div', 'line mine you', h('b', 'no', '–'), this.own.el, this.place.el));
    this.el = h('div', 'paper card startlist closed',
      h('header', '', h('div', '', h('h2', '', '发车名单（满员）'), h('p', '', `${BRAND.full} · ${BRAND.stage}`)), h('span', 'box', '1V1')),
      rows,
      h('div', 'tape'),
    );
  }
  update(me: string) {
    const f = this.desk.full;
    [0, 1].forEach(i => {
      this.names[i].set(f ? f.names[i] || '车手' : '');
      this.is[i].set(f ? (f.racing ? '比赛中' : '房间内') : '');
    });
    this.own.set(me);
    this.place.set(!f ? '' : f.ahead ? `前方排队 ${f.ahead} 人` : '下一顺位替补');
  }
}

export function inside(f: Full | null): string {
  const n = (f?.names ?? []).map(x => x || '车手');
  return n.length < 2 ? '当前房间已有两位车手。' : `${n[0]} 与 ${n[1]} 当前${f!.racing ? '正在赛道中对决。' : '已在房间内。'}`;
}
export function inLine(f: Full | null): string {
  const n = f?.ahead ?? 0;
  return n ? `有车手离开后将按序自动替补进入（你前面还有 ${n} 人排队）。` : '任意一位离开后你将作为第一顺位自动进入房间。';
}

// ------------------------------------------------------------------ after the race
export type Again = 'drives' | 'asked' | 'wants' | 'waiting' | 'go' | 'no' | 'left' | 'comes' | 'new';
export class Question {
  readonly el: HTMLElement; private title = new Cell('', t => fitted(h('bdi', '', t), t, .56, 6.1)); private text = new Txt(); private rows: { name: Cell; is: Cell; mine: Flag }[]; private field = new Field(); private talk: VoiceField | null; private gone = false; is: Again = 'asked'; changed: Change = ''; talks = false;
  constructor(private desk: RaceDesk, voice: VoiceDesk | null) {
    paper(document.documentElement);
    const nums = raceNumbers();
    const rows = h('div', 'rows'), p = h('p'); p.append(this.text.node);
    this.rows = nums.map((n, i) => {
      const name = new Cell('name', t => named(t, i + 6, .42, 3.05)), is = new Cell('is', answer(['同意重赛'], ['暂不重赛']));
      const line = h('div', 'line', h('b', 'no', n), name.el, is.el);
      rows.append(line);
      return { name, is, mine: new Flag(line, 'mine') };
    });
    this.talk = voice && new VoiceField(voice);
    this.el = h('div', 'paper question', h('header', '', h('h2', '', this.title.el), p), rows, this.field.el, this.talk?.el ?? null);
  }
  private kind(): Again {
    const v = this.desk.view;
    if (v.there === 'nobody') this.gone = true;
    if (begun(this.desk) || (v.me && v.ready && v.there === 'here')) return 'go';
    if (v.there === 'nobody') return 'left';
    if (v.there === 'loading') return 'comes';
    if (v.no) return 'no';
    if (v.ready) return this.gone ? 'new' : 'wants';
    if (v.me) return 'waiting';
    return this.gone ? 'new' : !v.result && !v.left ? 'drives' : 'asked';
  }
  update(me: string): Again {
    const d = this.desk, v = d.view, k = d.side ? 1 : 0, own = this.rows[k], other = this.rows[1 - k], is = this.is = this.kind(), was = apart(nameOf(v), me, d), now = apart(mateOf(d), me, d), left = is === 'left';
    own.mine.set(true); other.mine.set(false); own.name.set(me); other.name.set(left ? nameOf(v) : mateOf(d));
    own.is.set(v.me || is === 'go' ? '同意重赛' : left || is === 'no' || is === 'comes' ? '' : '等待表态…');
    other.is.set(is === 'go' || v.ready ? '同意重赛' : is === 'no' ? '暂不重赛' : left ? '已离开' : is === 'comes' ? `加载中 ${Math.floor(d.far * 100)}%` : is === 'drives' ? '仍在冲刺中' : is === 'new' && !v.ready ? '已在房内' : '考虑中…');
    const [title, text] = ({
      drives: ['再来一局？', v.me ? `${was} 冲线后将收到你的重赛邀请。` : '现在即可提前表态是否再来一局。'],
      asked: ['再来一局？', '双方均同意后立即重新发车。'],
      wants: [`${now} 邀请再战一局`, '点击同意后立即开始新一轮对决。'],
      waiting: ['等待对手确认…', `等待 ${now} 确认再来一局。`],
      go: ['即将重新发车！', '双方均已同意重赛。'],
      no: [`${now} 婉拒了重赛`, d.random ? '可点击匹配寻找下一位对手。' : '房间链接依然有效，其他好友可随时加入。'],
      left: [`${was} 已离开房间`, d.random ? '可点击匹配寻找下一位对手。' : '其他好友打开房间链接即可接替对决。'],
      comes: [`${d.name || '新对手'} 正在加入`, '对方正在加载赛段资源…'],
      new: [`${now} 已加入房间`, '并准备与你对决，点击同意立即发车。'],
    } satisfies Record<Again, [string, string]>)[is];
    this.title.set(title); this.text.set(text); this.el.dataset.is = is;
    this.changed = this.field.update(v, now);
    this.talks = !!this.talk?.update(now);
    return is;
  }
}

// ------------------------------------------------------------------ HUD rival gap line
const TOLD = 4;
export class RaceLine {
  readonly el = h('div', 'rival'); private gap = new Txt(); private who = new Txt(); private say = new Txt(); private on = new Flag(this.el, 'on'); private fast = new Flag(this.el, 'fast'); private mark = new Mark(); private told = new Flag(this.mark.el, 'told'); private gone = new Flag(this.mark.el, 'gone'); private voice = h('span', 'voice'); private sign: VoiceSign | null;
  constructor(voice: VoiceDesk | null) {
    const d = h('b', 'd'), n = h('span', 'n'), s = h('span', 'say');
    d.append(this.gap.node); n.append(this.who.node); s.append(this.say.node);
    this.el.append(d, n, this.voice, this.mark.el, s);
    this.sign = voice && new VoiceSign(voice);
    if (this.sign) this.voice.append(this.sign.el);
  }
  update(v: RaceView, t: number, drive: boolean, name = nameOf(v)) {
    const g = v.gap, alone = v.left, told = !drive || t < TOLD;
    this.on.set(true); this.mark.set(v.touch); this.told.set(told); this.gone.set(alone || (v.touch && !told));
    if (g === null || alone) {
      this.gap.set('');
      this.who.set(alone ? `${name} 已离开比赛` : name);
    } else {
      this.gap.set(delta(g));
      this.who.set((Math.abs(g) < .005 ? '并驾齐驱 · ' : g > 0 ? '落后 ' : '领先 ') + name + (v.fines ? `（+${v.fines.toFixed(0)} 秒罚时）` : ''));
      this.fast.set(g < 0);
    }
    this.sign?.update(name, told);
    this.say.set(v.silent && drive && !alone ? `暂未收到 ${name} 的同步信号` : '');
  }
}

// ------------------------------------------------------------------ 1v1 Duel Result Card
const later = (a: number, b: number) => { const n = (t: number) => Math.floor(t * 100 + 1e-6); return (n(a) - n(b)) / 100; };

export class RaceCard {
  readonly el: HTMLElement; private cells: Cell[] = []; private stamps: HTMLElement[]; private top: Cell[]; private k: number;
  constructor(private desk: RaceDesk, private s: HudState, private me: string, private map: StageMap | null, private units: Units) {
    paper(document.documentElement);
    const nums = raceNumbers();
    const k = this.k = desk.side ? 1 : 0, r = s.result!, n = Math.max(r.splits.length, map?.splits.length ?? 3);
    const rows = h('div', 'rows', h('span', 'th', '赛段计时点'));
    const col = (i: number) => (i === k ? 'mine' : 'his');
    this.stamps = nums.map(() => h('span', 'win'));
    nums.forEach((no, i) => rows.append(h('span', 'th head ' + col(i), h('b', 'no', no), named(i === k ? me : nameOf(desk.view), i + 3, .3, 2.05))));

    const line = (cls: string, label: string, note: string, mine: string, make: (t: string, q: number) => Node) => {
      const q = this.cells.length, his = new Cell('time his ' + cls, t => make(t, q + 5)), own = new Cell('time mine ' + cls, t => make(t, q));
      own.set(mine); this.cells.push(his);
      rows.append(h('span', 'name ' + cls, label, note ? h('small', '', note) : null), ...(k ? [his.el, own.el] : [own.el, his.el]));
    };
    const time = (t: string, q: number) => (/\d:/.test(t) ? h('span', '', ...figures(t, q)) : h('small', 'later', t));
    const plain = (t: string, q: number) => (t === '–' ? h('span', '', t) : inked(h('b', '', t), q));

    for (let i = 0; i < n; i++) {
      const segDist = map && map.splits[i] !== undefined ? distance(map.splits[i] - map.start, units) : '';
      line('', '分段 ' + (i + 1), segDist, r.splits[i] === undefined ? '–' : clock(r.splits[i], 2, true), time);
    }
    line('red', '罚时', '', r.penalties ? `+${r.penalties.toFixed(0)} 秒` : '–', plain);
    line('total', '冲线总计', '', clock(r.time, 2, true), time);

    const foot = (a: string, i: number) => { const c = new Cell('v', t => t); this.top[i] = c; return h('div', col(i), h('small', '', a), c.el, this.stamps[i]); };
    this.top = [];
    this.el = h('div', 'paper card duel',
      h('header', '', h('div', '', h('h2', '', '1v1 对决成绩单'), h('p', '', `${BRAND.full} · ${BRAND.stage}`)), h('span', 'box', '1V1')),
      rows,
      h('div', 'foot', h('div'), foot('最高车速', 0), foot('最高车速', 1)),
      h('footer', '', new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }), h('span', '', BRAND.full)),
    );
    this.top[k].set(`${speed(r.topSpeed, units)} ${units}`);
    this.update();
  }

  words(): [title: string, text: string] {
    const v = this.desk.view, q = v.result, r = this.s.result!, name = apart(nameOf(v), this.me, this.desk);
    if (!q) {
      if (v.left) return ['已冲线完赛', `${name} 已离开对决`];
      const togo = this.map ? Math.max(0, this.map.finish - v.progress * this.map.length) : 0;
      return ['已冲线完赛', v.silent ? `等待 ${name} 信号同步…` : `${name} 仍在冲刺中${togo > 0 ? ' · 剩余 ' + distance(togo, this.units) : ''}`];
    }
    const d = later(q.time, r.time);
    return !d ? ['毫秒级平局！', '双方完赛成绩精确到百分之一秒完全一致'] : d > 0 ? ['恭喜获胜！', `领先 ${name} ${d.toFixed(2)} 秒冲线`] : [`${name} 获胜`, `领先你 ${(-d).toFixed(2)} 秒冲线`];
  }

  update() {
    const v = this.desk.view, q = v.result, n = this.cells.length - 2;
    for (let i = 0; i < n; i++) this.cells[i].set(!q ? '' : q.splits[i] === undefined ? '–' : clock(q.splits[i], 2, true));
    this.cells[n].set(!q ? '' : q.penalties ? `+${q.penalties.toFixed(0)} 秒` : '–');
    this.cells[n + 1].set(q ? clock(q.time, 2, true) : v.left ? '已退出' : '行驶中…');
    this.top[1 - this.k].set(q ? `${speed(q.topSpeed, this.units)} ${this.units}` : '–');
    const d = q ? later(q.time, this.s.result!.time) : 0, best = !d ? -1 : d > 0 ? this.k : 1 - this.k;
    this.stamps.forEach((e, i) => { const on = i === best; if (on !== !!e.textContent) e.textContent = on ? '获胜' : ''; });
  }
}
