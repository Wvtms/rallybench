/**
 * 巅峰拉力 · 极速版 — 两大核心玩法模式引擎（480Hz 确定性物理逻辑，无 DOM / WebGPU 依赖）
 *
 * 1. 'rally'  🏁 拉力模式：经典拉力计时赛 + 可选 1v1 智能对手同屏对决 + 中文领航员弯道路书
 * 2. 'arcade' 🔥 街机模式：28 秒检查点生死倒计时（每 350 米 +13.5 秒 / +1,500 分 / 补给氮气）+ 480Hz 1x–5x 漂移连击（2.6 秒自动结算，撞车断连，漂移充能氮气）+ 评级勋章
 */
import type { ArcadeHud, ArcadeMedal, GameModeId } from '../types.ts';
import type { Car, Controls } from '../physics/car.ts';
import { DT } from '../physics/params.ts';
import { atan2, hypot } from '../physics/num.ts';
import { FINISH, START } from './stage.ts';
import { setCarId, type CarId } from './garage.ts';

export interface GameModeSpec {
  readonly id: GameModeId;
  readonly icon: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly desc: string;
  readonly defaultCar: CarId;
}

export const MODE_ORDER: readonly GameModeId[] = ['rally', 'arcade'];

export const GAME_MODES: Record<GameModeId, GameModeSpec> = {
  rally: {
    id: 'rally',
    icon: '🏁',
    label: '拉力模式',
    shortLabel: '拉力',
    desc: '经典赛段计时 · 可选 1 对 1 智能对手 · 中文领航员路书',
    defaultCar: 'wrc',
  },
  arcade: {
    id: 'arcade',
    icon: '🔥',
    label: '街机模式',
    shortLabel: '街机',
    desc: '28 秒检查点生死续命 · 480Hz 漂移连击积分 · 氮气加速',
    defaultCar: 'drift',
  },
};

const MODE_KEY = 'apexrally.mode.v2';
const ARCADE_BEST_KEY = 'apexrally.arcade.best.v2';

function readStorage(key: string): string | null {
  try { return typeof localStorage === 'object' ? localStorage.getItem(key) : null; } catch { return null; }
}
function writeStorage(key: string, val: string) {
  try { if (typeof localStorage === 'object') localStorage.setItem(key, val); } catch { /* ignore */ }
}

const initMode = (): GameModeId => {
  const s = readStorage(MODE_KEY);
  return s === 'rally' || s === 'arcade' ? s : 'rally';
};

let currentMode: GameModeId = initMode();
const modeListeners = new Set<(mode: GameModeId) => void>();

export function getGameMode(): GameModeId { return currentMode; }
export function getGameModeSpec(id: GameModeId = currentMode): GameModeSpec { return GAME_MODES[id]; }

export function setGameMode(id: GameModeId, autoPickCar = false): GameModeSpec {
  if (!(id in GAME_MODES)) return GAME_MODES[currentMode];
  currentMode = id;
  writeStorage(MODE_KEY, id);
  if (autoPickCar) setCarId(GAME_MODES[id].defaultCar);
  modeListeners.forEach(fn => fn(id));
  return GAME_MODES[id];
}

export function cycleGameMode(dir: 1 | -1 = 1, autoPickCar = true): GameModeSpec {
  const idx = MODE_ORDER.indexOf(currentMode);
  const next = MODE_ORDER[(idx + dir + MODE_ORDER.length) % MODE_ORDER.length];
  return setGameMode(next, autoPickCar);
}

export function onModeChange(fn: (mode: GameModeId) => void): () => void {
  modeListeners.add(fn);
  return () => modeListeners.delete(fn);
}

export function getArcadeBestScore(): number {
  const n = Number(readStorage(ARCADE_BEST_KEY));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}
