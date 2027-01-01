import { Signal } from './signal.js';
import qrcode from 'qrcode-generator';
import { Pilot } from './pilot.js';
import { drawPanel, cleanSet } from './panel.js';
import { hostList, newKey, proof } from './trust.js';
import { newCode, prettyCode, localPort, onlyWays, rtcConfig, loadRelay, batcher, ways, MoveReader, preferH264, tuneSdp, presence, discordOn } from './shared.js';
const $ = (id) => document.getElementById(id);
const api = window.reach;
const SITE = 'https://chemistry7197.github.io/ReachOver/';
const keep = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } } };
let set = cleanSet(keep.get('ro-set')), hz = 60; // Bild-Einstellungen, auch während der Weitergabe änderbar
const wantTop = () => (set.height === 1440 ? 1440 : 1080), wantFps = () => (set.fps || (set.prefer === 'flow' && hz >= 100) ? set.fps || 120 : 60);
const capNow = { top: 0, fps: 0 }; // womit gerade aufgenommen wird
let touched = false, sources = [], chosen = null, active = null, sig = null, stream = null, code = '', pending = null, guest = null;

const say = (t) => { $('status').textContent = t; };
const showState = () => presence(guest?.pc.connectionState === 'connected' ? 'guest' : stream ? 'share' : 'idle');
const fail = (t) => { $('error').textContent = t || ''; };

async function loadSources() {
  $('reload').disabled = true;
  try { if (!$('list').children.length) { sources = await api.sources(false); draw(); } const now = await api.sources(true); if (now.length) sources = now; } catch (e) { fail('Fenster konnten nicht geladen werden.'); }
  $('reload').disabled = false;
  draw();
  if (!sources.length && !stream) setTimeout(() => { if (!sources.length && !stream) loadSources(); }, 1200); // Windows liefert direkt nach dem Start manchmal noch nichts
}
function draw() {
  if (!stream && chosen && !sources.some((s) => s.id === chosen.id)) chosen = null;
  const order = (s) => (kindOf(s) ? 0 : s.kind === 'screen' ? 1 : 2); // erkannte Spiele zuerst
  const game = sources.find(kindOf); if (!stream && !chosen && game && !touched) choose(game);
  $('list').replaceChildren(...sources.sort((a, b) => order(a) - order(b)).map((s) => {
    const b = document.createElement('button'), n = document.createElement('span');
    b.className = 'src'; b.dataset.id = s.id; b.title = s.name; n.textContent = s.name;
    let pic;
    if (s.thumb) { pic = new Image(); pic.src = s.thumb; pic.alt = ''; } else { pic = document.createElement('i'); pic.className = 'no'; }
    b.append(pic, n); b.onclick = () => { touched = true; choose(s); };
    if (kindOf(s)) { const t = document.createElement('em'); t.textContent = 'Spiel'; b.append(t); }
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
  $('hint').textContent = kindOf(s) ? 'Spiel erkannt: ' + s.name.slice(0, 40) + '. Klick auf „Weitergeben“, mehr musst du nicht tun.' : s.kind === 'screen'
    ? 'Achtung: Beim ganzen Bildschirm sieht und steuert dein Freund alles auf deinem PC. Nimm das nur bei Leuten, denen du vertraust.'
    : 'Dein Freund sieht nur dieses Fenster. Seine Maus und Tastatur wirken nur, solange es vorne ist.';
}

function watchTrack(v) {
  v.contentHint = 'motion';
  v.onended = async () => { if (stream?.getVideoTracks()[0] !== v) return; if (pc4.use.tex && await api.noPicture(active.id)) return; stop(); fail('Die Weitergabe ist zu Ende, weil das Fenster geschlossen wurde.'); };
}
// Aufnahme hängt? Dieselbe Quelle still neu aufnehmen, ohne dass jemand klicken muss.
async function recapture(sender, fps = Math.max(60, capNow.fps)) {
  const old = stream?.getVideoTracks()[0], top = wantTop(); if (!old) return;
  const fresh = (await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: active.id, maxFrameRate: fps, maxWidth: Math.round(top * 21 / 9), maxHeight: top } } })).getVideoTracks()[0];
  if (!stream || stream.getVideoTracks()[0] !== old || sender?.transport?.state === 'closed') return fresh.stop();
  old.onended = null; stream.removeTrack(old); stream.addTrack(fresh); watchTrack(fresh); Object.assign(capNow, { top, fps });
  await sender?.replaceTrack(fresh); old.stop(); console.log('Aufnahme neu:', top, fps);
}
// Übernimmt geänderte Einstellungen sofort, ohne dass der Gast etwas davon merkt
async function useSet(next, from) {
  set = cleanSet(next); keep.set('ro-set', set); if (from !== 'hier') panel.show(set);
  guest?.pilot.change(set); tell(); if (guest?.pc.connectionState === 'connected') stats(guest, true);
}

