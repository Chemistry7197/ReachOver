// Vermittlung: bringt Host und Gast zusammen, ohne dass dafür schon eine Direktverbindung nötig ist.
// Jede Nachricht geht verschlüsselt über mehrere Server gleichzeitig; die erste Kopie zählt.
// Supabase und ntfy laufen über normales HTTPS (Port 443), das auch strenge Netze durchlassen.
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

class SupaLine extends Line { // Supabase Realtime: reiner Rundruf im Raum, es wird nichts gespeichert
  constructor(room, me, url, ...cb) { super(...cb); this.room = 'realtime:ro2-' + room; this.me = me; this.url = url; this.ref = 0; }
  socket() { return new WebSocket(this.url); }
  put(topic, event, payload) { this.ws.send(JSON.stringify({ topic, event, payload, ref: String(++this.ref), join_ref: '1' })); }
  hello() {
    this.put(this.room, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, private: false } });
    this.beat = setInterval(() => this.ws.readyState === 1 && this.put('phoenix', 'heartbeat', {}), 20000);
  }
  read(d) {
    let m; try { m = JSON.parse(d); } catch { return; }
    if (m.topic !== this.room) return;
    if (m.event === 'phx_reply' && !this.up) { if (m.payload?.status === 'ok') this.set(true); else this.ws.close(); }
    else if (m.event === 'phx_error' || m.event === 'phx_close') this.ws.close();
    else if (m.event === 'broadcast' && m.payload?.payload?.to === this.me) this.onData(String(m.payload.payload.text));
  }
  send(to, text) { this.put(this.room, 'broadcast', { type: 'broadcast', event: 'm', payload: { to, text } }); }
}

class NtfyLine extends Line { // ntfy.sh: normale Webanfragen, geht auch wo WebSockets gesperrt sind. Sparsam nutzen.
  constructor(room, me, url, ...cb) { super(...cb); this.room = room; this.me = me; this.url = url; this.backup = true; }
  topic(id) { return `${this.url}/ro2${this.room}${id}`; }
  async open() {
    if (this.dead) return;
    const stop = (this.stop = new AbortController()), slow = setTimeout(() => stop.abort(), 9000);
    try {
      const r = await fetch(this.topic(this.me) + '/json', { signal: stop.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += value; const rows = buf.split('\n'); buf = rows.pop();
        for (const row of rows) { let m; try { m = JSON.parse(row); } catch { continue; } if (m.event === 'open') { clearTimeout(slow); this.set(true); } else if (m.event === 'message') this.onData(m.message); }
      }
    } catch { /* neuer Versuch */ }
    clearTimeout(slow); this.set(false); this.again();
  }
  send(to, text) { fetch(this.topic(to) + '?cache=no&firebase=no', { method: 'POST', body: text }).then(async (r) => { if (!r.ok) this.error = r.status + ' ' + (await r.text()).slice(0, 120); }).catch((e) => { this.error = e.message; }); }
  close() { super.close(); setTimeout(() => this.stop?.abort(), 300); }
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

// Öffentlicher Schlüssel, darf im Code stehen. Das Projekt dient hier nur als Briefkasten.
const SUPA = 'wss://avysqgezyzopczzwodjo.supabase.co/realtime/v1/websocket?apikey=sb_publishable_eFAnYMPdObfqZVaZnsw34A_H3GDCHkj&vsn=1.0.0';
const WAYS = {
  supabase: (r, me, cb) => new SupaLine(r, me, SUPA, ...cb),
  ntfy: (r, me, cb) => new NtfyLine(r, me, 'https://ntfy.sh', ...cb),
  emqx: (r, me, cb) => new MqttLine(r, me, 'wss://broker.emqx.io:8084/mqtt', ...cb),
  hivemq: (r, me, cb) => new MqttLine(r, me, 'wss://broker.hivemq.com:8884/mqtt', ...cb),
};
const pack = async (o, S = CompressionStream, d = enc.encode(JSON.stringify(o))) => new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new S('deflate-raw'))).arrayBuffer());
const unpack = async (b) => JSON.parse(dec.decode(await pack(0, DecompressionStream, b)));

export class Signal {
  // me: 'host' oder zufällige Kennung des Gastes. only: nur diese Wege (für Tests)
  constructor(code, me, { onMessage, onState = () => {}, local = 0, only = '' }) {
    this.me = me; this.onMessage = onMessage; this.seen = new Set(); this.open = new Map(); this.heard = new Map(); this.lines = []; this.closed = false;
    this.ready = derive(code).then(({ room, key }) => {
      if (this.closed) return;
      this.key = key;
      const add = (name, make) => { const l = make(room, me, [(t) => this.read(t, l), () => onState(this.up)]); l.name = name; this.lines.push(l); };
      if (local) add('lokal', (r, m, cb) => new SupaLine(r, m, `ws://127.0.0.1:${local}`, ...cb));
      else for (const n in WAYS) if (!only || only.split(',').includes(n)) add(n, WAYS[n]);
    });
  }
  get up() { return this.lines.filter((l) => l.up).length; }
  get report() { return this.lines.map((l) => l.name + (l.up ? (l.error ? ' gestört' : ' ok') : ' blockiert')).join(', ') || 'nicht gestartet'; }
  async post(to, obj, n = 0) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, await pack(obj)));
    const all = new Uint8Array(12 + c.length); all.set(iv); all.set(c, 12); const text = b64(all);
    // Zuerst dort antworten, wo die Gegenseite zu hören war; bei Wiederholungen alle Wege nehmen
    let use = this.lines.filter((l) => l.up); this.size = Math.max(this.size || 0, text.length);
    if (n < 2) {
      const known = use.filter((l) => this.heard.get(to)?.has(l)); if (known.length) use = known;
      const main = use.filter((l) => !l.backup); if (main.length) use = main;
    }
    for (const l of use) try { l.send(to, text); } catch { /* nächster Versuch folgt */ }
  }
  // Wiederholt, bis die Gegenseite bestätigt. Ergebnis: true = angekommen, false = niemand da
  async send(to, m, tries = 10) {
    await this.ready; if (this.closed) return false;
    const i = randomId(), o = { i, f: this.me, m }; let n = 0;
    return new Promise((done) => {
      const go = () => { if (this.closed || n >= tries) { this.open.delete(i); return done(false); } this.post(to, o, n); this.open.set(i, { t: setTimeout(go, n ? 1200 : 700), done }); n++; };
      go();
    });
  }
  async read(text, line) {
    let o; try { const b = unb64(text); o = await unpack(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, this.key, b.slice(12)))); } catch { return; } // fremd oder kaputt
    if (this.closed || typeof o?.f !== 'string' || o.f === this.me) return;
    if (!this.heard.has(o.f)) this.heard.set(o.f, new Set()); this.heard.get(o.f).add(line);
    if (o.a) { const w = this.open.get(o.a); if (w) { clearTimeout(w.t); this.open.delete(o.a); w.done(true); } return; }
    if (typeof o.i !== 'string') return;
    this.post(o.f, { f: this.me, a: o.i });
    if (this.seen.has(o.i)) return; this.seen.add(o.i); if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-500));
    if (o.m && typeof o.m === 'object') this.onMessage(o.f, o.m);
  }
  // Letzte Nachrichten noch rausgehen lassen
  close(wait = 1500) { setTimeout(() => { this.closed = true; for (const w of this.open.values()) { clearTimeout(w.t); w.done(false); } this.open.clear(); this.lines.forEach((l) => l.close()); }, wait); }
}
