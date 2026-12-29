/** The rows of the settings for online voice chat, and microphone device list. */
import type { Device } from '../audio/radio';
import { TALK_KEYS } from '../net/voice';
import type { Row } from './settings';

const microphones: [value: string, label: string][] = [['', '系统默认麦克风']];

export function setMicrophones(all: readonly Device[], chosen: string) {
  microphones.splice(1, microphones.length, ...all.map((d): [string, string] => [d.id, d.name]));
  if (chosen && !all.some(d => d.id === chosen)) microphones.push([chosen, all.length ? '设备未连接' : '已保存设备']);
}

export const VOICE_ROWS: Row[] = [
  { kind: 'choice', key: 'talk', label: '语音模式', group: '联机语音', options: [['on', '自由麦（常开）'], ['hold', '按键说话']], help: '在线双人对战时，双方均开启语音即可实时通话。', valid: v => v === 'on' || v === 'hold' },
  { kind: 'choice', key: 'talkKey', label: '按键说话快捷键', options: TALK_KEYS.map(([code, name]): [string, string] => [code, name]), help: '使用手柄时，按下右摇杆（RS）即可按键发言。', valid: v => TALK_KEYS.some(k => k[0] === v) },
  { kind: 'choice', key: 'microphone', label: '输入麦克风', options: microphones, help: '授权浏览器麦克风权限后可在此切换语音输入设备。', valid: v => typeof v === 'string' && v.length < 200 },
  { kind: 'scale', key: 'voiceVolume', label: '对手语音音量', min: 0, max: 2, step: .1, text: v => (v < .005 ? '静音' : Math.round(v * 100) + ' %'), help: '调节联机对手通话音量；对方说话时引擎声会自动闪避降低。', valid: v => typeof v === 'number' && v >= 0 && v <= 2 },
];
