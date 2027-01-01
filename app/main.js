'use strict';
const { app, BrowserWindow, ipcMain, session, desktopCapturer, screen, globalShortcut, powerSaveBlocker, shell, clipboard } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const { Controller, windowsBackend, boostProcesses } = require('./input.js');
const { Ports } = require('./upnp.js');
const { Discord } = require('./discord.js');
const tempo = require('./tempo.js');
const discord = new Discord();
const ports = new Ports();
const DOWNLOAD = 'https://github.com/Chemistry7197/ReachOver/releases/latest/download/ReachOver-Setup.exe';

const TEST = !app.isPackaged && process.env.REACHOVER_TEST;
const HOTKEY = 'Control+Alt+X';
const PROBE = tempo.isProbe();

// Bild sofort anzeigen statt puffern, und im Hintergrund nicht drosseln.
app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:0/');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
const mode = tempo.apply(); // welche Grafikkarte und Aufnahme auf diesem PC am schnellsten ist

const known = new Map(); // zuletzt angezeigte Quellen
let win, selected = null, blocker = null, ctl, topTimer, updater, news = null;

if (PROBE) tempo.runProbe();
else if (!TEST && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });

function backend() {
  if (process.platform === 'win32') return windowsBackend();
  // Nur zum Testen auf anderen Systemen: Eingaben protokollieren statt ausführen
  return { send: (b) => (console.log('INPUT ' + b.toString('hex')), true), foreground: () => 0, exists: () => true, focus: () => true, rect: () => null, virtual: () => ({ x: 0, y: 0, w: 1920, h: 1080 }) };
}

function createWindow() {
  win = new BrowserWindow({
    show: false, width: 1040, height: 720, minWidth: 760, minHeight: 560, backgroundColor: '#1b1424', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.ico'), title: 'Reach Over',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, sandbox: true, contextIsolation: true },
  });
  win.once('ready-to-show', () => win.show());
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  win.webContents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) stopSharing(); });
  win.webContents.on('render-process-gone', (_e, d) => { const id = watcher && selected; stopSharing(); if (id && d.reason !== 'clean-exit' && d.reason !== 'killed') again(['--weiter=' + id]); });
  win.loadFile(path.join(__dirname, 'host.html'), TEST ? { hash: process.env.REACHOVER_TEST } : {});
}

