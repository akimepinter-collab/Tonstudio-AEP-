/* Effekt-Fenster einer Spur: Equalizer mit Punkten (Finger/Maus), Spitzen-Faenger, Waerme, Delay, Hall, Presets, Zurueck/Vor. */
'use strict';
const FXP = { t: 0, und: [], red: [], sel: -1, drag: -1, pre: null, lastTap: 0, lastTapPt: -1, pinch: null, ptrs: new Map(), lp: null };

function fxOf(t) { const tr = P.t[t]; if (!tr.fx) tr.fx = E.core.preset(t === 1 ? 1 : 0, P.bpm); return tr.fx; }
function fxSnap() { const tr = P.t[FXP.t]; return JSON.stringify({ fx: tr.fx, on: tr.fxOn }); }
function fxRestore(s) { const o = JSON.parse(s), tr = P.t[FXP.t]; tr.fx = o.fx; tr.fxOn = o.on; }
function fxBegin() { FXP.pre = fxSnap(); }
function fxCommit() { if (FXP.pre === null) return; const now = fxSnap(); if (now !== FXP.pre) { FXP.und.push(FXP.pre); if (FXP.und.length > 80) FXP.und.shift(); FXP.red = []; } FXP.pre = null; }
function fxChanged(full) { const tr = P.t[FXP.t]; tr.calOk = false; E.syncTrack(FXP.t); scheduleCal(); scheduleSave(); drawEq(); if (full) renderFxBody(); else updFxInfo(); redraw(); }
function fxUndo() { if (!FXP.und.length) return; FXP.red.push(fxSnap()); fxRestore(FXP.und.pop()); fxChanged(true); }
function fxRedo() { if (!FXP.red.length) return; FXP.und.push(fxSnap()); fxRestore(FXP.red.pop()); fxChanged(true); }
function fxDo(fn) { fxBegin(); fn(); fxCommit(); fxChanged(true); }

const isCut = b => b.type === 3 || b.type === 4, hasGain = b => b.type === 0 || b.type === 1 || b.type === 2;

