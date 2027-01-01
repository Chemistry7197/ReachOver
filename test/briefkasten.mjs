// Kleiner Nachbau von Supabase Realtime (nur Rundruf) für Tests ohne Internet
import { WebSocketServer } from 'ws';
const all = new Map();
new WebSocketServer({ host: '127.0.0.1', port: +process.argv[2] || 9000 }).on('connection', (w) => {
  w.on('message', (d) => { const m = JSON.parse(d);
    if (m.event === 'phx_join') { all.set(w, m.topic); w.send(JSON.stringify({ topic: m.topic, event: 'phx_reply', payload: { status: 'ok' }, ref: m.ref })); }
    if (m.event === 'broadcast') for (const [o, t] of all) if (o !== w && t === m.topic) o.send(JSON.stringify({ topic: t, event: 'broadcast', payload: m.payload, ref: null }));
  });
  w.on('close', () => all.delete(w));
});
