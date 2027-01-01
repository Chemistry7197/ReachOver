// Regler: sucht laufend das beste Bild, das Kodierer UND Leitung gerade schaffen, und erkennt Stillstand.
// Er lernt, wie lange jeder Kodierer für jede Bildgröße braucht. Ein kleineres Bild nimmt er also nur, wenn es wirklich etwas bringt.
// Reine Logik ohne Browser-Aufrufe, damit sie sich testen lässt.
export const SIZES = [1440, 1080, 900, 720, 540, 360];
const NEED = { 1440: 10e6, 1080: 6e6, 900: 4.2e6, 720: 2.8e6, 540: 1.6e6, 360: 0.7e6 }; // bit/s bei 60 FPS
const GUESS = { h264: 7, vp8: 19 }; // ms pro Bild bei 1080p, bis gemessen wurde
const FLOOR = 0.5e6;
export const AUTO = { height: 0, fps: 0, rate: 0, prefer: 'mix', codec: '' }; // 0 oder '' = automatisch
export const needFor = (h, f) => NEED[h] * (f / 60) ** 0.7;

export class Pilot {
  constructor({ set = {}, cap = 15e6, start = 5e6, known = null } = {}) {
    Object.assign(this, { set: { ...AUTO, ...set }, cap, minRtt: Infinity, avg: 0, good: 0, top: 0, K: 14, t: 0, cool: 0, tol: 0.04, back: 0, cutLoss: 0, cutAt: 0, mild: 0, vain: 0, before: 0, half: false, wig: false, wigAt: -9, wigOff: 0, wigGap: 30, still: { src: 0, enc: 0, net: 0, dec: 0 }, age: 0, hz: 60, hard: 1, max: 1080, off: new Set(), quick: false, no120: 0, lag: 0 });
    this.rate = this.set.rate || start; this.table = { h264: {}, vp8: {} }; this.last = 0; this.same = 0; this.slow = 0;
    if (known) for (const c in this.table) for (const h of SIZES) if (known[c]?.[h] > 0) this.table[c][h] = { ms: known[c][h], got: Infinity, at: 0 }; // vom letzten Mal
    this.codec = this.set.codec || 'h264'; this.height = this.set.height || 720; this.choose(true);
  }
  limit(cap) { this.cap = cap; if (!this.set.rate) this.rate = Math.min(this.rate, cap); }
  change(set) { Object.assign(this.set, set); if (this.set.rate) this.rate = this.set.rate; else this.rate = Math.min(this.rate, this.cap); if (this.set.codec) this.codec = this.set.codec; this.top = 0; this.back = 0; this.choose(true); }
  learned() { const o = {}; for (const c in this.table) { o[c] = {}; for (const h in this.table[c]) if (this.table[c][h].ms < 150) o[c][h] = +this.table[c][h].ms.toFixed(1); } return o; }
  ban(codec) { this.off.add(codec); this.choose(true); } // der Gast kann diesen Kodierer nicht
  // Ziel-FPS: fest eingestellt, sonst 120 nur, wenn der Bildschirm des Gastes das zeigen kann
  get goal() { return this.set.fps || (this.hz >= 100 && this.set.prefer === 'flow' && this.age >= this.no120 || this.quick ? 120 : 60); }
  // Reicht es nicht einmal für 40, sind gleichmäßige 30 Bilder angenehmer als ruckelige
  get fps() { if (this.set.fps || this.goal > 60) return this.goal; const f = this.frames(this.codec, this.height, true); this.half = f < (this.half ? 50 : 38); return this.half ? 30 : 60; }
  turbo(s) { // automatisch auf 120, wenn Kodierer, Leitung und Spiel das hergeben, und wieder zurück, wenn nicht
    if (this.set.fps || this.hz < 100) { this.quick = false; this.lag = 0; return; }
    if (this.goal === 120) { if (this.same > 2 && s.captured > 0 && (s.captured < 75 || this.quick && s.encoded < s.captured * 0.8)) this.lag++; else this.lag = Math.max(0, this.lag - 1); if (this.lag >= 5) { this.quick = false; this.lag = 0; this.no120 = this.age + 180; } }
    else if (this.set.prefer === 'mix' && this.age >= this.no120 && this.same > 4 && this.height >= Math.min(1080, this.max * 0.93) && this.table[this.codec][this.height]?.ms < 7 && this.rate > needFor(this.height, 120) * this.hard) this.quick = true;
  }

