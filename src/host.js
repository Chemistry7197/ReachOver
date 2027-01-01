import { Signal } from './signal.js';
import { newCode, prettyCode, localPort, onlyWays, rtcConfig, loadRelay, batcher, ways, MoveReader, preferH264, tuneSdp, presence, discordOn } from './shared.js';
const $ = (id) => document.getElementById(id);
const api = window.reach;
const SITE = 'https://chemistry7197.github.io/ReachOver/';
const RATE = { 720: 10e6, 1080: 22e6, 1440: 40e6 };
let sources = [], chosen = null, sig = null, stream = null, code = '', pending = null, guest = null;

const say = (t) => { $('status').textContent = t; };
const showState = () => presence(guest?.pc.connectionState === 'connected' ? 'guest' : stream ? 'share' : 'idle');
const fail = (t) => { $('error').textContent = t || ''; };

async function loadSources() {
  $('reload').disabled = true;
  try { if (!$('list').children.length) { sources = await api.sources(false); draw(); } sources = await api.sources(true); } catch (e) { fail('Fenster konnten nicht geladen werden.'); sources = []; }
  $('reload').disabled = false;
  draw();
  if (!sources.length && !stream) setTimeout(() => { if (!sources.length && !stream) loadSources(); }, 1200); // Windows liefert direkt nach dem Start manchmal noch nichts
}
function draw() {
  if (chosen && !sources.some((s) => s.id === chosen.id)) chosen = null;
  const order = (s) => (s.kind === 'screen' ? 0 : 1);
  $('list').replaceChildren(...sources.sort((a, b) => order(a) - order(b)).map((s) => {
    const b = document.createElement('button'), n = document.createElement('span');
    b.className = 'src'; b.dataset.id = s.id; b.title = s.name; n.textContent = s.name;
    let pic;
    if (s.thumb) { pic = new Image(); pic.src = s.thumb; pic.alt = ''; } else { pic = document.createElement('i'); pic.className = 'no'; }
    b.append(pic, n); b.onclick = () => choose(s);
    return b;
  }));
  mark();
}
function mark() {
  for (const b of $('list').children) b.setAttribute('aria-pressed', String(b.dataset.id === chosen?.id));
  $('start').disabled = !chosen;
}
function choose(s) {
  if (stream) return;
  chosen = s; mark();
  $('hint').textContent = s.kind === 'screen'
    ? 'Achtung: Beim ganzen Bildschirm sieht und steuert dein Freund alles auf deinem PC. Nimm das nur bei Leuten, denen du vertraust.'
    : 'Dein Freund sieht nur dieses Fenster. Seine Maus und Tastatur wirken nur, solange es vorne ist.';
}

async function start() {
  fail(); $('start').disabled = true;
  try {
    await api.select({ id: chosen.id, display: chosen.display });
    const video = { frameRate: { ideal: 60, max: 60 } };
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if ($('audio').checked) {
      // Ohne Tonausgabe am PC klappt die Aufnahme mit Ton nicht, dann eben ohne.
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video, audio }); } catch (e) { console.warn('ohne Ton', e); }
    }
    stream ||= await navigator.mediaDevices.getDisplayMedia({ video, audio: false });
  } catch (e) {
    stream = null; $('start').disabled = false;
    return fail('Die Aufnahme ging nicht an. Ist das Spiel minimiert? Hol es nach vorne und lade die Liste neu.');
  }
  const v = stream.getVideoTracks()[0];
  v.contentHint = 'motion';
  v.onended = () => { stop(); fail('Die Weitergabe ist zu Ende, weil das Fenster geschlossen wurde.'); };
  const a = stream.getAudioTracks()[0]; if (a) a.contentHint = 'music';
  $('setup').hidden = true; $('live').hidden = false; $('list').inert = true; $('reload').disabled = true;
  api.boost(); showState();
  openSignal(); loadRelay();
}

