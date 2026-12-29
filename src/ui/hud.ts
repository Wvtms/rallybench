/** Everything that lies on the picture during the drive. update() only moves things and switches classes; texts change only when values change. */
import type { RaceView } from '../game/race';
import type { ArcadeHud, F1TelemetryHud, GameModeId, HudState } from '../types';
import { ledsOn } from './dash';
import { Counter, Digits } from './digits';
import { StartClock } from './clock';
import { Flag, Txt, h, markup } from './dom';
import { bend } from './drawings';
import { clock, delta, distance, speed, type Units } from './format';
import type { Place, StageMap } from './map';
import type { VoiceDesk } from '../net/voice';
import { RaceLine } from './race';
import { hint } from './widgets';

const DARK = 10, REV0 = 2000, REV1 = 5200; // rev bar: 10 plain segments up to the first shift light, then the 10 lights of the dash
const MAP = 250, WARN = 150;               // width of the map in 1/100 rem; a pace note's bar is full at this distance in metres

/** The keys that a new driver has to know. */
export const driveHints = () => [
  hint('↑', '油门', 'RT'),
  hint('↓', '刹车', 'LT'),
  hint('← →', '转向', '摇杆'),
  hint('Space', '手刹', 'A'),
  hint('N', 'ERS/氮气', 'L3'),
  hint('R', '重置回赛道', 'Y'),
];

interface SectorDom {
  el: HTMLElement;
  time: Txt;
  delta: Txt;
  badge: Txt;
  color: string;
  active: boolean;
}

export class Hud {
  readonly el = h('div', 'hud');
  units: Units = 'km/h';
  /** the player holds a gamepad: the texts name its buttons */
  pad = false;
  /** optional pointer hold callback for HUD ERS / N2O bar */
  onBoostHold: ((on: boolean) => void) | null = null;
  /** the opponent of an online race or 1v1 AI */
  race: RaceView | null = null; /** how he is called */ mate = ''; /** talking to him */ voice: VoiceDesk | null = null; /** a search for an opponent that goes on during the drive */ readonly quest = new Txt(); private line2: RaceLine | null = null; private dot: HTMLElement | null = null;
  // time
  private time = new Counter('9:59.9'); private pen = new Txt(); private penOn: Flag; private bestLine = h('div', 'best'); private best = new Txt(); private noBest = new Flag(this.bestLine, 'none'); private split = h('div', 'split'); private sName = new Txt(); private sTime = new Txt(); private sDelta = new Txt(); private sOn = new Flag(this.split, 'on'); private sFast = new Flag(this.split, 'fast'); private seen = 0; private lineEnd = -1; private before = 0; private fined = 0;
  // speed, gear, revs
  private speed = new Digits(3); private unit = new Txt(); private gear = new Txt(); private segs: HTMLElement[] = []; private lit = 0; private shift: Flag;
  // corner (Rally mode co-driver pacenotes)
  private note = h('div', 'note'); private nOn = new Flag(this.note, 'on'); private nLeft = new Flag(this.note, 'left'); private nTight = new Flag(this.note, 'tight'); private nPlain = new Flag(this.note, 'plain'); private nGrade = new Txt(); private nText = new Txt(); private nNext = new Txt(); private nDist = new Txt(); private bar = h('i'); private arrow = markup('<svg class="arrow" viewBox="0 0 100 100"></svg>'); private drawn = -1; private lastBar = -1; private text = '';
  // map
  private map = h('div', 'map'); private car = h('i', 'car'); private togo = new Txt(); private stage: StageMap | null = null; private pos: Place = { x: 0, y: 0, a: 0 }; private lastS = -1; private done: SVGPathElement | null = null; private doneAt = -1;
  // alarm, start, replay
  private alarm = h('div', 'alarm'); private aOn = new Flag(this.alarm, 'on'); private aText = new Txt(); private aHelp = new Txt(); private offSince = -1; private backEnd = -1; private more = 0;
  private start = new StartClock(); private keys = h('div', 'startkeys'); private kOn = new Flag(this.keys, 'on'); private open = false; private replay = h('div', 'replay'); private rOn = new Flag(this.replay, 'on'); private rTime = new Txt(); private rRate = new Txt(); private touched = 0;

