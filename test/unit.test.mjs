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
test('SDP', () => { const s = tuneSdp('a=rtpmap:96 H264/90000\r\na=fmtp:96 x=1\r\na=rtpmap:97 VP8/90000\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10\r\n', 8000); assert.match(s, /fmtp:96 x=1;x-google-min-bitrate=450;x-google-start-bitrate=8000\r\n/); assert.match(s, /fmtp:97 x-google/); assert.match(s, /stereo=1/); });
test('Klick außerhalb des Spielfensters wird verworfen', () => { const b = fake(), c = new Controller(b); c.target({ hwnd: 5 }); c.setEnabled(true); b.drin = false; assert.equal(c.handle({ t: 'btn', b: 0, d: true }), false); assert.equal(b.s.length, 0); c.handle({ t: 'btn', b: 0, d: true }); assert.equal(b.s.length, 1); });

test('UPnP: öffnet und schließt den Anschluss, nur mit öffentlicher Adresse', async () => {
  const { Ports, isPublic } = createRequire(import.meta.url)('../app/upnp.js');
  const http = await import('node:http'), dgram = await import('node:dgram'), os = await import('node:os');
  assert.equal(isPublic('100.70.1.1'), false); assert.equal(isPublic('192.168.1.1'), false); assert.equal(isPublic('84.1.2.3'), true);
  const calls = []; let base;
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { if (q.method === 'GET') return r.end('<root><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/c</controlURL></service></root>'); calls.push(q.headers.soapaction.split('#')[1].replace('"', '') + ':' + (/<NewExternalPort>(\d+)/.exec(b)?.[1] || '')); r.end('<NewExternalIPAddress>84.1.2.3</NewExternalIPAddress>'); }); });
  const ip = Object.values(os.networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal && /^(10|192\.168|172\.)/.test(n.address))?.address;
  if (!ip) return;
  await new Promise((r) => srv.listen(0, '0.0.0.0', r)); base = `http://${ip}:${srv.address().port}/d`;
  const u = dgram.createSocket('udp4'); await new Promise((r) => u.bind(0, ip, r)); u.on('message', (_m, f) => u.send(`HTTP/1.1 200 OK\r\nLOCATION: ${base}\r\n\r\n`, f.port, f.address));
  const p = new Ports({ host: ip, port: u.address().port });
  const got = await p.add(ip, 50123); await p.clear(); u.close(); srv.close(); srv.closeAllConnections();
  if (/^172\.(?!1[6-9]|2\d|3[01])/.test(ip)) return;
  assert.equal(got, '84.1.2.3'); assert.deepEqual(calls, ['GetExternalIPAddress:', 'AddPortMapping:50123', 'DeletePortMapping:50123']); assert.equal(await p.add('8.8.8.8', 50123), '');
});