function openSignal() {
  code = (/testcode=([2-9A-HJ-NP-Z]{8})/.exec(location.hash) || [])[1] || newCode(); // testcode: nur für automatische Tests
  $('code').textContent = prettyCode(code); say('Verbinde mit der Vermittlung …');
  const s = (sig = new Signal(code, 'host', {
    local: localPort(), only: onlyWays(), onMessage: (from, m) => { if (sig === s) onSignal(from, m); },
    onState: (n) => { if (sig === s && !guest && !pending) say(n ? READY : 'Vermittlung weg, verbinde neu …'); },
  }));
  setTimeout(() => { if (sig === s && !s.up) { console.warn(s.report); say('Kein Internet? Ich versuche es weiter …'); }; }, 12000);
}
const READY = 'Bereit. Schick deinem Freund den Link oder den Code.';

async function onSignal(from, m) {
  const s = sig;
  if (m.t === 'hello') {
    if (guest?.from === from || pending?.from === from) return;
    // Ist der bisherige Gast gar nicht mehr da (Seite neu geladen), macht er Platz.
    const old = guest?.pc.connectionState === 'connected' ? null : guest?.from || pending?.from;
    if (old && !(await s.send(old, { t: 'ping' }, 3)) && sig === s) { if (guest?.from === old && guest.pc.connectionState !== 'connected') dropGuest(); if (pending?.from === old) closeAsk(); }
    if (sig !== s) return;
    if (guest || pending) return s.send(from, { t: 'busy' });
    // Nur fragen, wenn der Gast wirklich gerade wartet. Server können alte Anfragen nachliefern.
    if (!(await s.send(from, { t: 'wait' }, 4)) || sig !== s || guest || pending) return;
    pending = { from, timer: setTimeout(closeAsk, 180000) };
    $('who').textContent = String(m.name || '').trim().slice(0, 24) || 'Jemand';
    $('ask').hidden = false; $('yes').focus(); say('');
    api.attention();
  } else if (m.t === 'bye') {
    if (pending?.from === from) closeAsk();
    if (guest?.from === from) dropGuest('Dein Freund ist weg.');
  } else if (guest?.from === from) guest.signal(m);
}
function closeAsk() { clearTimeout(pending?.timer); pending = null; $('ask').hidden = true; if (!guest) say(READY); }