  // F1 Mode HUD
  private f1El = h('div', 'f1-hud');
  private f1On = new Flag(this.f1El, 'on');
  private f1Sectors: SectorDom[] = [];
  private f1DrsEl = h('div', 'f1-drs');
  private f1DrsTxt = new Txt();
  private f1GTxt = new Txt();
  private f1ErsEl = h('div', 'f1-ers');
  private f1ErsFill = h('i');
  private f1ErsPct = new Txt();
  private f1ErsState = new Txt();
  private lastMode: GameModeId | '' = '';

  // Arcade Mode Compact Top HUD
  private arcEl = h('div', 'arcade-hud');
  private arcOn = new Flag(this.arcEl, 'on');
  private arcTimeBox = h('div', 'arc-cell arc-timer');
  private arcUrgent = new Flag(this.arcTimeBox, 'urgent');
  private arcTimeTxt = new Txt();
  private arcCpTxt = new Txt();
  private arcCpFill = h('i');
  private arcScoreTxt = new Txt();
  private arcMedalEl = h('span', 'arc-medal');
  private arcMedalTxt = new Txt();
  private arcComboBox = h('div', 'arc-combo');
  private arcDrifting = new Flag(this.arcComboBox, 'active');
  private arcBroken = new Flag(this.arcComboBox, 'broken');
  private arcMultTxt = new Txt();
  private arcDriftTxt = new Txt();
  private arcSettleFill = h('i');
  private arcN2oBox = h('div', 'arc-n2o');
  private arcN2oActive = new Flag(this.arcN2oBox, 'active');
  private arcN2oFill = h('i');
  private arcN2oTxt = new Txt();
  private arcBannerEl = h('div', 'arc-banner');
  private arcBannerOn = new Flag(this.arcBannerEl, 'on');
  private arcBannerTxt = new Txt();

  constructor() {
    const txt = (cls: string, t: Txt) => { const e = h('span', cls); e.append(t.node); return e; };
    const pen = txt('penalty', this.pen); this.penOn = new Flag(pen, 'on'); this.bestLine.append('最佳 ', this.best.node); this.split.append(txt('name', this.sName), txt('t', this.sTime), txt('d', this.sDelta));
    const gear = txt('gear', this.gear), rev = h('div', 'rev'); this.shift = new Flag(gear, 'now');
    for (let i = 0; i < 20; i++) { const s = h('i', i < DARK ? '' : i < DARK + 5 ? 'g' : i > DARK + 7 ? 'r' : 'a'); this.segs.push(s); rev.append(s); }
    this.note.append(this.arrow, txt('grade', this.nGrade), h('div', 'words', txt('text', this.nText), txt('next', this.nNext)), h('div', 'ahead', h('span', 'track', this.bar), txt('dist', this.nDist)));
    this.alarm.append(h('div', 'tape'), h('div', 'words', txt('big', this.aText), txt('small', this.aHelp)), h('div', 'tape')); this.map.append(this.car, txt('togo', this.togo));
    this.keys.append(...driveHints());
    this.replay.append(h('b', '', '精彩回放'), txt('t', this.rTime), hint('← →', '快进 / 倒退', '摇杆'), hint('Space', '暂停', 'A'), hint('C', '切换视角', 'X'), hint('Esc', '成绩单', '菜单'), txt('rate', this.rRate));

    this.buildF1Hud(txt);
    this.buildArcadeHud(txt);

    this.el.append(
      h('div', 'shade'),
      h('div', 'stage', h('div', 'now', this.time.el, pen), this.split, this.bestLine, txt('quest', this.quest)),
      this.f1El,
      this.arcEl,
      this.note,
      this.map,
      h('div', 'cluster', rev, gear, h('div', 'v', this.speed.el, txt('unit', this.unit))),
      this.alarm,
      this.start.el,
      this.keys,
      this.replay,
    );
  }

