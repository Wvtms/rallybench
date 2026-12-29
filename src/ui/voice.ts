/** The voice chat in the interface: switch, status field, race indicator, corner badge, and hotkey watcher. */
import './voice.css';
import { calibrated, isWheel, wheelProfile } from '../game/wheel';
import type { Talk, Voice, VoiceDesk, VoiceView, Why } from '../net/voice';
import { Flag, Txt, h, markup } from './dom';
import { Switch, cap, hint, type Item } from './widgets';

const wave = (x: number, y: number, r: number, to: 1 | -1, cls: string) => { const c = (x + r * .75 * to).toFixed(1), s = r * .66; return `<path class="wave ${cls}" d="M${c} ${(y - s).toFixed(1)}A${r} ${r} 0 0 ${to > 0 ? 1 : 0} ${c} ${(y + s).toFixed(1)}"/>`; };
const SHELL = 'M-12 18A7 7 0 0 1 -19 11V-1A18.500 18.500 0 0 1 14 -12.500L20 -3L22 9V12A6 6 0 0 1 16 18Z', VISOR = 'M3.500 -7.500H13.700L17.600 2H5.500A5.500 5.500 0 0 1 0 -3.500V-4A3.500 3.500 0 0 1 3.500 -7.500Z', TRIM = 'M-14.600 6V-1A14.100 14.100 0 0 1 3.150 -14.600L2.600 -12.500A11.900 11.900 0 0 0 -12.400 -1V6ZM12.500 8.200H18V10.600H12.500Z';
const pair = (me: boolean, he: boolean, live: boolean, no: boolean) => {
  const head = (x: number, to: 1 | -1, on: boolean) => `<g transform="translate(${x} 30) scale(${1.08 * to} 1.08)">${on ? `<path class="hard" d="${SHELL}${VISOR}${TRIM}"/>` : `<path class="ghost" d="${SHELL}"/><path class="pane" d="${VISOR}"/>`}</g>`;
  return markup(`<svg viewBox="0 0 104 60">${head(22, 1, me)}${head(82, -1, he)}${live ? wave(43, 40, 7, 1, 'me one') + wave(43, 40, 12.500, 1, 'me two') + wave(61, 40, 7, -1, 'he one') + wave(61, 40, 12.500, -1, 'he two') : ''}${no ? '<path class="no" d="M5 5L40 55"/>' : ''}</svg>`);
};
const MIC = '<svg class="mic" viewBox="0 0 28 36"><path class="body" d="M8.500 7.500A5.500 5.500 0 0 1 19.500 7.500V16A5.500 5.500 0 0 1 8.500 16Z"/><path class="hold" d="M4 14V16A10 10 0 0 0 24 16V14M14 26V32M7.500 32.500H20.500"/><path class="case" d="M2.500 4.500L25.500 31.500"/><path class="bar" d="M2.500 4.500L25.500 31.500"/></svg>';
const HIM = `<svg class="him" viewBox="0 0 30 36"><path class="body" d="M1 14H6L14 7V29L6 22H1Z"/>${wave(12, 18, 8, 1, 'one')}${wave(12, 18, 14.500, 1, 'two')}<path class="case" d="M1 5.500L27 30.500"/><path class="bar" d="M1 5.500L27 30.500"/></svg>`;
const LOUD = .5;

class MicSign { readonly el = markup(MIC); private last = ''; set(v: VoiceView) { const is = !v.mic ? 'none' : v.mute ? 'mute' : v.speaks ? 'heard' : v.talk === 'hold' && !v.held ? 'shut' : 'open'; if (is === this.last) return; this.last = is; this.el.dataset.is = is; } }

const padded = (e: Element) => e.closest<HTMLElement>('.ui')?.dataset.input === 'pad';
export const PADS = { talk: 'RS按压', mute: '十字键上', hush: '十字键下' };

const PLACES: readonly (readonly [Talk, string])[] = [['off', '关闭'], ['on', '常开'], ['hold', '按键']];
const SHORT: Record<Exclude<Why, ''>, string> = {
  asking: '浏览器正在请求麦克风权限',
  refused: '请在地址栏旁允许麦克风权限',
  system: '系统隐私设置阻止了浏览器访问麦克风',
  again: '请重新开启一次语音通话',
  none: '未检测到麦克风，仅可收听对方语音',
  busy: '麦克风正被其他程序占用',
  unable: '当前浏览器环境不支持语音输入',
};