function openFx(t) {
  FXP.t = t; FXP.sel = -1; fxOf(t); FXP.und = []; FXP.red = [];
  const p = document.getElementById('panel'); p.classList.remove('hidden'); document.getElementById('overlay').classList.remove('hidden');
  p.innerHTML = `<div class="phead"><h2>Effekte · ${TRK[t].name}</h2>
    <button class="pill" id="fxOn"></button><button class="pill" id="fxUnd">↶ Zurück</button><button class="pill" id="fxRed">↷ Vor</button>
    <button class="pill" id="fxPre">Presets ▾</button><div class="grow"></div><button class="pill" id="fxDone" style="background:#3fbf6f;color:#06240f">Fertig</button></div>
    <div class="pbody" id="fxBody"></div>`;
  document.getElementById('fxDone').onclick = closePanel;
  document.getElementById('fxUnd').onclick = fxUndo; document.getElementById('fxRed').onclick = fxRedo;
  document.getElementById('fxOn').onclick = () => fxDo(() => { P.t[t].fxOn = P.t[t].fxOn ? 0 : 1; });
  document.getElementById('fxPre').onclick = (e) => presetMenu(e.target);
  renderFxBody();
}
function renderFxBody() {
  const t = FXP.t, tr = P.t[t], fx = tr.fx, b = document.getElementById('fxBody'); if (!b) return;
  const on = document.getElementById('fxOn'); on.textContent = tr.fxOn ? 'Effekte an' : 'Effekte aus (trocken)'; on.classList.toggle('on', !!tr.fxOn);
  document.getElementById('fxUnd').disabled = !FXP.und.length; document.getElementById('fxRed').disabled = !FXP.red.length;
  const CN = [['eqOn', '1  Equalizer'], ['pkOn', '2  Spitzen-Fänger'], ['wmOn', '3  Wärme'], ['dlOn', '4  Delay'], ['rvOn', '5  Hall']];
  const pct = v => Math.round(v * 100) + ' %';
  b.innerHTML = `<div class="chain">${CN.map(c => `<button class="pill ${fx[c[0]] ? 'on' : ''}" data-tg="${c[0]}"><span class="led ${fx[c[0]] ? 'on' : ''}"></span> ${c[1]}</button>`).join('')}</div>
    <div id="eqBox"><canvas id="eqCv"></canvas></div><div id="eqInfo"></div>
    <div class="mods">
      <div class="mod"><h3><span class="led ${fx.pkOn ? 'on' : ''}"></span>Spitzen-Fänger</h3><p>Fängt laute Spitzen ganz schnell ab, bevor es knackt.</p>${sl('pkAmt', 'Stärke', 0, 1, pct)}</div>
      <div class="mod"><h3><span class="led ${fx.wmOn ? 'on' : ''}"></span>Wärme</h3><p>Kompressor (setzt sofort ein) und Band-Sättigung: rund, warm, analog.</p>${sl('wmComp', 'Kompression', 0, 1, pct)}${sl('wmDrive', 'Sättigung', 0, 1, pct)}</div>
      <div class="mod"><h3><span class="led ${fx.dlOn ? 'on' : ''}"></span>Delay</h3><div class="row"><button class="pill" data-m="dlp">${Core.DLP[fx.dlPreset] || 'Preset'} ▾</button><button class="pill" data-m="dln">${Core.NOTE_N[fx.dlNote]} ▾</button></div>
        ${sl('dlMix', 'Mix', 0, 1, pct)}${sl('dlFb', 'Wiederholungen', 0, 0.9, pct)}${sl('dlHc', 'Höhen bis', 1000, 16000, v => (v >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + ' kHz' : Math.round(v) + ' Hz'), 1)}</div>
      <div class="mod"><h3><span class="led ${fx.rvOn ? 'on' : ''}"></span>Hall</h3><div class="row"><button class="pill" data-m="rvp">${Core.RVP[fx.rvPreset] || 'Preset'} ▾</button><button class="pill" data-m="rvn">${Core.NOTE_N[fx.rvNote]} (${E.core.reverbSec(fx).toFixed(1).replace('.', ',')} s) ▾</button><button class="pill" data-m="rvpre">${['kein Pre-Delay', '1/64', '1/32', '1/16'][fx.rvPre]} ▾</button></div>
        ${sl('rvMix', 'Mix', 0, 1, pct)}${sl('rvDamp', 'Dämpfung', 0, 1, pct)}</div>
    </div>
    <p style="font-size:12.5px;color:#6c7894;margin-top:12px">Egal was du einstellst: Die Spur kommt immer genauso laut heraus, wie sie hineingeht (Lautheits-Wächter) – es ändert sich nur der Klang.</p>`;
  b.querySelectorAll('[data-tg]').forEach(el => el.onclick = () => fxDo(() => { fx[el.dataset.tg] = fx[el.dataset.tg] ? 0 : 1; }));
  b.querySelectorAll('input[type=range]').forEach(el => {
    el.oninput = () => { if (FXP.pre === null) fxBegin(); const k = el.dataset.k, lg = el.dataset.lg === '1', mn = +el.min, mx = +el.max; let v = +el.value; if (lg) v = +el.dataset.mn * Math.pow(+el.dataset.mx / +el.dataset.mn, v); fx[k] = v; el.nextElementSibling.textContent = el._fmt(v); fxChanged(false); };
    el.onchange = () => { fxCommit(); renderFxBody(); };
    const k = el.dataset.k; el._fmt = SLF[k]; });
  b.querySelectorAll('[data-m]').forEach(el => el.onclick = () => fxModMenu(el.dataset.m, el));
  initEq(); drawEq(); updFxInfo();
}
const SLF = {};
function sl(k, name, mn, mx, fmt, lg) { const fx = P.t[FXP.t].fx; SLF[k] = fmt; const v = fx[k];
  const pos = lg ? Math.log(v / mn) / Math.log(mx / mn) : v;
  return `<div class="sl"><span>${name}</span><input type="range" data-k="${k}" data-lg="${lg ? 1 : 0}" data-mn="${mn}" data-mx="${mx}" min="${lg ? 0 : mn}" max="${lg ? 1 : mx}" step="${lg ? 0.001 : (mx - mn) / 200}" value="${pos}"><span class="v">${fmt(v)}</span></div>`; }