async function accept() {
  if (!pending) return;
  const { from, timer } = pending, name = $('who').textContent;
  clearTimeout(timer); pending = null; $('ask').hidden = true;
  say('Verbinde mit ' + name + ' …');
  await loadRelay(); if (!stream || guest) return;
  const pc = new RTCPeerConnection(rtcConfig());
  const queue = []; let ready = false, was = false, restarts = 0;
  const g = (guest = { from, pc, name, prev: null, tell: (m) => sig?.send(from, m) });
  const add = (c) => pc.addIceCandidate(c).catch(() => {});
  const offer = async (restart) => { await pc.setLocalDescription(restart ? await pc.createOffer({ iceRestart: true }) : undefined); g.tell({ t: 'offer', sdp: pc.localDescription.sdp }); };
  g.signal = async (m) => {
    try {
      if (m.t === 'answer' && pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: tuneSdp(String(m.sdp), 8000) });
        ready = true; for (const c of queue.splice(0)) await add(c);
      } else if (m.t === 'ice' && Array.isArray(m.c)) for (const c of m.c.slice(0, 60)) { if (ready) await add(c); else if (queue.length < 200) queue.push(c); }
    } catch (e) { console.error(e); }
  };
  // Tasten zuverlässig, Bewegung ohne Warten auf verlorene Pakete.
  const ctl = (g.ctl = pc.createDataChannel('ctl'));
  const move = pc.createDataChannel('move', { ordered: false, maxRetransmits: 0 });
  move.binaryType = 'arraybuffer';
  const reader = new MoveReader();
  const may = () => guest === g && $('ctl').checked;
  move.onmessage = (e) => { const d = reader.read(e.data); if (d && may()) api.input({ t: 'move', ...d }); };
  ctl.onopen = () => tell();
  ctl.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'ping') return ctl.send(JSON.stringify({ t: 'pong', at: m.at }));
    if (may() && ['key', 'btn', 'wheel', 'abs', 'release'].includes(m.t)) api.input(m);
  };
  const push = batcher((c) => g.tell({ t: 'ice', c }));
  pc.onicecandidate = (e) => {
    const c = e.candidate; if (!c) return;
    push(c.toJSON());
    // Router bitten, genau diesen Anschluss durchzulassen. Hilft, wenn der Gast z. B. im Mobilfunk ist.
    if (c.type === 'host' && c.protocol === 'udp' && /^\d+\.\d+\.\d+\.\d+$/.test(c.address || '')) api.openPort(c.address, c.port).then((ip) => {
      if (ip && guest === g) push({ candidate: `candidate:77 1 udp 1677729535 ${ip} ${c.port} typ srflx raddr ${c.address} rport ${c.port}`, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex });
    }).catch(() => {});
  };
  // Bei Aussetzern neuen Weg suchen statt gleich aufzugeben
  let lost = 0, retry;
  const t0 = Date.now();
  const giveUp = async (text) => { if (guest === g) { const w = await ways(pc); console.warn(text, w); dropGuest(text, w); } };
  const again = () => { if (guest === g && pc.connectionState !== 'connected' && restarts < 4) { restarts++; offer(true).catch(console.error); retry = setTimeout(again, 5000); } };
  g.timer2 = setInterval(() => {
    if (pc.connectionState === 'connected') return;
    if (was ? Date.now() - lost > 20000 : Date.now() - t0 > 25000) giveUp(was ? 'Verbindung verloren.' : 'Das hat nicht geklappt.');
  }, 500);
  pc.onconnectionstatechange = () => {
    if (guest !== g) return;
    const st = pc.connectionState;
    if (st === 'connected') { clearTimeout(retry); restarts = 0; was = true; say(name + ' ist dabei.'); $('guest').hidden = false; api.control($('ctl').checked); showState(); }
    if (st === 'disconnected') { lost = Date.now(); api.input({ t: 'release' }); say('Verbindung wackelt, suche neuen Weg …'); clearTimeout(retry); retry = setTimeout(again, 1000); }
    if (st === 'failed') { lost ||= Date.now(); clearTimeout(retry); again(); }
  };
  const height = +$('quality').value, v = stream.getVideoTracks()[0];
  const tv = pc.addTransceiver(v, { direction: 'sendonly', streams: [stream], sendEncodings: [{ maxBitrate: RATE[height], maxFramerate: 60, priority: 'high', networkPriority: 'high', scaleResolutionDownBy: Math.max(1, (v.getSettings().height || height) / height) }] });
  preferH264(tv);
  const a = stream.getAudioTracks()[0];
  if (a) pc.addTransceiver(a, { direction: 'sendonly', streams: [stream] });
  const par = tv.sender.getParameters(); par.degradationPreference = 'maintain-framerate';
  tv.sender.setParameters(par).catch(() => {});
  say('Verbinde mit ' + name + ' …');
  await offer();
  g.timer = setInterval(() => stats(g), 1000);
}

