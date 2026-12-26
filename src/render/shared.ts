/** WGSL text that every shader of the world starts with: uniforms, soft light, sky and fog, materials, sun. */
import frame from './wgsl/frame.wgsl?raw';
import ends from './wgsl/ends.wgsl?raw';
import ambient from './wgsl/ambient.wgsl?raw';
import brdf from './wgsl/brdf.wgsl?raw';
import surface from './wgsl/surface.wgsl?raw';
import sun from './wgsl/sun.wgsl?raw';
import light from './wgsl/light.wgsl?raw';
import around from './wgsl/around.wgsl?raw';
import beside from './wgsl/outside_light.wgsl?raw';
import { WIDE, onWidthChange } from '../world/wide';
import { besideTwo, sunTwo } from './two';

/** On the page of an online race the shaders know two cars (two.ts). */
export let SHARED: string, SHARED_GROUND: string;
onWidthChange(() => {
  SHARED = [frame, ends, ambient, brdf, surface, WIDE ? sunTwo(sun) : sun, light, WIDE ? besideTwo(beside) : beside].join('\n');
  // Road, ditch water and props use group 1.
  SHARED_GROUND = SHARED + '\n' + around;
});