  // s: Werte der letzten Sekunde. captured/encoded/received/decoded = Bilder, loss 0..1, rtt ms, sent bit/s, avail bit/s, encMs, height, codec, heard = Rückmeldung vom Gast da, hz = Bildschirm des Gastes
  tick(s) {
    if (s.max > 0 && s.max < 200 && this.cmd) return { ...this.cmd, act: [], why: 'mini' }; // Windows liefert beim Minimieren kurz ein winziges Bild: abwarten, nichts daraus lernen
    this.age++; if (s.hz) this.hz = s.hz; if (s.max) this.max = s.max;
    const act = []; // recapture, kick, key, ice, rebuild
    const w = this.still, n = (k, on) => (w[k] = on ? w[k] + 1 : 0);
    const moving = s.captured > 0;
    n('src', !moving && !s.minimized);
    n('enc', s.captured > 3 && s.encoded === 0);
    n('net', s.encoded > 0 && (!s.heard || s.received === 0));
    n('dec', s.heard && s.received > 0 && s.decoded === 0);

    if (w.src === 4 || w.src === 15 || (w.src && w.src % 60 === 0)) act.push('recapture');
    if (w.enc === 2) act.push('kick'); if (w.enc === 5 || w.dec === 5) this.distrust(); if (w.enc === 10) act.push('rebuild');
    if (w.net === 2) { if (!this.set.rate) { this.back = Math.max(this.back, this.rate * 0.8); this.rate = Math.max(FLOOR, this.rate / 3); } act.push('key'); } if (w.net === 6) act.push('ice'); if (w.net === 12 || (w.net > 12 && w.net % 15 === 0)) act.push('rebuild');
    if (w.dec === 2) act.push('key'); if (w.dec === 9) act.push('rebuild');

    if (moving && s.heard && !w.net) this.steer(s);
    if (moving && s.encoded > 0) { this.learn(s); this.turbo(s); }
    this.real = s.target > 0 ? (this.real || s.target) * 0.5 + s.target * 0.5 : this.rate;
    this.choose(false);
    // Unterschätzt der Browser die Leitung, bringt ihn eine kleine Änderung der Obergrenze dazu, neu zu messen
    if (s.loss > 0.03 && this.age - this.wigAt < 5) { this.wigOff = this.age + this.wigGap; this.wigGap = Math.min(240, this.wigGap * 2); this.wigAt = -9; } // verträgt die Leitung nicht, also lange lassen
    this.wig = s.avail > 0 && s.avail < this.rate * 0.8 && this.avg < 0.02 && this.age % 3 === 0 && this.age >= this.wigOff; if (this.wig) this.wigAt = this.age;
    return this.cmd = { rate: Math.round(this.rate * (this.wig ? 0.9 : 1)), height: this.height, fps: this.fps, codec: this.codec, act, why: this.why(s) };
  }

