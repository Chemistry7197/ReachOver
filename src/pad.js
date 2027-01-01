// Touch-Tasten fürs Handy. Jede Spielart hat ihre eigene Belegung (Standard-Tasten der Spiele am PC).
// Taste: [Aufschrift, Aktion, Seite, Abstand zur Seite, Abstand unten, Form]. Negativer Abstand unten = Abstand von oben.
// Aktion: Tastencode, b0/b2 = Maustaste links/rechts, wheel = Mausrad, A+B = beide Tasten.
export const LAYOUTS = {
  race: { name: 'Rennen', steer: true, buttons: [
    ['Gas', 'KeyW', 'r', 22, 24, 'gas'], ['Bremse', 'KeyS', 'r', 132, 24, 'brake'], ['Hand-\nbremse', 'Space', 'r', 148, 146, 'big'],
    ['Hoch', 'KeyE', 'r', 24, 190, 'pill'], ['Runter', 'KeyQ', 'r', 24, 240, 'pill'], ['Zurück-\nspulen', 'KeyR', 'l', 24, 150, 'big'], ['Blick\nhinten', 'ArrowDown', 'l', 118, 150],
    ['Kamera', 'Tab', 'l', 20, -12, 'pill'], ['Hupe', 'KeyH', 'l', 100, -12, 'pill'], ['OK', 'Enter', 'l', 180, -12, 'pill'], ['Pause', 'Escape', 'l', 260, -12, 'pill'],
  ] },
  shooter: { name: 'Shooter', stick: 'wasd', look: true, buttons: [
    ['Feuer', 'b0', 'r', 30, 110, 'big'], ['Zielen', 'b2', 'r', 124, 128], ['Sprung', 'Space', 'r', 40, 34], ['Ducken', 'ControlLeft', 'r', 112, 50], ['Nach-\nladen', 'KeyR', 'r', 184, 60],
    ['F', 'KeyF', 'r', 190, 136], ['E', 'KeyE', 'r', 124, 204], ['Q', 'KeyQ', 'r', 50, 208], ['Waffe', 'wheel', 'r', 192, 210], ['Rennen', 'ShiftLeft', 'l', 176, 40], ['Tab', 'Tab', 'l', 30, 176], ['Esc', 'Escape', 'l', 100, 186],
  ] },
  walk: { name: 'Abenteuer', stick: 'wasd', look: true, buttons: [
    ['Schlagen', 'b0', 'r', 30, 110, 'big'], ['Benutzen', 'b2', 'r', 124, 128], ['Sprung', 'Space', 'r', 40, 34], ['Ducken', 'ControlLeft', 'r', 112, 50], ['F', 'KeyF', 'r', 184, 60],
    ['E', 'KeyE', 'r', 190, 136], ['R', 'KeyR', 'r', 124, 204], ['Q', 'KeyQ', 'r', 50, 208], ['Auswahl', 'wheel', 'r', 192, 210], ['Rennen', 'ShiftLeft', 'l', 176, 40], ['Karte', 'KeyM', 'l', 30, 176], ['Esc', 'Escape', 'l', 100, 186], ['Tab', 'Tab', 'l', 170, 130],
  ] },
  jump: { name: 'Jump and Run', stick: 'arrows', buttons: [
    ['Sprung', 'Space', 'r', 30, 40, 'big'], ['X', 'KeyX', 'r', 124, 30, 'big'], ['C', 'KeyC', 'r', 56, 134, 'big'], ['Z', 'KeyZ+KeyY', 'r', 150, 124, 'big'], ['V', 'KeyV', 'r', 226, 60], ['Shift', 'ShiftLeft', 'r', 240, 130],
    ['OK', 'Enter', 'l', 20, -12, 'pill'], ['Esc', 'Escape', 'l', 100, -12, 'pill'],
  ] },
};
const MOVE = { wasd: ['KeyW', 'KeyS', 'KeyA', 'KeyD'], arrows: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] };

