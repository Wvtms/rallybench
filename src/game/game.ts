/**
 * One session: the car in the wood behind the menu, the start, the stage against the clock, the finish, the replay.
 *
 *   const game = new Game(track, null, settings); game.input.attach(window, canvas);
 *   every frame: game.input.enabled = !ui.modal; game.update(seconds since the last frame); then draw game.car from game.view.matrix, play game.events, ui.update(game.hud)
 *
 * No DOM in here: everything also runs in Node, much faster than real time.
 */
import type { CameraMode, CarEvent, CarState, GameModeId, HudState, Phase, RunResult, Settings, Weather } from '../types.ts';
import { DEFAULT_SETTINGS } from '../types.ts';
import { centrePoint, type Track } from '../world/track.ts';
import { Car, type Controls } from '../physics/car.ts';
import { Driver, newInput, type DriverMode } from '../physics/driver.ts';
import { Ai, PACE, Plan } from '../physics/ai.ts';
import { lerpCar, newCarState, turn } from '../physics/state.ts';
import { DT } from '../physics/params.ts';
import { Cameras, reach, lowest, GRID, LINE, MENU, PAIR, POSTER, ROOM, STOP, stopFor, type Shot, type View } from './cameras.ts';
import { Director } from './director.ts';
import { getCarSpec, type GarageCarSpec } from './garage.ts';
import { Helmet } from './helmet.ts';
import { Input } from './input.ts';
import { ArcadeModeEngine, F1ModeEngine, getGameMode, setGameMode } from './modes.ts';
import { FINISH, newWeather, paceNotes, SPLITS, START, weatherAt, type Note } from './stage.ts';
import { getStageLaps } from './world_mods.ts';
import { fingerprint, Recorder, round, type Recorded } from './record.ts';
import { Ghost, loadBest, saveBest, Tape, TAPE_HZ, type Best } from './tape.ts';
import { clamp, sst } from './mat.ts';
import { Damage } from '../damage/model.ts';
import type { DamageNow } from '../damage/types.ts';
import { cos, hypot, sin } from '../physics/num.ts';
import { FLAG, H, KIND } from './rival.ts';

/** Seconds of the countdown, the first time and when somebody tries again; penalties for a reset and for cutting a corner. */
const COUNT = 5, AGAIN = 3, RESET = 5, CUT = 5;
/** Metres that somebody has to win beside the road before it counts as cutting. */
const GAIN = 8;
/** A car is stuck when it does not get this far away from its place with the throttle open: metres and seconds. The second pair is for one that rocks to and fro beside the road. */
const MOVED = 2.5, STUCK = 3.5, ROCKED = 8, ROCKING = 6.5;
/** After so many seconds in the forest nobody finds the road again. */
const LOST = 15;
const CYCLE: CameraMode[] = ['cockpit', 'bonnet', 'chase'], WATCH: CameraMode[] = ['trackside', 'cockpit', 'chase', 'free'];

/** The opponent of an online race (race.ts), as the own drive sees him: his car makes every step of the physics together with the own one. */
export interface Mate {
  /** where the own car waits at the start line, metres to the right of the middle */
  readonly lane: number;
  /** offline AI rival can be paused and restarted normally */
  readonly pauseable?: boolean;
  /** a row of steps begins; around each of them; then the picture between the last two */
  begin(tick: number): void; before(): void; after(tick: number, last: boolean): void; show(k: number, dt: number): void;
  /** 60 times a second: his state for the replay, and the replay at the time t */
  stamp(): void; play(t: number, was: number): void;
  /** the own car was put somewhere else; it is behind the finish */
  moved(): void; finished(r: RunResult): void;
}

