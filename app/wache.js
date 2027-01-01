'use strict';
// Läuft nur während einer Weitergabe als eigener kleiner Prozess. Windows hat in seiner Aufnahme (GraphicsCapture.dll) einen Fehler,
// der beim Minimieren eines Spiels selten das ganze Programm abstürzen lässt. Dann startet die Wache es neu und die Weitergabe läuft weiter.
// Wird das Programm normal oder über den Task-Manager beendet, passiert nichts.
const { spawn } = require('child_process');
const crashed = (code) => code >= 0x80000000; // so meldet Windows Abstürze, der Task-Manager beendet mit 1
if (process.argv[2]) {
  const args = JSON.parse(process.argv[2]), t0 = Date.now(); let fine = false, code = () => 0;
  const note = (...a) => { if (process.env.REACHOVER_LOG) require('fs').appendFileSync(process.env.REACHOVER_LOG, a.join(' ') + '\n'); };
  process.on('uncaughtException', (e) => note('Fehler', e.stack));
  try {
    const koffi = require('koffi'), k = koffi.load('kernel32.dll');
    const open = k.func('void* __stdcall OpenProcess(uint32_t a, bool i, uint32_t p)'), get = k.func('bool __stdcall GetExitCodeProcess(void* h, _Out_ uint32_t* c)'), h = open(0x1000, false, process.ppid);
    code = () => { const o = [0]; return h && get(h, o) ? o[0] : 0; };
    note('bereit', process.ppid, !!h, code());
  } catch (e) { note('koffi', e.stack); }
  process.stdin.on('data', (d) => { if (String(d).includes('ende')) fine = true; });
  process.stdin.on('error', () => {});
  process.stdin.on('close', () => setTimeout(() => { // kurz warten, bis der Rückgabewert feststeht
    note('zu', fine, code(), Date.now() - t0);
    if (!fine && crashed(code()) && Date.now() - t0 > 8000) { const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; spawn(process.execPath, args, { detached: true, stdio: 'ignore', env }).unref(); }
    process.exit(0);
  }, 700));
}
module.exports = { crashed };
