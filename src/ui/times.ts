/** The page "历史最佳排行榜": global and local best times sheet with two tabs. */
import { getCarSpec } from '../game/garage';
import { getStageLaps } from '../game/world_mods';
import { TOP, placeOf, type Board } from '../net/rules';
import type { Scores } from '../net/scores';
import { BRAND } from './author';
import { h } from './dom';
import type { Driver } from './driver';
import { clock, delta, distance, speed, type Units } from './format';
import type { StageMap } from './map';
import { paper } from './paper';
import { day, entries, type Entry } from './results';
import { hint, type Nav } from './widgets';

interface Line { place: number; name: string; time: number; splits: number[]; pen: number; top: number; gear: string; help?: number; date: number; mine: boolean; ok: boolean }
const ROWS = 10, COLUMNS = ['', '车手', '完赛用时', '差距', '变速箱', '转向辅助', '日期'];
export const count = (n: number) => n.toLocaleString('zh-CN');

export interface Standing { place: number; of: number; first: number; next: { place: number; behind: number; top: boolean } | null }
export function standing(b: Board, time: number, tag: string): Standing {
  const place = placeOf(b, time, tag), others = b.top.filter(l => l.tag !== tag), far = place > TOP + 1, l = far ? b.top[TOP - 1] : others.filter(o => o.time <= time).at(-1) ?? others[0];
  return { place, of: Math.max(b.n, place), first: place > 1 ? (time - b.top[0].time) / 1000 : 0, next: l ? { place: far ? TOP : place > 1 ? place - 1 : 2, behind: (time - l.time) / 1000, top: far } : null };
}

export class TimesPage {
  readonly name = 'besttimes'; readonly el: HTMLElement; private world = false; private tabs: HTMLButtonElement[]; private list = h('div', 'lines'); private rail = h('i', 'rail'); private own = h('div', 'own'); private foot = h('div', 'foot'); private about = h('span'); private note = h('p', 'none'); private lines: Line[] = []; private rows: HTMLElement[] = []; private at = 0; private board: Board | null; private asked = false;

  constructor(private o: { map: StageMap | null; units: Units; mark: Entry | null; driver: Driver; scores: Scores; back: Node; close(): void }) {
    paper(document.documentElement);
    const tab = (t: string, world: boolean) => { const b = h('button', 'tab', t); b.type = 'button'; b.tabIndex = -1; b.addEventListener('click', () => this.show(world)); return b; };
    this.tabs = [tab('本机纪录', false), tab('全球榜单', true)];
    const table = h('div', 'table', h('div', 'line th', ...COLUMNS.map(c => h('span', '', c))), this.list, this.own, this.note, this.rail);
    this.list.addEventListener('scroll', () => this.scrolled());
    const badge = getCarSpec().badge;
    this.el = h('section', 'page besttimes',
      h('div', 'tabs', ...this.tabs),
      h('div', 'paper sheet',
        h('header', '', h('div', '', h('h2', '', '历史最佳排行榜'), h('p', '', this.about)), h('span', 'box', badge)),
        table,
        this.foot,
      ),
      h('footer', 'hints', hint('↑ ↓', '上下查看', '摇杆'), hint('← →', '切换本机 / 全球', '摇杆'), o.back),
    );
    this.el.tabIndex = -1;
    this.board = o.scores.table;
    this.show(false);
    void o.scores.load().then(b => {
      this.asked = true;
      if (b) { this.board = b; o.scores.lost(b, o.driver.id, o.driver.name); }
      if (this.world && this.el.isConnected) this.show(true);
    });
  }
  open() { this.el.focus({ preventScroll: true }); this.choose(this.at, true); }
  nav(n: Nav): boolean {
    if (n === 'left' || n === 'right') { if (this.world !== (n === 'right')) this.show(n === 'right'); }
    else if (n === 'up') this.choose(this.at - 1, true);
    else if (n === 'down') this.choose(this.at + 1, true);
    else this.o.close();
    return true;
  }

  private fromWorld(b: Board): Line[] { const tag = this.o.scores.tag(this.o.driver.id, this.o.driver.name); return b.top.map((l, i) => ({ place: i + 1, name: l.name, time: l.time / 1000, splits: l.splits.map(t => t / 1000), pen: l.pen, top: l.top, gear: l.gear, help: l.help, date: l.day * 864e5, mine: l.tag === tag, ok: l.ok })); }
  private fromHere(): Line[] { const m = this.o.mark; return entries().map((e, i) => ({ place: i + 1, name: e.name ?? '', time: e.time, splits: e.splits, pen: e.penalties, top: e.topSpeed, gear: e.gearbox, help: e.help === undefined ? undefined : Math.round(e.help * 100), date: e.date, mine: !!m && e.date === m.date, ok: false })); }

