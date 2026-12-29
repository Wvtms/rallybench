/**
 * Offline / Static-Pages 1v1 Competitive AI Rival (#88 银焰竞速对手) for APEX RALLY 极速版.
 *
 * Implements the native `Mate` interface with:
 * - Real 480Hz Car physics + Ai/Plan driver + dynamic wide-road overtaking & avoidance
 * - Real Damage model (dents, scrapes, broken glass, loose parts) & 3D spatial CarEvents
 * - Stuck / off-road / flip auto-recovery with +5s penalty and 2s non-contact grace period
 * - Distance-matched time gap, split timing, top speed, and native `RaceView` telemetry
 * - Full replay `Tape` recording & playback (with synced audio/damage events)
 * - No DOM dependency: runs identically in the browser and in headless Node 22 tests.
 */
import type { CarEvent, CarEventType, CarState, RunResult } from '../types.ts';
import type { Opponent } from '../app/frame.ts';
import type { Game, Mate } from './game.ts';
import type { Done, RaceView } from './race.ts';
import { Damage } from '../damage/model.ts';
import type { DamageNow } from '../damage/types.ts';
import { Car } from '../physics/car.ts';
import { Ai, PACE, Plan } from '../physics/ai.ts';
import { clear, copyBody, depth, newBody, overlap } from '../physics/meet.ts';
import { CAR, DT } from '../physics/params.ts';
import { copyCar, lerpCar, newCarState } from '../physics/state.ts';
import { cos, exp, hypot, sin } from '../physics/num.ts';
import { centrePoint } from '../world/track.ts';
import { MENU, ROOM } from './cameras.ts';
import { clamp, sst } from './mat.ts';
import { pose } from './rival.ts';
import { FINISH, SPLITS, START } from './stage.ts';
import { Tape } from './tape.ts';
import { getCarSpec, type GarageCarSpec } from './garage.ts';

export type AiTier = 'rookie' | 'pro' | 'ace';

export interface AiTierSpec {
  readonly id: AiTier;
  readonly label: string;
  readonly zh: string;
  readonly name: string;
  readonly scale: number;
  /** Max subtle throttle trim for wheel-to-wheel competitiveness (0 = pure honest pace). */
  readonly adapt: number;
}

export const AI_TIERS: Record<AiTier, AiTierSpec> = {
  rookie: { id: 'rookie', label: '新手', zh: '新手级', name: '#88 银焰对手 · 新手', scale: 0.90, adapt: 0.04 },
  pro:    { id: 'pro',    label: '职业', zh: '职业级', name: '#88 银焰对手 · 职业', scale: 0.98, adapt: 0.03 },
  ace:    { id: 'ace',    label: '车神', zh: '车神级', name: '#88 银焰对手 · 车神', scale: 1.04, adapt: 0.00 },
};

export const AI_TIER_ORDER: readonly AiTier[] = ['rookie', 'pro', 'ace'];

const TIER_KEY = 'apexrally.aiTier';

export function loadAiTier(): AiTier {
  try {
    const v = localStorage.getItem(TIER_KEY);
    if (v === 'rookie' || v === 'pro' || v === 'ace') return v;
  } catch { /* private mode / Node */ }
  return 'pro';
}

export function saveAiTier(tier: AiTier) {
  try { localStorage.setItem(TIER_KEY, tier); } catch { /* private mode / Node */ }
}

const LANE = 1.65;
const EVERY = 4;             // 4m checkpoint spacing for accurate time-gap calculation
const LOOSE_STEPS = Math.round(2.0 / DT);
const RESET_FINE = 5;
const STUCK_DIST = 2.2;
const STUCK_TIME = 3.5;
const FLIP_TIME = 1.6;
const AGAIN = 96;
const SOON = 16;
const IN = 0.05;
const OWN_BODY = newBody();
const HIS_BODY = newBody();
const CLEAR_OUT = [0, 0];

const FORWARD_EVENTS = new Set<CarEventType>([
  'shiftUp', 'shiftDown', 'splash', 'bang', 'land', 'liftOff', 'backfire',
  'hit', 'scrape', 'crunch', 'shatter', 'torn',
]);