function fxModMenu(m, el) {
  const fx = P.t[FXP.t].fx; let items = [];
  if (m === 'dlp') items = Core.DLP.map((n, i) => ({ t: n, ck: fx.dlPreset === i, f: () => fxDo(() => { Object.assign(fx, E.core.dlyPreset(fx, i)); }) }));
  if (m === 'dln') items = Core.NOTE_N.slice(0, 6).map((n, i) => ({ t: n, ck: fx.dlNote === i, f: () => fxDo(() => { fx.dlNote = i; }) }));
  if (m === 'rvp') items = Core.RVP.map((n, i) => ({ t: n, ck: fx.rvPreset === i, f: () => fxDo(() => { Object.assign(fx, E.core.revPreset(fx, i)); }) }));
  if (m === 'rvn') items = Core.NOTE_N.map((n, i) => i < 2 ? null : ({ t: n + '  (' + E.core.reverbSec(Object.assign({}, fx, { rvNote: i })).toFixed(1).replace('.', ',') + ' s)', ck: fx.rvNote === i, f: () => fxDo(() => { fx.rvNote = i; }) })).filter(Boolean);
  if (m === 'rvpre') items = ['kein Pre-Delay', '1/64 Note', '1/32 Note', '1/16 Note'].map((n, i) => ({ t: n, ck: fx.rvPre === i, f: () => fxDo(() => { fx.rvPre = i; }) }));
  showMenu(el, items);
}
function presetMenu(el) {
  const fx = P.t[FXP.t].fx, up = SET.userPresets || {}, names = Object.keys(up).sort((a, b) => a.localeCompare(b, 'de'));
  const items = [{ hd: 'Eigene Presets:' }];
  if (!names.length) items.push({ t: '   (noch keine – unten speichern)', dis: 1 });
  names.forEach(n => items.push({ t: '   ' + n, f: () => fxDo(() => { const q = JSON.parse(JSON.stringify(up[n])); q.bpm = P.bpm; P.t[FXP.t].fx = q; const k = presetKindOf(n); if (k >= 0) P.t[FXP.t].kind = k; }) }));
  items.push({ t: '💾  Aktuelle Einstellung als Preset speichern …', f: async () => {
    const nm = await askText('Name für dieses Preset (z. B. „Hörbuch“ oder „Gesang hell“):', ''); if (!nm) return;
    if (up[nm] && !(await askYes('Es gibt schon ein Preset „' + nm + '“. Überschreiben?'))) return;
    SET.userPresets = up; up[nm] = JSON.parse(JSON.stringify(P.t[FXP.t].fx)); SET.presetKind = SET.presetKind || {}; SET.presetKind[nm] = P.t[FXP.t].kind; saveSet(); msg('Preset „' + nm + '“ gespeichert (Equalizer und alle Effekte).'); } });
  if (names.length) items.push({ t: '🗑  Preset löschen ▸', f: () => showMenu(el, names.map(n => ({ t: n, f: async () => { if (await askYes('Preset „' + n + '“ wirklich löschen?')) { delete up[n]; if (SET.presetKind) delete SET.presetKind[n]; saveSet(); msg('Preset „' + n + '“ gelöscht.'); } } }))) });
  items.push({ sep: 1 }, { hd: 'Vorlagen:' },
    { t: '   Gesang – warm & sonor (Standard)', f: () => fxDo(() => { P.t[FXP.t].fx = E.core.preset(1, P.bpm); P.t[FXP.t].kind = 1; }) },
    { t: '   Sprache / Hörbuch (ohne Hall)', f: () => fxDo(() => { P.t[FXP.t].fx = E.core.preset(2, P.bpm); P.t[FXP.t].kind = 2; }) },
    { t: '   Akustikgitarre (Standard)', f: () => fxDo(() => { P.t[FXP.t].fx = E.core.preset(0, P.bpm); P.t[FXP.t].kind = 0; }) },
    { sep: 1 }, { t: 'Beim Speichern mastern als: ' + KIND_N[P.t[FXP.t].kind] + ' ▸', f: () => kindMenu(el, FXP.t) },
    { sep: 1 }, { t: 'Alles neutral (nur Effekte aus)', f: () => fxDo(() => { const f = P.t[FXP.t].fx; f.eqOn = f.pkOn = f.wmOn = f.dlOn = f.rvOn = 0; }) });
  showMenu(el, items);
}

