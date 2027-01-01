// Controller am Handy oder PC des Gastes (Bluetooth oder Kabel). Wird in Tastatur und Maus übersetzt,
// deshalb braucht der PC mit dem Spiel weder Treiber noch Admin-Rechte.
import { Steer } from './pad.js';
const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const ARROWS = { UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight' };
export const MAPS = {
  race: { RT: 'KeyW', LT: 'KeyS', A: 'Space', B: 'KeyE', X: 'Enter', Y: 'KeyR', LB: 'KeyQ', RB: 'Tab', VIEW: 'KeyM', MENU: 'Escape', L3: 'KeyH', R3: 'KeyH', ...ARROWS },
  shooter: { RT: 'b0', LT: 'b2', A: 'Space', B: 'ControlLeft', X: 'KeyR', Y: 'wheel', LB: 'KeyQ', RB: 'KeyE', L3: 'ShiftLeft', R3: 'KeyV', VIEW: 'Tab', MENU: 'Escape', UP: 'KeyF', DOWN: 'KeyG', LEFT: 'Digit1', RIGHT: 'Digit2' },
  walk: { RT: 'b0', LT: 'b2', A: 'Space', B: 'ControlLeft', X: 'KeyE', Y: 'KeyF', LB: 'KeyQ', RB: 'wheel', L3: 'ShiftLeft', R3: 'KeyR', VIEW: 'KeyM', MENU: 'Escape', UP: 'Tab', DOWN: 'KeyC', LEFT: 'Digit1', RIGHT: 'Digit2' },
  jump: { A: 'Space', B: 'ShiftLeft', X: 'KeyX', Y: 'KeyC', LB: 'KeyV', RB: 'KeyZ+KeyY', LT: 'KeyV', RT: 'KeyX', MENU: 'Escape', VIEW: 'Enter', ...ARROWS },
};
const dead = (v, d = 0.15) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

export class Gamepads {
  // io: key, btn, move, wheel, layout() = Spielart, active() = darf gesteuert werden, menu() = Zeiger-Modus, on(name) = Controller erkannt
  constructor(io) { this.io = io; this.down = new Map(); this.steer = new Steer(io.key); this.name = ''; }
  poll(now = performance.now()) {
    const pads = [...(navigator.getGamepads?.() || [])].filter((p) => p?.connected && p.buttons.length >= 10), p = pads[0], io = this.io;
    if (!!p !== !!this.name) { this.name = p?.id || ''; io.on(this.name); }
    const sec = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now;
    if (!p || !io.active()) { this.release(); return; }
    const kind = io.layout(), map = MAPS[kind] || MAPS.shooter; if (kind !== this.kind) { this.release(); this.kind = kind; }
    for (const [name, code] of Object.entries(map)) { const b = p.buttons[B[name]]; if (b) this.hold(name, code, b.value > (this.down.has(name) ? 0.2 : 0.35) || b.pressed && b.value === 0); }
    const [lx, ly, rx, ry] = [0, 1, 2, 3].map((i) => p.axes[i] || 0);
    if (kind === 'race') { const x = dead(lx, 0.1); if (x || this.steer.x) this.steer.set(x); } else {
      const k = kind === 'jump' ? ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] : ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
      // Steuerkreuz und Stick dürfen sich bei Jump and Run nicht gegenseitig loslassen
      if (kind !== 'jump' || Math.hypot(lx, ly) > 0.3 || this.stickOn) { this.stickOn = Math.hypot(lx, ly) > 0.3; this.hold('sU', k[0], ly < -0.45); this.hold('sD', k[1], ly > 0.45); this.hold('sL', k[2], lx < -0.45); this.hold('sR', k[3], lx > 0.45); }
    }
    // Rechter Stick = Maus. Kleine Ausschläge fein, große schnell
    const x = dead(rx), y = dead(ry); if (x || y) { const v = 1500 * io.speed() * sec, c = (t) => Math.sign(t) * Math.abs(t) ** 1.7; io.move(c(x) * v, c(y) * v * 0.75); }
  }
  hold(name, code, on) {
    if (on === this.down.has(name)) return;
    if (on) this.down.set(name, code); else this.down.delete(name);
    for (const c of code.split('+')) {
      if (!on && [...this.down.values()].some((o) => o.split('+').includes(c))) continue; // andere Taste hält sie noch
      if (c === 'wheel') { if (on) this.io.wheel(120); } else if (/^b\d$/.test(c)) this.io.btn(+c[1], on); else this.io.key(c, on);
    }
  }
  release() { for (const [n, c] of [...this.down]) this.hold(n, c, false); if (this.steer.x) this.steer.stop(); this.stickOn = false; }
  start() { clearInterval(this.timer); this.timer = setInterval(() => this.poll(), 8); }
  stop() { clearInterval(this.timer); this.release(); }
}