export function saveArcadeBestScore(score: number): boolean {
  const s = Math.round(score);
  const old = getArcadeBestScore();
  if (s > old) {
    writeStorage(ARCADE_BEST_KEY, String(s));
    return true;
  }
  return false;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
// ============================================================================
// ARCADE MODE 480Hz ENGINE (28s Checkpoint Survival + 1x-5x Drift Combo + Nitro)
// ============================================================================

export const ARCADE_INIT_TIME = 28.0;
export const ARCADE_CHECKPOINT_STEP = 350;
export const ARCADE_CHECKPOINT_BONUS_SEC = 13.5;
export const ARCADE_CHECKPOINT_BONUS_PTS = 1500;
export const ARCADE_DRIFT_SETTLE_SEC = 2.6;

export function arcadeMedalFor(score: number): { medal: ArcadeMedal; title: string } {
  if (score >= 22000) return { medal: 'SSS', title: '极速传说' };
  if (score >= 13000) return { medal: 'S', title: '弯道主宰' };
  if (score >= 7000) return { medal: 'A', title: '漂移专家' };
  if (score >= 3000) return { medal: 'B', title: '街头高手' };
  return { medal: 'C', title: '新锐车手' };
}

export class ArcadeModeEngine {
  timeLeft = ARCADE_INIT_TIME;
  private nextCpDist = ARCADE_CHECKPOINT_STEP;
  private lastCpDist = 0;
  checkpointsPassed = 0;
  score = 0;
  private driftPending = 0;
  private driftCombo = 1;
  private driftChainTime = 0;
  private driftIdle = 0;
  private driftDir = 0;
  private isDrifting = false;
  private nitro = 0.50;
  private nitroActive = false;
  private banner = '';
  private bannerTone: 'bonus' | 'bank' | 'break' | '' = '';
  private bannerTimer = 0;
  private brokenTimer = 0;
  private flameTimer = 0;
  timedOut = false;
  totalDriftScore = 0;
  maxDriftBank = 0;

  readonly hud: ArcadeHud = {
    timeLeft: ARCADE_INIT_TIME,
    nextCheckpointDist: ARCADE_CHECKPOINT_STEP,
    checkpointProgress: 0,
    checkpointsPassed: 0,
    score: 0,
    driftPending: 0,
    driftCombo: 1,
    isDrifting: false,
    settleProgress: 0,
    broken: false,
    nitro: 0.50,
    nitroActive: false,
    medal: 'C',
    medalTitle: '新锐车手',
    banner: '',
    bannerTone: '',
    timedOut: false,
    totalDriftScore: 0,
    maxDriftBank: 0,
  };

  reset() {
    this.timeLeft = ARCADE_INIT_TIME;
    this.nextCpDist = ARCADE_CHECKPOINT_STEP;
    this.lastCpDist = 0;
    this.checkpointsPassed = 0;
    this.score = 0;
    this.driftPending = 0;
    this.driftCombo = 1;
    this.driftChainTime = 0;
    this.driftIdle = 0;
    this.driftDir = 0;
    this.isDrifting = false;
    this.nitro = 0.50;
    this.nitroActive = false;
    this.banner = '';
    this.bannerTone = '';
    this.bannerTimer = 0;
    this.brokenTimer = 0;
    this.flameTimer = 0;
    this.timedOut = false;
    this.totalDriftScore = 0;
    this.maxDriftBank = 0;
    this.syncHud(0, FINISH - START);
  }

  private showBanner(text: string, tone: 'bonus' | 'bank' | 'break', duration = 2.1) {
    this.banner = text;
    this.bannerTone = tone;
    this.bannerTimer = duration;
  }

  private bankDrift() {
    if (this.driftPending < 5) {
      this.driftPending = 0;
      this.driftCombo = 1;
      this.driftChainTime = 0;
      this.driftIdle = 0;
      this.driftDir = 0;
      return;
    }
    const pts = Math.round(this.driftPending * this.driftCombo);
    this.score += pts;
    this.totalDriftScore += pts;
    this.maxDriftBank = Math.max(this.maxDriftBank, pts);
    if (this.bannerTone !== 'bonus' || this.bannerTimer < 0.8) {
      this.showBanner(`漂移结算 +${pts.toLocaleString('zh-CN')} 分 (${this.driftCombo}x)`, 'bank', 1.9);
    }
    this.driftPending = 0;
    this.driftCombo = 1;
    this.driftChainTime = 0;
    this.driftIdle = 0;
    this.driftDir = 0;
  }

  /** Settle remaining drift & award remaining-seconds bonus on crossing the finish line! */
  onFinish(car: Car, cumDist: number, totalDist: number) {
    if (this.driftPending >= 5) this.bankDrift();
    if (!this.timedOut && this.timeLeft > 0) {
      const timeBonus = Math.round(this.timeLeft * 200);
      this.score += timeBonus;
      this.showBanner(`冲线剩余时间奖励 +${timeBonus.toLocaleString('zh-CN')} 分`, 'bonus', 3.0);
    }
    this.nitroActive = false;
    car.boostForce = 0;
    saveArcadeBestScore(this.score);
    this.syncHud(cumDist, totalDist);
  }

  /**
   * One 480Hz physics step during active driving.
   * Returns true if countdown timer reached 0 (timeout finish!).
   */
  step(car: Car, ctrl: Controls, boostHeld: boolean, cumDist: number, totalDist: number): boolean {
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - DT);
      if (this.bannerTimer <= 0) { this.banner = ''; this.bannerTone = ''; }
    }
    if (this.brokenTimer > 0) this.brokenTimer = Math.max(0, this.brokenTimer - DT);

    // ---- 1. 350m Checkpoint survival timer & score & nitro refill
    while (cumDist >= this.nextCpDist && this.nextCpDist < totalDist - 25) {
      this.timeLeft += ARCADE_CHECKPOINT_BONUS_SEC;
      this.score += ARCADE_CHECKPOINT_BONUS_PTS;
      this.nitro = Math.min(1, this.nitro + 0.38);
      this.checkpointsPassed++;
      this.lastCpDist = this.nextCpDist;
      this.nextCpDist += ARCADE_CHECKPOINT_STEP;
      this.showBanner(`检查点 +${ARCADE_CHECKPOINT_BONUS_SEC} 秒 · +1,500 分 · 氮气补给`, 'bonus', 2.4);
    }

    this.timeLeft = Math.max(0, this.timeLeft - DT);
    if (this.timeLeft <= 0) {
      this.timedOut = true;
      if (this.driftPending >= 5) this.bankDrift();
      this.nitroActive = false;
      car.boostForce = 0;
      saveArcadeBestScore(this.score);
      this.syncHud(cumDist, totalDist);
      return true;
    }

    // ---- 2. 480Hz Lateral Slip Drift Combo (1x-5x, 2.6s auto-settle, crash break, N2O charge)
    if (car.hit > 1.15 && (this.driftPending > 0 || this.isDrifting)) {
      // Hard impact breaks active drift combo!
      this.driftPending = 0;
      this.driftCombo = 1;
      this.driftChainTime = 0;
      this.driftIdle = 0;
      this.driftDir = 0;
      this.isDrifting = false;
      this.brokenTimer = 1.6;
      this.showBanner('碰撞断连！连击积分清零', 'break', 1.7);
    } else {
      const vh = hypot(car.vel[0], car.vel[1]);
      const vfwd = car.speed;
      const vside = car.sideSpeed;
      const slipAngle = vh > 7.2 && vfwd > 3.2 ? Math.abs(atan2(vside, Math.max(vfwd, 2.0))) : 0;
      const edgeLim = Math.max(car.road.edgeL, car.road.edgeR) + 1.8;
      const driftingNow = vh > 7.5 && vfwd > 3.5 && slipAngle > 0.145 && car.air < 0.22 && Math.abs(car.d) < edgeLim;
      this.isDrifting = driftingNow;

      if (driftingNow) {
        const dir = vside >= 0 ? 1 : -1;
        if (this.driftDir !== 0 && dir !== this.driftDir && this.driftPending > 25) {
          // Manji / pendulum drift switch bonus!
          this.driftChainTime += 0.45;
        }
        this.driftDir = dir;
        this.driftIdle = 0;
        this.driftChainTime += DT;

        this.driftCombo = this.driftChainTime >= 7.0 ? 5
          : this.driftChainTime >= 4.6 ? 4
          : this.driftChainTime >= 2.6 ? 3
          : this.driftChainTime >= 1.1 ? 2 : 1;

        const angleFactor = clamp((slipAngle - 0.13) / 0.36, 0.25, 2.3);
        const ptsPerSec = (270 + 23 * vh) * angleFactor;
        this.driftPending += ptsPerSec * DT;

        // Drifting simultaneously charges N2O tank!
        const n2oCharge = (0.095 + 0.095 * clamp(slipAngle / 0.42, 0, 1)) * DT;
        this.nitro = Math.min(1, this.nitro + n2oCharge);
      } else if (this.driftPending > 0) {
        this.driftIdle += DT;
        if (this.driftIdle >= ARCADE_DRIFT_SETTLE_SEC) {
          this.bankDrift();
        }
      }
    }

    // ---- 3. N2O Nitro Rocket Boost Deployment
    if (boostHeld && this.nitro > 0.008 && ctrl.brake < 0.4) {
      this.nitroActive = true;
      this.nitro = Math.max(0, this.nitro - 0.23 * DT);
      ctrl.throttle = Math.max(ctrl.throttle, 0.94);
      car.boostForce = 4800;
      this.flameTimer -= DT;
      if (this.flameTimer <= 0) {
        car.drive.pop = Math.max(car.drive.pop, 0.72);
        this.flameTimer = 0.11;
      }
    } else {
      this.nitroActive = false;
      car.boostForce = 0;
      this.flameTimer = 0;
    }

    this.syncHud(cumDist, totalDist);
    return false;
  }

  syncHud(cumDist: number, totalDist: number) {
    const h = this.hud;
    const targetDist = this.nextCpDist < totalDist - 25 ? this.nextCpDist : totalDist;
    const segLen = Math.max(1, targetDist - this.lastCpDist);
    h.timeLeft = this.timeLeft;
    h.nextCheckpointDist = Math.max(0, targetDist - cumDist);
    h.checkpointProgress = clamp((cumDist - this.lastCpDist) / segLen, 0, 1);
    h.checkpointsPassed = this.checkpointsPassed;
    h.score = Math.round(this.score);
    h.driftPending = Math.round(this.driftPending);
    h.driftCombo = this.driftCombo;
    h.isDrifting = this.isDrifting;
    h.settleProgress = this.driftPending > 0 && !this.isDrifting ? clamp(1 - this.driftIdle / ARCADE_DRIFT_SETTLE_SEC, 0, 1) : (this.isDrifting ? 1 : 0);
    h.broken = this.brokenTimer > 0;
    h.nitro = this.nitro;
    h.nitroActive = this.nitroActive;
    const { medal, title } = arcadeMedalFor(this.score + Math.round(this.driftPending * this.driftCombo));
    h.medal = medal;
    h.medalTitle = title;
    h.banner = this.banner;
    h.bannerTone = this.bannerTone;
    h.timedOut = this.timedOut;
    h.totalDriftScore = this.totalDriftScore;
    h.maxDriftBank = this.maxDriftBank;
  }
}
