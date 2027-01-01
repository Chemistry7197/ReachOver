'use strict';
// Lädt neue Versionen im Hintergrund von GitHub. Eingespielt wird erst auf Klick oder beim Beenden, nie mitten im Spiel.
const { autoUpdater } = require('electron-updater');
module.exports = (tell) => {
  autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true; autoUpdater.allowPrerelease = false;
  let ready = false;
  autoUpdater.on('update-available', (i) => tell({ state: 'loading', version: i.version }));
  autoUpdater.on('update-downloaded', (i) => { ready = true; tell({ state: 'ready', version: i.version }); });
  autoUpdater.on('error', (e) => { if (!ready) tell({ state: 'error', text: String(e?.message || e).slice(0, 200) }); });
  const look = () => { if (!ready) autoUpdater.checkForUpdates().catch(() => {}); };
  look(); setInterval(look, 2 * 3600e3);
  return { install: () => { if (ready) autoUpdater.quitAndInstall(true, true); return ready; } };
};
