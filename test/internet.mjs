// Zwei getrennte Rechner übers echte Internet: node test/internet.mjs host|gast <zahl>
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const [, , role, num] = process.argv, A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
let n = BigInt(num) * 7919n, code = ''; for (let i = 0; i < 8; i++) { code += A[Number(n % 32n)]; n /= 32n; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);
let asked = false, ok = false;
if (role === 'host') {
  execFileSync(path.resolve('ReachOver-Setup.exe'), ['/S']);
  const game = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=900,600', '--window-position=40,40'] });
  const gp = await (await game.newContext({ viewport: null })).newPage();
  await gp.setContent(`<title>TESTSPIEL</title><body style="background:#246;height:100vh;margin:0"><script>window.w=0;addEventListener('keydown',e=>{if(e.code=='KeyW')w++});let n=0;setInterval(()=>document.body.style.background='hsl('+(n+=3)+' 60% 40%)',16)</script>`);
  const k = spawn(['Reach Over', 'reach-over'].map((d) => path.join(process.env.LOCALAPPDATA, 'Programs', d, 'Reach Over.exe')).find((f) => fs.existsSync(f)), ['--remote-debugging-port=9444'], { stdio: 'ignore' });
  let c; for (let i = 0; i < 60 && !c; i++) { await sleep(1000); c = await chromium.connectOverCDP('http://127.0.0.1:9444').catch(() => null); }
  const h = c.contexts()[0].pages().find((p) => p.url().includes('host.html'));
  h.on('console', (m) => log('[app]', m.text()));
  await h.evaluate((x) => { location.hash = 'testcode=' + x; }, code); await h.reload();
  await h.locator('.src', { hasText: 'TESTSPIEL' }).first().click(); await h.click('#start');
  await h.waitForFunction(() => document.getElementById('status').textContent.startsWith('Bereit'), null, { timeout: 30000 }); log('bereit');
  let last = '';
  for (let i = 0; i < 1000 && !ok; i++) {
    const s = await h.innerText('#status'); if (s !== last && s) log('Status:', (last = s));
    if (await h.isVisible('#ask')) { asked = true; log('Anfrage da'); await h.click('#yes'); }
    ok = (await gp.evaluate(() => w)) > 0; await sleep(250);
    if (i % 40 === 39 && await h.isVisible('#guest')) log((await h.innerText('#guest dl')).replace(/\s+/g, ' '));
  }
  if (ok) { log('Taste vom Gast ist im Spiel angekommen'); log((await h.innerText('#guest dl')).replace(/\s+/g, ' ')); await sleep(6000); }
  k.kill();
} else {
  // Wie in einem strengen Netz: ungewöhnliche Anschlüsse sind gesperrt
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--host-resolver-rules=MAP broker.emqx.io ~NOTFOUND, MAP broker.hivemq.com ~NOTFOUND'] }); const g = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  g.on('pageerror', (e) => log('Fehler', String(e)));
  // Schwierigster Fall, z. B. Handy im Mobilfunk: nur der Ausweichserver ist erlaubt
  await g.addInitScript(() => { const O = RTCPeerConnection; window.RTCPeerConnection = function (c) { return new O({ ...c, iceTransportPolicy: 'relay' }); }; window.RTCPeerConnection.prototype = O.prototype; });
  await g.goto(pathToFileURL(path.resolve('web/index.html')).href); await g.fill('#name', 'Internet');
  let last = '';
  for (let i = 0, t = 0; i < 1000 && !ok; i++) {
    if (await g.isEnabled('#go') && await g.isVisible('#go') && Date.now() - t > 2000) { await g.fill('#code', code); await g.click('#go'); t = Date.now(); }
    const s = await g.evaluate(() => document.getElementById('msg').textContent); if (s !== last && s) log('Gast sieht:', (last = s)); if (/Gefunden/.test(s)) asked = true;
    if (await g.isVisible('#stage')) {
      log('VERBUNDEN nach', Math.round(await g.evaluate(() => window.reachConnectMs)), 'ms'); await sleep(4000); log('Werte', JSON.stringify(await g.evaluate(() => window.reachStats)));
      await g.mouse.move(600, 300); await g.mouse.down(); await g.mouse.up(); await sleep(500); await g.keyboard.down('w'); await sleep(150); await g.keyboard.up('w'); await sleep(3000); ok = true;
    }
    await sleep(250);
  }
  await b.close();
}
log('Anfrage angekommen:', asked, '| Bild und Steuerung:', ok);
if (!ok) console.log('::warning::Keine Direktverbindung zwischen den beiden GitHub-Rechnern');
process.exit(asked ? 0 : 1);