  /* ---------- Kodierer ---------- */
  learn(s) {
    const c = s.codec || this.codec, h = SIZES.find((x) => Math.abs(x - s.height) < x * 0.08) || this.height;
    if (c !== this.codec || h !== this.height) { this.same = 0; return; } // Umstellung läuft noch
    if (++this.same < 2) return;
    const want = Math.min(s.captured, s.fps || this.goal), short = s.encoded < want * 0.82, busy = s.encMs * s.encoded / 1000;
    const e = (this.table[c][h] ||= { ms: s.encMs, got: Infinity }); e.ms = e.ms * 0.6 + s.encMs * 0.4; e.at = this.age; e.can = short ? Math.min(e.can || 0, s.encoded) : Math.max((e.can || 0) * 0.97, s.encoded); // so viel hat er nachweislich geschafft
    if (short && busy > 0.45) { e.got = e.got === Infinity ? s.encoded : e.got * 0.5 + s.encoded * 0.5; this.slow = Math.min(9, this.slow + 1); } // der Kodierer selbst ist zu langsam
    else {
      // Wie aufwendig ist das Bild wirklich? Ergibt sich daraus, wie viele Bilder die erlaubte Datenmenge ergeben hat
      const took = Math.min(s.target || this.rate, Math.max(s.sent, 1) * 1.2) / needFor(h, Math.max(5, s.encoded));
      if (!short) { e.got = Infinity; this.hard = Math.max(1, Math.min(this.hard * 0.994, took)); }
      else if (!this.still.net && this.cool < 1) this.hard = Math.min(5, Math.max(1, this.hard * 0.4 + took * 0.6)); // Zeit wäre da, aber das Bild passt nicht in die Datenrate
      this.slow = Math.max(0, this.slow - 1);
    }
  }
  distrust() { this.table[this.codec][this.height] = { ms: 200, got: 1, at: this.age }; for (const h of SIZES) this.table[this.codec][h] = { ms: 200, got: 1, at: this.age }; this.choose(true); }
  // Erwartete Bilder pro Sekunde. Alte Messungen verblassen, damit später wieder mehr versucht wird.
  speed(c, h) {
    const t = this.table[c]; let e = t[h], ms;
    if (e) { const old = Math.max(0, this.age - e.at - 45) / 30; ms = e.ms * 0.85 ** old; const got = e.got === Infinity ? Infinity : e.got * 1.05 * 1.15 ** old; return Math.min(Math.max(880 / ms, e.can || 0), got); }
    const near = SIZES.filter((x) => t[x]).sort((a, b) => Math.abs(a - h) - Math.abs(b - h))[0];
    ms = near ? Math.min(t[near].ms, 880 / (t[near].can || 1)) * (h / near) ** 1.2 : GUESS[c] * (h / 1080) ** 1.2;
    return 880 / ms;
  }
  get use() { return Math.min(this.rate, (this.real || this.rate) * 1.25); } // was der Kodierer gerade wirklich ausgeben darf
  frames(c, h, line) { const fit = this.use / (needFor(h, 60) * this.hard * (c === 'vp8' ? 1.1 : 1)); return Math.min(this.goal, line ? 999 : this.speed(c, h), 60 * Math.max(0, fit) ** 1.43); }
  score(c, h) {
    const goal = this.goal, f = this.frames(c, h); if (f < 12) return f / 100;
    const sharp = Math.log2(h / 360) / Math.log2(3) * { sharp: 1.5, mix: 0.9, flow: 0.6 }[this.set.prefer], k = this.set.prefer === 'flow' ? 1.4 : 1;
    if (this.set.fps) return f / goal * 2.2 * k + sharp;
    return (Math.min(1, f / 60) ** 0.9 * 1.3 + Math.max(0, f - 60) / 60 * (k > 1 ? 0.6 : 0.25)) * k + sharp;
  }
  choose(now) {
    const sizes = this.set.height ? [this.set.height] : SIZES.filter((h) => h <= Math.max(360, Math.min(this.max * 1.08, 1440)) && (h > 360 || this.use / this.hard < 1.1e6)), free = ['h264', 'vp8'].filter((c) => !this.off.has(c)), codecs = this.set.codec && !this.off.has(this.set.codec) ? [this.set.codec] : free;
    if (!sizes.length) sizes.push(360);
    let best = null; for (const c of codecs) for (const h of sizes) { const v = this.score(c, h); if (!best || v > best.v + 1e-6) best = { c, h, v }; }
    const mine = codecs.includes(this.codec) && sizes.includes(this.height) ? this.score(this.codec, this.height) : -1;
    if (best.c === this.codec && best.h === this.height) return;
    const wait = mine < best.v * 0.6 ? 2 : best.c !== this.codec ? 5 : 4, gain = best.c !== this.codec ? 0.15 : 0.08; // Wechsel müssen sich lohnen
    if (now || mine < 0 || (best.v > mine + gain && this.age - this.last >= wait)) { this.codec = best.c; this.height = best.h; this.last = this.age; this.same = 0; }
  }

