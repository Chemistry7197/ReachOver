// Prüft jeden Vermittlungsweg einzeln übers echte Internet, mit Nachrichten in echter Größe
import { chromium } from 'playwright-core'; import { build } from 'esbuild';
const js = (await build({ stdin: { contents: "import { Signal, randomId } from './src/signal.js'; import { newCode } from './src/shared.js'; Object.assign(window, { Signal, randomId, newCode });", resolveDir: '.' }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const b = await chromium.launch(), p = await b.newPage(); await p.goto('https://chemistry7197.github.io/ReachOver/'); await p.addScriptTag({ content: js });
let bad = 0;
for (const way of ['supabase', 'ntfy', 'emqx', 'hivemq']) {
  const r = await p.evaluate(async (only) => {
    const pc = new RTCPeerConnection(); pc.addTransceiver('video'); pc.addTransceiver('audio'); pc.createDataChannel('x'); const sdp = (await pc.createOffer()).sdp; pc.close();
    const code = newCode(), t = performance.now(), got = [];
    const h = new Signal(code, 'host', { only, onMessage: (f, m) => { got.push(m.t); if (m.t === 'hello') h.send(f, { t: 'offer', sdp }); } });
    const res = await new Promise((done) => { const g = new Signal(code, randomId(), { only, onMessage: (_f, m) => done({ fehler: h.lines[0]?.error, ok: m.sdp === sdp, ms: Math.round(performance.now() - t), sdp: sdp.length, gesendet: h.size }), onState: (n) => n && !got.length && g.send('host', { t: 'hello' }) }); setTimeout(() => done({ ok: false, h: h.report, g: g.report, fehler: h.lines[0]?.error || g.lines[0]?.error }), 15000); });
    h.close(0); return res;
  }, way);
  console.log(way, JSON.stringify(r)); if (!r.ok) { if (way === 'supabase') bad++; else console.log('::warning::' + way + ' antwortet nicht'); }
}
await b.close(); process.exit(bad ? 1 : 0);
