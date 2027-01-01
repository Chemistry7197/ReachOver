// "Gerät merken": Der Gast bekommt einmalig einen geheimen Schlüssel über die verschlüsselte Direktverbindung.
// Beim nächsten Mal beweist er damit, dass genau seine Verbindung (ihr Fingerabdruck) zu diesem Gerät gehört.
// Der Code allein reicht also nie, um ohne Nachfrage hereinzukommen, auch nicht für jemanden, der die Vermittlung mitliest.
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privater Modus */ } };
export const hostList = { all: () => load('ro-trusted'), get: (id) => (typeof id === 'string' && Object.hasOwn(load('ro-trusted'), id) ? load('ro-trusted')[id] : null), add(id, e) { const a = load('ro-trusted'); a[id] = e; save('ro-trusted', a); }, remove(id) { const a = load('ro-trusted'); delete a[id]; save('ro-trusted', a); } };
export const guestKeys = { get: (code) => load('ro-keys')[code] || null, set(code, e) { const a = load('ro-keys'); if (e) a[code] = e; else delete a[code]; save('ro-keys', a); } };
export const fingerprint = (sdp) => (/a=fingerprint:(\S+ [0-9A-Fa-f:]+)/.exec(sdp || '') || [])[1]?.toUpperCase() || '';
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const newKey = () => ({ id: hex(crypto.getRandomValues(new Uint8Array(8))), key: hex(crypto.getRandomValues(new Uint8Array(32))) });
// hostFp ist bei jeder Verbindung neu, ein alter Beweis lässt sich also nicht wiederverwenden
export async function proof(key, hostSdp, guestSdp) {
  const a = fingerprint(hostSdp), b = fingerprint(guestSdp); if (!a || !b || !/^[0-9a-f]{64}$/.test(key || '')) return '';
  const k = await crypto.subtle.importKey('raw', Uint8Array.from(key.match(/../g), (x) => parseInt(x, 16)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('reach-over|' + a + '|' + b)));
}