export class VoiceEntry {
  private way: Switch<Talk>; readonly el: HTMLElement; private hold = new Txt();
  constructor(private desk: VoiceDesk, private picked: (t: Talk) => void = () => {}) { this.way = new Switch(PLACES, t => this.pick(t)); this.el = this.way.el; this.el.lastElementChild!.replaceChildren(this.hold.node); this.live(); }
  private pick(t: Talk) { this.desk.pick(t); this.picked(t); this.live(); }
  item(note = false): Item { const v = this.desk.view, turn = (d: number, round = false) => this.pick(Switch.turned(PLACES, v.talk, d, round)); return { id: 'voice', label: '联机语音', ...(note ? { note: this.note } : {}), run: () => turn(1, true), turn: d => turn(d) }; }
  private get note() { const v = this.desk.view; return v.why ? SHORT[v.why] : v.talk === 'on' ? '比赛期间全程实时语音互通' : v.talk === 'hold' ? `按住 ${v.key} 键时向对手发言` : '与联机对手在比赛中实时语音交流'; }
  live() { const v = this.desk.view; this.way.set(v.talk); this.hold.set('按住 ' + (padded(this.el) ? 'RS' : v.key)); }
}

type Words = [big: string, who: string, line: string];
function words(v: VoiceView, name: string, pad: boolean): Words {
  const talk = pad ? '按下右摇杆' : `按住 ${v.key}`, mute = pad ? '十字键上' : 'M', hush = pad ? '十字键下' : 'N', lacks = v.why === 'none' ? '未检测到麦克风设备' : v.why === 'busy' ? '麦克风正被其他应用占用' : '';
  if (v.why === 'asking') return ['请允许麦克风权限', '浏览器正在请求录音许可', '仅在双方均开启语音时启用'];
  if (v.why === 'refused') return ['麦克风未授权', '请在浏览器地址栏左侧开启权限', '授权后重新打开语音开关'];
  if (v.why === 'system') return ['系统未开放麦克风', '操作系统隐私设置拦截了浏览器访问', '请检查系统麦克风隐私设置'];
  if (v.why === 'unable') return ['当前环境不支持语音', '浏览器未提供页面麦克风接口', ''];
  if (v.talk === 'off') return v.why === 'again' ? ['语音曾开启', '刷新页面后请重新点击开启', ''] : v.his !== 'off' ? ['开启语音对话？', `${name} 已开启语音，等待你加入`, '开启后麦克风才会激活'] : ['', '', ''];
  if (!v.there) return ['联机语音已就绪', '双方均开启语音后自动连通', lacks || '连通前麦克风保持关闭'];
  if (v.his === 'off') return ['联机语音已开启', `${name} 当前关闭了语音`, lacks || '麦克风暂未激活'];
  if (v.way === 'server') return ['暂无点对点直连', '语音通话需要 P2P 直连（不影响比赛同步）', '麦克风已关闭'];
  if (v.way === 'same') return ['同浏览器静音保护', '同一浏览器打开双窗口时自动关闭语音防啸叫', '麦克风已关闭'];
  if (lacks) return ['仅收听模式', lacks, v.why === 'none' ? '接入麦克风后可重新开启' : '释放占用程序后重新开启'];
  if (!v.live) return ['语音连接中', '正在建立加密点对点音频通道', '请稍候…'];
  const open = v.talk === 'hold' ? `${talk}即可发言` : `麦克风已开启，按 ${mute} 键可闭麦`, silent = v.hush ? `已将 ${name} 静音，按 ${hush} 键恢复收听` : v.his === 'mute' ? `${name} 当前已闭麦` : v.his === 'dumb' ? `${name} 无麦克风` : '', safe = '点对点实时传输，不经过任何录音存储';
  return v.mute ? ['你已闭麦', pad ? '按十字键上恢复发言' : '按 M 键恢复发言', silent || safe] : silent ? ['对方可听见你', silent, open] : ['双向语音已连通', open, safe];
}