  /* ---------- Leitung ---------- */
  // Wie TCP CUBIC: Bei Stau wird die Grenze gemerkt. Danach schnell bis knapp darunter, dort lange bleiben, erst später vorsichtig mehr probieren.
  steer(s) {
    if (this.set.rate) { this.rate = this.set.rate; return; } // von Hand eingestellt
    const loss = (this.avg = this.avg * 0.4 + (s.gone !== undefined && s.gone < 5 ? 0 : s.loss) * 0.6), came = s.sent * (1 - s.loss); // ein paar verlorene Pakete sind noch kein Stau
    this.good = Math.max(this.good * 0.97, Math.min(came, this.rate * 1.5)); // so viel kam zuletzt nachweislich an
    if (s.rtt > 0) this.minRtt = Math.min(this.minRtt + 0.5, s.rtt);
    const jam = s.rtt > this.minRtt + 120 && s.rtt > this.minRtt * 1.6, probe = came > this.rate * 1.15; // der Browser testet zwischendurch selbst mit kurzen Schüben, deren Verlust zählt nicht
    if (this.cool > 0) this.cool--;
    this.mild = this.tol <= 0.04 && loss > 0.016 && !probe ? this.mild + 1 : 0;
    if (!probe && (loss > this.tol || jam || this.mild > 2)) {
      if (this.cool > 0) return;
      // Hilft Bremsen nicht gegen den Verlust, ist es schlechter Funk und kein Stau: dann damit leben
      if (!jam && this.cutLoss && this.age - this.cutAt < 12 && loss > this.cutLoss * 0.7) { if (++this.vain >= 2) { this.tol = Math.min(0.2, loss * 1.7); this.rate = this.before; this.top = this.before; this.t = 0; this.vain = 0; this.cutLoss = 0; return; } } else { this.vain = 0; this.before = this.rate; }
      const top = Math.max(FLOOR, Math.min(this.rate, s.sent > this.rate * 0.8 ? came : Math.max(came, this.good * 0.6)));
      this.K = Math.abs(top / this.top - 1) < 0.2 ? Math.min(60, this.K * 1.5) : top < 1.5e6 ? 8 : 14; // immer an derselben Stelle Stau? Dann seltener probieren
      this.top = top; this.rate = Math.max(FLOOR, top * 0.86); this.t = 0; this.cool = 3; this.cutLoss = loss; this.cutAt = this.age; return;
    }
    if (this.mild) return; // knapp: erst mal nichts ändern
    if (this.tol > 0.04 && loss < 0.02 && this.age % 20 === 0) this.tol = 0.04;
    if (this.back > this.rate) { this.rate = Math.min(this.back, this.rate * 1.35); if (this.rate >= this.back) this.back = 0; return; } // nach einem Aussetzer zügig zurück
    this.t++; const max = Math.min(this.cap, needFor(this.height, this.goal) * 3 * this.hard); // mehr als das Dreifache des Nötigen sieht niemand
    const next = this.top ? this.top * (1 + 0.14 * ((this.t - this.K) / this.K) ** 3) : this.rate * 1.07;
    this.rate = Math.max(Math.min(this.rate, this.cap), Math.min(max, next, this.rate * 1.15));
  }
  why(s) {
    if (s.minimized) return 'mini';
    if (this.still.src > 2) return 'still';
    if (this.still.enc > 1) return 'pc';
    if (this.still.net > 1) return 'netz';
    if (this.still.dec > 1) return 'gast';
    if (this.slow > 5) return 'pc30';
    if (s.captured > 0 && s.captured < Math.min(60, this.goal) * 0.6) return 'quelle';
    return !this.set.height && !this.set.rate && this.rate < 2.2e6 ? 'schwach' : '';
  }
}
