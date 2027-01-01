/* Bedienung: Start, Welle, Spuren, Knoepfe, Menues, Einstellungen, Tipps, Mixdown-Fenster. */
'use strict';
const $ = id => document.getElementById(id);
let wakeLock = null;

/* ---------- kleine Helfer ---------- */
function msg(t, warn) { const m = $('msg'); m.textContent = t; m.classList.toggle('warn', !!warn); }
let busyEl = null;
function busy(t) { if (busyEl) { busyEl.remove(); busyEl = null; } if (t) { busyEl = document.createElement('div'); busyEl.className = 'busy'; busyEl.textContent = t; document.body.appendChild(busyEl); } }
function closeMenu() { $('menu').classList.add('hidden'); if ($('panel').classList.contains('hidden')) $('overlay').classList.add('hidden'); }
function showMenu(anchor, items) {
  const m = $('menu'); m.innerHTML = ''; $('overlay').classList.remove('hidden');
  for (const it of items) { if (!it) continue;
    if (it.sep) { const s = document.createElement('div'); s.className = 'sep'; m.appendChild(s); continue; }
    const d = document.createElement('div'); d.className = 'mi' + (it.hd ? ' hd' : '') + (it.dis ? ' dis' : '');
    d.innerHTML = (it.hd ? '' : `<span class="ck">${it.ck ? '✓' : ''}</span>`) + `<span>${it.hd || it.t}</span>`;
    if (it.f && !it.dis) d.onclick = (e) => { e.stopPropagation(); closeMenu(); setTimeout(it.f, 10); };
    m.appendChild(d); }
  m.classList.remove('hidden');
  let x, y; if (anchor instanceof Element) { const r = anchor.getBoundingClientRect(); x = r.left; y = r.bottom + 4; } else { x = anchor.x; y = anchor.y; }
  const W = window.innerWidth, H = window.innerHeight, mw = m.offsetWidth, mh = m.offsetHeight;
  if (x + mw > W - 6) x = W - mw - 6; if (x < 6) x = 6; if (y + mh > H - 6) y = Math.max(6, (anchor instanceof Element ? anchor.getBoundingClientRect().top : y) - mh - 4); if (y < 6) y = 6;
  m.style.left = x + 'px'; m.style.top = y + 'px';
}
function dialog(html, onBuild) { return new Promise(ok => { $('overlay').classList.remove('hidden'); const d = document.createElement('div'); d.className = 'dlg'; d.innerHTML = html; document.body.appendChild(d);
  const done = (v) => { d.remove(); if ($('panel').classList.contains('hidden') && $('menu').classList.contains('hidden')) $('overlay').classList.add('hidden'); ok(v); }; onBuild(d, done); }); }
function askText(prompt, val) { return dialog(`<p>${prompt}</p><input type="text" maxlength="60"><div class="btns"><button class="pill" data-c>Abbrechen</button><button class="pill primary" data-o>OK</button></div>`, (d, done) => {
  const inp = d.querySelector('input'); inp.value = val || ''; setTimeout(() => inp.focus(), 50);
  d.querySelector('[data-c]').onclick = () => done(null); d.querySelector('[data-o]').onclick = () => done(inp.value.trim() || null);
  inp.onkeydown = (e) => { if (e.key === 'Enter') done(inp.value.trim() || null); if (e.key === 'Escape') done(null); }; }); }
function askNum(prompt, val, mn, mx) { return dialog(`<p>${prompt}</p><input type="number" inputmode="decimal" min="${mn}" max="${mx}" step="1"><div class="btns"><button class="pill" data-c>Abbrechen</button><button class="pill primary" data-o>OK</button></div>`, (d, done) => {
  const inp = d.querySelector('input'); inp.value = val; setTimeout(() => { inp.focus(); inp.select(); }, 50); const ok = () => { const v = parseFloat(String(inp.value).replace(',', '.')); done(isFinite(v) ? Math.max(mn, Math.min(mx, v)) : null); };
  d.querySelector('[data-c]').onclick = () => done(null); d.querySelector('[data-o]').onclick = ok; inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); }; }); }
function askYes(prompt, yes, no) { return dialog(`<p>${prompt}</p><div class="btns"><button class="pill" data-c>${no || 'Nein'}</button><button class="pill primary" data-o>${yes || 'Ja'}</button></div>`, (d, done) => {
  d.querySelector('[data-c]').onclick = () => done(false); d.querySelector('[data-o]').onclick = () => done(true); }); }
function closePanel() { $('panel').classList.add('hidden'); $('panel').innerHTML = ''; $('overlay').classList.add('hidden'); if (MIXP.src) { try { MIXP.src.stop(); } catch (e) { } MIXP.src = null; } redraw(); updUi(); }
function afterChange() { scheduleSave(); scheduleCal(); E.syncAll(); updUi(); redraw(); }

/* ---------- Welle ---------- */
const CV = { cv: null, W: 0, H: 0, rul: 24, sb: 18, ptrs: new Map(), g: null, dirty: true };
function lanes() { const top = CV.rul + 2, h = (CV.H - top - 4 - CV.sb) / 2; return [{ t: 1, y: top, h: h - 3 }, { t: 0, y: top + h + 3, h: h - 3 }]; }   /* Gesang oben, Gitarre unten */
function laneOf(t) { return lanes().find(l => l.t === t); }
const s2x = s => (s / SR - V.v0) / V.span * CV.W, x2s = x => (V.v0 + x / CV.W * V.span) * SR;
function snapS(s) {
  const r = SET.snap; if (!r) return Math.max(0, s); const u = r === 1 ? barSec() : (r === 2 ? 4 * 60 / P.bpm : r === 3 ? 2 * 60 / P.bpm : r === 4 ? 60 / P.bpm : 30 / P.bpm);
  return Math.max(0, Math.round(s / SR / u) * u * SR); }
function peaks(i) { const t = P.t[i]; if (!t.L) return null; if (t._pk && t._pk.ver === t.ver && t._pk.L === t.L) return t._pk.m;
  const B = 256, n = Math.ceil(t.L.length / B), m = new Float32Array(n); const R = t.R || t.L;
  for (let k = 0; k < n; k++) { let mx = 0; const e = Math.min(t.L.length, (k + 1) * B); for (let j = k * B; j < e; j++) { const v = Math.abs(t.L[j]); if (v > mx) mx = v; if (R !== t.L) { const w = Math.abs(R[j]); if (w > mx) mx = w; } } m[k] = mx; }
  t._pk = { ver: t.ver, L: t.L, m }; return m; }
