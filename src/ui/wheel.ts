import { h } from './dom';
import { channels, isWheel, wheelProfile, readWheel, saveWheel, travel, valid, type Profile } from '../game/wheel';

const steps = [
  '请将方向盘回正，依次踩下并松开各个踏板，然后点击捕获中立位。',
  '请将方向盘向左打满并保持。',
  '请将方向盘向右打满并保持。',
  '请将方向盘回正，将油门踏板踩到底并保持。',
  '松开油门，将刹车踏板踩到底并保持。',
  '松开所有踏板，按住升挡拨片不放。',
  '松开其他按键，按住降挡拨片不放。',
  '按住一个用于手刹的按键不放。',
  '按住一个用于联机按键说话的按键不放。',
  '观察下方信号条确认行程正常，随后回正方向盘并松开所有踏板。',
];
const buttons = ['up', 'down', 'hand', 'talk'] as const;

export function wheelPage(close: () => void) {
  const device = h('select'), message = h('p', 'wheel-message'), prompt = h('h2'), count = h('small');
  device.setAttribute('aria-label', '方向盘设备');
  const next = h('button', 'wheel-next'), skip = h('button', '', '跳过此项'), restart = h('button', '', '重新校准');
  const forget = h('button', '', '清除配置'), back = h('button', '', '返回');
  const rows = h('div', 'wheel-bars'), actions = h('div', 'wheel-actions', next, skip, restart, forget);
  const bars = ['转向轴', '油门行程', '刹车行程'].map(label => {
    const line = h('i'), text = h('b');
    rows.append(h('div', '', label, h('span', '', line), text));
    return (x: number, center = false) => {
      const pct = Math.round(100 * x);
      line.style.width = Math.abs(pct) / (center ? 2 : 1) + '%';
      line.style.left = (center ? 50 + Math.min(0, pct / 2) : 0) + '%';
      text.textContent = pct + '%';
    };
  });
  const keys = h('p', 'wheel-keys');
  const el = h('section', 'page plate wheel-setup', h('div', 'body',
    h('header', '', h('h1', '', '外设方向盘校准'), back), device, count, prompt, rows, keys, message, actions,
    h('small', '', '如需使用换挡拨片，请在「画面与设置」中将变速箱切换为「手动挡」。发车前请确保方向盘回正且踏板已松开。')));
  message.setAttribute('role', 'status');
  let step = 0, rest: number[] = [], draft: Partial<Profile> = {}, list = '';
  const pads = () => Array.from(navigator.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g?.connected);
  const selected = () => pads().find(g => g.index === Number(device.value));
  function start() {
    const g = selected(), profile = wheelProfile();
    draft = g ? { id: g.id, axes: g.axes.length, buttons: g.buttons.length } : {};
    show(g && profile && g.id === profile.id && g.axes.length === profile.axes && g.buttons.length === profile.buttons ? -1 : 0);
  }
  function show(i: number) {
    step = i;
    count.textContent = i < 0 ? '已完成校准' : `步骤 ${i + 1} / ${steps.length}`;
    prompt.textContent = i < 0 ? '请转动方向盘、踩踏板并测试按键响应。' : steps[i];
    next.textContent = i < 0 ? '重新校准' : i === 9 ? '保存配置' : '捕获信号';
    skip.hidden = i < 5 || i > 8; restart.hidden = i <= 0; forget.hidden = !wheelProfile();
    message.textContent = device.value ? '请保持对应动作不放，同时点击「捕获信号」或按回车键。' : '请连接方向盘并按任意键唤醒设备（浏览器需将其识别为控制器）。';
    if (i === 9 || i < 0) message.textContent = '转动方向盘或踩下踏板，检查下方百分比行程是否准确。';
  }
  function capture() {
    const g = selected();
    if (!g || g.id !== draft.id || g.axes.length !== draft.axes || g.buttons.length !== draft.buttons) return start();
    const now = channels(g), error = (text: string) => { message.textContent = text; };
    if (step < 0) return show(0);
    if (step === 0) rest = now;
    else if (step <= 4) {
      const t = travel(rest, now, step <= 2 ? g.axes.length : now.length);
      if (!t) return error('未检测到明显行程变化，请将轴打到底并保持后再试。');
      if (step === 1) draft.left = t;
      if (step === 2) {
        if (t.channel !== draft.left!.channel || (t.end - t.rest) * (draft.left!.end - t.rest) >= 0) return error('请使用同一转向轴向相反方向打满。');
        draft.right = t;
      }
      if (step >= 3 && t.channel === draft.left!.channel) return error('捕获踏板前请先将方向盘保持在居中位置。');
      if (step === 3) draft.gas = t;
      if (step === 4) {
        draft.brake = t;
        if (!valid(draft as Profile)) return error('请松开油门，仅踩下刹车踏板。');
      }
    } else if (step < 9) {
      const pressed = g.buttons.flatMap((b, i) => b.pressed ? [i] : []);
      if (pressed.length !== 1) return error('请仅按住一个按键，或点击「跳过此项」。');
      const candidate = { ...draft, [buttons[step - 5]]: pressed[0] };
      if (!valid(candidate as Profile)) return error('该按键已被占用，请换一个按键或跳过。');
      draft = candidate;
    } else {
      const p = draft as Profile;
      if (!valid(p)) return error('校准步骤不完整，请点击「重新校准」。');
      const r = readWheel(p, g);
      if (r.gas || r.brake || r.up || r.down || r.hand || r.talk || Math.abs(r.steer) > .12) return error('保存前请将方向盘回正并松开所有踏板与按键。');
      const saved = saveWheel(p);
      start(); message.textContent = saved ? '方向盘校准配置已保存在本机。' : '浏览器存储不可用，配置仅在本次访问期间生效。';
      return;
    }
    show(step + 1);
  }
  function update() {
    const all = pads(), signature = JSON.stringify(all.map(g => [g.index, g.id, g.axes.length, g.buttons.length]));
    if (signature !== list) {
      list = signature;
      const preferred = all.find(g => wheelProfile()?.id === g.id) ?? all.find(isWheel) ?? all[0];
      device.replaceChildren(...all.map(g => new Option(g.id, String(g.index))));
      if (preferred) device.value = String(preferred.index);
      else device.append(new Option('等待连接方向盘外设…', ''));
      next.disabled = device.disabled = !preferred;
      start();
    }
    const g = all.find(g => g.index === Number(device.value)), p = step < 0 ? wheelProfile() : draft as Profile;
    const r = g && p && valid(p) ? readWheel(p, g) : null;
    bars[0](r?.steer ?? 0, true); bars[1](r?.gas ?? 0); bars[2](r?.brake ?? 0);
    keys.textContent = r ? [r.up && '升挡拨片', r.down && '降挡拨片', r.hand && '手刹', r.talk && '语音通话'].filter(Boolean).join('   ·   ') :
      g ? channels(g).slice(0, g.axes.length).map((x, i) => '轴' + (i + 1) + '  ' + x.toFixed(2)).join('    ') : '';
  }
  device.onchange = start; back.onclick = close; next.onclick = capture;
  skip.onclick = () => show(step + 1);
  restart.onclick = () => { start(); show(0); };
  forget.onclick = () => { const saved = saveWheel(null); start(); if (!saved) message.textContent = '浏览器存储不可用，已在当前会话中清除。'; };
  return { name: 'wheel', el, open() { update(); next.focus(); }, update, nav() { return true; } };
}