// ---------- Regler ----------
const { Pilot } = await import('../src/pilot.js');
const good = (p, o = {}) => ({ captured: 60, encoded: 60, received: 60, decoded: 60, loss: 0, rtt: 20, sent: p.rate, avail: 50e6, encMs: 4, heard: true, ...o });
test('Regler: gute Leitung geht hoch bis zur Grenze und bleibt dort', () => { const p = new Pilot({ cap: 12e6 }); let r; for (let i = 0; i < 60; i++) r = p.tick(good(p)); assert.equal(r.height, 1080); assert.equal(r.rate, 12e6); assert.deepEqual(r.act, []); });
// Leitung mit fester Grenze, Funkverlust und Aussetzern
function net({ line, noise = 0, sec = 180, off = [], p = new Pilot({}) }) {
  const log = []; for (let i = 0; i < sec; i++) { const cap = typeof line === 'function' ? line(i) : line, dead = off.includes(i), sent = p.rate, loss = dead ? 1 : 1 - (1 - noise) * Math.min(1, cap / sent); p.tick(good(p, { sent, loss, gone: Math.round(loss * sent / 9600), received: dead ? 0 : 60, decoded: dead ? 0 : 60 })); log.push({ rate: p.rate, loss, got: Math.min(sent, cap) * (1 - noise), h: p.height }); }
  return log;
}
const mean = (l, k) => l.reduce((s, x) => s + x[k], 0) / l.length;
test('Regler: findet die Grenze einer engen Leitung und bleibt fast verlustfrei', () => {
  for (const line of [1.5e6, 3e6, 6e6]) { const l = net({ line }).slice(20), bad = l.filter((x) => x.loss > 0.02).length; assert.ok(bad < 16, line + ' schlecht ' + bad); assert.ok(mean(l, 'rate') > line * 0.8, line + ' genutzt ' + mean(l, 'rate') / line); assert.ok(Math.min(...l.map((x) => x.rate)) > line * 0.6, 'Einbruch'); }
});
test('Regler: kurzer Aussetzer wirft nicht lange zurück, Funkverlust bremst nicht aus', () => {
  const l = net({ line: 4e6, off: [60, 61, 62, 63, 64, 65], sec: 120 }); assert.ok(l[80].rate > 2.6e6, 'nach 15 s: ' + l[80].rate);
  const n = net({ line: 20e6, noise: 0.06, sec: 120 }); assert.ok(n[110].rate > 4e6, 'bei 6 % Verlust: ' + n[110].rate);
  const up = net({ line: (i) => (i < 60 ? 2e6 : 12e6), sec: 180 }); assert.ok(up.at(-1).rate > 6e6, 'freie Leitung wird wieder genutzt: ' + up.at(-1).rate);
  const down = net({ line: (i) => (i < 60 ? 10e6 : 2e6), sec: 90 }); assert.ok(down[75].rate < 2.4e6, 'Leitung wird eng: ' + down[75].rate);
});
test('Regler: erkennt jede Stillstand-Stelle', () => {
  const run = (o, n) => { const p = new Pilot({}); for (let i = 0; i < 5; i++) p.tick(good(p)); const a = []; for (let i = 0; i < n; i++) a.push(...p.tick(good(p, o)).act); return [a, p]; };
  assert.deepEqual(run({ captured: 0, encoded: 0, received: 0, decoded: 0 }, 15)[0], ['recapture', 'recapture']);
  assert.deepEqual(run({ captured: 0, encoded: 0, received: 0, decoded: 0, minimized: true }, 15)[0], []);
  assert.deepEqual(run({ encoded: 0, received: 0, decoded: 0 }, 10)[0], ['kick', 'rebuild']);
  const [a, p] = run({ received: 0, decoded: 0 }, 12); assert.deepEqual(a, ['key', 'ice', 'rebuild']); assert.ok(p.rate < 2.5e6);
  assert.deepEqual(run({ decoded: 0 }, 9)[0], ['key', 'rebuild']);
  assert.deepEqual(run({ heard: false }, 6)[0], ['key', 'ice']);
});
test('Regler: verwirft der Kodierer Bilder, wird das Bild kleiner statt ruckelig', () => {
  const p = new Pilot({ start: 4.4e6, cap: 5e6 }); let r, bad = 0; const need = { 1080: 14, 900: 11.5, 720: 9, 540: 4.5, 360: 2 }; // Mbit/s für dieses Bild bei 60 FPS
  for (let i = 0; i < 90; i++) { const fit = Math.min(1, p.rate / 1e6 / need[p.height]), enc = Math.round(60 * (fit < 1 ? fit * 0.5 : 1)); if (enc < 40) bad++; r = p.tick(good(p, { encoded: enc })); }
  assert.equal(r.height, 540); assert.ok(bad < 14, 'ruckelige Sekunden ' + bad);
});
test('Regler: winziges Bild beim Minimieren bringt nichts durcheinander', () => {
  for (const set of [{}, { height: 1080 }, { prefer: 'flow', fps: 120 }, { rate: 30e6 }]) for (const warm of [0, 1, 20]) { const p = new Pilot({ set }); for (let i = 0; i < warm; i++) p.tick(good(p, { max: 1080, height: p.height })); const h = p.height, rate = p.rate; for (const max of [20, 1, 199, 200, 300, 20]) for (let i = 0; i < 6; i++) { const r = p.tick(good(p, { max, height: max, encoded: i % 3, captured: 30 })); assert.ok(r.height > 0 && r.rate > 0 && r.codec && r.fps, JSON.stringify(r)); } }
  const p = new Pilot({}); for (let i = 0; i < 20; i++) p.tick(good(p, { max: 1080, height: p.height })); const was = p.height; for (let i = 0; i < 9; i++) p.tick(good(p, { max: 20, height: 20, captured: 1, encoded: 1 })); assert.equal(p.height, was);
});
// Kodierzeiten in ms, gemessen auf einem echten PC mit laufendem Spiel
const PC = {
  amd: { h264: { 1440: 40, 1080: 24, 900: 22, 720: 20.5, 540: 8, 360: 7 }, vp8: { 1440: 45, 1080: 27, 900: 17, 720: 11, 540: 6, 360: 4 } },
  stur: { h264: { 1440: 24, 1080: 24, 900: 24, 720: 24, 540: 24, 360: 24 }, vp8: { 1440: 90, 1080: 60, 900: 45, 720: 30, 540: 18, 360: 9 } },
  nvidia: { h264: { 1440: 7, 1080: 4.5, 900: 4, 720: 3.5, 540: 3, 360: 3 }, vp8: { 1440: 45, 1080: 27, 900: 17, 720: 11, 540: 6, 360: 4 } },
};
function play(pc, { set, cap = 15e6, line = 50e6, hz = 60, game = 120, sec = 90, before } = {}) {
  const p = before || new Pilot({ set, cap }), log = []; let swaps = 0;
  for (let i = 0; i < sec; i++) {
    const h = p.height, c = p.codec, fps = p.goal, got = Math.min(game, fps), ms = pc[c][h] * (i % 2 ? 1.05 : 0.95), enc = Math.round(Math.min(got, 970 / ms)), sent = Math.min(p.rate, line * 1.3), loss = Math.max(0, 1 - line / sent);
    p.tick(good(p, { captured: got, encoded: enc, received: enc, decoded: enc, sent, loss, encMs: ms, height: h, codec: c, hz, max: 1080 })); log.push({ h, c, enc, fps, rate: p.rate }); if (p.height !== h || p.codec !== c) swaps++;
  }
  return { p, log, swaps, end: log.at(-1), low: Math.min(...log.map((x) => x.h)) };
}
test('Regler: langsame Grafikkarte führt nie mehr zu Matschbild', () => {
  const a = play(PC.amd); assert.ok(a.low >= 540, 'kleinstes Bild ' + a.low); assert.ok(a.end.h >= 720 && a.end.enc >= 50, JSON.stringify(a.end)); assert.ok(a.swaps < 5, 'Wechsel ' + a.swaps);
  const b = play(PC.stur); assert.ok(b.low >= 540 && b.end.h >= 720, JSON.stringify(b.end)); assert.ok(b.end.enc >= 38); // kleineres Bild hilft hier nicht, also groß lassen
});
test('Regler: 120 FPS, wenn alles mitspielt, sonst 60', () => {
  const fast = play(PC.nvidia, { hz: 144, cap: 25e6 }); assert.equal(fast.end.fps, 120); assert.ok(fast.end.enc >= 115 && fast.end.h === 1080, JSON.stringify(fast.end));
  assert.equal(play(PC.nvidia, { hz: 60 }).end.fps, 60); assert.equal(play(PC.nvidia, { hz: 144, cap: 25e6, game: 60 }).end.fps, 60); assert.equal(play(PC.amd, { hz: 144 }).end.fps, 60);
  const flow = play(PC.amd, { hz: 144, cap: 25e6, set: { prefer: 'flow' } }); assert.ok(flow.end.enc >= 80, JSON.stringify(flow.end));
  const fix = play(PC.amd, { hz: 60, cap: 25e6, set: { fps: 120 } }); assert.ok(fix.end.enc >= 115 && fix.end.h >= 540, JSON.stringify(fix.end));
});
test('Regler: feste Einstellungen werden immer eingehalten, auch mittendrin', () => {
  const a = play(PC.amd, { set: { height: 1080, rate: 20e6, codec: 'h264', fps: 30 } }); for (const x of a.log) { assert.equal(x.h, 1080); assert.equal(x.c, 'h264'); assert.equal(x.fps, 30); assert.equal(x.rate, 20e6); }
  a.p.change({ height: 720, rate: 4e6, codec: 'vp8', fps: 60 }); assert.deepEqual([a.p.height, a.p.rate, a.p.codec, a.p.goal], [720, 4e6, 'vp8', 60]);
  a.p.change({ height: 0, rate: 0, codec: '', fps: 0 }); const b = play(PC.amd, { before: a.p }); assert.ok(b.end.h >= 720 && b.end.enc >= 50, JSON.stringify(b.end));
});
test('Regler: merkt sich Messwerte und meidet, was der Gast nicht kann', () => {
  const known = play(PC.amd).p.learned(); const p = new Pilot({ known, start: 12e6 }); assert.equal(p.codec, 'vp8'); p.ban('vp8'); assert.equal(p.codec, 'h264'); for (let i = 0; i < 50; i++) assert.equal(p.tick(good(p, { encMs: 24, encoded: 40 })).codec, 'h264');
});
const { cleanSet, PRESETS } = await import('../src/panel.js');
test('Einstellungen vom Gast: nur erlaubte Werte', () => {
  assert.deepEqual(cleanSet(null), PRESETS.auto.set); assert.deepEqual(cleanSet({ height: 99999, fps: '60', rate: 'x', codec: 'evil', prefer: {}, more: 1 }), PRESETS.auto.set);
  assert.equal(cleanSet({ rate: 9e9 }).rate, 50e6); for (const k in PRESETS) assert.deepEqual(cleanSet(PRESETS[k].set), PRESETS[k].set);
});

