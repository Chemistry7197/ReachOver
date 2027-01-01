// Bild-Einstellungen. Dieselbe Bedienung beim Weitergeben und beim Gast, beide Seiten bleiben gleich.
import { AUTO } from './pilot.js';
export const PRESETS = {
  auto: { name: 'Automatisch', note: 'bestes Bild, das gerade flüssig geht', set: { ...AUTO } },
  flow: { name: 'Flüssig', note: 'bis 120 FPS, dafür kleineres Bild', set: { ...AUTO, prefer: 'flow' } },
  sharp: { name: 'Scharf', note: 'großes Bild, notfalls weniger FPS', set: { ...AUTO, prefer: 'sharp' } },
  save: { name: 'Sparsam', note: 'wenig Daten, gut fürs Handynetz', set: { ...AUTO, rate: 2.5e6, fps: 60 } },
};
const RATES = [0, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];
const OK = { height: [0, 540, 720, 900, 1080, 1440], fps: [0, 30, 60, 120], codec: ['', 'h264', 'vp8'], prefer: ['mix', 'flow', 'sharp'] };
// Nimmt nur erlaubte Werte an, egal woher sie kommen
export function cleanSet(x) {
  const o = { ...AUTO }; if (!x || typeof x !== 'object') return o;
  for (const k in OK) if (OK[k].includes(x[k])) o[k] = x[k];
  const r = +x.rate; if (r > 0) o.rate = Math.round(Math.min(50e6, Math.max(0.5e6, r))); return o;
}
const same = (a, b) => Object.keys(AUTO).every((k) => a[k] === b[k]);
const mbit = (r) => (r ? String(r / 1e6).replace('.', ',') + ' Mbit/s' : 'Automatisch');

export function drawPanel(box, { change }) {
  let set = { ...AUTO }; const el = (t, o = {}, ...c) => { const e = Object.assign(document.createElement(t), o); e.append(...c); return e; };
  const row = el('div', { className: 'presets' }), now = el('p', { className: 'dim note' });
  const push = (o) => { set = cleanSet({ ...set, ...o }); show(); change(set); };
  const btn = {}; for (const k in PRESETS) { btn[k] = el('button', { type: 'button', textContent: PRESETS[k].name, title: PRESETS[k].note, onclick: () => push(PRESETS[k].set) }); btn[k].dataset.set = k; row.append(btn[k]); }
  const pick = (k, name, opts) => { const s = el('select'); s.dataset.set = k; for (const [v, t] of opts) s.add(new Option(t, v)); s.onchange = () => push({ [k]: typeof AUTO[k] === 'number' ? +s.value : s.value }); return [s, el('label', {}, name, s)]; };
  const [h, hl] = pick('height', 'Auflösung', [[0, 'Automatisch'], [1440, '1440p'], [1080, '1080p'], [900, '900p'], [720, '720p'], [540, '540p']]);
  const [f, fl] = pick('fps', 'Bilder pro Sekunde', [[0, 'Automatisch'], [120, '120 FPS'], [60, '60 FPS'], [30, '30 FPS']]);
  const [c, cl] = pick('codec', 'Umgewandelt von', [['', 'Automatisch'], ['h264', 'Grafikkarte'], ['vp8', 'Prozessor']]);
  const val = el('output'), r = el('input', { type: 'range', min: 0, max: RATES.length - 1, step: 1 }); r.dataset.set = 'rate';
  r.oninput = () => { val.textContent = mbit(RATES[r.value] * 1e6); }; r.onchange = () => push({ rate: RATES[r.value] * 1e6 });
  box.append(row, now, el('details', {}, el('summary', { textContent: 'Selbst einstellen' }), el('div', { className: 'fine' }, el('label', { className: 'wide' }, el('span', { className: 'line' }, 'Bitrate', val), r), hl, fl, cl)));
  function show() {
    const k = Object.keys(PRESETS).find((x) => same(PRESETS[x].set, set)); for (const x in btn) btn[x].setAttribute('aria-pressed', String(x === k));
    now.textContent = k ? PRESETS[k].name + ': ' + PRESETS[k].note + '.' : 'Eigene Einstellung: ' + [set.height && set.height + 'p', set.fps && set.fps + ' FPS', set.rate && mbit(set.rate), { h264: 'Grafikkarte', vp8: 'Prozessor' }[set.codec]].filter(Boolean).join(', ') + '. Der Rest läuft automatisch.';
    h.value = set.height; f.value = set.fps; c.value = set.codec; let i = RATES.findIndex((x) => x * 1e6 >= set.rate); r.value = i < 0 ? RATES.length - 1 : i; val.textContent = mbit(set.rate);
  }
  show();
  return { show: (s) => { set = cleanSet(s); show(); }, get: () => set };
}
