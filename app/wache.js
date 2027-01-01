'use strict';
// Läuft nur während einer Weitergabe als eigener kleiner Prozess. Windows hat in seiner Aufnahme (GraphicsCapture.dll) einen Fehler,
// der beim Minimieren eines Spiels selten das ganze Programm abstürzen lässt. Dann startet die Wache es neu und die Weitergabe läuft weiter.
// Wird das Programm normal oder über den Task-Manager beendet, passiert nichts.
const { spawn } = require('child_process');
const RUNNING = 259, t0 = Date.now(), args = JSON.parse(process.argv[2] || '[]');
const crashed = (code) => code >= 0x80000000; // so meldet Windows Abstürze, der Task-Manager beendet mit 1
const koffi = require('koffi'), k = koffi.load('kernel32.dll');
const open = k.func('void* __stdcall OpenProcess(uint32_t a, int i, uint32_t p)'), get = k.func('int __stdcall GetExitCodeProcess(void* h, _Out_ uint32_t* c)');
const h = open(0x1000, 0, process.ppid); if (!h) process.exit(1);
process.stdin.on('data', (d) => { if (String(d).includes('ende')) process.exit(0); }); // normal beendet
process.stdin.on('error', () => {});
const timer = setInterval(() => {
  const o = [RUNNING]; if (!get(h, o)) process.exit(1); if (o[0] === RUNNING) return;
  clearInterval(timer); if (!crashed(o[0]) || Date.now() - t0 < 8000) process.exit(0); // stürzt es sofort wieder ab, lieber aufhören
  setTimeout(() => { // kurz warten, bis Windows alles vom alten Programm aufgeräumt hat
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; spawn(process.execPath, args, { detached: true, stdio: 'ignore', env }).unref(); process.exit(0);
  }, 600);
}, 250);