function redraw() { CV.dirty = true; }
/* Scrollbalken unten: ganze Laenge der Aufnahme, der Balken zeigt den sichtbaren Ausschnitt */
function sbTotal() { const L = (Math.max(tlLen(), E.rec ? E.rec.at + E.rec.peaks.length * 480 : 0)) / SR; return Math.max(V.v0 + V.span, L * 1.04 + 2); }
function sbGeom() { const y = CV.H - CV.sb + 3, h = CV.sb - 6, x0 = 6, w = CV.W - 12, T = sbTotal(); let a = x0 + V.v0 / T * w, b = x0 + (V.v0 + V.span) / T * w; if (b - a < 28) { const m = (a + b) / 2; a = Math.max(x0, m - 14); b = Math.min(x0 + w, a + 28); } return { y, h, x0, w, T, a, b }; }
function sbDraw(c) { const g = sbGeom(); c.fillStyle = '#e8edf7'; rr(c, g.x0, g.y, g.w, g.h, g.h / 2); c.fill();
  c.fillStyle = CV.g && CV.g.sb ? '#2f4a8a' : '#8b9ac0'; rr(c, g.a, g.y, g.b - g.a, g.h, g.h / 2); c.fill(); }
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function draw() {
  const cv = CV.cv, dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); placeLaneUi(); }
  CV.W = W; CV.H = H; const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  /* Taktlineal */
  c.fillStyle = '#eef2fa'; c.fillRect(0, 0, W, CV.rul); const bs = barSec(); let step = 1; while (V.span / bs / step > W / 46) step *= 2;
  c.font = '600 13px system-ui'; c.textAlign = 'left';
  for (let b = Math.floor(V.v0 / bs / step) * step; b * bs < V.v0 + V.span; b += step) { const x = s2x(b * bs * SR); if (x < -40) continue; c.fillStyle = '#18285a'; c.fillText(String(b + 1), x + 3, 16); c.fillStyle = '#9aa6c4'; c.fillRect(x, 6, 1.5, CV.rul - 6); }
  for (const ln of lanes()) {
    const t = P.t[ln.t], tr = TRK[ln.t], sel = V.cur === ln.t;
    c.fillStyle = tr.bg; c.fillRect(0, ln.y, W, ln.h);
    c.strokeStyle = 'rgba(24,40,90,.07)'; c.lineWidth = 1;
    for (let b = Math.floor(V.v0 / bs); b * bs < V.v0 + V.span; b++) { const x = s2x(b * bs * SR); c.beginPath(); c.moveTo(x, ln.y); c.lineTo(x, ln.y + ln.h); c.stroke(); }
    if (sel) { c.strokeStyle = '#18285a'; c.lineWidth = 2.5; c.strokeRect(1.25, ln.y + 1.25, W - 2.5, ln.h - 2.5); }
    /* Markierung */
    if (hasSel() && (SET.both || sel)) { const a = s2x(V.selA), b = s2x(V.selB); c.fillStyle = 'rgba(59,111,216,.22)'; c.fillRect(a, ln.y, b - a, ln.h); }
    const mid = ln.y + ln.h / 2, hh = ln.h / 2 - 4;
    if (t.L) { const pk = peaks(ln.t); let mx = 0; for (let k = 0; k < pk.length; k += 4) if (pk[k] > mx) mx = pk[k]; const g = mx > 1e-4 ? Math.min(15.8, 0.9 / Math.sqrt(mx)) : 1;
      c.fillStyle = t.mute ? '#b9bfcc' : tr.col; const spp = V.span * SR / W;
      for (let x = 0; x < W; x++) { const s0 = x2s(x), s1 = s0 + spp; if (s1 < 0) continue; if (s0 >= t.L.length) break; let v = 0;
        if (spp >= 256) { const k0 = Math.max(0, Math.floor(s0 / 256)), k1 = Math.min(pk.length, Math.ceil(s1 / 256)); for (let k = k0; k < k1; k++) if (pk[k] > v) v = pk[k]; }
        else { const a = Math.max(0, Math.floor(s0)), b = Math.min(t.L.length, Math.ceil(s1) + 1); for (let j = a; j < b; j++) { const w = Math.abs(t.L[j]); if (w > v) v = w; } }
        const a2 = Math.min(1, Math.sqrt(v) * g) * hh; if (a2 >= 0.5) c.fillRect(x, mid - a2, 1, a2 * 2); } }
    else if (!(E.rec && V.recT === ln.t)) { c.fillStyle = '#8a95b0'; c.font = '14px system-ui'; c.textAlign = 'center'; c.fillText(ln.t === 1 ? 'Gesang: Spur antippen, dann ⏺' : 'Gitarre: Spur antippen, dann ⏺', W / 2, mid + 5); c.textAlign = 'left'; }
    /* laufende Aufnahme */
    if (E.rec && V.recT === ln.t && E.rec.peaks.length) { const R = E.rec; c.fillStyle = '#d64034'; const step2 = 480;
      for (let k = 0; k < R.peaks.length; k++) { const x = s2x(R.at + k * step2); if (x < -2 || x > W) continue; const a2 = Math.min(1, Math.sqrt(R.peaks[k]) * 1.6) * hh; c.fillRect(x, mid - a2, Math.max(1, s2x(step2) - s2x(0)), a2 * 2); } }
  }
  sbDraw(c);
  /* Cursor / Abspielkopf */
  const x = s2x(V.pos); c.fillStyle = V.state === 'rec' ? '#d64034' : '#18285a'; c.fillRect(x - 1, CV.rul, 2, H - CV.rul - CV.sb);
  c.beginPath(); c.moveTo(x - 7, 0); c.lineTo(x + 7, 0); c.lineTo(x, 10); c.closePath(); c.fill();
  if (V.state === 'rec' && E.rec) { const xa = s2x(E.rec.at); c.fillStyle = 'rgba(214,64,52,.5)'; c.fillRect(xa - 1, CV.rul, 2, H - CV.rul - CV.sb); }
}
function placeLaneUi() {
  const ui = $('laneUi'); ui.innerHTML = ''; if (CV.cv) { CV.W = CV.cv.clientWidth; CV.H = CV.cv.clientHeight; }
  for (const ln of lanes()) { const i = ln.t, t = P.t[i], d = document.createElement('div'); d.className = 'lanehead' + (V.cur === i ? ' sel' : ''); d.style.top = (ln.y + 3) + 'px'; d.style.height = Math.max(30, ln.h - 6) + 'px';
    /* Spurkopf links neben der Welle (verdeckt nichts): Name, darunter die Knoepfe */
    d.innerHTML = `<span class="nm" style="color:${TRK[i].col}">${TRK[i].name}</span><span class="row2"><button data-a="m" class="${t.mute ? 'on' : ''}">M</button><button data-a="fx" class="${t.fxOn ? 'on' : ''}">FX</button><button data-a="fxw">▾</button>${t.L ? '<button data-a="x" class="x">×</button>' : ''}</span>
      <span class="row2"><button data-a="dn">−</button><span class="db">${t.gainDb > 0 ? '+' : ''}${Math.round(t.gainDb)} dB</span><button data-a="up">+</button></span>`;
    d.querySelectorAll('button').forEach(b => b.onclick = (e) => { e.stopPropagation(); laneAct(i, b.dataset.a); });
    d.onclick = () => { V.cur = i; placeLaneUi(); redraw(); updUi(); };
    d.onpointerdown = (e) => e.stopPropagation(); ui.appendChild(d); }
}
async function laneAct(i, a) {
  const t = P.t[i]; V.cur = i;
  if (a === 'm') { t.mute = t.mute ? 0 : 1; msg(t.mute ? TRK[i].name + ' ist stumm.' : TRK[i].name + ' ist wieder hörbar.'); }
  if (a === 'fx') { if (!t.fx) fxOf(i); t.fxOn = t.fxOn ? 0 : 1; t.calOk = false; scheduleCal(); msg(t.fxOn ? 'Effekte an (' + TRK[i].name + ') – gleich laut wie ohne, nur der Klang ändert sich.' : 'Effekte aus (' + TRK[i].name + ', trocken).'); }
  if (a === 'fxw') { await ensureAudio(); openFx(i); }
  if (a === 'dn' || a === 'up') { t.gainDb = Math.max(-30, Math.min(12, t.gainDb + (a === 'up' ? 1 : -1))); }
  if (a === 'x') { if (V.state !== 'stop') stopAll(); opClearTrack(i); }
  E.syncTrack(i); scheduleSave(); placeLaneUi(); redraw(); updUi();
}
/* Finger / Maus auf der Welle */
function cvDown(e) {
  const r = CV.cv.getBoundingClientRect(); const p = { x: e.clientX - r.left, y: e.clientY - r.top }; CV.cv.setPointerCapture(e.pointerId); CV.ptrs.set(e.pointerId, p);
  if (CV.ptrs.size === 2) { if (V.state === 'play') V.follow = false; const q = [...CV.ptrs.values()]; CV.g = { pinch: true, d0: Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y), cx: (q[0].x + q[1].x) / 2, v0: V.v0, span: V.span }; return; }
  if (p.y >= CV.H - CV.sb) { const g = sbGeom(); CV.g = { sb: true, x0: p.x, v0: V.v0, T: g.T, w: g.w };
    if (p.x < g.a || p.x > g.b) { V.v0 = Math.max(0, Math.min(g.T - V.span, (p.x - g.x0) / g.w * g.T - V.span / 2)); CV.g.v0 = V.v0; }   /* daneben geklickt: dorthin springen */
    V.follow = false; redraw(); return; }
  if (p.y < CV.rul && V.state !== 'rec') {   /* Takt-Lineal: anfassen und ziehen = Abspielposition verschieben (auch waehrend des Abspielens) */
    CV.g = { rul: true, x0: p.x, y0: p.y, t0: V.v0 + p.x / CV.W * V.span, span0: V.span, moved: false, play: V.state === 'play' }; return; }
  CV.g = { x0: p.x, y0: p.y, moved: false, sel: false, t0: performance.now(), mouse: e.pointerType === 'mouse', sh: e.shiftKey };
}
function cvMove(e) {
  if (!CV.ptrs.has(e.pointerId) || !CV.g) return; const r = CV.cv.getBoundingClientRect(); const p = { x: e.clientX - r.left, y: e.clientY - r.top }; CV.ptrs.set(e.pointerId, p); const g = CV.g;
  if (g.pinch && CV.ptrs.size >= 2) { const q = [...CV.ptrs.values()]; const d = Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y), cx = (q[0].x + q[1].x) / 2;
    const span = Math.max(0.05, Math.min(3600, g.span * g.d0 / Math.max(20, d))); const tAt = g.v0 + g.cx / CV.W * g.span; V.span = span; V.v0 = Math.max(0, tAt - cx / CV.W * span); redraw(); return; }
  if (g.pinch) return;
  if (g.sb) { V.v0 = Math.max(0, Math.min(g.T - V.span, g.v0 + (p.x - g.x0) / g.w * g.T)); redraw(); return; }
  if (g.rul) {   /* Takt-Lineal: nach unten ziehen = groesser (hineinzoomen), nach oben = kleiner, seitlich = verschieben */
    const dx = p.x - g.x0, dy = p.y - g.y0; if (!g.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return; g.moved = true; if (V.state === 'play') V.follow = false;
    const tot = Math.max(10, tlLen() / SR * 1.1 + 5); V.span = Math.max(0.05, Math.min(tot, g.span0 * Math.exp(-dy / 90)));
    V.v0 = Math.max(0, g.t0 - p.x / CV.W * V.span); CV.cv.style.cursor = 'zoom-in'; redraw(); return; }
  if (!g.moved && Math.abs(p.x - g.x0) > (g.mouse ? 4 : 9)) { g.moved = true; g.sel = true; if (V.state === 'rec') { g.sel = false; return; } const ln = lanes().find(l => g.y0 >= l.y && g.y0 < l.y + l.h); if (ln) V.cur = ln.t; g.a = g.sh && V.pos >= 0 ? V.pos : snapS(x2s(g.x0)); placeLaneUi(); }
  if (g.sel) { const b = snapS(x2s(p.x)); V.selA = Math.min(g.a, b); V.selB = Math.max(g.a, b); if (p.x > CV.W - 20) V.v0 += V.span * 0.02; if (p.x < 20 && V.v0 > 0) V.v0 = Math.max(0, V.v0 - V.span * 0.02); redraw(); updUi(); }
}
function cvUp(e) {
  const g = CV.g; CV.ptrs.delete(e.pointerId); if (!g) return; if (g.pinch) { if (!CV.ptrs.size) CV.g = null; return; }
  if (g.sb) { CV.g = null; redraw(); return; }
  if (g.rul) { CV.g = null; CV.cv.style.cursor = ''; if (!g.moved) { V.pos = Math.max(0, Math.min(tlLen(), Math.round(snapS(x2s(g.x0))))); V.follow = true; if (g.play) play(true); } redraw(); updUi(); return; }   /* nur getippt: Position setzen */
  if (!g.moved) { const ln = lanes().find(l => g.y0 >= l.y && g.y0 < l.y + l.h); if (ln && V.state !== 'rec') V.cur = ln.t;
    if (g.sh && V.state !== 'rec') { const s = Math.max(0, Math.round(snapS(x2s(g.x0)))), a = V.pos; V.selA = Math.min(a, s); V.selB = Math.max(a, s); if (hasSel()) msg('Markiert: ' + fmtTime((V.selB - V.selA) / SR) + ' – jetzt z. B. Löschen, Ausschneiden …'); }
    else { V.selA = V.selB = -1; const s = Math.max(0, Math.round(snapS(x2s(g.x0)))); V.pos = s; V.follow = true; if (V.state === 'play') play(true); }   /* Raster aus = stufenlos, sonst rastet der Cursor ein */   /* Cursor: immer genau dort, wo geklickt wurde */
    placeLaneUi(); }
  else if (g.sel && hasSel()) { V.pos = V.selA; msg('Markiert: ' + fmtTime((V.selB - V.selA) / SR) + ' – jetzt z. B. Löschen, Ausschneiden, Quantisieren …'); }
  CV.g = null; redraw(); updUi();
}
function cvWheel(e) { e.preventDefault(); const r = CV.cv.getBoundingClientRect(), x = e.clientX - r.left;
  if (V.state === 'play') V.follow = false;   /* selbst geschoben/gezoomt: die Ansicht springt nicht zurueck */
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { V.v0 = Math.max(0, V.v0 + (e.deltaX || e.deltaY) / CV.W * V.span); }
  else { const tAt = V.v0 + x / CV.W * V.span, f = e.deltaY > 0 ? 1.25 : 0.8; V.span = Math.max(0.05, Math.min(3600, V.span * f)); V.v0 = Math.max(0, tAt - x / CV.W * V.span); }
  redraw(); }
