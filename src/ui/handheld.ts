/** Standalone link-sharing fallback page (de-branded & localized to APEX RALLY 极速版). */
import './typeface.css';
import './handheld.css';
import { BRAND } from './author';
import { cleanCode } from '../net/code';
import { h } from './dom';
import { sign } from './sign';

const title = h('div', 'title', sign(650, 108, 42), h('span', '', BRAND.title), h('span', '', BRAND.sub));
const room = cleanCode(new URLSearchParams(location.search).get('race')), address = location.origin + location.pathname + (room && '?race=' + room);
const act = (tag: 'a' | 'button', first: boolean, ...words: (Node | string)[]) => h(tag, first ? 'follow' : 'share', ...(first ? [sign(560, 96), h('span', '', ...words)] : words));
const told = h('b', '', 'share' in navigator ? '分享或发送链接' : '复制游戏链接');
const share = act('button', true, told) as HTMLButtonElement; share.type = 'button'; let back = 0;
const say = (t: string) => { const old = told.textContent; clearTimeout(back); told.textContent = t; back = window.setTimeout(() => { told.textContent = old; back = 0; }, 2000); };
const copy = () => {
  const ok = () => say('链接已复制');
  const byHand = () => {
    const f = h('input'); f.value = address; f.readOnly = true; share.after(f); f.focus(); f.select();
    let done = false; try { done = document.execCommand('copy'); } catch { /* ignore */ }
    if (done) { f.remove(); ok(); }
  };
  if (navigator.clipboard) navigator.clipboard.writeText(address).then(ok, byHand); else byHand();
};
share.addEventListener('click', () => {
  if (back) return;
  if ('share' in navigator) navigator.share({ title: document.title, url: address }).catch(e => { if (e?.name !== 'AbortError') copy(); });
  else copy();
});
document.getElementById('view')?.remove(); document.documentElement.classList.add('handheld');
document.body.append(h('main', '', title, h('div', 'words',
  ...(room
    ? [h('h1', '', '你收到了联机竞速邀请'), h('p', '', '请在支持 WebGPU 的浏览器中打开此链接即可直接加入房间对决。'), share]
    : [h('h1', '', BRAND.full), h('p', '', '请在支持 WebGPU 的现代浏览器（如 Chrome 121+、Edge 或 iOS 26+ Safari）中打开畅玩。'), share]))));
document.fonts.ready.then(() => { (window as any).__ready = true; });
