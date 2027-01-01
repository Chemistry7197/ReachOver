'use strict';
// Zeigt in Discord grob an, was man mit Reach Over macht. Nie Spiel, Code oder Name des Freundes.
const net = require('net'), path = require('path');
const ID = '1588535307559633091', SITE = 'https://chemistry7197.github.io/ReachOver/';
const TEXT = { idle: 'Startklar', share: 'Gibt ein Spiel weiter', guest: 'Ein Freund spielt mit', play: 'Spielt bei einem Freund' };
const pipes = () => Array.from({ length: 10 }, (_, i) => (process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${i}` : path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', `discord-ipc-${i}`)));

class Discord {
  constructor() { this.state = 'idle'; this.since = Date.now(); this.on = false; this.ready = false; }
  enable(on) {
    if (on === this.on) return; this.on = on;
    if (on) this.connect(); else { clearTimeout(this.retry); this.ready = false; this.sock?.destroy(); this.sock = null; }
  }
  set(state) { if (!TEXT[state] || state === this.state) return; this.state = state; this.since = Date.now(); this.push(); }
  connect(i = 0) {
    if (!this.on) return;
    if (i > 9) { this.retry = setTimeout(() => this.connect(), 20000); return; } // Discord läuft nicht
    const s = net.connect(pipes()[i]); let buf = Buffer.alloc(0), open = false;
    s.on('connect', () => { open = true; this.sock = s; this.frame(0, { v: 1, client_id: ID }); });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const op = buf.readUInt32LE(0), len = buf.readUInt32LE(4); if (len > 1e6) return s.destroy(); if (buf.length < 8 + len) break;
        let m = {}; try { m = JSON.parse(buf.subarray(8, 8 + len)); } catch { /* egal */ } buf = buf.subarray(8 + len);
        if (op === 3) this.frame(4, m); else if (op === 2) s.destroy(); else if (m.evt === 'READY') { this.ready = true; this.push(); }
      }
    });
    s.on('error', () => {});
    s.on('close', () => { if (!open) return this.connect(i + 1); if (this.sock !== s) return; this.sock = null; this.ready = false; if (this.on) this.retry = setTimeout(() => this.connect(), 20000); });
  }
  frame(op, o) { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(8); h.writeUInt32LE(op, 0); h.writeUInt32LE(b.length, 4); this.sock?.write(Buffer.concat([h, b])); }
  push() {
    if (!this.ready) return;
    this.frame(1, { cmd: 'SET_ACTIVITY', nonce: String(Date.now()) + Math.random(), args: { pid: process.pid, activity: { details: TEXT[this.state], timestamps: { start: this.since }, assets: { large_image: SITE + 'icon.png', large_text: 'Reach Over' }, buttons: [{ label: 'Reach Over holen', url: SITE }] } } });
  }
}
module.exports = { Discord };
