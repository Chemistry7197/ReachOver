import { Signal, randomId } from './signal.js';
import { cleanCode, prettyCode, localPort, onlyWays, rtcConfig, loadRelay, batcher, ways, packMove, presence } from './shared.js';
const $ = (id) => document.getElementById(id);
const video = $('video'), stage = $('stage');
const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches;
let sig, wait, pc, ctl, mv, timer, done = true, rtt = 0, encMs = 0, prev;
let mode = 'game'; // game = Maus gefangen, pointer = freier Zeiger
let hostState = 'ok';

const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* privat */ } } };
$('name').value = store.get('ro-name') || '';
const fromLink = cleanCode((/(?:^#|[#&]code=)([2-9A-Za-z-]{8,9})(?:&|$)/.exec(location.hash) || [])[1]);
if (fromLink.length === 8) $('code').value = prettyCode(fromLink);
$('code').oninput = (e) => { if (e.inputType !== 'deleteContentBackward') $('code').value = prettyCode(cleanCode($('code').value)); };
if (window.inApp) { $('back').hidden = false; $('back').onclick = () => { location.href = 'host.html' + location.hash; }; }

// Handys merken sich Webseiten gern zu lange: liegt online ein neuerer Stand, einmal frisch laden.
if (!window.inApp && location.protocol === 'https:') {
  const fresh = () => fetch('version.json?' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then(({ web }) => {
    if (web && web !== '@@STAND@@' && done && new URLSearchParams(location.search).get('v') !== web) location.replace('?v=' + web + location.hash);
  }).catch(() => {});
  fresh(); document.addEventListener('visibilitychange', () => { if (!document.hidden) fresh(); });
}

function msg(t, bad) { $('msg').textContent = t; $('msg').className = bad ? 'err' : ''; }
function info(t) { $('info').textContent = t || ''; $('info').hidden = !t; }

$('form').onsubmit = (e) => {
  e.preventDefault();
  const code = cleanCode($('code').value), name = $('name').value.trim();
  if (code.length !== 8) return msg('Der Code hat 8 Zeichen.', true);
  store.set('ro-name', name); $('go').disabled = true; done = false; msg('Suche deinen Freund …');
  video.play().catch(() => {}); // Klick nutzen, damit später Ton abgespielt werden darf
  let asked = false; answered = false; window.reachT0 = performance.now();
  const s = (sig = new Signal(code, randomId(), { local: localPort(), only: onlyWays(), onMessage: (from, m) => { if (sig === s && from === 'host') onSignal(m); }, onState: (n) => { if (sig === s && n && !answered && !asked) { asked = true; s.send('host', { t: 'hello', name }, 12); } } }));
  wait = setTimeout(() => { console.warn(s.report); end(s.up ? 'Dein Freund ist nicht da. Er muss Reach Over offen haben und auf „Weitergeben“ geklickt haben.' : 'Kein Internet? Prüfe deine Verbindung und versuch es nochmal.'); }, 15000);
};
loadRelay();

const queue = []; let ready = false, answered = false;
async function onSignal(m) {
  if (done || !m) return;
  if (m.t === 'wait') { answered = true; clearTimeout(wait); wait = setTimeout(() => end('Dein Freund hat nicht geantwortet.'), 180000); return pc ? 0 : msg('Gefunden. Dein Freund muss jetzt auf „Erlauben“ klicken …'); }
  if (m.t === 'busy') return end('Da spielt gerade schon jemand mit.');
  if (m.t === 'denied') return end('Dein Freund hat abgelehnt.');
  if (m.t === 'bye') return end('Dein Freund hat die Weitergabe beendet.');
  if (m.t === 'fail') return noWay();
  if (m.t === 'ice' && Array.isArray(m.c)) { for (const c of m.c) { if (ready) pc.addIceCandidate(c).catch(() => {}); else queue.push(c); } return; }
  if (m.t !== 'offer') return;
  answered = true; clearTimeout(wait);
  if (!pc) { const mine = sig; await loadRelay(); if (sig !== mine) return; if (!pc) build(); }
  const c = pc;
  try {
    await c.setRemoteDescription({ type: 'offer', sdp: m.sdp });
    await c.setLocalDescription();
    sig.send('host', { t: 'answer', sdp: c.localDescription.sdp.replace(/(a=fmtp:\d+ minptime=10[^\r\n]*)/g, '$1;stereo=1') });
    ready = true; for (const i of queue.splice(0)) c.addIceCandidate(i).catch(() => {});
  } catch (e) { console.error(e); if (pc === c && c.connectionState === 'new') end('Dein Browser konnte das Bild nicht aufbauen. Probier Chrome oder Edge.'); }
}
async function noWay() {
  if (pc) console.warn('Wege:', await ways(pc));
  end('Das hat nicht geklappt. Tippe nochmal auf „Verbinden“. Hilft das nicht, geht beide ins selbe WLAN.');
}
function build() {
  msg('Erlaubt. Bild wird aufgebaut …');
  const c = (pc = new RTCPeerConnection(rtcConfig()));
  const stream = new MediaStream();
  c.ontrack = (e) => {
    // So wenig puffern wie möglich
    try { e.receiver.jitterBufferTarget = 0; } catch { /* älterer Browser */ }
    if ('playoutDelayHint' in e.receiver) e.receiver.playoutDelayHint = 0;
    stream.addTrack(e.track); if (video.srcObject !== stream) video.srcObject = stream;
    play();
  };
  c.ondatachannel = (e) => { if (e.channel.label === 'move') mv = e.channel; else { ctl = e.channel; ctl.onmessage = onCtl; } };
  const push = batcher((l) => sig?.send('host', { t: 'ice', c: l }));
  c.onicecandidate = (e) => { if (e.candidate) push(e.candidate.toJSON()); };
  let lost = setTimeout(() => { if (pc === c && c.connectionState !== 'connected') noWay(); }, 30000);
  c.onconnectionstatechange = () => {
    if (pc !== c) return;
    if (c.connectionState === 'connected') { clearTimeout(lost); window.reachConnectMs = performance.now() - window.reachT0; show(); hint(); }
    if (c.connectionState === 'disconnected') { clearTimeout(lost); info('Verbindung wackelt, suche neuen Weg …'); lost = setTimeout(() => end('Verbindung verloren.'), 25000); }
  };
}
async function play() {
  try { await video.play(); } catch (e) { if (e.name === 'NotAllowedError') info('Tippe ins Bild, um zu starten.'); }
}

function onCtl(e) {
  let m; try { m = JSON.parse(e.data); } catch { return; }
  if (m.t === 'pong') rtt = performance.now() - m.at;
  if (m.t === 'enc') encMs = m.ms;
  if (m.t === 'state') { hostState = m.s; hint(); }
}
function hint() {
  if (stage.hidden) return;
  if (hostState === 'background') return info('Pause: Dein Freund muss kurz in sein Spiel klicken.');
  if (hostState === 'gone') return info('Das Spiel wurde geschlossen.');
  if (hostState === 'off') return info('Du schaust gerade nur zu.');
  if (TOUCH || mode === 'pointer' || document.pointerLockElement) return info('');
  info('Klick ins Bild, um zu spielen. Esc gedrückt halten, um die Maus zu lösen.');
}

function show() {
  presence('play'); $('joinview').hidden = true; stage.hidden = false; setMode(mode); setTouch(TOUCH);
  clearInterval(timer); timer = setInterval(stats, 1000);
  if (TOUCH) { $('bar').classList.add('away'); $('menu').hidden = false; }
}
function end(text) {
  if (done) return; done = true;
  clearInterval(timer); releaseAll(); presence('idle');
  clearTimeout(wait); const a = pc, s = sig; pc = sig = ctl = mv = null;
  s?.send('host', { t: 'bye' }); s?.close(); ready = false; queue.length = 0; prev = null; hostState = 'ok';
  setTimeout(() => a?.close(), 50);
  video.srcObject = null; if (document.pointerLockElement) document.exitPointerLock(); if (document.fullscreenElement) document.exitFullscreen();
  stage.hidden = true; $('joinview').hidden = false; $('go').disabled = false; info(''); msg(text, true);
}

async function stats() {
  if (!pc) return;
  if (ctl?.readyState === 'open') ctl.send(JSON.stringify({ t: 'ping', at: performance.now() }));
  const r = await pc.getStats(); let v, pair; const all = new Map(); r.forEach((s) => all.set(s.id, s));
  for (const s of all.values()) { if (s.type === 'inbound-rtp' && s.kind === 'video') v = s; if (s.type === 'transport' && s.selectedCandidatePairId) pair = all.get(s.selectedCandidatePairId); }
  if (!v) return;
  const p = prev; prev = v; if (!p) return;
  const per = (k, n) => (v[k] - p[k]) / Math.max(1, v[n] - p[n]) * 1000;
  const buf = per('jitterBufferDelay', 'jitterBufferEmittedCount'), dec = per('totalDecodeTime', 'framesDecoded');
  const net = (pair?.currentRoundTripTime ?? 0) * 1000 || rtt;
  // Eingabe hin + Bild zurück + Kodieren + Puffer + Dekodieren
  const total = net + encMs + buf + dec;
  const relay = pair && [pair.localCandidateId, pair.remoteCandidateId].some((i) => all.get(i)?.candidateType === 'relay');
  window.reachStats = { net, encMs, buf, dec, total, fps: v.framesPerSecond, lost: v.packetsLost, w: v.frameWidth, h: v.frameHeight, codec: all.get(v.codecId)?.mimeType };
  $('stats').textContent = `Übertragung ${Math.round(total)} ms · ${Math.round(v.framesPerSecond || 0)} FPS${relay ? ' · Umweg' : ''}`;
  $('stats').title = `Netz ${net.toFixed(0)} ms, Kodieren ${encMs.toFixed(0)} ms, Puffer ${buf.toFixed(0)} ms, Dekodieren ${dec.toFixed(0)} ms. Spiel und Monitor kommen dazu.`;
}

/* ---------- Eingaben senden ---------- */
const send = (m) => { if (ctl?.readyState === 'open') ctl.send(JSON.stringify(m)); };
const keys = new Set(), btns = new Set();
function key(c, d) { if (d) { if (keys.has(c)) return; keys.add(c); } else if (!keys.delete(c)) return; flushMove(); send({ t: 'key', c, d }); }
function btn(b, d) { if (d) { if (btns.has(b)) return; btns.add(b); } else if (!btns.delete(b)) return; flushMove(); send({ t: 'btn', b, d }); }
function releaseAll() { keys.clear(); btns.clear(); send({ t: 'release' }); }

let seq = 0, sx = 0, sy = 0, dirty = false, last = 0, later = 0;
function flushMove() {
  clearTimeout(later); later = 0;
  if (!dirty || mv?.readyState !== 'open') return;
  dirty = false; last = performance.now(); mv.send(packMove(++seq, Math.round(sx), Math.round(sy)));
}
function moveBy(x, y) {
  sx += x; sy += y; dirty = true;
  const wait = 4 - (performance.now() - last); // höchstens 250 Pakete pro Sekunde
  if (wait <= 0) flushMove(); else if (!later) later = setTimeout(flushMove, wait);
}
function absAt(cx, cy) {
  const r = video.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  const k = Math.min(r.width / vw, r.height / vh);
  const x = (cx - r.left - (r.width - vw * k) / 2) / (vw * k), y = (cy - r.top - (r.height - vh * k) / 2) / (vh * k);
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) { send({ t: 'abs', x, y }); return true; }
}

/* Maus */
const locked = () => document.pointerLockElement === stage;
async function lock() {
  try { await stage.requestPointerLock({ unadjustedMovement: true }); } catch (e) { if (e?.name === 'NotSupportedError') try { await stage.requestPointerLock(); } catch { /* gleich nochmal klicken */ } }
}
const onMouse = (e) => {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  if (locked()) moveBy(e.movementX, e.movementY);
  else if (mode === 'pointer' && e.target === video) absAt(e.clientX, e.clientY);
};
stage.addEventListener('onpointerrawupdate' in window ? 'pointerrawupdate' : 'mousemove', onMouse);
stage.addEventListener('mousedown', (e) => {
  if (e.target !== video && !locked()) return;
  e.preventDefault(); play(); wake();
  if (mode === 'game' && !locked()) { if (!TOUCH) lock(); return; }
  if (mode === 'pointer') absAt(e.clientX, e.clientY);
  btn(e.button, true);
});
addEventListener('mouseup', (e) => btn(e.button, false));
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('wheel', (e) => {
  e.preventDefault(); if (!locked() && mode === 'game') return;
  const s = (d) => (Math.abs(d) < 1 ? 0 : Math.sign(d) * 120); send({ t: 'wheel', x: s(e.deltaX), y: s(e.deltaY) });
}, { passive: false });
document.addEventListener('pointerlockchange', () => { if (!locked()) releaseAll(); $('bar').classList.toggle('away', locked() || (TOUCH && $('bar').classList.contains('away'))); hint(); });

/* Tastatur */
const active = () => !stage.hidden && (locked() || mode === 'pointer');
addEventListener('keydown', (e) => { if (!active()) return; e.preventDefault(); if (!e.repeat) key(e.code, true); });
addEventListener('keyup', (e) => { if (!stage.hidden) { e.preventDefault(); key(e.code, false); } });
addEventListener('blur', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
addEventListener('pagehide', () => { if (!done) end(''); });

/* Leiste */
function setMode(m) { mode = m; $('mode').textContent = m === 'game' ? 'Maus: Spiel' : 'Maus: Zeiger'; if (m === 'pointer' && locked()) document.exitPointerLock(); if (TOUCH) setTouch(m === 'game'); hint(); }
$('mode').onclick = () => { setMode(mode === 'game' ? 'pointer' : 'game'); $('mode').blur(); };
$('full').onclick = async () => {
  $('full').blur();
  if (document.fullscreenElement) return document.exitFullscreen();
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await navigator.keyboard?.lock?.(); // damit Esc, Tab und Co. beim Spiel ankommen
    await screen.orientation?.lock?.('landscape');
  } catch { if (!document.fullscreenElement && video.webkitEnterFullscreen) info('Vollbild: Seite über „Teilen“ zum Home-Bildschirm hinzufügen.'); }
  if (!TOUCH && mode === 'game') lock();
};
$('esc').onclick = () => { $('esc').blur(); send({ t: 'key', c: 'Escape', d: true }); setTimeout(() => send({ t: 'key', c: 'Escape', d: false }), 60); };
$('mute').onclick = () => { video.muted = !video.muted; $('mute').textContent = video.muted ? 'Ton an' : 'Ton aus'; $('mute').blur(); };
$('leave').onclick = () => end('Du hast das Spiel verlassen.');
$('menu').onclick = () => $('bar').classList.toggle('away');
$('touch').onclick = () => { setTouch($('pad').hidden); $('touch').blur(); };
let awake; async function wake() { if (awake) return; try { awake = await navigator.wakeLock?.request('screen'); awake?.addEventListener('release', () => (awake = null)); } catch { /* optional */ } }

/* Touch: links laufen, rechts umsehen */
function setTouch(on) { $('pad').hidden = !on; $('touch').hidden = TOUCH; releaseAll(); stickKeys(0, 0); }
const BUTTONS = [ // Name, Aktion, rechts, unten
  ['Feuer', 'b0', 30, 110, 1], ['Zielen', 'b2', 124, 128], ['Sprung', 'Space', 40, 34], ['Ducken', 'ControlLeft', 112, 50], ['Nachl.', 'KeyR', 184, 60],
  ['F', 'KeyF', 190, 136], ['E', 'KeyE', 124, 204], ['Q', 'KeyQ', 50, 208], ['Waffe', 'wheel', 192, 210], ['Rennen', 'ShiftLeft', -170, 40], ['Tab', 'Tab', -36, 176], ['Esc', 'Escape', -104, 190],
];
for (const [label, act, x, y, big] of BUTTONS) {
  const b = document.createElement('button'); b.className = 'tb' + (big ? ' big' : ''); b.textContent = label; b.tabIndex = -1;
  b.style[x < 0 ? 'left' : 'right'] = `calc(${Math.abs(x)}px + env(safe-area-inset-${x < 0 ? 'left' : 'right'}))`; b.style.bottom = y + 'px';
  const set = (d) => { b.classList.toggle('on', d); if (act === 'wheel') { if (d) send({ t: 'wheel', x: 0, y: 120 }); } else if (act[0] === 'b') btn(+act[1], d); else key(act, d); };
  let px, py;
  b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); px = e.clientX; py = e.clientY; set(true); };
  b.onpointermove = (e) => { if (!b.hasPointerCapture(e.pointerId)) return; moveBy((e.clientX - px) * SENS, (e.clientY - py) * SENS); px = e.clientX; py = e.clientY; }; // beim Schießen weiter zielen
  b.onpointerup = b.onpointercancel = (e) => { e.stopPropagation(); set(false); };
  $('pad').append(b);
}
const SENS = 2.2, stick = $('stick'), knob = stick.firstElementChild;
function stickKeys(x, y) { const t = 0.35; key('KeyW', y < -t); key('KeyS', y > t); key('KeyA', x < -t); key('KeyD', x > t); }
const onStick = (e) => {
  const r = stick.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  knob.style.transform = `translate(${x * 38}px,${y * 38}px)`; stickKeys(x, y);
};
stick.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); stick.setPointerCapture(e.pointerId); onStick(e); };
stick.onpointermove = (e) => { if (stick.hasPointerCapture(e.pointerId)) onStick(e); };
stick.onpointerup = stick.onpointercancel = (e) => { e.stopPropagation(); knob.style.transform = ''; stickKeys(0, 0); };
let look = null;
$('pad').onpointerdown = (e) => { if (e.target !== $('pad')) return; play(); wake(); look = { id: e.pointerId, x: e.clientX, y: e.clientY }; $('pad').setPointerCapture(e.pointerId); };
$('pad').onpointermove = (e) => { if (look?.id !== e.pointerId) return; moveBy((e.clientX - look.x) * SENS, (e.clientY - look.y) * SENS); look.x = e.clientX; look.y = e.clientY; };
$('pad').onpointerup = $('pad').onpointercancel = (e) => { if (look?.id === e.pointerId) look = null; };
/* Touch im Zeiger-Modus: tippen = klicken, lange drücken = Rechtsklick */
let tap = null;
video.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return; e.preventDefault(); play(); wake(); if (mode !== 'pointer' || !absAt(e.clientX, e.clientY)) return;
  tap = { id: e.pointerId, t: performance.now(), x: e.clientX, y: e.clientY, drag: false }; video.setPointerCapture(e.pointerId);
});
video.addEventListener('pointermove', (e) => {
  if (tap?.id !== e.pointerId) return;
  if (!tap.drag && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) { tap.drag = true; btn(0, true); }
  if (tap.drag) absAt(e.clientX, e.clientY);
});
video.addEventListener('pointerup', (e) => {
  if (tap?.id !== e.pointerId) return; const t = tap; tap = null;
  if (t.drag) return btn(0, false);
  const b = performance.now() - t.t > 500 ? 2 : 0; btn(b, true); setTimeout(() => btn(b, false), 40);
});
video.addEventListener('pointercancel', () => { tap = null; btn(0, false); });
video.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false }); // keine doppelten Maus-Ereignisse
