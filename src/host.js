import { Peer } from 'peerjs';
import { PREFIX, ICE, newCode, prettyCode, peerOptions, MoveReader, preferH264, tuneSdp } from './shared.js';
const $ = (id) => document.getElementById(id);
const api = window.reach;
const SITE = 'https://chemistry7197.github.io/ReachOver/';
const RATE = { 720: 10e6, 1080: 22e6, 1440: 40e6 };
let sources = [], chosen = null, peer = null, stream = null, code = '', pending = null, guest = null;

const say = (t) => { $('status').textContent = t; };
const fail = (t) => { $('error').textContent = t || ''; };

async function loadSources() {
  $('reload').disabled = true;
  try { sources = await api.sources(); } catch (e) { fail('Fenster konnten nicht geladen werden.'); sources = []; }
  $('reload').disabled = false;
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
  api.boost();
  openPeer();
}

function openPeer() {
  code = newCode(); $('code').textContent = prettyCode(code); say('Verbinde mit der Vermittlung …');
  const p = (peer = new Peer(PREFIX + code, peerOptions()));
  p.on('open', () => { if (!guest) say('Bereit. Schick deinem Freund den Link oder den Code.'); });
  p.on('connection', onKnock);
  p.on('disconnected', () => { if (peer === p && !p.destroyed) { if (!guest) say('Vermittlung weg, versuche es erneut …'); setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 2000); } });
  p.on('error', (e) => {
    if (peer !== p) return;
    if (e.type === 'unavailable-id') { p.destroy(); openPeer(); }
    else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { if (!guest) say('Keine Verbindung zur Vermittlung. Prüfe dein Internet.'); }
  });
}

function onKnock(conn) {
  const hello = setTimeout(() => conn.close(), 10000);
  conn.on('data', (m) => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello' && !conn.seen) {
      conn.seen = true; clearTimeout(hello);
      if (guest || pending) { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 500); return; }
      pending = conn;
      $('who').textContent = String(m.name || '').trim().slice(0, 24) || 'Jemand';
      $('ask').hidden = false; $('yes').focus(); say('');
      api.attention();
    } else if (guest?.conn === conn) guest.signal(m);
  });
  conn.on('close', () => { clearTimeout(hello); if (pending === conn) closeAsk(); if (guest?.conn === conn && guest.pc.connectionState !== 'connected') dropGuest('Dein Freund ist weg.'); });
  conn.on('error', () => {});
}
function closeAsk() { pending = null; $('ask').hidden = true; if (!guest) say('Bereit. Schick deinem Freund den Link oder den Code.'); }

async function accept() {
  const conn = pending; if (!conn) return;
  const name = $('who').textContent;
  pending = null; $('ask').hidden = true;
  const pc = new RTCPeerConnection(ICE);
  const queue = []; let ready = false;
  const g = (guest = { conn, pc, name, prev: null });
  g.signal = async (m) => {
    try {
      if (m.t === 'answer' && !ready) {
        await pc.setRemoteDescription({ type: 'answer', sdp: tuneSdp(String(m.sdp), 8000) });
        ready = true; for (const c of queue) await pc.addIceCandidate(c);
      } else if (m.t === 'ice' && m.c) { if (ready) await pc.addIceCandidate(m.c); else if (queue.length < 100) queue.push(m.c); }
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
  pc.onicecandidate = (e) => { if (e.candidate) conn.send({ t: 'ice', c: e.candidate.toJSON() }); };
  let lost;
  pc.onconnectionstatechange = () => {
    if (guest !== g) return;
    clearTimeout(lost);
    if (pc.connectionState === 'connected') { say(name + ' ist dabei.'); $('guest').hidden = false; api.control($('ctl').checked); }
    if (pc.connectionState === 'disconnected') { api.input({ t: 'release' }); say('Verbindung wackelt …'); lost = setTimeout(() => dropGuest('Verbindung verloren.'), 8000); }
    if (pc.connectionState === 'failed') dropGuest('Es kam keine Verbindung zustande. Oft hilft ein anderes Netz oder kein VPN.');
  };
  const height = +$('quality').value, v = stream.getVideoTracks()[0];
  const tv = pc.addTransceiver(v, { direction: 'sendonly', streams: [stream], sendEncodings: [{ maxBitrate: RATE[height], maxFramerate: 60, priority: 'high', networkPriority: 'high', scaleResolutionDownBy: Math.max(1, (v.getSettings().height || height) / height) }] });
  preferH264(tv);
  const a = stream.getAudioTracks()[0];
  if (a) pc.addTransceiver(a, { direction: 'sendonly', streams: [stream] });
  const par = tv.sender.getParameters(); par.degradationPreference = 'maintain-framerate';
  tv.sender.setParameters(par).catch(() => {});
  say('Verbinde mit ' + name + ' …');
  await pc.setLocalDescription();
  conn.send({ t: 'offer', sdp: pc.localDescription.sdp });
  g.timer = setInterval(() => stats(g), 1000);
  g.giveUp = setTimeout(() => { if (guest === g && pc.connectionState !== 'connected') dropGuest('Es kam keine Verbindung zustande. Oft hilft ein anderes Netz oder kein VPN.'); }, 25000);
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

function dropGuest(msg) {
  const g = guest; if (!g) return;
  guest = null; clearInterval(g.timer); clearTimeout(g.giveUp); api.control(false);
  try { g.conn.send({ t: 'bye' }); } catch { /* schon zu */ }
  g.pc.close(); setTimeout(() => g.conn.close(), 300);
  $('guest').hidden = true; say((msg ? msg + ' ' : '') + 'Der Code gilt weiter.');
}
function stop() {
  dropGuest(); if (pending) { pending.close(); closeAsk(); }
  const p = peer; peer = null; setTimeout(() => p?.destroy(), 400);
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); stream = null;
  api.stop();
  $('setup').hidden = false; $('live').hidden = true; $('list').inert = false; $('reload').disabled = false; fail(); loadSources();
}

$('reload').onclick = loadSources; $('start').onclick = start; $('end').onclick = stop;
$('yes').onclick = accept;
$('no').onclick = () => { const c = pending; c?.send({ t: 'denied' }); setTimeout(() => c?.close(), 500); closeAsk(); };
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