export class AiRival implements Mate {
  readonly lane = -LANE;       // Player car on left (-1.65m), AI #88 on right (+1.65m)
  readonly pauseable = true;   // Offline 1v1 AI supports real pause & instant restart
  readonly body: Car;
  readonly ai: Ai;
  readonly hurt: Damage;
  readonly damage: DamageNow;
  readonly car: CarState = newCarState();
  readonly events: CarEvent[] = [];
  readonly tape = new Tape();
  readonly view: RaceView;

  private game: Game;
  tier: AiTier;
  customScale: number | null;
  private adaptMax: number;

  private a = newCarState();
  private b = newCarState();
  private taped = newCarState();
  private ahead = newBody();
  private P = centrePoint();
  private cuts = 0;
  private tapeCuts = 0;
  private out: Opponent;

  private started = false;
  private parked = false;
  private looseUntil = 0;
  private loose = false;
  private seen = 1;
  private smoothAside = LANE;

  // Timing, splits, gap, and recovery tracking
  private raceClock = 0;
  private lastS = START;
  private fines = 0;
  private topSpeed = 0;
  private splits: number[] = [];
  private nextSplit = 0;
  private ownAt = new Float32Array(1260);
  private hisAt = new Float32Array(1260);
  private aiLap = 1;
  private ownK = 0;
  private hisK = 0;
  private anchorX = 1e9;
  private anchorY = 1e9;
  private stuckT = 0;
  private flipT = 0;
  private evAt = 0;
  private told = new Map<string, number>();

  constructor(game: Game, init: AiTier | number = loadAiTier()) {
    this.game = game;
    if (typeof init === 'number') {
      this.customScale = init;
      this.tier = init <= 0.92 ? 'rookie' : init >= 1.02 ? 'ace' : 'pro';
      this.adaptMax = this.tier === 'ace' ? 0 : 0.03;
    } else {
      this.tier = init;
      this.customScale = null;
      this.adaptMax = AI_TIERS[init].adapt;
    }

    this.body = new Car(game.track, getCarSpec().params);
    this.hurt = new Damage(game.track);
    this.damage = { state: this.hurt, t: 0 };
    this.hurt.onEvent = e => { this.events.push(e); };
    this.body.body.onTouch = q => {
      if (this.game.phase !== 'menu') this.hurt.touch(q, this.body.t, this.body);
    };

    this.ai = new Ai(this.body, this.buildPlan());

    this.view = {
      there: 'here',
      name: this.labelName,
      ready: true,
      ping: 0,
      direct: true,
      me: true,
      other: false,
      no: false,
      starts: 0,
      choice: 'on',
      touch: true,
      touchBy: 'me',
      fit: true,
      gap: null,
      fines: 0,
      progress: 0,
      hits: true,
      silent: false,
      result: null,
      left: false,
      rival: this.labelName,
    };

    this.out = {
      car: this.car,
      events: this.events,
      damage: this.damage,
      show: 1,
      cuts: 0,
      quiet: false,
      tape: this.tape,
    };

    this.parkInMenu();
  }

  get paceScale(): number {
    return this.customScale ?? AI_TIERS[this.tier].scale;
  }

  get labelName(): string {
    return this.customScale !== null
      ? `#88 银焰对手 (${Math.round(this.customScale * 100)}%)`
      : AI_TIERS[this.tier].name;
  }

  private buildPlan(): Plan {
    const s = this.paceScale, p = this.body.p;
    const gripScale = Math.sqrt(Math.max(0.85, p.tarmac.mu / 0.95));
    const powerScale = Math.max(0.9, p.top[5] / 40);
    return new Plan(this.game.track, {
      side: PACE.side * s * Math.min(gripScale, 1.24),
      push: PACE.push * s * Math.min(powerScale, 1.45),
      stop: PACE.stop * s * Math.min(gripScale, 1.28),
      top: Math.max(PACE.top * s, p.top[5] * 0.92 * s),
    }, FINISH + 74);
  }

  /** Match AI #88 physics chassis performance to player's selected garage car class. */
  syncCarSpec(spec: GarageCarSpec = getCarSpec()) {
    this.body.setParams(spec.params);
    this.ai.plan = this.buildPlan();
    if (this.game.phase === 'menu') this.parkInMenu();
  }

