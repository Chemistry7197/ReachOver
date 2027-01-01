// Windows-Absturz mitten im Spiel nachstellen: Die App muss von selbst wiederkommen und der Gast weiterspielen. Beenden über den Task-Manager muss endgültig sein.
import { chromium } from 'playwright-core'; import { spawn, execFileSync, execSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (what, fn, ms = 40000) => { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch { /* nochmal */ } if (Date.now() - t > ms) throw new Error('Zeit abgelaufen: ' + what); await sleep(250); } };
let bad = 0; const ok = (n, v) => { console.log(v ? 'ok  ' : 'FEHL', n); if (!v) bad++; };
execFileSync(path.resolve('dist/ReachOver-Setup.exe'), ['/S', '/D=' + path.join(process.env.LOCALAPPDATA, 'Programs', 'Reach Over')], { windowsVerbatimArguments: true }); await sleep(1500);
process.env.REACHOVER_LOG = path.resolve('wache.log'); const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Reach Over', 'Reach Over.exe'), runs = () => execSync('tasklist').toString().includes('Reach Over.exe');
fs.writeFileSync('ende.ps1', `param($p,$c)\nAdd-Type 'using System;using System.Runtime.InteropServices;public class E{[DllImport("kernel32.dll")]public static extern IntPtr OpenProcess(uint a,bool i,int p);[DllImport("kernel32.dll")]public static extern bool TerminateProcess(IntPtr h,uint c);}'\n[E]::TerminateProcess([E]::OpenProcess(1,$false,[int]$p),[uint32]$c)`);
const open = async () => { const c = await chromium.connectOverCDP('http://127.0.0.1:9447'), h = c.contexts()[0].pages().find((p) => p.url().includes('host.html')); if (!h) await c.close(); return h; };
try {
  const game = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1000,740', '--window-position=10,10'] }); await (await (await game.newContext({ viewport: null })).newPage()).goto(pathToFileURL(path.resolve('test/motion.html')).href);
  const k = spawn(exe, ['--remote-debugging-port=9447', '--ohne-test'], { stdio: 'ignore' }); let h = await until('Start', open, 90000);
  await h.locator('.src', { hasText: 'FORZA' }).first().click(); await h.click('#start'); await h.waitForFunction(() => document.getElementById('status').textContent.startsWith('Bereit'), null, { timeout: 30000 });
  const b = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] }), g = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); await g.goto(pathToFileURL(path.resolve('web/index.html')).href);
  await g.fill('#code', await h.innerText('#code')); await g.fill('#name', 'Max'); await g.click('#go'); await h.waitForSelector('#ask:not([hidden])', { timeout: 30000 }); await h.check('#keep'); await h.click('#yes'); await until('Bild', () => g.evaluate(() => window.reachStats?.fps > 5)); await sleep(6000);
  for (let n = 1; n <= 2; n++) {
    const pid = n === 1 ? k.pid : +execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \\"Name=\'Reach Over.exe\'\\" | Where-Object { $_.CommandLine -notmatch \'--type=|wache.js\' }).ProcessId"').toString().trim();
    const t = Date.now(); console.log('Absturz', n, 'von', pid, execFileSync('powershell', ['-NoProfile', '-File', 'ende.ps1', String(pid), '3221226505']).toString().trim());
    for (const w of [300, 1200, 4000]) { await sleep(w); console.log('DIAG', w, execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'Reach Over.exe\'\\" | ForEach-Object { [string]$_.ProcessId + \' \' + $_.ParentProcessId + \' \' + ($_.CommandLine -replace \'.*?Reach Over.exe.\', \'\') }"').toString().replace(/\r?\n/g, ' ## ').slice(0, 900)); }
    try { console.log('DIAG log', fs.readFileSync(process.env.REACHOVER_LOG, 'utf8').replace(/\n/g, ' ## ')); } catch (e) { console.log('DIAG', String(e)); }
    h = await until('App kommt wieder', open); ok(`Absturz ${n}: App ist nach ${((Date.now() - t) / 1000).toFixed(1)} s wieder da`, true);
    await until('Gast spielt wieder', async () => (await h.innerText('#status')).includes('Max') && await g.evaluate(() => document.getElementById('stage').hidden === false && window.reachStats?.fps > 5 && document.getElementById('video').videoHeight > 100)); ok(`Gast sieht nach ${((Date.now() - t) / 1000).toFixed(1)} s wieder Bild, ohne dass jemand klickt`, !(await h.isVisible('#ask'))); await sleep(10000);
  }
  execSync('taskkill /F /IM "Reach Over.exe"', { stdio: 'ignore' }); await sleep(7000); ok('Task-Manager beendet endgültig', !runs());
} catch (e) { console.error(e); bad++; try { const h = await open(); console.log('Status', await h.innerText('#status'), await h.innerText('#error')); } catch { /* kein Fenster */ } }
try { execSync('taskkill /F /IM "Reach Over.exe"', { stdio: 'ignore' }); } catch { /* weg */ } process.exit(bad ? 1 : 0);
