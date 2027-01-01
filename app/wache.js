'use strict';
// Läuft nur während einer Weitergabe als eigener kleiner Prozess. Windows hat in seiner Aufnahme (GraphicsCapture.dll) einen Fehler,
// der beim Minimieren eines Spiels selten das ganze Programm abstürzen lässt. Dann startet die Wache es neu und die Weitergabe läuft weiter.
// Wird das Programm normal oder über den Task-Manager beendet, passiert nichts.
const { spawn } = require('child_process');
const RUNNING = 259, t0 = Date.now(), args = JSON.parse(process.argv[2] || '[]');
const crashed = (code) => code >= 0x80000000; // so meldet Windows Abstürze, der Task-Manager beendet mit 1
const note = (...a) => { if (process.env.REACHOVER_LOG) require('fs').appendFileSync(process.env.REACHOVER_LOG, a.join(' ') + '\n'); }; process.on('uncaughtException', (e) => note('Fehler', e.stack)); process.on('exit', (c) => note('aus', c)); note('start', process.ppid);
const koffi = require('koffi'), k = koffi.load('kernel32.dll');
const open = k.func('void* __stdcall OpenProcess(uint32_t a, int i, uint32_t p)'), get = k.func('int __stdcall GetExitCodeProcess(void* h, _Out_ uint32_t* c)');
const h = open(0x1000, 0, process.ppid); if (!h) process.exit(1);
process.stdin.on('data', (d) => { if (String(d).includes('ende')) process.exit(0); }); // normal beendet
process.stdin.on('error', () => {});
setInterval(() => {
  const o = [RUNNING]; if (!globalThis.q || o[0] !== 259) { globalThis.q = 1; note('lese', get(h, o), o[0]); } if (!get(h, o)) process.exit(1); if (o[0] === RUNNING) return;
  note('ende', o[0]); if (crashed(o[0]) && Date.now() - t0 > 8000) { // stürzt es sofort wieder ab, lieber aufhören
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; spawn(process.execPath, args, { detached: true, stdio: 'ignore', env }).unref();
  }
  process.exit(0);
}, 250);