  /** Switch AI difficulty live without reloading the page. */
  setTier(tier: AiTier) {
    this.tier = tier;
    this.customScale = null;
    this.adaptMax = AI_TIERS[tier].adapt;
    saveAiTier(tier);
    this.ai.plan = this.buildPlan();
    this.view.name = this.view.rival = this.labelName;
  }

  cycleTier(dir: 1 | -1 = 1): AiTier {
    const idx = (AI_TIER_ORDER.indexOf(this.tier) + dir + AI_TIER_ORDER.length) % AI_TIER_ORDER.length;
    this.setTier(AI_TIER_ORDER[idx]);
    return this.tier;
  }

  dispose() {
    this.events.length = 0;
    this.tape.clear();
  }

  private parkInMenu() {
    this.parked = true;
    this.started = false;
    this.hurt.clear();
    this.body.place(MENU.s - ROOM.behind, ROOM.d - ROOM.left, 0, 0);
    this.body.body.mend();
    this.ai.reset();
    this.ai.out.clutch = 1;
    this.ai.out.brake = 1;
    this.ai.out.throttle = 0;
    this.ai.out.handbrake = 0;
    this.ai.out.steer = MENU.steer * CAR.steerMax;
    this.body.write(this.a);
    this.body.write(this.b);
    copyCar(this.b, this.car);
    this.events.length = 0;
    this.view.gap = null;
    this.view.fines = 0;
    this.view.progress = 0;
    this.view.result = null;
    this.cuts++;
  }

  private placeAtStart() {
    this.parked = false;
    this.started = true;
    this.hurt.clear();
    this.body.place(START, LANE, 0, 0);
    this.body.body.mend();
    this.ai.reset();
    this.ai.aside = LANE;
    this.smoothAside = LANE;
    this.tape.clear();
    this.body.t = 0;
    this.body.write(this.a);
    this.body.write(this.b);
    copyCar(this.b, this.car);
    this.events.length = 0;
    this.body.events.length = 0;
    this.told.clear();

    this.looseUntil = 0;
    this.loose = false;
    this.raceClock = 0;
    this.lastS = START;
    this.aiLap = 1;
    this.fines = 0;
    this.topSpeed = 0;
    this.splits = [];
    this.nextSplit = 0;
    this.ownK = 0;
    this.hisK = 0;
    this.anchorX = this.body.pos[0];
    this.anchorY = this.body.pos[1];
    this.stuckT = 0;
    this.flipT = 0;
    this.evAt = 0;

    this.view.name = this.view.rival = this.labelName;
    this.view.gap = null;
    this.view.fines = 0;
    this.view.progress = clamp(START / this.game.track.length, 0, 1);
    this.view.result = null;
    this.view.hits = true;
    this.cuts++;
    this.tapeCuts = this.cuts;
  }

  get opponent(): Opponent {
    this.out.car = this.car;
    this.out.events = this.events;
    this.out.damage = this.damage;
    this.out.show = this.seen;
    this.out.cuts = this.cuts;
    this.out.quiet = this.game.phase === 'menu';
    this.out.tape = this.tape;
    return this.out;
  }

  begin(tick: number) {
    this.events.length = 0;
    const ph = this.game.phase;
    if (ph === 'menu') {
      if (!this.parked) this.parkInMenu();
      return;
    }
    if (ph === 'countdown' && !this.started) {
      this.placeAtStart();
    }
    // Sync broken world props from player car so AI doesn't hit posts player already knocked over
    const ownBroken = this.game.body.body.broken;
    const aiBroken = this.body.body.broken;
    const list = this.game.body.body.brokenList;
    for (let i = list.length - 1; i >= 0; i--) {
      const idx = list[i];
      if (aiBroken[idx]) break;
      aiBroken[idx] = ownBroken[idx];
    }
    // Check non-contact grace period after reset
    this.loose = tick < this.looseUntil || (this.loose && overlap(this.game.body, this.body));
    this.view.hits = !this.loose;
  }

