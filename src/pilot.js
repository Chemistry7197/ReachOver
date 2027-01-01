// Regler: passt Datenrate, Auflösung und Bildrate an die Leitung an und erkennt, an welcher Stelle das Bild stehen bleibt.
// Reine Logik ohne Browser-Aufrufe, damit sie sich testen lässt.
export const STEPS = [ // ab dieser Datenrate lohnt sich diese Stufe
  { h: 1440, fps: 60, min: 14e6 }, { h: 1080, fps: 60, min: 7e6 }, { h: 720, fps: 60, min: 3.5e6 }, { h: 540, fps: 60, min: 2e6 },
  { h: 540, fps: 30, min: 1.2e6 }, { h: 360, fps: 30, min: 0.6e6 }, { h: 270, fps: 30, min: 0 },
];
const FLOOR = 0.4e6;

export class Pilot {
  constructor({ maxHeight = 1080, cap = 15e6, start = 5e6 } = {}) {
    Object.assign(this, { maxHeight, cap, rate: start, ceil: Infinity, hold: 0, up: 0, minRtt: Infinity, slowPc: 0, easy: 0, low: 0, mild: 0, clean: 0, hard: 0, choke: 0, flow: 0, rest: 0, fpsCap: 60, still: { src: 0, enc: 0, net: 0, dec: 0 }, age: 0 });
    this.step = this.pick(start);
  }
  limit(cap) { this.cap = cap; this.rate = Math.min(this.rate, cap); }
  pick(rate) { return STEPS.findIndex((s) => s.h <= this.maxHeight && rate >= s.min); }