export class Game {
  readonly track: Track; settings: Settings; readonly input = new Input();
  /** state of the car for this picture */
  readonly car: CarState = newCarState();
  /** what happened since the last picture */
  readonly events: CarEvent[] = [];
  readonly hud: HudState; readonly weather: Weather = newWeather(); readonly view: View; readonly notes: Note[];
  /** car of the best run at this moment, or null */
  ghost: CarState | null = null;
  /** how clearly the ghost may be seen, 0 … 1: nothing while it is as near as the own car */
  ghostShow = 0;
  /** posts, signs and tape that lie on the ground: 1 per index of track.solids */
  readonly broken: Uint8Array;
  /** what is bent and broken since the start, and the moment of it that belongs to this picture; only to be looked at, the car drives as before */
  readonly damage: DamageNow; private hurt: Damage;
  /** camera that the player has chosen; camera behind the menu; both may be set */
  camera: CameraMode = 'cockpit'; menuCamera: CameraMode = 'trackside';
  /** the simulation behind `car` */
  readonly body: Car; readonly driver: Driver; readonly ai: Ai;
  /** active game mode & 480Hz telemetry engines */
  gameMode: GameModeId = getGameMode();
  readonly f1 = new F1ModeEngine();
  readonly arcade = new ArcadeModeEngine();
  /** scripted / headless test override for ERS or N2O deployment */
  testBoost = false;
  phase: Phase = 'menu';
  /** the computer drives, also during a stage (tests, pictures) */
  auto = false;
  /** somebody drives against us; then the race never waits: a pause only takes the hands off the wheel (`held`) */
  mate: Mate | null = null; held = false;
  /** Do the times count? false = nothing is read from the browser or kept there, no ghost (tests). */
  get counts() { return this.keep; }
  set counts(v: boolean) { this.keep = v; this.best = v ? loadBest() : null; this.hud.best = this.best?.time ?? null; if (!v) this.ghost = null; }
  /** seconds of the replay; speed of the replay, 0 = stands */
  playT = 0; playRate = 1;

  private keep = true; private cams: Cameras; private director: Director; /** the slow look at the car before the first start */ private intro = false; /** the camera in front of which the car stops */ private last: Shot = STOP; private anchorX = 0; private anchorY = 0; private rockX = 0; private rockY = 0; private rocking = 0; private rest = 0; private helmet = new Helmet(); private a = newCarState(); private b = newCarState(); private left = 0; /** 60 states of the car a second, from the countdown to the stop behind the finish */ readonly tape = new Tape(); private record = new Recorder(); private tick = 0; private best: Best | null; private ghostCar = newCarState(); private mode: DriverMode = { analogSteer: false, analogPedals: false, help: .5, gearbox: 'auto' }; private inp = newInput();
  private clock = 0; private count = 0; private before: Phase = 'drive'; private counting = false; private t0 = 0; private pen = 0; /** times at the splits with the penalties, to compare with the best run */ private totals: number[] = []; private nextSplit = 0; private top = 0; private lastS = 0; private wrong = 0; /** metres driven and seconds spent beside the road, and where it was left */ private out = 0; private away = 0; private outS = 0; private flip = 0; private stuck = 0; private watch: CameraMode = 'trackside'; private noteAt = 0; private P = centrePoint(); private fps = 60; private evAt = 0; private brAt = 0; private endT = 0; private lap = 1; private totalLaps = getStageLaps();
  get currentLap() { return this.lap; }
  get stageLaps() { return this.totalLaps; }

  /** `run` is not needed any more (the track knows the run of the film) and may be null. */
  constructor(track: Track, run: unknown = null, settings: Settings = DEFAULT_SETTINGS) {
    void run; this.track = track; this.settings = { ...settings }; const spec = getCarSpec(); this.body = new Car(track, spec.params); this.body.events = this.events; const hurt = this.hurt = new Damage(track); this.damage = { state: hurt, t: 0 }; hurt.onEvent = e => { this.events.push(e); }; this.body.body.onTouch = q => { if (this.phase !== 'menu') hurt.touch(q, this.tick / 480, this.body); }; this.broken = this.body.body.broken; this.driver = new Driver(this.body); this.ai = new Ai(this.body, this.buildAiPlan()); this.cams = new Cameras(track); this.director = new Director(track); this.view = this.cams.view; this.notes = paceNotes(track); this.best = loadBest();
    this.hud = { phase: 'menu', mode: this.gameMode, carCode: spec.code, carName: spec.name, countdown: COUNT, time: 0, speed: 0, gear: 1, rpm: 0, progress: 0, toGo: FINISH - START, splits: [], best: this.best?.time ?? null, note: null, wrongWay: false, offRoad: false, result: null, fps: 60, penalties: 0, held: false, f1: this.gameMode === 'f1' ? this.f1.hud : null, arcade: this.gameMode === 'arcade' ? this.arcade.hud : null }; this.toMenu(); this.update(0);
  }

  private buildAiPlan(): Plan {
    const p = this.body.p;
    const gripScale = Math.sqrt(Math.max(0.85, p.tarmac.mu / 0.95));
    const powerScale = Math.max(0.9, p.top[5] / 40);
    return new Plan(this.track, {
      side: PACE.side * Math.min(gripScale, 1.24),
      push: PACE.push * Math.min(powerScale, 1.45),
      stop: PACE.stop * Math.min(gripScale, 1.28),
      top: Math.max(PACE.top, p.top[5] * 0.93),
    }, FINISH + 74);
  }