  private bindBoostHold(el: HTMLElement) {
    const down = (e: PointerEvent) => { e.preventDefault(); e.stopPropagation(); this.onBoostHold?.(true); };
    const up = (e: PointerEvent) => { e.preventDefault(); this.onBoostHold?.(false); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }

  private buildF1Hud(txt: (cls: string, t: Txt) => HTMLElement) {
    const sectorsRow = h('div', 'f1-sectors');
    for (let i = 0; i < 3; i++) {
      const time = new Txt(), d = new Txt(), badge = new Txt();
      const el = h('div', 'f1-sec',
        h('div', 'f1-sec-top', h('b', '', `S${i + 1}`), txt('f1-sec-badge', badge)),
        h('div', 'f1-sec-val', txt('f1-sec-time', time), txt('f1-sec-delta', d)),
      );
      this.f1Sectors.push({ el, time, delta: d, badge, color: 'none', active: false });
      sectorsRow.append(el);
    }
    this.f1DrsEl.append(txt('f1-drs-label', this.f1DrsTxt));
    const gBox = h('div', 'f1-g', txt('f1-g-val', this.f1GTxt));
    this.f1ErsEl.append(
      h('div', 'f1-ers-head', h('b', '', '⚡ ERS'), txt('f1-ers-pct', this.f1ErsPct), txt('f1-ers-state', this.f1ErsState)),
      h('div', 'f1-ers-track', this.f1ErsFill),
    );
    this.bindBoostHold(this.f1ErsEl);
    this.f1El.append(sectorsRow, h('div', 'f1-bar', this.f1DrsEl, gBox, this.f1ErsEl));
  }

  private buildArcadeHud(txt: (cls: string, t: Txt) => HTMLElement) {
    this.arcTimeBox.append(h('span', 'arc-lbl', '生死倒计时'), txt('arc-val', this.arcTimeTxt));
    const cpBox = h('div', 'arc-cell arc-cp',
      h('div', 'arc-cp-row', h('span', 'arc-lbl', '检查点'), txt('arc-val', this.arcCpTxt)),
      h('div', 'arc-track', this.arcCpFill),
    );
    this.arcMedalEl.append(this.arcMedalTxt.node);
    const scoreBox = h('div', 'arc-cell arc-score',
      h('span', 'arc-lbl', '总分'),
      h('div', 'arc-score-row', txt('arc-val', this.arcScoreTxt), this.arcMedalEl),
    );
    this.arcComboBox.append(
      h('div', 'arc-combo-row', txt('arc-mult', this.arcMultTxt), txt('arc-drift-pts', this.arcDriftTxt)),
      h('div', 'arc-track settle', this.arcSettleFill),
    );
    this.arcN2oBox.append(
      h('div', 'arc-n2o-row', h('b', '', '🔥 N2O'), txt('arc-n2o-pct', this.arcN2oTxt)),
      h('div', 'arc-track n2o', this.arcN2oFill),
    );
    this.bindBoostHold(this.arcN2oBox);
    this.arcBannerEl.append(this.arcBannerTxt.node);
    this.arcEl.append(
      h('div', 'arc-strip', this.arcTimeBox, cpBox, scoreBox, this.arcComboBox, this.arcN2oBox),
      this.arcBannerEl,
    );
  }

  setMap(m: StageMap) {
    this.stage = m; const k = MAP / m.w, H = m.h * k; let t = '';
    for (const s of [m.start, ...m.splits, m.finish]) { m.at(s, this.pos); const u = Math.sin(this.pos.a) * 6.5, v = Math.cos(this.pos.a) * 6.5, x = this.pos.x * k, y = this.pos.y * k; t += `<path class="tick" d="M${(x + u).toFixed(1)} ${(y - v).toFixed(1)}L${(x - u).toFixed(1)} ${(y + v).toFixed(1)}"/>`; }
    this.map.querySelector('svg')?.remove(); this.map.prepend(markup(`<svg viewBox="-10 -10 ${(MAP + 20).toFixed(1)} ${(H + 20).toFixed(1)}" style="width:${(MAP + 20) / 100}rem;height:${((H + 20) / 100).toFixed(3)}rem"><path class="under" d="${m.path(k, 0, m.length)}"/><path class="out" d="${m.path(k, m.finish, m.length)}"/><path class="line" d="${m.path(k, 0, m.finish)}"/><path class="done"/>${t}</svg>`)); this.done = this.map.querySelector('.done'); this.lastS = this.doneAt = -1;
  }

  /** The opponent: a line below the clock and a second dot on the map. */
  private duel(v: RaceView, s: HudState) {
    if (!this.line2) { this.line2 = new RaceLine(this.voice); const st = this.el.querySelector('.stage')!; st.classList.add('two'); st.append(this.line2.el); this.dot = h('i', 'car his'); this.map.insertBefore(this.dot, this.car); }
    this.line2.el.style.display = '';
    if (this.dot) this.dot.style.display = '';
    this.line2.update(v, s.time, s.phase === 'drive', this.mate || undefined);
    if (this.stage) { const k = MAP / this.stage.w / 100; this.stage.at(v.progress * this.stage.length, this.pos); this.dot!.style.transform = `translate(${(this.pos.x * k).toFixed(4)}rem,${(this.pos.y * k).toFixed(4)}rem)`; this.dot!.style.opacity = v.left ? '0' : ''; }
  }

  private hideDuel() {
    if (this.line2) { this.line2.el.style.display = 'none'; this.el.querySelector('.stage')?.classList.remove('two'); }
    if (this.dot) this.dot.style.display = 'none';
  }

  /** Somebody pressed a key or moved the mouse: the replay shows its keys again. */
  touch() { this.touched = performance.now(); }

  /** The line below the clock: a split, a penalty, the finish. */
  private line(name: string, time: string, diff: string, fast: boolean, end: number) { this.sName.set(name); this.sTime.set(time); this.sDelta.set(diff); this.sFast.set(fast); this.lineEnd = end; }

  /** rate = speed of the replay: less than 1 in slow motion, 0 while it is held, ±4 while it is wound */
  update(s: HudState, rate = 1) {
    const mode: GameModeId = s.mode ?? 'rally';
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      this.el.dataset.mode = mode;
    }
    const drive = s.phase === 'drive', go = s.phase === 'countdown', end = s.phase === 'finish';
    if (s.phase === 'replay') {
      this.f1On.set(false);
      this.arcOn.set(false);
      const on = performance.now() - this.touched < 5000;
      this.rOn.set(on);
      if (on) {
        this.rTime.set(clock(s.time, 1, true));
        this.rRate.set(!rate ? '已暂停' : Math.abs(rate) > 1 ? `${rate < 0 ? '−' : ''}${Math.round(Math.abs(rate))}×` : rate < .9 ? '慢动作' : '');
      }
      return;
    }
    this.rOn.set(false);
    if (this.race && mode === 'rally') this.duel(this.race, s); else this.hideDuel();
    if (s.time < this.before) this.lineEnd = this.backEnd = -1; this.before = s.time; // a new run
    // start: the clock says 出发 for another second, the first pace note takes its place
    if (go) this.open = s.countdown <= 1; else if (!drive || s.time > .9) this.open = false; this.start.set(go ? s.countdown : this.open ? 0 : null); this.kOn.set(go);
    // time
    this.time.set(Math.min(s.time, 599.9) * 10); this.penOn.set(s.penalties > 0); if (s.penalties > 0) this.pen.set(`+${s.penalties.toFixed(0)} 秒`); this.noBest.set(!s.best); if (s.best) this.best.set(clock(s.best));
    let n = 0; for (let i = 0; i < s.splits.length; i++) if (s.splits[i].time > 0) n++;
    if (n !== this.seen) {
      if (n > this.seen && drive && mode === 'rally') {
        const q = s.splits[n - 1];
        this.line('分段 ' + n, clock(q.time), q.delta === null ? '' : delta(q.delta), (q.delta ?? 0) < 0, s.time + 5);
      }
      this.seen = n;
    }
    // a penalty: the car stands on the road again, or it drives on after a cut that has gained time
    const more = s.penalties - this.fined; if (more) { this.fined = s.penalties; if (more > 0 && drive) { if (s.speed < 3) { this.more = more; this.backEnd = s.time + 2.5; } else this.line('切弯罚时', '', `+${more.toFixed(0)} 秒`, false, s.time + 4); } }
    if (end && s.result) {
      const r = s.result, d = r.previousBest === null ? 0 : r.time - r.previousBest;
      const label = r.arcadeTimedOut ? '时间耗尽' : '冲线';
      this.line(label, clock(r.time), r.previousBest === null || r.arcadeTimedOut ? '' : delta(d), d < 0, Infinity);
    }
    this.sOn.set(end || (drive && s.time < this.lineEnd));

    // Mode-specific telemetry HUDs
    const activeHud = drive || go || end;
    if (mode === 'f1' && s.f1 && activeHud) {
      this.f1On.set(true);
      this.arcOn.set(false);
      this.updateF1(s.f1);
    } else if (mode === 'arcade' && s.arcade && activeHud) {
      this.f1On.set(false);
      this.arcOn.set(true);
      this.updateArcade(s.arcade);
    } else {
      this.f1On.set(false);
      this.arcOn.set(false);
    }

    // speed, gear, revs
    this.speed.set(speed(s.speed, this.units)); this.unit.set(this.units); this.gear.set(s.gear > 0 ? String(s.gear) : s.gear < 0 ? 'R' : 'N');
    const leds = ledsOn(s.rpm), lit = leds ? DARK + leds : Math.max(0, Math.min(DARK, Math.ceil((s.rpm - REV0) / (REV1 - REV0) * DARK)));
    while (this.lit < lit) this.segs[this.lit++].classList.add('on'); while (this.lit > lit) this.segs[--this.lit].classList.remove('on'); this.shift.set(leds > 8 && s.gear > 0 && s.gear < 6);
    this.corner(mode === 'rally' && drive && !this.open && !s.wrongWay ? s.note : null);
    // map: the dot moves smoothly, the line behind it grows every 8 metres
    const at = s.progress * (this.stage?.length ?? 0);
    if (this.stage && Math.abs(at - this.lastS) > .3) {
      const k = MAP / this.stage.w / 100; this.lastS = at; this.stage.at(at, this.pos); this.car.style.transform = `translate(${(this.pos.x * k).toFixed(4)}rem,${(this.pos.y * k).toFixed(4)}rem)`;
      const d = Math.floor(at / 8); if (d !== this.doneAt) { this.doneAt = d; this.done!.setAttribute('d', this.stage.path(k * 100, this.stage.start, Math.max(this.stage.start, Math.min(this.stage.finish, d * 8)))); }
    }
    this.togo.set(s.totalLaps && s.totalLaps > 1 ? `第${s.lap ?? 1}/${s.totalLaps}圈 · 剩 ${distance(s.toGo, this.units)}` : `剩余 ${distance(s.toGo, this.units)}`);
    // alarm
    if (s.offRoad && drive) { if (this.offSince < 0) this.offSince = s.time; } else this.offSince = -1;
    const lost = this.offSince >= 0 && s.time - this.offSince > 2.5, back = s.time < this.backEnd; this.aOn.set(drive && (s.wrongWay || lost || back)); const key = this.pad ? 'Y' : 'R';
    if (drive && s.wrongWay) { this.aText.set('逆行警告'); this.aHelp.set(`请立即调头，或按 ${key} 键重置回赛道（+5 秒）`); }
    else if (lost) { this.aText.set('偏离赛道'); this.aHelp.set(`按 ${key} 键重置回赛道（+5 秒）`); }
    else if (back) { this.aText.set('已重置回赛道'); this.aHelp.set(`+${this.more.toFixed(0)} 秒罚时`); }
  }