export class VoiceField {
  readonly el: HTMLElement; private pic = h('span', 'cars'); private drawn = ''; private waves: [el: Flag, me: boolean, two: boolean][] = []; private big = new Txt(); private who = new Txt(); private line = new Txt(); private was: boolean | null = null; private calm = new Flag(this.pic, 'calm');
  constructor(private desk: VoiceDesk) { const p = (cls: string, t: Txt) => { const e = h('p', cls); e.append(t.node); return e; }; this.el = h('div', 'contact talk', this.pic, h('div', '', p('big', this.big), p('who', this.who), p('line', this.line))); this.el.dataset.is = 'none'; }
  update(name: string): boolean {
    const v = this.desk.view, [big, who, line] = words(v, name, padded(this.el)), no = !!v.why && v.why !== 'asking' && v.why !== 'again', me = v.talk !== 'off' && !no, he = v.his !== 'off', now = v.there ? he : null, news = now !== null && this.was !== null && now !== this.was && (he || v.talk !== 'off'); this.was = now;
    this.el.dataset.is = !big ? 'none' : v.live ? 'live' : no ? 'no' : 'waits'; this.big.set(big); this.who.set(who); this.line.set(line); if (!big) return news;
    const k = [me, he, v.live, no].join(); if (k !== this.drawn) { this.drawn = k; const svg = pair(me, he, v.live, no); this.waves = [...svg.querySelectorAll('.wave')].map(e => [new Flag(e, 'on'), e.classList.contains('me'), e.classList.contains('two')]); this.pic.replaceChildren(svg); }
    for (const [f, own, two] of this.waves) { const on = own ? v.speaks : v.heSpeaks; f.set(on && (!two || (own ? v.me : v.he) > LOUD)); } this.calm.set(v.live && !v.speaks && !v.heSpeaks); if (news) { this.el.classList.remove('changed'); void this.el.offsetWidth; this.el.classList.add('changed'); } return news;
  }
}

const STAYS = 3500;
export class VoiceSign {
  readonly el = h('span', 'talksign'); private him = markup(HIM); private one = new Flag(this.him.querySelector('.one')!, 'on'); private two = new Flag(this.him.querySelector('.two')!, 'on'); private mic = new MicSign(); private on = new Flag(this.el, 'on'); private row = h('span', 'talkwords'); private told = ''; private news = ''; private until = 0; private was = { live: false, mute: false, hush: false };
  constructor(private desk: VoiceDesk) { this.el.append(h('span', 'talkicons', this.mic.el, this.him), this.row); }
  update(name: string, first: boolean) {
    const v = this.desk.view, W = this.was, t = performance.now(), say = (w: string) => { this.news = w; this.until = t + STAYS; }; this.on.set(v.live); this.mic.set(v); this.one.set(v.heSpeaks); this.two.set(v.heSpeaks && v.he > LOUD); this.him.dataset.is = v.hush ? 'mute' : v.heSpeaks ? 'heard' : 'open';
    if (v.live && !W.live) say('keys'); else if (!v.live && W.live && v.there && v.talk !== 'off') say(v.his === 'off' ? 'left' : 'lost'); else if (v.live && v.mute !== W.mute) say(v.mute ? 'mute' : 'open'); else if (v.live && v.hush !== W.hush) say(v.hush ? 'hush' : 'hear'); W.live = v.live; W.mute = v.mute; W.hush = v.hush;
    const what = v.live && first ? 'keys' : t < this.until ? this.news : '', k = what && [what, name, v.talk, v.key, v.why, v.mute, v.hush].join(); if (k === this.told) return; this.told = k; this.row.replaceChildren(...(what ? this.words(what, v, name) : []));
  }
  private words(what: string, v: VoiceView, name: string): Node[] {
    const mute = (t: string) => hint('M', t, PADS.mute), hush = (t: string) => hint('N', t, PADS.hush);
    return ({
      keys: [...(v.why ? [] : [v.mute ? mute('已闭麦') : v.talk === 'hold' ? hint(v.key, '按住说话', PADS.talk) : mute('闭麦静音')]), hush(v.hush ? `已静音 ${name}` : `静音 ${name}`)],
      mute: [mute('你已闭麦')],
      open: [mute('已恢复麦克风')],
      hush: [hush(`已静音 ${name}`)],
      hear: [hush(`已恢复收听 ${name}`)],
      left: [h('span', '', `${name} 已关闭联机语音`)],
      lost: [h('span', '', '语音连接已中断')],
    } as Record<string, Node[]>)[what];
  }
}

