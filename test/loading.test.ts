/** File progress, the other driver's progress and the two liveries, without a browser.  node test/loading.test.ts */
// @ts-nocheck – Node globals and small stand-ins for the browser
import assert from 'node:assert/strict';
import { build } from 'vite';

/** These browser modules also import CSS. Bundle only the module under test, in memory. */
async function load(name: string) {
  const [{ output }] = await build({ configFile: false, publicDir: false, logLevel: 'silent', build: { write: false, lib: { entry: `src/${name}.ts`, formats: ['es'] } } });
  return import('data:text/javascript;base64,' + Buffer.from(output.find(q => q.type === 'chunk').code).toString('base64'));
}

const { Files } = await load('app/files'), { Textures } = await load('core/textures');
globalThis.document = { createElement: () => ({ append() {}, classList: { add() {} }, content: { firstElementChild: {} } }) };
const { UI } = await load('ui/ui');
globalThis.location = new URL('https://game.invalid/?race=any');
globalThis.self = globalThis;
const cache = new Map(), matches = [];
globalThis.caches = { open: async () => ({
  keys: async () => [], put: async (key, value) => cache.set(key, value),
  match: async key => { matches.push(key); return cache.get(key)?.clone(); },
}) };

const late = Promise.withResolvers(), reads = [], manifest = { part: 2, files: [
  { path: 'body', bytes: 3, hash: 'a', parts: 2 }, { path: 'damage', bytes: 1, hash: 'b' },
] };
globalThis.fetch = async path => {
  if (path === 'assets/manifest.json') return Response.json(manifest);
  reads.push(path);
  if (path === 'assets/damage?v=b') return late.promise;
  return new Response(Uint8Array.from(path === 'assets/body.0?v=a' ? [1, 2] : [3]));
};
const files = new Files(), progress = [];
files.onProgress = n => progress.push(n);
await files.init();
const body = await files.bytes('body'), key = 'https://game.invalid/assets/body?h=a';
assert.deepEqual([...body], [1, 2, 3]);
assert.equal(files.identities.get(body), key);
const again = files.bytes('body'), together = files.bytes('body');
assert.equal(again, together);
assert.equal(files.identities.get(await again), key);
assert.equal(matches.filter(k => k === key).length, 2);
assert.equal(progress.at(-1), .75);
late.resolve(new Response(Uint8Array.of(4)));
await files.bytes('damage');
assert.equal(progress.at(-1), 1);
assert.ok(progress.every((p, i) => p <= 1 && (!i || p > progress[i - 1])));
assert.equal(reads.length, 3);
files.release();

// A late damage file must not take a slot away from a file needed for the menu.
const stage = Array.from({ length: 8 }, (_, i) => ({ path: 'stage/file' + i, hash: 'c', bytes: 1 }));
manifest.files = [{ path: 'car/under.pack', hash: 'd', bytes: 1 }, ...stage];
const wait = Promise.withResolvers(), requested = [], queued = new Files();
globalThis.fetch = async path => {
  if (path === 'assets/manifest.json') return Response.json(manifest);
  requested.push(path); await wait.promise; return new Response(Uint8Array.of(1));
};
await queued.init();
const pending = stage.map(q => queued.bytes(q.path));
await Promise.resolve();
assert.deepEqual(requested, stage.map(q => 'assets/' + q.path + '?v=c'));
queued.release(); wait.resolve(); await Promise.all(pending);
assert.equal(requested.length, 8);

// Extra files for damage finish after the game has announced that it is ready.
const own = [], other = [], ui = Object.assign(Object.create(UI.prototype), { load: { set: x => own.push(x) }, race: { loads: x => other.push(x) } });
ui.loading(.9, 'Shaders'); ui.ready(); ui.loading(.995, 'Car');
assert.deepEqual(own, [.9, 1]); assert.deepEqual(other, own);

// The second livery must see the same live, uncompressed pixels, even after an await.
let opened = 0, closed = 0;
globalThis.createImageBitmap = async () => ({ id: ++opened, close: () => closed++ });
const textures = Object.create(Textures.prototype);
textures.source = picture => picture.id;
const first = await textures.image(body, { kind: 'color', also: async picture => { await Promise.resolve(); assert.equal(picture.id, 1); assert.equal(closed, 0); } });
assert.equal(first, 1); assert.equal(opened, 1); assert.equal(closed, 1);
await assert.rejects(textures.image(body, { kind: 'color', also: async () => { throw Error('paint'); } }), /paint/);
assert.equal(closed, 2);
console.log('ok   file reads, progress, ready and livery bitmap lifetime');
