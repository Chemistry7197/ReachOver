'use strict';
// Maus und Tastatur unter Windows über SendInput. Braucht keine Admin-Rechte.

const SCAN = {
  Escape: 0x01, Digit1: 0x02, Digit2: 0x03, Digit3: 0x04, Digit4: 0x05, Digit5: 0x06, Digit6: 0x07, Digit7: 0x08,
  Digit8: 0x09, Digit9: 0x0a, Digit0: 0x0b, Minus: 0x0c, Equal: 0x0d, Backspace: 0x0e, Tab: 0x0f,
  KeyQ: 0x10, KeyW: 0x11, KeyE: 0x12, KeyR: 0x13, KeyT: 0x14, KeyY: 0x15, KeyU: 0x16, KeyI: 0x17, KeyO: 0x18, KeyP: 0x19,
  BracketLeft: 0x1a, BracketRight: 0x1b, Enter: 0x1c, ControlLeft: 0x1d,
  KeyA: 0x1e, KeyS: 0x1f, KeyD: 0x20, KeyF: 0x21, KeyG: 0x22, KeyH: 0x23, KeyJ: 0x24, KeyK: 0x25, KeyL: 0x26,
  Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, ShiftLeft: 0x2a, Backslash: 0x2b,
  KeyZ: 0x2c, KeyX: 0x2d, KeyC: 0x2e, KeyV: 0x2f, KeyB: 0x30, KeyN: 0x31, KeyM: 0x32, Comma: 0x33, Period: 0x34, Slash: 0x35,
  ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39, CapsLock: 0x3a,
  F1: 0x3b, F2: 0x3c, F3: 0x3d, F4: 0x3e, F5: 0x3f, F6: 0x40, F7: 0x41, F8: 0x42, F9: 0x43, F10: 0x44,
  Pause: 0x45, ScrollLock: 0x46, Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4a,
  Numpad4: 0x4b, Numpad5: 0x4c, Numpad6: 0x4d, NumpadAdd: 0x4e, Numpad1: 0x4f, Numpad2: 0x50, Numpad3: 0x51,
  Numpad0: 0x52, NumpadDecimal: 0x53, IntlBackslash: 0x56, F11: 0x57, F12: 0x58,
  // 0xE0.. = erweiterte Tasten
  NumpadEnter: 0xe01c, ControlRight: 0xe01d, NumpadDivide: 0xe035, PrintScreen: 0xe037, AltRight: 0xe038, NumLock: 0xe045,
  Home: 0xe047, ArrowUp: 0xe048, PageUp: 0xe049, ArrowLeft: 0xe04b, ArrowRight: 0xe04d, End: 0xe04f, ArrowDown: 0xe050,
  PageDown: 0xe051, Insert: 0xe052, Delete: 0xe053, MetaLeft: 0xe05b, MetaRight: 0xe05c, ContextMenu: 0xe05d,
};

const SIZE = 40; // sizeof(INPUT) auf 64 Bit
const M = { MOVE: 0x1, WHEEL: 0x800, HWHEEL: 0x1000, VIRTUALDESK: 0x4000, ABSOLUTE: 0x8000 };
const BTN = [[0x2, 0x4, 0], [0x20, 0x40, 0], [0x8, 0x10, 0], [0x80, 0x100, 1], [0x80, 0x100, 2]]; // links, mitte, rechts, zurück, vor

function mouse(dx, dy, data, flags) {
  const b = Buffer.alloc(SIZE);
  b.writeInt32LE(dx, 8); b.writeInt32LE(dy, 12); b.writeInt32LE(data, 16); b.writeUInt32LE(flags, 20);
  return b;
}
function key(code, down) {
  const s = SCAN[code], b = Buffer.alloc(SIZE);
  b.writeUInt32LE(1, 0); b.writeUInt16LE(s & 0xff, 10);
  b.writeUInt32LE(0x8 | (s > 0xff ? 0x1 : 0) | (down ? 0 : 0x2), 12);
  return b;
}
const enc = {
  key, mouse,
  move: (dx, dy) => mouse(dx, dy, 0, M.MOVE),
  button: (b, down) => mouse(0, 0, BTN[b][2], BTN[b][down ? 0 : 1]),
  wheel: (n, horizontal) => mouse(0, 0, n, horizontal ? M.HWHEEL : M.WHEEL),
  // px/py: echte Pixel; v: gesamter virtueller Bildschirm
  abs: (px, py, v) => mouse(Math.round((px - v.x) * 65535 / Math.max(1, v.w - 1)), Math.round((py - v.y) * 65535 / Math.max(1, v.h - 1)), 0, M.MOVE | M.ABSOLUTE | M.VIRTUALDESK),
};

