// Windows: Leistungstest beim ersten Start, danach Rückfall, wenn die schnelle Aufnahme kein Bild liefert
import { chromium } from 'playwright-core'; import { spawn, execFileSync, execSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (what, fn, ms = 60000) => { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch { /* nochmal */ } if (Date.now() - t > ms) throw new Error('Zeit abgelaufen: ' + what); await sleep(300); } };
execFileSync(path.resolve('dist/ReachOver-Setup.exe'), ['/S', '/D=' + path.join(process.env.LOCALAPPDATA, 'Programs', 'Reach Over')], { windowsVerbatimArguments: true }); await sleep(1500);
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Reach Over', 'Reach Over.exe'), dirs = ['Reach Over', 'reach-over'].map((d) => path.join(process.env.APPDATA, d)), file = () => dirs.map((d) => path.join(d, 'tempo.json')).find((f) => fs.existsSync(f));
const kill = () => { try { execSync('taskkill /F /IM "Reach Over.exe"', { stdio: 'ignore' }); } catch { /* läuft nicht */ } };
const open = async () => { const c = await chromium.connectOverCDP('http://127.0.0.1:9446'); const h = c.contexts()[0].pages().find((p) => p.url().includes('host.html')); if (!h) { await c.close(); return null; } return h; };
let bad = 0; const ok = (n, v) => { console.log(v ? 'ok  ' : 'FEHL', n); if (!v) bad++; };
try {
  kill(); dirs.forEach((d) => fs.rmSync(path.join(d, 'tempo.json'), { force: true })); fs.mkdirSync('shots', { recursive: true });
  spawn(exe, ['--remote-debugging-port=9446'], { stdio: 'ignore' }); let h = await until('Start', open, 90000); const t = Date.now();
  await h.waitForSelector('#tempo:not([hidden])', { timeout: 20000 }); ok('Test startet beim ersten Mal von selbst', true); await sleep(4000); await h.screenshot({ path: 'shots/tempo.png' }).catch(() => {});
  try { execFileSync('powershell', ['-NoProfile', '-File', 'test/vorne.ps1', path.resolve('shots/tempo-bildschirm.png')], { windowsHide: true }); } catch { /* nur Bild */ }
  const f = await until('Ergebnis', () => file(), 100000), r = JSON.parse(fs.readFileSync(f, 'utf8')); console.log('fertig nach', Math.round((Date.now() - t) / 1000), 's, gewählt', JSON.stringify(r.use)); for (const x of r.all) console.log('  ', JSON.stringify(x));
  ok('mindestens ein Weg klappt', !!r.best); await sleep(6000); h = await until('App wieder da', open); await h.waitForSelector('.src'); ok('kein zweiter Test', await h.isHidden('#tempo')); console.log('Anzeige:', await h.innerText('#tempo-r')); await h.screenshot({ path: 'shots/nach-tempo.png' }); kill(); await sleep(2500);
  // Schnelle Aufnahme erzwingen, obwohl sie hier kein Bild liefert
  fs.writeFileSync(f, JSON.stringify({ stand: 1, use: { gpu: 'weak', tex: true } }));
  const game = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=900,600', '--window-position=40,40'] }); await (await (await game.newContext({ viewport: null })).newPage()).goto(pathToFileURL(path.resolve('test/motion.html')).href);
  spawn(exe, ['--remote-debugging-port=9446'], { stdio: 'ignore' }); h = await until('Start', open, 90000); h.on('console', (m) => console.log('[app]', m.text().slice(0, 200))); await h.locator('.src', { hasText: 'FORZA' }).first().click(); await h.click('#start').catch(() => {}); // startet hier meist sofort neu
  await until('Rückfall', () => !JSON.parse(fs.readFileSync(f, 'utf8')).use.tex, 20000); await sleep(3000); h = await until('App wieder da', open); h.on('console', (m) => console.log('[app]', m.text().slice(0, 200))); await h.waitForFunction(() => document.getElementById('status').textContent.startsWith('Bereit'), null, { timeout: 30000 });
  ok('ohne Bild: startet neu und gibt von selbst weiter', await h.isVisible('#code')); const fr = () => h.evaluate(() => document.getElementById('status').textContent); await sleep(6000); ok('bleibt dabei', (await fr()).startsWith('Bereit') && await h.isVisible('#live')); await h.screenshot({ path: 'shots/rueckfall.png' }); await game.close();
} catch (e) { console.error(e); bad++; try { const h = await open(); console.log('Status:', await h.innerText('#status'), '| Fehler:', await h.innerText('#error'), '| Datei:', fs.readFileSync(file(), 'utf8')); } catch (x) { console.log('kein Fenster', String(x).slice(0, 200)); } }
kill(); process.exit(bad ? 1 : 0);
