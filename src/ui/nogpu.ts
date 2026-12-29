/** For browsers without WebGPU: lightweight diagnostic interface without importing WebGPU globals. */
import { UI, loadSettings } from './index';

const none = () => {}, why = '当前浏览器暂不支持 WebGPU。';
new UI(document.body, loadSettings(), { start: none, restart: none, resume: none, menu: none, replay: none, settings: none, fullscreen: none }, { test: true }).unsupported(why);
(window as any).__fail = why;