function zoomAll() { const L = tlLen() / SR; V.v0 = 0; V.span = Math.max(8, L * 1.05 + 1); redraw(); }
function zoomSel() { if (!hasSel()) return; const a = V.selA / SR, b = V.selB / SR, m = (b - a) * 0.1; V.v0 = Math.max(0, a - m); V.span = Math.max(0.05, b - a + 2 * m); redraw(); }
function zoomBy(f) { const c = V.pos / SR; const inView = c >= V.v0 && c <= V.v0 + V.span; const tAt = inView ? c : V.v0 + V.span / 2; const rel = (tAt - V.v0) / V.span; V.span = Math.max(0.05, Math.min(3600, V.span * f)); V.v0 = Math.max(0, tAt - rel * V.span); redraw(); }

/* ---------- Transport ---------- */
async function ensureAudio() { try { await E.init(); return true; } catch (e) { msg('Audio konnte nicht gestartet werden: ' + e.message, 1); return false; } }
let playEnd = 0;
async function play(restart) {
  if (V.state === 'rec') { V.playAfter = true; await stopAll(); return; }
  if (V.state === 'play' && !restart) { stopAll(); return; }
  if (!(await ensureAudio())) return; if (tlLen() <= 0) { msg('Noch keine Aufnahme da – tippe zuerst auf ⏺.'); return; }
  let from = V.pos; playEnd = tlLen() + SR * 2;
  if (hasSel()) { if (!restart && (V.pos < V.selA || V.pos >= V.selB - SR / 20)) from = V.selA; playEnd = V.selB; }
  else if (from >= tlLen() - SR / 20) from = 0;
  E.start(from, { met: !!SET.met, end: hasSel() ? playEnd : 0 }); V.state = 'play'; V.playFrom = from; V.pos = from; if (!restart) V.follow = true; updUi();
  if (!restart && hasTrack(V.cur) && (SET.punchTip || 0) < 3) { SET.punchTip = (SET.punchTip || 0) + 1; saveSet(); msg('Tipp: Verspielt? Einfach beim Abspielen an der Stelle ⏺ (oder R) drücken – ab genau dort wird neu aufgenommen, alles davor bleibt.'); }
  if (!restart) msg(hasSel() ? (V.loop ? 'Spielt die Markierung in Schleife …' : 'Spielt den markierten Bereich …') : 'Spielt ab …');
}
async function stopAll() {
  if (V.state === 'rec') { await finishRec(); return; }
  E.stopSources(); if (V.state === 'play') { V.pos = Math.max(0, Math.min(E.heardPos(), tlLen())); }
  V.state = 'stop'; updUi(); redraw();
}
let recBusy = false, lastStop = 0;
async function doRecord(mode) {
  if (V.state === 'rec') { await finishRec(); return; }
  if (performance.now() - lastStop < 1200 || recBusy) return;
  if (V.state === 'play' && mode === 'new') return punchIn();   /* beim Abspielen: genau hier einsteigen */
  if (mode === 'new' && hasSel() && hasTrack(V.cur) && V.state === 'stop') mode = 'range';   /* Bereich markiert: nur diesen Bereich neu aufnehmen */
  const rA = V.selA, rB = V.selB;
  if (V.state === 'play') await stopAll();
  if (!(await ensureAudio())) return;
  const cur = V.cur;
  if (mode === 'insert' && !hasTrack(cur)) { msg('Zum Einfügen braucht es zuerst eine Aufnahme auf dieser Spur.'); return; }
  if (SET.hpHint) { const ok = await dialog(`<p><b>Kopfhörer auf?</b></p><p style="font-size:14px">Am besten <b>mit Kabel</b> (USB-C oder Klinke). Bluetooth-Kopfhörer haben so viel Verzögerung, dass Gesang und Metronom nicht zusammenpassen. Ohne Kopfhörer hört das Mikrofon den Lautsprecher mit.</p>
      <div class="btns"><button class="pill" data-n>Nicht mehr fragen</button><button class="pill" data-c>Abbrechen</button><button class="pill primary" data-o>Los</button></div>`, (d, done) => {
      d.querySelector('[data-c]').onclick = () => done(false); d.querySelector('[data-o]').onclick = () => done(true); d.querySelector('[data-n]').onclick = () => { SET.hpHint = 0; saveSet(); done(true); }; }); SET.hpHint = 0; saveSet(); if (!ok) return; }   /* nur ein einziges Mal fragen */
  recBusy = true;
  try {
    try { await E.openMic(); } catch (e) { msg('⚠ Kein Zugriff aufs Mikrofon: ' + e.message + '. In Chrome: Schloss-Symbol neben der Adresse › Berechtigungen › Mikrofon erlauben.', 1); return; }
    updMic();
    let pos = mode === 'range' ? Math.round(rA) : Math.round(V.pos); const met = !!SET.met;
    if (mode === 'new' && hasTrack(cur) && pos > 0) mode = 'replace';   /* Cursor steht in/hinter einer Aufnahme: ab hier neu, davor bleibt alles */
    const ci = !!SET.countIn || mode === 'replace' || mode === 'insert' || mode === 'range';   /* beim Ansetzen immer ein Takt Vorzaehler */
    if (mode === 'new' && (met || ci)) { const br = barSec() * SR; let k = Math.ceil((pos - 0.25 * br) / br - 1e-9); if (k < 0) k = 0; let q = Math.round(k * br); if (mode === 'insert' && q > tlen(cur)) q = Math.round(Math.floor(tlen(cur) / br) * br); pos = Math.max(0, q); }
    /* keine Rueckfrage mehr beim Neu-Aufnehmen – „↶ Zurueck“ holt die alte Aufnahme */
    const bar = Math.round(barSec() * SR), pre = (mode === 'replace' || mode === 'insert' || mode === 'range') ? Math.max(1, SET.preBars || 2) : 1;   /* beim Ansetzen: Vorlauf (ab Werk 2 Takte) mit der eigenen Aufnahme, Klicks im letzten Takt; Start genau am Cursor */
    const at = pos, p0 = ci ? at - pre * bar : at;
    V.recT = cur; V.recMode = mode; V.recMet = met; V.recCi = ci; V.recEnd = mode === 'range' ? Math.round(rB) : 0; V.recA = at; if (mode !== 'range') { V.selA = V.selB = -1; } V.pos = at;
    const opts = { met, ciFrom: ci ? at - bar : -1, ciTo: ci ? at : -1, skipTrack: cur };
    if (mode === 'insert' || mode === 'replace' || mode === 'range') { opts.own = cur; opts.ownTo = at; }
    if (mode === 'range') opts.ownFrom = V.recEnd;   /* nach dem Bereich hoert man wieder die alte Aufnahme */   /* waehrend des Vorzaehlers laeuft die eigene Aufnahme bis zur Stelle */
    if (s2x(at) > CV.W * 0.6 || s2x(at) < 0) { V.v0 = Math.max(0, at / SR - V.span * 0.25); }
    await E.startRec(at, p0, opts); V.state = 'rec'; updUi();
    msg(mode === 'range' ? 'Vorlauf … dann nimmt es von ' + fmtTime(at / SR) + ' bis ' + fmtTime(V.recEnd / SR) + ' neu auf und hört danach von selbst auf. Davor und danach bleibt alles.' : mode === 'replace' ? 'Vorlauf (' + pre + ' Takt' + (pre > 1 ? 'e' : '') + ') … ab ' + fmtTime(at / SR) + ' (Cursor) wird neu aufgenommen – Hände ans Instrument. Davor bleibt alles. ⏹ = fertig.' :
      ci ? 'Vorzähler … dann ' + (mode === 'insert' ? 'wird eingefügt' : 'läuft die Aufnahme') + '. Nochmal ⏺ oder ⏹ = fertig.' : 'Aufnahme läuft … Nochmal ⏺ oder ⏹ = fertig.');
  } finally { recBusy = false; }
}
/* Einsteigen im Flug: waehrend des Abspielens ⏺ = ab genau dieser Stelle neu aufnehmen, ohne Pause, ohne Vorzaehler */
async function punchIn() {
  recBusy = true;
  try {
    try { await E.openMic(); } catch (e) { msg('⚠ Kein Zugriff aufs Mikrofon: ' + e.message, 1); return; }
    const cur = V.cur, mode = hasTrack(cur) ? 'replace' : 'new';
    V.recT = cur; V.recMode = mode; V.recMet = !!SET.met; V.recCi = false; V.selA = V.selB = -1;
    const opts = { met: !!SET.met, ciFrom: -1, ciTo: -1, skipTrack: cur, own: cur, handoff: true };
    await E.startRec(0, 0, opts); V.state = 'rec'; updUi();
    msg('● Eingestiegen bei ' + fmtTime(E.rec.at / SR) + ' – alles davor bleibt, ab hier wird neu aufgenommen. ⏹ = fertig.');
  } finally { recBusy = false; }
}
async function finishRec() {
  if (V.state !== 'rec') return; lastStop = performance.now(); msg('Speichere die Aufnahme …');
  const res = await E.stopRec(); V.state = 'stop'; updUi();
  await recordDone(res, V.recT, V.recMode, V.recMet, V.recCi); V.pos = res ? res.at : V.pos; if (V.recMode === 'range') { V.selA = V.selB = -1; rangeBoxUpd(); } placeLaneUi(); redraw(); updUi();
  if (SET.latMs == null && !SET.latAsked) { SET.latAsked = 1; saveSet(); msg($('msg').textContent + '  ·  Tipp: einmal unter ⚙ „Verzögerung messen“ – dann liegt jede Aufnahme genau auf dem Metronom.'); }
  if (V.playAfter) { V.playAfter = false; play(); }
}