  before() {
    const own = this.game.body.body;
    if (this.parked || this.loose || this.game.phase === 'menu') {
      own.other = null;
      return;
    }
    copyBody(this.body, this.ahead);
    this.ahead.gentle = this.game.phase !== 'drive';
    own.other = this.ahead;
  }

  after(tick: number, last: boolean) {
    const ph = this.game.phase;
    const t = tick * DT;
    this.body.t = t;

    if (last) this.body.write(this.a);

    if (ph === 'menu') {
      const o = this.ai.out;
      o.clutch = 1; o.brake = 1; o.throttle = 0; o.handbrake = 0; o.steer = MENU.steer * CAR.steerMax;
      this.body.body.other = null;
      this.body.step(o);
      this.body.events.length = 0;
    } else if (ph === 'countdown') {
      const o = this.ai.out;
      o.clutch = 1; o.brake = 1; o.steer = 0;
      o.throttle = clamp((4700 - this.body.drive.rpm) / 500, 0, 1);
      o.handbrake = 0;
      this.ai.hold();
      this.body.body.other = null;
      this.body.step(o);
      this.drainEvents(tick);
    } else if (ph === 'drive' || ph === 'finish') {
      this.updateAside(t);
      const ctrl = this.ai.step();
      // Subtle competitive throttle trim (0 in Ace tier)
      if (this.adaptMax > 0 && this.body.s < FINISH && this.view.result === null) {
        const span = FINISH - START, diffS = ((this.aiLap - 1) * span + this.body.s) - ((this.game.currentLap - 1) * span + this.game.body.s); // positive = AI ahead
        const trim = clamp(-diffS / 65, -1, 1) * this.adaptMax;
        ctrl.throttle = clamp(ctrl.throttle * (1 + trim), 0, 1);
      }
      this.body.body.other = (this.loose || this.aiLap !== this.game.currentLap) ? null : this.game.body.body.self;
      this.body.step(ctrl);
      this.body.body.other = null;
      this.hurt.step(t, this.body);
      this.drainEvents(tick);
      this.stepRules(tick);
    }

    if (last) this.body.write(this.b);
  }

  /** Smooth dynamic lane selection: start-line merge, wide-road overtaking/avoidance, finish roll-out. */
  private updateAside(_t: number) {
    const s = this.body.s;
    let target = 0;

    if (s < START + 40) {
      // Smoothly merge from right-hand start lane (+1.65m) onto racing line
      target = LANE * clamp(1 - (s - START) / 40, 0, 1);
    } else if (s >= FINISH) {
      // Pull neatly to the right lane after the finish line
      target = LANE * clamp((s - FINISH) / 50, 0, 1);
    } else {
      // Check proximity to player car for clean overtaking / wheel-to-wheel avoidance
      const own = this.game.body;
      const ds = own.s - s; // positive = player is ahead of AI
      if (ds > -6 && ds < 22) {
        const dd = own.d - this.body.d;
        if (Math.abs(dd) < 3.5) {
          const P = this.game.track.sample(clamp(s + 8, 0, this.game.track.length), this.P);
          const minD = -P.edgeL + 1.15;
          const maxD = P.edgeR - 1.15;
          const base = this.ai.plan.offset(s + 8);
          // Pick the side with more room away from the player
          const roomRight = maxD - (own.d + 2.35);
          const roomLeft = (own.d - 2.35) - minD;
          let passD = base;
          if (roomRight >= roomLeft && roomRight > -0.3) {
            passD = clamp(own.d + 2.45, minD, maxD);
          } else if (roomLeft > -0.3) {
            passD = clamp(own.d - 2.45, minD, maxD);
          }
          target = passD - base;
        }
      }
    }

    const alpha = 1 - exp(-DT / 0.32);
    this.smoothAside += (target - this.smoothAside) * alpha;
    this.ai.aside = this.smoothAside;
  }

