// Dauertest auf zwei Rechnern: node test/soak.mjs host|gast <zahl> <sekunden> ; RELAY=1 erzwingt den Ausweichserver
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const [, , role, num, secs] = process.argv, SEK = +secs, A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
let n = BigInt(num) * 104729n, code = ''; for (let i = 0; i < 8; i++) { code += A[Number(n % 32n)]; n /= 32n; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0) + 's', ...a);
const hook = (force) => { const O = RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = function (c) { const p = new O(force ? { ...c, iceTransportPolicy: 'relay' } : c); window.__pcs.push(p); return p; }; window.RTCPeerConnection.prototype = O.prototype; };
const stat = async () => {
  const p = window.__pcs.at(-1), o = {}; if (!p) return o; o.pc = p.connectionState;
  (await p.getStats()).forEach((s) => {
    if (s.type === 'media-source' && s.kind === 'video') o.quelle = s.framesPerSecond || 0;
    if (s.type === 'outbound-rtp' && s.kind === 'video') Object.assign(o, { kod: s.framesPerSecond || 0, hoehe: s.frameHeight, grund: s.qualityLimitationReason, ziel: +(s.targetBitrate / 1e6).toFixed(1), pli: s.pliCount, nack: s.nackCount, art: s.encoderImplementation });
    if (s.type === 'inbound-rtp' && s.kind === 'video') Object.assign(o, { dek: s.framesDecoded, weg: s.packetsLost, haenger: s.freezeCount, fps: s.framesPerSecond || 0, hoehe: s.frameHeight });
    if (s.type === 'candidate-pair' && s.nominated) Object.assign(o, { rtt: Math.round(s.currentRoundTripTime * 1000), frei: +((s.availableOutgoingBitrate || 0) / 1e6).toFixed(1) });
  }); return o;
};
if (role === 'host') {
  const setup = ['ReachOver-Setup.exe', 'dist/ReachOver-Setup.exe'].find((f) => fs.existsSync(f)); execFileSync(path.resolve(setup), ['/S']);
  const exe = ['Reach Over', 'reach-over'].map((d) => path.join(process.env.LOCALAPPDATA, 'Programs', d, 'Reach Over.exe')).find((f) => fs.existsSync(f));
  const game = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1000,740', '--window-position=10,10'] });
  const gp = await (await game.newContext({ viewport: null })).newPage(); await gp.goto(pathToFileURL(path.resolve('test/motion.html')).href);
  const k = spawn(exe, ['--remote-debugging-port=9444', '--ohne-test'], { stdio: 'ignore' }); let c; for (let i = 0; i < 60 && !c; i++) { await sleep(1000); c = await chromium.connectOverCDP('http://127.0.0.1:9444').catch(() => null); }
  const h = c.contexts()[0].pages().find((p) => p.url().includes('host.html')); h.on('console', (m) => log('[app]', m.text().slice(0, 200)));
  await h.evaluate((x) => { location.hash = 'testcode=' + x; }, code); await h.reload(); await h.evaluate(hook, false);
  await h.locator('.src', { hasText: 'FORZA' }).first().click(); await h.click('#start'); let t = 0;
  const plan = [ // Gemeinheiten, wie sie im Alltag vorkommen
    [35, () => log('>>> Spiel', execFileSync('powershell', ['-NoProfile', '-File', 'test/mini.ps1', 'FORZA'], { windowsHide: true }).toString().trim())],
    [60, () => { log('>>> PC 25 s voll ausgelastet'); for (let i = 0; i < 8; i++) spawn(process.execPath, ['-e', 'const t=Date.now();while(Date.now()-t<25000);'], { stdio: 'ignore', windowsHide: true }); }],
  ];
  for (let i = 0; i < 700; i++) {
    if (await h.isVisible('#ask')) { await h.click('#yes'); log('erlaubt'); }
    if (await h.isVisible('#guest')) { t ||= Date.now(); if (plan[0] && Date.now() - t > plan[0][0] * 1000) plan.shift()[1](); log('Host', (await h.innerText('#status')).slice(0, 40), (await h.innerText('#tip')).slice(0, 40), JSON.stringify(await h.evaluate(stat))); await sleep(4000); if (Date.now() - t > SEK * 1000 + 5000) break; } else if (t && Date.now() - t > SEK * 1000) break;
    await sleep(1000);
  }
  k.kill(); process.exit(0);
}
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), g = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await g.addInitScript(hook, !!process.env.RELAY); await g.goto(pathToFileURL(path.resolve('web/index.html')).href); g.on('console', (m) => /rror|warn/i.test(m.type()) && !/Failed to load/.test(m.text()) && log('[gast]', m.text().slice(0, 160))); await g.fill('#name', 'Dauer'); let t = 0, last = 0, bad = 0, all = 0;
for (let i = 0; i < 900; i++) {
  if (await g.isVisible('#go') && await g.isEnabled('#go') && !t) { await g.fill('#code', code); await g.click('#go'); await sleep(2000); }
  if (await g.isVisible('#stage')) { t ||= Date.now(); await sleep(5000); if (await g.isVisible('#front')) { log('Gast tippt: Spiel nach vorne holen'); await g.click('#front'); } const s = await g.evaluate(stat), f = ((s.dek || 0) - last) / 5; last = s.dek || 0; all++; if (f < 5) bad++; log('Gast Bilder/s', f.toFixed(0), '|', await g.evaluate(() => document.getElementById('stats').textContent), '| Tasten:', await g.inputValue('#kind'), JSON.stringify(s)); if (Date.now() - t > SEK * 1000) break; }
  else if (t) { log('GETRENNT', await g.innerText('#msg')); bad += 99; break; }
  await sleep(200);
}
log(`Messungen ${all}, davon fast Standbild ${bad}`); await b.close(); process.exit(t && bad <= 3 ? 0 : 1);