/* ---------- Oberflaeche aktualisieren ---------- */
function updUi() {
  $('bpm').textContent = (Math.round(P.bpm * 10) / 10).toString().replace('.', ',') + ' BPM';
  $('sig').textContent = SIG_N[P.sig] + ' ▾'; $('key').textContent = KEY_NAME[P.key] + ' ▾';
  $('ci').classList.toggle('on', !!SET.countIn); $('met').classList.toggle('on', !!SET.met); $('metSnd').textContent = (MET_SND[SET.metSnd] || 'Klang').split(' ')[0] + ' ▾';
  $('metVol').value = SET.metDb; $('metVolT').textContent = SET.metDb <= -47.9 ? 'aus' : (SET.metDb > 0 ? '+' : '') + Math.round(SET.metDb) + ' dB';
  $('projBtn').textContent = P.name + ' ▾';
  $('tPlay').textContent = V.state === 'play' ? '⏸' : '▶'; $('tRec').classList.toggle('active', V.state === 'rec'); $('tLoop').classList.toggle('on', !!V.loop);
  const rec = V.state === 'rec', s = hasSel(), any = tlLen() > 0;
  document.querySelectorAll('[data-need]').forEach(b => { const n = b.dataset.need; b.disabled = rec || (n === 'sel' && !s) || (n === 'clip' && !V.clip) || (n === 'any' && !any) || (n === 'undo' && !UND.length) || (n === 'redo' && !RED.length) || (n === 'two' && !(hasTrack(0) && hasTrack(1))) || (n === 'cur' && !hasTrack(V.cur)); });
  const bb = $('bBoth'); if (bb) bb.classList.toggle('on', !!SET.both);
  $('tlen').textContent = 'von ' + fmtTime(tlLen() / SR);
}
function updMic() { const n = E.micName || ''; $('micBtn').textContent = '🎤 ' + (n ? (n.length > 22 ? n.slice(0, 21) + '…' : n) : 'Mikrofon'); }
function tick() {
  if (V.state === 'play') { const p = E.heardPos(); if (hasSel() && V.loop && p >= V.selB) { V.pos = V.selA; play(true); }
    else if (p >= playEnd) { E.stopSources(); V.state = 'stop'; V.pos = hasSel() ? V.selA : Math.min(tlLen(), V.pos); updUi(); msg('Ende.'); }
    else { V.pos = Math.max(0, p); follow(); } redraw(); }
  if (V.state === 'rec' && E.rec) { const p = E.heardPos(); V.pos = Math.max(E.rec.at, p); follow(); redraw();
    if (V.recMode === 'range' && p >= V.recEnd + 0.5 * SR && !V.autoStopping) { V.autoStopping = true; finishRec().finally(() => { V.autoStopping = false; }); }
    const left = E.rec.at - p; if (left > 0) $('time').textContent = 'Vorzähler ' + Math.ceil(left / SR / beatSec()); }
  if (!(V.state === 'rec' && E.rec && E.rec.at - E.heardPos() > 0)) { $('time').textContent = fmtBar(V.pos); }
  $('time2').textContent = fmtTime(V.pos / SR);
  /* Pegel */
  let lv = 0, lab = 'Ausgang'; const now = performance.now();
  if (E.mic && E.mic.active) { lv = E.level; E.level *= 0.85; lab = 'Mikrofon'; } else { lv = Math.max(E.outMeter[0], E.outMeter[1]); E.outMeter[0] *= 0.8; E.outMeter[1] *= 0.8; }
  const db = 20 * Math.log10(lv + 1e-9); $('meterBar').style.width = Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
  const clip = E.clipT && now - E.clipT < 1500; const mt = $('meterT'); mt.classList.toggle('clip', !!clip); mt.textContent = clip ? 'ÜBERSTEUERT – Mikrofon leiser stellen' : lab + (lv > 1e-4 ? ' ' + Math.round(db) + ' dB' : '');
  if (CV.dirty) { CV.dirty = false; draw(); }
  requestAnimationFrame(tick);
}
function follow() { if (CV.g && (CV.g.sb || CV.g.pinch)) return; if (V.follow === false) { const x = s2x(V.pos); if (x >= 0 && x <= CV.W * 0.85) V.follow = true; return; } const x = s2x(V.pos); if (x > CV.W * 0.85 || x < 0) { V.v0 = Math.max(0, V.pos / SR - V.span * 0.15); } }

/* ---------- Werkzeugleisten ---------- */
function mkBtn(row, label, fn, need, id) { const b = document.createElement('button'); b.className = 'pill'; b.textContent = label; if (need) b.dataset.need = need; if (id) b.id = id; b.onclick = (e) => { e.stopPropagation(); fn(b); }; $(row).appendChild(b); return b; }
function sep(row) { const s = document.createElement('span'); s.className = 'sep'; $(row).appendChild(s); }
function buildTools() {
  const r1 = 'row1', r2 = 'row2';
  mkBtn(r1, '✂ Ausschneiden', () => { opCut(false); }, 'sel'); mkBtn(r1, 'Kopieren', () => { opCut(true); updUi(); }, 'sel'); mkBtn(r1, 'Einfügen', () => opPaste(false), 'clip'); mkBtn(r1, 'Überschreiben', () => opPaste(true), 'clip');
  mkBtn(r1, 'Löschen', () => opDelete(), 'sel'); mkBtn(r1, 'Stille', opSilence, 'sel'); mkBtn(r1, 'Nur Markierung', opKeep, 'sel'); sep(r1);
  mkBtn(r1, '↶ Zurück', () => { if (undo()) { afterChange(); placeLaneUi(); msg('Rückgängig.'); } }, 'undo'); mkBtn(r1, '↷ Vor', () => { if (redo()) { afterChange(); placeLaneUi(); msg('Wiederhergestellt.'); } }, 'redo'); sep(r1);
  mkBtn(r1, 'Beide Spuren', () => { SET.both = SET.both ? 0 : 1; saveSet(); msg(SET.both ? 'Bearbeiten gilt jetzt für beide Spuren zusammen.' : 'Bearbeiten gilt nur für die gewählte Spur.'); updUi(); redraw(); }, null, 'bBoth');
  mkBtn(r2, '📂 Datei ▾', fileMenu); mkBtn(r2, '× Spur leeren', () => opClearTrack(V.cur), 'cur'); mkBtn(r2, 'Raster ▾', snapMenu); sep(r2);
  mkBtn(r2, 'Werkzeuge ▾', toolsMenu, 'any'); mkBtn(r2, 'Angleichen ▾', alignMenu, 'two'); mkBtn(r2, 'Quantisieren ▾', quantMenu, 'cur'); sep(r2);
  mkBtn(r2, 'Auswahl', zoomSel, 'sel'); mkBtn(r2, 'Alles', zoomAll, 'any');
}
function snapMenu(el) { showMenu(el, SNAPN.map((n, i) => ({ t: n, ck: SET.snap === i, f: () => { SET.snap = i; saveSet(); msg('Raster: ' + n + ' – Tippen in die Spur springt ' + (i ? 'auf diese Einteilung.' : 'genau dorthin.')); } }))); }
function toolsMenu(el) { showMenu(el, [
  { t: 'Auf den Takt schieben (erster Anschlag)', f: toolAlignBeat, dis: !targets().length },
  { t: 'Metronom-Klick entfernen', f: toolDeclick, dis: !hasTrack(V.cur) }, { sep: 1 },
  { t: 'Gitarre reparieren – verpatzte Takte durch gelungene ersetzen', f: toolRepair, dis: !hasTrack(0) },
  { t: '♪ Tonhöhe bearbeiten (wie Melodyne): ' + TRK[V.cur].name + ' …', f: () => openPitch(V.cur), dis: !hasTrack(V.cur) },
  { t: '⇅ Gesang und Gitarre trennen (zusammen auf „' + TRK[V.cur].name + '“ aufgenommen) …', f: () => toolSplit(V.cur), dis: !hasTrack(V.cur) },
  { t: 'Gesang – sanfte Tonhöhen-Korrektur ▸', dis: !hasTrack(1), f: () => showMenu(el, [{ hd: P.key ? 'Nach der Tonart ' + KEY_NAME[P.key] : 'Tipp: Tonart einstellen = noch genauer' },
      { t: 'Sanft – 50 % (kaum hörbar)', f: () => toolTune(0.5) }, { t: 'Natürlich – 70 % (empfohlen)', f: () => toolTune(0.7) }, { t: 'Deutlich – 90 %', f: () => toolTune(0.9) }]) },
  { sep: 1 }, { t: 'Markierung einblenden', f: () => opFade('in'), dis: !hasSel() }, { t: 'Markierung ausblenden', f: () => opFade('out'), dis: !hasSel() },
  { t: (hasSel() ? 'Markierung' : 'Spur') + ' +3 dB', f: () => opGain(3) }, { t: (hasSel() ? 'Markierung' : 'Spur') + ' −3 dB', f: () => opGain(-3) } ]); }
function alignMenu(el) { const tgt = V.cur, ref = 1 - tgt; const items = [{ hd: '„' + TRK[tgt].name + '“ an „' + TRK[ref].name + '“ angleichen' + (hasSel() ? ' (nur Markierung)' : '') + ':' },
  { t: 'Note für Note – genau (100 %)', f: () => toolAlign(tgt, 1, 1.0) }, { t: 'Note für Note – 95 %', f: () => toolAlign(tgt, 1, 0.95) }, { t: 'Note für Note – 90 %', f: () => toolAlign(tgt, 1, 0.90) }, { t: 'Note für Note – 85 % (natürlich)', f: () => toolAlign(tgt, 1, 0.85) },
  { t: 'Nur Gesamtversatz (alles gleich verschieben)', f: () => toolAlign(tgt, 0, 1.0) }, { sep: 1 }, { t: '⇄ Andersherum: „' + TRK[ref].name + '“ an „' + TRK[tgt].name + '“', f: () => { V.cur = ref; placeLaneUi(); redraw(); alignMenu(el); } }];
  showMenu(el, items); }
