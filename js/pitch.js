/* Tonhoehen-Editor (wie Melodyne): Noten als "Blobs" ueber einer Tonleiter-Spalte.
 * Ganze Spur stufenlos korrigieren (0–100 %), einzelne Noten verschieben (einrastend), Anfang/Ende ziehen. */
'use strict';
const PE = { open: false };
const NOTE_N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
const KEY_ROOT = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
const nName = m => NOTE_N[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
function peScale() { if (!PE.useKey || !P.key) return null; const r = KEY_ROOT[(P.key - 1) % 12]; return [0, 2, 4, 5, 7, 9, 11].map(s => (r + s) % 12); }
function peTgt(m) { const sc = peScale(); if (!sc) return Math.round(m); let best = Math.round(m), bd = 99; for (let k = Math.floor(m) - 2; k <= Math.ceil(m) + 2; k++) if (sc.includes(((k % 12) + 12) % 12) && Math.abs(k - m) < bd) { bd = Math.abs(k - m); best = k; } return best; }
function peCur(nt) { return nt.man != null ? nt.man : nt.c + (peTgt(nt.c) - nt.c) * PE.amount; }

async function openPitch(t) {
  if (!hasTrack(t)) { msg('Auf dieser Spur ist noch keine Aufnahme.'); return; }
  if (V.state !== 'stop') await stopAll();
  busy('Tonhöhen werden erkannt … (bei langen Aufnahmen ein paar Sekunden)');
  let an; try { an = await W.call('pitchAnalyze', { L: P.t[t].L, R: P.t[t].R }); } catch (e) { busy(); msg('Analyse hat nicht geklappt: ' + e.message, 1); return; } busy();
  if (!an.notes.length) { msg('Keine Töne gefunden – ist auf der Spur Gesang oder eine einzelne Melodie?'); return; }
  const H = an.hop;
  Object.assign(PE, { open: true, t, an, H, amount: 0, drift: 0, useKey: !!P.key, und: [], red: [], sel: new Set(), drag: null, rend: null, rendKey: '', play: null, pos: V.pos / SR, hover: -1,
    notes: an.notes.map(n => ({ a: n.a, b: n.b, c: n.c, s2: n.a * H, e2: n.b * H, man: null, pk: 0 })), dirty: true });
  for (const nt of PE.notes) { let m = 0; for (let k = nt.a; k < nt.b; k++) m = Math.max(m, an.rms[k]); nt.pk = m || 1e-9; }
  /* Ansicht: derselbe Ausschnitt wie im Hauptfenster, Tonhoehe so, dass die Noten darin passen */
  PE.v0 = V.v0; PE.span = Math.max(1, V.span);
  const cs = PE.notes.map(n => n.c).sort((a, b) => a - b), lo = cs[Math.floor(cs.length * 0.03)], hi = cs[Math.floor(cs.length * 0.97)];
  PE.pMid = (lo + hi) / 2; PE.pRange = Math.max(14, hi - lo + 6);
  const el = document.createElement('div'); el.id = 'pitchEd'; document.body.appendChild(el); PE.el = el;
  el.innerHTML = `<div class="pehead">
      <h2>Tonhöhe · ${TRK[t].name}</h2>
      <button class="pill" id="peO">${TRK[1 - t].name} mithören</button><button class="pill on" id="peV" title="Maus auf eine Note = Note hören">🔊 Vorhören</button>
      <span class="pesl" title="Zieht alle Noten zum richtigen Ton – stufenlos">Korrektur <input type="range" id="peA" min="0" max="100" step="1" value="0"><b id="peAv">0 %</b></span>
      <span class="pesl" title="Glättet langsames Wackeln in der Note, Vibrato bleibt">Schwankung <input type="range" id="peD" min="0" max="100" step="1" value="0"><b id="peDv">0 %</b></span>
      <button class="pill" id="peK"></button>
      <button class="pill" id="peU">↶</button><button class="pill" id="peR">↷</button>
      <button class="pill" id="peZ">Einzeln zurücksetzen</button>
      <div class="grow"></div><button class="pill" id="peX">Abbrechen</button><button class="pill" id="peOk" style="background:#3fbf6f;color:#06240f">Übernehmen</button></div>
    <canvas id="peCv"></canvas>
    <footer class="petrans"><button class="round s" id="peRw" title="An den Anfang (der Auswahl)">⏮</button><button class="round m play" id="peP" title="Abspielen / Stopp (Leertaste)">▶</button>
      <button class="round m" id="peS" title="Stopp">⏹</button><button class="round s" id="peL" title="Schleife: gewählte Noten immer wieder spielen">🔁</button>
      <span class="pezoom"><button class="pill" id="peZh-" title="Zeit verkleinern">Zoom −</button><button class="pill" id="peZh+" title="Zeit vergrößern">Zoom +</button>
      <button class="pill" id="peZv-" title="Mehr Töne sehen">Höhe −</button><button class="pill" id="peZv+" title="Töne größer">Höhe +</button><button class="pill" id="peZa">Alles</button></span></footer>
    <div id="peInfo"></div>`;
  const $p = id => document.getElementById(id);
  const A = $p('peA'), D = $p('peD');
  A.oninput = () => { if (!PE.slUndo) { peUndoPush(); PE.slUndo = 1; } PE.amount = A.value / 100; $p('peAv').textContent = A.value + ' %'; peChanged(); };
  D.oninput = () => { if (!PE.slUndo) { peUndoPush(); PE.slUndo = 1; } PE.drift = D.value / 100; $p('peDv').textContent = D.value + ' %'; peChanged(); };
  A.onchange = D.onchange = () => { PE.slUndo = 0; };
  $p('peK').onclick = () => { if (!P.key) { msg('Für „Tonart“ oben im Hauptfenster erst eine Tonart wählen.'); return; } peUndoPush(); PE.useKey = !PE.useKey; peChanged(); };
  $p('peU').onclick = peUndo; $p('peR').onclick = peRedo;
  $p('peZ').onclick = () => { const s = PE.sel.size ? [...PE.sel] : PE.notes.map((_, i) => i); peUndoPush(); for (const i of s) { const n = PE.notes[i]; n.man = null; n.s2 = n.a * H; n.e2 = n.b * H; } peChanged(); };
  $p('peP').onclick = () => PE.play ? peStop() : pePlay();
  $p('peS').onclick = () => { if (PE.play) peStop(); else { PE.pos = peLoopReg() ? peLoopReg()[0] / SR : 0; PE.dirty = true; } };
  $p('peRw').onclick = () => { const r = peLoopReg(); PE.pos = r ? r[0] / SR : 0; if (PE.pos < PE.v0 || PE.pos > PE.v0 + PE.span) PE.v0 = Math.max(0, PE.pos - PE.span * 0.1); PE.dirty = true; if (PE.play) { peStop(); pePlay(); } };
  PE.loop = !!V.loop; $p('peL').onclick = () => { PE.loop = !PE.loop; peUi(); msg(PE.loop ? 'Schleife an: die gewählten Noten werden immer wieder gespielt (Noten anklicken oder Bereich aufziehen).' : 'Schleife aus.'); if (PE.play) { const p = peNow(); peStop(); PE.pos = p; pePlay(); } };
  const zt = k => { const c = PE.v0 + PE.span / 2; PE.span = Math.max(0.3, Math.min(peTotal(), PE.span * k)); PE.v0 = Math.max(0, c - PE.span / 2); PE.dirty = true; };
  const zv = k => { PE.pRange = Math.max(6, Math.min(72, PE.pRange * k)); PE.dirty = true; };
  $p('peZh-').onclick = () => zt(1.4); $p('peZh+').onclick = () => zt(1 / 1.4); $p('peZv-').onclick = () => zv(1.25); $p('peZv+').onclick = () => zv(0.8);
  $p('peZa').onclick = () => { PE.v0 = 0; PE.span = peTotal(); const cs = PE.notes.map(n => peCur(n)); const lo = Math.min(...cs), hi = Math.max(...cs); PE.pMid = (lo + hi) / 2; PE.pRange = Math.max(12, hi - lo + 4); PE.dirty = true; };
  $p('peO').onclick = () => { PE.other = !PE.other; peUi(); if (PE.play) { peStop(); pePlay(); } };
  $p('peX').onclick = async () => { if (peEdited() && !(await askYes('Änderungen verwerfen?'))) return; peClose(); };
  $p('peOk').onclick = peApply;
  PE.prev = true; $p('peV').onclick = () => { PE.prev = !PE.prev; $p('peV').classList.toggle('on', PE.prev); if (!PE.prev) peAudStop(); };
  const cv = $p('peCv'); PE.cv = cv;
  cv.addEventListener('pointerdown', peDown); cv.addEventListener('pointermove', peMove); cv.addEventListener('pointerup', peUp); cv.addEventListener('pointercancel', peUp);
  cv.addEventListener('dblclick', peDbl); cv.addEventListener('pointerleave', () => { if (!PE.drag) { PE.hover = -1; clearTimeout(PE.hvT); peAudStop(); PE.dirty = true; } }); cv.addEventListener('wheel', peWheel, { passive: false });
  PE.key = (e) => peKey(e); window.addEventListener('keydown', PE.key, true);
  PE.rs = () => { PE.dirty = true; }; window.addEventListener('resize', PE.rs);
  peUi(); peLoop();
  msg('Tonhöhe: Regler „Korrektur“ zieht alle Noten zum richtigen Ton. Note in der Mitte anfassen = verschieben (rastet ein, Alt = frei), an den Enden = länger/kürzer. Doppelklick = genau auf den Ton.');
}
function peEdited() { return PE.amount > 0 || PE.drift > 0 || PE.notes.some(n => n.man != null || n.s2 !== n.a * PE.H || n.e2 !== n.b * PE.H); }
function peSnap() { return JSON.stringify({ a: PE.amount, d: PE.drift, k: PE.useKey, n: PE.notes.map(n => [n.man, n.s2, n.e2]) }); }
function peRestore(s) { const o = JSON.parse(s); PE.amount = o.a; PE.drift = o.d; PE.useKey = o.k; o.n.forEach((v, i) => { PE.notes[i].man = v[0]; PE.notes[i].s2 = v[1]; PE.notes[i].e2 = v[2]; }); }
function peUndoPush() { PE.und.push(peSnap()); if (PE.und.length > 60) PE.und.shift(); PE.red = []; }
function peUndo() { if (!PE.und.length) return; PE.red.push(peSnap()); peRestore(PE.und.pop()); peChanged(); }
function peRedo() { if (!PE.red.length) return; PE.und.push(peSnap()); peRestore(PE.red.pop()); peChanged(); }
function peChanged() { PE.dirty = true; peUi(); if (PE.play) { clearTimeout(PE.rt); PE.rt = setTimeout(() => { if (PE.play) { const p = peNow(); peStop(); PE.pos = p; pePlay(); } }, 400); } }
function peUi() { const $p = id => document.getElementById(id); if (!$p('peA')) return;
  $p('peA').value = Math.round(PE.amount * 100); $p('peAv').textContent = Math.round(PE.amount * 100) + ' %';
  $p('peD').value = Math.round(PE.drift * 100); $p('peDv').textContent = Math.round(PE.drift * 100) + ' %';
  $p('peK').textContent = 'Einrasten: ' + (PE.useKey && P.key ? KEY_NAME[P.key] : 'Halbtöne'); $p('peK').classList.toggle('on', !!(PE.useKey && P.key));
  $p('peU').disabled = !PE.und.length; $p('peR').disabled = !PE.red.length; $p('peO').classList.toggle('on', !!PE.other); $p('peO').disabled = !hasTrack(1 - PE.t);
  $p('peP').textContent = PE.play ? '⏸' : '▶'; $p('peL').classList.toggle('on', !!PE.loop); $p('peZ').textContent = PE.sel.size ? 'Auswahl zurücksetzen' : 'Einzelnes zurücksetzen'; }
function peClose() { peAudStop(); peStop(); window.removeEventListener('keydown', PE.key, true); window.removeEventListener('resize', PE.rs); cancelAnimationFrame(PE.raf); PE.el.remove(); PE.open = false; PE.rend = null; PE.an = null; }

/* ---------- Geometrie ---------- */
const PK = 58, PRUL = 24, PSB = 16;
function peGeom() { const W = PE.cv.clientWidth, Hh = PE.cv.clientHeight, rowH = (Hh - PRUL - PSB) / PE.pRange; return { W, H: Hh, rowH, x0: PK, w: W - PK }; }
function pX(sec, g) { return g.x0 + (sec - PE.v0) / PE.span * g.w; }
function pS(x, g) { return PE.v0 + (x - g.x0) / g.w * PE.span; }
function pY(m, g) { return PRUL + (PE.pMid + PE.pRange / 2 - m) * g.rowH; }
function pM(y, g) { return PE.pMid + PE.pRange / 2 - (y - PRUL) / g.rowH; }
function peTotal() { let e = 0; for (const n of PE.notes) e = Math.max(e, n.e2); return Math.max(P.t[PE.t].L.length, e) / SR + 1; }

/* ---------- Zeichnen ---------- */
function peLoop() { PE.raf = requestAnimationFrame(peLoop); if (PE.play) { PE.pos = peNow(); const g = peGeom(); const x = pX(PE.pos, g), out = x > g.x0 + g.w * 0.92 || x < g.x0;
    if (PE.follow === false) { if (!out) PE.follow = true; } else if (out) { PE.v0 = Math.max(0, PE.pos - PE.span * 0.08); } PE.dirty = true; }   /* selbst geschoben: Ansicht bleibt, bis der Abspielkopf wieder sichtbar ist */ if (PE.dirty) { PE.dirty = false; peDraw(); } }
function peDraw() {
  const cv = PE.cv, dpr = window.devicePixelRatio || 1, W = cv.clientWidth, Hh = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hh * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, Hh);
  const g = peGeom(), sc = peScale(), top = PE.pMid + PE.pRange / 2, bot = top - PE.pRange;
  /* Zeilen je Halbton */
  for (let m = Math.floor(bot); m <= Math.ceil(top); m++) { const y = pY(m + 0.5, g), pc = ((m % 12) + 12) % 12, blk = [1, 3, 6, 8, 10].includes(pc);
    c.fillStyle = sc ? (sc.includes(pc) ? '#ffffff' : '#eef1f7') : (blk ? '#f1f4fa' : '#ffffff'); c.fillRect(g.x0, y, g.w, g.rowH);
    c.fillStyle = pc === 0 ? '#c9d3e8' : '#e6ebf5'; c.fillRect(g.x0, pY(m - 0.5, g), g.w, 1);
    /* Tastatur links */
    c.fillStyle = blk ? '#2a3550' : '#ffffff'; c.fillRect(0, y, PK - 1, g.rowH); c.fillStyle = '#d6deef'; c.fillRect(0, y + g.rowH - 0.5, PK, 0.5);
    if (g.rowH >= 11 || pc === 0) { c.fillStyle = blk ? '#ffffff' : (pc === 0 ? '#18285a' : '#6c7894'); c.font = (pc === 0 ? '600 ' : '') + Math.min(12, Math.max(9, g.rowH * 0.7)) + 'px system-ui'; c.textBaseline = 'middle'; c.fillText(nName(m), 6, y + g.rowH / 2); } }
  c.fillStyle = '#c9d3e8'; c.fillRect(PK - 1, PRUL, 1, Hh - PRUL);
  /* Lineal: Takte */
  c.fillStyle = '#f4f7fd'; c.fillRect(0, 0, W, PRUL); c.fillStyle = '#6c7894'; c.font = '11px system-ui'; c.textBaseline = 'middle';
  const bs = barSec(); let step = 1; while (PE.span / bs / step > 16) step *= 2;
  for (let b = Math.floor(PE.v0 / bs / step) * step; b * bs < PE.v0 + PE.span; b += step) { const x = pX(b * bs, g); if (x < g.x0) continue; c.fillRect(x, PRUL - 8, 1, 8); c.fillText(String(b + 1), x + 3, 9); c.fillStyle = 'rgba(24,40,90,.07)'; c.fillRect(x, PRUL, 1, Hh - PRUL - PSB); c.fillStyle = '#6c7894'; }
  c.save(); c.beginPath(); c.rect(g.x0, PRUL, g.w, Hh - PRUL - PSB); c.clip();
  /* Noten */
  const H = PE.H, p = PE.an.pitch, rms = PE.an.rms, col = TRK[PE.t].col;
  PE.notes.forEach((nt, i) => {
    const xs = pX(nt.s2 / SR, g), xe = pX(nt.e2 / SR, g); if (xe < g.x0 - 5 || xs > g.x0 + g.w + 5) return;
    const cur = peCur(nt), sh = cur - nt.c, yc = pY(cur, g), sel = PE.sel.has(i), len = nt.b - nt.a, sx = (xe - xs) / len;
    if (Math.abs(sh) > 0.02 && g.rowH > 6) { c.strokeStyle = 'rgba(24,40,90,.25)'; c.setLineDash([3, 3]); c.strokeRect(xs, pY(nt.c, g) - g.rowH * 0.4, xe - xs, g.rowH * 0.8); c.setLineDash([]); }
    /* Blob: Dicke = Lautstaerke */
    c.beginPath(); const maxH = Math.max(4, g.rowH * 0.95);
    for (let k = 0; k <= len; k++) { const v = rms[Math.min(nt.a + k, nt.b - 1)] / nt.pk, h = Math.max(2, maxH * Math.sqrt(v) * 0.5); const x = xs + k * sx; if (k === 0) c.moveTo(x, yc - h); else c.lineTo(x, yc - h); }
    for (let k = len; k >= 0; k--) { const v = rms[Math.min(nt.a + k, nt.b - 1)] / nt.pk, h = Math.max(2, maxH * Math.sqrt(v) * 0.5); c.lineTo(xs + k * sx, yc + h); }
    c.closePath(); c.fillStyle = sel ? '#f0a23a' : (i === PE.hover ? mixHex(col, '#ffffff', 0.15) : col); c.globalAlpha = 0.85; c.fill(); c.globalAlpha = 1;
    c.strokeStyle = sel ? '#b86a00' : 'rgba(0,0,0,.25)'; c.lineWidth = 1; c.stroke();
    /* Tonhoehen-Linie (wie gesungen, nach der Korrektur) */
    c.beginPath(); let st = false;
    for (let k = 0; k < len; k++) { const v = p[nt.a + k]; if (v !== v) { st = false; continue; } const y = pY(v + sh - peDriftAt(nt, k), g), x = xs + (k + 0.5) * sx; if (!st) { c.moveTo(x, y); st = true; } else c.lineTo(x, y); }
    c.strokeStyle = '#18285a'; c.lineWidth = 1.3; c.stroke();
    /* Abweichung in Cent */
    if (xe - xs > 26 && g.rowH >= 9) { const ct = Math.round((cur - Math.round(cur)) * 100), a = Math.abs(ct);
      c.font = '600 10.5px system-ui'; c.fillStyle = a <= 10 ? '#1e8e4e' : a <= 25 ? '#c07a00' : '#c8372d'; c.textBaseline = 'bottom';
      c.fillText((ct > 0 ? '+' : ct < 0 ? '−' : '±') + a + ' ct', xs + 2, yc - Math.max(4, g.rowH * 0.5) - 1); }
  });
  /* Auswahl-Rahmen */
  if (PE.drag && PE.drag.kind === 'box') { const d = PE.drag; c.fillStyle = 'rgba(47,74,138,.12)'; c.strokeStyle = '#2f4a8a'; c.fillRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); c.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); }
  /* Ziehen: Zielton anzeigen */
  if (PE.drag && PE.drag.kind === 'M' && PE.drag.moved) { const nt = PE.notes[PE.drag.i], m = PE.drag.snapTo; if (m != null) { const y = pY(m, g); c.fillStyle = 'rgba(240,162,58,.18)'; c.fillRect(g.x0, y - g.rowH / 2, g.w, g.rowH); } }
  c.restore();
  /* Schleifen-Bereich im Lineal */
  { const lr = peLoopReg(); if (lr && PE.loop) { const a = pX(lr[0] / SR, g), b = pX(lr[1] / SR, g); c.fillStyle = 'rgba(63,191,111,.35)'; c.fillRect(Math.max(g.x0, a), 2, Math.max(0, b - Math.max(g.x0, a)), PRUL - 4); } }
  /* Abspielkopf */
  const xp = pX(PE.pos, g); if (xp >= g.x0) { c.fillStyle = PE.play ? '#d64034' : '#18285a'; c.fillRect(xp - 1, 0, 2, Hh - PSB); }
  /* Scrollbalken */
  const T = peTotal(), y = Hh - PSB + 3, hh = PSB - 6; c.fillStyle = '#e8edf7'; rr(c, g.x0, y, g.w, hh, hh / 2); c.fill();
  let a = g.x0 + PE.v0 / T * g.w, b = g.x0 + Math.min(T, PE.v0 + PE.span) / T * g.w; if (b - a < 24) b = a + 24; c.fillStyle = PE.drag && PE.drag.kind === 'sb' ? '#2f4a8a' : '#8b9ac0'; rr(c, a, y, b - a, hh, hh / 2); c.fill();
  peInfo();
}
function mixHex(a, b, t) { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const ch = s => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); return 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')'; }
function peDriftAt(nt, k) { if (!PE.drift) return 0; /* nur Anzeige: gleitender Mittelwert der Abweichung */
  if (!nt.sl) { const len = nt.b - nt.a, sl = new Float32Array(len), p = PE.an.pitch; let v = 0, init = false;
    for (let j = 0; j < len; j++) { const pv = p[nt.a + j]; const dv = pv === pv ? pv - nt.c : 0; if (!init) { v = dv; init = true; } v += (dv - v) * 0.06; sl[j] = v; }
    for (let j = len - 1, w = sl[len - 1]; j >= 0; j--) { w += (sl[j] - w) * 0.06; sl[j] = (sl[j] + w) * 0.5; } nt.sl = sl; }
  return Math.max(-1.5, Math.min(1.5, nt.sl[k])) * PE.drift; }
