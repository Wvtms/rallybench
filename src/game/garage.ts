/**
 * APEX RALLY 极速版 — 6 车实时换装车库（独立 4K WebGPU 涂装 + 独立 480Hz 物理调校）
 * 以及 1v1 AI 对手 #88 银焰竞速涂装。
 * 纯数据与状态模块，无 DOM / WebGPU 运行时依赖，完全兼容浏览器与 Node 22 无头物理测试。
 */
import { CAR, type CarParams, type GripSet } from '../physics/params.ts';
import type { Livery } from '../render/paint.ts';

export type CarId = 'f1' | 'wrc' | 'groupb' | 'drift' | 'hillclimb' | 'gtr';

export interface GarageCarSpec {
  readonly id: CarId;
  readonly number: number;
  readonly badge: string;
  readonly code: string;
  readonly name: string;
  readonly fullName: string;
  readonly tagline: string;
  readonly massKg: number;
  readonly topKmh: number;
  readonly driveLabel: string;
  readonly livery: Livery;
  readonly params: CarParams;
}

export const RIVAL_LIVERY: Livery = {
  number: 88,
  body: '#bcc4cf',
  stripes: '#ff4d1a',
  rear: '#222730',
  roof: '#ff6a2b',
};

export const RIVAL_SPEC = {
  id: 'rival88',
  number: 88,
  badge: '88',
  code: '#88',
  name: '银焰竞速对手',
  fullName: '#88 银焰竞速对手',
  livery: RIVAL_LIVERY,
} as const;

function makeParams(overrides: Partial<CarParams>): CarParams {
  return {
    ...CAR,
    ...overrides,
    spring: overrides.spring ? [...overrides.spring] : [...CAR.spring],
    damperBump: overrides.damperBump ? [...overrides.damperBump] : [...CAR.damperBump],
    damperRebound: overrides.damperRebound ? [...overrides.damperRebound] : [...CAR.damperRebound],
    bar: overrides.bar ? [...overrides.bar] : [...CAR.bar],
    tarmac: overrides.tarmac ? { ...overrides.tarmac } : { ...CAR.tarmac },
    dirt: overrides.dirt ? { ...overrides.dirt } : { ...CAR.dirt },
    soft: overrides.soft ? { ...overrides.soft } : { ...CAR.soft },
    torque: overrides.torque ? [...overrides.torque] : [...CAR.torque],
    top: overrides.top ? [...overrides.top] : [...CAR.top],
    centre: overrides.centre ? { ...overrides.centre } : { ...CAR.centre },
    front: overrides.front ? { ...overrides.front } : { ...CAR.front },
    rear: overrides.rear ? { ...overrides.rear } : { ...CAR.rear },
  };
}

export const GARAGE_ORDER: readonly CarId[] = ['wrc', 'f1', 'groupb', 'drift', 'hillclimb', 'gtr'];