  /** Apply newly selected garage car's 480Hz CarParams live. */
  syncGarageCar(spec: GarageCarSpec = getCarSpec()) {
    this.body.setParams(spec.params);
    this.ai.plan = this.buildAiPlan();
    this.hud.carCode = spec.code;
    this.hud.carName = spec.name;
    if (this.phase === 'menu') {
      this.put(MENU.s, this.mate ? ROOM.d : MENU.d, 0);
      this.update(0);
    }
  }

  /** Switch between Rally, F1, and Arcade modes. */
  setMode(mode: GameModeId) {
    this.gameMode = mode;
    if (getGameMode() !== mode) setGameMode(mode, false);
    this.f1.reset();
    this.arcade.reset();
    this.body.drs = 0;
    this.body.boostForce = 0;
    this.hud.mode = mode;
    this.hud.f1 = mode === 'f1' ? this.f1.hud : null;
    this.hud.arcade = mode === 'arcade' ? this.arcade.hud : null;
    if (mode !== 'rally') this.hud.note = null;
  }

  // ---------------------------------------------------------------- commands
  /** Go to the start line; the clock begins to count down. */
  start() { this.auto = false; this.line(COUNT); this.intro = true; }
  /** Once more, with a shorter countdown. */
  restart() { this.line(AGAIN); }
  /** The start of a race against somebody else: `mate` is there already. */
  race() { this.auto = false; this.line(COUNT); this.intro = true; }
  /** Seconds since the car stands at the start line. A race that has fallen behind makes up the missing ones without a picture. */
  get time() { return this.tick * DT + this.left; }
  skip(sec: number) { for (; sec > 0; sec -= .1) this.simulate(Math.min(sec, .1)); this.events.length = 0; }
  /** Everything that another computer needs to go on with this car: see rival.ts. */
  word(m: Float32Array, race: number, jumps: number, loose: boolean) {
    const i = this.inp, q = this.mode, computer = this.phase === 'finish' || this.auto, [x, y] = this.hurt.lean(this.tick / 480); if (computer) Object.assign(this.driver.out, this.ai.out);
    m[H.kind] = KIND; m[H.race] = race; m[H.tick] = this.tick; m[H.flags] = (computer ? FLAG.computer : 0) + (q.gearbox === 'manual' ? FLAG.manual : 0) + (q.analogSteer ? FLAG.steer : 0) + (q.analogPedals ? FLAG.pedals : 0) + (loose ? FLAG.loose : 0) + (this.phase === 'finish' ? FLAG.done : 0); m[H.jumps] = jumps;
    m[H.steer] = i.steer; m[H.throttle] = i.throttle; m[H.brake] = i.brake; m[H.handbrake] = i.handbrake; m[H.help] = q.help * 100; m[H.leanX] = x; m[H.leanY] = y; m[H.fines] = this.pen; m[H.headYaw] = this.helmet.yaw; m[H.headPitch] = this.helmet.pitch; m[H.headRoll] = this.helmet.roll; this.driver.carry(m, this.body.carry(m, H.size, false), false);
  }
  /** The computer drives the stage with clock and instruments, from the place `s` at full speed or from the start line. */
  demo(s = START) { this.line(COUNT); this.auto = true; if (s > START) { this.count = 0; this.phase = 'drive'; this.put(s, this.ai.plan.offset(s), this.ai.plan.speed(s)); this.clock = 0; this.nextSplit = SPLITS.filter(q => q * this.track.length < s).length; } this.update(0); }
  /** The car stands in the wood behind the menu. */
  toMenu() { this.phase = 'menu'; this.auto = this.held = false; this.ghost = null; this.clear(); this.body.body.mend(); this.count = 0; this.put(MENU.s, this.mate ? ROOM.d : MENU.d, 0); }
  pause() { if (this.mate && !this.mate.pauseable) { this.held = this.phase === 'drive' || this.phase === 'countdown'; this.input.clear(); return; } if (this.phase === 'drive' || this.phase === 'countdown') { this.before = this.phase; this.phase = 'pause'; this.input.clear(); } }
  resume() { this.held = false; if (this.phase === 'pause') { this.phase = this.before; this.input.clear(); } }
  /** Watch the last run. */
  replay() { if (this.tape.n < 30) return; this.director.plan(this.tape, this.t0, this.last); this.phase = 'replay'; this.playT = this.director.first; this.playRate = 1; this.evAt = this.brAt = 0; this.broken.fill(0); this.watch = 'trackside'; this.ghost = null; this.cams.jump(); this.input.clear(); }
  /** Back to the time card. */
  endReplay() { if (this.phase !== 'replay') return; this.phase = 'finish'; for (const q of this.tape.broken) this.broken[q.index] = 1; this.cams.jump(); }
  /** Tests and pictures: blows without a drive, see Damage.strike(). The next picture tells of them, so they are heard as well. */
  strike(text: string) { const n = this.events.length; this.hurt.strike(text, this.tick / 480, this.body); this.struck.push(...this.events.splice(n)); }
  private struck: CarEvent[] = [];
  setSettings(s: Settings) { this.settings = { ...s }; }
  /** Put the car back on the road (key R): where it left the road, not where it came to rest. Costs five seconds. */
  reset() { if (this.driving) this.record.back(); this.back(); }
  private back() {
    const on = this.driving, at = this.body.s, s = clamp((on ? Math.min(at, this.outS) : at) - 4, START, on ? FINISH - 12 : FINISH + 60), d = this.track.sample(s, this.P).lineD * .6; this.put(s, d, 0); if (on) this.fine(RESET);
  }
  /** The clock runs and somebody drives. (`phase` changes with the picture, this with the step of the physics.) */
  private get driving() { return this.phase === 'drive' || (this.phase === 'countdown' && this.count <= 0); }
  /** Drive a written run again, as fast as the machine can; afterwards the game stands in front of its time card, or in the drive when the run never came to the finish. See check.ts. */
  again(r: Recorded) {
    this.auto = false; this.line(r.countdown * DT > (COUNT + AGAIN) / 2 ? COUNT : AGAIN); const i = this.inp, m = this.mode, set = (help: number, flags: number) => { m.help = help / 100; m.gearbox = flags & 1 ? 'manual' : 'auto'; m.analogSteer = !!(flags & 2); m.analogPedals = !!(flags & 4); }; Object.assign(m, r.mode); i.steer = i.throttle = i.brake = i.handbrake = 0; i.shiftUp = i.shiftDown = false;
    for (const c of r.changes) { for (let n = c.after; n > 0 && this.phase !== 'finish'; n -= 8) { this.events.length = 0; this.steps(Math.min(n, 8), false); } if (this.phase === 'finish') break; if (c.back && this.driving) this.back(); i.steer = c.steer / 127; i.throttle = c.gas / 255; i.brake = c.brake / 255; i.handbrake = c.hand / 255; i.shiftUp = c.up; i.shiftDown = c.down; set(c.help, c.flags); }
    this.events.length = 0; this.input.clear(); this.show();
  }
  /** Tangent of half the height of the picture, told by whoever draws it: the view out of the cockpit may go down only as far as there is a floor. */
  set open(x: number) { this.cams.open = x; }
  /** How fast the world runs: 1, less in the slow motion of the replay, 0 while it is held. Rain, wind and spray should follow. */
  get flow() { return this.phase === 'replay' ? Math.min(1, Math.abs(this.playRate)) : 1; }

