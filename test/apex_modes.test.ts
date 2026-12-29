/**
 * APEX RALLY 极速版 — 480Hz 无头物理与三大模式全链路验收测试
 * 运行方式：node --test test/apex_modes.test.ts
 */
// @ts-nocheck
import test from 'node:test';
import assert from 'node:assert/strict';
import { wideTrack } from './race.track.ts';
import { plane } from './physics.lib.ts';
import { Car } from '../src/physics/car.ts';
import { Driver, newInput } from '../src/physics/driver.ts';
import { DT } from '../src/physics/params.ts';
import { Game } from '../src/game/game.ts';
import { AiRival } from '../src/game/ai_rival.ts';
import { GARAGE_CARS, GARAGE_ORDER, getCarSpec, RIVAL_SPEC, setCarId } from '../src/game/garage.ts';
import { ArcadeModeEngine, F1ModeEngine, setGameMode } from '../src/game/modes.ts';
import { paceNotes } from '../src/game/stage.ts';
import { setStageLaps, setWeatherId } from '../src/game/world_mods.ts';

function assertCarFinite(c: any, label: string) {
  const nums = [
    c.t, c.s, c.d, c.x, c.y, c.z, c.yaw, c.pitch, c.roll,
    c.vx, c.vy, c.vz, c.yawRate, c.pitchRate, c.rollRate,
    c.speed, c.ax, c.ay, c.az, c.steerWheel, c.throttle, c.brake, c.handbrake, c.rpm, c.boost,
  ];
  for (let i = 0; i < nums.length; i++) {
    assert.ok(Number.isFinite(nums[i]), `${label}: non-finite CarState value at index ${i} (${nums[i]})`);
  }
  for (let w = 0; w < 4; w++) {
    const wh = c.wheels[w];
    assert.ok(
      Number.isFinite(wh.x + wh.y + wh.z + wh.load + wh.slipLong + wh.slipLat + wh.spinVel),
      `${label}: non-finite WheelState[${w}]`,
    );
  }
}

test('1. 6-Car Garage & #88 Rival specs + 480Hz straight-line physics differentiation (0 NaN)', () => {
  assert.equal(GARAGE_ORDER.length, 6);
  assert.equal(RIVAL_SPEC.number, 88);

  const f1 = GARAGE_CARS.f1;
  assert.equal(f1.number, 33);
  assert.equal(f1.params.bodyMass + 4 * f1.params.cornerMass, 798, '#33 F1 must weigh 798 kg');
  assert.equal(f1.topKmh, 266);

  const drift = GARAGE_CARS.drift;
  assert.equal(drift.number, 77);
  assert.ok(Math.abs(drift.params.frontShare - 0.08) < 1e-6, '#77 Drift car must be 92% RWD (8% frontShare)');
  assert.ok(drift.params.steerMax >= 0.72, '#77 Drift car must have wide steering lock');

  const hill = GARAGE_CARS.hillclimb;
  assert.equal(hill.number, 7);
  assert.equal(hill.params.bodyMass + 4 * hill.params.cornerMass, 915, '#07 Hillclimb car must weigh 915 kg');

  // Verify 480Hz straight-line sprint speed ordering across all 6 cars on dry flat tarmac
  setWeatherId('sunny');
  const flat = plane();
  const speedsKmh: Record<string, number> = {};
  const mode = { analogSteer: true, analogPedals: true, help: 0.5, gearbox: 'auto' as const };
  for (const id of GARAGE_ORDER) {
    const spec = GARAGE_CARS[id];
    const car = new Car(flat, spec.params);
    const drv = new Driver(car);
    const inp = newInput();
    inp.throttle = 1;
    car.place(0, 0, 0, 12);
    for (let step = 0; step < 480 * 14; step++) {
      const ctrl = drv.step(inp, mode);
      car.step(ctrl);
    }
    const state: any = { wheels: [{}, {}, {}, {}] };
    car.write(state);
    assertCarFinite(state, `Garage sprint ${spec.code}`);
    speedsKmh[id] = car.speed * 3.6;
  }

  console.log('   6-Car 14s sprint speeds (km/h):', Object.fromEntries(Object.entries(speedsKmh).map(([k, v]) => [k, Math.round(v)])));
  assert.ok(speedsKmh.f1 > speedsKmh.groupb + 25, `#33 F1 (${speedsKmh.f1.toFixed(1)}) should outrun #22 Group B (${speedsKmh.groupb.toFixed(1)})`);
  assert.ok(speedsKmh.groupb > speedsKmh.wrc + 10, `#22 Group B (${speedsKmh.groupb.toFixed(1)}) should outrun #01 WRC (${speedsKmh.wrc.toFixed(1)})`);
});