function peInfo() { const el = document.getElementById('peInfo'); if (!el) return; const i = PE.drag && PE.drag.i != null ? PE.drag.i : (PE.sel.size === 1 ? [...PE.sel][0] : PE.hover);
  if (i == null || i < 0 || !PE.notes[i]) { el.textContent = PE.notes.length + ' Noten · Mausrad = Zoom (Zeit) · Strg+Mausrad oder Mausrad über der Tastatur = Höhe zoomen · Umschalt+Mausrad = seitlich · Alt+Mausrad = höher/tiefer · Leerfläche ziehen = Noten wählen (mit 🔁 = Schleife) · Leertaste = Abspielen/Stopp'; return; }
  const nt = PE.notes[i], cur = peCur(nt), o = Math.round((nt.c - Math.round(nt.c)) * 100), ct = Math.round((cur - Math.round(cur)) * 100), f = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
  el.textContent = 'Note: gesungen ' + nName(nt.c) + ' ' + f(o) + ' Cent  →  jetzt ' + nName(cur) + ' ' + f(ct) + ' Cent' + (nt.man != null ? ' (von Hand)' : '') + ' · Länge ' + ((nt.e2 - nt.s2) / SR).toFixed(2).replace('.', ',') + ' s' + (PE.sel.size > 1 ? ' · ' + PE.sel.size + ' Noten gewählt' : ''); }