  private fine(sec: number) { this.pen += sec; }
  private clear() { this.lap = 1; this.totalLaps = getStageLaps(); this.clock = 0; this.pen = 0; this.totals = []; this.nextSplit = 0; this.top = 0; this.counting = false; this.tape.clear(); this.hurt.clear(); this.tick = 0; this.wrong = this.out = this.flip = this.stuck = this.rest = this.rocking = 0; this.noteAt = 0; this.f1.reset(); this.arcade.reset(); this.body.drs = 0; this.body.boostForce = 0; const h = this.hud, spec = getCarSpec(); h.mode = this.gameMode; h.carCode = spec.code; h.carName = spec.name; h.splits = []; h.result = null; h.wrongWay = h.offRoad = false; h.note = null; h.penalties = 0; h.time = 0; h.f1 = this.gameMode === 'f1' ? this.f1.hud : null; h.arcade = this.gameMode === 'arcade' ? this.arcade.hud : null; }
  private line(count: number) { this.phase = 'countdown'; this.count = count; this.intro = this.held = false; this.clear(); this.body.body.mend(); this.put(START, this.mate?.lane ?? 0, 0); this.cams.jump(); this.input.clear(); this.inp.shiftUp = this.inp.shiftDown = false; this.listen(); this.record.start(Math.round(count / DT), this.mode, fingerprint(this.track)); if (this.keep) this.best ??= loadBest(); this.hud.best = this.best?.time ?? null; }
  private put(s: number, d: number, v: number) { this.body.place(s, d, 0, v); this.driver.reset(); this.ai.reset(); this.helmet.reset(); this.body.write(this.a); this.body.write(this.b); this.left = 0; this.lastS = s; this.flip = this.stuck = this.out = this.away = this.wrong = 0; this.outS = s; this.anchorX = this.anchorY = this.rockX = this.rockY = 1e9; this.tape.jump(); this.hurt.lift(this.tick / 480); this.cams.jump(); this.mate?.moved(); }

