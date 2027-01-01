'use strict';
// Findet heraus, wie dieser PC am schnellsten aufnimmt und das Bild umwandelt. Jede Möglichkeit läuft in einem eigenen
// Prozess mit Zeitlimit, damit ein Absturz des Grafiktreibers die App nicht mitreißt.
const { app, BrowserWindow, screen, desktopCapturer } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');

const STAND = 1; // erhöhen, wenn neu getestet werden soll
const file = () => path.join(app.getPath('userData'), 'tempo.json');
const load = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
const save = (o) => { try { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(o)); } catch (e) { console.error(e); } };
const arg = (n) => app.commandLine.getSwitchValue(n);
const isProbe = () => app.commandLine.hasSwitch('leistungstest');

let use = { gpu: 'strong', tex: false }; // ohne Test: starke Grafikkarte, bewährte Aufnahme
function apply() {
  if (isProbe()) { const [gpu, tex] = arg('leistungstest').split(','); use = { gpu, tex: tex === '1' }; } else { const s = load(); if (s.use) use = s.use; }
  if (process.platform !== 'win32') return use;
  if (use.gpu === 'strong') app.commandLine.appendSwitch('force_high_performance_gpu'); // sonst nimmt Windows bei zwei Grafikchips gern den schwachen
  if (use.tex) app.commandLine.appendSwitch('enable-features', 'WebRtcAllowWgcUsingTexture,kWebRtcAllowWgcUsingTexture'); // Bild bleibt auf der Grafikkarte, statt über den Arbeitsspeicher zu laufen
  return use;
}

/* ---------- einzelner Versuch (eigener Prozess) ---------- */
function runProbe() {
  app.setPath('userData', arg('ordner')); const out = arg('ergebnis');
  const done = (r) => { try { fs.writeFileSync(out + '.neu', JSON.stringify(r)); fs.renameSync(out + '.neu', out); } catch { /* zählt dann als Fehlschlag */ } app.exit(0); };
  setTimeout(() => done({ error: 'zu langsam' }), 15000);
  app.whenReady().then(async () => {
    const list = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []), hwnd = arg('quelle').split(':')[1], source = list.find((s) => s.id.split(':')[1] === hwnd)?.id || arg('quelle');
    const w = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { backgroundThrottling: false, sandbox: true, contextIsolation: true } });
    w.webContents.session.setPermissionRequestHandler((_w, _p, cb) => cb(true));
    w.loadFile(path.join(__dirname, 'tempo.html')).then(() => w.webContents.executeJavaScript(`probe(${JSON.stringify(source)}).catch((e) => ({ error: (e?.name || '') + ': ' + (e?.message || e), seen: ${list.length + ' ' + list.some((s) => s.id === source)}' }))`.replace("seen: ", "seen: '"), true)).then(done, (e) => done({ error: String(e).slice(0, 200) }));
  });
}