// ---------- Controller ----------
test('Controller: Rennen und Shooter werden richtig übersetzt', async () => {
  const { Gamepads } = await import('../src/gamepad.js'); const log = []; let kind = 'race', pad = { connected: true, id: 'Xbox', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })) };
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true });
  const g = new Gamepads({ key: (c, d) => log.push(c + (d ? '+' : '-')), btn: (b, d) => log.push('b' + b + (d ? '+' : '-')), move: (x, y) => log.push(['m', Math.sign(x), Math.sign(y)].join()), wheel: () => log.push('rad'), layout: () => kind, active: () => true, speed: () => 1, on: (n) => log.push('pad:' + n) });
  g.poll(0); pad.buttons[7].value = 0.9; g.poll(10); pad.buttons[7].value = 0.25; g.poll(20); assert.deepEqual(log, ['pad:Xbox', 'KeyW+']); pad.buttons[7].value = 0; g.poll(30); assert.equal(log.at(-1), 'KeyW-');
  kind = 'shooter'; log.length = 0; pad.buttons[7].value = 1; pad.axes = [0, -1, 0.8, 0]; g.poll(40); assert.deepEqual(log, ['b0+', 'KeyW+', 'm,1,0']);
  pad.connected = false; log.length = 0; g.poll(50); assert.deepEqual(log.sort(), ['KeyW-', 'b0-', 'pad:']); g.stop();
});
test('Gerät merken: nur mit richtigem Schlüssel und nur für diese Verbindung', async () => {
  const { proof, newKey } = await import('../src/trust.js'); const sdp = (x) => `v=0\r\na=fingerprint:sha-256 ${x}:BB\r\n`, k = newKey();
  const ok = await proof(k.key, sdp('AA'), sdp('CC')); assert.equal(ok.length, 64); assert.equal(await proof(k.key, sdp('AA'), sdp('CC')), ok);
  for (const other of [await proof(newKey().key, sdp('AA'), sdp('CC')), await proof(k.key, sdp('AB'), sdp('CC')), await proof(k.key, sdp('AA'), sdp('CD')), await proof('', sdp('AA'), sdp('CC')), await proof(k.key, 'x', sdp('CC'))]) assert.notEqual(other, ok);
});