test('2. Rally Mode (rally): Full 480Hz stage + 1v1 AI #88 + Simplified Chinese co-driver pacenotes', async () => {
  const track = await wideTrack();
  setStageLaps(1);
  setWeatherId('autumn');
  setGameMode('rally', true);
  setCarId('wrc');

  // Verify pacenotes are 100% localized to Simplified Chinese
  const notes = paceNotes(track);
  assert.ok(notes.length >= 10, 'Stage should generate co-driver pacenotes');
  const englishLeak = notes.find(n => /\b(left|right|hairpin|into|long|tightens|opens|crest|jump)\b/i.test(n.text));
  assert.equal(englishLeak, undefined, `Pacenote leaked English text: ${englishLeak?.text}`);
  assert.ok(notes.some(n => /左弯|右弯/.test(n.text)), 'Pacenotes must contain Chinese corner directions');
  assert.ok(notes.some(n => n.text.includes('飞跳 · 保持直线')), 'Pacenotes must contain Chinese jump callout');

  const game = new Game(track);
  game.counts = false;
  const rival = new AiRival(game, 'pro');
  game.mate = rival;
  game.demo(); // Full stage run from countdown at 480Hz

  let sawNote = false;
  let steps = 0;
  while (game.phase !== 'finish' && steps < 60 * 140) {
    game.update(1 / 60);
    assertCarFinite(game.car, 'Rally player #01');
    assertCarFinite(rival.car, 'Rally AI #88');
    if (game.hud.note) sawNote = true;
    steps++;
  }

  assert.equal(game.phase, 'finish', 'Rally mode must cross finish line');
  assert.ok(sawNote, 'Rally mode must emit co-driver pacenotes during the run');
  assert.equal(game.hud.result?.mode, 'rally');
  assert.equal(game.hud.result?.carCode, '#01');
  assert.equal(game.hud.splits.length, 3, 'Rally mode must record 3 intermediate splits');
  assert.ok(rival.car.s > 1100, `AI Rival #88 must advance along the stage (s=${rival.car.s.toFixed(1)})`);
  console.log(`   Rally finished in ${game.hud.result?.time.toFixed(2)}s (AI #88 at s=${rival.car.s.toFixed(1)}m), sample notes: ${notes.slice(0, 3).map(n => n.text).join(' | ')}`);
  rival.dispose();
});

