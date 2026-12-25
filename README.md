# AEP Tonstudio Lite – Web

Gitarre, Gesang und Sprache (Hörbuch) aufnehmen, bearbeiten, mit Effekten versehen, mischen und automatisch mastern – auf dem Windows-Laptop (Chrome/Edge), Android-Tablet und -Handy, auch offline als App.

Öffnen: https://akimepinter-collab.github.io/Tonstudio-AEP-/  
Installieren: Chrome-Menü ⋮ › „App installieren“.

MP3-Erzeugung mit LAME (lame.sourceforge.net, LGPL) – `js/lame.min.js`.

## Aufbau
- `index.html`, `css/style.css` – Oberfläche
- `js/ui.js` (Bedienung, Welle, Scrollbalken), `js/edit.js` (Schnitt, Aufnahme einbauen, Speichern), `js/engine.js` (Audio), `js/fxpanel.js` (Effekte)
- `js/dspworker.js` + `js/master.js` – Rechen-Worker, Mastering (Hörbuch nach ACX, Spotify −14 LUFS)
- `core.wasm` + `js/core.js` – Klang-Kern (aus dem C-Code des Windows-Programms übersetzt)
- `js/sepworker.js`, `models/spleeter2.onnx`, `ort/` – Spuren trennen (Gesang/Begleitung). Modell: Spleeter 2stems von Deezer (MIT-Lizenz, https://github.com/deezer/spleeter), nach ONNX umgewandelt (fp16-Gewichte); Laufzeit: ONNX Runtime Web (MIT, Microsoft)
- `js/pitch.js`, `js/pitchdsp.js` – Tonhöhen-Editor (Analyse YIN, Umrechnung TD-PSOLA)
