/**
 * V3 World Overhaul configuration:
 * - 5 dynamic WebGPU weather presets (visual atmosphere, sun, fog, rain, lamps, film grade + tyre grip/water physics)
 * - Selectable multi-lap extended stage length (1 lap = 1.5 km, 2 laps = 3.0 km default, 3 laps = 4.5 km)
 * Node 22 strip-only compatible (safe when localStorage is absent).
 */

export type WeatherId = 'autumn' | 'sunny' | 'fog' | 'sunset' | 'storm';
export type StageLaps = 1 | 2 | 3;

export interface WeatherSpec {
  readonly id: WeatherId;
  readonly label: string;
  readonly icon: string;
  readonly desc: string;
  /** Atmosphere overrides (null = use original stage curve) */
  readonly rain: number | null;
  readonly sun: number | null;
  readonly fog: number | null;
  readonly sky: number | null;
  readonly haze: number | null;
  readonly sunAzDeg: number | null;
  readonly sunElDeg: number | null;
  readonly sunColor: readonly [number, number, number] | null;
  /** Rally headlights / aux pods / tail lamps intensity */
  readonly lamps: { readonly head: number; readonly aux: number; readonly tail: number };
  /** Film post-processing deltas */
  readonly look: {
    readonly evDelta: number;
    readonly contrastMul: number;
    readonly satMul: number;
    readonly tempDelta: number;
    readonly tintDelta: number;
    readonly bloomAdd: number;
    readonly veilAdd: number;
    readonly flareMul: number;
    readonly vignetteAdd: number;
  };
  /** Tyre physics modifiers */
  readonly gripScale: number;
  readonly waterScale: number;
}

export const WEATHER_LIST: readonly WeatherId[] = ['autumn', 'sunny', 'sunset', 'fog', 'storm'];

export const WEATHERS: Record<WeatherId, WeatherSpec> = {
  autumn: {
    id: 'autumn',
    label: '秋雨湿滑',
    icon: '🌧️',
    desc: '动态林间秋雨 · 湿地柏油',
    rain: null,
    sun: null,
    fog: null,
    sky: null,
    haze: null,
    sunAzDeg: null,
    sunElDeg: null,
    sunColor: null,
    lamps: { head: 1, aux: 1, tail: 1 },
    look: { evDelta: 0, contrastMul: 1, satMul: 1, tempDelta: 0, tintDelta: 0, bloomAdd: 0, veilAdd: 0, flareMul: 1, vignetteAdd: 0 },
    gripScale: 1.0,
    waterScale: 1.0,
  },
  sunny: {
    id: 'sunny',
    label: '晴朗金秋',
    icon: '☀️',
    desc: '干地高抓地 · 灿烂秋阳',
    rain: 0,
    sun: 1.0,
    fog: 0.24,
    sky: 1.32,
    haze: 0.26,
    sunAzDeg: -46,
    sunElDeg: 17,
    sunColor: [4.3, 3.35, 2.25],
    lamps: { head: 0.2, aux: 0, tail: 0.5 },
    look: { evDelta: 0.22, contrastMul: 1.04, satMul: 1.14, tempDelta: 0.14, tintDelta: 0, bloomAdd: 0.008, veilAdd: 0, flareMul: 1.15, vignetteAdd: -0.05 },
    gripScale: 1.16,
    waterScale: 0.0,
  },
  sunset: {
    id: 'sunset',
    label: '日落晚霞',
    icon: '🌅',
    desc: '低角度橘红斜阳 · 干燥微凉',
    rain: 0.05,
    sun: 1.0,
    fog: 0.85,
    sky: 0.92,
    haze: 0.72,
    sunAzDeg: -76.5,
    sunElDeg: 6.4,
    sunColor: [4.8, 2.35, 0.95],
    lamps: { head: 0.95, aux: 0.65, tail: 1.0 },
    look: { evDelta: -0.08, contrastMul: 1.05, satMul: 1.2, tempDelta: 0.34, tintDelta: 0.05, bloomAdd: 0.025, veilAdd: 0.004, flareMul: 1.35, vignetteAdd: 0.04 },
    gripScale: 1.08,
    waterScale: 0.15,
  },
  fog: {
    id: 'fog',
    label: '山林浓雾',
    icon: '🌫️',
    desc: '低能见度盲弯 · 微湿路面',
    rain: 0.18,
    sun: 0.06,
    fog: 3.1,
    sky: 0.68,
    haze: 1.55,
    sunAzDeg: -41,
    sunElDeg: 11,
    sunColor: [1.8, 2.0, 2.2],
    lamps: { head: 1.6, aux: 1.6, tail: 1.4 },
    look: { evDelta: -0.12, contrastMul: 0.86, satMul: 0.78, tempDelta: -0.18, tintDelta: 0.02, bloomAdd: 0.032, veilAdd: 0.018, flareMul: 0.6, vignetteAdd: 0.05 },
    gripScale: 0.96,
    waterScale: 0.45,
  },
  storm: {
    id: 'storm',
    label: '深夜暴雨',
    icon: '⛈️',
    desc: '强力探照灯 · 积水极滑漂移',
    rain: 1.55,
    sun: 0,
    fog: 2.1,
    sky: 0.16,
    haze: 1.25,
    sunAzDeg: -41,
    sunElDeg: 9,
    sunColor: [0.22, 0.3, 0.48],
    lamps: { head: 2.7, aux: 2.9, tail: 1.8 },
    look: { evDelta: -1.15, contrastMul: 1.15, satMul: 0.88, tempDelta: -0.26, tintDelta: -0.04, bloomAdd: 0.055, veilAdd: 0.008, flareMul: 1.25, vignetteAdd: 0.14 },
    gripScale: 0.84,
    waterScale: 1.65,
  },
};

