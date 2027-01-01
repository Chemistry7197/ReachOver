// Testet die fertige EXE auf echtem Windows: Fenster teilen, verbinden, steuern, stoppen.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30000) => { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch { /* nochmal */ } if (Date.now() - t > ms) throw new Error('Zeit abgelaufen: ' + what); await sleep(250); } };
fs.mkdirSync('shots', { recursive: true });
const kids = []; const run = (c, a) => { const k = spawn(c, a, { stdio: 'inherit' }); kids.push(k); return k; };
const vorne = (n) => { try { console.log(n, execFileSync('powershell', ['-NoProfile', '-File', 'test/vorne.ps1', path.resolve(`shots/${n}.png`)], { windowsHide: true }).toString().trim()); } catch (e) { console.log(n, String(e)); } };
let host, code = 1;
try {
  run(process.execPath, ['node_modules/peer/dist/bin/peerjs.js', '--host', '127.0.0.1', '--port', '9000', '--path', '/']);
  // Das "Spiel": ein Fenster, das seine Eingaben mitschreibt
  const game = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=900,600', '--window-position=40,40'] });
  const gp = await (await game.newContext({ viewport: null })).newPage();
  await gp.setContent(`<title>TESTSPIEL</title><body style="background:#246;height:100vh;margin:0"><script>window.log=[];for(const t of ['keydown','keyup','mousedown','mousemove'])addEventListener(t,e=>log.push([t,e.code||e.button,e.movementX,e.movementY,e.isTrusted]));let n=0;setInterval(()=>document.body.style.background='hsl('+(n+=3)+' 60% 40%)',16)</script>`);
  // Installieren wie ein Nutzer, dann Startzeit messen
  let t0 = Date.now();
  execFileSync(path.resolve('dist/ReachOver-Setup.exe'), ['/S']); console.log('Installiert in', Date.now() - t0, 'ms');
  const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'reach-over', 'Reach Over.exe');
  for (const n of ['erster', 'zweiter']) {
    t0 = Date.now(); const k = run(exe, ['--remote-debugging-port=9445']);
    await until('Start', async () => (await (await fetch('http://127.0.0.1:9445/json')).json()).some((x) => x.title === 'Reach Over' && x.url.includes('host.html')), 90000);
    const c = await chromium.connectOverCDP('http://127.0.0.1:9445'); await c.contexts()[0].pages()[0].waitForSelector('.src');
    console.log(n, 'Start bis bedienbar:', Date.now() - t0, 'ms'); await c.close(); k.kill(); await sleep(2500);
  }
  t0 = Date.now();
  run(exe, ['--remote-debugging-port=9444']);
  const cdp = await until('App-Start', () => chromium.connectOverCDP('http://127.0.0.1:9444'), 90000);
  host = await until('App-Fenster', () => cdp.contexts()[0].pages().find((p) => p.url().includes('host.html')));
  console.log('App offen nach', Date.now() - t0, 'ms');
  host.on('console', (m) => console.log('[app]', Date.now() - t0, m.text())); host.on('pageerror', (e) => console.log('[app-fehler]', e));
  await host.evaluate(() => { location.hash = 'signal=9000'; }); await host.reload();
  await host.waitForSelector('.src'); console.log('Quellen', await host.locator('.src span').allInnerTexts());
  await host.locator('.src', { hasText: 'TESTSPIEL' }).first().click(); await host.screenshot({ path: 'shots/app.png' });
  console.log('Kennung', await host.locator('.src', { hasText: 'TESTSPIEL' }).first().getAttribute('data-id')); vorne('vor-start');
  await host.click('#start');
  await host.waitForFunction(() => document.getElementById('status').textContent.startsWith('Bereit'), null, { timeout: 30000 });
  // Ohne eigenes Fenster, sonst nimmt der Gast dem Spiel auf demselben PC den Vordergrund weg
  const b = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const g = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await g.goto(pathToFileURL(path.resolve('web/index.html')).href + '#signal=9000');
  await g.fill('#code', await host.innerText('#code')); await g.fill('#name', 'Test'); await g.click('#go');
  await host.waitForSelector('#ask:not([hidden])'); await host.click('#yes');
  await g.waitForSelector('#stage:not([hidden])', { timeout: 30000 });
  await until('Bild', () => g.evaluate(() => document.getElementById('video').videoWidth > 0 && window.reachStats?.fps > 5));
  console.log('Verbunden nach', Math.round(await g.evaluate(() => window.reachConnectMs)), 'ms (mit Erlauben)'); console.log('Ton-Spuren', await g.evaluate(() => document.getElementById('video').srcObject.getAudioTracks().length));
  await sleep(1500); await gp.evaluate(() => { log.length = 0; }); console.log('Eingaben ab', Date.now() - t0);
  await g.mouse.move(640, 360); await g.mouse.down(); await g.mouse.up(); await sleep(800);
  for (let i = 1; i <= 20; i++) await g.mouse.move(640 + i * 3, 360 + i);
  await g.mouse.down(); await g.mouse.up(); await g.keyboard.down('w'); await sleep(200); await g.keyboard.up('w'); await sleep(800);
  const log = await gp.evaluate(() => log); const has = (t, k) => log.some((e) => e[0] === t && (k === undefined || e[1] === k) && e[4]);
  console.log('Hinweis beim Gast:', await g.innerText('#info')); console.log('Status:', await host.innerText('#status'));
  console.log('Werte', JSON.stringify(await g.evaluate(() => window.reachStats)), '|', (await host.innerText('#guest dl')).replace(/\s+/g, ' '));
  await g.screenshot({ path: 'shots/gast.png' }); await host.screenshot({ path: 'shots/app-aktiv.png' });
  const res = { 'Taste W gedrückt': has('keydown', 'KeyW'), 'Taste W losgelassen': has('keyup', 'KeyW'), 'Maus bewegt': has('mousemove'), Klick: has('mousedown', 0) };
  await host.click('#end'); await g.waitForSelector('#joinview:not([hidden])'); res['Beenden trennt Gast'] = true;
  console.log('Spiel-Protokoll', JSON.stringify(log.slice(0, 12)), log.length); console.table(res); code = Object.values(res).every(Boolean) ? 0 : 1;
} catch (e) { console.error(e); try { console.log('Fehlertext:', await host.innerText('#error'), await host.innerText('#status')); await host.screenshot({ path: 'shots/fehler.png' }); } catch { /* kein Fenster */ } }
for (const k of kids) k.kill();
process.exit(code);