  private updateF1(f1: F1TelemetryHud) {
    for (let i = 0; i < 3; i++) {
      const q = f1.sectors[i], dom = this.f1Sectors[i];
      if (q.color !== dom.color || q.active !== dom.active) {
        dom.color = q.color;
        dom.active = q.active;
        dom.el.dataset.color = q.color;
        dom.el.classList.toggle('active', q.active);
      }
      if (q.time !== null) {
        dom.time.set(q.time.toFixed(2) + 's');
        dom.delta.set(q.delta !== null ? delta(q.delta, 2) : '');
        dom.badge.set(q.color === 'purple' ? '紫标最快' : q.color === 'green' ? '个人最佳' : '较慢黄标');
      } else if (q.active) {
        dom.time.set(f1.currentSectorTime.toFixed(1) + 's');
        dom.delta.set('');
        dom.badge.set('计时中');
      } else {
        dom.time.set('--.--');
        dom.delta.set('');
        dom.badge.set('待进入');
      }
    }
    this.f1DrsEl.dataset.state = f1.drsOpen ? 'open' : f1.drsReady ? 'ready' : 'off';
    this.f1DrsTxt.set(f1.drsOpen ? 'DRS 开启' : 'DRS 待命');
    this.f1GTxt.set(`过载 ${f1.gTotal.toFixed(1)}G`);
    const pct = Math.round(f1.ers * 100);
    this.f1ErsPct.set(`${pct}%`);
    this.f1ErsFill.style.transform = `scaleX(${Math.max(0, Math.min(1, f1.ers)).toFixed(3)})`;
    this.f1ErsEl.dataset.state = f1.ersState;
    this.f1ErsState.set(f1.ersState === 'deploy' ? '释放加速中' : f1.ersState === 'harvest' ? 'MGU-K 回收中' : '按 N / 右Shift 释放');
  }