/* ---------- Equalizer-Grafik ---------- */
let EQ = { cv: null, w: 0, h: 0, l: 0, r: 0, top: 0, bot: 0 };
const x2f = x => 20 * Math.pow(1000, Math.max(0, Math.min(1, (x - EQ.l) / (EQ.r - EQ.l))));
const f2x = f => EQ.l + Math.log10(f / 20) / 3 * (EQ.r - EQ.l);
const g2y = g => (EQ.top + EQ.bot) / 2 - g / 24 * (EQ.bot - EQ.top) / 2 * 0.92;
const y2g = y => Math.max(-24, Math.min(24, -(y - (EQ.top + EQ.bot) / 2) / ((EQ.bot - EQ.top) / 2 * 0.92) * 24));
function initEq() {
  const cv = document.getElementById('eqCv'); EQ.cv = cv;
  cv.onpointerdown = eqDown; cv.onpointermove = eqMove; cv.onpointerup = cv.onpointercancel = eqUp; cv.onwheel = eqWheel;
  cv.oncontextmenu = (e) => { e.preventDefault(); const k = eqHit(e.offsetX, e.offsetY); if (k >= 0) eqPointMenu(k, e); };
  new ResizeObserver(() => drawEq()).observe(cv.parentElement);
}
function eqPts() { const fx = P.t[FXP.t].fx; return fx.bands.map(b => ({ x: f2x(b.f), y: g2y(hasGain(b) ? b.g : 0) })); }
function eqHit(x, y) { const pts = eqPts(); let best = -1, bd = 22 * 22; pts.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = i; } }); return best; }
function eqDown(e) {
  const cv = EQ.cv; cv.setPointerCapture(e.pointerId); FXP.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  const fx = P.t[FXP.t].fx;
  if (FXP.ptrs.size === 2) {   /* zwei Finger: Breite/Flanke des gewaehlten Punkts */
    clearTimeout(FXP.lp); FXP.drag = -1; if (FXP.sel < 0) return; const p = [...FXP.ptrs.values()]; FXP.pinch = { d0: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), q0: fx.bands[FXP.sel].q }; fxBegin(); return; }
  const k = eqHit(e.offsetX, e.offsetY); const now = performance.now();
  if (k >= 0) {
    if (now - FXP.lastTap < 350 && FXP.lastTapPt === k) { fxDo(() => { const b = fx.bands[k]; if (hasGain(b)) b.g = 0; else b.q = 1; }); FXP.lastTap = 0; msg('Punkt ' + (k + 1) + ' zurück auf 0 dB.'); return; }
    FXP.lastTap = now; FXP.lastTapPt = k; FXP.sel = k; FXP.drag = k; fxBegin();
    FXP.lp = setTimeout(() => { if (FXP.drag === k && !FXP.moved) { FXP.drag = -1; fxCommit(); eqPointMenu(k, e); } }, 650); FXP.moved = false; FXP.dx = e.offsetX; FXP.dy = e.offsetY;
  } else {
    if (fx.bands.length >= Core.FX_NB) { msg('Höchstens ' + Core.FX_NB + ' Punkte.'); return; }
    fxBegin(); fx.bands.push({ on: 1, type: 0, f: x2f(e.offsetX), g: Math.round(y2g(e.offsetY) * 2) / 2, q: 1.4 }); FXP.sel = FXP.drag = fx.bands.length - 1; FXP.moved = true; fx.eqOn = 1; fxChanged(false);
  }
  drawEq(); updFxInfo();
}
function eqMove(e) {
  if (!FXP.ptrs.has(e.pointerId)) { const k = eqHit(e.offsetX, e.offsetY); if (k !== FXP.hot) { FXP.hot = k; drawEq(); updFxInfo(); } return; }
  FXP.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); const fx = P.t[FXP.t].fx;
  if (FXP.pinch && FXP.ptrs.size >= 2 && FXP.sel >= 0) { const p = [...FXP.ptrs.values()]; const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); const b = fx.bands[FXP.sel];
    const ratio = d / Math.max(10, FXP.pinch.d0);   /* auseinander = breiter */
    if (isCut(b)) { let st = Math.round(Math.max(1, FXP.pinch.q0 < 1 ? 1 : FXP.pinch.q0) - Math.log2(ratio) * 2); b.q = Math.max(1, Math.min(4, st)); }
    else { const mx = b.type === 0 ? 40 : 2.5, mn = b.type === 0 ? 0.15 : 0.3; b.q = Math.max(mn, Math.min(mx, FXP.pinch.q0 / ratio)); }
    fxChanged(false); return; }
  if (FXP.drag >= 0) { if (Math.abs(e.offsetX - FXP.dx) + Math.abs(e.offsetY - FXP.dy) > 6) { FXP.moved = true; clearTimeout(FXP.lp); }
    if (!FXP.moved) return; const b = fx.bands[FXP.drag]; b.f = Math.min(20000, x2f(e.offsetX)); if (hasGain(b)) b.g = Math.round(y2g(e.offsetY) * 2) / 2; fxChanged(false); }
}
function eqUp(e) { FXP.ptrs.delete(e.pointerId); clearTimeout(FXP.lp); if (FXP.ptrs.size < 2 && FXP.pinch) { FXP.pinch = null; fxCommit(); renderFxBody(); return; }
  if (FXP.drag >= 0) { FXP.drag = -1; fxCommit(); renderFxBody(); } }