  // ---------------------------------------------------------------- one picture
  update(realDt: number) {
    const dt = clamp(realDt, 0, .1), I = this.input; this.events.length = 0; this.events.push(...this.struck.splice(0)); if (realDt > 0) this.fps += (1 / Math.max(realDt, 1e-3) - this.fps) * .05; const G = this.car; I.moving = this.phase !== 'countdown' && Math.hypot(G.vx, G.vy) > 1.6; I.reach = reach(this.view.mode); I.low = lowest(this.view.mode, this.cams.open); I.poll(dt); this.commands();
    if (this.phase === 'replay') this.play(dt); else if (this.phase !== 'pause') this.simulate(dt);
    const c = this.car; weatherAt(c.s, this.weather); const ph = this.phase, film = ph === 'replay', line = this.intro && ph === 'countdown' && this.count > COUNT - 2, watch = film ? this.watch : ph === 'menu' ? this.menuCamera : line || (ph === 'finish' && this.endT > 1.6) ? 'trackside' : this.camera, V = this.cams; V.shot = ph === 'menu' ? (this.mate ? PAIR : POSTER) : line ? (this.mate ? GRID[this.mate.lane < 0 ? 0 : 1] : LINE) : film ? this.director.at(this.playT).shot : ph === 'finish' && c.s > STOP.from ? this.last : this.director.shotAt(c.s); V.side = ph === 'menu' ? (this.mate ? ROOM.side : .3) : ph === 'finish' ? -.14 : 0; V.outside = ph === 'menu'; I.keep = watch === 'free'; V.jerks = this.hurt.jerks; V.now = film ? this.playT : this.tick / 480;
    if (this.phase !== 'pause' || realDt === 0) this.cams.update(c, watch, this.settings, I.look, dt, this.phase === 'pause', film ? this.playRate : 1); this.show(); if (this.phase === 'drive' || this.phase === 'countdown') this.shake(dt);
  }

  private commands() {
    const A = this.input.actions, ph = this.phase; if (!A.size) return;
    if (A.has('away')) this.pause(); if (A.has('pause')) { if (ph === 'replay') this.endReplay(); else if (ph === 'pause' || this.held) this.resume(); else this.pause(); }
    if (A.has('camera')) { if (ph === 'replay') this.watch = WATCH[(WATCH.indexOf(this.watch) + 1) % WATCH.length]; else if (ph === 'drive' || ph === 'countdown') { this.intro = false; if (this.camera === 'chase' && !this.cams.far) this.cams.far = true; else { this.cams.far = false; this.camera = CYCLE[(CYCLE.indexOf(this.camera) + 1) % CYCLE.length]; } } }
    if (A.has('restart') && (!this.mate || this.mate.pauseable) && (ph === 'drive' || ph === 'countdown')) this.restart(); else if (A.has('reset') && ph === 'drive') this.reset();
  }

  /** What the person does and how it is to be understood, rounded like in the record. */
  private listen() {
    const I = this.input, m = this.mode, i = this.inp, k = I.drive; m.analogSteer = I.analogSteer; m.analogPedals = I.analogPedals; m.help = this.settings.steeringHelp; m.gearbox = this.settings.gearbox; i.steer = k.steer; i.throttle = k.throttle; i.brake = k.brake; i.handbrake = k.handbrake; i.shiftUp ||= k.shiftUp; i.shiftDown ||= k.shiftDown; i.boost = !!(k.boost || this.testBoost); round(i, m);
  }

  private simulate(dt: number) {
    const computer = this.phase === 'menu' || this.phase === 'finish' || this.auto, T = this.tape; this.listen();
    this.left += dt; const n = Math.floor(this.left / DT + 1e-6); this.left = Math.max(0, this.left - n * DT); if (!computer) this.record.add(n, this.inp, this.mode);
    const rec = this.steps(n, computer); if (n > 0) this.save(this.b); const k = clamp(this.left / DT, 0, 1); lerpCar(this.a, this.b, k, this.car); this.lean(this.tick / 480); this.mate?.show(k, dt); if (!rec) return; const t = T.seconds, L = this.body.body.brokenList; for (const e of this.events) T.events.push({ t, e }); while (T.broken.length < L.length) T.broken.push({ t, index: L[T.broken.length] });
  }

  /** The car of the picture goes on until its bent metal touches what it has hit. */
  private lean(t: number) { const c = this.car, [x, y] = this.hurt.lean(t), sn = sin(c.yaw), cs = cos(c.yaw); c.x += x * cs + y * sn; c.y += y * cs - x * sn; }