async function start() {
  fail(); $('start').disabled = true;
  try {
    active = chosen;
    await api.select({ id: active.id, display: active.display });
    const top = wantTop(), fps = Math.max(60, wantFps()); Object.assign(capNow, { top, fps });
    const video = { frameRate: { ideal: fps, max: fps }, width: { max: Math.round(top * 21 / 9) }, height: { max: top } };
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if ($('audio').checked) {
      // Ohne Tonausgabe am PC klappt die Aufnahme mit Ton nicht, dann eben ohne.
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video, audio }); } catch (e) { console.warn('ohne Ton', e); }
    }
    stream ||= await navigator.mediaDevices.getDisplayMedia({ video, audio: false });
  } catch (e) {
    stream = null; $('start').disabled = false; api.stop();
    return fail('Die Aufnahme ging nicht an. Ist das Spiel minimiert? Hol es nach vorne und lade die Liste neu.');
  }
  watchTrack(stream.getVideoTracks()[0]);
  const a = stream.getAudioTracks()[0]; if (a) a.contentHint = 'music';
  $('setup').hidden = true; $('live').hidden = false; $('pick').hidden = true; $('stage').hidden = false; $('stage').append($('tunebox')); $('tune').querySelector('details').open = true; $('tempo-go').hidden = true;
  const boost = () => stream && api.boost().then((t) => t && console.log('Vorrang:', t)).catch(() => {});
  boost(); setTimeout(boost, 8000); showState(); // zweites Mal, weil der Kodierer erst später startet
  openSignal(); loadRelay();
  // Liefert die schnelle Aufnahme bei diesem Spiel gar nichts? Dann mit der bewährten neu starten und gleich weitermachen.
  setTimeout(() => { const t = stream?.getVideoTracks()[0]; if (t?.stats?.totalFrames === 0 && pc4.use.tex && ctlState !== 'minimized') api.noPicture(active.id); }, 5000);
}

// Der Code bleibt gleich, damit Links, QR-Code und gemerkte Geräte weiter funktionieren
function myCode(fresh) {
  let c = ''; try { c = localStorage.getItem('ro-code') || ''; } catch { /* dann jedes Mal neu */ }
  if (fresh || !/^[2-9A-HJ-NP-Z]{8}$/.test(c)) { c = newCode(); try { localStorage.setItem('ro-code', c); } catch { /* egal */ } }
  return c;
}
function drawQr() {
  const q = qrcode(0, 'M'); q.addData(SITE + '#' + prettyCode(code)); q.make();
  const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
  $('qr').innerHTML = `<svg viewBox="0 0 ${n + 6} ${n + 6}" shape-rendering="crispEdges" role="img" aria-label="QR-Code mit dem Link"><path fill="#fff" d="M0 0h${n + 6}v${n + 6}H0z"/><path fill="#1b1424" d="${d}"/></svg>`;
}

