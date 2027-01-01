import { LAYOUTS, drawPad } from './pad.js';
import { drawPanel } from './panel.js';
import { Signal, randomId } from './signal.js';
import { guestKeys, proof } from './trust.js';
import { Gamepads } from './gamepad.js';
import { cleanCode, prettyCode, localPort, onlyWays, rtcConfig, loadRelay, batcher, ways, packMove, presence } from './shared.js';
const $ = (id) => document.getElementById(id);
const video = $('video'), stage = $('stage');
const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches; document.body.classList.toggle('touch', TOUCH);
let sig, wait, pc, ctl, mv, timer, done = true, rtt = 0, encMs = 0, prev;
let mode = 'game'; // game = Maus gefangen, pointer = freier Zeiger
let room = '', byUser = false, tries = 0, again = 0; // für das automatische Neuverbinden
let hostState = 'ok', why = '', layout = 'shooter', chosenPad = false;

const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* privat */ } } };
$('name').value = store.get('ro-name') || '';
const fromLink = cleanCode((/(?:^#|[#&]code=)([2-9A-Za-z-]{8,9})(?:&|$)/.exec(location.hash) || [])[1]);
const lastCode = cleanCode(store.get('ro-last') || '');
if (fromLink.length === 8 || lastCode.length === 8) $('code').value = prettyCode(fromLink.length === 8 ? fromLink : lastCode);
let device = store.get('ro-dev'); if (!/^[0-9a-f]{16}$/.test(device || '')) store.set('ro-dev', device = randomId());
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
  store.set('ro-name', name); room = code; byUser = false; $('go').disabled = true; done = false; msg('Suche deinen Freund …');
  video.play().catch(() => {}); // Klick nutzen, damit später Ton abgespielt werden darf
  let asked = false; answered = false; window.reachConnectMs = 0; window.reachT0 = performance.now();
  const s = (sig = new Signal(code, randomId(), { local: localPort(), only: onlyWays(), onMessage: (from, m) => { if (sig === s && from === 'host') onSignal(m); }, onState: (n) => { if (sig === s && n && !answered && !asked) { asked = true; s.send('host', { t: 'hello', name, dev: device, id: guestKeys.get(code)?.id }, 12); } } }));
  wait = setTimeout(() => { console.warn(s.report); end(s.up ? 'Dein Freund ist nicht da. Er muss Reach Over offen haben und auf „Weitergeben“ geklickt haben.' : 'Kein Internet? Prüfe deine Verbindung und versuch es nochmal.', tries > 0); }, 15000);
};
loadRelay();

const queue = []; let ready = false, answered = false, round = 0;
const early = []; // Wege, die vor ihrem Angebot ankommen
async function onSignal(m) {
  if (done || !m) return;
  if (m.t === 'wait') { answered = true; clearTimeout(wait); wait = setTimeout(() => end('Dein Freund hat nicht geantwortet.'), 180000); return pc ? 0 : msg(m.auto ? 'Gefunden, verbinde …' : 'Gefunden. Dein Freund muss jetzt auf „Erlauben“ klicken …'); }
  if (m.t === 'busy') return end('Da spielt gerade schon jemand mit.');
  if (m.t === 'denied') return end('Dein Freund hat abgelehnt.');
  if (m.t === 'bye') return end('Dein Freund hat die Weitergabe beendet.');
  if (m.t === 'fail') return noWay();
  if (m.t === 'ice' && Array.isArray(m.c)) { if (m.n && m.n !== round) { early.push(m); return; } for (const c of m.c) { if (ready) pc.addIceCandidate(c).catch(() => {}); else queue.push(c); } return; }
  if (m.t !== 'offer') return;
  answered = true; clearTimeout(wait);
  if (pc && m.n && m.n !== round) { const old = pc; pc = null; ready = false; queue.length = 0; prev = null; old.close(); } // Host hat die Verbindung erneuert
  round = m.n || 0;
  if (!pc) { const mine = sig; await loadRelay(); if (sig !== mine) return; if (!pc) build(); }
  const c = pc;
  try {
    await c.setRemoteDescription({ type: 'offer', sdp: m.sdp });
    await c.setLocalDescription();
    const k = guestKeys.get(room), mac = k ? await proof(k.key, m.sdp, c.localDescription.sdp) : undefined;
    sig.send('host', { t: 'answer', n: m.n, mac, sdp: c.localDescription.sdp.replace(/(a=fmtp:\d+ minptime=10[^\r\n]*)/g, '$1;stereo=1') });
    ready = true; for (const x of early.splice(0)) if (x.n === round) queue.push(...x.c);
    for (const i of queue.splice(0)) c.addIceCandidate(i).catch(() => {});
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
  const no = round, push = batcher((l) => sig?.send('host', { t: 'ice', n: no, c: l }));
  c.onicecandidate = (e) => { if (e.candidate) push(e.candidate.toJSON()); };
  let lost = setTimeout(() => { if (pc === c && c.connectionState !== 'connected') noWay(); }, 30000);
  c.onconnectionstatechange = () => {
    if (pc !== c) { clearTimeout(lost); return; }
    if (c.connectionState === 'connected') { clearTimeout(lost); window.reachConnectMs ||= performance.now() - window.reachT0; if (stage.hidden) show(); hint(); }
    if (c.connectionState === 'disconnected') { clearTimeout(lost); info('Verbindung wackelt, suche neuen Weg …'); knock(c, 3000); lost = setTimeout(() => { if (pc === c) end('Verbindung verloren.', true); }, 25000); }
  };
}
// Ist der PC des Freundes neu gestartet, kennt er uns nicht mehr: nochmal anklopfen. Läuft er noch, überhört er das.
function knock(c, ms) { setTimeout(() => { if (pc !== c || done || c.connectionState === 'connected') return; sig?.send('host', { t: 'hello', name: $('name').value.trim(), dev: device, id: guestKeys.get(room)?.id }, 2); knock(c, 4000); }, ms); }
async function play() {
  try { await video.play(); } catch (e) { if (e.name === 'NotAllowedError') info('Tippe ins Bild, um zu starten.'); }
}

function onCtl(e) {
  let m; try { m = JSON.parse(e.data); } catch { return; }
  if (m.t === 'trust' && typeof m.id === 'string') guestKeys.set(room, { id: m.id, key: m.key });
  if (m.t === 'pong') rtt = performance.now() - m.at;
  if (m.t === 'enc') { encMs = m.ms; why = m.why || ''; }
  if (m.t === 'state') { hostState = m.s; if (m.game && !chosenPad) setLayout(m.game); if (m.set) { panel.show(m.set); $('tunebox').hidden = false; } hint(); }
}
function hint() {
  if (stage.hidden) return;
  $('front').hidden = !['background', 'minimized'].includes(hostState);
  if (!$('front').hidden) return info('');
  if (hostState === 'gone') return info('Das Spiel wurde geschlossen.');
  if (hostState === 'off') return info('Du schaust gerade nur zu.');
  if (TOUCH || mode === 'pointer' || document.pointerLockElement) return info('');
  info('Klick ins Bild, um zu spielen. Esc gedrückt halten, um die Maus zu lösen.');
}

function show() {
  presence('play'); tries = 0; store.set('ro-last', room); $('joinview').hidden = true; stage.hidden = false; setMode(mode); setTouch(TOUCH);
  clearInterval(timer); timer = setInterval(stats, 1000); measureHz(); setTimeout(measureHz, 8000); gamepads.start(); if (gamepads.name) padOn(gamepads.name);
  if (TOUCH) { $('bar').classList.add('away'); $('menu').hidden = $('quick').hidden = false; $('mode').hidden = true; $('esc').hidden = true; }
}
let dropped = false; // Handy war gesperrt oder App im Hintergrund
function end(text, lost) {
  if (done) return; done = true;
  clearInterval(timer); gamepads.stop(); editPad(false); releaseAll(); presence('idle');
  clearTimeout(wait); const a = pc, s = sig; pc = sig = ctl = mv = null;
  s?.send('host', { t: 'bye' }); s?.close(); ready = false; queue.length = 0; prev = null; hostState = 'ok'; why = ''; chosenPad = false; $('front').hidden = true;
  setTimeout(() => a?.close(), 50);
  video.srcObject = null; if (document.pointerLockElement) document.exitPointerLock(); if (document.fullscreenElement) document.exitFullscreen();
  stage.hidden = true; $('joinview').hidden = false; $('go').disabled = false; info(''); msg(text, true);
  // Abgerissen statt beendet? Gemerkte Geräte verbinden sich von selbst wieder.
  clearTimeout(again);
  if (lost && !byUser && guestKeys.get(room) && tries < 5) { tries++; msg(text + ' Verbinde gleich neu …'); again = setTimeout(() => { if (done && !document.hidden) $('form').requestSubmit(); }, 2500); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && dropped && done && guestKeys.get(room)) { dropped = false; $('form').requestSubmit(); } });

// Wie viele Bilder pro Sekunde kann dieser Bildschirm zeigen?
let hz = 60; function measureHz() {
  const t = []; const f = (x) => { t.push(x); if (t.length < 50) return requestAnimationFrame(f); const d = t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b)[20]; if (d > 1) hz = Math.round(1000 / d); }; requestAnimationFrame(f);
}

async function stats() {
  if (!pc) return;
  if (ctl?.readyState === 'open') ctl.send(JSON.stringify({ t: 'ping', at: performance.now() }));
  const r = await pc.getStats(); let v, pair; const all = new Map(); r.forEach((s) => all.set(s.id, s));
  for (const s of all.values()) { if (s.type === 'inbound-rtp' && s.kind === 'video') v = s; if (s.type === 'transport' && s.selectedCandidatePairId) pair = all.get(s.selectedCandidatePairId); }
  if (!v) return;
  send({ t: 'fb', rec: v.framesReceived || 0, dec: v.framesDecoded || 0, pk: v.packetsReceived || 0, lost: v.packetsLost || 0, cell: navigator.connection?.type === 'cellular' || undefined, hz });
  const p = prev; prev = v; if (!p) return;
  const per = (k, n) => (v[k] - p[k]) / Math.max(1, v[n] - p[n]) * 1000;
  const buf = per('jitterBufferDelay', 'jitterBufferEmittedCount'), dec = per('totalDecodeTime', 'framesDecoded');
  const net = (pair?.currentRoundTripTime ?? 0) * 1000 || rtt;
  // Eingabe hin + Bild zurück + Kodieren + Puffer + Dekodieren
  const total = net + encMs + buf + dec, fps = Math.round((v.framesDecoded - p.framesDecoded) / Math.max(0.5, (v.timestamp - p.timestamp) / 1000));
  const relay = pair && [pair.localCandidateId, pair.remoteCandidateId].some((i) => all.get(i)?.candidateType === 'relay');
  window.reachStats = { net, encMs, buf, dec, total, fps, lost: v.packetsLost, w: v.frameWidth, h: v.frameHeight, codec: all.get(v.codecId)?.mimeType, why };
  const note = { still: 'Bild steht still', netz: 'Leitung hängt', pc: 'PC überlastet', pc30: 'PC am Limit', gast: 'Gerät kommt nicht mit', quelle: 'wenig Bilder vom PC', schwach: 'schwache Leitung' }[why];
  $('stats').textContent = `${Math.round(total)} ms · ${why === 'still' ? '' : fps + ' FPS · '}${v.frameHeight || 0}p${relay ? ' · Umweg' : ''}${note ? ' · ' + note : ''}`;
  $('stats').title = `Netz ${net.toFixed(0)} ms, Kodieren ${encMs.toFixed(0)} ms, Puffer ${buf.toFixed(0)} ms, Dekodieren ${dec.toFixed(0)} ms. Spiel und Monitor kommen dazu.`;
  // Steht das Bild, obwohl Daten kommen: Anzeige anstoßen
  if (fps > 0 && video.paused) play();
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
  if (e.target.closest?.('#tune')) return; e.preventDefault(); if (!locked() && mode === 'game') return;
  const s = (d) => (Math.abs(d) < 1 ? 0 : Math.sign(d) * 120); send({ t: 'wheel', x: s(e.deltaX), y: s(e.deltaY) });
}, { passive: false });
document.addEventListener('pointerlockchange', () => { if (!locked()) releaseAll(); else $('tune').hidden = true; $('bar').classList.toggle('away', locked() || (TOUCH && $('bar').classList.contains('away'))); hint(); });