const Q_STRN = ['Locker (50 %)', 'Menschlich (75 %)', 'Natürlich-straff (85 %)', 'Straff (90 %)', 'Fast genau (95 %)', 'Exakt (100 %)'], Q_GRIDN = ['Viertel (1/4)', 'Achtel (1/8)', 'Sechzehntel (1/16)'], Q_DIRN = ['Zum nächsten Rasterpunkt', 'Nur nach vorne (früher)', 'Nur nach hinten (später)'];
function quantMenu(el) { showMenu(el, [
  { t: '▶ Jetzt quantisieren: ' + TRK[V.cur].name + (hasSel() ? ' (Markierung)' : '') + (SET.both ? ' + andere Spur mit' : ''), f: () => toolQuant() }, { sep: 1 },
  { t: 'Raster: ' + Q_GRIDN[SET.qGrid] + ' ▸', f: () => showMenu(el, Q_GRIDN.map((n, i) => ({ t: n, ck: SET.qGrid === i, f: () => { SET.qGrid = i; saveSet(); quantMenu(el); } }))) },
  { t: 'Stärke: ' + Q_STRN[SET.qStr] + ' ▸', f: () => showMenu(el, Q_STRN.map((n, i) => ({ t: n, ck: SET.qStr === i, f: () => { SET.qStr = i; saveSet(); quantMenu(el); } }))) },
  { t: 'Richtung: ' + Q_DIRN[SET.qDir] + ' ▸', f: () => showMenu(el, Q_DIRN.map((n, i) => ({ t: n, ck: SET.qDir === i, f: () => { SET.qDir = i; saveSet(); quantMenu(el); } }))) },
  { t: 'Menschliche Schwankung', ck: !!SET.qHuman, f: () => { SET.qHuman = SET.qHuman ? 0 : 1; saveSet(); quantMenu(el); } },
  { t: '„Beide Spuren“ = andere Spur gleich mitverschieben', ck: !!SET.both, f: () => { SET.both = SET.both ? 0 : 1; saveSet(); updUi(); quantMenu(el); } } ]); }
function fileMenu(el) { showMenu(el, [
  { hd: 'Laden (WAV, MP3, M4A …):' }, { t: '   in die Spur „Gitarre“ …', f: () => pickFile(0) }, { t: '   in die Spur „Gesang“ …', f: () => pickFile(1) }, { sep: 1 },
  { hd: 'Speichern:' }, ...saveItems() ]); }
function saveItems() { const two = hasTrack(0) && hasTrack(1), c = V.cur, kc = P.t[c].kind, km = [0, 1].some(i => hasTrack(i) && !P.t[i].mute && P.t[i].kind === 2) ? 2 : 1;
  const grp = (which, k, dis) => k === 2 ? [{ t: '     Hörbuch speichern – MP3 192 kbit/s + WAV-Master', f: () => saveMastered(which, 'mp3'), dis }, { t: '     Hörbuch teilen (MP3) …', f: () => saveMastered(which, 'mp3', true), dis }]
    : [{ t: '     als WAV (24 Bit) – beste Qualität', f: () => saveMastered(which, 'wav24'), dis }, { t: '     als WAV (16 Bit) – CD, Upload', f: () => saveMastered(which, 'wav16'), dis }, { t: '     als MP3 320 – klein, für E-Mail & Handy', f: () => saveMastered(which, 'mp3'), dis }, { t: '     teilen (MP3) …', f: () => saveMastered(which, 'mp3', true), dis }];
  return [
  ...(two ? [{ hd: km === 2 ? 'Beide Spuren zusammen – als Hörbuch gemastert (ACX):' : 'Beide Spuren zusammen – Spotify-fertig (−14 LUFS, −1 dBTP):' }, ...grp([0, 1], km)] : []),
  { hd: (two ? 'Nur „' : '„') + TRK[c].name + '“ – ' + (kc === 2 ? 'als Hörbuch gemastert (ACX, ca. −20 LUFS):' : 'Spotify-fertig (−14 LUFS, −1 dBTP):') }, ...grp([c], kc, !hasTrack(c)),
  { t: '   Art fürs Mastering ändern (jetzt: ' + KIND_N[kc] + ') ▸', f: () => kindMenu({ x: 40, y: 120 }, c) },
  { sep: 1 }, { t: '   Ohne Mastering (so wie es klingt) ▸', f: () => showMenu({ x: 40, y: 120 }, [
    { t: 'Beide Spuren zusammen als WAV (24 Bit)', f: () => exportRaw([0, 1], 'wav') }, { t: 'Beide Spuren zusammen als MP3', f: () => exportRaw([0, 1], 'mp3') },
    { t: 'Nur „' + TRK[c].name + '“ als WAV', f: () => exportRaw([c], 'wav'), dis: !hasTrack(c) }, { t: 'Nur „' + TRK[c].name + '“ als MP3', f: () => exportRaw([c], 'mp3'), dis: !hasTrack(c) }]) },
  { hd: 'Song fertig gemischt (Balance, Wärme, −14 LUFS): unten „Mixdown“.' } ]; }
function pickFile(t) { const f = $('fileIn'); f.value = ''; f.onchange = () => { if (f.files[0]) importFile(f.files[0], t); }; f.click(); }

/* ---------- Song-Menue ---------- */
async function projMenu(el) {
  const list = (await DB.list()).sort((a, b) => b.changed - a.changed);
  showMenu(el, [{ t: '＋ Neuer Song …', f: async () => { const n = await askText('Name für den neuen Song:', 'Song ' + (list.length + 1)); if (!n) return; await saveNow(); stopAll(); newProject(n); await saveNow(); zoomAll(); afterChange(); placeLaneUi(); msg('Neuer Song „' + n + '“.'); } },
    { t: 'Umbenennen …', f: async () => { const n = await askText('Neuer Name:', P.name); if (!n) return; P.name = n; await saveNow(); updUi(); } }, { sep: 1 }, { hd: 'Song öffnen:' },
    ...list.map(m => ({ t: '   ' + m.name + '  ·  ' + new Date(m.changed).toLocaleDateString('de-DE'), ck: m.id === P.id, f: async () => { await saveNow(); stopAll(); await loadProject(m.id); zoomAll(); afterChange(); placeLaneUi(); msg('„' + m.name + '“ geöffnet.'); } })),
    { sep: 1 }, { t: '🗑 Diesen Song löschen …', f: async () => { if (!(await askYes('„' + P.name + '“ mit allen Aufnahmen endgültig löschen? Das kann nicht rückgängig gemacht werden.', 'Löschen', 'Abbrechen'))) return;
      const id = P.id; await DB.delAudio(id + '/0'); await DB.delAudio(id + '/1'); await DB.delMeta(id); const rest = (await DB.list()).sort((a, b) => b.changed - a.changed);
      if (rest.length) await loadProject(rest[0].id); else { newProject('Mein Song'); await saveNow(); } zoomAll(); afterChange(); placeLaneUi(); msg('Song gelöscht.'); } },
    { t: 'Speicherplatz …', f: storageInfo } ]);
}
async function storageInfo() { let t = 'Die Songs liegen im Speicher dieses Browsers auf diesem Gerät.'; try { const e = await navigator.storage.estimate(); t += ' Belegt: ' + Math.round(e.usage / 1048576) + ' MB von etwa ' + Math.round(e.quota / 1048576) + ' MB.'; const p = await navigator.storage.persist(); t += p ? ' Dauerhaft gespeichert ✓ (Android löscht nichts von selbst).' : ' Tipp: App zum Startbildschirm hinzufügen, dann wird dauerhaft gespeichert.'; } catch (e) { }
  msg(t + ' Wichtige Songs zusätzlich als WAV sichern (📂 Datei).'); }