  /** n steps of the physics with the input as it stands. Returns whether they are on the tape. */
  private steps(n: number, computer: boolean): boolean {
    const B = this.body, m = this.mode, inp = this.inp, M = this.mate; M?.begin(this.tick); if (M && computer) this.ai.aside = M.lane * clamp((B.s - FINISH) / 50, 0, 1);
    // the tape runs until the car stands behind the finish
    const T = this.tape, rec = this.phase !== 'menu' && !(this.phase === 'finish' && (this.endT > 16 || this.rest > 2));
    for (let i = 0; i < n; i++) {
      if (i === n - 1) this.save(this.a); let c: Controls;
      if (computer) { c = this.ai.step(); if (this.count > 0) { c.clutch = 1; c.brake = 1; c.steer = 0; c.throttle = clamp((4700 - B.drive.rpm) / 500, 0, 1); this.ai.hold(); } else if (this.phase === 'menu') { c.clutch = 1; c.brake = 1; c.throttle = 0; c.steer = MENU.steer * B.p.steerMax; this.ai.hold(); } }
      else { inp.clutch = this.count > 0 ? 1 : 0; c = this.driver.step(inp, m); if (this.count > 0) c.brake = 1; inp.shiftUp = inp.shiftDown = false; }
      if (this.driving && this.phase !== 'finish') {
        const boostHeld = !!(inp.boost || this.testBoost);
        if (this.gameMode === 'f1') {
          this.f1.step(B, c, boostHeld, this.clock, this.hud.offRoad);
        } else if (this.gameMode === 'arcade') {
          const span = FINISH - START, totalDist = span * this.totalLaps;
          const cumDist = (this.lap - 1) * span + clamp(B.s - START, 0, span);
          if (this.arcade.step(B, c, boostHeld, cumDist, totalDist)) {
            this.finish(this.clock, true);
          }
        } else {
          B.drs = 0;
          B.boostForce = 0;
        }
      } else {
        B.drs = 0;
        B.boostForce = 0;
      }
      M?.before(); B.step(c); M?.after(this.tick, i === n - 1); this.hurt.step(this.tick / 480, B); this.helmet.step(B); this.rules(); if (this.tick++ % (480 / TAPE_HZ) === 0 && rec) { this.save(this.b); T.add(this.b); M?.stamp(); }
    }
    return rec;
  }
  private save(o: CarState) { this.body.write(o); o.headYaw = this.helmet.yaw; o.headPitch = this.helmet.pitch; o.headRoll = this.helmet.roll; }

  /** Clock, splits, finish, wrong way, automatic reset; once per step of the physics. */
  private rules() {
    if (this.phase === 'menu') return; const B = this.body, s = B.s, v = B.speed; if (this.count > 0) { this.count -= DT; if (this.count <= 0) { this.count = 0; this.counting = true; this.t0 = this.tape.seconds; } }
    else if (this.driving) this.counting = true; const on = this.driving; if (this.phase === 'finish') { this.endT += DT; this.rest = Math.abs(v) < .5 ? this.rest + DT : 0; }
    if (this.counting && this.phase !== 'finish') {
      this.clock += DT; this.top = Math.max(this.top, v);
      if (this.nextSplit < SPLITS.length && s >= SPLITS[this.nextSplit] * this.track.length) { const total = this.clock + this.pen, i = this.nextSplit++, old = this.best?.splits[i]; this.totals.push(total); this.hud.splits.push({ at: SPLITS[i], time: this.clock, delta: old ? total - old : null }); }
      if (s >= FINISH && this.lastS < FINISH) {
        if (this.lap < this.totalLaps) {
          this.hud.splits.push({ at: this.lap / this.totalLaps, time: this.clock, delta: null });
          if (this.gameMode === 'f1') this.f1.onNewLap(this.clock);
          this.lap++;
          const rollD = clamp(B.d, -2.6, 2.6), rollV = clamp(Math.abs(B.speed), 18, 34);
          this.put(START, rollD, rollV);
          this.noteAt = 0; this.nextSplit = 0;
          return;
        }
        this.finish(this.clock - DT * (s - FINISH) / Math.max(s - this.lastS, 1e-6));
      }
    } this.lastS = s;
    // ---- lost: far away, on the roof, or the wheels turn and the car stays where it is
    const T = this.track, computer = !on || this.auto, far = Math.abs(B.d) > 25 || s < -20 || s > T.length + 110, dx = B.pos[0] - this.anchorX, dy = B.pos[1] - this.anchorY, k = this.inp, wants = computer || k.throttle > .4 || (k.brake > .4 && (this.mode.gearbox === 'auto' || B.drive.gear < 0)); this.flip = B.R[8] < .35 ? this.flip + DT : 0;
    if (dx * dx + dy * dy > MOVED * MOVED || this.count > 0) { this.anchorX = B.pos[0]; this.anchorY = B.pos[1]; this.stuck = 0; }
    else if (this.phase !== 'finish') { if (wants && (computer || Math.abs(B.d) > 2.6 || (k.handbrake < .3 && Math.min(k.throttle, k.brake) < .3))) this.stuck += Math.abs(v) < .7 ? DT * 1.5 : DT; }
    const rx = B.pos[0] - this.rockX, ry = B.pos[1] - this.rockY; if (rx * rx + ry * ry > ROCKED * ROCKED || Math.abs(B.d) < 2.6 || this.phase === 'finish' || this.count > 0) { this.rockX = B.pos[0]; this.rockY = B.pos[1]; this.rocking = 0; } else if (wants) this.rocking += DT;
    if (far || this.flip > 1.6 || this.stuck > STUCK || this.rocking > ROCKING || this.away > LOST) this.back();
    if (on) {
      const P = T.sample(clamp(s, 0, T.length), this.P), away = Math.abs(turn(P.heading, B.yaw)) > 1.9; this.wrong = away && (v > 2 || hypot(B.vel[0], B.vel[1]) < 2) ? this.wrong + DT : 0; this.hud.wrongWay = this.wrong > 1.2; const off = B.d < -P.edgeL - .4 || B.d > P.edgeR + .4; if (off) { this.out += hypot(B.vel[0], B.vel[1]) * DT; this.away += DT; } else { if (this.out > 0 && s - this.outS - this.out > GAIN) this.fine(CUT); this.out = this.away = 0; this.outS = s; } this.hud.offRoad = off;
    }
  }

