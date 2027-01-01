// Testet die fertige EXE auf echtem Windows: Fenster teilen, verbinden, steuern, stoppen.
import { chromium } from 'playwright-core';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import net from 'node:net'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30000) => { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch { /* nochmal */ } if (Date.now() - t > ms) throw new Error('Zeit abgelaufen: ' + what); await sleep(250); } };
fs.mkdirSync('shots', { recursive: true });
const kids = []; const run = (c, a) => { const k = spawn(c, a, { stdio: 'inherit' }); kids.push(k); return k; };
const vorne = (n) => { try { console.log(n, execFileSync('powershell', ['-NoProfile', '-File', 'test/vorne.ps1', path.resolve(`shots/${n}.png`)], { windowsHide: true }).toString().trim()); } catch (e) { console.log(n, String(e)); } };
let host, code = 1;
try {
  run(process.execPath, ['test/briefkasten.mjs', '9000']);
  // Das "Spiel": ein Fenster, das seine Eingaben mitschreibt
  const game = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=900,600', '--window-position=40,40'] });
  const gp = await (await game.newContext({ viewport: null })).newPage();
  await gp.setContent(`<title>TESTSPIEL</title><body style="background:#246;height:100vh;margin:0"><script>window.log=[];for(const t of ['keydown','keyup','mousedown','mousemove'])addEventListener(t,e=>log.push([t,e.code||e.button,e.movementX,e.movementY,e.isTrusted]));let n=0;setInterval(()=>document.body.style.background='hsl('+(n+=3)+' 60% 40%)',16)</script>`);
  // Installieren wie ein Nutzer, dann Startzeit messen
  let t0 = Date.now();
  execFileSync(path.resolve('dist/ReachOver-Setup.exe'), ['/S']); console.log('Installiert in', Date.now() - t0, 'ms');
  let exe = ['Reach Over', 'reach-over'].map((d) => path.join(process.env.LOCALAPPDATA, 'Programs', d, 'Reach Over.exe')).find((f) => fs.existsSync(f));
  // Anderer Ordner mit Leerzeichen, so wie ihn die Auswahl im Installer übergibt
  spawnSync(path.resolve('dist/ReachOver-Setup.exe'), ['/S', '/D=C:\\Mein Test\\Reach Over'], { windowsVerbatimArguments: true });
  const other = fs.existsSync('C:\\Mein Test\\Reach Over\\Reach Over.exe'); console.log('Eigener Ordner:', other, '| alte Installation weg:', !fs.existsSync(exe)); if (!other) throw new Error('Ordnerwahl geht nicht');
  exe = 'C:\\Mein Test\\Reach Over\\Reach Over.exe';
  // Discord-Nachbau
  const dc = []; const pipe = net.createServer((s) => { let buf = Buffer.alloc(0); s.on('error', () => {}); s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) { // mehrere Meldungen können zusammen ankommen
      const n = buf.readUInt32LE(4), m = JSON.parse(buf.subarray(8, 8 + n)); buf = buf.subarray(8 + n);
      if (m.client_id) { const b = Buffer.from('{"evt":"READY"}'), h = Buffer.alloc(8); h.writeUInt32LE(1, 0); h.writeUInt32LE(b.length, 4); s.write(Buffer.concat([h, b])); } else dc.push(m.args.activity.details);
    }
  }); }).listen('\\\\?\\pipe\\discord-ipc-0');
  for (const n of ['erster', 'zweiter']) {
    t0 = Date.now(); const k = run(exe, ['--remote-debugging-port=9445', '--ohne-test']);
    await until('Start', async () => (await (await fetch('http://127.0.0.1:9445/json')).json()).some((x) => x.title === 'Reach Over' && x.url.includes('host.html')), 90000);
    const c = await chromium.connectOverCDP('http://127.0.0.1:9445'); await c.contexts()[0].pages()[0].waitForSelector('.src');
    console.log(n, 'Start bis bedienbar:', Date.now() - t0, 'ms'); await c.close(); k.kill(); await sleep(2500);
  }
  t0 = Date.now();
  run(exe, ['--remote-debugging-port=9444', '--ohne-test']);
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
  await host.click('#end'); await g.waitForSelector('#joinview:not([hidden])'); res['Beenden trennt Gast'] = true; await sleep(500); console.log('Discord:', dc.join(' > ')); res['Discord-Anzeige'] = dc.includes('Gibt ein Spiel weiter') && dc.includes('Ein Freund spielt mit') && dc.at(-1) === 'Startklar'; pipe.close();
  console.log('Spiel-Protokoll', JSON.stringify(log.slice(0, 12)), log.length); console.table(res); code = Object.values(res).every(Boolean) ? 0 : 1;
} catch (e) { console.error(e); try { console.log('Fehlertext:', await host.innerText('#error'), await host.innerText('#status')); await host.screenshot({ path: 'shots/fehler.png' }); } catch { /* kein Fenster */ } }
for (const k of kids) k.kill();
process.exit(code);