/* Tastatur */
const active = () => !stage.hidden && (locked() || mode === 'pointer');
addEventListener('keydown', (e) => { if (!active()) return; e.preventDefault(); if (!e.repeat) key(e.code, true); });
addEventListener('keyup', (e) => { if (!stage.hidden) { e.preventDefault(); key(e.code, false); } });
addEventListener('blur', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
addEventListener('pagehide', () => { if (!done) { dropped = !stage.hidden; end(''); } });

/* Leiste */
const panel = drawPanel($('tune'), { change: (s) => send({ t: 'set', set: s }) }); // gilt sofort auch beim Freund
if (TOUCH) $('tunebox').append($('tune')); // am Handy im Optionen-Menü, am PC als eigenes Feld
$('picture').onclick = () => { $('tune').hidden = !$('tune').hidden; $('picture').blur(); };
function setMode(m) { mode = m; $('mode').textContent = m === 'game' ? 'Maus: Spiel' : 'Maus: Zeiger'; $('quick').textContent = m === 'game' ? 'Menü antippen' : 'Zurück zu den Tasten'; if (m === 'pointer' && locked()) document.exitPointerLock(); if (TOUCH) setTouch(m === 'game'); hint(); }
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
$('leave').onclick = () => { byUser = true; end('Du hast das Spiel verlassen.'); };
$('menu').onclick = () => $('bar').classList.toggle('away');
$('touch').onclick = () => { setTouch($('pad').hidden); $('touch').blur(); };
let awake; async function wake() { if (awake) return; try { awake = await navigator.wakeLock?.request('screen'); awake?.addEventListener('release', () => (awake = null)); } catch { /* optional */ } }

/* Touch-Tasten: je nach Spielart eine andere Belegung, siehe pad.js */
const set = { speed: +store.get('ro-speed') || 1, size: +store.get('ro-size') || 1, alpha: +store.get('ro-alpha') || 1 };
const wheelBy = (y) => send({ t: 'wheel', x: 0, y });
const pad = drawPad($('pad'), {
  key, btn, move: moveBy, wheel: wheelBy, awake: () => { play(); wake(); }, speed: () => 2.2 * set.speed, buzz: () => navigator.vibrate?.(8),
  load: () => { try { return JSON.parse(store.get('ro-spots')); } catch { return null; } }, save: (v) => store.set('ro-spots', JSON.stringify(v)),
});
for (const k in set) { // Regler im Optionen-Menü
  const e = $(k), apply = () => { set[k] = +e.value; $('stage').style.setProperty('--' + k, set[k]); }; e.value = set[k]; apply(); e.oninput = () => { apply(); store.set('ro-' + k, e.value); };
}
function editPad(on) { if (on) { setMode('game'); setTouch(true); $('bar').classList.add('away'); } pad.edit(on); $('editbar').hidden = !on; $('quick').hidden = on || !TOUCH; $('menu').hidden = on || !TOUCH; }
$('edit').onclick = () => editPad(true); $('done').onclick = () => editPad(false); $('restore').onclick = () => pad.restore();

/* Controller */
const padOn = (name) => { info(name ? 'Controller erkannt' : ''); setTimeout(hint, 1800); if (TOUCH && mode === 'game') setTouch(!name); };
const gamepads = new Gamepads({ key, btn, move: moveBy, wheel: wheelBy, layout: () => layout, active: () => !stage.hidden && !document.hidden, speed: () => set.speed, on: (n) => { if (!stage.hidden) padOn(n); } });
function setTouch(on) { $('pad').hidden = !on; $('touch').hidden = TOUCH; $('kind').hidden = !TOUCH && !on; releaseAll(); pad.reset(); }
function setLayout(k) { if (!LAYOUTS[k]) return; layout = k; $('kind').value = k; releaseAll(); pad.show(k); }
for (const k in LAYOUTS) $('kind').add(new Option('Tasten: ' + LAYOUTS[k].name, k));
$('kind').onchange = () => { chosenPad = true; store.set('ro-pad', $('kind').value); setLayout($('kind').value); $('kind').blur(); };
setLayout(LAYOUTS[store.get('ro-pad')] ? store.get('ro-pad') : 'shooter');
$('quick').onclick = () => setMode(mode === 'game' ? 'pointer' : 'game');
$('front').onclick = () => { send({ t: 'focus' }); play(); };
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