function openSignal() {
  code = (/testcode=([2-9A-HJ-NP-Z]{8})/.exec(location.hash) || [])[1] || myCode(); // testcode: nur für automatische Tests
  $('code').textContent = prettyCode(code); drawQr(); say('Verbinde mit der Vermittlung …');
  const s = (sig = new Signal(code, 'host', {
    local: localPort(), only: onlyWays(), onMessage: (from, m) => { if (sig === s) onSignal(from, m); },
    onState: (n) => { if (sig === s && !guest && !pending) say(n ? READY : 'Vermittlung weg, verbinde neu …'); },
  }));
  setTimeout(() => { if (sig === s && !s.up) { console.warn(s.report); say('Kein Internet? Ich versuche es weiter …'); }; }, 12000);
}
const READY = 'Bereit. Scanne den QR-Code mit dem Handy oder schick deinem Freund den Link.';
const shut = new Map(); // abgelehnte Geräte können erst nach 15 Sekunden wieder fragen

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
    if (Date.now() - (shut.get(m.dev) || 0) < 15000) return s.send(from, { t: 'denied' });
    const known = hostList.get(m.id), name = String(m.name || '').trim().slice(0, 24) || 'Jemand';
    if (!(await s.send(from, { t: 'wait', auto: !!known }, 4)) || sig !== s || guest || pending) return;
    if (known) { say('Verbinde mit ' + known.name + ' …'); await loadRelay(); if (sig === s && stream && !guest && !pending) connect(from, known.name, null, known.key); return; }
    pending = { from, dev: m.dev, timer: setTimeout(closeAsk, 180000) };
    $('who').textContent = name; $('keep').checked = false;
    $('ask').hidden = false; $('invite').hidden = true; $('yes').focus(); say('');
    api.attention();
  } else if (m.t === 'bye') {
    if (pending?.from === from) closeAsk();
    if (guest?.from === from) dropGuest('Dein Freund ist weg.');
  } else if (guest?.from === from) guest.signal(m);
}
function closeAsk() { clearTimeout(pending?.timer); pending = null; $('ask').hidden = true; if (!guest) { $('invite').hidden = false; say(READY); } }

async function accept() {
  if (!pending) return;
  const { from, timer } = pending, name = $('who').textContent;
  clearTimeout(timer); pending = null; $('ask').hidden = true;
  say('Verbinde mit ' + name + ' …');
  await loadRelay(); if (!stream || guest) return;
  await connect(from, name); if (guest?.from === from) guest.keep = $('keep').checked;
}

