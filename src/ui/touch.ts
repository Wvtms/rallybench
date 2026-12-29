/**
 * Pro-grade mobile multi-touch + analog steering slider + calibrated gyroscope + ERS/N2O boost overlay
 * for APEX RALLY 极速版.
 *
 * Feeds directly into Input.poll() alongside keyboard and gamepad, with:
 * - 3 steering modes: Analog Slider (default, best for wet tarmac), Dual Buttons, Gyroscope
 * - Auto-Gas toggle (auto-throttle when not braking/handbraking)
 * - Mode-aware bottom-right ERS (F1) / N2O (Arcade) boost pad
 * - Strict pointer capture & event isolation (no dropped throttle or accidental camera drags)
 * - Dismissible portrait-mode landscape hint
 * - Subtle Android haptic feedback hook
 */
import type { Action } from '../game/input.ts';
import type { HudState } from '../types.ts';
import { isHandheld } from './device.ts';
import { cycleWeather, getWeatherPreset, onWorldModChange } from '../game/world_mods.ts';

export type SteerMode = 'slider' | 'buttons' | 'gyro';

export interface TouchFeed {
  active: boolean;
  steer: number;        // -1..+1
  throttle: number;     // 0..1
  brake: number;        // 0..1
  handbrake: number;    // 0..1
  boost: number;        // 0..1 (ERS in F1 mode, N2O in Arcade mode)
  analogSteer: boolean;
  analogPedals: boolean;
  queue: Action[];
}

export const touchFeed: TouchFeed = {
  active: false,
  steer: 0,
  throttle: 0,
  brake: 0,
  handbrake: 0,
  boost: 0,
  analogSteer: false,
  analogPedals: false,
  queue: [],
};

const STEER_KEY = 'apexrally.steerMode';
const AUTOGAS_KEY = 'apexrally.autoGas';

function loadSteerMode(): SteerMode {
  try {
    const v = localStorage.getItem(STEER_KEY);
    if (v === 'slider' || v === 'buttons' || v === 'gyro') return v;
  } catch { /* ignore */ }
  return 'slider';
}

function loadAutoGas(): boolean {
  try { return localStorage.getItem(AUTOGAS_KEY) === '1'; } catch { return false; }
}

let mounted = false;
let rootEl: HTMLElement | null = null;
let orientEl: HTMLElement | null = null;
let lapBadgeEl: HTMLElement | null = null;
let boostPadEl: HTMLElement | null = null;
let boostLblEl: HTMLElement | null = null;
let boostPctEl: HTMLElement | null = null;
let lastLapKey = '';
let lastBoostKey = '';
let lastVib = 0;

