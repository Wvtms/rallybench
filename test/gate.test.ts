/** Sharing immutable material textures across two scenes.  node test/gate.test.ts */
// @ts-nocheck – Node stand-ins for the WebGPU device and its queue
import assert from 'node:assert/strict';
import { inTurn, pixels } from '../src/app/gate.ts';

const queue = { onSubmittedWorkDone: async () => {} }, pool = new Map();
const a = new Uint8Array(10), b = new Uint8Array(10), again = a.slice(), changed = a.slice();
const ids = new WeakMap([[a, 'a?h=1'], [b, 'b?h=1']]), nextIds = new WeakMap([[again, 'a?h=1'], [changed, 'a?h=2'], [b, 'b?h=1']]);
let uploads = 0;
function scene() {
  return {
    fail: false,
    async image() {
      if (this.fail) throw Error('bad picture');
      return { id: ++uploads, destroy() { this.gone = true; } };
    },
    async array(files, o) { return { id: ++uploads, destroy() { this.gone = true; } }; },
  };
}
const solo = scene(), race = scene(), original = [solo.image, solo.array], one = [], two = [];
const leave = inTurn(solo, queue, n => one.push(n), pool, ids), leaveRace = inTurn(race, queue, n => two.push(n), pool, nextIds);
const color = { kind: 'color' }, first = solo.image(a, color), second = race.image(again, { ...color, mips: true, compress: true, layers: 1, label: 'other car' });
assert.equal(first, second);
const texture = await first;
assert.equal(uploads, 1); assert.deepEqual(one, [pixels(a)]); assert.deepEqual(two, one);
assert.equal(await race.image(again, color), texture);
assert.notEqual(await race.image(changed, color), texture);
for (const o of [{ kind: 'normal' }, { kind: 'gray' }, { kind: 'data' }, { ...color, compress: false }, { ...color, mips: false }, { ...color, layers: 2 }]) {
  assert.notEqual(await race.image(again, o), texture);
}
const layers = await solo.array([a, b], color);
assert.equal(await race.array([again, b], color), layers);
assert.notEqual(await race.array([b, again], color), layers);
assert.notEqual(await race.array([again], color), texture);

// Never suppress a side effect or identify an unversioned file by its contents or label.
const before = pool.size;
for (const option of [{ also() {} }, { change() {} }]) {
  const o = { ...color, ...option };
  assert.notEqual(await solo.image(a, o), await solo.image(a, o));
  assert.notEqual(await solo.array([a, b], o), await solo.array([a, b], o));
}
assert.notEqual(await solo.image(again, color), await solo.image(again, color));
assert.notEqual(await race.array([a, b], color), await race.array([a, b], color));
const otherDevice = scene();
inTurn(otherDevice, { ...queue }, undefined, pool, ids);
assert.notEqual(await otherDevice.image(a, color), texture);
assert.equal(pool.size, before);

texture.destroy(); assert.ok(texture.gone);
const replacement = await race.image(again, color);
assert.notEqual(replacement, texture);
texture.destroy(); assert.equal(await solo.image(a, color), replacement);
solo.fail = true;
await assert.rejects(solo.image(b, color), /bad picture/);
assert.equal(pool.size, before);
solo.fail = false; assert.equal(await solo.image(b, color), await race.image(b, color));

const count = one.length, stillWorking = solo.image(b, { kind: 'gray' });
leave(); leave(); leaveRace(); await stillWorking;
assert.equal(one.length, count);
assert.equal(solo.image, original[0]); assert.equal(solo.array, original[1]);
assert.notEqual(await solo.image(a, color), replacement);
console.log('ok   texture identity, layer order, device isolation, errors, release and detach');
