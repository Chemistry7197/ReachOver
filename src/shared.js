// Gemeinsames von Host und Gast: Vermittlung, Code-Format, Nachrichtenformat.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // ohne 0/O und 1/I

const STUN = { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] };
const save = { get: () => { try { return JSON.parse(localStorage.getItem('ro-relay')) || null; } catch { return null; } }, set: (v) => { try { localStorage.setItem('ro-relay', JSON.stringify(v)); } catch { /* privat */ } } };
// Eigener Ausweichserver (TURN), falls jemand einen eingetragen hat. Einer von beiden reicht.
export const relay = save;
export function rtcConfig() {
  const r = save.get();
  return { iceServers: r?.url ? [STUN, { urls: r.url, username: r.user || '', credential: r.pass || '' }] : [STUN], bundlePolicy: 'max-bundle', iceCandidatePoolSize: 1 };
}
export function relayForm(root) {
  const f = Object.fromEntries(['url', 'user', 'pass'].map((k) => [k, root.querySelector(`[name=${k}]`)])), r = save.get() || {};
  for (const k in f) { f[k].value = r[k] || ''; f[k].onchange = () => { let url = f.url.value.trim(); if (url && !/^turns?:/.test(url)) url = f.url.value = 'turn:' + url; save.set(url ? { url, user: f.user.value.trim(), pass: f.pass.value.trim() } : null); }; }
}
export const localPort = () => +(/signal=(\d{2,5})/.exec(location.hash) || [])[1] || 0; // nur für Tests
export const onlyWays = () => (/wege=([a-z,]+)/.exec(location.hash) || [])[1] || ''; // nur für Tests

// Sammelt Wege (ICE-Kandidaten) kurz und schickt sie gebündelt
export function batcher(send) {
  let list = [], t = 0;
  return (c) => { list.push(c); t ||= setTimeout(() => { send(list); list = []; t = 0; }, 60); };
}
// Kurzbeschreibung fürs Fehlersuchen, z. B. "du: lokal+router, Freund: lokal"
export async function ways(pc) {
  const n = { host: 'lokal', srflx: 'router', prflx: 'router', relay: 'server' }, l = new Set(), r = new Set();
  try { (await pc.getStats()).forEach((s) => { if (s.type === 'local-candidate') l.add(n[s.candidateType]); if (s.type === 'remote-candidate') r.add(n[s.candidateType]); }); } catch { /* zu */ }
  const t = (s) => [...s].join('+') || 'nichts'; return `du: ${t(l)}, Gegenseite: ${t(r)}`;
}

export function newCode() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return [...r].map((n) => ALPHABET[n % 32]).join('');
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^2-9A-HJ-NP-Z]/g, '').slice(0, 8);
export const prettyCode = (c) => (c.length > 4 ? c.slice(0, 4) + '-' + c.slice(4) : c);

// Mausbewegung als laufende Summe: geht ein Paket verloren, holt das nächste es nach.
// [u32 Nummer][i32 Summe X][i32 Summe Y]
export function packMove(seq, x, y) {
  const d = new DataView(new ArrayBuffer(12));
  d.setUint32(0, seq); d.setInt32(4, x); d.setInt32(8, y);
  return d.buffer;
}
export class MoveReader {
  constructor() { this.seq = 0; this.x = 0; this.y = 0; }
  read(buf) {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength !== 12) return null;
    const d = new DataView(buf), seq = d.getUint32(0);
    if (seq <= this.seq) return null; // überholt
    const x = d.getInt32(4), y = d.getInt32(8);
    const out = { dx: x - this.x, dy: y - this.y };
    this.seq = seq; this.x = x; this.y = y;
    return out;
  }
}

// H.264 zuerst: das kann praktisch jede Grafikkarte in Hardware.
export function preferH264(transceiver) {
  const caps = RTCRtpReceiver.getCapabilities('video');
  if (!caps || !transceiver.setCodecPreferences) return;
  const rank = (c) => {
    if (c.mimeType !== 'video/H264') return 2;
    return /packetization-mode=1/.test(c.sdpFmtpLine || '') ? 0 : 1;
  };
  try { transceiver.setCodecPreferences([...caps.codecs].sort((a, b) => rank(a) - rank(b))); } catch { /* Standard behalten */ }
}

// Startet gleich scharf statt sich sekundenlang hochzutasten; Ton in Stereo.
export function tuneSdp(sdp, startKbps) {
  const ids = (re) => [...sdp.matchAll(re)].map((m) => m[1]);
  for (const id of ids(/a=rtpmap:(\d+) (?:H264|VP8|VP9|AV1)\/90000/g)) {
    const add = `x-google-start-bitrate=${startKbps}`;
    const re = new RegExp(`(a=fmtp:${id} [^\\r\\n]*)`);
    sdp = re.test(sdp) ? sdp.replace(re, `$1;${add}`) : sdp.replace(new RegExp(`(a=rtpmap:${id} [^\\r\\n]*)`), `$1\r\na=fmtp:${id} ${add}`);
  }
  for (const id of ids(/a=rtpmap:(\d+) opus\/48000\/2/g)) {
    sdp = sdp.replace(new RegExp(`(a=fmtp:${id} [^\\r\\n]*)`), '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=160000');
  }
  return sdp;
}

// Discord-Anzeige, nur in der Windows-App. Abschaltbar.
export const discordOn = (v) => { try { if (v !== undefined) localStorage.setItem('ro-discord', v ? '1' : '0'); return localStorage.getItem('ro-discord') !== '0'; } catch { return true; } };
export const presence = (state) => window.presence?.(discordOn(), state);