function eqWheel(e) { e.preventDefault(); const fx = P.t[FXP.t].fx; let k = eqHit(e.offsetX, e.offsetY); if (k < 0) k = FXP.sel; if (k < 0 || k >= fx.bands.length) return; FXP.sel = k;
  const b = fx.bands[k], up = e.deltaY < 0; fxBegin();
  if (isCut(b)) { let st = b.q < 1 ? 1 : Math.round(b.q); st += up ? -1 : 1; b.q = Math.max(1, Math.min(4, st)); }
  else { const mx = b.type === 0 ? 40 : 2.5, mn = b.type === 0 ? 0.15 : 0.3; b.q = Math.max(mn, Math.min(mx, b.q * (up ? 1 / 1.3 : 1.3))); }
  clearTimeout(FXP.wt); FXP.wt = setTimeout(() => fxCommit(), 700); fxChanged(false); }
function eqPointMenu(k, e) { const fx = P.t[FXP.t].fx, b = fx.bands[k];
  const items = Core.EQT.map((n, ty) => ({ t: n, ck: b.type === ty, f: () => fxDo(() => { const was = isCut(b); b.type = ty; if (isCut(b)) { b.q = 1; b.g = 0; } else if (was || b.q < 0.3) b.q = 0.71; }) }));
  items.push({ sep: 1 }, { t: 'Punkt aktiv', ck: !!b.on, f: () => fxDo(() => { b.on = b.on ? 0 : 1; }) }, { t: 'Auf 0 dB zurück', f: () => fxDo(() => { b.g = 0; }) }, { t: 'Punkt löschen', f: () => fxDo(() => { fx.bands.splice(k, 1); FXP.sel = -1; }) });
  showMenu({ x: e.clientX, y: e.clientY }, items); }