/** Subtle haptic pulse on Android handhelds (no-op on iOS Safari or desktop). */
export function vibrateTouch(strength: number) {
  if (!touchFeed.active || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const now = performance.now();
  if (now - lastVib < 75 || strength < 0.22) return;
  lastVib = now;
  try { navigator.vibrate(Math.round(8 + Math.min(1, strength) * 18)); } catch { /* ignore */ }
}

export function mountTouchControls() {
  if (mounted || typeof document === 'undefined') return;
  const forceTouch = /[?&]touch=1(&|$)/.test(location.search);
  const hasTouchInput = isHandheld() || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && matchMedia('(any-pointer: coarse)').matches);
  if (!hasTouchInput && !forceTouch) return;
  mounted = true;
  touchFeed.active = true;

  let steerMode: SteerMode = loadSteerMode();
  let autoGas = loadAutoGas();
  let left = 0, right = 0;
  let gasHeld = 0, brakeHeld = 0, hbHeld = 0, boostHeld = 0;
  let sliderVal = 0;
  let gyroRaw = 0, gyroSmooth = 0, gyroZero = 0;
  let gyroListening = false;
  let visible = false;

  const style = document.createElement('style');
  style.textContent = `
    #t84-touch {
      position: fixed; inset: 0; z-index: 90; pointer-events: none;
      touch-action: none; user-select: none; -webkit-user-select: none;
      -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
      transition: opacity 0.18s ease;
    }
    #t84-touch * {
      touch-action: none; user-select: none; -webkit-user-select: none;
      -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
    }
    #t84-touch.hidden { opacity: 0; pointer-events: none; }
    #t84-touch.hidden * { pointer-events: none !important; }
    .t84-top {
      position: absolute; top: max(8px, env(safe-area-inset-top)); right: max(10px, env(safe-area-inset-right));
      display: flex; gap: 6px; flex-wrap: nowrap; pointer-events: auto;
    }
    .t84-mini {
      padding: 7px 10px; border-radius: 9px; border: 1px solid rgba(233, 228, 216, 0.28);
      background: rgba(11, 14, 13, 0.72); color: #efeadd;
      font: 700 11px/1.15 -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
      touch-action: manipulation;
    }
    .t84-mini.on { border-color: #ebb62e; background: rgba(235, 182, 46, 0.32); color: #fff7dc; }
    .t84-mini:active { transform: scale(0.95); }

    /* Left zone: Analog slider OR Dual steer buttons OR Gyro gauge */
    .t84-left {
      position: absolute; bottom: max(14px, env(safe-area-inset-bottom)); left: max(14px, env(safe-area-inset-left));
      display: flex; align-items: flex-end; gap: 10px; pointer-events: auto;
    }
    .t84-slider {
      position: relative; width: clamp(168px, 34vw, 256px); height: clamp(68px, 14vw, 90px);
      border-radius: 18px; border: 1.5px solid rgba(233, 228, 216, 0.30);
      background: rgba(11, 14, 13, 0.50); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
      touch-action: none; display: flex; align-items: center; justify-content: center; overflow: hidden;
    }
    .t84-slider.on { border-color: #ebb62e; background: rgba(11, 14, 13, 0.62); }
    .t84-slider-track {
      position: absolute; left: 16px; right: 16px; height: 4px; border-radius: 2px;
      background: rgba(239, 234, 221, 0.22);
    }
    .t84-slider-center {
      position: absolute; left: 50%; top: 20%; bottom: 20%; width: 2px; transform: translateX(-50%);
      background: rgba(235, 182, 46, 0.45);
    }
    .t84-slider-knob {
      position: absolute; left: 50%; top: 50%; width: 44px; height: 44px;
      margin: -22px 0 0 -22px; border-radius: 50%;
      background: rgba(235, 182, 46, 0.90); border: 2px solid #fff7dc;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
      display: flex; align-items: center; justify-content: center;
      color: #0b0e0d; font: 800 13px/1 system-ui, sans-serif;
      will-change: transform;
    }
    .t84-slider-lbl {
      position: absolute; bottom: 6px; left: 0; right: 0; text-align: center;
      font: 600 10px/1 -apple-system, 'PingFang SC', sans-serif; color: rgba(239, 234, 221, 0.7); letter-spacing: 0.04em;
      pointer-events: none;
    }
    .t84-gyro-bar {
      width: clamp(140px, 28vw, 200px); padding: 8px 12px; border-radius: 14px;
      border: 1.5px solid rgba(235, 182, 46, 0.45); background: rgba(11, 14, 13, 0.56);
      color: #efeadd; font: 700 11px/1.2 -apple-system, 'PingFang SC', sans-serif;
      display: flex; flex-direction: column; gap: 6px; backdrop-filter: blur(6px);
    }
    .t84-gyro-meter { position: relative; height: 6px; border-radius: 3px; background: rgba(239,234,221,0.2); overflow: hidden; }
    .t84-gyro-dot { position: absolute; left: 50%; top: -2px; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #ebb62e; }

    /* Right zone: Handbrake + Brake + Gas */
    .t84-right {
      position: absolute; bottom: max(14px, env(safe-area-inset-bottom)); right: max(14px, env(safe-area-inset-right));
      display: flex; gap: 10px; align-items: flex-end; pointer-events: auto;
    }
    .t84-pad {
      width: clamp(64px, 12vw, 90px); height: clamp(64px, 12vw, 90px);
      border-radius: 16px; border: 1.5px solid rgba(233, 228, 216, 0.30);
      background: rgba(11, 14, 13, 0.52); color: #efeadd;
      font: 700 18px/1 -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
      touch-action: none;
    }
    .t84-pad span { font-size: 10px; font-weight: 600; opacity: 0.85; }
    .t84-pad.on { background: rgba(235, 182, 46, 0.38); border-color: #ebb62e; transform: scale(0.95); }
    .t84-pad.gas { height: clamp(82px, 15vw, 114px); background: rgba(22, 101, 52, 0.48); border-color: rgba(74, 222, 128, 0.50); }
    .t84-pad.gas.auto { border-color: #ebb62e; box-shadow: inset 0 0 0 1px rgba(235,182,46,0.55); }
    .t84-pad.brk { background: rgba(153, 27, 27, 0.48); border-color: rgba(248, 113, 113, 0.50); }
    .t84-pad.hb { width: clamp(50px, 9.5vw, 68px); height: clamp(50px, 9.5vw, 68px); font-size: 13px; }
    .t84-pad.boost {
      width: clamp(56px, 10.5vw, 76px); height: clamp(56px, 10.5vw, 76px); font-size: 13px;
      background: rgba(154, 52, 18, 0.58); border-color: rgba(251, 146, 60, 0.72); color: #ffedd5;
    }
    .t84-pad.boost.on {
      background: rgba(235, 182, 46, 0.72); border-color: #fff7dc; color: #0b0e0d;
    }
    /* Tablet ergonomics (iPad Pro) */
    @media (min-width: 900px) and (min-height: 600px) {
      .t84-top { top: max(14px, env(safe-area-inset-top)); right: max(18px, env(safe-area-inset-right)); gap: 8px; }
      .t84-mini { padding: 9px 14px; font-size: 13px; border-radius: 10px; }
      .t84-left { bottom: max(28px, env(safe-area-inset-bottom)); left: max(28px, env(safe-area-inset-left)); gap: 14px; }
      .t84-right { bottom: max(28px, env(safe-area-inset-bottom)); right: max(28px, env(safe-area-inset-right)); gap: 14px; }
    }

    /* Dismissible portrait orientation nudge */
    #t84-orient {
      position: fixed; left: 50%; top: max(52px, calc(env(safe-area-inset-top) + 42px));
      transform: translateX(-50%); z-index: 95;
      padding: 7px 14px; border-radius: 999px;
      background: rgba(11, 14, 13, 0.86); border: 1px solid rgba(235, 182, 46, 0.55);
      color: #efeadd; font: 600 12px/1.2 -apple-system, 'PingFang SC', sans-serif;
      display: none; align-items: center; gap: 8px; white-space: nowrap;
      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
    }
    #t84-orient button {
      border: 0; background: rgba(235, 182, 46, 0.22); color: #ebb62e;
      border-radius: 999px; padding: 2px 8px; font: 700 11px/1.2 -apple-system, 'PingFang SC', sans-serif;
    }
  `;
  document.head.appendChild(style);

  rootEl = document.createElement('div');
  rootEl.id = 't84-touch';
  rootEl.className = 'hidden';
  rootEl.innerHTML = `
    <div class="t84-top">
      <span class="t84-mini" id="t84-lap" style="display:none;border-color:rgba(214,173,88,0.65);color:#f3d382">第 1/2 圈</span>
      <button type="button" class="t84-mini" data-act="weather">🌧️ 秋雨</button>
      <button type="button" class="t84-mini" data-act="steer">转向: 滑条</button>
      <button type="button" class="t84-mini" data-act="autogas">自动油门</button>
      <button type="button" class="t84-mini" data-act="camera">视角</button>
      <button type="button" class="t84-mini" data-act="reset">复位</button>
      <button type="button" class="t84-mini" data-act="pause">暂停</button>
    </div>
    <div class="t84-left" id="t84-left-zone">
      <div class="t84-slider" id="t84-slider">
        <div class="t84-slider-track"></div>
        <div class="t84-slider-center"></div>
        <div class="t84-slider-knob" id="t84-knob">◀▶</div>
        <div class="t84-slider-lbl">滑动精细转向</div>
      </div>
      <div id="t84-btn-steer" style="display:none;gap:10px">
        <div class="t84-pad" data-k="left">◀<span>左转</span></div>
        <div class="t84-pad" data-k="right">▶<span>右转</span></div>
      </div>
      <div class="t84-gyro-bar" id="t84-gyro-bar" style="display:none">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span>重力转向</span>
          <button type="button" class="t84-mini" style="padding:3px 7px" data-act="cal">归零</button>
        </div>
        <div class="t84-gyro-meter"><div class="t84-gyro-dot" id="t84-gyro-dot"></div></div>
      </div>
    </div>
    <div class="t84-right">
      <div class="t84-pad boost" id="t84-boost" data-k="boost" style="display:none"><b id="t84-boost-lbl">🔥 氮气</b><span id="t84-boost-pct">50%</span></div>
      <div class="t84-pad hb" data-k="hb">手刹<span>漂移</span></div>
      <div class="t84-pad brk" data-k="brake">刹车<span>倒车</span></div>
      <div class="t84-pad gas" data-k="gas">油门<span>加速</span></div>
    </div>
  `;
  document.body.appendChild(rootEl);

  orientEl = document.createElement('div');
  orientEl.id = 't84-orient';
  orientEl.innerHTML = `<span>横屏游玩视野更佳</span><button type="button">知道了</button>`;
  document.body.appendChild(orientEl);
  let orientDismissed = false;
  orientEl.querySelector('button')?.addEventListener('click', (e) => {
    e.stopPropagation();
    orientDismissed = true;
    orientEl!.style.display = 'none';
  });
  const checkOrient = () => {
    if (!orientEl || orientDismissed) return;
    const portrait = isHandheld() && window.innerHeight > window.innerWidth * 1.15;
    orientEl.style.display = portrait ? 'flex' : 'none';
  };
  checkOrient();
  window.addEventListener('resize', checkOrient);
  window.addEventListener('orientationchange', checkOrient);

  const sliderEl = rootEl.querySelector('#t84-slider') as HTMLElement;
  const knobEl = rootEl.querySelector('#t84-knob') as HTMLElement;
  const btnSteerEl = rootEl.querySelector('#t84-btn-steer') as HTMLElement;
  const gyroBarEl = rootEl.querySelector('#t84-gyro-bar') as HTMLElement;
  const gyroDotEl = rootEl.querySelector('#t84-gyro-dot') as HTMLElement;
  const steerBtn = rootEl.querySelector('[data-act="steer"]') as HTMLButtonElement;
  const weatherBtn = rootEl.querySelector('[data-act="weather"]') as HTMLButtonElement;
  lapBadgeEl = rootEl.querySelector('#t84-lap') as HTMLElement | null;
  boostPadEl = rootEl.querySelector('#t84-boost') as HTMLElement | null;
  boostLblEl = rootEl.querySelector('#t84-boost-lbl') as HTMLElement | null;
  boostPctEl = rootEl.querySelector('#t84-boost-pct') as HTMLElement | null;
  const syncWeatherBtn = () => { const w = getWeatherPreset(); weatherBtn.textContent = `${w.icon} ${w.label.slice(0, 2)}`; };
  syncWeatherBtn();
  onWorldModChange(syncWeatherBtn);
  weatherBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); cycleWeather(1); });
  const autoGasBtn = rootEl.querySelector('[data-act="autogas"]') as HTMLButtonElement;
  const gasPad = rootEl.querySelector('[data-k="gas"]') as HTMLElement;

  const syncPedals = () => {
    touchFeed.brake = brakeHeld;
    touchFeed.handbrake = hbHeld;
    touchFeed.boost = !visible ? 0 : boostHeld;
    touchFeed.throttle = !visible ? 0 : (gasHeld || (autoGas && !brakeHeld && !hbHeld ? 1 : 0));
    touchFeed.analogPedals = false;
  };

  const syncSteer = () => {
    if (!visible) {
      touchFeed.steer = 0;
      return;
    }
    if (steerMode === 'slider') {
      touchFeed.steer = sliderVal;
      touchFeed.analogSteer = true;
    } else if (steerMode === 'buttons') {
      touchFeed.steer = right - left;
      touchFeed.analogSteer = false;
    } else {
      touchFeed.steer = gyroSmooth;
      touchFeed.analogSteer = true;
    }
  };

  const onOrientation = (e: DeviceOrientationEvent) => {
    if (steerMode !== 'gyro') return;
    const landscape = window.innerWidth > window.innerHeight;
    let tilt = landscape ? (e.beta ?? 0) : (e.gamma ?? 0);
    const ang = (screen.orientation?.angle ?? (window as any).orientation ?? 0);
    if (landscape && (ang === 270 || ang === -90)) tilt = -tilt;
    gyroRaw = tilt;
    let delta = tilt - gyroZero;
    // 2.5° deadzone + smooth low-pass filter
    if (Math.abs(delta) < 2.5) delta = 0;
    else delta -= Math.sign(delta) * 2.5;
    const target = Math.max(-1, Math.min(1, delta / 26));
    gyroSmooth += (target - gyroSmooth) * 0.32;
    gyroDotEl.style.transform = `translateX(${(gyroSmooth * 60).toFixed(1)}px)`;
    syncSteer();
  };

  const applySteerMode = async (mode: SteerMode, askPerm = false) => {
    if (mode === 'gyro' && askPerm && typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
      const res = await (DeviceOrientationEvent as any).requestPermission().catch(() => 'denied');
      if (res !== 'granted') mode = 'slider';
    }
    steerMode = mode;
    try { localStorage.setItem(STEER_KEY, mode); } catch { /* ignore */ }
    sliderEl.style.display = mode === 'slider' ? 'flex' : 'none';
    btnSteerEl.style.display = mode === 'buttons' ? 'flex' : 'none';
    gyroBarEl.style.display = mode === 'gyro' ? 'flex' : 'none';
    const labels: Record<SteerMode, string> = { slider: '转向: 滑条', buttons: '转向: 按键', gyro: '转向: 重力' };
    steerBtn.textContent = labels[mode];
    steerBtn.classList.toggle('on', mode === 'gyro');
    if (mode === 'gyro' && !gyroListening) {
      gyroListening = true;
      gyroZero = gyroRaw;
      gyroSmooth = 0;
      window.addEventListener('deviceorientation', onOrientation);
    } else if (mode !== 'gyro' && gyroListening) {
      gyroListening = false;
      window.removeEventListener('deviceorientation', onOrientation);
    }
    syncSteer();
  };

  const applyAutoGas = () => {
    try { localStorage.setItem(AUTOGAS_KEY, autoGas ? '1' : '0'); } catch { /* ignore */ }
    autoGasBtn.classList.toggle('on', autoGas);
    gasPad.classList.toggle('auto', autoGas);
    syncPedals();
  };

  // Analog touch slider with strict pointer capture
  let sliderPointer: number | null = null;
  const updateSlider = (clientX: number) => {
    const r = sliderEl.getBoundingClientRect();
    const half = Math.max(24, r.width * 0.42);
    const raw = (clientX - (r.left + r.width * 0.5)) / half;
    const clamped = Math.max(-1, Math.min(1, raw));
    // Gentle center deadzone (5%) + progressive curve for fine wet-tarmac control
    const abs = Math.abs(clamped);
    const dead = abs < 0.05 ? 0 : (abs - 0.05) / 0.95;
    sliderVal = Math.sign(clamped) * Math.pow(dead, 1.18);
    knobEl.style.transform = `translateX(${(clamped * (r.width * 0.36)).toFixed(1)}px)`;
    syncSteer();
  };
  sliderEl.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    sliderPointer = e.pointerId;
    try { sliderEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    sliderEl.classList.add('on');
    updateSlider(e.clientX);
  });
  sliderEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sliderPointer) return;
    e.preventDefault(); e.stopPropagation();
    updateSlider(e.clientX);
  });
  const releaseSlider = (e: PointerEvent) => {
    if (e.pointerId !== sliderPointer) return;
    sliderPointer = null;
    sliderVal = 0;
    sliderEl.classList.remove('on');
    knobEl.style.transform = 'translateX(0px)';
    syncSteer();
  };
  sliderEl.addEventListener('pointerup', releaseSlider);
  sliderEl.addEventListener('pointercancel', releaseSlider);
  const blockTouchZoom = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
  sliderEl.addEventListener('touchstart', blockTouchZoom, { passive: false });
  sliderEl.addEventListener('touchend', blockTouchZoom, { passive: false });

  // Dual button & pedal pads with pointer capture (no accidental drop on thumb drift)
  const bindPad = (sel: string, cb: (v: number) => void) => {
    const el = rootEl!.querySelector(sel) as HTMLElement | null;
    if (!el) return;
    const ids = new Set<number>();
    const down = (e: PointerEvent) => {
      e.preventDefault(); e.stopPropagation();
      ids.add(e.pointerId);
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      el.classList.add('on');
      cb(1);
    };
    const up = (e: PointerEvent) => {
      if (!ids.delete(e.pointerId)) return;
      if (!ids.size) { el.classList.remove('on'); cb(0); }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('touchstart', blockTouchZoom, { passive: false });
    el.addEventListener('touchend', blockTouchZoom, { passive: false });
  };

  bindPad('[data-k="left"]', v => { left = v; syncSteer(); });
  bindPad('[data-k="right"]', v => { right = v; syncSteer(); });
  bindPad('[data-k="gas"]', v => { gasHeld = v; syncPedals(); });
  bindPad('[data-k="brake"]', v => { brakeHeld = v; syncPedals(); });
  bindPad('[data-k="hb"]', v => { hbHeld = v; if (v) vibrateTouch(0.35); syncPedals(); });
  bindPad('[data-k="boost"]', v => { boostHeld = v; if (v) vibrateTouch(0.42); syncPedals(); });

  // Top action buttons
  steerBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const order: SteerMode[] = ['slider', 'buttons', 'gyro'];
    const next = order[(order.indexOf(steerMode) + 1) % order.length];
    void applySteerMode(next, true);
  });
  autoGasBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    autoGas = !autoGas;
    applyAutoGas();
  });
  rootEl.querySelector('[data-act="cal"]')?.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    gyroZero = gyroRaw;
    gyroSmooth = 0;
    syncSteer();
  });

  (['camera', 'reset', 'pause'] as Action[]).forEach(act => {
    rootEl!.querySelector(`[data-act="${act}"]`)?.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      touchFeed.queue.push(act);
    });
  });

  // Expose visibility setter hook
  (rootEl as any).__syncVis = (show: boolean) => {
    visible = show;
    if (!show) {
      left = right = gasHeld = brakeHeld = hbHeld = boostHeld = sliderVal = 0;
      knobEl.style.transform = 'translateX(0px)';
      sliderEl.classList.remove('on');
      rootEl!.querySelectorAll('.t84-pad.on').forEach(el => el.classList.remove('on'));
    }
    syncSteer();
    syncPedals();
  };

  // Initialize saved preferences (without requesting iOS gyro permission before user tap)
  void applySteerMode(steerMode === 'gyro' ? 'slider' : steerMode, false);
  applyAutoGas();
}