const newPilot = (o) => new Pilot({ set, known: keep.get(tempoKey()), ...o });
let round = Math.floor(Math.random() * 1e6); // nach einem Neustart darf keine alte Nummer wiederkommen
// Baut die Verbindung auf. Wird auch benutzt, um sie nach einem Stillstand ohne erneutes Fragen neu zu starten.
async function connect(from, name, pilot, key) {
  const pc = new RTCPeerConnection(rtcConfig()), no = ++round;
  const queue = []; let ready = false, was = false, restarts = 0;
  const g = (guest = { from, pc, name, prev: null, fb: null, key, pilot: pilot || newPilot(), tell: (m) => sig?.send(from, { ...m, n: no }) });
  const add = (c) => pc.addIceCandidate(c).catch(() => {});
  const offer = async (restart) => { await pc.setLocalDescription(restart ? await pc.createOffer({ iceRestart: true }) : undefined); g.tell({ t: 'offer', sdp: pc.localDescription.sdp }); };
  g.iceRestart = () => offer(true).catch(console.error);
  g.signal = async (m) => {
    if (m.n && m.n !== no) return; // gehört zu einer früheren Verbindung
    try {
      if (m.t === 'answer' && pc.signalingState === 'have-local-offer') {
        // Gemerktes Gerät: nur mit gültigem Beweis, sonst wie ein Fremder behandeln
        if (key && (!m.mac || m.mac !== await proof(key, pc.localDescription.sdp, String(m.sdp)))) { dropGuest('Das gemerkte Gerät konnte sich nicht ausweisen.'); return; }
        await pc.setRemoteDescription({ type: 'answer', sdp: tuneSdp(String(m.sdp), 3500) });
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
  ctl.onopen = () => {
    tell();
    if (g.keep) { const k = newKey(); hostList.add(k.id, { key: k.key, name, at: Date.now() }); ctl.send(JSON.stringify({ t: 'trust', ...k })); g.key = k.key; g.keep = false; drawTrusted(); }
  };
  ctl.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'ping') return ctl.send(JSON.stringify({ t: 'pong', at: m.at }));
    if (m.t === 'fb') { g.fb = { ...m, at: performance.now() }; if (m.hz > 20 && m.hz < 1000) hz = m.hz; return; }
    if (m.t === 'set') return void useSet(m.set, 'gast');
    if (may() && ['focus', 'key', 'btn', 'wheel', 'abs', 'release'].includes(m.t)) api.input(m);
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
    if (st === 'connected') { g.since = performance.now(); clearTimeout(retry); restarts = 0; was = true; say(name + ' ist dabei.'); $('guest').hidden = false; $('invite').hidden = true; api.control($('ctl').checked); showState(); }
    if (st === 'disconnected') { lost = Date.now(); api.input({ t: 'release' }); say('Verbindung wackelt, suche neuen Weg …'); clearTimeout(retry); retry = setTimeout(again, 1000); }
    if (st === 'failed') { lost ||= Date.now(); clearTimeout(retry); again(); }
  };
  const v = stream.getVideoTracks()[0], h0 = v.getSettings().height || 1080;
  const tv = pc.addTransceiver(v, { direction: 'sendonly', streams: [stream], sendEncodings: [{ maxBitrate: g.pilot.rate, maxFramerate: g.pilot.fps, priority: 'high', networkPriority: 'high', scaleResolutionDownBy: scaleFor(h0, g.pilot.height) }] });
  g.sender = tv.sender;
  preferH264(tv);
  const a = stream.getAudioTracks()[0];
  if (a) pc.addTransceiver(a, { direction: 'sendonly', streams: [stream] });
  await offer();
  g.timer = setInterval(() => stats(g).catch(console.error), 1000);
}

let ctlState = 'off';
// Nur die Art des Spiels, damit das Handy die passenden Tasten zeigt
const KINDS = [
  ['race', /forza|need for speed|\bnfs\b|assetto|beamng|dirt|\bf1\b|wreckfest|the crew|gran turismo|grid|trackmania|mario kart|truck simulator|rally|burnout|snowrunner|project cars|carx|rocket league/i],
  ['shooter', /siege|counter-strike|\bcs ?2\b|valorant|call of duty|warzone|battlefield|overwatch|apex|fortnite|pubg|halo|doom|destiny|payday|borderlands|left 4 dead|team fortress|tarkov|hunt: showdown|splitgate|the finals|far cry/i],
  ['jump', /cuphead|hollow knight|celeste|terraria|rayman|super meat|ori and|dead cells|stardew|undertale|brawlhalla|geometry dash|shovel knight|it takes two|unravel|human fall flat|castle crashers|limbo|inside/i],
  ['walk', /minecraft|grand theft|\bgta\b|roblox|elden ring|witcher|red dead|assassin|skyrim|cyberpunk|ark|rust|valheim|palworld|subnautica|sons of the forest|lego|hogwarts|tomb raider|resident evil|dark souls|no man/i],
];
const kindOf = (s) => (s?.kind === 'window' && !/ - (google chrome|mozilla firefox|microsoft\W*edge|opera|brave|discord|visual studio code)$|^(steam|discord|epic games)/i.test(s.name) && KINDS.find(([, re]) => re.test(s.name || ''))?.[0]) || '';
function tell() {
  if (guest?.ctl?.readyState === 'open') guest.ctl.send(JSON.stringify({ t: 'state', s: $('ctl').checked ? ctlState : 'off', game: kindOf(active), set }));
}
// Einmal pro Sekunde messen, regeln und bei Stillstand eingreifen
async function stats(g, change) {
  if (change) { if (g.cmd) await apply(g, { ...g.cmd, rate: Math.round(g.pilot.rate), height: g.pilot.height, codec: g.pilot.codec, fps: g.pilot.fps, act: [] }); return; } // sofort nach einer Änderung
  const r = await g.pc.getStats(); if (guest !== g || g.pc.connectionState !== 'connected') return;
  let out, src, pair, far; const all = new Map(); r.forEach((s) => all.set(s.id, s));
  for (const s of all.values()) {
    if (s.type === 'outbound-rtp' && s.kind === 'video') out = s;
    if (s.type === 'media-source' && s.kind === 'video') src = s;
    if (s.type === 'remote-inbound-rtp' && s.kind === 'video') far = s;
    if (s.type === 'transport' && s.selectedCandidatePairId) pair = all.get(s.selectedCandidatePairId);
  }
  if (!out) return;
  const now = { at: performance.now(), frames: src?.frames || 0, enc: out.framesEncoded, encTime: out.totalEncodeTime, bytes: out.bytesSent, fb: g.fb }, p = g.prev; g.prev = now;
  if (!p) return;
  const sec = (now.at - p.at) / 1000, d = (a, b) => Math.max(0, Math.round((a < b ? a : a - b) / sec)); // Zähler fangen nach einem Kodierer-Wechsel wieder bei null an
  const old = !g.fb && now.at - g.since > 6000; // Gast mit älterer Version meldet nichts zurück
  const heard = old || !!g.fb && now.at - g.fb.at < 3500, f = g.fb, q = p.fb;
  const fresh = heard && q && f !== q, got = fresh ? f.pk - q.pk : 0, gone = fresh ? Math.max(0, f.lost - q.lost) : 0;
  const enc = d(now.enc, p.enc), encMs = now.enc < p.enc ? now.encTime / Math.max(1, now.enc) * 1000 : (now.encTime - p.encTime) / Math.max(1, now.enc - p.enc) * 1000;
  const relay = pair && [pair.localCandidateId, pair.remoteCandidateId].some((i) => all.get(i)?.candidateType === 'relay');
  g.pilot.limit(Math.min(wantTop() > 1080 ? 30e6 : g.pilot.goal > 60 ? 25e6 : 15e6, f?.cell ? 5e6 : relay ? 8e6 : Infinity)); // Handynetz und Ausweichserver schonen
  if (relay && !g.soft) { g.soft = true; if (!set.rate) g.pilot.rate = Math.min(g.pilot.rate, 3e6); }
  const sent = Math.max(0, now.bytes - p.bytes) * 8 / sec;
  // Keine neue Rückmeldung in dieser Sekunde ist noch kein Stillstand
  const rec = fresh ? f.rec - q.rec : heard ? 1 : 0, dec = fresh ? f.dec - q.dec : heard ? 1 : 0;
  const cmd = g.pilot.tick({
    captured: d(now.frames, p.frames), encoded: enc, received: rec, decoded: dec, minimized: ctlState === 'minimized', heard: heard || now.at - g.since < 4000,
    gone: fresh ? gone : undefined, loss: fresh ? gone / Math.max(1, got + gone) : old ? far?.fractionLost || 0 : 0, rtt: (pair?.currentRoundTripTime || far?.roundTripTime || 0) * 1000, sent, avail: pair?.availableOutgoingBitrate || 0, target: out.targetBitrate || 0, encMs, hz, fps: g.cmd?.fps,
    height: out.frameHeight || 0, codec: /VP8/i.test(all.get(out.codecId)?.mimeType) ? 'vp8' : 'h264', max: stream?.getVideoTracks()[0]?.getSettings().height || 0,
  });
  if (relay && cmd.rate > 15e6) cmd.rate = 15e6; // der Ausweichserver ist für alle da
  g.cmd = cmd; if (g.pilot.age % 20 === 0) keep.set(tempoKey(), g.pilot.learned());
  await apply(g, cmd);
  const fps = d(now.frames, p.frames) ? `${enc} FPS` : 'Standbild';
  $('s-fps').textContent = `${out.frameHeight || 0}p, ${fps}`;
  $('s-rate').textContent = (sent / 1e6).toFixed(1).replace('.', ',') + ' Mbit/s';
  $('s-enc').textContent = `${out.powerEfficientEncoder ? 'Grafikkarte' : 'Prozessor'}, ${encMs.toFixed(0)} ms`; $('s-src').textContent = `${d(now.frames, p.frames)} FPS`; $('s-enc').title = out.encoderImplementation || '';
  $('s-ping').textContent = Math.round((pair?.currentRoundTripTime || 0) * 1000) + ' ms'; $('s-way').textContent = relay ? 'Ausweichserver' : 'direkt';
  $('tip').textContent = { pc: 'Dein PC kommt nicht hinterher.', pc30: 'Dein PC ist am Limit. Tipp: Begrenze im Spiel die FPS auf 60 oder nimm „Flüssig“.', quelle: 'Vom Spiel kommen gerade nur wenige Bilder an.', netz: 'Die Leitung hängt, ich suche einen Weg …', schwach: 'Langsame Leitung, das Bild ist kleiner gestellt.' }[cmd.why] || (set.fps === 120 && hz < 100 ? `Der Bildschirm deines Gastes zeigt nur ${Math.round(hz)} Bilder pro Sekunde.` : relay && set.rate > 15e6 ? 'Über den Umweg gehen höchstens 15 Mbit/s.' : '');
  if (g.ctl.readyState === 'open') g.ctl.send(JSON.stringify({ t: 'enc', ms: encMs, why: cmd.why }));
}
const scaleFor = (h, to) => (h / to < 1.12 ? 1 : h / to); // fast gleich groß: unverändert lassen, das spart Zeit
const MIME = { h264: 'video/H264', vp8: 'video/VP8' };
async function apply(g, cmd) {
  const s = g.sender, par = s.getParameters(), e = par.encodings?.[0]; if (!e) return;
  // Mehr Bilder oder höhere Auflösung gewünscht, als gerade aufgenommen wird: Aufnahme umstellen
  const fps = Math.max(60, cmd.fps), top = wantTop();
  if ((fps !== capNow.fps || top !== capNow.top) && !g.turn) { g.turn = true; await recapture(s, fps).catch((err) => { console.warn('Aufnahme umstellen:', err.message); Object.assign(capNow, { fps, top }); }); g.turn = false; if (guest !== g) return; return apply(g, cmd); }
  const h = stream?.getVideoTracks()[0]?.getSettings().height || 720;
  let scale = scaleFor(h, cmd.height); const act = cmd.act;
  if (act.length) console.warn('Eingriff:', act.join(','), cmd.why, JSON.stringify(g.pilot.still));
  if (act.includes('kick')) scale *= 1.15; // andere Größe = Kodierer startet neu
  const swap = (e.codec?.mimeType || g.mime || MIME.h264) !== MIME[cmd.codec], key = act.includes('key') || swap;
  if (key || act.length || Math.abs(e.maxBitrate / cmd.rate - 1) > 0.05 || Math.abs(e.scaleResolutionDownBy - scale) > 0.01 || e.maxFramerate !== cmd.fps) {
    if (swap) e.codec = par.codecs.find((c) => c.mimeType === MIME[cmd.codec]); // nur, was beide Seiten können
    if (swap && !e.codec) { delete e.codec; g.pilot.ban(cmd.codec); }
    e.maxBitrate = cmd.rate; e.scaleResolutionDownBy = scale; e.maxFramerate = cmd.fps;
    par.degradationPreference = 'maintain-framerate-and-resolution'; // der Regler entscheidet, nicht der Browser
    const opt = key ? { encodingOptions: [{ keyFrame: true }] } : undefined;
    try { await s.setParameters(par, opt); if (swap && e.codec) g.mime = MIME[cmd.codec]; } catch (err) {
      console.warn('Regler:', err.message); if (swap) g.pilot.ban(cmd.codec);
      const p2 = s.getParameters(); Object.assign(p2.encodings[0], { maxBitrate: cmd.rate, scaleResolutionDownBy: scale, maxFramerate: cmd.fps }); p2.degradationPreference = 'maintain-framerate'; await s.setParameters(p2).catch(() => {});
    }
  }
  if (act.includes('recapture')) await recapture(s).catch((err) => console.warn('Neu aufnehmen:', err.message));
  if (act.includes('ice')) g.iceRestart();
  if (act.includes('rebuild') && guest === g) { // Notlösung: Verbindung komplett neu, der Gast bleibt erlaubt
    clearInterval(g.timer); clearInterval(g.timer2); g.pc.onconnectionstatechange = null; g.pc.close(); say('Verbindung wird erneuert …');
    const fresh = newPilot({ start: 1.5e6 }); fresh.off = g.pilot.off; await connect(g.from, g.name, fresh, g.key);
  }
}

function dropGuest(msg, why) {
  const g = guest; if (!g) return;
  guest = null; clearInterval(g.timer); clearInterval(g.timer2); api.control(false); api.closePorts();
  g.tell(why ? { t: 'fail', why } : { t: 'bye' });
  g.pc.close();
  $('guest').hidden = true; $('invite').hidden = false; say((msg ? msg + ' ' : '') + 'Der Code gilt weiter.'); showState();
}
function stop() {
  dropGuest(); if (pending) { sig.send(pending.from, { t: 'bye' }); closeAsk(); }
  sig?.close(); sig = null;
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); stream = null;
  api.stop(); showState();
  $('setup').hidden = false; $('live').hidden = true; $('pick').hidden = false; $('stage').hidden = true; $('live').after($('tunebox')); $('tune').querySelector('details').open = false; $('tempo-go').hidden = false; fail(); loadSources();
}