// Neu starten, auf Wunsch mit derselben Weitergabe
const baseArgs = () => process.argv.slice(1).filter((a) => !/^--(weiter|leistungstest)/.test(a));
function again(more) { guard(null); app.relaunch({ args: [...baseArgs(), ...more] }); app.exit(0); }
// Wache nur während der Weitergabe, siehe wache.js
let watcher = null;
function guard(id) {
  if (watcher) { try { watcher.stdin.end('ende'); } catch { /* schon weg */ } watcher = null; }
  if (!id || process.platform !== 'win32') return;
  try {
    const w = (watcher = spawn(process.execPath, [path.join(__dirname, 'wache.js'), JSON.stringify([...baseArgs(), '--weiter=' + id])], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, detached: true })); // abgekoppelt, sonst reißt Windows sie mit
    w.unref(); w.on('error', () => {}); w.stdin.on('error', () => {});
  } catch (e) { console.error(e); }
}
function stopSharing() {
  guard(null);
  ctl?.setEnabled(false);
  if (blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
}

const fromHost = (e) => e.senderFrame && /\/host\.html(#|$)/.test(e.senderFrame.url);
const handle = (name, fn) => ipcMain.handle(name, (e, ...a) => { if (!fromHost(e)) throw new Error('nicht erlaubt'); return fn(...a); });

if (!PROBE) app.whenReady().then(() => {
  ctl = new Controller(backend(), (s, d) => win?.webContents.send('control-state', s, d));

  session.defaultSession.setPermissionRequestHandler((wc, p, cb) => cb(['display-capture', 'media', 'pointerLock', 'fullscreen', 'keyboardLock', 'clipboard-sanitized-write'].includes(p)));
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    const s = known.get(selected);
    try { cb(!s ? {} : process.platform === 'win32' && req.audioRequested ? { video: s, audio: 'loopback' } : { video: s }); } catch { /* Seite bekommt eine Absage */ }
  });

  handle('sources', async (pics) => {
    const own = win.getMediaSourceId().split(':')[1];
    const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: pics ? { width: 320, height: 180 } : { width: 0, height: 0 }, fetchWindowIcons: false });
    if (all.length) known.clear(); for (const s of all) known.set(s.id, { id: s.id, name: s.name });
    const screens = all.filter((s) => s.id.startsWith('screen')).length;
    return all.filter((s) => s.id.split(':')[1] !== own || s.id.startsWith('screen')).map((s, i) => ({
      id: s.id, kind: s.id.startsWith('screen') ? 'screen' : 'window',
      name: s.id.startsWith('screen') ? (screens > 1 ? `Bildschirm ${i + 1}` : 'Ganzer Bildschirm') : s.name,
      thumb: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL(), display: s.display_id,
    }));
  });
  handle('select', async (src) => {
    const id = String(src?.id || '');
    if (!known.has(id)) throw new Error('Quelle ungültig');
    selected = id; guard(id);
    if (id.startsWith('window')) ctl.target({ hwnd: Number(id.split(':')[1]) });
    else {
      const d = screen.getAllDisplays().find((x) => String(x.id) === String(src.display)) || screen.getPrimaryDisplay();
      const r = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
      ctl.target({ bounds: { x: r.x, y: r.y, w: r.width, h: r.height } });
    }
  });
  handle('control', (on) => {
    ctl.setEnabled(on === true);
    if (on === true && ctl.hwnd) { // Spiel über das eigene Fenster holen und Zeiger hineinsetzen
      clearTimeout(topTimer); win.setAlwaysOnTop(false);
      ctl.b.focus(ctl.hwnd); ctl.b.center(ctl.hwnd);
    }
    if (on && blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep');
  });
  handle('stop', stopSharing);
  handle('attention', () => { win.restore(); win.show(); win.setAlwaysOnTop(true); win.focus(); win.flashFrame(true); clearTimeout(topTimer); topTimer = setTimeout(() => win.setAlwaysOnTop(false), 1500); });
  handle('copy', (t) => clipboard.writeText(String(t).slice(0, 200)));
  handle('openPort', (ip, port) => ports.add(String(ip), Number(port)));
  handle('closePorts', () => ports.clear());
  handle('news', () => news);
  handle('version', () => app.getVersion());
  handle('update', () => updater?.install() || shell.openExternal(DOWNLOAD));
  // Leistungstest: probiert die Möglichkeiten in eigenen Prozessen aus, startet danach mit der schnellsten neu
  handle('tempo', () => tempo.info());
  handle('tempoTest', async () => { const r = await tempo.test(win, (n, of) => win?.webContents.send('tempo', n, of)); if (r?.restart) again([]); return r; });
  handle('tempoStop', () => tempo.cancel());
  handle('noPicture', (id) => { if (!tempo.noPicture()) return false; again(['--weiter=' + String(id).slice(0, 60)]); return true; });
  handle('hotkey', () => globalShortcut.isRegistered(HOTKEY));
  handle('boost', () => {
    const list = app.getAppMetrics();
    try { if (process.platform === 'win32') return list.map((p) => p.type).join() + ': ' + boostProcesses(list.map((p) => p.pid)).join(' | '); } catch (e) { return String(e); }
    return '';
  });
  // Discord-Anzeige: auch von der Mitspiel-Seite aus
  ipcMain.on('presence', (e, on, state) => { if (/^file:.*\/(host|client)\.html(#|$)/.test(e.senderFrame?.url || '')) { discord.set(String(state)); discord.enable(on === true); } });
  ipcMain.on('input', (e, m) => { if (fromHost(e)) ctl.handle(m); });

  // Auch ohne neue Eingaben merken, dass das Spiel nicht mehr vorne ist.
  setInterval(() => { if (ctl.enabled) ctl.check(); }, 100);

  createWindow();
  const on = app.commandLine.getSwitchValue('weiter'); if (on) win.webContents.once('did-finish-load', () => win.webContents.executeJavaScript(`resumeShare(${JSON.stringify(on)})`, true).catch(() => {}));
  if (app.isPackaged && process.platform === 'win32') setTimeout(() => { // erst nach dem Start, damit das Fenster sofort da ist
    try { updater = require('./updater.js')((n) => { news = n; win?.webContents.send('news', n); }); } catch (e) { console.error(e); }
  }, 3000);
  globalShortcut.register(HOTKEY, () => { stopSharing(); win?.webContents.send('panic'); });
});
let cleaned = false;
app.on('child-process-gone', (_e, d) => { if (d.type === 'GPU' && !PROBE && d.reason !== 'clean-exit' && d.reason !== 'killed') tempo.crashed(); });
app.on('before-quit', (e) => { // Router-Freigaben zurücknehmen, höchstens 1,5 s warten
  if (cleaned || !ports.open.size) return;
  e.preventDefault(); cleaned = true;
  Promise.race([ports.clear(), new Promise((r) => setTimeout(r, 1500))]).then(() => app.quit());
});
app.on('will-quit', () => { guard(null); discord.enable(false); ctl?.release(); globalShortcut.unregisterAll(); });
app.on('window-all-closed', () => { if (!PROBE) app.quit(); });
