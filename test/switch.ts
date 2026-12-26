/** Two trips from a private room to solo and back.   node test/switch.ts base=http://localhost:5199/ [old] [history] [solo]
 * old = the build that navigates on every change. history = also check Back and Forward. solo = start in solo. Times in ms, sizes in bytes. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import assert from 'node:assert/strict';
import { openBrowser, options, sleep } from '../tools/page.mjs';
import { newCode } from '../src/net/code.ts';

const o = options(), old = o._.includes('old'), solo = o._.includes('solo'), w = 1600, h = 900;
const start = o.base && new URL(o.base);
if (!start || !['http:', 'https:'].includes(start.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(start.hostname) || start.username || start.password || start.search || start.hash) throw Error('Use a local base URL, e.g. node test/switch.ts base=http://localhost:5199/ [old] [history] [solo]');
if (!solo) start.searchParams.set('race', newCode());

// Observe the first frame with a ready UI. Weak keys keep the measurement from holding on to old games and GPU resources.
function watch() {
  localStorage.setItem('trollvei84.settings', JSON.stringify({ v: 2, quality: 'high', maxPixels: 2560 }));
  performance.setResourceTimingBufferSize(8192);
  const ids = new WeakMap(), doc = crypto.randomUUID(); let n = 0;
  const id = x => { if (!ids.has(x)) ids.set(x, doc + '/' + ++n); return ids.get(x); };
  const m = window.__switch = { doc, id, app: '', at: 0 };
  const check = () => {
    const a = window.__app;
    if (a?.ui?.isReady && a.game && !a.dead && m.app !== id(a)) { m.app = id(a); m.at = performance.timeOrigin + performance.now(); }
    requestAnimationFrame(check);
  };
  addEventListener('pageshow', e => { if (e.persisted) m.app = ''; });
  requestAnimationFrame(check);
}

const B = await openBrowser({ w, h, on: 'local' }), errors = [], bytes = new Map();
try {
  const p = await B.browser.newPage(); await p.setViewport({ width: w, height: h, deviceScaleFactor: 1 }); await p.bringToFront();
  const fault = t => { errors.push(t); console.error(t.slice(0, 600)); };
  p.on('pageerror', e => fault(e.stack || String(e)));
  p.on('console', m => { if (/^GPU:|GPUValidationError|device lost|is broken and stays out|the picture is broken/i.test(m.text())) fault(m.text()); });
  await p.evaluateOnNewDocument(watch);
  let prev, roomScene, soloScene, previousRoom;
  async function step(label, online, action = '') {
    let since = 0;
    if (!action) await p.goto(start.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    else {
      const run = () => p.evaluate(k => {
        const a = window.__app, t = performance.timeOrigin + performance.now();
        if (k === 'leave') a.ui.race.leave(); else if (k === 'join') a.ui.on.friend('auto'); else history[k]();
        return t;
      }, action);
      if (old) [, since] = await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }), run()]); else since = await run();
    }
    await p.waitForFunction((last, online) => {
      const a = window.__app, m = window.__switch;
      return window.__fail || (a?.ui?.isReady && a.game && m?.app && m.app === m.id(a) && m.app !== last && !!a.race === online && new URL(location.href).searchParams.has('race') === online && window.__ready === true);
    }, { timeout: 180000, polling: 40 }, prev?.app, online);
    await sleep(500);
    const v = await p.evaluate(since => {
      if (window.__fail) throw Error(window.__fail);
      const a = window.__app, m = window.__switch, id = m.id, t = since || performance.timeOrigin;
      const resources = performance.getEntriesByType('resource').filter(r => performance.timeOrigin + r.startTime >= t && performance.timeOrigin + r.startTime <= m.at);
      return { ms: Math.round(m.at - t), times: a.times, network: a.files.network, stored: a.files.stored, transfer: resources.reduce((n, r) => n + r.transferSize, 0),
        app: id(a), doc: m.doc, scene: id(a.scene), device: id(a.gpu.device), files: id(a.files), quality: a.settings.quality, missing: a.scene.missing,
        counts: a.game.counts, track: a.game.track === a.track && a.scene.track === a.track, wide: a.track.side(2) > 2, mate: a.game.mate === a.race,
        room: new URL(location.href).searchParams.get('race'), link: a.link?.code ?? null, state: a.link?.state, phase: a.game.phase, size: [innerWidth, innerHeight] };
    }, since);
    const { app, doc, scene, device, files, ...report } = v, last = bytes.get(files); bytes.set(files, v);
    const samePage = doc === prev?.doc, sameGpu = device === prev?.device, reusedRoom = online && !!roomScene && scene === roomScene;
    console.log(label, JSON.stringify({ ...report, network: v.network - (last?.network ?? 0), stored: v.stored - (last?.stored ?? 0), samePage, sameGpu, reusedRoom }));
    assert.deepEqual(errors, []); assert.ok(v.ms >= 0); assert.deepEqual(v.size, [w, h]); assert.equal(v.quality, 'high'); assert.deepEqual(v.missing, []);
    assert.ok(v.track && v.mate); assert.equal(v.wide, online); assert.equal(v.counts, !online); assert.equal(v.phase, 'menu'); assert.equal(v.link, v.room);
    if (prev) { assert.notEqual(app, prev.app); assert.equal(samePage, !old); assert.equal(sameGpu, !old); }
    if (!old && !online && soloScene) assert.equal(scene, soloScene, 'rebuilt the solo scene');
    if (!online) soloScene = scene;
    if (online) {
      assert.ok(v.room); assert.equal(v.state, 'alone');
      if (!action) assert.equal(v.room, start.searchParams.get('race'));
      if (action === 'join') assert.notEqual(v.room, previousRoom);
      if (action === 'forward') assert.equal(v.room, previousRoom);
      if (!old && label === 'join2') assert.ok(reusedRoom, 'the second return to online rebuilt the room scene');
      roomScene = scene; previousRoom = v.room;
    }
    prev = v;
  }
  await step('boot', !solo);
  for (let i = 1; i <= 2; i++) {
    if (solo) await step('join' + i, true, 'join');
    await step('leave' + i, false, 'leave');
    if (!solo) await step('join' + i, true, 'join');
  }
  if (o._.includes('history')) { await step('back', solo, 'back'); await step('forward', !solo, 'forward'); }
  console.log('all fine');
} finally { await B.close(); }
