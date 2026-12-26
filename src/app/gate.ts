/**
 * Decoded pictures are large: 4096 x 4096 pixels are 64 MB, and on their way to the compressed texture the graphics card needs twice as much again for a moment. All parts of the game ask for their pictures at the same time.
 * Here the pictures wait for each other, so that never more than LIMIT pixels are on the way and the page does not need gigabytes while it loads.
 */
import type { TextureOptions, Textures } from '../core/textures';

const LARGE = 4096 * 4096, LIMIT = 4 * LARGE;

/** Owned by one device. The material images live with the scenes, unlike their temporary render targets. */
export type TexturePool = Map<string, Promise<GPUTexture>>;
const owners = new WeakMap<TexturePool, GPUQueue>();

/** WebGPU has no destroyed flag. Forget an explicitly released image before it can be borrowed again. */
function remember(pool: TexturePool, key: string, pending: Promise<GPUTexture>) {
  pool.set(key, pending);
  const owner = new WeakRef(pool), forget = () => { const p = owner.deref(); if (p?.get(key) === pending) p.delete(key); };
  pending.then(texture => {
    const destroy = texture.destroy;
    try { texture.destroy = function () { forget(); destroy.call(this); }; }
    catch { forget(); } // a host object that does not allow this stays private
  }, forget);
}

/** Number of pixels out of the head of an AVIF file (box "ispe": width, height); any other file counts as a large one. */
export function pixels(b: Uint8Array): number {
  let most = 0; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = Math.min(b.length - 16, 4096); for (let i = 4; i < n; i++) if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) most = Math.max(most, v.getUint32(i + 8) * v.getUint32(i + 12)); return most || LARGE;
}

/** From now on the textures are made in turn. A picture makes room for the next one when the graphics card is done with it; if the card is busy with other things, a quarter of a second later. */
export function inTurn(T: Textures, queue: GPUQueue, tell: (/** pixels that are finished */ done: number) => void = () => {}, pool?: TexturePool, identities?: WeakMap<Uint8Array, string>) {
  if (pool) { const owner = owners.get(pool); if (owner && owner !== queue) pool = undefined; else owners.set(pool, queue); }
  let busy = 0, sum = 0; const line: { n: number; go: () => void }[] = [], next = () => { while (line.length && (busy === 0 || busy + line[0].n <= LIMIT)) { const q = line.shift()!; busy += q.n; q.go(); } };
  const pass = async <X>(n: number, work: () => Promise<X>): Promise<X> => { await new Promise<void>(go => { line.push({ n, go }); next(); }); const free = () => { busy -= n; next(); }; try { return await work(); } finally { sum += n; tell(sum); Promise.race([queue.onSubmittedWorkDone(), new Promise(r => setTimeout(r, 250))]).then(free, free); } };
  const get = (mode: 'image' | 'array', files: Uint8Array[], o: TextureOptions, work: () => Promise<GPUTexture>) => {
    const n = files.reduce((a, b) => a + pixels(b), 0);
    if (!pool || !identities || o.change || o.also || !files.length) return pass(n, work);
    const ids = files.map(f => identities.get(f)); if (ids.some(id => !id)) return pass(n, work);
    // File order is layer order. A label only names a texture in the debugger.
    const key = JSON.stringify([mode, o.kind, o.mips !== false, o.compress !== false, o.layers ?? 1, ids]), hit = pool.get(key);
    if (hit) { const done = () => { sum += n; tell(sum); }; hit.then(done, done); return hit; }
    const pending = pass(n, work); remember(pool, key, pending); return pending;
  };
  const image = T.image, array = T.array;
  const single = T.image = (b, o) => get('image', [b], o, () => image.call(T, b, o));
  const layers = T.array = (files, o) => get('array', files, o, () => array.call(T, files, o));
  return () => { tell = () => {}; if (T.image === single) T.image = image; if (T.array === layers) T.array = array; };
}
