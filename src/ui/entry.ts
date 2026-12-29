/** Driver registration form (车手登记表): sets the driver name printed on finish cards and leaderboards. */
import { getCarSpec } from '../game/garage';
import { cleanName } from '../net/name';
import { BRAND } from './author';
import { h } from './dom';
import type { Driver } from './driver';
import { Letters } from './letters';
import { paper } from './paper';
import { sign } from './sign';
import { hint, type Nav } from './widgets';

const REMOVE = '从全球排行榜移除我的成绩记录';
const TURN = [hint('', '选择字符', '摇杆'), hint('', '下一格', 'A'), hint('', '退格删除', 'X'), hint('', '完成输入', 'B')];

export interface EntryEvents { text?: string; save(name: string): void; go(): void; back(): void }

export class EntryForm {
  readonly name = 'entry'; readonly el: HTMLElement; readonly field: Letters;
  private go: HTMLElement; private quiet = h('button', 'quiet', REMOVE);
  private rule = h('p', 'rule', h('span', '', '支持 2–16 位中文、英文字母或数字'), h('span', '', '车手代号将印制在完赛成绩单与排行榜上'));
  private keys = h('footer', 'hints'); private index = 1;

  constructor(private driver: Driver, readonly first: boolean, about: [string, string][], private on: EntryEvents, private typing: boolean, private wipe?: () => Promise<boolean>) {
    paper(document.documentElement);
    const spec = getCarSpec();
    this.field = new Letters(driver.entered ? driver.name : '', driver.name, () => this.check());
    this.field.refused = () => { this.rule.classList.remove('bad'); void this.rule.offsetWidth; this.rule.classList.add('bad'); this.shown = performance.now(); };
    const sheet = h('div', 'paper form',
      h('header', '', h('div', '', h('h2', '', '车手参赛登记表'), h('p', '', `${BRAND.full} · ${BRAND.stage}`)), h('span', 'box', spec.badge)),
      h('p', 'th', '成绩单车手署名'),
      this.field.el,
      this.rule,
      h('div', 'foot', ...about.map(([a, b]) => h('div', '', h('small', '', a), h('b', '', b)))),
      h('div', 'stamp', '准予发车'),
    );
    if (first) this.wipe = undefined;
    this.quiet.type = 'button';
    this.quiet.addEventListener('click', () => { if (this.wipe) void this.remove(this.wipe); });
    this.quiet.addEventListener('pointermove', () => this.select(2));
    this.quiet.hidden = !this.wipe;
    this.go = this.big();
    this.el = h('section', 'page side entry accepted', sheet, this.go, this.quiet, this.keys);
    this.select(1);
    this.hints();
  }

  private big(): HTMLElement {
    const text = h('span'), e = h('button', 'go', sign(this.first ? 420 : 320, 96), text);
    e.type = 'button';
    text.append(this.first ? this.on.text ?? '立即发车' : '保存车手信息');
    e.addEventListener('click', () => this.enter());
    e.addEventListener('pointermove', () => this.select(1));
    return e;
  }

  private get result() { return this.field.value.trim() ? cleanName(this.field.value) : this.driver.name; }
  private check() { if (!this.field) return; this.rule.classList.toggle('bad', performance.now() - this.shown < 600 || (!!this.field.value && !this.result && !this.field.turning && this.bad)); if (this.result) this.bad = false; }
  private bad = false; private shown = -1e4;

  private enter() {
    const n = this.result;
    if (!n) { this.bad = true; this.check(); this.select(0); return; }
    this.on.save(n);
    this.on.go();
  }

  private async remove(wipe: () => Promise<boolean>) {
    const q = this.quiet;
    if (!this.sure) { this.sure = true; q.textContent = '再次点击以确认永久移除成绩'; return; }
    this.sure = false;
    q.textContent = '正在移除…';
    q.textContent = await wipe() ? '你的全球榜单记录已移除' : '暂时无法连接全球榜单，请稍后重试';
  }
  private sure = false;

  private select(i: number) { this.index = i; this.go.classList.toggle('sel', i === 1); this.quiet.classList.toggle('sel', i === 2); this.field.el.classList.toggle('sel', i === 0); }
  open() { if (this.typing) this.field.input.focus({ preventScroll: true }); else this.go.focus({ preventScroll: true }); }
  write() { if (document.activeElement !== this.field.input) { this.field.input.focus({ preventScroll: true }); this.field.go(99); } if (this.index !== 1) this.select(1); }
  get writing() { return document.activeElement === this.field.input; }
  private hints() { const t = this.field.turning; this.keys.replaceChildren(...t ? TURN : [hint('↑ ↓', '上下选择', '摇杆'), hint('Enter', '确认提交', 'A'), hint('Esc', '返回', 'B')]); }
  nav(n: Nav, pad = false): boolean {
    if (this.field.turning) { if (!this.field.nav(n)) { this.select(1); this.hints(); } return true; }
    const last = this.quiet.hidden ? 1 : 2;
    if (n === 'back') this.on.back();
    else if (n === 'up') this.select((this.index + last) % (last + 1));
    else if (n === 'down') this.select((this.index + 1) % (last + 1));
    else if (n !== 'ok') return false;
    else if (this.index === 0) { if (pad) { this.field.turn(true); this.hints(); } else this.select(1); }
    else if (this.index === 1) this.go.click();
    else this.quiet.click();
    if (n === 'up' || n === 'down') { if (!pad && this.index === 0) this.field.input.focus({ preventScroll: true }); }
    return true;
  }
}