export const GARAGE_CARS: Record<CarId, GarageCarSpec> = {
  f1: {
    id: 'f1',
    number: 33,
    badge: '33',
    code: '#33',
    name: 'APEX F1-V10 方程式',
    fullName: '#33 APEX F1-V10 方程式',
    tagline: '798 kg · 光头胎高下压力 · 极速 266 km/h',
    massKg: 798,
    topKmh: 266,
    driveLabel: '中置高转 V10',
    livery: {
      number: 33,
      body: '#12265e',
      stripes: '#e62429',
      rear: '#0a1433',
      roof: '#ffd23f',
    },
    // bodyMass 670 + 4 * cornerMass 32 = 798 kg exact FIA minimum weight
    params: makeParams({
      bodyMass: 670,
      cornerMass: 32,
      Ipitch: 1120,
      Iroll: 340,
      Iyaw: 1280,
      cgY: 0.02,
      cgZ: 0.35,
      spring: [52e3, 54e3],
      damperBump: [2100, 2150],
      damperRebound: [3900, 4000],
      bar: [1400, 900],
      relaxX: 0.08,
      relaxY: 0.20,
      loadRef: 2600,
      loadFade: 0.052,
      tarmac: { mu: 1.46, peakX: 0.115, peakY: 0.185, shape: 1.32, roll: 0.011 } as GripSet,
      dirt: { mu: 0.72, peakX: 0.20, peakY: 0.25, shape: 1.18, roll: 0.045 } as GripSet,
      soft: { mu: 0.56, peakX: 0.28, peakY: 0.32, shape: 1.10, roll: 0.130 } as GripSet,
      rearGrip: 0.98,
      idle: 1350,
      limiter: 8780,
      engineInertia: 0.11,
      torque: [0, 145, 235, 345, 440, 515, 555, 568, 548, 465],
      noBoost: 0.90,
      top: [20.5, 30.0, 40.2, 51.0, 62.2, 73.9], // 73.9 m/s = 266.0 km/h
      topReverse: 12.0,
      clutchTorque: 980,
      frontShare: 0.18,
      centre: { preload: 45, ramp: 0.22, viscous: 12 },
      front: { preload: 22, ramp: 0.18, viscous: 6 },
      rear: { preload: 55, ramp: 0.38, viscous: 14 },
      brakeFront: 3300,
      brakeRear: 2550,
      handbrakeRear: 2600,
      drag: 0.48,
      liftFront: 0.62,
      liftRear: 0.88,
      steerMax: 0.56,
    }),
  },

  wrc: {
    id: 'wrc',
    number: 1,
    badge: '01',
    code: '#01',
    name: '蓝金 WRC 战车',
    fullName: '#01 蓝金 WRC 战车',
    tagline: '四驱均衡强抓地 · 极速 167 km/h',
    massKg: 1188,
    topKmh: 167,
    driveLabel: '全时四驱 AWD',
    livery: {
      number: 1,
      body: '#0c3b8e',
      stripes: '#f2be22',
      rear: '#072052',
      roof: '#ffd23f',
    },
    params: makeParams({
      bodyMass: 1060,
      cornerMass: 32,
      Ipitch: 1650,
      Iroll: 485,
      Iyaw: 1880,
      cgY: 0.05,
      cgZ: 0.46,
      spring: [36e3, 35e3],
      damperBump: [1600, 1550],
      damperRebound: [3050, 2950],
      bar: [650, 220],
      tarmac: { mu: 1.08, peakX: 0.110, peakY: 0.175, shape: 1.34, roll: 0.013 } as GripSet,
      dirt: { mu: 0.84, peakX: 0.20, peakY: 0.26, shape: 1.16, roll: 0.036 } as GripSet,
      soft: { mu: 0.68, peakX: 0.28, peakY: 0.32, shape: 1.10, roll: 0.105 } as GripSet,
      rearGrip: 0.96,
      limiter: 8180,
      torque: [0, 125, 205, 315, 418, 456, 446, 410, 356, 235],
      noBoost: 0.56,
      top: [13.2, 19.2, 25.4, 31.8, 38.8, 46.4], // 46.4 m/s = 167.0 km/h
      clutchTorque: 840,
      frontShare: 0.36,
      centre: { preload: 42, ramp: 0.18, viscous: 12 },
      front: { preload: 24, ramp: 0.20, viscous: 6 },
      rear: { preload: 38, ramp: 0.32, viscous: 10 },
      brakeFront: 2450,
      brakeRear: 1920,
      handbrakeRear: 3100,
      drag: 0.53,
      liftFront: 0.16,
      liftRear: 0.32,
      steerMax: 0.61,
    }),
  },

  groupb: {
    id: 'groupb',
    number: 22,
    badge: '22',
    code: '#22',
    name: '烈焰红黑 Group B',
    fullName: '#22 烈焰红黑 Group B',
    tagline: '大涡轮暴躁动力 · 极速 194 km/h',
    massKg: 1084,
    topKmh: 194,
    driveLabel: '狂暴涡轮四驱',
    livery: {
      number: 22,
      body: '#c8191e',
      stripes: '#17181c',
      rear: '#121316',
      roof: '#f5f0e6',
    },
    params: makeParams({
      bodyMass: 960,
      cornerMass: 31,
      Ipitch: 1520,
      Iroll: 460,
      Iyaw: 1740,
      cgY: 0.03,
      cgZ: 0.45,
      spring: [38e3, 37e3],
      damperBump: [1680, 1620],
      damperRebound: [3150, 3050],
      bar: [700, 260],
      tarmac: { mu: 1.04, peakX: 0.112, peakY: 0.178, shape: 1.36, roll: 0.014 } as GripSet,
      dirt: { mu: 0.82, peakX: 0.21, peakY: 0.27, shape: 1.17, roll: 0.038 } as GripSet,
      soft: { mu: 0.65, peakX: 0.28, peakY: 0.32, shape: 1.10, roll: 0.112 } as GripSet,
      rearGrip: 0.93,
      limiter: 8380,
      engineInertia: 0.18,
      torque: [0, 115, 185, 315, 475, 570, 585, 548, 482, 345],
      noBoost: 0.38,
      top: [15.0, 22.0, 29.2, 36.8, 45.0, 53.9], // 53.9 m/s = 194.0 km/h
      clutchTorque: 960,
      frontShare: 0.30,
      centre: { preload: 38, ramp: 0.16, viscous: 11 },
      front: { preload: 20, ramp: 0.18, viscous: 5 },
      rear: { preload: 45, ramp: 0.36, viscous: 11 },
      brakeFront: 2600,
      brakeRear: 2050,
      handbrakeRear: 3250,
      drag: 0.52,
      liftFront: 0.20,
      liftRear: 0.38,
      steerMax: 0.62,
    }),
  },

  drift: {
    id: 'drift',
    number: 77,
    badge: '77',
    code: '#77',
    name: '暗夜黑金 漂移后驱',
    fullName: '#77 暗夜黑金 漂移后驱',
    tagline: '92% 后驱 · 大转向角 · 强手刹',
    massKg: 1148,
    topKmh: 178,
    driveLabel: '92% 后驱漂移',
    livery: {
      number: 77,
      body: '#17191f',
      stripes: '#eab838',
      rear: '#0f1115',
      roof: '#f5c84c',
    },
    params: makeParams({
      bodyMass: 1020,
      cornerMass: 32,
      Ipitch: 1580,
      Iroll: 470,
      Iyaw: 1790,
      cgY: 0.04,
      cgZ: 0.44,
      spring: [40e3, 36e3],
      damperBump: [1720, 1560],
      damperRebound: [3250, 2950],
      bar: [880, 320],
      relaxX: 0.10,
      relaxY: 0.26,
      tarmac: { mu: 1.03, peakX: 0.118, peakY: 0.195, shape: 1.24, roll: 0.013 } as GripSet,
      dirt: { mu: 0.78, peakX: 0.22, peakY: 0.28, shape: 1.14, roll: 0.038 } as GripSet,
      soft: { mu: 0.62, peakX: 0.28, peakY: 0.33, shape: 1.08, roll: 0.115 } as GripSet,
      rearGrip: 0.89,
      limiter: 8280,
      engineInertia: 0.15,
      torque: [0, 135, 225, 345, 455, 505, 498, 462, 405, 285],
      noBoost: 0.62,
      top: [13.8, 20.2, 26.8, 33.8, 41.4, 49.4], // 49.4 m/s = 177.8 km/h
      clutchTorque: 900,
      frontShare: 0.08, // 92% Rear-Wheel Drive!
      centre: { preload: 18, ramp: 0.06, viscous: 4 },
      front: { preload: 10, ramp: 0.10, viscous: 3 },
      rear: { preload: 68, ramp: 0.52, viscous: 16 },
      brakeFront: 2500,
      brakeRear: 1850,
      handbrakeRear: 4250, // Heavy-duty hydraulic drift handbrake
      drag: 0.53,
      liftFront: 0.14,
      liftRear: 0.26,
      steerMax: 0.74, // Wide drift steering lock
      steerRatio: 8.2,
    }),
  },

  hillclimb: {
    id: 'hillclimb',
    number: 7,
    badge: '07',
    code: '#07',
    name: '极地白蓝 爬山赛',
    fullName: '#07 极地白蓝 爬山赛',
    tagline: '915 kg 超轻高转 · 弯道强抓地',
    massKg: 915,
    topKmh: 182,
    driveLabel: '超轻高下压力四驱',
    livery: {
      number: 7,
      body: '#eef3f8',
      stripes: '#0e7ccf',
      rear: '#0b3568',
      roof: '#f2f7fc',
    },
    // bodyMass 795 + 4 * cornerMass 30 = 915 kg exact featherweight hillclimb spec
    params: makeParams({
      bodyMass: 795,
      cornerMass: 30,
      Ipitch: 1310,
      Iroll: 395,
      Iyaw: 1470,
      cgY: 0.03,
      cgZ: 0.41,
      spring: [42e3, 41e3],
      damperBump: [1820, 1780],
      damperRebound: [3450, 3380],
      bar: [960, 480],
      relaxX: 0.09,
      relaxY: 0.23,
      loadRef: 2750,
      loadFade: 0.060,
      tarmac: { mu: 1.25, peakX: 0.112, peakY: 0.180, shape: 1.33, roll: 0.012 } as GripSet,
      dirt: { mu: 0.86, peakX: 0.20, peakY: 0.26, shape: 1.16, roll: 0.036 } as GripSet,
      soft: { mu: 0.68, peakX: 0.28, peakY: 0.32, shape: 1.10, roll: 0.105 } as GripSet,
      rearGrip: 0.97,
      idle: 1200,
      limiter: 8580,
      engineInertia: 0.13,
      torque: [0, 120, 200, 305, 405, 468, 488, 476, 438, 330],
      noBoost: 0.80,
      top: [14.4, 21.0, 27.8, 35.0, 42.6, 50.6], // 50.6 m/s = 182.2 km/h
      clutchTorque: 860,
      frontShare: 0.34,
      centre: { preload: 44, ramp: 0.20, viscous: 12 },
      front: { preload: 24, ramp: 0.20, viscous: 6 },
      rear: { preload: 42, ramp: 0.34, viscous: 11 },
      brakeFront: 2750,
      brakeRear: 2150,
      handbrakeRear: 3200,
      drag: 0.51,
      liftFront: 0.36,
      liftRear: 0.54,
      steerMax: 0.62,
    }),
  },

  gtr: {
    id: 'gtr',
    number: 99,
    badge: '99',
    code: '#99',
    name: '翡翠霓虹 GT-R',
    fullName: '#99 翡翠霓虹 GT-R',
    tagline: '全能四驱 · 极速 176 km/h',
    massKg: 1252,
    topKmh: 176,
    driveLabel: '全能双涡轮四驱',
    livery: {
      number: 99,
      body: '#0c6b49',
      stripes: '#38f29e',
      rear: '#08291e',
      roof: '#52ffa8',
    },
    params: makeParams({
      bodyMass: 1120,
      cornerMass: 33,
      Ipitch: 1740,
      Iroll: 510,
      Iyaw: 1960,
      cgY: 0.06,
      cgZ: 0.45,
      spring: [39e3, 38e3],
      damperBump: [1700, 1650],
      damperRebound: [3200, 3100],
      bar: [820, 360],
      tarmac: { mu: 1.13, peakX: 0.110, peakY: 0.176, shape: 1.33, roll: 0.013 } as GripSet,
      dirt: { mu: 0.83, peakX: 0.20, peakY: 0.26, shape: 1.16, roll: 0.037 } as GripSet,
      soft: { mu: 0.67, peakX: 0.28, peakY: 0.32, shape: 1.10, roll: 0.108 } as GripSet,
      rearGrip: 0.97,
      limiter: 8280,
      torque: [0, 140, 235, 365, 472, 518, 512, 475, 412, 290],
      noBoost: 0.58,
      top: [13.8, 20.0, 26.5, 33.4, 40.9, 48.9], // 48.9 m/s = 176.0 km/h
      clutchTorque: 920,
      frontShare: 0.32,
      centre: { preload: 54, ramp: 0.24, viscous: 14 },
      front: { preload: 26, ramp: 0.22, viscous: 7 },
      rear: { preload: 46, ramp: 0.36, viscous: 12 },
      brakeFront: 2650,
      brakeRear: 2080,
      handbrakeRear: 3150,
      drag: 0.51,
      liftFront: 0.20,
      liftRear: 0.36,
      steerMax: 0.60,
    }),
  },
};