/* ---------- Maus / Finger ---------- */
function pePt(e) { const r = PE.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function peHit(x, y) { const g = peGeom();
  for (let i = PE.notes.length - 1; i >= 0; i--) { const nt = PE.notes[i], xs = pX(nt.s2 / SR, g), xe = pX(nt.e2 / SR, g), yc = pY(peCur(nt), g), hh = Math.max(7, g.rowH * 0.55);
    if (x >= xs - 3 && x <= xe + 3 && Math.abs(y - yc) <= hh) { const ez = Math.min(8, (xe - xs) / 4); return { i, zone: x < xs + ez ? 'L' : x > xe - ez ? 'R' : 'M' }; } }
  return null; }
function peNeighbors(i) { /* Grenzen fuer Zeitaenderungen: Nachbar-Noten (nach aktueller Lage) */
  const nt = PE.notes[i]; let lo = 0, hi = Infinity;
  PE.notes.forEach((o, j) => { if (j === i || PE.sel.has(j) && PE.drag && PE.drag.group) return; if (o.e2 <= nt.s2 + 1 && o.e2 > lo) lo = o.e2; if (o.s2 >= nt.e2 - 1 && o.s2 < hi) hi = o.s2; });
  return [lo, hi]; }
const PEP = new Map();   /* Finger fuer Zwei-Finger-Zoom */
function peDown(e) {
  const p = pePt(e), g = peGeom(); PE.cv.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') { PEP.set(e.pointerId, p); if (PEP.size === 2) { const [a, b] = [...PEP.values()]; PE.drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), span0: PE.span, c: pS((a.x + b.x) / 2, g), cx: (a.x + b.x) / 2 }; return; } }
  if (p.y >= g.H - PSB) { PE.drag = { kind: 'sb', x0: p.x, v0: PE.v0, T: peTotal() }; return; }
  if (p.x < PK) { PE.drag = { kind: 'kb', y0: p.y, m0: PE.pMid }; return; }
  if (p.y < PRUL) { const was = !!PE.play; if (was) peStop(); PE.pos = Math.max(0, pS(p.x, g)); PE.follow = true; PE.drag = { kind: 'rul', play: was }; PE.dirty = true; return; }   /* Lineal ziehen = Position verschieben */
  const h = peHit(p.x, p.y);
  if (h) {
    if (e.shiftKey) { PE.sel.has(h.i) ? PE.sel.delete(h.i) : PE.sel.add(h.i); } else if (!PE.sel.has(h.i)) { PE.sel.clear(); PE.sel.add(h.i); }
    const nt = PE.notes[h.i], group = h.zone === 'M' && PE.sel.size > 1;
    PE.drag = { kind: h.zone, i: h.i, x0: p.x, y0: p.y, moved: false, group, alt: e.altKey,
      base: [...PE.sel].map(j => ({ j, s2: PE.notes[j].s2, e2: PE.notes[j].e2, cur: peCur(PE.notes[j]), man0: PE.notes[j].man })), s2: nt.s2, e2: nt.e2, cur: peCur(nt), tMove: false };
    PE.dirty = true; peUi(); peAudition(h.i); return;
  }
  if (e.pointerType === 'touch') { PE.drag = { kind: 'pan', x0: p.x, y0: p.y, v0: PE.v0, m0: PE.pMid }; return; }
  if (!e.shiftKey) PE.sel.clear();
  PE.pos = Math.max(0, pS(p.x, g)); PE.drag = { kind: 'box', x0: p.x, y0: p.y, x1: p.x, y1: p.y }; PE.dirty = true; peUi();
}
function peMove(e) {
  const p = pePt(e), g = peGeom(), d = PE.drag;
  if (PEP.has(e.pointerId)) PEP.set(e.pointerId, p);
  if (d && d.kind === 'pinch') { if (PEP.size < 2) return; const [a, b] = [...PEP.values()], dd = Math.hypot(a.x - b.x, a.y - b.y); PE.span = Math.max(0.3, Math.min(peTotal(), d.span0 * d.d0 / Math.max(10, dd))); PE.v0 = Math.max(0, d.c - (d.cx - g.x0) / g.w * PE.span); PE.dirty = true; return; }
  if (!d) { const h = peHit(p.x, p.y); const hv = h ? h.i : -1; PE.cv.style.cursor = h ? (h.zone === 'M' ? 'grab' : 'ew-resize') : (p.x < PK ? 'ns-resize' : 'default');
    if (hv !== PE.hover) { PE.hover = hv; PE.dirty = true; clearTimeout(PE.hvT); if (hv >= 0) PE.hvT = setTimeout(() => { if (PE.hover === hv && !PE.drag) peAudition(hv); }, 110); else peAudStop(); } return; }
  const dx = p.x - (d.x0 || 0), dy = p.y - (d.y0 || 0);
  if (d.kind === 'rul') { PE.pos = Math.max(0, Math.min(peTotal(), pS(p.x, g))); PE.dirty = true; return; }
  if (d.kind === 'sb') { PE.follow = false; PE.v0 = Math.max(0, Math.min(d.T - PE.span, d.v0 + dx / g.w * d.T)); PE.dirty = true; return; }
  if (d.kind === 'kb') { PE.pMid = d.m0 + dy / g.rowH; PE.dirty = true; return; }
  if (d.kind === 'pan') { PE.v0 = Math.max(0, d.v0 - dx / g.w * PE.span); PE.pMid = d.m0 + dy / g.rowH; PE.dirty = true; return; }
  if (d.kind === 'box') { d.x1 = p.x; d.y1 = p.y; const xa = Math.min(d.x0, d.x1), xb = Math.max(d.x0, d.x1), ya = Math.min(d.y0, d.y1), yb = Math.max(d.y0, d.y1);
    PE.notes.forEach((nt, i) => { const xs = pX(nt.s2 / SR, g), xe = pX(nt.e2 / SR, g), yc = pY(peCur(nt), g); if (xe >= xa && xs <= xb && yc >= ya && yc <= yb) PE.sel.add(i); else if (!e.shiftKey) PE.sel.delete(i); });
    PE.dirty = true; return; }
  if (!d.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
  if (!d.moved) { d.moved = true; peUndoPush(); }
  const sec = dx / g.w * PE.span * SR, nt = PE.notes[d.i];
  if (d.kind === 'L') { const [lo] = peNeighbors(d.i); nt.s2 = Math.round(Math.max(lo, Math.min(d.e2 - 0.03 * SR, d.s2 + sec))); }
  else if (d.kind === 'R') { const [, hi] = peNeighbors(d.i); nt.e2 = Math.round(Math.min(hi, Math.max(d.s2 + 0.03 * SR, d.e2 + sec))); }
  else {
    /* waagerecht erst ab 8 px (damit beim Hoch-/Runterziehen nichts verrutscht), senkrecht stufenlos */
    if (Math.abs(dx) > 8) d.tMove = true;
    const dm = -dy / g.rowH;
    let shift = d.tMove ? sec : 0;
    if (shift) { /* Gruppe zwischen den Nachbarn halten */ let lo = -Infinity, hi = Infinity;
      for (const b of d.base) { PE.notes[b.j].s2 = b.s2; PE.notes[b.j].e2 = b.e2; }
      for (const b of d.base) { const [l, h] = peNeighbors(b.j); lo = Math.max(lo, l - b.s2); hi = Math.min(hi, h - b.e2); }
      shift = Math.max(lo, Math.min(hi, shift)); }
    for (const b of d.base) { const n = PE.notes[b.j]; n.s2 = Math.round(b.s2 + shift); n.e2 = Math.round(b.e2 + shift); n.man = b.cur + dm; }
    const sn = e.altKey ? null : peTgt(d.cur + dm); if (sn !== d.snapTo || (e.altKey && Math.abs((d.lastA || 0) - dm) > 0.25)) { d.lastA = dm; peAudition(d.i, true); } d.snapTo = sn;
  }
  PE.dirty = true;
}
function peUp(e) {
  PEP.delete(e.pointerId); if (PE.drag && PE.drag.kind === 'pinch') { if (!PEP.size) PE.drag = null; return; }
  if (PE.drag && PE.drag.kind === 'rul') { const w = PE.drag.play; PE.drag = null; if (w) { const lr = PE.loop; PE.loop = false; pePlay().finally(() => { PE.loop = lr; }); } PE.dirty = true; return; }   /* von hier weiterspielen */
  const d = PE.drag; PE.drag = null; if (!d) return;
  if ((d.kind === 'M') && d.moved) {   /* loslassen: auf den Ton einrasten (Alt = so lassen) */
    for (const b of d.base) { const n = PE.notes[b.j], dm = n.man - b.cur; n.man = Math.abs(dm) < 0.12 ? b.man0 : (e.altKey ? n.man : peTgt(n.man)); }   /* nur waagerecht bewegt: Tonhoehe bleibt wie sie war */
    peChanged(); }
  else if ((d.kind === 'L' || d.kind === 'R') && d.moved) peChanged();
  else if (PE.play && PE.loop && (d.kind === 'box' || d.kind === 'M' || d.kind === 'L' || d.kind === 'R')) { peStop(); pePlay(); }   /* neue Auswahl: Schleife springt mit */
  PE.dirty = true; peUi();
}
function peDbl(e) { const p = pePt(e), h = peHit(p.x, p.y); if (!h) return; peUndoPush(); const sel = PE.sel.has(h.i) ? [...PE.sel] : [h.i]; for (const i of sel) PE.notes[i].man = peTgt(PE.notes[i].c); peChanged(); }
function peWheel(e) { e.preventDefault(); const g = peGeom(), p = pePt(e); if (PE.play) PE.follow = false;
  if (e.altKey) { PE.pMid += (e.deltaY > 0 ? -1 : 1) * 2; }
  else if (e.ctrlKey || p.x < PK) {   /* Hoehe zoomen: Strg+Mausrad oder Mausrad ueber der Tastatur links – um die Stelle unter der Maus */
    const m = pM(p.y, g), k = e.deltaY > 0 ? 1.12 : 0.89, nr = Math.max(6, Math.min(72, PE.pRange * k)); const fr = (p.y - PRUL) / (g.H - PRUL - PSB);
    PE.pRange = nr; PE.pMid = m + nr / 2 - fr * nr; }
  else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { PE.v0 = Math.max(0, PE.v0 + (e.deltaX || e.deltaY) / g.w * PE.span); }
  else { const t = pS(p.x, g), k = e.deltaY > 0 ? 1.18 : 0.85; PE.span = Math.max(0.3, Math.min(peTotal(), PE.span * k)); PE.v0 = Math.max(0, t - (p.x - g.x0) / g.w * PE.span); }
  PE.dirty = true; }
function peKey(e) {
  if (!PE.open) return; const k = e.key;
  if (k === ' ') { e.preventDefault(); e.stopPropagation(); const now = performance.now();
    if (now - (PE.spT || 0) < 380) { PE.spT = 0; const was = PE.spWas; peStop(); const r = PE.loop ? peLoopReg() : null; PE.pos = r ? r[0] / SR : 0; if (PE.pos < PE.v0 || PE.pos > PE.v0 + PE.span) PE.v0 = Math.max(0, PE.pos - PE.span * 0.05); PE.dirty = true; if (was) pePlay(); return; }   /* zweimal = an den Anfang */
    PE.spT = now; PE.spWas = !!PE.play; PE.play ? peStop() : pePlay(); return; }
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) { e.preventDefault(); e.stopPropagation(); e.shiftKey ? peRedo() : peUndo(); return; }
  if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) { e.preventDefault(); e.stopPropagation(); peRedo(); return; }
  if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A')) { e.preventDefault(); e.stopPropagation(); PE.notes.forEach((_, i) => PE.sel.add(i)); PE.dirty = true; peUi(); return; }
  if ((k === 'ArrowUp' || k === 'ArrowDown') && PE.sel.size) { e.preventDefault(); e.stopPropagation(); peUndoPush(); for (const i of PE.sel) { const n = PE.notes[i]; n.man = peTgt(peCur(n)) + (k === 'ArrowUp' ? 1 : -1); } peChanged(); return; }
  if (k === 'Escape') { e.stopPropagation(); PE.sel.clear(); PE.dirty = true; peUi(); return; }
  e.stopPropagation();
}