test('3. F1 Mode (f1): Full 480Hz run verifying Auto-DRS, MGU-K ERS harvest/deploy, G-Force & S1/S2/S3 Purple/Green/Yellow', async () => {
  const track = await wideTrack();
  setStageLaps(1);
  setWeatherId('sunny');
  setGameMode('f1', true);
  assert.equal(getCarSpec().id, 'f1', 'Switching to F1 mode with autoPickCar selects #33 F1-V10');

  const game = new Game(track);
  game.counts = false;
  game.demo();

  let drsOpenedFrames = 0;
  let ersHarvestFrames = 0;
  let ersDeployFrames = 0;
  let maxG = 0;
  let ersMinDuringDeploy = 1;
  let ersRecoveredAfterBrake = false;
  let prevErs = game.f1.hud.ers;

  let frames = 0;
  while (game.phase !== 'finish' && frames < 60 * 130) {
    // Deploy ERS on early straight (2s..6s of race clock), then release so braking harvests ERS
    game.testBoost = game.phase === 'drive' && game.hud.time > 2.0 && game.hud.time < 6.5;
    game.update(1 / 60);
    assertCarFinite(game.car, 'F1 #33');

    const f1 = game.hud.f1;
    assert.ok(f1, 'hud.f1 must be populated in F1 mode');
    assert.equal(game.hud.note, null, 'Co-driver rally pacenotes must be hidden in F1 mode');
    if (f1.drsOpen) drsOpenedFrames++;
    if (f1.ersState === 'harvest') {
      ersHarvestFrames++;
      if (f1.ers > prevErs) ersRecoveredAfterBrake = true;
    }
    if (f1.ersState === 'deploy') {
      ersDeployFrames++;
      ersMinDuringDeploy = Math.min(ersMinDuringDeploy, f1.ers);
    }
    maxG = Math.max(maxG, f1.gTotal);
    prevErs = f1.ers;
    frames++;
  }

  assert.equal(game.phase, 'finish', 'F1 mode must complete the qualifying stage');
  assert.ok(drsOpenedFrames > 15, `Auto-DRS must open on straights (opened ${drsOpenedFrames} frames)`);
  assert.ok(ersDeployFrames > 60, `ERS deployment must activate when boost is held (deployed ${ersDeployFrames} frames)`);
  assert.ok(ersMinDuringDeploy < 0.65, `ERS energy must deplete during deployment (min=${ersMinDuringDeploy.toFixed(3)})`);
  assert.ok(ersHarvestFrames > 20 && ersRecoveredAfterBrake, `MGU-K braking must harvest ERS energy (harvest frames=${ersHarvestFrames})`);
  assert.ok(maxG > 1.2 && Number.isFinite(maxG), `Instantaneous G-force must be tracked (maxG=${maxG.toFixed(2)}G)`);

  const sectors = game.hud.result?.f1Sectors;
  assert.ok(sectors && sectors.length === 3, 'F1 result must record S1, S2, S3');
  for (const sec of sectors) {
    assert.ok(sec.time !== null && sec.time > 5 && Number.isFinite(sec.time), `S${sec.index} must have valid sector time (${sec.time})`);
    assert.ok(['purple', 'green', 'yellow'].includes(sec.color), `S${sec.index} color must be purple/green/yellow (got ${sec.color})`);
  }

  // Deterministically verify all 3 sector color states (Purple / Green / Yellow) on F1ModeEngine
  const f1Check = new F1ModeEngine();
  const dummyCar = new Car(plane(), GARAGE_CARS.f1.params);
  dummyCar.place(20, 0, 0, 35);
  const ctrl = { steer: 0, throttle: 1, brake: 0, handbrake: 0, clutch: 0 };
  // Default benchmarks: overall = [13.20, 13.85, 12.95], personal = [15.40, 16.10, 15.10]
  // Cross S1 at 12.50s (<= 13.20 -> purple), S2 at 12.50 + 14.80 = 27.30s (14.80 <= 16.10 -> green), Finish S3 at 27.30 + 17.20 = 44.50s (> 15.10 -> yellow)
  dummyCar.s = 520;
  f1Check.step(dummyCar, ctrl, false, 12.50, false);
  dummyCar.s = 1020;
  f1Check.step(dummyCar, ctrl, false, 27.30, false);
  f1Check.onFinish(44.50, dummyCar);
  assert.equal(f1Check.hud.sectors[0].color, 'purple', 'Faster than overall benchmark must be purple');
  assert.equal(f1Check.hud.sectors[1].color, 'green', 'Between overall and personal benchmark must be green');
  assert.equal(f1Check.hud.sectors[2].color, 'yellow', 'Slower than personal benchmark must be yellow');

  console.log(`   F1 #33 finished in ${game.hud.result?.time.toFixed(2)}s | Sectors: ${sectors.map(s => `S${s.index}=${s.time?.toFixed(2)}s(${s.color})`).join(', ')} | DRS frames=${drsOpenedFrames}, maxG=${maxG.toFixed(2)}G`);
});