  /** Splits, exact finish interpolation, distance-matched gap, and stuck/flip recovery. */
  private stepRules(tick: number) {
    const B = this.body;
    const s = B.s;
    const v = Math.abs(B.speed);
    const trackLen = this.game.track.length;

    // Only advance race clock once countdown has ended
    if (this.game.hud.countdown <= 0) {
      this.raceClock += DT;
      if (this.view.result === null) {
        this.topSpeed = Math.max(this.topSpeed, v);

        // Record splits
        if (this.nextSplit < SPLITS.length && s >= SPLITS[this.nextSplit] * trackLen) {
          this.splits.push(this.raceClock);
          this.nextSplit++;
        }

        // Exact finish line crossing (or flying lap transition on multi-lap stages)
        if (s >= FINISH && this.lastS < FINISH) {
          const totalLaps = this.game.stageLaps;
          if (this.aiLap < totalLaps) {
            this.splits.push(this.raceClock);
            this.aiLap++;
            const rollD = clamp(B.d, -2.6, 2.6), rollV = clamp(Math.abs(B.speed), 18, 34);
            B.place(START, rollD, 0, rollV);
            this.ai.reset();
            this.hurt.lift(B.t);
            this.lastS = START;
            this.nextSplit = 0;
            this.anchorX = B.pos[0];
            this.anchorY = B.pos[1];
            this.stuckT = 0;
            this.flipT = 0;
            this.cuts++;
            return;
          }
          const exact = this.raceClock - DT * (s - FINISH) / Math.max(s - this.lastS, 1e-6);
          const done: Done = {
            time: exact + this.fines,
            penalties: this.fines,
            splits: [...this.splits],
            topSpeed: this.topSpeed,
          };
          this.view.result = done;
        }
      }

      // Distance-matched time gap (positive = AI #88 is ahead, matching race.ts)
      const span = FINISH - START, totalDist = span * this.game.stageLaps;
      const myCum = (this.game.currentLap - 1) * span + clamp(this.game.body.s - START, 0, span);
      const aiCum = (this.aiLap - 1) * span + clamp(s - START, 0, span);
      const pass = (arr: Float32Array, k: number, posDist: number) => {
        const cap = Math.min(posDist, totalDist);
        while (k < arr.length && k * EVERY <= cap) arr[k++] = this.raceClock;
        return k;
      };
      this.ownK = pass(this.ownAt, this.ownK, myCum);
      this.hisK = pass(this.hisAt, this.hisK, aiCum);
      const k = Math.min(this.ownK, this.hisK) - 1;
      if (k > 0) {
        this.view.gap = this.ownAt[k] + this.game.hud.penalties - this.hisAt[k] - this.fines;
      }
    }

    this.lastS = s;
    this.view.fines = this.fines;
    const spanP = FINISH - START, totalP = spanP * this.game.stageLaps; this.view.progress = clamp(((this.aiLap - 1) * spanP + clamp(s - START, 0, spanP)) / totalP, 0, 1);

    // Stuck / flipped / far-off-road auto-recovery (never leave AI wedged on a tree)
    if (this.view.result === null && this.game.hud.countdown <= 0) {
      const dx = B.pos[0] - this.anchorX;
      const dy = B.pos[1] - this.anchorY;
      this.flipT = B.R[8] < 0.35 ? this.flipT + DT : 0;
      if (dx * dx + dy * dy > STUCK_DIST * STUCK_DIST) {
        this.anchorX = B.pos[0];
        this.anchorY = B.pos[1];
        this.stuckT = 0;
      } else {
        this.stuckT += v < 0.7 ? DT * 1.5 : DT;
      }
      const far = Math.abs(B.d) > 24 || s < -20 || s > trackLen + 110;
      if (far || this.flipT > FLIP_TIME || this.stuckT > STUCK_TIME) {
        const backS = clamp(s - 4, START, FINISH - 12);
        const backD = this.game.track.sample(backS, this.P).lineD * 0.6;
        B.place(backS, backD, 0, 0);
        this.ai.reset();
        this.hurt.lift(B.t);
        this.fines += RESET_FINE;
        this.looseUntil = tick + LOOSE_STEPS;
        this.loose = true;
        this.anchorX = B.pos[0];
        this.anchorY = B.pos[1];
        this.stuckT = 0;
        this.flipT = 0;
        this.cuts++;
      }
    }
  }

