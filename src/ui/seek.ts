/** Online opponent matchmaking search UI, localized to Simplified Chinese. */
import { getCarSpec, RIVAL_SPEC } from '../game/garage';
import type { SeekView, Seeker } from '../net/seek';
import type { Contact } from '../net/contact';
import { agreed } from './contact';
import { Flag, Txt, h } from './dom';
import { Lights } from './lights';
import type { StageMap } from './map';
import { titleSign } from './pages';
import { BigMap } from './roadmap';
import { List, Plate, cap, enter, type Nav } from './widgets';

const LONG = 40, CUT = 3, NEWS = 7;
export const waited = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const seeks = (v: SeekView) => v.state !== 'off';
export const crowd = (v: { online: number; looking: number; races?: number }, mine = true) => [
  v.online ? `${v.online.toLocaleString('zh-CN')} 人在线` : '',
  !v.online && !v.looking ? '' : mine && v.looking < 2 ? '暂未发现其他匹配车手' : v.looking ? `${v.looking.toLocaleString('zh-CN')} 人正在匹配` : '',
  v.races ? `${v.races.toLocaleString('zh-CN')} 场对决进行中` : '',
].filter(Boolean).join(' · ');

export class Quest {
  private state = ''; private since = 0; private news = 0; private clock = 0;
  private long: Flag; constructor(private plate: Plate) { this.long = new Flag(plate.el, 'long'); }
  tick(v: SeekView, dt: number, no: string, own: Contact | null = null) {
    this.clock += dt;
    if (v.state !== this.state) {
      if (v.news === 'lost' && v.state === 'looking' && (this.state === 'found' || this.state === 'go')) this.news = this.clock + NEWS;
      this.state = v.state; this.since = this.clock;
    }
    const P = this.plate, cut = v.state === 'line' && this.clock - this.since > CUT, hit = v.state === 'found' || v.state === 'go', both = agreed(own, v);
    P.el.dataset.seek = cut ? 'cut' : v.state; this.long.set(v.name.length > 12);
    if (hit) {
      const contactWord = both && both !== 'auto' && both !== own ? (both === 'on' ? ' · 实车碰撞' : ' · 无碰撞模式') : '';
      P.set(no, '', '', v.name, (v.state === 'go' ? '双方确认就绪，即将发车！' : v.me && !v.he ? '已匹配，等待对方确认…' : v.he ? '对方已确认应战' : '已匹配到对手') + contactWord);
    } else {
      P.set('?', waited(v.time), '', cut ? '连接中断' : '正在匹配竞速对手…', cut ? '正在尝试重连匹配服务器…' : v.state === 'line' ? '正在连接匹配大厅…' : this.clock < this.news ? `${v.name} 已离开，继续寻找对手…` : crowd(v), true);
    }
  }
}

export class Rest {
  readonly el: HTMLElement; private line = h('i'); private left = new Txt(); private all = 0; private on: Flag;
  constructor() { const b = h('b'); b.append(this.left.node); this.el = h('div', 'rest', h('span', '', this.line), b); this.on = new Flag(this.el, 'on'); }
  set(left: number) { this.on.set(left > 0); if (left <= 0) { this.all = 0; return; } this.all = Math.max(this.all, Math.ceil(left)); this.left.set(`${Math.ceil(left)} 秒`); this.line.style.transform = `scaleX(${(left / this.all).toFixed(4)})`; }
}

export const discs = (...no: string[]) => h('span', 'discs', ...no.map((n, i) => h('b', 'number' + (n === '?' ? ' open' : i ? ' his' : ''), n)));

export interface SearchDesk { seek: Seeker; me: string; contact: Contact | null; map: StageMap | null; drive: (() => void) | null; stop(): void }
export class SearchPage {
  readonly name = 'search'; readonly el: HTMLElement; private own = new Plate(''); private his = new Plate('mate'); private quest = new Quest(this.his); private list: List; private word = new Txt(); private last = performance.now(); private actions: HTMLElement;
  constructor(private o: SearchDesk, private big = new BigMap(true), private lights = new Lights(big), kept = false) {
    const say = h('p', 'word'); say.append(this.word.node);
    this.list = new List([
      ...(o.drive ? [{ label: '边练车边等待匹配', run: () => { if (!this.hit) o.drive!(); } }] : []),
      { label: '取消匹配', run: () => o.stop() },
    ], 520, 72, it => (it.label === '取消匹配' ? cap('Esc', 'B') : enter()));
    this.actions = h('div', 'actions', this.list.el, say);
    this.el = h('section', 'page load two search' + (kept ? ' kept' : ''),
      h('header', '', titleSign(), h('p', 'sub', '8.8m 双车超宽赛段 · 实时联机匹配')),
      big.el, this.own.el, this.his.el, this.actions,
    );
    if (o.map) big.setMap(o.map, true); big.own.pace = 1.5; big.own.target = 0; this.live();
  }
  private get hit() { const s = this.o.seek.view.state; return s === 'found' || s === 'go'; }
  live() {
    const myBadge = getCarSpec().badge, rivalBadge = RIVAL_SPEC.badge;
    const now = performance.now(), dt = Math.min(.1, (now - this.last) / 1000), v = this.o.seek.view, B = this.big;
    const [a, b] = v.side ? [rivalBadge, myBadge] : [myBadge, rivalBadge];
    this.last = now; this.quest.tick(v, dt, b, this.o.contact);
    const contactNote = this.o.contact && this.o.contact !== 'auto' ? (this.o.contact === 'on' ? ' · 实车碰撞' : ' · 无碰撞') : '';
    this.own.set(a, '', '', this.o.me, (this.hit ? '本方车手' : `驾驶 #${a} 赛车`) + contactNote);
    B.own.no.set(a); B.his!.no.set(b); B.met = this.lights.met;
    this.el.classList.toggle('both', B.met); this.el.classList.toggle('hit', this.hit);
    B.tick(dt); this.lights.tick(v, dt);
    this.word.set(this.hit ? '' : v.state === 'line' ? '' : !this.o.drive ? (v.time > LONG ? '匹配可能需要一点时间，请耐心等候。' : '') : v.time > LONG ? '匹配时间较长，你可以先进入赛道练车，匹配成功后会自动提示你。' : '练车期间后台将持续为你搜索对手。');
  }
  open() { this.list.select(this.list.index); }
  nav(n: Nav): boolean { if (n === 'back') { this.o.stop(); return true; } return !this.hit && this.list.nav(n); }
}
