# Reach Over

Gib ein laufendes Spiel an einen Freund weiter: Er sieht es im Browser und steuert es mit Maus, Tastatur oder Touch.

**[Windows-App herunterladen](https://github.com/Chemistry7197/ReachOver/releases/latest/download/ReachOver.exe)** · **[Im Browser mitspielen](https://chemistry7197.github.io/ReachOver/)**

1. Wer das Spiel hat, startet die App, wählt das Spielfenster und klickt „Weitergeben“.
2. Der Freund öffnet den Link oder gibt den Code ein.
3. „Erlauben“ klicken. Strg + Alt + X stoppt sofort alles.

## Aufbau

- `app/` Windows-App (Electron), `app/input.js` = Maus/Tastatur über SendInput, ohne Admin-Rechte
- `src/` Oberflächen, `web/index.html` = fertige Browser-Seite (eine Datei, kann auf GitHub Pages liegen)
- Bild, Ton und Eingaben laufen direkt zwischen beiden PCs (WebRTC, verschlüsselt). Die Vermittlung übernimmt der öffentliche PeerJS-Server.

```
npm install
npm start        # starten
npm test         # Tests
npm run dist     # dist/ReachOver.exe bauen
```

Umgeht keinen Anti-Cheat. Spiele, die ferngesteuerte Eingaben blockieren, lassen sich nur anschauen.