const panel = drawPanel($('tune'), { change: (s) => useSet(s, 'hier') }); panel.show(set);
$('dc').checked = discordOn(); $('dc').onchange = () => { discordOn($('dc').checked); showState(); }; showState();
$('reload').onclick = loadSources; $('start').onclick = start; $('end').onclick = stop;
$('yes').onclick = accept;
$('no').onclick = () => { if (pending) { if (pending.dev) shut.set(pending.dev, Date.now()); sig.send(pending.from, { t: 'denied' }); } closeAsk(); };
$('fresh').onclick = () => { // alte Links und QR-Codes werden ungültig
  if (guest || !stream) return; if (pending) closeAsk(); sig?.close(0); myCode(true); openSignal();
};
function drawTrusted() {
  const all = Object.entries(hostList.all()); $('trusted').hidden = !all.length;
  $('tlist').replaceChildren(...all.map(([id, e]) => { const r = document.createElement('div'), n = document.createElement('span'), b = document.createElement('button'); r.className = 'row'; n.textContent = e.name; b.textContent = 'Vergessen'; b.onclick = () => { hostList.remove(id); if (guest?.key === e.key) dropGuest('Gerät vergessen.'); drawTrusted(); }; r.append(n, b); return r; }));
}
drawTrusted();
$('kick').onclick = () => dropGuest('Getrennt.');
$('ctl').onchange = () => { api.control($('ctl').checked); tell(); };
$('copy').onclick = () => { api.copy(prettyCode(code)); $('copy').textContent = 'Kopiert'; setTimeout(() => ($('copy').textContent = 'Code kopieren'), 1500); };
$('link').onclick = () => { api.copy(SITE + '#' + prettyCode(code)); $('link').textContent = 'Kopiert'; setTimeout(() => ($('link').textContent = 'Link kopieren'), 1500); };
$('join').onclick = () => { if (!stream || confirm('Deine Weitergabe wird dabei beendet. Weiter?')) location.href = 'client.html' + location.hash; };
api.onPanic(() => { if (stream) { stop(); fail('Alles gestoppt.'); } });
api.onControlState((s, detail) => {
  console.log('Steuerung:', s, detail);
  ctlState = s; tell();
  if (guest?.pc.connectionState === 'connected') say({ ok: guest.name + ' spielt gerade.', background: 'Steuerung pausiert: Klick wieder ins Spiel, damit ' + guest.name + ' steuern kann.', minimized: 'Dein Spiel ist minimiert. Hol es wieder nach vorne.', gone: 'Das Spielfenster ist zu.', off: guest.name + ' schaut nur zu.' }[s] || '');
});
api.hotkey().then((ok) => { if (!ok) $('hk').textContent = 'hier „Weitergabe beenden“ klicken (Tastenkürzel ist belegt)'; });
/* ---------- Leistungstest ---------- */
let pc4 = { use: { gpu: 'strong', tex: false } }; // womit die App gerade läuft
const tempoKey = () => `ro-tempo-${pc4.use.gpu}${pc4.use.tex ? '-t' : ''}`; // Messwerte gelten nur für diese Grafikkarte
const card = (s) => (/(NVIDIA|GeForce|Radeon|AMD|Intel|Arc)[^,(]*/i.exec(String(s || '').replace(/ANGLE \(\w+, /, '')) || [''])[0].trim();
function drawTempo() {
  const b = pc4.best; $('tempo-r').textContent = b ? `${card(b.card) || 'Dein PC'}: ${b.full.h > 1000 ? 1080 : b.full.h}p mit ${b.full.fps} FPS, ${Math.round(b.full.ms)} ms pro Bild.` : '';
  if (b && !keep.get(tempoKey())) keep.set(tempoKey(), { h264: { ...(b.full.h > 1000 && { 1080: b.full.ms }), 720: b.small.ms } });
}
async function runTempo() {
  if (stream) return; $('tempo').hidden = false; $('tempo-p').value = 0; $('tempo-x').focus(); let r;
  try { r = await api.tempoTest(); } catch (e) { console.warn('Leistungstest:', e.message); }
  if (r?.restart) return; // startet gleich mit der schnellsten Einstellung neu
  pc4 = await api.tempo(); drawTempo(); $('tempo').hidden = true; if (r && !r.stopped && !r.best) $('tempo-r').textContent = 'Der Test ging hier nicht. Es läuft mit der Standard-Einstellung.';
}
api.onTempo((n, of) => { $('tempo-p').max = of; $('tempo-p').value = n + 0.3; });
$('tempo-x').onclick = () => { api.tempoStop(); $('tempo').hidden = true; };
$('tempo-go').onclick = runTempo;
const first = loadSources(); let resumed = false;
api.tempo().then(async (t) => { pc4 = t; drawTempo(); await first; if (t.fresh && !resumed && !stream && !sources.some(kindOf)) runTempo(); }); // beim ersten Start, aber nie mitten in ein laufendes Spiel
// Nach einem Neustart dieselbe Weitergabe fortsetzen
window.resumeShare = async (id) => { resumed = true; await first; const s = sources.find((x) => x.id === id); if (s && !stream) { choose(s); await start(); } };
// Neue Version: lädt im Hintergrund, dann reicht ein Klick
function showNews(n) {
  if (!n) return; if (n.state === 'error') { console.warn('Update:', n.text); return byHand(); }
  $('update').hidden = n.state !== 'ready'; $('update').textContent = `Update ${n.version} einspielen`;
}
const byHand = () => fetch(SITE + 'version.json', { cache: 'no-store' }).then((r) => r.json()).then(({ version }) => { // nur falls das automatische Laden nicht klappt
  const n = (v) => String(v).split('.').reduce((a, x) => a * 1000 + +x, 0);
  api.version().then((v) => { if (n(version) > n(v)) { $('update').hidden = false; $('update').textContent = `Version ${version} holen`; } });
}).catch(() => {});
api.onNews(showNews); api.news().then(showNews);
$('update').onclick = () => { if (!guest || confirm('Dein Gast wird dabei getrennt. Jetzt aktualisieren?')) api.update(); };
