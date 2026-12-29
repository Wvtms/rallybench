/** Contact rules between two cars in an online race, localized to Simplified Chinese. */
import type { RaceView } from '../game/race';
import { contactOf, type Contact } from '../net/contact';
import type { SeekView } from '../net/seek';
import { Flag, Txt, h } from './dom';
import { contactSign } from './drawings';

export const PLACES: readonly (readonly [Contact, string])[] = [['auto', '自动'], ['on', '碰撞'], ['off', '幽灵']];
const does = (on: boolean) => (on ? '双方赛车发生真实物理碰撞' : '双方无碰撞穿透行驶');
export const means = (t: Contact) => (t === 'auto' ? '网络延迟良好时自动启用实车碰撞' : does(t === 'on'));
const labelOf = (t: Contact) => (t === 'on' ? '实车碰撞' : t === 'off' ? '无碰撞幽灵' : '自动');

const KEY = 'apexrally.contact';
export const loadContact = (): Contact => { try { return contactOf(localStorage.getItem(KEY)); } catch { return 'auto'; } };
export const saveContact = (t: Contact) => { try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* ignore */ } };

export const agreed = (own: Contact | null, v: SeekView): Contact | null => v.contact ?? (own === 'off' ? 'off' : null);

export class Cars { readonly el = h('span', 'cars'); private last: boolean | null = null; set(on: boolean) { if (on === this.last) return; this.last = on; this.el.replaceChildren(contactSign(on)); } }
export class Mark { readonly el: HTMLElement; private cars = new Cars(); private word = new Txt(); constructor() { const w = h('span', 'word'); w.append(this.word.node); this.el = h('span', 'mark', this.cars.el, w); } set(on: boolean) { this.cars.set(on); this.word.set(on ? '实车碰撞' : '无碰撞'); } }

export type Change = '' | 'he' | 'line';
const STEADY = 1000;
export class Field {
  static since = 0;
  readonly el: HTMLElement; private cars = new Cars(); private title = new Txt(); private who = new Txt(); private line = new Txt(); private late: Flag; private there = false; private choice: Contact | '' = ''; private on = true; private own: Contact | '' = ''; private back = false;
  constructor() { const p = (cls: string, t: Txt) => { const e = h('p', cls); e.append(t.node); return e; }, line = p('line', this.line); this.late = new Flag(line, 'late'); this.el = h('div', 'contact', this.cars.el, h('div', '', p('big', this.title), p('who', this.who), line)); }
  chosen(t: Contact) { this.own = t; }
  update(v: RaceView, name: string): Change {
    const c = v.choice, on = v.touch, here = v.there !== 'nobody', shown = here || c !== 'auto', new_ = c !== this.choice, why: Change = !here || !this.there ? '' : new_ ? (c === this.own ? '' : 'he') : on !== this.on ? 'line' : '';
    if (new_) { this.back = why === 'he' && c === 'auto'; this.own = ''; }
    this.there = here; this.choice = c; this.on = on;
    if (!v.ping || !here) Field.since = 0; else if (!Field.since) Field.since = performance.now();
    const known = !!Field.since && performance.now() - Field.since > STEADY;
    this.el.dataset.is = shown ? (on ? 'on' : 'off') : 'none'; if (!shown) return '';
    const slow = on && !v.fit && known;
    this.cars.set(on);
    this.title.set(on ? '实车碰撞已开启' : '无碰撞穿透模式');
    this.who.set(this.back ? `${name} 将碰撞模式设为自动` : v.touchBy === 'he' ? `${name} 已切换为${labelOf(c)}` : c !== 'auto' ? does(on) : on ? '自动：连接稳定，已开启实车碰撞' : '自动：延迟较高，已切换为无碰撞穿透');
    this.late.set(slow);
    this.line.set(!here ? '' : !known ? '正在测算网络延迟…' : `延迟 ${Math.round(v.ping)} ms${slow ? '（碰撞反馈可能略有延迟）' : v.direct ? ' · 点对点直连' : ' · 服务器中转'}`);
    if (why) { this.el.classList.remove('changed'); void this.el.offsetWidth; this.el.classList.add('changed'); }
    return why;
  }
}

export const changed = (why: Change, v: RaceView, name: string) => (why === 'he'
  ? (v.choice === 'auto' ? `${name} 将碰撞规则设为自动（当前${v.touch ? '开启碰撞' : '无碰撞'}）。` : `${name} 将碰撞规则改为了${labelOf(v.choice)}。`)
  : v.touch ? '当前网络延迟良好，已自动启用实车碰撞。' : '当前网络延迟偏高，已自动切换为无碰撞模式。');