export const LAPS_LIST: readonly StageLaps[] = [1, 2, 3];

const WEATHER_KEY = 'apexrally.weather.v2';
const LAPS_KEY = 'apexrally.laps.v2';

function readStorage(key: string): string | null {
  try { return typeof localStorage === 'object' ? localStorage.getItem(key) : null; } catch { return null; }
}
function writeStorage(key: string, val: string) {
  try { if (typeof localStorage === 'object') localStorage.setItem(key, val); } catch { /* ignore */ }
}

const initWeather = (): WeatherId => {
  const s = readStorage(WEATHER_KEY);
  return s && s in WEATHERS ? (s as WeatherId) : 'autumn';
};
const initLaps = (): StageLaps => {
  const n = Number(readStorage(LAPS_KEY));
  return n === 1 || n === 2 || n === 3 ? n : 2;
};

let currentWeather: WeatherId = initWeather();
let currentLaps: StageLaps = initLaps();
const listeners = new Set<() => void>();

export function getWeatherId(): WeatherId { return currentWeather; }
export function getWeatherPreset(): WeatherSpec { return WEATHERS[currentWeather]; }
export function setWeatherId(id: WeatherId): WeatherSpec {
  currentWeather = id;
  writeStorage(WEATHER_KEY, id);
  listeners.forEach(fn => fn());
  return WEATHERS[id];
}
export function cycleWeather(dir: 1 | -1 = 1): WeatherSpec {
  const idx = WEATHER_LIST.indexOf(currentWeather);
  const next = WEATHER_LIST[(idx + dir + WEATHER_LIST.length) % WEATHER_LIST.length];
  return setWeatherId(next);
}

export function getStageLaps(): StageLaps { return currentLaps; }
export function setStageLaps(laps: StageLaps): StageLaps {
  currentLaps = laps;
  writeStorage(LAPS_KEY, String(laps));
  listeners.forEach(fn => fn());
  return currentLaps;
}
export function cycleStageLaps(dir: 1 | -1 = 1): StageLaps {
  const idx = LAPS_LIST.indexOf(currentLaps);
  const next = LAPS_LIST[(idx + dir + LAPS_LIST.length) % LAPS_LIST.length];
  return setStageLaps(next);
}
export function stageLengthKm(laps: StageLaps = currentLaps): string {
  return (laps * 1.49).toFixed(1);
}

export function onWorldModChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