  private finish(time: number, arcadeTimeout = false) {
    const spec = getCarSpec();
    if (this.gameMode === 'f1') {
      this.f1.onFinish(time, this.body);
    } else if (this.gameMode === 'arcade' && !arcadeTimeout) {
      const totalDist = (FINISH - START) * this.totalLaps;
      this.arcade.onFinish(this.body, totalDist, totalDist);
    }
    const total = time + this.pen, splits = this.hud.splits.map(q => q.time), player = !this.auto && this.keep, old = player ? this.best : null, best = !arcadeTimeout && player && (!old || total < old.time);
    this.phase = 'finish'; this.last = stopFor(this.body.speed); this.endT = 0; this.counting = false; this.clock = time; this.hud.wrongWay = this.hud.offRoad = false;
    const f1Sectors = this.gameMode === 'f1'
      ? [{ ...this.f1.hud.sectors[0] }, { ...this.f1.hud.sectors[1] }, { ...this.f1.hud.sectors[2] }] as [typeof this.f1.hud.sectors[0], typeof this.f1.hud.sectors[1], typeof this.f1.hud.sectors[2]]
      : undefined;
    this.hud.result = {
      time: total,
      splits,
      penalties: this.pen,
      best,
      previousBest: old?.time ?? null,
      topSpeed: this.top,
      driver: player || this.mate ? 'player' : 'computer',
      mode: this.gameMode,
      carCode: spec.code,
      carName: spec.name,
      f1Sectors,
      ...(this.gameMode === 'arcade' ? {
        arcadeScore: this.arcade.hud.score,
        arcadeMedal: this.arcade.hud.medal,
        arcadeMedalTitle: this.arcade.hud.medalTitle,
        arcadeTimedOut: this.arcade.timedOut,
        arcadeCheckpoints: this.arcade.checkpointsPassed,
        arcadeDriftScore: this.arcade.totalDriftScore,
      } : {}),
    };
    this.record.stop(); if (this.mate) this.mate.finished(this.hud.result); else if (!this.auto && !arcadeTimeout) this.hud.result.record = this.record.text();
    const d = this.driver.out, a = this.ai.out; if (!this.auto) { this.ai.reset(); a.steer = d.steer; a.throttle = 0; a.brake = arcadeTimeout ? Math.max(d.brake, .55) : d.brake; }
    if (best) { this.best = { time: total, splits: this.totals, ghost: Ghost.from(this.tape, this.t0, this.tape.seconds) }; saveBest(this.best); }
  }