function windowsBackend() {
  const koffi = require('koffi');
  const u = koffi.load('user32.dll'), d = koffi.load('dwmapi.dll');
  const SendInput = u.func('uint32_t __stdcall SendInput(uint32_t n, void *inputs, int size)');
  const Fg = u.func('intptr_t __stdcall GetForegroundWindow()');
  const IsWindow = u.func('int __stdcall IsWindow(intptr_t h)');
  const Metric = u.func('int __stdcall GetSystemMetrics(int i)');
  const WinRect = u.func('int __stdcall GetWindowRect(intptr_t h, void *r)');
  const SetFg = u.func('int __stdcall SetForegroundWindow(intptr_t h)');
  const Iconic = u.func('int __stdcall IsIconic(intptr_t h)');
  const Show = u.func('int __stdcall ShowWindow(intptr_t h, int c)');
  const CurPos = u.func('int __stdcall GetCursorPos(void *p)');
  const SetPos = u.func('int __stdcall SetCursorPos(int x, int y)');
  const AtPoint = u.func('intptr_t __stdcall WindowFromPoint(int64_t p)');
  const Root = u.func('intptr_t __stdcall GetAncestor(intptr_t h, uint32_t f)');
  const Clip = u.func('int __stdcall GetClipCursor(void *r)');
  const Dwm = d.func('int32_t __stdcall DwmGetWindowAttribute(intptr_t h, uint32_t a, void *r, uint32_t n)');
  return {
    send: (b) => SendInput(1, b, SIZE) === 1,
    foreground: () => Number(Fg()),
    exists: (h) => !!IsWindow(h),
    minimized: (h) => !!Iconic(h),
    // Windows lässt nur das Programm Fenster nach vorne holen, das zuletzt eine Eingabe gesendet hat.
    // Deshalb vorher eine unbelegte Taste (0xE8) antippen.
    focus(h) {
      if (Iconic(h)) Show(h, 9);
      for (const up of [0, 2]) { const b = Buffer.alloc(SIZE); b.writeUInt32LE(1, 0); b.writeUInt16LE(0xe8, 8); b.writeUInt32LE(up, 12); SendInput(1, b, SIZE); }
      return !!SetFg(h);
    },
    virtual: () => ({ x: Metric(76), y: Metric(77), w: Metric(78), h: Metric(79) }),
    // Liegt der Mauszeiger über diesem Fenster (oder hält das Spiel ihn selbst darin fest)?
    over(h) {
      const r = this.rect(h), c = Buffer.alloc(16), p = Buffer.alloc(8);
      if (!r) return false;
      if (Clip(c)) {
        const [x, y, x2, y2] = [0, 4, 8, 12].map((o) => c.readInt32LE(o)), v = this.virtual();
        if ((x2 - x < v.w || y2 - y < v.h) && x >= r.x && y >= r.y && x2 <= r.x + r.w && y2 <= r.y + r.h) return true;
      }
      return !!CurPos(p) && Number(Root(AtPoint(p.readBigInt64LE(0)), 2)) === h;
    },
    center(h) { const r = this.rect(h); return !!r && !!SetPos(Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2)); },
    rect(h) {
      const r = Buffer.alloc(16);
      if (Dwm(h, 9, r, 16) !== 0 && !WinRect(h, r)) return null;
      const [x, y, x2, y2] = [0, 4, 8, 12].map((o) => r.readInt32LE(o));
      return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null;
    },
  };
}

// Mehr Vorrang für die eigenen Prozesse: Wenn das Spiel PC und Grafikkarte auslastet und die App verdeckt ist,
// bremst Windows sie sonst aus und das Bild bleibt beim Gast stehen. Geht ohne Admin-Rechte, so weit Windows es zulässt.
function boostProcesses(pids) {
  const koffi = require('koffi'), k = koffi.load('kernel32.dll'), g = koffi.load('gdi32.dll');
  const Open = k.func('intptr_t __stdcall OpenProcess(uint32_t a, int i, uint32_t pid)'), Close = k.func('int __stdcall CloseHandle(intptr_t h)');
  const Prio = k.func('int __stdcall SetPriorityClass(intptr_t h, uint32_t c)'), Info = k.func('int __stdcall SetProcessInformation(intptr_t h, int c, void *p, uint32_t n)');
  const Gpu = g.func('int32_t __stdcall D3DKMTSetProcessSchedulingPriorityClass(intptr_t h, int c)');
  const full = Buffer.alloc(12); full.writeUInt32LE(1, 0); full.writeUInt32LE(5, 4); // Stromspar-Bremse und grobe Zeitgeber aus
  return pids.map((pid) => {
    const h = Open(0x1200, 0, pid); if (!Number(h)) return 'zu';
    const cpu = Prio(h, 0x80), eco = Info(h, 4, full, 12); let gpu = ''; for (const c of [4, 3]) if (Gpu(h, c) === 0) { gpu = c; break; }
    Close(h); return `cpu${cpu} eco${eco} gpu${gpu || 0}`;
  });
}

