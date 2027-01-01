'use strict';
// Bittet den Router per UPnP, einen UDP-Anschluss vorübergehend durchzulassen.
// Viele Router erlauben das, manche (oft FRITZ!Box) erst nach Freigabe. Klappt es nicht, passiert einfach nichts.
const dgram = require('dgram'), http = require('http');
const SSDP = { host: '239.255.255.250', port: 1900 };
const lanIp = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const isPublic = (ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip) && !lanIp(ip) && !/^(0|127|169\.254|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip);

function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((ok, no) => {
    const r = http.request(url, { method, headers, timeout: 2500 }, (res) => {
      let s = ''; res.setEncoding('utf8');
      res.on('data', (d) => { s += d; if (s.length > 300000) r.destroy(new Error('zu groß')); });
      res.on('end', () => (res.statusCode === 200 ? ok(s) : no(new Error('HTTP ' + res.statusCode))));
    });
    r.on('timeout', () => r.destroy(new Error('Zeit'))); r.on('error', no); r.end(body);
  });
}
function find(local, target = SSDP) {
  return new Promise((ok, no) => {
    const s = dgram.createSocket('udp4'), end = setTimeout(() => { s.close(); no(new Error('kein UPnP')); }, 2500);
    s.on('error', (e) => { clearTimeout(end); s.close(); no(e); });
    s.on('message', (m, from) => {
      const url = /^location:\s*(http:\/\/\S+)/im.exec(m.toString())?.[1];
      try { if (!url || new URL(url).hostname !== from.address) return; } catch { return; } // nur das Gerät selbst
      clearTimeout(end); s.close(); ok(url);
    });
    s.bind(0, local, () => { for (const st of ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2']) s.send(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${st}\r\n\r\n`, target.port, target.host); });
  });
}
async function gateway(local, target) {
  const url = await find(local, target), xml = await request(url);
  for (const m of xml.matchAll(/<service>([\s\S]*?)<\/service>/g)) {
    const type = /<serviceType>\s*(urn:schemas-upnp-org:service:WAN(?:IP|PPP)Connection:\d)\s*</.exec(m[1])?.[1], path = /<controlURL>\s*([^<\s]+)/.exec(m[1])?.[1];
    if (!type || !path) continue;
    const control = new URL(path, url); if (control.hostname !== new URL(url).hostname) continue;
    const call = (name, args = {}) => request(control, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${type}#${name}"` }, body: `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${name} xmlns:u="${type}">${Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</u:${name}></s:Body></s:Envelope>` });
    const ip = /<NewExternalIPAddress>([^<]*)</.exec(await call('GetExternalIPAddress'))?.[1]?.trim() || '';
    if (isPublic(ip)) return { ip, call };
  }
  throw new Error('kein passender Anschluss');
}

class Ports {
  constructor(target) { this.target = target; this.gw = new Map(); this.open = new Map(); }
  // Gibt die öffentliche Adresse zurück oder ''
  async add(local, port) {
    if (!lanIp(local) || !Number.isInteger(port) || port < 1024 || port > 65535) return '';
    try {
      if (!this.gw.has(local)) { const g = gateway(local, this.target); this.gw.set(local, g); g.catch(() => setTimeout(() => this.gw.delete(local), 60000).unref?.()); }
      const g = await this.gw.get(local);
      await g.call('AddPortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'UDP', NewInternalPort: port, NewInternalClient: local, NewEnabled: 1, NewPortMappingDescription: 'Reach Over', NewLeaseDuration: 14400 });
      this.open.set(port, g);
      return g.ip;
    } catch { return ''; }
  }
  async clear() {
    const all = [...this.open]; this.open.clear();
    await Promise.allSettled(all.map(([port, g]) => g.call('DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'UDP' })));
  }
}
module.exports = { Ports, isPublic };
