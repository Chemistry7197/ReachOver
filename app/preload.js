'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('presence', (on, state) => ipcRenderer.send('presence', on, state));
if (/\/host\.html(#|$)/.test(location.href)) {
  const call = (n) => (...a) => ipcRenderer.invoke(n, ...a);
  contextBridge.exposeInMainWorld('reach', {
    sources: call('sources'), select: call('select'), control: call('control'), stop: call('stop'),
    attention: call('attention'), copy: call('copy'), hotkey: call('hotkey'), boost: call('boost'),
    openPort: call('openPort'), closePorts: call('closePorts'), version: call('version'), update: call('update'),
    tempo: call('tempo'), tempoTest: call('tempoTest'), tempoStop: call('tempoStop'), noPicture: call('noPicture'),
    onTempo: (f) => ipcRenderer.on('tempo', (_e, n, of) => f(n, of)),
    input: (m) => ipcRenderer.send('input', m),
    news: call('news'), onNews: (f) => ipcRenderer.on('news', (_e, n) => f(n)),
    onPanic: (f) => ipcRenderer.on('panic', () => f()),
    onControlState: (f) => ipcRenderer.on('control-state', (_e, s, d) => f(s, d)),
  });
} else {
  contextBridge.exposeInMainWorld('inApp', true);
}
