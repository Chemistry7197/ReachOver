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
test('Regler: findet die Grenze einer engen Leitung und bleibt fast verlustfrei', () => {
  for (const line of [1.5e6, 3e6, 6e6]) { const p = new Pilot({}); let bad = 0, sum = 0; for (let i = 0; i < 180; i++) { const sent = p.rate, loss = Math.max(0, 1 - line / sent); p.tick(good(p, { loss, sent })); if (i > 30) { if (loss > 0.02) bad++; sum += p.rate; } } assert.ok(bad < 12, line + ' schlecht ' + bad); assert.ok(sum / 149 > line * 0.6, line + ' genutzt ' + sum / 149 / line); }
});
test('Regler: erkennt jede Stillstand-Stelle', () => {
  const run = (o, n) => { const p = new Pilot({}); for (let i = 0; i < 5; i++) p.tick(good(p)); const a = []; for (let i = 0; i < n; i++) a.push(...p.tick(good(p, o)).act); return [a, p]; };
  assert.deepEqual(run({ captured: 0, encoded: 0, received: 0, decoded: 0 }, 15)[0], ['recapture', 'recapture']);
  assert.deepEqual(run({ captured: 0, encoded: 0, received: 0, decoded: 0, minimized: true }, 15)[0], []);
  assert.deepEqual(run({ encoded: 0, received: 0, decoded: 0 }, 10)[0], ['kick', 'codec', 'rebuild']);
  const [a, p] = run({ received: 0, decoded: 0 }, 12); assert.deepEqual(a, ['key', 'ice', 'rebuild']); assert.ok(p.rate < 2.5e6);
  assert.deepEqual(run({ decoded: 0 }, 9)[0], ['key', 'codec', 'rebuild']);
  assert.deepEqual(run({ heard: false }, 6)[0], ['key', 'ice']);
});
test('Regler: überlasteter PC bekommt 30 Bilder, später wieder 60', () => { const p = new Pilot({}); let r; for (let i = 0; i < 8; i++) r = p.tick(good(p, { captured: 25, encoded: 25 })); assert.equal(r.fps, 30); let seen = 0; for (let i = 0; i < 95; i++) { r = p.tick(good(p, { captured: 30, encoded: 30, encMs: 5 })); seen = Math.max(seen, r.fps); } assert.equal(seen, 60); });
test('Regler: verwirft der Kodierer Bilder, wird das Bild kleiner statt ruckelig', () => {
  const p = new Pilot({ start: 4.4e6, cap: 5e6 }); let r; const need = { 1080: 14, 720: 9, 540: 4.5, 360: 2, 270: 1.2 }; // Mbit/s für dieses Bild bei 60 FPS
  for (let i = 0; i < 12; i++) { const h = r?.height || 720, f = r?.fps || 60, fit = Math.min(1, p.rate / 1e6 / (need[h] * f / 60)); r = p.tick(good(p, { captured: f, encoded: Math.round(f * (fit < 1 ? fit * 0.5 : 1)), received: 9, decoded: 9 })); }
  assert.ok(r.height <= 540 && r.height >= 360, 'Höhe ' + r.height);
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