  // s: Werte der letzten Sekunde. captured/encoded/received/decoded = Bilder, loss 0..1, rtt ms, sent bit/s, avail bit/s, encMs, heard = Rückmeldung vom Gast da
  tick(s) {
    this.age++;
    const act = []; // recapture, kick, codec, key, ice, rebuild
    const w = this.still, n = (k, on) => (w[k] = on ? w[k] + 1 : 0);
    const moving = s.captured > 0;
    n('src', !moving && !s.minimized);
    n('enc', s.captured > 3 && s.encoded === 0);
    n('net', s.encoded > 0 && (!s.heard || s.received === 0));
    n('dec', s.heard && s.received > 0 && s.decoded === 0);

    if (w.src === 4 || w.src === 15 || (w.src && w.src % 60 === 0)) act.push('recapture');
    if (w.enc === 2) act.push('kick'); if (w.enc === 5) act.push('codec'); if (w.enc === 10) act.push('rebuild');
    if (w.net === 2) { this.drop(this.rate / 3); act.push('key'); } if (w.net === 6) act.push('ice'); if (w.net === 12 || (w.net > 12 && w.net % 15 === 0)) act.push('rebuild');
    if (w.dec === 2) act.push('key'); if (w.dec === 5) { this.drop(this.rate / 2); act.push('codec'); } if (w.dec === 9) act.push('rebuild');

    if (moving && s.heard && !w.net) this.steer(s);
    if (moving) this.load(s);
    this.content(s);
    // Bildgröße nach dem richten, was der Kodierer gerade wirklich ausgeben darf
    this.real = s.target > 0 ? (this.real || s.target) * 0.5 + s.target * 0.5 : this.rate; const use = Math.min(this.rate, this.real * 1.25);
    const old = this.step, want = Math.min(STEPS.length - 1, this.pick(use) + this.hard);
    if (want > old && (this.forced || use < STEPS[old].min * 0.85)) { this.step = want; this.up = 0; } // schlechter: sofort
    else if (want < old) { if (++this.up >= 4) { this.step = old - 1; this.up = 0; } } else this.up = 0; // besser: vorsichtig
    this.forced = false; const t = STEPS[this.step]; this.fps = Math.min(t.fps, this.fpsCap);
    return { rate: Math.round(this.rate), height: t.h, fps: this.fps, act, why: this.why(s) };
  }
  drop(to) { this.rate = Math.max(FLOOR, Math.min(this.rate, to)); this.hold = 8; }
  steer(s) {
    // Glätten: ein paar verlorene Pakete sind noch kein Stau
    const loss = (this.avg = (this.avg || 0) * 0.5 + (s.gone !== undefined && s.gone < 5 ? 0 : s.loss) * 0.5);
    // Der Browser schickt zwischendurch kurze Testschübe weit über unserer Rate. Gehen die verloren, ist das kein Stau:
    // Was trotzdem ankam, zeigt sogar, wie viel die Leitung mindestens schafft.
    const came = s.sent * (1 - s.loss), probe = came > this.rate * 1.15;
    if (probe) this.ceil = Math.max(this.ceil, came * 0.8);
    if (s.rtt > 0) this.minRtt = Math.min(this.minRtt + 0.5, s.rtt);
    const jam = s.rtt > this.minRtt + 120 && s.rtt > this.minRtt * 1.6;
    if (!probe && (loss > 0.04 || jam)) { // Leitung voll: merken, wo die Grenze liegt, und darunter bleiben
      const real = s.sent > 0 ? Math.min(this.rate, s.sent * (1 - loss)) : this.rate * (1 - loss); // so viel kam wirklich an
      this.hold--; this.clean = 0;
      if (this.hold < 6) { this.ceil = Math.max(FLOOR, real * 0.95, this.rate * 0.45); this.drop(Math.max(this.rate * 0.45, real * 0.85)); }
    } else if (!probe && loss > 0.012 && this.mild < 4) { // knapp drüber: etwas Luft lassen. Bleibt der Verlust trotzdem, liegt es am Funk und nicht an uns
      if (this.hold-- <= 4) { this.mild++; this.ceil = this.rate = Math.max(FLOOR, this.rate * 0.92); this.hold = 8; this.clean = 0; }
    } else if (this.hold > 0) this.hold--;
    else if (probe || loss < 0.012 || this.mild >= 4) {
      if (loss < 0.005 && this.age % 10 === 0) this.mild = 0;
      if (++this.clean % 5 === 0) this.ceil *= (this.ceil < 1.5e6 ? 1.2 : 1.05) + Math.min(0.3, this.clean / 150); // je länger alles glatt läuft, desto mutiger
      this.rate = Math.min(this.cap, this.ceil, this.rate * 1.07);
    }
    if (s.avail > 0 && s.avail < this.rate * 0.6) { if (++this.low >= 2) this.rate = Math.max(FLOOR, s.avail); } else this.low = 0;
  }
  // Sehr bewegtes Bild: Verwirft der Kodierer Bilder, weil sie nicht in die Datenrate passen, hilft nur ein kleineres Bild
  content(s) {
    const goal = Math.min(s.captured, this.fps || 60); if (this.rest > 0) this.rest--;
    if (s.captured > 10 && s.encoded > 0 && s.encoded < goal * 0.7) { this.flow = 0; if (++this.choke >= 2 && !this.rest) { this.choke = 0; this.rest = 2; if (this.step < STEPS.length - 1) { this.hard = this.step + 1 - this.pick(this.rate); this.forced = true; } } }
    else { this.choke = 0; if (s.encoded >= goal * 0.9 && ++this.flow > 25 && this.hard > 0) { this.hard--; this.flow = 0; } }
    this.hard = Math.max(0, this.hard);
  }
  // PC überlastet? Lieber gleichmäßige 30 Bilder als ruckelige 60
  load(s) {
    const busy = s.encMs > 800 / Math.max(1, this.fpsCap) || (s.captured < (this.fps || 60) * 0.57);
    this.slowPc = busy ? this.slowPc + 1 : Math.max(0, this.slowPc - 2); this.easy = busy ? 0 : this.easy + 1;
    if (this.slowPc >= 5) { this.slowPc = 0; if (this.fpsCap === 60) this.fpsCap = 30; else if (s.encMs > 27 && this.maxHeight > 540) { this.maxHeight = this.maxHeight > 720 ? 720 : 540; this.step = Math.max(this.step, this.pick(this.rate)); } }
    if (this.fpsCap === 30 && this.easy > 90) { this.fpsCap = 60; this.easy = 0; }
  }
  why(s) {
    if (s.minimized) return 'mini';
    if (this.still.src > 2) return 'still';
    if (this.still.enc > 1) return 'pc';
    if (this.still.net > 1) return 'netz';
    if (this.still.dec > 1) return 'gast';
    if (this.fpsCap === 30) return 'pc30';
    return STEPS[this.step].h < 540 || STEPS[this.step].fps < 60 ? 'schwach' : '';
  }
}
