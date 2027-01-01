// Gemeinsames von Host und Gast: Vermittlung, Code-Format, Nachrichtenformat.
export const PREFIX = 'reachover-v1-';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // ohne 0/O und 1/I

export const ICE = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    // Öffentliches PeerJS-Relay: nur Notlösung, wenn keine Direktverbindung geht.
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ],
  bundlePolicy: 'max-bundle',
};

export function newCode() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return [...r].map((n) => ALPHABET[n % 32]).join('');
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^2-9A-HJ-NP-Z]/g, '').slice(0, 8);
export const prettyCode = (c) => (c.length > 4 ? c.slice(0, 4) + '-' + c.slice(4) : c);

// Nur für Tests: #signal=9000 nutzt einen Vermittlungsserver auf diesem Rechner.
export function peerOptions() {
  const m = /signal=(\d{2,5})/.exec(location.hash);
  const base = { debug: 1, config: ICE };
  return m ? { ...base, host: '127.0.0.1', port: +m[1], path: '/', secure: false } : base;
}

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
