/** Driver identity stored in the browser for finish cards and leaderboards. */
import { cleanName } from '../net/name';

export interface Driver { name: string; id: string; entered: boolean }
const KEY = 'apexrally.driver';

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const neutral = () => { const [a, b] = random(2); return '车手 ' + (1000 + (a * 256 + b) % 9000); };

export function loadDriver(): Driver {
  let o: any = null; try { o = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* private window */ }
  return { name: cleanName(o?.name) || neutral(), id: /^[0-9a-f]{32}$/.test(o?.id) ? o.id : [...random(16)].map(b => b.toString(16).padStart(2, '0')).join(''), entered: o?.entered === true };
}
export function saveDriver(d: Driver) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private window */ } }
