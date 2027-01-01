# Reach Over

Gib ein laufendes Spiel an einen Freund weiter: Er sieht es im Browser und steuert es mit Maus, Tastatur oder Touch.

**[Windows-App herunterladen](https://github.com/Chemistry7197/ReachOver/releases/latest/download/ReachOver-Setup.exe)** · **[Im Browser mitspielen](https://chemistry7197.github.io/ReachOver/)**

1. Wer das Spiel hat, startet die App, wählt das Spielfenster und klickt „Weitergeben“.
2. Der Freund öffnet den Link oder gibt den Code ein.
3. „Erlauben“ klicken. Strg + Alt + X stoppt sofort alles.

## Aufbau

- `app/` Windows-App (Electron), `app/input.js` = Maus/Tastatur über SendInput, ohne Admin-Rechte
- `src/` Oberflächen, `web/index.html` = fertige Browser-Seite (eine Datei, kann auf GitHub Pages liegen)
- `src/signal.js` Vermittlung: läuft Ende-zu-Ende-verschlüsselt über mehrere Server gleichzeitig (Supabase, ntfy, EMQX, HiveMQ); zwei davon brauchen nur normales HTTPS
- Bild, Ton und Eingaben laufen direkt zwischen beiden PCs (WebRTC, verschlüsselt)
- `app/upnp.js` bittet den Router, den Anschluss während der Weitergabe durchzulassen, und nimmt das am Ende zurück
- Klappt keine Direktverbindung, springt automatisch ein Ausweichserver ein. Den Zugang liefert `server/relay` (Supabase Edge Function, Geheimnisse `TURN_USER` und `TURN_PASS`)

```
npm install
npm start        # starten
npm test         # Tests
npm run dist     # dist/ReachOver-Setup.exe bauen
```

Umgeht keinen Anti-Cheat. Spiele, die ferngesteuerte Eingaben blockieren, lassen sich nur anschauen.
