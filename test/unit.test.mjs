import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
import { MoveReader, packMove, cleanCode, newCode, tuneSdp } from '../src/shared.js';
const { Controller, enc, SCAN } = createRequire(import.meta.url)('../app/input.js');
const fake = () => { const s = []; return { s, fg: 5, send: (b) => s.push(b), foreground() { return this.fg; }, exists: () => true, drin: true, over() { return this.drin; }, center() { this.drin = true; }, rect: () => ({ x: 100, y: 50, w: 800, h: 600 }), virtual: () => ({ x: 0, y: 0, w: 1920, h: 1080 }) }; };
test('verlorene Mauspakete werden nachgeholt, alte ignoriert', () => {
  const r = new MoveReader(); assert.deepEqual(r.read(packMove(1, 5, -3)), { dx: 5, dy: -3 });
  assert.deepEqual(r.read(packMove(3, 20, 0)), { dx: 15, dy: 3 }); assert.equal(r.read(packMove(2, 9, 9)), null); assert.equal(r.read('x'), null);
});
test('Code-Format', () => { for (let i = 0; i < 500; i++) { const c = newCode(); assert.equal(cleanCode(c.toLowerCase()), c); } assert.equal(cleanCode('abcd-2345'), 'ABCD2345'); });
test('ohne Erlaubnis kommt nichts an', () => { const b = fake(), c = new Controller(b); c.handle({ t: 'key', c: 'KeyW', d: true }); assert.equal(b.s.length, 0); });
test('nur im Spielfenster; gehaltene Tasten werden losgelassen', () => {
  const b = fake(), c = new Controller(b); c.target({ hwnd: 5 }); c.setEnabled(true); c.handle({ t: 'key', c: 'KeyW', d: true }); assert.equal(b.s.length, 1);
  b.fg = 9; c.check(); assert.equal(b.s.length, 2); assert.equal(b.s[1].readUInt32LE(12) & 2, 2); c.handle({ t: 'btn', b: 0, d: true }); assert.equal(b.s.length, 2);
});
test('Win-Taste, Alt+Tab, Strg+Esc gesperrt', () => {
  const b = fake(), c = new Controller(b); c.target({ hwnd: 5 }); c.setEnabled(true);
  assert.equal(c.handle({ t: 'key', c: 'MetaLeft', d: true }), false); c.handle({ t: 'key', c: 'AltLeft', d: true }); assert.equal(c.handle({ t: 'key', c: 'Tab', d: true }), false);
  c.handle({ t: 'key', c: 'ControlLeft', d: true }); c.handle({ t: 'key', c: 'AltLeft', d: false }); assert.equal(c.handle({ t: 'key', c: 'Escape', d: true }), false); assert.equal(b.s.length, 3);
});
test('Müll stürzt nicht ab', () => { const b = fake(), c = new Controller(b); c.setEnabled(true); for (const m of [null, 1, {}, { t: 'key', c: 'constructor', d: 1 }, { t: 'btn', b: 'x', d: 1 }, { t: 'btn', b: 99, d: 1 }, { t: 'move', dx: NaN, dy: 'a' }, { t: 'abs', x: 5, y: 0 }]) c.handle(m); assert.equal(b.s.length, 0); });
test('Absolut-Koordinaten treffen Fenstermitte', () => { const b = fake(), c = new Controller(b); c.target({ hwnd: 5 }); c.setEnabled(true); c.handle({ t: 'abs', x: 0.5, y: 0.5 }); assert.ok(Math.abs(b.s[0].readInt32LE(8) * 1919 / 65535 - 499.5) < 1); });
test('SDP', () => { const s = tuneSdp('a=rtpmap:96 H264/90000\r\na=fmtp:96 x=1\r\na=rtpmap:97 VP8/90000\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10\r\n', 8000); assert.match(s, /fmtp:96 x=1;x-google-start-bitrate=8000\r\n/); assert.match(s, /fmtp:97 x-google/); assert.match(s, /stereo=1/); });
test('Klick außerhalb des Spielfensters wird verworfen', () => { const b = fake(), c = new Controller(b); c.target({ hwnd: 5 }); c.setEnabled(true); b.drin = false; assert.equal(c.handle({ t: 'btn', b: 0, d: true }), false); assert.equal(b.s.length, 0); c.handle({ t: 'btn', b: 0, d: true }); assert.equal(b.s.length, 1); });