export const voiceKeys = (v: VoiceView): [what: string, keys: string, pad: string][] => [['按住说话', v.key, PADS.talk], ['麦克风静音切换', 'M', PADS.mute], ['静音对方车手', 'N', PADS.hush]];

export class VoiceWatch {
  private raf = 0; private last = 0; private look = 0; private key = false; private pad = false; private up = false; private down = false;
  private mic = new MicSign(); private text = new Txt(); private corner = h('div', 'talkcorner', this.mic.el); private on = new Flag(this.corner, 'on'); private mute = cap('M', PADS.mute); private held = new Flag(this.corner, 'held');
  constructor(private ui: { readonly el: HTMLElement; readonly modal: boolean }, private voice: Pick<Voice, 'view' | 'update' | 'mute' | 'hush' | 'hold' | 'wake'>, private code: () => string) {
    const t = h('span'); t.append(this.text.node); this.corner.append(t, this.mute); ui.el.append(this.corner); addEventListener('keydown', this.press, true); addEventListener('keyup', this.release, true); addEventListener('blur', this.lose); addEventListener('pointerdown', this.wake, true); this.raf = requestAnimationFrame(this.tick);
  }
  dispose() { cancelAnimationFrame(this.raf); removeEventListener('keydown', this.press, true); removeEventListener('keyup', this.release, true); removeEventListener('blur', this.lose); removeEventListener('pointerdown', this.wake, true); this.corner.remove(); }

  private wake = () => this.voice.wake();
  private press = (e: KeyboardEvent) => {
    this.wake(); if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) return;
    if (e.code === this.code()) { this.key = true; this.hold(); } else if (e.code === 'KeyM' || e.key === 'm' || e.key === 'M') this.voice.mute(); else if (e.code === 'KeyN') this.voice.hush();
  };
  private release = (e: KeyboardEvent) => { if (e.code === this.code() || e.key === 'Meta') { this.key = false; this.hold(); } };
  private lose = () => { this.key = this.pad = false; this.hold(); };
  private hold() { this.voice.hold(this.key || this.pad); }
  private buttons() {
    let talk = false, up = false, down = false; for (const g of navigator.getGamepads?.() ?? []) { if (!g?.connected) continue; const b = (i: number | undefined) => i !== undefined && !!g.buttons[i]?.pressed; if (calibrated(g)) talk ||= b(wheelProfile()?.talk); else if (g.mapping === 'standard' && !isWheel(g)) { talk ||= b(11); up ||= b(12); down ||= b(13); } }
    if (talk !== this.pad) { this.pad = talk; this.hold(); } if (!this.ui.modal) { if (up && !this.up) this.voice.mute(); if (down && !this.down) this.voice.hush(); } this.up = up; this.down = down;
  }
  private get told() { const p = this.ui.el.dataset.page, e = this.ui.el.querySelector(p === 'drive' || p === 'pause' ? '.hud .talksign.on .mic' : '.page:not(.under) .talk'); return !!e && (e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true); }
  private tick = (t: number) => {
    this.raf = requestAnimationFrame(this.tick); const dt = Math.min(.1, Math.max(0, t - this.last) / 1000), v = this.voice.view; this.last = t; this.buttons(); this.voice.update(dt); if (!v.mic) { this.on.set(false); this.look = 0; return; }
    if (t > this.look) { this.look = t + 150; this.on.set(!this.told); } this.mic.set(v); this.held.set(v.talk === 'hold' && !v.mute); this.text.set(v.mute ? '已闭麦静音' : v.talk === 'hold' ? (padded(this.corner) ? '按下右摇杆说话' : `按住 ${v.key} 键说话`) : '麦克风已开启');
  };
}