  private updateArcade(a: ArcadeHud) {
    this.arcUrgent.set(a.timeLeft < 7.5);
    this.arcTimeTxt.set(a.timeLeft.toFixed(1) + 's');
    this.arcCpTxt.set(`${Math.ceil(a.nextCheckpointDist)}m`);
    this.arcCpFill.style.transform = `scaleX(${a.checkpointProgress.toFixed(3)})`;
    this.arcScoreTxt.set(a.score.toLocaleString('zh-CN'));
    this.arcMedalEl.dataset.medal = a.medal;
    this.arcMedalTxt.set(`${a.medal} · ${a.medalTitle}`);

    this.arcDrifting.set(a.isDrifting || a.driftPending > 0);
    this.arcBroken.set(a.broken);
    this.arcMultTxt.set(`${a.driftCombo}x`);
    if (a.broken) {
      this.arcDriftTxt.set('碰撞断连!');
    } else if (a.driftPending > 0) {
      this.arcDriftTxt.set(`漂移 +${a.driftPending.toLocaleString('zh-CN')}`);
    } else {
      this.arcDriftTxt.set('侧滑漂移连击');
    }
    this.arcSettleFill.style.transform = `scaleX(${a.settleProgress.toFixed(3)})`;

    const n2oPct = Math.round(a.nitro * 100);
    this.arcN2oActive.set(a.nitroActive);
    this.arcN2oTxt.set(`${n2oPct}%`);
    this.arcN2oFill.style.transform = `scaleX(${Math.max(0, Math.min(1, a.nitro)).toFixed(3)})`;

    const hasBanner = !!a.banner;
    this.arcBannerOn.set(hasBanner);
    if (hasBanner) {
      this.arcBannerEl.dataset.tone = a.bannerTone;
      this.arcBannerTxt.set(a.banner);
    }
  }

  private corner(q: HudState['note']) {
    this.nOn.set(!!q); if (!q) return;
    if (q.text !== this.text) {
      this.text = q.text;
      const [now, next] = q.text.replace(/^\d\s+/, '').split(/\s+(?:接|into)\s+/);
      this.nText.set(now);
      this.nNext.set(next ? '接 ' + next : '');
    }
    if (q.grade !== this.drawn) { this.drawn = q.grade; this.arrow.innerHTML = bend(q.grade); this.nGrade.set(q.grade > 1 ? String(q.grade) : ''); this.nPlain.set(q.grade <= 1); this.nTight.set(q.grade === 1 || q.grade === 2); }
    this.nLeft.set(q.side < 0); this.nDist.set(q.distance > 5 ? Math.round(q.distance / 10) * 10 + ' 米' : '');
    const b = Math.round(Math.min(1, q.distance / WARN) * 160) / 160; if (b !== this.lastBar) { this.lastBar = b; this.bar.style.transform = `scaleX(${b})`; }
  }
}