// Entscheidet, was vom Gast wirklich ankommt.
class Controller {
  constructor(backend, onState = () => {}) {
    this.b = backend; this.onState = onState;
    this.keys = new Set(); this.btns = new Set();
    this.enabled = false; this.hwnd = 0; this.bounds = null; this.state = '';
  }
  target({ hwnd = 0, bounds = null }) { this.release(); this.hwnd = hwnd; this.bounds = bounds; }
  setEnabled(on) { if (!on) this.release(); this.enabled = !!on; this.check(); }
  note(s) { if (s !== this.state) { this.state = s; this.onState(s, this.hwnd ? `Ziel ${this.hwnd}, vorne ${this.b.foreground()}` : ''); } }
  // Bei Fenster-Freigabe wirkt die Steuerung nur, solange dieses Fenster vorne ist.
  check() {
    if (!this.enabled) { this.note('off'); return false; }
    if (this.hwnd && this.b.foreground() !== this.hwnd) {
      this.release();
      this.note(!this.b.exists(this.hwnd) ? 'gone' : this.b.minimized?.(this.hwnd) ? 'minimized' : 'background');
      return false;
    }
    this.note('ok');
    return true;
  }
  release() {
    for (const k of this.keys) this.b.send(enc.key(k, false));
    for (const m of this.btns) this.b.send(enc.button(m, false));
    this.keys.clear(); this.btns.clear();
  }
  // Klicks und Mausrad dürfen nie auf einem anderen Fenster landen. Sonst Zeiger zurückholen.
  inside() {
    if (!this.hwnd || this.b.over(this.hwnd)) return true;
    this.b.center(this.hwnd);
    return false;
  }
  // Tastenkombis, die aus dem Spiel herausführen, bleiben beim Gastgeber.
  escapes(code) {
    if (!this.hwnd) return false;
    const has = (...k) => k.some((x) => this.keys.has(x));
    if (code === 'MetaLeft' || code === 'MetaRight') return true;
    if (['Tab', 'Escape', 'F4', 'Space'].includes(code) && has('AltLeft', 'AltRight')) return true;
    return code === 'Escape' && has('ControlLeft', 'ControlRight');
  }
  handle(m) {
    if (!m || typeof m !== 'object') return false;
    if (m.t === 'release') { this.release(); return true; }
    if (m.t === 'focus') { // Gast darf nur das freigegebene Spiel nach vorne holen, höchstens alle 3 s
      if (!this.enabled || !this.hwnd || !this.b.exists(this.hwnd) || Date.now() - (this.focused || 0) < 3000) return false;
      this.focused = Date.now(); this.b.focus(this.hwnd); this.b.center(this.hwnd); return true;
    }
    if (!this.check()) return false;
    const int = (n, lim) => (Number.isFinite(n) ? Math.max(-lim, Math.min(lim, Math.round(n))) : 0);
    switch (m.t) {
      case 'move': {
        const x = int(m.dx, 4000), y = int(m.dy, 4000);
        return (x || y) ? this.b.send(enc.move(x, y)) : false;
      }
      case 'abs': {
        const r = this.hwnd ? this.b.rect(this.hwnd) : this.bounds;
        if (!r || !(m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1)) return false;
        return this.b.send(enc.abs(r.x + m.x * (r.w - 1), r.y + m.y * (r.h - 1), this.b.virtual()));
      }
      case 'key': {
        if (!Object.hasOwn(SCAN, m.c)) return false;
        if (m.d) { if (this.escapes(m.c)) return false; this.keys.add(m.c); } else if (!this.keys.delete(m.c)) return false;
        return this.b.send(enc.key(m.c, !!m.d));
      }
      case 'btn': {
        if (!Number.isInteger(m.b) || !BTN[m.b]) return false;
        if (m.d && !this.btns.size && !this.inside()) return false;
        if (m.d) this.btns.add(m.b); else if (!this.btns.delete(m.b)) return false;
        return this.b.send(enc.button(m.b, !!m.d));
      }
      case 'wheel': {
        const y = int(m.y, 1200), x = int(m.x, 1200);
        if (!this.inside()) return false;
        if (y) this.b.send(enc.wheel(-y, false));
        if (x) this.b.send(enc.wheel(x, true));
        return !!(x || y);
      }
    }
    return false;
  }
}
module.exports = { SCAN, enc, Controller, windowsBackend, boostProcesses };