  private play(dt: number) {
    const T = this.tape, D = this.director, k = this.input.drive, old = this.playT, rate = k.steer > .3 ? 4 : k.steer < -.3 ? -4 : k.handbrake > .5 ? 0 : this.watch === 'trackside' ? D.rate(old) : 1, want = clamp(old + dt * rate, D.first, D.end), t = this.playT = clamp(D.skip(want, rate < 0), D.first, D.end); this.playRate = rate; T.at(t, this.car); this.lean(t); this.mate?.play(t, old); if (t !== want || T.jumped(old, t)) this.cams.jump(); if (rate < 0) { while (this.evAt > 0 && T.events[this.evAt - 1].t > this.playT) this.evAt--; while (this.brAt > 0 && T.broken[this.brAt - 1].t > this.playT) this.broken[T.broken[--this.brAt].index] = 0; }
    while (this.evAt < T.events.length && T.events[this.evAt].t <= this.playT) { const q = T.events[this.evAt++]; if (rate > 0 && rate <= 1 && q.t > t - .1) this.events.push(q.e); } while (this.brAt < T.broken.length && T.broken[this.brAt].t <= this.playT) this.broken[T.broken[this.brAt++].index] = 1;
    if (t >= D.end && rate > 0) this.endReplay();
  }

  // ---------------------------------------------------------------- interface
  private show() {
    this.damage.t = this.phase === 'replay' ? this.playT : this.tick / 480; const h = this.hud, c = this.car, replay = this.phase === 'replay', spec = getCarSpec(); if (this.phase === 'countdown' && this.count <= 0 && h.countdown <= 0) this.phase = 'drive'; h.phase = this.phase; h.mode = this.gameMode; h.carCode = spec.code; h.carName = spec.name; h.held = this.held; h.countdown = this.count; h.time = replay ? clamp(this.playT - this.t0, 0, this.clock) : this.clock; h.speed = Math.abs(c.speed); h.gear = c.gear; h.rpm = c.rpm; const span = FINISH - START, totalDist = span * this.totalLaps, driven = (this.lap - 1) * span + clamp(c.s - START, 0, span); h.progress = clamp(driven / totalDist, 0, 1); h.toGo = Math.max(0, totalDist - driven); h.lap = this.lap; h.totalLaps = this.totalLaps; h.penalties = this.pen; h.fps = this.fps;
    h.f1 = this.gameMode === 'f1' ? this.f1.hud : null;
    h.arcade = this.gameMode === 'arcade' ? this.arcade.hud : null;
    if (this.gameMode === 'rally') this.note(c, h); else h.note = null;
    const at = this.phase === 'pause' ? this.before : this.phase; if ((at === 'drive' || (at === 'countdown' && this.count <= 0)) && this.gameMode !== 'arcade' && this.best?.ghost && !this.auto) { this.ghost = this.clock < this.best.ghost.seconds ? this.ghostCar : null; if (this.ghost) { this.best.ghost.at(this.clock, this.ghost); this.ghostShow = sst(4.5, 11, hypot(this.ghost.x - c.x, this.ghost.y - c.y)); } } else this.ghost = null;
  }

  /** The co-driver reads the corner that comes next; a corner stays until its second half. */
  private note(c: CarState, h: HudState) {
    const L = this.notes; while (this.noteAt > 0 && c.s < L[this.noteAt - 1].s0 - 5) this.noteAt--; while (this.noteAt < L.length && c.s > L[this.noteAt].s0 + (L[this.noteAt].s1 - L[this.noteAt].s0) * .55) this.noteAt++;
    const n = L[this.noteAt], far = n ? n.s0 - c.s : 1e9; if (!n || far > clamp(Math.abs(c.speed) * 5.5, 90, 170)) { h.note = null; return; } if (!h.note) h.note = { distance: 0, grade: 0, side: 0, text: '' }; h.note.distance = Math.max(0, far); h.note.grade = n.grade; h.note.side = n.side; h.note.text = n.text;
  }

  private shake(dt: number) {
    let strong = 0, weak = 0; for (const e of this.events) { if (e.type === 'hit' || e.type === 'crunch' || e.type === 'land') strong = Math.max(strong, .25 + .75 * e.strength); if (e.type === 'bang') strong = Math.max(strong, .5 * e.strength); if (e.type === 'splash') weak = Math.max(weak, .6 * e.strength); if (e.type === 'scrape') weak = Math.max(weak, .8 * e.strength); }
    const c = this.car, w = c.wheels, v = Math.abs(c.speed); let slip = 0, soft = 0; for (let i = 0; i < 4; i++) { if (w[i].contact) slip = Math.max(slip, hypot(w[i].slipLong, w[i].slipLat)); soft = Math.max(soft, w[i].soft); } weak = Math.max(weak, clamp((slip - 1.5) / 10, 0, .4), soft * clamp(v / 25, 0, .5), c.limiter ? .25 : 0); this.input.rumble(strong, weak, dt);
  }
}