let ctlState = 'off';
function tell() {
  if (guest?.ctl?.readyState === 'open') guest.ctl.send(JSON.stringify({ t: 'state', s: $('ctl').checked ? ctlState : 'off' }));
}
async function stats(g) {
  const r = await g.pc.getStats(); if (guest !== g) return;
  let out, pair, codec; const all = new Map(); r.forEach((s) => all.set(s.id, s));
  for (const s of all.values()) {
    if (s.type === 'outbound-rtp' && s.kind === 'video') out = s;
    if (s.type === 'transport' && s.selectedCandidatePairId) pair = all.get(s.selectedCandidatePairId);
  }
  if (!out) return;
  codec = all.get(out.codecId)?.mimeType?.slice(6) || '';
  const p = g.prev; g.prev = out;
  $('s-fps').textContent = `${out.frameWidth || 0}×${out.frameHeight || 0}, ${Math.round(out.framesPerSecond || 0)} FPS`;
  let encMs = 0;
  if (p) {
    $('s-rate').textContent = ((out.bytesSent - p.bytesSent) * 8 / (out.timestamp - p.timestamp) / 1000).toFixed(1) + ' Mbit/s';
    encMs = (out.totalEncodeTime - p.totalEncodeTime) / Math.max(1, out.framesEncoded - p.framesEncoded) * 1000;
  }
  $('s-enc').textContent = `${out.powerEfficientEncoder ? 'Grafikkarte' : 'Prozessor'} (${codec}, ${encMs.toFixed(0)} ms)`;
  $('s-enc').title = out.encoderImplementation || '';
  if (pair) {
    $('s-ping').textContent = Math.round((pair.currentRoundTripTime || 0) * 1000) + ' ms';
    const relay = [pair.localCandidateId, pair.remoteCandidateId].some((i) => all.get(i)?.candidateType === 'relay');
    $('s-way').textContent = relay ? 'Umweg über Relay' : 'direkt';
  }
  if (g.ctl.readyState === 'open') g.ctl.send(JSON.stringify({ t: 'enc', ms: encMs }));
}

function dropGuest(msg, why) {
  const g = guest; if (!g) return;
  guest = null; clearInterval(g.timer); clearInterval(g.timer2); api.control(false); api.closePorts();
  g.tell(why ? { t: 'fail', why } : { t: 'bye' });
  g.pc.close();
  $('guest').hidden = true; say((msg ? msg + ' ' : '') + 'Der Code gilt weiter.'); showState();
}
function stop() {
  dropGuest(); if (pending) { sig.send(pending.from, { t: 'bye' }); closeAsk(); }
  sig?.close(); sig = null;
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); stream = null;
  api.stop(); showState();
  $('setup').hidden = false; $('live').hidden = true; $('list').inert = false; $('reload').disabled = false; fail(); loadSources();
}

$('dc').checked = discordOn(); $('dc').onchange = () => { discordOn($('dc').checked); showState(); }; showState();
$('reload').onclick = loadSources; $('start').onclick = start; $('end').onclick = stop;
$('yes').onclick = accept;
$('no').onclick = () => { if (pending) sig.send(pending.from, { t: 'denied' }); closeAsk(); };
$('kick').onclick = () => dropGuest('Getrennt.');
$('ctl').onchange = () => { api.control($('ctl').checked); tell(); };
$('copy').onclick = () => { api.copy(prettyCode(code)); $('copy').textContent = 'Kopiert'; setTimeout(() => ($('copy').textContent = 'Code kopieren'), 1500); };
$('link').onclick = () => { api.copy(SITE + '#' + prettyCode(code)); $('link').textContent = 'Kopiert'; setTimeout(() => ($('link').textContent = 'Link kopieren'), 1500); };
$('join').onclick = () => { if (!stream || confirm('Deine Weitergabe wird dabei beendet. Weiter?')) location.href = 'client.html' + location.hash; };
api.onPanic(() => { if (stream) { stop(); fail('Alles gestoppt.'); } });
api.onControlState((s, detail) => {
  console.log('Steuerung:', s, detail);
  ctlState = s; tell();
  if (guest?.pc.connectionState === 'connected') say({ ok: guest.name + ' spielt gerade.', background: 'Steuerung pausiert: Klick wieder ins Spiel, damit ' + guest.name + ' steuern kann.', gone: 'Das Spielfenster ist zu.', off: guest.name + ' schaut nur zu.' }[s] || '');
});
api.hotkey().then((ok) => { if (!ok) $('hk').textContent = 'hier „Weitergabe beenden“ klicken (Tastenkürzel ist belegt)'; });
loadSources();
fetch(SITE + 'version.json', { cache: 'no-store' }).then((r) => r.json()).then(({ version }) => {
  const n = (v) => String(v).split('.').reduce((a, x) => a * 1000 + +x, 0);
  api.version().then((v) => { if (n(version) > n(v)) { $('update').hidden = false; $('update').textContent = `Version ${version} holen`; } });
}).catch(() => {});
$('update').onclick = () => api.update();