function fmtHz(f) { return f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 1 : 2).replace('.', ',') + ' kHz' : Math.round(f) + ' Hz'; }
function updFxInfo() {
  const el = document.getElementById('eqInfo'); if (!el) return; const fx = P.t[FXP.t].fx; const k = FXP.drag >= 0 ? FXP.drag : (FXP.hot >= 0 ? FXP.hot : FXP.sel);
  if (k >= 0 && k < fx.bands.length) { const b = fx.bands[k]; el.classList.add('act');
    if (isCut(b)) el.textContent = `Punkt ${k + 1} · ${Core.EQT[b.type]} · ${fmtHz(b.f)} · Flanke ${12 * (b.q < 1 ? 1 : Math.round(b.q))} dB/Oktave  ·  Mausrad oder zwei Finger: sanfter/steiler`;
    else { const oct = 2 / Math.log(2) * Math.asinh(1 / (2 * Math.max(0.01, b.q))); el.textContent = `Punkt ${k + 1} · ${Core.EQT[b.type]} · ${fmtHz(b.f)} · ${(b.g > 0 ? '+' : '') + b.g.toFixed(1).replace('.', ',')} dB · Breite ${oct.toFixed(2).replace('.', ',')} Oktaven  ·  zwei Finger auseinander = breiter`; } }
  else { el.classList.remove('act'); el.textContent = 'Tippen = neuer Punkt · ziehen = Frequenz/Stärke · zwei Finger oder Mausrad = Breite bzw. Flanke · Doppeltipp = 0 dB · lange drücken = Art/Löschen'; }
}
function drawEq() {
  const cv = EQ.cv; if (!cv || !cv.isConnected) return; const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  EQ.l = 34; EQ.r = W - 8; EQ.top = 22; EQ.bot = H - 20;
  const fx = P.t[FXP.t].fx;
  c.font = '11px system-ui'; c.fillStyle = '#6c7894'; c.strokeStyle = '#e8ecf6'; c.lineWidth = 1;
  [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => { const x = f2x(f); c.beginPath(); c.moveTo(x, EQ.top); c.lineTo(x, EQ.bot); c.stroke(); c.textAlign = 'center'; c.fillText(f >= 1000 ? f / 1000 + 'k' : f, x, H - 5); });
  for (let g = -24; g <= 24; g += 6) { const y = g2y(g); c.strokeStyle = g === 0 ? '#c3cbe0' : '#eef1f8'; c.beginPath(); c.moveTo(EQ.l, y); c.lineTo(EQ.r, y); c.stroke(); if (g % 12 === 0) { c.textAlign = 'right'; c.fillText(g > 0 ? '+' + g : g, EQ.l - 4, y + 4); } }
  const n = Math.round(EQ.r - EQ.l), fr = new Float64Array(n + 1); for (let i = 0; i <= n; i++) fr[i] = x2f(EQ.l + i);
  const cur = fx.eqOn ? E.core.eqCurve(fx, fr) : new Float64Array(n + 1);
  c.beginPath(); for (let i = 0; i <= n; i++) { const y = Math.max(EQ.top, Math.min(EQ.bot, g2y(Math.max(-40, Math.min(26, cur[i]))))); i ? c.lineTo(EQ.l + i, y) : c.moveTo(EQ.l, y); }
  c.strokeStyle = fx.eqOn ? '#3b6fd8' : '#b4bccc'; c.lineWidth = 2.5; c.stroke();
  c.lineTo(EQ.r, g2y(0)); c.lineTo(EQ.l, g2y(0)); c.closePath(); c.fillStyle = fx.eqOn ? 'rgba(59,111,216,.08)' : 'rgba(0,0,0,0)'; c.fill();
  eqPts().forEach((p, i) => { const b = fx.bands[i]; const act = i === FXP.sel || i === FXP.drag || i === FXP.hot; const col = !b.on ? '#c8cedc' : (act ? '#c9622f' : '#3b6fd8');
    c.beginPath(); c.arc(p.x, p.y, act ? 12 : 10, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = col; c.stroke();
    c.fillStyle = col; c.textAlign = 'center'; c.font = '600 11px system-ui'; c.fillText(i + 1, p.x, p.y + 4); });
}

/* Art fuers Mastering beim Speichern */
function presetKindOf(n) { const k = SET.presetKind && SET.presetKind[n]; if (k >= 0 && k <= 2) return k; const l = n.toLowerCase(); return /hörbuch|hoerbuch|sprach|podcast|lesung/.test(l) ? 2 : -1; }
function kindMenu(el, t) { showMenu(el, [{ hd: 'Speichern von „' + TRK[t].name + '“ mastert als:' },
  { t: 'Hörbuch (ACX/Audible): ca. −20 LUFS, Spitzen −3 dB, Rauschen unter −60 dB, MP3 192 kbit/s, 44,1 kHz', ck: P.t[t].kind === 2, f: () => setKind(t, 2) },
  { t: 'Gesang (Spotify): −14 LUFS, −1,0 dBTP', ck: P.t[t].kind === 1, f: () => setKind(t, 1) },
  { t: 'Instrument / Musik (Spotify): −14 LUFS, −1,0 dBTP', ck: P.t[t].kind === 0, f: () => setKind(t, 0) }]); }
function setKind(t, k) { P.t[t].kind = k; scheduleSave(); msg(k === 2 ? 'Beim Speichern wird „' + TRK[t].name + '“ als Hörbuch gemastert (ACX: ca. −20 LUFS, Spitzen −3 dB, MP3 192 kbit/s, 44,1 kHz).' : 'Beim Speichern wird „' + TRK[t].name + '“ auf Spotify-Niveau gemastert (−14 LUFS, −1,0 dBTP).'); }