  private drainEvents(tick: number) {
    const E = this.body.events;
    if (!E.length) return;
    for (const e of E) {
      if (!FORWARD_EVENTS.has(e.type)) continue;
      const key = e.type + e.wheel;
      const prev = this.told.get(key) ?? -1e9;
      if (tick - prev < (e.type === 'backfire' ? SOON : AGAIN)) continue;
      this.told.set(key, tick);
      this.events.push(e);
    }
    E.length = 0;
  }

  private bend(c: CarState, t: number) {
    const [x, y] = this.hurt.lean(t);
    if (!x && !y) return;
    const sn = sin(c.yaw), cs = cos(c.yaw);
    c.x += x * cs + y * sn;
    c.y += y * cs - x * sn;
  }

  private apart(own: CarState, some = false) {
    const c = this.car;
    const d = clear(pose(own, OWN_BODY), pose(c, HIS_BODY), IN, some, CLEAR_OUT);
    if (!d[0] && !d[1]) return;
    c.x += d[0];
    c.y += d[1];
    for (const w of c.wheels) { w.x += d[0]; w.y += d[1]; }
  }

  show(k: number, dt: number) {
    const G = this.game;
    this.damage.t = G.damage.t;
    lerpCar(this.a, this.b, k, this.car);
    if (!this.parked) {
      this.bend(this.car, this.damage.t);
      if (!this.loose && this.aiLap === G.currentLap) this.apart(G.car);
    }

    // Visual fade during non-contact grace period or when external camera sits inside AI Car #88
    let want = 1;
    const a = G.car, b = this.car;
    if (this.loose) {
      const x = a.x - b.x, y = a.y - b.y, sn = sin(b.yaw), cs = cos(b.yaw);
      const dx = Math.max(0, Math.abs(x * cs - y * sn) - 1.8);
      const dy = Math.max(0, Math.abs(x * sn + y * cs) - 3.9);
      want *= sst(0.1, 1.5, hypot(dx, dy));
    }
    if (G.view.mode !== 'cockpit' && G.view.mode !== 'bonnet') {
      const m = G.view.matrix;
      const x = m[12] - b.x, y = m[13] - b.y, sn = sin(b.yaw), cs = cos(b.yaw);
      want *= sst(0.3, 2.4, hypot(
        Math.max(0, Math.abs(x * cs - y * sn) - 0.9),
        Math.max(0, Math.abs(x * sn + y * cs) - 2.0),
        Math.max(0, m[14] - b.z - 1.35),
      ));
    }
    this.seen = clamp(this.seen + (want - this.seen) * (1 - exp(-Math.max(dt, 1e-4) / 0.12)), 0, 1);
    if (Math.abs(want - this.seen) < 0.004) this.seen = want;
  }

  stamp() {
    if (this.cuts !== this.tapeCuts) {
      this.tapeCuts = this.cuts;
      this.tape.jump();
    }
    this.body.write(this.taped);
    this.bend(this.taped, this.body.t);
    this.tape.add(this.taped);
    const t = this.tape.seconds;
    for (const e of this.events) this.tape.events.push({ t, e });
  }

  play(t: number, was: number) {
    this.events.length = 0;
    this.damage.t = t;
    const T = this.tape;
    if (!T.n) return;
    T.at(t, this.car);
    this.apart(this.game.car, true);
    const E = T.events;
    if (t < was || t > was + 0.1) {
      this.evAt = 0;
      while (this.evAt < E.length && E[this.evAt].t <= t) this.evAt++;
      return;
    }
    while (this.evAt < E.length && E[this.evAt].t <= t) {
      this.events.push(E[this.evAt++].e);
    }
  }

  moved() {
    const ph = this.game.phase;
    if (ph === 'menu') {
      this.parkInMenu();
    } else if (ph === 'countdown') {
      this.placeAtStart();
    } else if (ph === 'drive' && this.game.time > 0) {
      // Player just reset onto the road: give 2s non-contact grace period
      this.looseUntil = Math.round(this.game.time / DT) + LOOSE_STEPS;
      this.loose = true;
    }
  }

  finished(_r: RunResult) {
    // AI continues driving across the finish line (in case player won first);
    // UI's side-by-side finish card live-updates when AI crosses.
  }
}