const CAR_KEY = 'apexrally.car.v2';

function readStorage(key: string): string | null {
  try { return typeof localStorage === 'object' ? localStorage.getItem(key) : null; } catch { return null; }
}
function writeStorage(key: string, val: string) {
  try { if (typeof localStorage === 'object') localStorage.setItem(key, val); } catch { /* ignore */ }
}

const initCar = (): CarId => {
  const s = readStorage(CAR_KEY);
  return s && s in GARAGE_CARS ? (s as CarId) : 'wrc';
};

let currentCarId: CarId = initCar();
const garageListeners = new Set<(spec: GarageCarSpec) => void>();

export function getCarId(): CarId { return currentCarId; }
export function getCarSpec(id: CarId = currentCarId): GarageCarSpec { return GARAGE_CARS[id]; }

export function setCarId(id: CarId): GarageCarSpec {
  if (!(id in GARAGE_CARS)) return GARAGE_CARS[currentCarId];
  currentCarId = id;
  writeStorage(CAR_KEY, id);
  const spec = GARAGE_CARS[id];
  garageListeners.forEach(fn => fn(spec));
  return spec;
}

export function cycleCar(dir: 1 | -1 = 1): GarageCarSpec {
  const idx = GARAGE_ORDER.indexOf(currentCarId);
  const next = GARAGE_ORDER[(idx + dir + GARAGE_ORDER.length) % GARAGE_ORDER.length];
  return setCarId(next);
}

export function onGarageChange(fn: (spec: GarageCarSpec) => void): () => void {
  garageListeners.add(fn);
  return () => garageListeners.delete(fn);
}