// Lenken mit Gefühl: Die Tastatur kennt nur "ganz" oder "gar nicht". Kleine Ausschläge werden deshalb schnell getippt.
export class Steer {
  constructor(key) { this.key = key; this.x = 0; this.sum = 0; }
  set(x) { this.x = Math.max(-1, Math.min(1, x)); if (!this.timer && this.x) this.timer = setInterval(() => this.tick(), 40); if (Math.abs(this.x) < 0.08) this.stop(); }
  tick() {
    const a = Math.abs(this.x), power = a > 0.8 ? 1 : (a - 0.08) / 0.72; this.sum += power; const on = this.sum >= 1; if (on) this.sum -= 1;
    this.key('KeyA', on && this.x < 0); this.key('KeyD', on && this.x > 0);
  }
  stop() { clearInterval(this.timer); this.timer = 0; this.sum = 0.5; this.x = 0; this.key('KeyA', false); this.key('KeyD', false); }
}

export function drawPad(root, io) {
  let tilt = null, editing = false, layout = '', drag = null;
  // Tasten verschieben: im Bearbeiten-Modus lässt sich jede Taste mit dem Finger ziehen
  const spots = () => io.load() || {};
  root.addEventListener('pointerdown', (v) => {
    if (!editing) return; v.stopPropagation(); v.preventDefault(); if (drag) return;
    const e = [...root.children].find((c) => c !== root && c.contains(v.target)); if (!e) return;
    const [dx, dy] = (spots()[layout]?.[e.dataset.n] || [0, 0]); drag = { e, id: v.pointerId, x: v.clientX - dx, y: v.clientY - dy }; root.setPointerCapture(v.pointerId);
  }, true);
  root.addEventListener('pointermove', (v) => {
    if (!editing) return; v.stopPropagation(); if (drag?.id !== v.pointerId) return;
    const old = drag.e.style.translate; drag.at = [Math.round(v.clientX - drag.x), Math.round(v.clientY - drag.y)]; drag.e.style.translate = drag.at.map((n) => n + 'px').join(' ');
    const r = drag.e.getBoundingClientRect(); if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) { drag.e.style.translate = old; drag.at = drag.ok; } else drag.ok = drag.at;
  }, true);
  const drop = (v) => { if (!editing) return; v.stopPropagation(); if (drag?.id !== v.pointerId) return; if (drag.ok) { const all = spots(); (all[layout] ||= {})[drag.e.dataset.n] = drag.ok; io.save(all); } drag = null; };
  root.addEventListener('pointerup', drop, true); root.addEventListener('pointercancel', drop, true);
  root.addEventListener('click', (v) => { if (editing) { v.stopPropagation(); v.preventDefault(); } }, true);
  const steer = new Steer(io.key);
  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.innerText = text; return e; };
  const hold = (e, down, move, up) => {
    e.onpointerdown = (v) => { v.preventDefault(); v.stopPropagation(); e.setPointerCapture(v.pointerId); io.awake(); io.buzz(); down(v); };
    e.onpointermove = (v) => { if (e.hasPointerCapture(v.pointerId)) move?.(v); };
    e.onpointerup = e.onpointercancel = (v) => { v.stopPropagation(); up(v); };
  };
  const place = (e, side, x, y) => { e.style[side === 'l' ? 'left' : 'right'] = `calc(${x}px + env(safe-area-inset-${side === 'l' ? 'left' : 'right'}))`; if (y < 0) e.style.top = `calc(${-y}px + env(safe-area-inset-top))`; else e.style.bottom = y + 'px'; e.dataset.n = root.children.length; const p = spots()[layout]?.[e.dataset.n]; if (p) e.style.translate = p.map((n) => n + 'px').join(' '); root.append(e); };

  function act(code, d) { for (const c of code.split('+')) { if (c === 'wheel') { if (d) io.wheel(120); } else if (/^b\d$/.test(c)) io.btn(+c[1], d); else io.key(c, d); } }
  function button([text, code, side, x, y, form], look) {
    const b = el('button', 'tb ' + (form || ''), text); b.tabIndex = -1; let px, py;
    hold(b, (v) => { px = v.clientX; py = v.clientY; b.classList.add('on'); act(code, true); },
      look ? (v) => { io.move((v.clientX - px) * io.speed(), (v.clientY - py) * io.speed()); px = v.clientX; py = v.clientY; } : null, // beim Schießen weiter zielen
      () => { b.classList.remove('on'); act(code, false); });
    place(b, side, x, y);
  }
  function stick(kind) {
    const s = el('div', 'stick'), k = el('i', ''), [up, down, left, right] = MOVE[kind]; s.append(k);
    const go = (x, y) => { const t = 0.35; io.key(up, y < -t); io.key(down, y > t); io.key(left, x < -t); io.key(right, x > t); };
    const at = (v) => { const r = s.getBoundingClientRect(); let x = (v.clientX - r.left - r.width / 2) / (r.width / 2), y = (v.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } k.style.transform = `translate(${x * 38}px,${y * 38}px)`; go(x, y); };
    hold(s, at, at, () => { k.style.transform = ''; go(0, 0); }); place(s, 'l', 24, 24);
  }
  function wheel() {
    const s = el('div', 'wheel'), k = el('i', '', '◎'); s.append(k); let x0 = 0;
    const show = (x) => { k.style.transform = `translateX(${x * (s.clientWidth / 2 - 48)}px) rotate(${x * 90}deg)`; };
    const at = (v) => { const x = Math.max(-1, Math.min(1, (v.clientX - x0) / (s.clientWidth * 0.36))); show(x); steer.set(x); };
    // Mitte ist dort, wo der Daumen aufsetzt, damit man nicht hinschauen muss
    hold(s, (v) => { const r = s.getBoundingClientRect(); const off = v.clientX - r.left - r.width / 2; x0 = Math.abs(off) < r.width * 0.2 ? v.clientX : r.left + r.width / 2; at(v); }, at, () => { show(0); steer.stop(); });
    place(s, 'l', 20, 24);
    if (!('DeviceOrientationEvent' in window)) return;
    const t = el('button', 'tb pill', 'Kippen'); t.tabIndex = -1;
    const on = (v) => { // Handy quer halten und wie ein Lenkrad drehen
      if (v.beta === null) return; const a = screen.orientation?.angle ?? window.orientation ?? 90; const raw = a === 90 ? v.beta : a === 270 || a === -90 ? -v.beta : v.gamma; const x = raw / 28; show(Math.max(-1, Math.min(1, x))); steer.set(x);
    };
    t.onclick = async () => {
      if (tilt) { removeEventListener('deviceorientation', tilt); tilt = null; steer.stop(); show(0); t.classList.remove('on'); return; }
      try { if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') return; } catch { return; }
      tilt = on; addEventListener('deviceorientation', on); t.classList.add('on');
    };
    place(t, 'l', 340, -12);
  }
  function lookArea() {
    let id = null, x, y; const mine = (v) => v.pointerId === id;
    root.onpointerdown = (v) => { if (v.target !== root || id !== null) return; io.awake(); id = v.pointerId; x = v.clientX; y = v.clientY; root.setPointerCapture(id); };
    root.onpointermove = (v) => { if (!mine(v)) return; io.move((v.clientX - x) * io.speed(), (v.clientY - y) * io.speed()); x = v.clientX; y = v.clientY; };
    root.onpointerup = root.onpointercancel = (v) => { if (mine(v)) id = null; };
  }
  function reset() { if (tilt) { removeEventListener('deviceorientation', tilt); tilt = null; } steer.stop(); for (const b of root.querySelectorAll('.on')) b.classList.remove('on'); }
  function show(name) {
    reset(); layout = name; root.replaceChildren(); root.onpointerdown = root.onpointermove = root.onpointerup = root.onpointercancel = null;
    const l = LAYOUTS[name]; if (l.steer) wheel(); if (l.stick) stick(l.stick); if (l.look) lookArea(); for (const b of l.buttons) button(b, l.look);
  }
  return { show, reset, edit(on) { reset(); editing = on; root.classList.toggle('edit', on); }, restore() { const all = spots(); delete all[layout]; io.save(all); show(layout); } };
}