export function setTouchControlsVisible(show: boolean) {
  if (!rootEl) return;
  rootEl.classList.toggle('hidden', !show);
  (rootEl as any).__syncVis?.(show);
}

export function syncTouchLap(lap?: number, totalLaps?: number) {
  if (!lapBadgeEl) return;
  if (!totalLaps || totalLaps <= 1) {
    if (lastLapKey !== '') { lastLapKey = ''; lapBadgeEl.style.display = 'none'; }
    return;
  }
  const key = `${lap ?? 1}/${totalLaps}`;
  if (key !== lastLapKey) {
    lastLapKey = key;
    lapBadgeEl.textContent = `第 ${key} 圈`;
    lapBadgeEl.style.display = 'inline-block';
  }
}

export function syncTouchTelemetry(s: HudState) {
  syncTouchLap(s.lap, s.totalLaps);
  if (!boostPadEl || !boostLblEl || !boostPctEl) return;
  if (s.mode === 'arcade' && s.arcade) {
    const pct = Math.round(s.arcade.nitro * 100);
    const key = `arc:${pct}:${s.arcade.nitroActive ? 1 : 0}`;
    if (key !== lastBoostKey) {
      lastBoostKey = key;
      boostPadEl.style.display = 'flex';
      boostLblEl.textContent = '🔥 氮气';
      boostPctEl.textContent = `${pct}%`;
    }
  } else if (lastBoostKey !== 'off') {
    lastBoostKey = 'off';
    boostPadEl.style.display = 'none';
  }
}
