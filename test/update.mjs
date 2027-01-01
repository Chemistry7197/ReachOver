// Alte Version installieren, starten, auf das Update warten, einspielen lassen und die neue Version prüfen
import { chromium } from 'playwright-core'; import { spawn, execFileSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), want = (await (await fetch('https://github.com/Chemistry7197/ReachOver/releases/latest/download/latest.yml')).text()).match(/version: (\S+)/)[1];
execFileSync(path.resolve('dist/ReachOver-Setup.exe'), ['/S']);
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Reach Over', 'Reach Over.exe'), ver = () => { try { return execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim(); } catch { return ''; } };
console.log('installiert:', ver(), '| erwartet nach Update:', want);
spawn(exe, ['--remote-debugging-port=9444'], { stdio: 'ignore', detached: true }); let c; for (let i = 0; i < 40 && !c; i++) { await sleep(1000); c = await chromium.connectOverCDP('http://127.0.0.1:9444').catch(() => null); }
const h = c.contexts()[0].pages().find((p) => p.url().includes('host.html')); h.on('console', (m) => console.log('[app]', m.text()));
const t = Date.now(); await h.waitForSelector('#update:not([hidden])', { timeout: 180000 }); console.log('Knopf nach', Math.round((Date.now() - t) / 1000), 's:', await h.innerText('#update'));
await h.click('#update').catch(() => {}); let v = ''; for (let i = 0; i < 90 && !v.startsWith(want); i++) { await sleep(2000); v = fs.existsSync(exe) ? ver() : ''; }
console.log('jetzt installiert:', v); await sleep(5000); const runs = execFileSync('tasklist').toString().includes('Reach Over.exe'); console.log('läuft wieder:', runs); process.exit(v.startsWith(want) && runs ? 0 : 1);
