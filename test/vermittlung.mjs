// Prüft jeden Vermittlungsweg einzeln übers echte Internet, mit Nachrichten in echter Größe
import { chromium, webkit } from 'playwright-core'; import { build } from 'esbuild';
const js = (await build({ stdin: { contents: "import { Signal, randomId } from './src/signal.js'; import { newCode } from './src/shared.js'; Object.assign(window, { Signal, randomId, newCode });", resolveDir: '.' }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
let bad = 0;
for (const [browser, type] of [['Chrome', chromium], ['Safari', webkit]]) {
const b = await type.launch(), p = await b.newPage(); await p.goto('https://chemistry7197.github.io/ReachOver/'); await p.addScriptTag({ content: js });
for (const way of ['supabase', 'ntfy', 'emqx', 'hivemq']) {
  const r = await p.evaluate(async (only) => {
    const pc = new RTCPeerConnection(); pc.addTransceiver('video'); pc.addTransceiver('audio'); pc.createDataChannel('x'); const sdp = (await pc.createOffer()).sdp; pc.close();
    const code = newCode(), t = performance.now(), got = [];
    const h = new Signal(code, 'host', { only, onMessage: (f, m) => { got.push(m.t); if (m.t === 'hello') h.send(f, { t: 'offer', sdp }); } });
    const res = await new Promise((done) => { const g = new Signal(code, randomId(), { only, onMessage: (_f, m) => done({ fehler: h.lines[0]?.error, ok: m.sdp === sdp, ms: Math.round(performance.now() - t), sdp: sdp.length, gesendet: h.size }), onState: (n) => n && !got.length && g.send('host', { t: 'hello' }) }); setTimeout(() => done({ ok: false, h: h.report, g: g.report, fehler: h.lines[0]?.error || g.lines[0]?.error }), 15000); });
    h.close(0); return res;
  }, way);
  console.log(browser, way, JSON.stringify(r)); if (!r.ok) { if (way === 'supabase') bad++; else console.log('::warning::' + way + ' antwortet nicht'); }
}
await b.close();
}
for (const [browser, type] of [['Chrome', chromium], ['Safari', webkit]]) { // Ausweichserver: nur über ihn verbinden
  const b = await type.launch(), p = await b.newPage(); await p.goto('https://chemistry7197.github.io/ReachOver/');
  const r = await p.evaluate(async () => {
    const { iceServers = [] } = await (await fetch('https://avysqgezyzopczzwodjo.supabase.co/functions/v1/relay')).json().catch(() => ({})); if (!iceServers.length) return { fehlt: 'Dienst oder Zugangsdaten fehlen noch' };
    const c = { iceServers, iceTransportPolicy: 'relay' }, a = new RTCPeerConnection(c), z = new RTCPeerConnection(c), t = performance.now(), err = [];
    a.onicecandidateerror = (e) => err.push(e.errorCode + ' ' + e.errorText); a.onicecandidate = (e) => e.candidate && z.addIceCandidate(e.candidate); z.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate);
    const d = a.createDataChannel('x'), open = new Promise((k) => { d.onopen = () => k(true); setTimeout(() => k(false), 12000); });
    await a.setLocalDescription(); await z.setRemoteDescription(a.localDescription); await z.setLocalDescription(); await a.setRemoteDescription(z.localDescription);
    return { ok: await open, ms: Math.round(performance.now() - t), err: [...new Set(err)].slice(0, 3) };
  });
  console.log('Ausweichserver', browser, JSON.stringify(r)); if (!r.ok) console.log('::warning::Ausweichserver geht nicht'); await b.close();
}
{ // Alte gespeicherte Seite muss sich selbst erneuern und den Code behalten
  const fs = await import('node:fs'); const html = fs.readFileSync('web/index.html', 'utf8'), v = JSON.parse(fs.readFileSync('web/version.json'));
  const b = await chromium.launch(), p = await b.newPage(); let n = 0;
  await p.route('https://test.example/**', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('version.json')) return r.fulfill({ json: v }); n++; r.fulfill({ contentType: 'text/html', body: u.searchParams.get('v') ? html : html.replaceAll(v.web, 'alt') }); });
  await p.goto('https://test.example/ReachOver/#ABCD-2345'); await p.waitForURL('**/?v=' + v.web + '#ABCD-2345', { timeout: 5000 }); await p.waitForTimeout(1500);
  const ok = n === 2 && (await p.inputValue('#code')) === 'ABCD-2345'; console.log('Selbst-Aktualisierung:', ok, 'Ladevorgänge', n); if (!ok) bad++; await b.close();
}
process.exit(bad ? 1 : 0);