test('Leistungstest: nimmt das Schnellste, Ungewohntes nur bei deutlichem Vorsprung', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../app/tempo.js', import.meta.url), 'utf8').replace(/const \{ app[^\n]*\n/, 'const app = {}, BrowserWindow = 0, screen = 0;\n'); const m = { exports: {} };
  new Function('require', 'module', '__dirname', src)((await import('node:module')).createRequire(import.meta.url), m, '.'); const { choose } = m.exports;
  const r = (gpu, tex, fps, ms, o = {}) => ({ gpu, tex, ok: true, full: { cap: 60, fps, ms }, small: { cap: 60, fps: Math.min(60, fps * 1.1), ms: ms * 0.8 }, ...o }), is = (x) => x && x.gpu + x.tex;
  assert.equal(is(choose([r('weak', false, 42, 23), r('strong', false, 60, 5)])), 'strongfalse'); assert.equal(is(choose([r('weak', false, 60, 5), r('strong', false, 20, 40)])), 'weakfalse');
  assert.equal(is(choose([r('weak', false, 60, 8), r('strong', false, 60, 7.9), r('strong', true, 60, 7.8)])), 'strongfalse'); assert.equal(is(choose([r('weak', false, 42, 23), r('strong', false, 45, 21), r('weak', true, 60, 4)])), 'weaktrue');
  assert.equal(is(choose([r('weak', false, 42, 23), r('strong', true, 60, 3, { ok: false }), { gpu: 'strong', tex: false, error: 'abgestürzt' }])), 'weakfalse'); assert.equal(choose([{ error: 'x' }]), null);
});
