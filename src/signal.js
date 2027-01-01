// Vermittlung: bringt Host und Gast zusammen, ohne dass dafür schon eine Direktverbindung nötig ist.
// Jede Nachricht geht verschlüsselt über mehrere öffentliche Server gleichzeitig; die erste Kopie zählt.
// Der Schlüssel entsteht aus dem Code, die Server sehen also weder Code noch Inhalt.
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const randomId = (n = 8) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function derive(code) {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('reach-over-2'), iterations: 150000 }, base, 384);
  return { room: hex(bits.slice(0, 16)), key: await crypto.subtle.importKey('raw', bits.slice(16, 48), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}

// Gemeinsames Verhalten: verbinden, am Leben halten, bei Abbruch neu verbinden
class Line {
  constructor(onData, onState) { this.onData = onData; this.onState = onState; this.up = false; this.dead = false; this.tries = 0; queueMicrotask(() => this.open()); }
  open() {
    if (this.dead) return;
    let ws; try { ws = this.ws = this.socket(); } catch { return this.again(); }
    ws.binaryType = 'arraybuffer';
    const slow = setTimeout(() => { if (!this.up) ws.close(); }, 9000);
    ws.onopen = () => this.hello();
    ws.onmessage = (e) => { if (this.ws === ws) this.read(e.data); };
    ws.onclose = () => { clearTimeout(slow); clearInterval(this.beat); if (this.ws !== ws) return; this.set(false); this.again(); };
    ws.onerror = () => {};
  }
  again() { if (!this.dead) this.retry = setTimeout(() => this.open(), Math.min(8000, 500 * 2 ** this.tries++)); }
  set(up) { if (up) this.tries = 0; if (up !== this.up) { this.up = up; this.onState(); } }
  close() { this.dead = true; clearTimeout(this.retry); clearInterval(this.beat); const ws = this.ws; setTimeout(() => ws?.close(), 300); }
}

class PeerLine extends Line { // PeerJS-Server, leitet Nachrichten zwischen zwei Kennungen weiter
  constructor(room, me, url, ...cb) { super(...cb); this.room = room; this.me = me; this.url = url; }
  name(id) { return 'ro2-' + this.room + '-' + id; }
  socket() { return new WebSocket(`${this.url}?key=peerjs&id=${this.name(this.me)}&token=${(this.token ||= randomId())}&version=1.5.5`); }
  hello() { this.beat = setInterval(() => this.ws.readyState === 1 && this.ws.send('{"type":"HEARTBEAT"}'), 5000); }
  read(d) { let m; try { m = JSON.parse(d); } catch { return; } if (m.type === 'OPEN') this.set(true); else if (m.type === 'OFFER' && typeof m.payload === 'string') this.onData(m.payload); }
  send(to, text) { this.ws.send(JSON.stringify({ type: 'OFFER', dst: this.name(to), payload: text })); }
}

class MqttLine extends Line { // öffentlicher MQTT-Server, sehr kleiner Client (nur QoS 0)
  constructor(room, me, url, ...cb) { super(...cb); this.room = room; this.me = me; this.url = url; }
  topic(id) { return `reachover2/${this.room}/${id}`; }
  socket() { this.buf = new Uint8Array(0); return new WebSocket(this.url, 'mqtt'); }
  packet(type, ...parts) {
    const body = []; for (const p of parts) if (typeof p === 'string') { const b = enc.encode(p); body.push(b.length >> 8, b.length & 255, ...b); } else body.push(...p);
    const len = []; let n = body.length; do { let x = n % 128; n = n >> 7; if (n) x |= 128; len.push(x); } while (n);
    this.ws.send(new Uint8Array([type, ...len, ...body]));
  }
  hello() { this.packet(0x10, 'MQTT', [4, 2, 0, 30], 'ro' + randomId()); }
  read(d) {
    const b = new Uint8Array(this.buf.length + d.byteLength); b.set(this.buf); b.set(new Uint8Array(d), this.buf.length);
    let at = 0;
    for (;;) {
      let len = 0, mul = 1, i = at + 1, x = 128;
      while (x & 128 && i < b.length && i < at + 5) { x = b[i++]; len += (x & 127) * mul; mul *= 128; }
      if (x & 128 || i + len > b.length) break;
      const type = b[at] >> 4, body = b.subarray(i, i + len); at = i + len;
      if (type === 2) { if (body[1]) return this.ws.close(); this.packet(0x82, [0, 1], this.topic(this.me), [0]); this.beat = setInterval(() => this.ws.readyState === 1 && this.packet(0xc0), 20000); }
      else if (type === 9) this.set(true);
      else if (type === 3) this.onData(dec.decode(body.subarray(2 + (body[0] << 8) + body[1])));
    }
    this.buf = b.slice(at);
  }
  send(to, text) { this.packet(0x30, this.topic(to), enc.encode(text)); }
}

export class Signal {
  // me: 'host' oder zufällige Kennung des Gastes
  constructor(code, me, { onMessage, onState = () => {}, local = 0 }) {
    this.me = me; this.onMessage = onMessage; this.seen = new Set(); this.open = new Map(); this.lines = []; this.closed = false;
    this.ready = derive(code).then(({ room, key }) => {
      if (this.closed) return;
      this.key = key;
      const cb = [(t) => this.read(t), () => onState(this.up)];
      this.lines = local ? [new PeerLine(room, me, `ws://127.0.0.1:${local}/peerjs`, ...cb)] : [
        new PeerLine(room, me, 'wss://0.peerjs.com/peerjs', ...cb),
        new MqttLine(room, me, 'wss://broker.emqx.io:8084/mqtt', ...cb),
        new MqttLine(room, me, 'wss://broker.hivemq.com:8884/mqtt', ...cb),
      ];
    });
  }
  get up() { return this.lines.filter((l) => l.up).length; }
  async post(to, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(obj))));
    const all = new Uint8Array(12 + c.length); all.set(iv); all.set(c, 12); const text = b64(all);
    for (const l of this.lines) if (l.up) try { l.send(to, text); } catch { /* nächster Versuch folgt */ }
  }
  // Wiederholt, bis die Gegenseite bestätigt. Ergebnis: true = angekommen, false = niemand da
  async send(to, m, tries = 10) {
    await this.ready; if (this.closed) return false;
    const i = randomId(), o = { i, f: this.me, m }; let n = 0;
    return new Promise((done) => {
      const go = () => { if (this.closed || n >= tries) { this.open.delete(i); return done(false); } this.post(to, o); this.open.set(i, { t: setTimeout(go, n ? 1200 : 700), done }); n++; };
      go();
    });
  }
  async read(text) {
    let o; try { const b = unb64(text); o = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, this.key, b.slice(12)))); } catch { return; } // fremd oder kaputt
    if (this.closed || typeof o?.f !== 'string' || o.f === this.me) return;
    if (o.a) { const w = this.open.get(o.a); if (w) { clearTimeout(w.t); this.open.delete(o.a); w.done(true); } return; }
    if (typeof o.i !== 'string') return;
    this.post(o.f, { f: this.me, a: o.i });
    if (this.seen.has(o.i)) return; this.seen.add(o.i); if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-500));
    if (o.m && typeof o.m === 'object') this.onMessage(o.f, o.m);
  }
  // Letzte Nachrichten noch rausgehen lassen
  close(wait = 1500) { setTimeout(() => { this.closed = true; for (const w of this.open.values()) { clearTimeout(w.t); w.done(false); } this.open.clear(); this.lines.forEach((l) => l.close()); }, wait); }
}