/* ---------- Umrechnen, Abspielen, Uebernehmen ---------- */
function peJob() { return PE.notes.map(n => ({ a: n.a, b: n.b, c: n.c, s2: n.s2, e2: n.e2, sh: peCur(n) - n.c })); }
async function peRender() {
  const key = peSnap(); if (PE.rend && PE.rendKey === key) return PE.rend;
  const tr = P.t[PE.t]; PE.rendering = true;
  try { const r = await W.call('pitchRender', { L: tr.L, R: tr.R, pitch: PE.an.pitch, hop: PE.H, notes: peJob(), drift: PE.drift }); PE.rend = r; PE.rendKey = key; return r; }
  finally { PE.rendering = false; } }
function peNow() { if (!PE.play) return PE.pos; const el = E.ctx.currentTime - PE.play.t0; return PE.play.loopLen ? PE.play.from + ((el % PE.play.loopLen) + PE.play.loopLen) % PE.play.loopLen : PE.play.from + el; }
function peLoopReg() { if (!PE.sel.size) return null; let a = Infinity, b = 0; for (const i of PE.sel) { a = Math.min(a, PE.notes[i].s2); b = Math.max(b, PE.notes[i].e2); } return [Math.max(0, Math.round(a - 0.06 * SR)), Math.round(b + 0.06 * SR)]; }
async function pePlay() {
  if (!(await ensureAudio())) return; const ctx = E.ctx; if (ctx.state !== 'running') await ctx.resume();
  const needs = PE.rendKey !== peSnap(); if (needs) busy('Rechne die Korrektur …');
  let r; try { r = peEdited() ? await peRender() : { L: P.t[PE.t].L, R: P.t[PE.t].R }; } catch (e) { busy(); msg('Umrechnen hat nicht geklappt: ' + e.message, 1); return; } busy();
  const o = PE.other && hasTrack(1 - PE.t) ? P.t[1 - PE.t] : null, n = Math.max(r.L.length, o ? o.L.length : 0), lr = PE.loop ? peLoopReg() : null;
  const from = lr ? lr[0] / SR : Math.min(PE.pos, n / SR - 0.05);
  const st = Math.max(0, Math.round(from * SR)), len = lr ? Math.min(n, lr[1]) - st : n - st; if (len <= 0) return;
  const buf = ctx.createBuffer(2, len, SR), bl = buf.getChannelData(0), br = buf.getChannelData(1);
  const gT = lin(P.t[PE.t].gainDb || 0);
  for (let i = 0; i < len && st + i < r.L.length; i++) { bl[i] = r.L[st + i] * gT; br[i] = r.R[st + i] * gT; }
  if (o) { const gO = lin(o.gainDb || 0) * (o.mute ? 0 : 1); for (let i = 0; i < len && st + i < o.L.length; i++) { bl[i] += o.L[st + i] * gO; br[i] += o.R[st + i] * gO; } }
  if (lr) { const f = Math.min(240, len >> 3); for (let i = 0; i < f; i++) { const k = i / f; bl[i] *= k; br[i] *= k; bl[len - 1 - i] *= k; br[len - 1 - i] *= k; } }   /* Schleife ohne Knacks */
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = !!lr; src.connect(E.master || ctx.destination); const t0 = ctx.currentTime + 0.03; src.start(t0);
  src.onended = () => { if (PE.play && PE.play.src === src) { PE.play = null; peUi(); PE.dirty = true; } };
  PE.play = { src, t0, from: st / SR, loopLen: lr ? len / SR : 0 }; peUi();
}
function peStop() { if (PE.play) { const p = peNow(); try { PE.play.src.onended = null; PE.play.src.stop(); } catch (e) { } PE.play = null; PE.pos = p; } if (PE.el) peUi(); PE.dirty = true; }
async function peApply() {
  if (!peEdited()) { peClose(); return; }
  peStop(); busy('Korrektur wird eingerechnet …');
  try { const r = await peRender(); const t = PE.t, nEd = PE.notes.filter(n => Math.abs(peCur(n) - n.c) > 0.02 || n.s2 !== n.a * PE.H || n.e2 !== n.b * PE.H).length;
    undoPush(); setTrack(t, { L: r.L, R: P.t[t].R === P.t[t].L ? r.L : r.R }); peClose();
    msg('Tonhöhe übernommen: ' + nEd + ' von ' + PE.notes.length + ' Noten verändert' + (PE.amount ? ', Korrektur ' + Math.round(PE.amount * 100) + ' %' : '') + '. „↶ Zurück“ holt das Original.'); }
  catch (e) { msg('Einrechnen hat nicht geklappt: ' + e.message, 1); } finally { busy(); } }