/* ---------- Ablauf ---------- */
let busy = null, stopped = false;
function attempt(cfg, source, dir) {
  return new Promise((res) => {
    const out = path.join(dir, 'e' + Date.now() + '.json'), own = fs.mkdtempSync(path.join(dir, 'p'));
    const args = [...(app.isPackaged ? [] : [app.getAppPath(), '--no-sandbox']), `--leistungstest=${cfg.gpu},${cfg.tex ? 1 : 0}`, '--quelle=' + source, '--ergebnis=' + out, '--ordner=' + own];
    const k = spawn(process.execPath, args, { stdio: 'ignore', windowsHide: true }); busy = k;
    const t = setTimeout(() => k.kill(), 18000);
    const end = () => { clearTimeout(t); busy = null; let r; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { r = { error: 'abgestürzt' }; } res({ ...cfg, ...r }); };
    k.once('exit', end); k.once('error', () => { clearTimeout(t); res({ ...cfg, error: 'kein Start' }); });
  });
}
// Mehr Bilder, als der Bildschirm malt, lassen sich nicht messen. War der Kodierer nicht ausgelastet, zählt deshalb seine Zeit pro Bild.
const pace = (m) => (!m.fps || !m.cap ? 0 : m.ms * m.fps > 700 && m.fps < m.cap * 0.9 ? m.fps : Math.min(120, Math.max(m.fps, 900 / Math.max(1, m.ms))) * Math.min(1, m.cap / 50)); // zu wenig aufgenommene Bilder zählen auch
const worth = (r) => (r.error || !r.ok ? 0 : pace(r.full) + pace(r.small) * 0.5); // 1080p zählt mehr als 720p
// Wählt den Sieger. Ungewohntes muss deutlich besser sein, sonst bleibt es beim Bewährten.
function choose(all) {
  let best = null; for (const r of all) { const w = worth(r); if (!w) continue; const need = !best ? 0 : r.tex && !best.tex ? 1.2 : r.gpu === 'strong' && best.gpu === 'weak' && !r.tex ? 0.97 : 1.05; if (!best || w > worth(best) * need) best = r; }
  return best;
}
async function test(win, step) {
  if (busy) return null; stopped = false;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reachover-')), d = screen.getDisplayMatching(win.getBounds()), k = d.scaleFactor;
  // Ein bewegtes Fenster in echter Größe, das wie ein Spiel aufgenommen wird
  const size = { width: Math.min(d.bounds.width, Math.round(1920 / k)), height: Math.min(d.bounds.height, Math.round(1080 / k)) };
  const stage = new BrowserWindow({ ...size, x: d.bounds.x, y: d.bounds.y, frame: false, show: false, resizable: false, backgroundColor: '#1b1424', title: 'Reach Over Leistungstest', webPreferences: { backgroundThrottling: false, sandbox: true } });
  try {
    await stage.loadFile(path.join(__dirname, 'tempo.html'), { hash: 'bild' }); stage.showInactive(); win.moveTop(); win.focus();
    await new Promise((r) => setTimeout(r, 600));
    const source = `window:${stage.getMediaSourceId().split(':')[1]}:0`, all = []; let of = 4;
    const go = async (cfg) => { if (stopped) return null; step(all.length, of); const r = await attempt(cfg, source, dir); all.push(r); console.log('Leistungstest', JSON.stringify(r)); return r; };
    const weak = await go({ gpu: 'weak', tex: false }), strong = await go({ gpu: 'strong', tex: false });
    const two = !weak?.card || !strong?.card || weak.card !== strong.card; if (!two) of = 3;
    const first = choose(all.filter(Boolean)) || { gpu: 'strong' };
    await go({ gpu: first.gpu, tex: true }); if (two) await go({ gpu: first.gpu === 'weak' ? 'strong' : 'weak', tex: true });
    if (stopped) return { stopped: true };
    const best = choose(all), next = best ? { gpu: best.gpu, tex: best.tex } : { gpu: 'weak', tex: false };
    save({ stand: STAND, use: next, best, all, at: Date.now() });
    return { best, restart: next.gpu !== use.gpu || next.tex !== use.tex };
  } finally { stage.destroy(); setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 1500); }
}
const cancel = () => { stopped = true; busy?.kill(); const s = load(); if (!s.stand) save({ ...s, stand: STAND, skipped: true }); };
function info() { const s = load(); return { use, best: s.best || null, fresh: process.platform === 'win32' && s.stand !== STAND && !app.commandLine.hasSwitch('ohne-test') }; }

/* ---------- Absicherung im Betrieb ---------- */
let crashes = 0;
function crashed() { if (++crashes < 2 || (use.gpu === 'weak' && !use.tex)) return; save({ ...load(), stand: STAND, use: { gpu: 'weak', tex: false }, why: 'Absturz' }); }
function noPicture() { if (!use.tex) return false; save({ ...load(), use: { gpu: use.gpu, tex: false }, why: 'kein Bild' }); return true; }
module.exports = { isProbe, apply, runProbe, test, cancel, info, crashed, noPicture, choose, STAND };
