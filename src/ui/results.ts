/** Best times of this browser and clipboard result summary text. */
import type { RunResult } from '../types';
import { GAME_MODES } from '../game/modes';
import { BRAND } from './author';
import { clock, delta, speed, type Units } from './format';

export interface Entry { time: number; splits: number[]; penalties: number; topSpeed: number; gearbox: 'auto' | 'manual'; date: number; name?: string; help?: number; car?: string }
const KEY = 'apexrally.times', MAX = 10;

export function entries(): Entry[] {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(a) ? a.filter(e => Number.isFinite(e?.time) && Array.isArray(e.splits)).sort((x, y) => x.time - y.time).slice(0, MAX) : [];
  } catch { return []; }
}

export function addEntry(e: Entry) {
  try { localStorage.setItem(KEY, JSON.stringify([...entries(), e].sort((x, y) => x.time - y.time).slice(0, MAX))); } catch { /* private window */ }
}

export const day = (t: number) => new Date(t).toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' });

/** The finish card as plain Chinese text, for copying to clipboard. */
export function asText(r: RunResult, way: number, units: Units, name = ''): string {
  const mode = r.mode ?? 'rally';
  const modeName = GAME_MODES[mode].label;
  const carLine = r.carCode ? `赛车：${r.carCode} ${r.carName ?? ''}`.trim() : '';
  const best = r.previousBest !== null && !r.arcadeTimedOut ? `（${r.best ? '刷新最佳，' : ''}${delta(r.time - r.previousBest)}）` : '';
  const extra = mode === 'f1' && r.f1Sectors
    ? `排位三段：${r.f1Sectors.map(s => `S${s.index} ${s.time !== null ? s.time.toFixed(2) + 's' : '--'}`).join(' / ')}`
    : mode === 'arcade'
      ? `街机总分：${(r.arcadeScore ?? 0).toLocaleString('zh-CN')} 分（${r.arcadeMedal ?? 'C'} 级 · 检查点 ×${r.arcadeCheckpoints ?? 0}）`
      : r.splits.length ? `分段计时：${r.splits.map(t => clock(t, 2, true)).join('  ')}` : '';
  return [
    `${BRAND.full} · ${modeName} · ${(way / 1000).toFixed(2)} km`,
    name && `车手：${name}`,
    carLine,
    `用时：${clock(r.time, 2, true)}${best}`,
    extra,
    r.penalties ? `罚时：+${r.penalties.toFixed(0)} 秒` : '',
    `极速：${speed(r.topSpeed, units)} ${units}`,
    location.protocol === 'https:' ? location.origin + location.pathname : '',
  ].filter(Boolean).join('\n');
}