test('4. Arcade Mode (arcade): 28s countdown, 350m checkpoints (+13.5s/+1500pts/N2O), 480Hz 1x-5x drift banking, crash break & timeout', async () => {
  // Part A: Direct 480Hz drift combo + 2.6s auto-settle + N2O charge + crash break test on wide tarmac plane
  const flat = plane();
  const driftCar = new Car(flat, GARAGE_CARS.drift.params);
  driftCar.place(50, 0, 0, 24);
  // Give initial yaw angle & lateral slip so car enters a sustained power slide
  driftCar.vel[0] = 9.5;
  driftCar.vel[1] = 21.5;
  const arc = new ArcadeModeEngine();
  const n2oStart = arc.hud.nitro;
  for (let i = 0; i < 480 * 1.6; i++) {
    const c = { steer: 0.35, throttle: 0.9, brake: 0, handbrake: 0, clutch: 0, gear: 3 };
    arc.step(driftCar, c, false, 80 + i * 0.04, 3000);
    driftCar.step(c);
  }
  assert.ok(arc.hud.driftPending > 100, `480Hz drift must accumulate pending drift points (got ${arc.hud.driftPending})`);
  assert.ok(arc.hud.driftCombo >= 2, `Sustained slide > 1.1s must reach >= 2x combo (got ${arc.hud.driftCombo}x)`);
  assert.ok(arc.hud.nitro > n2oStart + 0.05, `Drifting must charge N2O tank (${n2oStart} -> ${arc.hud.nitro.toFixed(3)})`);

  // Straighten out for 2.7s without collision -> auto-settles drift score into total score!
  driftCar.place(200, 0, 0, 22);
  for (let i = 0; i < 480 * 2.7; i++) {
    const c = { steer: 0, throttle: 0.5, brake: 0, handbrake: 0, clutch: 0, gear: 3 };
    arc.step(driftCar, c, false, 200 + i * 0.04, 3000);
    driftCar.step(c);
  }
  assert.equal(arc.hud.driftPending, 0, 'Pending drift points must settle to 0 after 2.6s clean driving');
  assert.ok(arc.totalDriftScore > 200 && arc.score >= arc.totalDriftScore, `Auto-settled drift score must bank into total score (banked=${arc.totalDriftScore})`);

  // Verify hard collision breaks active drift combo
  driftCar.vel[0] = 9.0;
  driftCar.vel[1] = 20.0;
  for (let i = 0; i < 240; i++) {
    const c = { steer: 0.3, throttle: 0.85, brake: 0, handbrake: 0, clutch: 0, gear: 3 };
    arc.step(driftCar, c, false, 310, 3000);
  }
  assert.ok(arc.hud.driftPending > 20);
  driftCar.hit = 2.1; // Simulate hard wall/tree impact
  arc.step(driftCar, { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, gear: 3 }, false, 312, 3000);
  assert.equal(arc.hud.driftPending, 0, 'Collision must immediately break and zero pending drift combo');
  assert.equal(arc.hud.broken, true, 'HUD broken flag must trigger on collision combo break');

  // Part B: Full 480Hz Arcade stage run verifying 350m checkpoints (+13.5s / +1,500 pts / N2O) & N2O rocket deployment
  const track = await wideTrack();
  setStageLaps(1);
  setWeatherId('sunset');
  setGameMode('arcade', true);
  assert.equal(getCarSpec().id, 'drift', 'Arcade mode auto-picks #77 Drift RWD');

  const game = new Game(track);
  game.counts = false;
  assert.equal(game.arcade.timeLeft, 28.0, 'Arcade starts with 28s countdown');
  game.demo();

  let n2oDeployedFrames = 0;
  let maxTimeLeftAfterCp = 0;
  let frames = 0;
  while (game.phase !== 'finish' && frames < 60 * 140) {
    game.testBoost = game.phase === 'drive' && game.hud.time > 3.0 && game.hud.time < 6.0;
    game.update(1 / 60);
    assertCarFinite(game.car, 'Arcade #77');
    const aHud = game.hud.arcade;
    assert.ok(aHud, 'hud.arcade must be populated in Arcade mode');
    if (aHud.nitroActive) n2oDeployedFrames++;
    if (aHud.checkpointsPassed > 0) maxTimeLeftAfterCp = Math.max(maxTimeLeftAfterCp, aHud.timeLeft);
    frames++;
  }

  assert.equal(game.phase, 'finish', 'Arcade run must reach finish');
  assert.equal(game.hud.result?.arcadeTimedOut, false, 'Fast Arcade run must not time out');
  assert.ok((game.hud.result?.arcadeCheckpoints ?? 0) >= 4, `1.49km stage must pass 4x 350m checkpoints (passed ${game.hud.result?.arcadeCheckpoints})`);
  assert.ok(maxTimeLeftAfterCp > 28.0, `350m checkpoints must extend survival timer (+13.5s, peak=${maxTimeLeftAfterCp.toFixed(1)}s)`);
  assert.ok(n2oDeployedFrames > 50, `N2O boost must deploy when boost is held (frames=${n2oDeployedFrames})`);
  assert.ok((game.hud.result?.arcadeScore ?? 0) >= 6000, `Arcade score must include checkpoint & time bonuses (score=${game.hud.result?.arcadeScore})`);
  assert.ok(['SSS', 'S', 'A', 'B', 'C'].includes(game.hud.result?.arcadeMedal ?? ''), 'Arcade result must assign a valid medal');

  // Part C: Verify countdown reaching 0s triggers timeout finish cleanly
  const timeoutGame = new Game(track);
  timeoutGame.counts = false;
  timeoutGame.start(); // Player-controlled start (throttle = 0 -> stationary)
  for (let i = 0; i < 60 * 36 && timeoutGame.phase !== 'finish'; i++) {
    timeoutGame.update(1 / 60);
    assertCarFinite(timeoutGame.car, 'Arcade stationary timeout');
  }
  assert.equal(timeoutGame.phase, 'finish', 'Arcade timer reaching 0s must end the session');
  assert.equal(timeoutGame.hud.result?.arcadeTimedOut, true, 'Arcade timeout must mark arcadeTimedOut = true');
  assert.equal(timeoutGame.arcade.timeLeft, 0);

  console.log(`   Arcade #77 finished: score=${game.hud.result?.arcadeScore} (${game.hud.result?.arcadeMedal} · ${game.hud.result?.arcadeMedalTitle}), checkpoints=${game.hud.result?.arcadeCheckpoints}, driftBanked=${arc.totalDriftScore}, timeout check=OK`);
});
