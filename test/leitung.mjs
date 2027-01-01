// Nachgebaute Internetleitung zwischen Host (Port A) und Gast (Port B): node leitung.mjs <A> <B> '[[ab Sekunde, Mbit, Laufzeit ms, Warteschlange ms, Verlust], ...]'
import dgram from 'node:dgram';
const [A, B, plan] = [+process.argv[2], +process.argv[3], JSON.parse(process.argv[4])]; let t0 = 0, host, guest, free = 0;
const a = dgram.createSocket('udp4'), b = dgram.createSocket('udp4'), now = () => performance.now(), at = () => plan.filter((p) => p[0] <= (t0 ? (now() - t0) / 1000 : 0)).at(-1);
const later = []; setInterval(() => { const n = now(); while (later.length && later[0][0] <= n) later.shift()[1](); }, 1); const put = (t, f) => { let i = later.length; while (i && later[i - 1][0] > t) i--; later.splice(i, 0, [t, f]); };
a.on('message', (m, r) => { host = r; if (!guest) return; if (!t0 && m.length > 900) t0 = now(); const [, mbit, ms, q, loss] = at(), n = now(); if (Math.random() < loss) return; free = Math.max(free, n); if (free - n > q || !mbit) return; free += m.length * 8 / mbit / 1000; put(free + ms, () => b.send(m, guest.port, guest.address)); });
b.on('message', (m, r) => { guest = r; if (!host) return; const [, mbit, ms, , loss] = at(); if (!mbit || Math.random() < loss) return; put(now() + ms, () => a.send(m, host.port, host.address)); });
a.bind(A, '0.0.0.0'); b.bind(B, '0.0.0.0');
