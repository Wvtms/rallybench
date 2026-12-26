/** A line that hangs without a close event, with a clock in milliseconds.   node test/opening.test.ts */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { strict as assert } from 'node:assert';
import { getEventListeners } from 'node:events';
import { mock } from 'node:test';
import { Link } from '../src/net/link.ts';
import { MEET, Seek } from '../src/net/seek.ts';

const page = new EventTarget(), sockets = [];
class Socket {
  readyState = 0;
  constructor(url) { this.key = url.searchParams.get('key'); sockets.push(this); }
  open() { this.readyState = 1; this.onopen(); }
  send() { assert.equal(this.readyState, 1); }
  hear(o) { this.onmessage({ data: typeof o === 'string' ? o : '!' + JSON.stringify(o) }); }
  close() { this.readyState = 2; } // the close event may arrive much later
  end(code = 1006) { this.readyState = 3; this.onclose({ code }); }
}
Object.assign(globalThis, { document: new EventTarget(), location: { href: 'https://example.test/' }, WebSocket: Socket, addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page) });
Link.ways.near = Link.ways.straight = false;
mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
const tick = ms => mock.timers.tick(ms), hide = on => { document.hidden = on; document.dispatchEvent(new Event('visibilitychange')); };
const last = () => sockets.at(-1), clean = () => { const n = sockets.length; hide(true); hide(false); tick(60_000); assert.equal(sockets.length, n); assert.equal(getEventListeners(document, 'visibilitychange').length, 0); };

for (const room of [true, false]) {
  const L = room ? new Link('ABC234') : new Seek(); if (!room) L.start('Anna');
  const answer = room ? { k: 'room', side: 0, there: false } : { k: 'seek', online: 1, looking: 1 };
  const a = last(); tick(5999); assert.equal(a.readyState, 0); tick(1); assert.equal(a.readyState, 2);
  tick(800); const b = last(); assert.notEqual(b, a); assert.equal(b.key, a.key);
  tick(5500); b.open(); a.end(4008); a.hear(answer); b.hear('!bad'); b.hear({ k: 'other' }); b.hear({ k: answer.k });
  tick(3999); assert.equal(b.readyState, 1); tick(1); assert.equal(b.readyState, 2);
  tick(1360); const c = last(); assert.notEqual(c, b); c.open(); hide(true); tick(60_000); hide(false);
  tick(3999); c.hear(answer); tick(60_000); assert.equal(last(), c); assert.equal(c.readyState, 1);
  assert.equal(room ? L.state : L.view.state, room ? 'alone' : 'looking');
  c.end(); tick(800); assert.notEqual(last(), c); // back to the short pause after a good answer
  L.dispose(); clean(); assert.equal(getEventListeners(page, 'pagehide').length, 0);
  console.log('ok   ', room ? 'room' : 'search', 'opening, reply, retry, visibility, stale events and cleanup');
}
{
  globalThis.WebSocket = class { constructor() { throw new Error('no socket'); } };
  const L = new Link('ABC234'); assert.equal(L.state, 'off'); globalThis.WebSocket = Socket;
  tick(800); last().open(); last().hear({ k: 'room', side: 0, there: false }); assert.ok(L.seated);
  L.dispose(); clean(); console.log('ok    a failed constructor can recover');
}
{
  const L = new Link('ABC234'); last().open(); assert.ok(!L.seated);
  last().hear({ k: 'room', side: 1, there: true }); tick(6000); assert.ok(L.seated); assert.equal(L.state, 'opening');
  last().hear({ k: 'gone' }); assert.equal(L.state, 'alone'); last().end(); tick(800); last().open(); assert.ok(!L.seated);
  last().hear({ k: 'room', side: 1, there: true }); assert.equal(L.state, 'opening'); last().hear('>{"h":"another"}'); tick(9000); assert.equal(L.state, 'linked');
  L.dispose(); clean(); console.log('ok    a seat stays ours when the other browser leaves before saying hello');
}
{
  const L = new Link('ABC234'); last().open(); last().hear({ k: 'full', ahead: 0, names: ['Anna', 'Bob'], racing: true });
  tick(60_000); assert.equal(L.state, 'full'); last().end(4008); assert.ok(L.away); const a = last(); tick(60_000); assert.equal(last(), a);
  L.back(); assert.notEqual(last(), a); page.dispatchEvent(new Event('pagehide')); clean();
  console.log('ok    queue, away, back and pagehide');
}
{
  const S = new Seek(), rooms = []; S.onroom = code => rooms.push(code);
  const match = room => { S.start('Anna'); last().open(); last().hear({ k: 'found', name: 'Bob' }); S.yes(); last().hear({ k: 'go', room }); };
  match('ABC234'); tick(500); S.stop(); match('DEF567'); tick(MEET - 1); assert.deepEqual(rooms, []); tick(1); assert.deepEqual(rooms, ['DEF567']); S.stop();
  S.start('Anna'); last().end(); page.dispatchEvent(new Event('pagehide')); clean(); assert.equal(S.view.state, 'off');
  S.dispose(); assert.equal(getEventListeners(page, 'pagehide').length, 0);
  console.log('ok    an old invitation cannot take a new search to its room early');
}
mock.timers.reset();