/* ---------- Einstellungen ---------- */
async function openSettings() {
  await ensureAudio(); const p = $('panel'); p.classList.remove('hidden'); $('overlay').classList.remove('hidden');
  let devs = []; try { devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch (e) { }
  const lat = SET.latMs == null ? 'noch nicht gemessen (geschätzt ' + Math.round(E.rtLatency() * 1000 / SR - (SET.latExtra || 0)) + ' ms)' : Math.round(SET.latMs) + ' ms gemessen';
  p.innerHTML = `<div class="phead"><h2>⚙ Einstellungen</h2><div class="grow"></div><button class="pill" style="background:#3fbf6f;color:#06240f" id="sDone">Fertig</button></div><div class="pbody">
   <div class="srow"><span class="lab">Mikrofon</span><select id="sMic"><option value="">Standard-Mikrofon</option>${devs.map(d => `<option value="${d.deviceId}" ${d.deviceId === SET.micId ? 'selected' : ''}>${d.label || 'Mikrofon ' + d.deviceId.slice(0, 6)}</option>`).join('')}</select>
     ${devs.length && !devs[0].label ? '<span style="font-size:12px;color:#6c7894">(Namen erscheinen nach der ersten Aufnahme)</span>' : ''}</div>
   <div class="srow"><span class="lab">Verzögerung (Rundweg)</span><span id="sLat">${lat}</span><button class="pill" id="sMeas">Verzögerung messen</button></div>
   <div class="srow"><span class="lab">Feinkorrektur</span><input type="range" id="sExtra" min="-150" max="150" step="1" title="Aufnahme klingt zu spät (hinter dem Klick) → nach rechts (+). Zu früh → nach links (−)." value="${SET.latExtra || 0}" style="flex:1;min-width:140px"><span id="sExtraT">${(SET.latExtra > 0 ? '+' : '') + (SET.latExtra || 0)} ms</span></div>
   <div class="srow"><span class="lab"></span><span style="font-size:12.5px;color:var(--mute)">Klingt die Aufnahme nach dem Klick (zu spät): Regler nach rechts (+). Klingt sie davor (zu früh): nach links (−). Gilt für neue Aufnahmen. Jedes Gerät hat seine eigene Einstellung.</span></div>
   <p style="font-size:12.5px;color:#6c7894;margin:4px 2px 10px">Messen: Kopfhörer abnehmen, Lautsprecher auf mittlere Lautstärke, Handy/Tablet ruhig hinlegen. Es klickt sechsmal. Liegen neue Aufnahmen danach noch minimal zu spät, die Feinkorrektur nach rechts schieben (zu früh: nach links).</p>
   <div class="srow"><span class="lab">Metronom-Klang</span><select id="sSnd">${MET_SND.map((n, i) => `<option value="${i}" ${SET.metSnd === i ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="pill" id="sHear">Anhören</button></div>
   <div class="srow"><span class="lab">Metronom-Lautstärke</span><input id="sMetVol" type="range" min="-48" max="18" step="0.5" value="${SET.metDb}" style="flex:1"><span id="sMetVolT" style="min-width:56px;text-align:right">${SET.metDb <= -47.9 ? 'aus' : (SET.metDb > 0 ? '+' : '') + Math.round(SET.metDb) + ' dB'}</span></div>
   <div class="srow"><span class="lab">Vorlauf beim Neu-Einsteigen</span><select id="sPre">${[1, 2, 3, 4].map(k => `<option value="${k}" ${(SET.preBars || 2) === k ? 'selected' : ''}>${k} Takt${k > 1 ? 'e' : ''}</option>`).join('')}</select><span style="font-size:12.5px;color:var(--mute)">so viel läuft vor der Cursor-Stelle, dann nimmt es ab genau dort auf</span></div>
   ${chk('countIn', 'Vorzähler (ein Takt) vor der Aufnahme')}${chk('hpHint', 'Beim nächsten Aufnehmen einmal an Kopfhörer erinnern')}${chk('fade', 'Anfang und Ende einer Aufnahme sanft ein-/ausblenden')}
   ${chk('declick', 'Mitgeschnittenen Metronom-Klick automatisch herausrechnen')}${chk('autoNorm', 'Jede Aufnahme automatisch anheben: lauteste Stelle auf −6 dB')}${chk('autoSplit', 'Gesang + Gitarre gleichzeitig aufgenommen: nach jeder Aufnahme auf „Gesang“ automatisch trennen')}${chk('autoAlign', 'Gitarre nach der Aufnahme automatisch auf den Takt schieben')}${chk('wake', 'Bildschirm bleibt an, solange die App offen ist')}
   <div class="srow"><span class="lab">App</span><span style="font-size:13.5px">AEP Tonstudio Lite (Web) · ${STAND} · Klang-Rechnung identisch mit dem Windows-Programm (WebAssembly) · MP3 mit LAME (lame.sourceforge.net, LGPL)</span></div>
   </div>`;
  $('sDone').onclick = closePanel;
  $('sMic').onchange = async (e) => { SET.micId = e.target.value; saveSet(); E.closeMic(); try { await E.openMic(); updMic(); msg('Mikrofon: ' + (E.micName || 'Standard')); } catch (er) { msg('Dieses Mikrofon geht nicht: ' + er.message, 1); } };
  $('sExtra').oninput = (e) => { SET.latExtra = +e.target.value; $('sExtraT').textContent = (SET.latExtra > 0 ? '+' : '') + SET.latExtra + ' ms'; saveSet(); };
  $('sSnd').onchange = (e) => { SET.metSnd = +e.target.value; saveSet(); E.makeClicks(); updUi(); };
  $('sPre').onchange = (e) => { SET.preBars = +e.target.value; saveSet(); };
  $('sMetVol').oninput = (e) => { SET.metDb = +e.target.value; E.setMetVol(); $('sMetVolT').textContent = SET.metDb <= -47.9 ? 'aus' : (SET.metDb > 0 ? '+' : '') + Math.round(SET.metDb) + ' dB'; updUi(); }; $('sMetVol').onchange = () => saveSet();
  $('sHear').onclick = () => { E.makeClicks(); const T = E.ctx.currentTime + 0.05; for (let k = 0; k < 4; k++) { const s = E.ctx.createBufferSource(); s.buffer = k ? E.clkBuf.N : E.clkBuf.A; s.connect(E.metGain); s.start(T + k * beatSec()); } };
  $('sMeas').onclick = async () => { $('sLat').textContent = 'messe … (bitte still sein)'; try { const r = await E.measureLatency(); updMic();
      if (!r) { $('sLat').textContent = 'nicht gefunden – Lautsprecher lauter, Kopfhörer ab, nochmal'; return; }
      SET.latMs = r.ms; saveSet(); $('sLat').textContent = Math.round(r.ms) + ' ms gemessen' + (r.spread > 6 ? ' (schwankt ' + Math.round(r.spread) + ' ms – evtl. nochmal)' : ' ✓'); }
    catch (e) { $('sLat').textContent = 'ging nicht: ' + e.message; } };
  p.querySelectorAll('[data-chk]').forEach(c => c.onchange = () => { SET[c.dataset.chk] = c.checked ? 1 : 0; saveSet(); updUi(); if (c.dataset.chk === 'wake') wake(); });
}
function chk(k, t) { return `<label class="chk"><input type="checkbox" data-chk="${k}" ${SET[k] ? 'checked' : ''}> ${t}</label>`; }
async function wake() { try { if (SET.wake && 'wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); else if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) { } }

/* ---------- Tipps ---------- */
function openHelp() { const p = $('panel'); p.classList.remove('hidden'); $('overlay').classList.remove('hidden');
  p.innerHTML = `<div class="phead"><h2>Tipps</h2><div class="grow"></div><button class="pill" style="background:#3fbf6f;color:#06240f" id="hDone">Fertig</button></div><div class="pbody help">
  <h3>Aufnehmen</h3><p>Spur antippen (Gesang oben, Gitarre unten), dann den roten Knopf ⏺. Mit Vorzähler oder Metronom beginnt jede Aufnahme auf der 1 eines Takts. Nochmal ⏺ oder ⏹ = fertig. ▶ während der Aufnahme = fertig und gleich anhören. ⬚ = markierten Bereich neu aufnehmen (davor/danach bleibt alles).</p>
  <p><b>Kopfhörer mit Kabel</b> benutzen. Einmal unter ⚙ „Verzögerung messen“ – dann liegt die Aufnahme genau auf dem Metronom. Das Mikrofon-Signal wird unverändert aufgenommen (kein EQ, kein Limiter). Zeigt der Pegel „ÜBERSTEUERT“, das Mikrofon leiser stellen.</p>
  <h3>Verspielt? Einfach einsteigen</h3><p><b>Nur ein Stück neu:</b> mit gedrückter linker Maustaste den Bereich markieren (oder unten „Takt 8 bis 12“ eintippen), dann ⏺ (oder ⬚ oder Strg): Vorlauf, dann wird genau dieser Bereich neu aufgenommen und es hört am Ende von selbst auf – davor und danach bleibt alles. <b>Strg-Taste</b> (kurz drücken) = Aufnahme an/aus. In die Welle genau an die Stelle klicken, ⏺ drücken, Hände ans Instrument: erst laufen 2 Takte deiner Aufnahme als Vorlauf (einstellbar unter ⚙), dann wird ab genau der Cursor-Stelle neu aufgenommen; alles davor bleibt. Mit freier Hand geht auch: beim Abspielen ⏺ (oder R) drücken = ab genau dort weiter aufnehmen. ⏪ ⏩: tippen = einen Takt zurück/vor, gedrückt halten = flüssig spulen (immer schneller), zweimal tippen = an den Anfang/ans Ende.</p>
  <h3>Neu ab einer Stelle</h3><p>Versprochen? In die Welle an die Stelle tippen/klicken, dann ⏺. Es kommen zwei Takte Vorlauf mit deiner Aufnahme (im zweiten klickt der Vorzähler), dann weitersprechen/-spielen. Alles davor bleibt, ab der Stelle wird ersetzt. ↶ Zurück holt die alte Fassung. Mit Metronom startet es auf der 1 des Takts, ohne Metronom genau an der Stelle. Nach jeder Aufnahme wird die Spur so angehoben, dass die lauteste Stelle bei −6 dB liegt (nur die Lautstärke, abschaltbar unter ⚙).</p>
  <h3>Welle</h3><p>Klicken/antippen = Cursor (Raster aus = stufenlos, sonst rastet er auf Takt/Viertel … ein). Takt-Lineal oben: anfassen und nach unten ziehen = größer zoomen, nach oben = kleiner, seitlich = verschieben; nur tippen = Position setzen. Mit gedrückter linker Maustaste (oder dem Finger) seitlich ziehen = Bereich markieren; Umschalt+Klick = von Cursor bis hier markieren. „Raster ▾“ gilt nur fürs Markieren. Unten der Scrollbalken: ziehen = durch die Aufnahme fahren, daneben klicken = dorthin springen – auch beim Abspielen, die Ansicht springt dann nicht zurück. Takt-Lineal oben anfassen und ziehen = Abspielposition schnell vor/zurück, loslassen = von dort weiterspielen. ←/→ = einen Takt zurück/vor (Umschalt: 4 Takte), auch beim Abspielen. Mausrad = Zoom, Umschalt+Mausrad = verschieben, zwei Finger = zoomen und verschieben.</p>
  <h3>Bearbeiten</h3><p>Ausschneiden, Kopieren, Einfügen (rückt nach hinten), Überschreiben, Löschen, Stille, Nur Markierung. „Beide Spuren“ = gilt für Gitarre und Gesang zusammen. ↶ Zurück / ↷ Vor: bis zu 40 Schritte.</p>
  <h3>⇅ Gesang und Gitarre trennen</h3><p>Gleichzeitig gesungen und gespielt, alles auf einer Spur? Werkzeuge ▾ › „Gesang und Gitarre trennen“: eine KI (Spleeter) trennt die Aufnahme – der Gesang kommt auf „Gesang“, die Gitarre auf „Gitarre“. Beim ersten Mal lädt sie ihr Modell (ca. 50 MB, danach offline). Dauer: etwa so lang wie das Lied, auf schnellen Rechnern kürzer. Unter ⚙ lässt es sich nach jeder Aufnahme automatisch machen. ↶ Zurück holt die gemeinsame Aufnahme. Ganz sauber wird es nie – leise Reste der anderen Spur können bleiben.</p>
  <h3>♪ Tonhöhe bearbeiten (wie Melodyne)</h3><p>Unten dieselben Knöpfe wie im Hauptfenster: ⏮ ▶ (grün) ⏹ 🔁 – Leertaste = Abspielen/Stopp, zweimal schnell = an den Anfang. 🔁 an + Noten wählen (anklicken oder Bereich aufziehen) = dieser Bereich läuft in Schleife. Höhe zoomen: Strg+Mausrad, Mausrad über der Tastatur links oder „Höhe +/−“. 🔊 Vorhören: Maus auf eine Note = sie erklingt sofort (auch beim Hoch-/Runterziehen in der neuen Tonhöhe). Werkzeuge ▾ › „Tonhöhe bearbeiten“: Jede Note erscheint als Blob auf der Tonleiter (links die Töne, Dicke = Lautstärke, Linie = wie gesungen), darüber die Abweichung in Cent (grün ≤ 10, orange ≤ 25, rot darüber). „Korrektur“ zieht stufenlos die ganze Spur zum richtigen Ton (z. B. 80, 90, 95 %), „Schwankung“ glättet Wackeln, Vibrato bleibt. Note in der Mitte anfassen = verschieben (hoch/runter rastet beim Loslassen auf dem Ton ein, mit Alt frei; seitlich = früher/später), am Anfang/Ende ziehen = länger/kürzer, Doppelklick = genau auf den Ton, ↑/↓ = Halbton. Leerfläche ziehen = mehrere wählen, Strg+A = alle. Mausrad = Zoom, Umschalt+Mausrad = verschieben, Alt+Mausrad oder Tastatur links ziehen = höher/tiefer. ▶ hört die Korrektur an (mit der anderen Spur, wenn gewünscht), „Übernehmen“ rechnet sie ein – ↶ Zurück im Hauptfenster holt das Original. Für einstimmiges Material: Gesang, Sprache, einzelne Gitarrentöne (keine Akkorde).</p>
  <h3>Werkzeuge</h3><p>Auf den Takt schieben · Metronom-Klick entfernen · Gitarre reparieren (verpatzte Takte durch gelungene gleiche ersetzen) · Gesang sanft stimmen (Tonart einstellen = genauer) · Ein-/Ausblenden · ±3 dB. Angleichen: eine Spur Note für Note an die andere legen (z. B. zweite Stimme zu früh). Quantisieren: Raster, Stärke, Richtung, menschliche Schwankung.</p>
  <h3>Effekte</h3><p>„FX“ in der Spur schaltet die Effekte an/aus, „▾“ öffnet die Kette: Equalizer › Spitzen-Fänger › Wärme › Delay › Hall. Im Equalizer: tippen = neuer Punkt, ziehen = Frequenz/Stärke, zwei Finger (oder Mausrad) = Breite bzw. Flankensteilheit (12–48 dB/Okt.), Doppeltipp = 0 dB, lange drücken = Art/Löschen. Presets ▾: eigene Einstellungen speichern (z. B. „Hörbuch“). Die Spur kommt mit Effekten immer genauso laut heraus wie ohne.</p>
  <h3>Speichern (automatisch gemastert)</h3><p>💾 mastert passend zur Art der Spur: <b>Hörbuch</b> (Vorlage „Sprache / Hörbuch“) nach ACX/Audible: um −20 LUFS, RMS −23 bis −18 dB, Spitzen höchstens −3 dB, Rauschen unter −60 dB (nur in den Pausen sanft abgesenkt), 0,75 s Raumton vorn, 2 s hinten, MP3 192 kbit/s CBR 44,1 kHz plus WAV-Master. <b>Gesang/Instrument</b>: Spotify-Niveau −14 LUFS, −1,0 dBTP. Die Art steht im Speichern-Menü und unter Effekte ▾ › Presets. Rohfassung: „Ohne Mastering“.</p>
  <h3>Mixdown</h3><p>„Mixdown“ mischt wie im Windows-Programm (Balance Gitarre/Gesang, Wärme, Mastering auf −14 LUFS, −1 dBTP) und bietet WAV 24/16 Bit, MP3 und Teilen. 📂 Datei: Spuren laden (WAV/MP3) oder roh speichern. Songs bleiben im Browser auf diesem Gerät gespeichert (Song ▾ oben).</p>
  <h3>Als App</h3><p>Chrome-Menü ⋮ › „Zum Startbildschirm hinzufügen“ bzw. „App installieren“. Dann startet das Tonstudio wie eine App, auch ohne Internet.</p></div>`;
  $('hDone').onclick = closePanel; }

/* ---------- Mixdown-Fenster ---------- */
const MIXP = { src: null };
function showMixPanel() { const p = $('panel'); p.classList.remove('hidden'); $('overlay').classList.remove('hidden'); const M = MIX;
  p.innerHTML = `<div class="phead"><h2>Mixdown fertig</h2><div class="grow"></div><button class="pill" style="background:#3fbf6f;color:#06240f" id="mDone">Fertig</button></div><div class="pbody"><div class="mixres">
    <div class="big">${M.lufs.toFixed(1).replace('.', ',')} LUFS · ${M.tp.toFixed(1).replace('.', ',')} dBTP · ${fmtTime(M.L.length / SR)} · 48 kHz</div>
    <div class="row"><button class="pill" id="mPlay">▶ Anhören</button></div>
    <div class="row"><button class="pill" id="mW24">WAV 24 Bit – beste Qualität</button><button class="pill" id="mW16">WAV 16 Bit – CD, Spotify-Upload</button><button class="pill" id="mMp3">MP3 320 – klein, für E-Mail & Handy</button></div>
    <div class="row"><button class="pill" id="mShare">📤 Teilen (MP3) …</button><button class="pill" id="mAgain">Neu mischen</button></div>
    <p style="font-size:13px;color:#6c7894">Gespeichert wird im Download-Ordner des Geräts. „Teilen“ schickt die Datei direkt an WhatsApp, Mail, Drive …</p></div></div>`;
  $('mDone').onclick = closePanel; $('mAgain').onclick = () => { closePanel(); doMixdown(); };
  $('mPlay').onclick = async () => { await ensureAudio(); if (MIXP.src) { MIXP.src.stop(); MIXP.src = null; $('mPlay').textContent = '▶ Anhören'; return; } stopAll();
    const b = E.ctx.createBuffer(2, M.L.length, SR); b.copyToChannel(M.L, 0); b.copyToChannel(M.R, 1); const s = E.ctx.createBufferSource(); s.buffer = b; s.connect(E.ctx.destination); s.start(); MIXP.src = s; $('mPlay').textContent = '⏹ Stopp'; s.onended = () => { if (MIXP.src === s) { MIXP.src = null; const e = $('mPlay'); if (e) e.textContent = '▶ Anhören'; } }; };
  const save = async (fmt, share) => { busy('Erzeuge die Datei …'); try { let blob;
      if (fmt === 'wav24') blob = new Blob([M.wav24], { type: 'audio/wav' }); else { const r = await W.call('encode', { L: M.L, R: M.R, fmt: fmt === 'mp3' ? 'mp3' : 'wav', bits: 16 }); blob = r.blob || new Blob([r.buf], { type: 'audio/wav' }); }
      const nm = M.name + (fmt === 'wav24' ? ' (24 Bit).wav' : fmt === 'wav16' ? ' (16 Bit).wav' : '.mp3');
      const how = share ? await shareOrDownload(blob, nm) : (download(blob, nm), 'gespeichert (Download-Ordner)'); msg('„' + nm + '“ ' + how + '.'); } catch (e) { msg('Ging nicht: ' + e.message, 1); } finally { busy(); } };
  $('mW24').onclick = () => save('wav24'); $('mW16').onclick = () => save('wav16'); $('mMp3').onclick = () => save('mp3'); $('mShare').onclick = () => save('mp3', true);
  msg('Mixdown fertig: ' + M.lufs.toFixed(1).replace('.', ',') + ' LUFS, ' + M.tp.toFixed(1).replace('.', ',') + ' dBTP.'); }

/* ---------- Start ---------- */
async function boot() {
  $('stand').textContent = '(' + STAND + ')'; document.title = 'AEP Tonstudio Lite (' + STAND + ')';
  CV.cv = $('cv'); CV.cv.onpointerdown = cvDown; CV.cv.onpointermove = cvMove; CV.cv.onpointerup = CV.cv.onpointercancel = cvUp; CV.cv.addEventListener('wheel', cvWheel, { passive: false });
  new ResizeObserver(() => { redraw(); placeLaneUi(); }).observe($('waveWrap'));
  buildTools();
  $('overlay').onclick = () => { if (!$('menu').classList.contains('hidden')) closeMenu(); };
  $('tPlay').onclick = () => play(); $('tStop').onclick = async () => { if (V.state === 'stop') { if (hasSel()) { V.pos = V.selA; V.selA = V.selB = -1; } else V.pos = 0; redraw(); updUi(); rangeBoxUpd(); } else { await stopAll(); V.selA = V.selB = -1; redraw(); updUi(); rangeBoxUpd(); } };   /* Stopp = fertig, Markierung weg */
  $('tRec').onclick = () => doRecord('new'); $('tIns').onclick = () => { if (V.state === 'rec') { finishRec(); return; } if (!hasSel()) { msg('Erst mit gedrückter linker Maustaste einen Bereich in der Spur markieren – dann ⬚ (oder ⏺): nur dieser Bereich wird neu aufgenommen, davor und danach bleibt alles.'); return; } doRecord('range'); };
  spoolBtn($('tRew'), -1); spoolBtn($('tFwd'), 1);
  $('tLoop').onclick = () => { V.loop = V.loop ? 0 : 1; msg(V.loop ? 'Schleife an: eine Markierung wird immer wieder gespielt.' : 'Schleife aus.'); updUi(); };
  $('tSave').onclick = (e) => showMenu(e.currentTarget, [{ hd: 'Speichern:' }, ...saveItems()]); $('tMix').onclick = () => { if (V.state !== 'stop') stopAll(); doMixdown(); };
  $('tGear').onclick = openSettings; $('setBtn').onclick = openSettings; $('helpBtn').onclick = openHelp; $('micBtn').onclick = openSettings; $('projBtn').onclick = (e) => projMenu(e.currentTarget);
  $('bpmDn').onclick = () => setBpm(P.bpm - 1); $('bpmUp').onclick = () => setBpm(P.bpm + 1);
  $('bpm').onclick = async () => { const v = await askNum('Tempo (BPM, 30–300):', P.bpm, 30, 300); if (v) setBpm(v); };
  $('sig').onclick = (e) => showMenu(e.currentTarget, SIG_N.map((n, i) => ({ t: n, ck: P.sig === i, f: () => { P.sig = i; afterChange(); } })));
  $('key').onclick = (e) => showMenu(e.currentTarget, KEY_NAME.map((n, i) => ({ t: n, ck: P.key === i, f: () => { P.key = i; afterChange(); } })));
  $('ci').onclick = () => { SET.countIn = SET.countIn ? 0 : 1; saveSet(); updUi(); msg(SET.countIn ? 'Vorzähler an: ein Takt vor der Aufnahme.' : 'Vorzähler aus.'); };
  $('met').onclick = () => { SET.met = SET.met ? 0 : 1; saveSet(); updUi(); if (V.state === 'play') play(true); msg(SET.met ? 'Metronom an.' : 'Metronom aus.'); };
  $('metSnd').onclick = (e) => showMenu(e.currentTarget, MET_SND.map((n, i) => ({ t: n + (i === 3 ? ' (Standard)' : ''), ck: SET.metSnd === i, f: () => { SET.metSnd = i; saveSet(); E.makeClicks(); updUi(); } })));
  $('metVol').oninput = (e) => { SET.metDb = +e.target.value; E.setMetVol(); updUi(); }; $('metVol').onchange = () => saveSet();
  document.addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); spaceKey(); } else if (e.key === 'r' || e.key === 'R') doRecord('new');
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { if (e.shiftKey ? redo() : undo()) { afterChange(); placeLaneUi(); } }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { if (redo()) { afterChange(); placeLaneUi(); } }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (hasSel()) opDelete(); } else if (e.key === 'Escape') closeMenu();
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && V.state !== 'rec') { e.preventDefault();   /* ←/→ = einen Takt zurueck/vor (Umschalt: 4 Takte), auch beim Abspielen */
      const bs = barSec() * SR * (e.shiftKey ? 4 : 1), cur = V.state === 'play' ? E.heardPos() : V.pos; V.pos = Math.max(0, Math.min(tlLen(), Math.round(cur + (e.key === 'ArrowRight' ? bs : -bs))));
      V.follow = true; const x = s2x(V.pos); if (x < 0 || x > CV.W * 0.85) V.v0 = Math.max(0, V.pos / SR - V.span * 0.15); if (V.state === 'play') { V.selA = V.selB = -1; play(true); } redraw(); updUi(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); else wake(); });
  window.addEventListener('pagehide', () => saveNow());
  let step = 'Klang-Kern laden';
  try {
    msg('Lade das Tonstudio …');
    const miss = []; if (typeof WebAssembly === 'undefined') miss.push('WebAssembly'); if (!window.indexedDB) miss.push('Speicher (IndexedDB)');
    if (!(window.AudioContext || window.webkitAudioContext)) miss.push('Audio'); else if (!('audioWorklet' in (window.AudioContext ? AudioContext.prototype : {}))) miss.push('AudioWorklet');
    if (miss.length) throw new Error('dieser Browser kann ' + miss.join(', ') + ' nicht');
    const { module, core } = await Core.load('core.wasm'); E.module = module; E.core = core; step = 'Rechen-Worker starten'; await W.start(module);
    step = 'Songs laden'; await DB.open(); let ok = false; if (SET.lastProject) ok = await loadProject(SET.lastProject).catch(() => false);
    if (!ok) { const l = await DB.list(); if (l.length) ok = await loadProject(l.sort((a, b) => b.changed - a.changed)[0].id); }
    if (!ok) { newProject('Mein Song'); await saveNow(); }
    for (let i = 0; i < 2; i++) if (!P.t[i].fx) P.t[i].fx = core.preset(i === 1 ? 1 : 0, P.bpm);
    E.clicks = core.clicks(SET.metSnd);
    zoomAll(); placeLaneUi(); updUi(); scheduleCal();
    msg('Bereit. Spur antippen (Gesang oben, Gitarre unten), dann ⏺. Kopfhörer mit Kabel benutzen.');
  } catch (e) { const cv = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1], av = (navigator.userAgent.match(/Android ([\d.]+)/) || [])[1];
    msg('⚠ Das Tonstudio konnte nicht starten – Schritt „' + step + '“: ' + (e && e.message || e) + ' · ' + (cv ? 'Chrome ' + cv : navigator.userAgent.slice(0, 60)) + (av ? ', Android ' + av : '') + '. Bitte diese Zeile abfotografieren.', 1); console.error(e); }
  wake(); requestAnimationFrame(tick);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
}
function setBpm(v) { P.bpm = Math.max(30, Math.min(300, Math.round(v * 10) / 10)); for (const t of P.t) if (t.fx) { t.fx.bpm = P.bpm; t.calOk = false; } afterChange(); }
boot();

/* Leertaste: Abspielen / Stopp – zweimal schnell hintereinander = an den Anfang (und weiter wie vorher) */
let SPC = { t: 0, was: false };
async function spaceKey() {
  const now = performance.now();
  if (now - SPC.t < 380) { SPC.t = 0; if (V.state === 'rec') return; if (V.state !== 'stop') await stopAll(); V.pos = 0; V.v0 = 0; redraw(); placeLaneUi();
    if (SPC.was) play(true); msg('Zurück an den Anfang.'); return; }
  SPC = { t: now, was: V.state === 'play' }; play();
}

/* ⏪ / ⏩: kurz tippen = einen Takt zurueck/vor · gedrueckt halten = fluessig spulen (immer schneller) · zweimal tippen = an den Anfang / ans Ende */
function spoolBtn(el, dir) {
  let t0 = 0, timer = null, spooling = false, wasPlay = false, lastTap = 0, speed = 0, tStart = 0;
  const show = () => { const x = s2x(V.pos); if (x < CV.W * 0.05 || x > CV.W * 0.9) V.v0 = Math.max(0, V.pos / SR - V.span * (dir > 0 ? 0.6 : 0.4)); redraw(); $('time').textContent = fmtBar(V.pos); $('time2').textContent = fmtTime(V.pos / SR); };
  el.onclick = null; el.title = dir < 0 ? 'Zurück: tippen = 1 Takt · halten = spulen · zweimal = an den Anfang' : 'Vor: tippen = 1 Takt · halten = spulen · zweimal = ans Ende';
  el.addEventListener('pointerdown', (e) => { if (V.state === 'rec') return; e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { } t0 = performance.now(); spooling = false;
    timer = setTimeout(() => { spooling = true; wasPlay = V.state === 'play'; if (wasPlay) { V.pos = Math.round(E.heardPos()); E.stopSources(); V.state = 'stop'; updUi(); } tStart = performance.now();
      timer = setInterval(() => { const el2 = (performance.now() - tStart) / 1000; speed = Math.min(24, 3 + el2 * 6);   /* 3-fach bis 24-fach */
        V.pos = Math.max(0, Math.min(tlLen(), Math.round(V.pos + dir * speed * 0.03 * SR))); V.selA = V.selB = -1; show(); }, 30); }, 280); });
  const up = () => { if (!t0) return; clearTimeout(timer); clearInterval(timer); timer = null; const now = performance.now();
    if (spooling) { spooling = false; if (wasPlay) play(true); t0 = 0; return; }
    if (now - lastTap < 380) { lastTap = 0; const was = V.state === 'play'; if (was) E.stopSources(), V.state = 'stop'; V.pos = dir < 0 ? 0 : tlLen(); V.v0 = dir < 0 ? 0 : Math.max(0, tlLen() / SR - V.span * 0.8); V.selA = V.selB = -1; redraw(); updUi(); if (was && dir < 0) play(true); t0 = 0; return; }
    lastTap = now; const bs = barSec() * SR, cur = V.state === 'play' ? E.heardPos() : V.pos;
    V.pos = Math.max(0, Math.min(tlLen(), Math.round(cur + dir * bs))); V.selA = V.selB = -1; V.follow = true; show(); if (V.state === 'play') play(true); t0 = 0; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}

/* Strg-Taste allein = Aufnahme an / aus (beide Strg-Tasten) */
(function () { let down = 0, other = false;
  window.addEventListener('keydown', (e) => { if (e.key === 'Control') { if (!down) { down = performance.now(); other = false; } } else if (down) other = true; }, true);
  window.addEventListener('keyup', (e) => { if (e.key !== 'Control') return; const t = performance.now() - down; down = 0;
    if (other || t > 600 || (typeof PE !== 'undefined' && PE.open) || document.querySelector('.dlg, #pitchEd, #boPanel')) return;
    if (V.state === 'rec') finishRec(); else doRecord('new'); }, true);
  window.addEventListener('mousedown', () => { if (down) other = true; }, true);
})();

/* Bereich per Taktzahl: „Takt 8 bis 12“ = vom Anfang von Takt 8 bis zum Ende von Takt 12 */
function rangeBoxUpd() { const a = $('rgA'), b = $('rgB'); if (!a || document.activeElement === a || document.activeElement === b) return; const bs = barSec() * SR;
  if (hasSel()) { a.value = Math.floor(V.selA / bs + 1e-6) + 1; b.value = Math.max(+a.value, Math.ceil(V.selB / bs - 1e-6)); } else { a.value = ''; b.value = ''; } }
function rangeBoxSet() { const a = parseInt($('rgA').value, 10), b = parseInt($('rgB').value || $('rgA').value, 10); if (!(a >= 1)) return; const lo = Math.min(a, b), hi = Math.max(a, b), bs = barSec() * SR;
  V.selA = Math.round((lo - 1) * bs); V.selB = Math.round(hi * bs); V.pos = V.selA; if (s2x(V.selA) < 0 || s2x(V.selB) > CV.W) { V.v0 = Math.max(0, V.selA / SR - barSec()); V.span = Math.max(V.span, (V.selB - V.selA) / SR + 2 * barSec()); }
  redraw(); updUi(); msg('Bereich Takt ' + lo + ' bis ' + hi + ' markiert – ⏺ oder ⬚ nimmt genau diesen Bereich neu auf (davor und danach bleibt alles).'); }
setTimeout(() => { const a = $('rgA'), b = $('rgB'); if (!a) return; [a, b].forEach(x => { x.onchange = rangeBoxSet; x.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { rangeBoxSet(); x.blur(); } }; }); setInterval(rangeBoxUpd, 400); }, 0);