/* ---------- Vorhoeren: Note unter der Maus kurz anspielen (mit der Tonhoehe, die sie gerade hat) ---------- */
async function peAudition(i, live) {
  if (!PE.prev || PE.play || !PE.notes[i]) return; if (!E.ctx) { if (!(await ensureAudio())) return; }
  const ctx = E.ctx; if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { return; } }
  const nt = PE.notes[i], tr = P.t[PE.t], H = PE.H; let src, rate = 1, a, b;
  if (PE.rend && PE.rendKey === peSnap() && !live) { src = PE.rend; a = nt.s2; b = nt.e2; }   /* fertig gerechnet: genau so, wie es klingen wird */
  else { src = tr; a = nt.a * H; b = nt.b * H; rate = Math.pow(2, (peCur(nt) - nt.c) / 12); }
  a = Math.max(0, a - 480); b = Math.min(src.L.length, Math.min(b + 480, a + Math.round(1.6 * SR)));   /* hoechstens 1,6 s */
  const len = b - a; if (len < 200) return;
  const buf = ctx.createBuffer(2, len, SR), l = buf.getChannelData(0), r = buf.getChannelData(1), g0 = lin(tr.gainDb || 0);
  for (let k = 0; k < len; k++) { l[k] = src.L[a + k] * g0; r[k] = src.R[a + k] * g0; }
  peAudStop();
  const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
  const g = ctx.createGain(), t = ctx.currentTime + 0.005, dur = len / SR / rate; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.012); g.gain.setValueAtTime(1, Math.max(t + 0.013, t + dur - 0.03)); g.gain.linearRampToValueAtTime(0, t + dur);
  s.connect(g); g.connect(E.master || ctx.destination); s.start(t); PE.aud = { s, g };
  s.onended = () => { if (PE.aud && PE.aud.s === s) PE.aud = null; };
}
function peAudStop() { if (PE.aud) { const { s, g } = PE.aud; PE.aud = null; try { const t = E.ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.02); s.stop(t + 0.03); } catch (e) { } } }