  private show(world: boolean) {
    this.world = world;
    this.tabs.forEach((t, i) => t.classList.toggle('on', world === !!i));
    const b = this.board, d = this.o.driver, m = this.o.map;
    this.lines = world ? (b ? this.fromWorld(b) : []) : this.fromHere();
    const best = this.lines[0]?.time ?? 0;
    const line = (l: Line | null, place: string, cls = '') => h('div', 'line ' + cls + (l?.mine ? ' mark' : ''),
      h('span', '', place),
      h('span', 'driver', l ? h('bdi', '', l.name) : null),
      ...(l ? [
        h('span', '', h('b', 'inked', clock(l.time, 2, true))),
        h('span', '', l.time > best ? delta(l.time - best) : ''),
        h('span', '', l.gear === 'manual' ? '手动挡' : '自动挡'),
        h('span', '', l.help === undefined ? '' : l.help ? l.help + ' %' : '关闭'),
        h('span', '', day(l.date)),
      ] : COLUMNS.slice(2).map(() => h('span'))),
    );
    this.rows = this.lines.map((l, i) => {
      const e = line(l, String(l.place));
      (e.querySelector('.inked') as HTMLElement).style.setProperty('--n', String(i % 17));
      e.addEventListener('pointermove', () => { if (this.at !== i) this.choose(i); });
      return e;
    });
    const blank = Array.from({ length: Math.max(0, ROWS + +!world - this.rows.length) }, (_, i) => line(null, this.rows.length + i < ROWS ? String(this.rows.length + i + 1) : ''));
    this.list.replaceChildren(...this.rows, ...blank);
    this.list.scrollTop = 0;

    if (world) {
      const known = this.lines.find(l => l.mine), time = known ? 0 : this.o.scores.best(d.name), own = known ?? (b && time ? { ...this.here(time / 1000), place: placeOf(b, time) } : null);
      const e = own ? line(own, count(own.place), 'mark') : line(null, '–');
      if (!own) e.children[1].append(h('bdi', '', d.entered ? d.name : '当前车手'), h('small', '', b?.n ? '尚未上榜' : ''));
      this.own.replaceChildren(e);
    } else this.own.replaceChildren();

    const laps = getStageLaps();
    this.about.textContent = `${BRAND.full} · ${BRAND.stage}${m ? ' · ' + distance((m.finish - m.start) * laps, this.o.units) : ''}${world && b?.n ? ` · 共 ${count(b.n)} 位车手` : ''}`;
    const say = this.lines.length ? []
      : !world ? ['暂无本机完赛纪录。', '首次冲线完赛后，你的最佳成绩将记录于此。']
      : b ? ['全球榜单暂无成绩。', '立即发车创造首个纪录！']
      : this.asked ? ['当前处于离线或无法连接全球榜单服务。', '本机最佳纪录已自动保存，可随时在「本机纪录」查看。']
      : ['正在连接全球计时榜单…'];
    this.note.replaceChildren(...say.map(s => h('span', '', s)));
    const i = this.lines.findIndex(l => l.mine);
    this.choose(Math.max(0, i), true);
    if (i > 0) { this.list.scrollTop = this.rows[Math.max(0, i - 4)].offsetTop - this.list.offsetTop; this.scrolled(); }
  }

  private here(time: number): Line {
    const d = this.o.driver, e = entries().find(e => e.name === d.name && Math.abs(e.time - time) < .002);
    return { place: 0, name: d.name, time, splits: e?.splits ?? [], pen: e?.penalties ?? 0, top: e?.topSpeed ?? 0, gear: e?.gearbox ?? 'auto', help: e?.help === undefined ? undefined : Math.round(e.help * 100), date: e?.date ?? Date.now(), mine: true, ok: false };
  }

  private scrolled() {
    const L = this.list, all = L.scrollHeight, seen = L.clientHeight;
    this.rail.style.display = all > seen + 2 ? '' : 'none';
    this.rail.style.top = L.offsetTop + L.scrollTop / all * seen + 'px';
    this.rail.style.height = seen / all * seen + 'px';
    const me = this.rows[this.lines.findIndex(l => l.mine)], top = me ? me.offsetTop - L.offsetTop - L.scrollTop : -99;
    this.own.classList.toggle('seen', this.world && !!me && top > -me.offsetHeight / 2 && top < seen - me.offsetHeight / 2);
  }

  private choose(i: number, scroll = false) {
    this.at = Math.max(0, Math.min(this.rows.length - 1, i));
    this.rows.forEach((r, k) => r.classList.toggle('sel', k === this.at));
    const r = this.rows[this.at], l = this.lines[this.at], cell = (a: string, b: string) => h('div', '', h('small', '', a), h('b', '', b));
    if (scroll && r) {
      const L = this.list, top = r.offsetTop - L.offsetTop;
      if (top < L.scrollTop) L.scrollTop = top;
      else if (top + r.offsetHeight > L.scrollTop + L.clientHeight) L.scrollTop = top + r.offsetHeight - L.clientHeight;
    }
    this.scrolled();
    this.foot.replaceChildren(
      ...[0, 1, 2].map(k => cell('分段 ' + (k + 1), l?.splits[k] ? clock(l.splits[k], 2, true) : '–')),
      cell('罚时', l?.pen ? `+${l.pen} 秒` : '–'),
      cell('最高车速', l?.top ? `${speed(l.top, this.o.units)} ${this.o.units}` : '–'),
      h('span', 'ok', l?.ok ? '已校验' : ''),
    );
  }
}
