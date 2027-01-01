/* Bearbeiten: Schnitt, Aufnahme einbauen, Werkzeuge (Quantisieren, Angleichen, Klick entfernen, Gitarre reparieren,
 * Gesang stimmen), Import/Export, Mixdown. */
'use strict';

/* ---------- Grundbausteine auf Spur-Arrays (L/R; R === L bei Mono) ---------- */
function mkTrack(L, R) { return { L, R: R || L }; }
function sliceT(t, a, b) { a = Math.max(0, Math.min(a, t.L.length)); b = Math.max(a, Math.min(b, t.L.length)); const L = t.L.slice(a, b); return { L, R: t.R === t.L ? L : t.R.slice(a, b) }; }
function silenceT(n, stereo) { const L = new Float32Array(Math.max(0, n)); return { L, R: L }; }
/* Teile aneinanderhaengen; an den Naehten kurz aus- und einblenden (xf Sekunden je Seite), damit nichts knackt */
function concatT(parts, xf) {
  parts = parts.filter(p => p && p.L && p.L.length); if (!parts.length) return { L: null, R: null };
  const stereo = parts.some(p => p.R && p.R !== p.L); let n = 0; parts.forEach(p => n += p.L.length);
  const L = new Float32Array(n), R = stereo ? new Float32Array(n) : L; let o = 0; const X = Math.round((xf || 0) * SR);
  const seams = [];
  parts.forEach((p, k) => { L.set(p.L, o); if (stereo) R.set(p.R || p.L, o); if (k > 0) seams.push(o); o += p.L.length; });
  if (X > 0) for (const s0 of seams) { const m = Math.min(X, s0, n - s0);
    for (let i = 0; i < m; i++) { const w = 0.5 - 0.5 * Math.cos(Math.PI * i / m); L[s0 - 1 - i] *= w; L[s0 + i] *= w; if (stereo) { R[s0 - 1 - i] *= w; R[s0 + i] *= w; } } }
  return { L, R };
}
/* weich: kurze Ein-/Ausblendung an Schnittkanten (keine Knackser) */
function rampEdges(t, a, b, ms) { const m = Math.round((ms || 5) * SR / 1000); const st = t.R !== t.L;
  for (let i = 0; i < m; i++) { const w = i / m; if (a + i < t.L.length && a + i >= 0) { t.L[a + i] *= w; if (st) t.R[a + i] *= w; } if (b - 1 - i >= 0 && b - 1 - i < t.L.length) { t.L[b - 1 - i] *= w; if (st) t.R[b - 1 - i] *= w; } } }
function fadeT(t, inSec, outSec) { const st = t.R !== t.L, n = t.L.length; const fi = Math.min(n, Math.round(inSec * SR)), fo = Math.min(n, Math.round(outSec * SR));
  for (let i = 0; i < fi; i++) { const w = 0.5 - 0.5 * Math.cos(Math.PI * i / fi); t.L[i] *= w; if (st) t.R[i] *= w; }
  for (let i = 0; i < fo; i++) { const w = 0.5 - 0.5 * Math.cos(Math.PI * i / fo); t.L[n - 1 - i] *= w; if (st) t.R[n - 1 - i] *= w; } }
function copyT(t) { const L = t.L.slice(); return { L, R: t.R === t.L ? L : t.R.slice() }; }
function setTrack(i, t, keepUndo) { const tr = P.t[i]; tr.L = t && t.L && t.L.length ? t.L : null; tr.R = tr.L ? (t.R || t.L) : null; tr.ver++; tr.calOk = false; afterChange(); }

/* Ziele: aktuelle Spur oder beide */
function targets() { return SET.both ? [0, 1].filter(hasTrack) : (hasTrack(V.cur) ? [V.cur] : []); }

/* ---------- Schnitt ---------- */
function opCut(copyOnly) {
  if (!hasSel()) return; const tg = targets(); if (!tg.length) return;
  V.clip = { parts: tg.map(i => ({ i, d: sliceT(P.t[i], V.selA, V.selB) })), len: V.selB - V.selA };
  if (copyOnly) { msg('Kopiert (' + fmtTime((V.selB - V.selA) / SR) + '). „Einfügen“ setzt es am Cursor ein.'); return; }
  opDelete(true); msg('Ausgeschnitten. „Einfügen“ setzt es am Cursor wieder ein.');
}
function opDelete(silent) {
  if (!hasSel()) return; const tg = targets(); if (!tg.length) return; undoPush();
  for (const i of tg) { const t = P.t[i]; const a = sliceT(t, 0, V.selA), b = sliceT(t, V.selB, t.L.length); setTrack(i, concatT([a, b], 0.01)); }
  V.pos = V.selA; V.selA = V.selB = -1; if (!silent) msg('Gelöscht – der Rest ist nachgerückt. Rückgängig holt es zurück.');
}
function opSilence() {
  if (!hasSel()) return; const tg = targets(); if (!tg.length) return; undoPush();
  for (const i of tg) { const t = copyT(P.t[i]); const a = Math.max(0, V.selA), b = Math.min(t.L.length, V.selB); t.L.fill(0, a, b); if (t.R !== t.L) t.R.fill(0, a, b); rampEdges(t, a - 240, b + 240, 5); setTrack(i, t); }
  msg('Markierung ist jetzt Stille (die Länge bleibt).');
}
function opKeep() {
  if (!hasSel()) return; const tg = targets(); if (!tg.length) return; undoPush();
  for (const i of tg) { const t = sliceT(P.t[i], V.selA, V.selB); rampEdges(t, 0, t.L.length, 5); setTrack(i, t); }
  V.pos = 0; V.selA = V.selB = -1; V.v0 = 0; msg('Nur die Markierung behalten – alles andere ist weg.');
}
function opPaste(over) {
  if (!V.clip) return; undoPush(); const at = Math.round(V.pos);
  for (const p of V.clip.parts) { const i = SET.both || V.clip.parts.length > 1 ? p.i : V.cur; const t = P.t[i];
    const cur = t.L ? t : { L: new Float32Array(0), R: null }; if (!cur.R) cur.R = cur.L;
    const pre = at > cur.L.length ? concatT([cur, silenceT(at - cur.L.length)], 0) : sliceT(cur, 0, at);
    const post = over ? sliceT(cur, at + p.d.L.length, cur.L.length) : sliceT(cur, at, cur.L.length);
    setTrack(i, concatT([pre, copyT(p.d), post], 0.008)); }
  V.selA = at; V.selB = at + V.clip.len; msg(over ? 'Überschrieben ab dem Cursor.' : 'Eingefügt – der Rest ist nach hinten gerückt.');
}
function opClearTrack(i) { if (!hasTrack(i)) return; undoPush(); setTrack(i, null); msg('Spur „' + TRK[i].name + '“ geleert. Rückgängig holt sie zurück.'); }
function opGain(db) { const tg = targets(); if (!tg.length) return; undoPush(); const g = lin(db);
  for (const i of tg) { const t = copyT(P.t[i]); const a = hasSel() ? Math.max(0, V.selA) : 0, b = hasSel() ? Math.min(t.L.length, V.selB) : t.L.length;
    for (let k = a; k < b; k++) { t.L[k] *= g; if (t.R !== t.L) t.R[k] *= g; } setTrack(i, t); }
  msg((hasSel() ? 'Markierung ' : 'Spur ') + (db > 0 ? '+' : '') + db + ' dB.'); }
function opFade(kind) { const tg = targets(); if (!tg.length || !hasSel()) { msg('Erst einen Bereich markieren (mit dem Finger über die Welle ziehen).'); return; } undoPush();
  for (const i of tg) { const t = copyT(P.t[i]); const a = Math.max(0, V.selA), b = Math.min(t.L.length, V.selB), n = b - a;
    for (let k = 0; k < n; k++) { const x = k / n, w = kind === 'in' ? 0.5 - 0.5 * Math.cos(Math.PI * x) : 0.5 + 0.5 * Math.cos(Math.PI * x); t.L[a + k] *= w; if (t.R !== t.L) t.R[a + k] *= w; }
    if (kind === 'out') { t.L.fill(0, b); if (t.R !== t.L) t.R.fill(0, b); } if (kind === 'in') { t.L.fill(0, 0, a); if (t.R !== t.L) t.R.fill(0, 0, a); }
    setTrack(i, t); }
  msg(kind === 'in' ? 'Eingeblendet (davor ist es still).' : 'Ausgeblendet (danach ist es still).'); }

/* ---------- Aufnahme einbauen (wie im Windows-Programm) ---------- */
async function recordDone(res, cur, mode, metUsed, ciUsed) {
  if (!res || res.L.length < SR / 10) { msg('Die Aufnahme war zu kurz – nichts geändert.'); return; }
  let rec = { L: res.L, R: res.R }; const at = res.at; const old = P.t[cur];
  undoPush(); let t;
  if (mode === 'range' && old.L) {   /* nur der markierte Bereich wird ersetzt – mit echten Ueberblendungen, nichts verschiebt sich */
    const end = Math.max(at + 1, V.recEnd), oldLen = old.L.length, n = Math.max(oldLen, end), X = Math.round(0.02 * SR), st = (old.R && old.R !== old.L) || (rec.R && rec.R !== rec.L);
    const L = new Float32Array(n), R = st ? new Float32Array(n) : L, oR = old.R || old.L, rR = rec.R || rec.L, rl = rec.L.length;
    const O = (i, c) => i < oldLen ? (c ? oR[i] : old.L[i]) : 0, Q = (i, c) => { const k = i - at; return k >= 0 && k < rl ? (c ? rR[k] : rec.L[k]) : 0; };
    const recEnd = Math.min(end, at + rl);   /* falls zu frueh gestoppt: Rest des Bereichs bleibt alt */
    for (let i = 0; i < n; i++) { let w;   /* Anteil der neuen Aufnahme */
      if (i < at - X / 2 || i >= recEnd + X / 2) w = 0; else if (i < at + X / 2) w = 0.5 - 0.5 * Math.cos(Math.PI * (i - at + X / 2) / X); else if (i >= recEnd - X / 2) w = 0.5 + 0.5 * Math.cos(Math.PI * (i - recEnd + X / 2) / X); else w = 1;
      L[i] = O(i, 0) * (1 - w) + Q(i, 0) * w; if (st) R[i] = O(i, 1) * (1 - w) + Q(i, 1) * w; }
    t = { L, R }; res.L = res.L.subarray(0, Math.max(0, recEnd - at));
  } else if (mode === 'replace' && old.L) {   /* ab der Stelle neu: alles davor bleibt, der alte Rest faellt weg */
    const oldLen = old.L.length;
    t = at <= oldLen ? concatT([sliceT(old, 0, at), rec], 0.015) : concatT([old, silenceT(at - oldLen), rec], 0.015);
    if (SET.fade) fadeT(t, 0, FADE_OUT);
  } else if (mode === 'insert' && old.L) {
    const oldLen = old.L.length;
    if (at <= oldLen) t = concatT([sliceT(old, 0, at), rec, sliceT(old, at, oldLen)], 0.015);
    else t = concatT([old, silenceT(at - oldLen), rec], 0.015);
    if (SET.fade && (at === 0 || at >= oldLen)) fadeT(t, at === 0 ? FADE_IN : 0, at >= oldLen ? FADE_OUT : 0);
  } else {
    if (SET.fade) { let fi = FADE_IN; try { const r = await W.call('firstOnset', { L: rec.L, R: rec.R }); if (r.o >= 0) fi = Math.max(0, Math.min(FADE_IN, r.o / SR - 0.015)); } catch (e) { }
      if (at > 0) fi = 0; rec = copyT(rec); fadeT(rec, fi, FADE_OUT); }
    t = at > 0 ? concatT([silenceT(at), rec], 0.005) : rec;
  }
  setTrack(cur, t);
  let note = '';
  /* Mitgeschnittenen Metronom-Klick herausrechnen */
  if (SET.declick && (metUsed || ciUsed)) {
    try { const ref = clickRef(P.t[cur].L.length, at, ciUsed, metUsed); const r = await W.call('declick', { L: P.t[cur].L, R: P.t[cur].R, A: at, B: at + res.L.length, ref });
      if (r.db > -200 && r.db < -70) r.db = -250;
      if (r.db > -200) { P.t[cur].L = r.L; P.t[cur].R = (P.t[cur].R === P.t[cur].L || !res.R || res.R === res.L) ? r.L : r.R; P.t[cur].ver++; note += ' · Metronom-Klick herausgerechnet'; } } catch (e) { }
  }
  /* Gitarre automatisch auf den Takt schieben (erster Anschlag) */
  if (SET.autoAlign && cur === 0 && mode === 'new' && (metUsed || ciUsed)) { const d = await alignDelta(0, false); if (d) { shiftTrack(0, d); note += ' · auf den Takt geschoben (' + (d > 0 ? '+' : '') + Math.round(d * 1000 / SR) + ' ms)'; } }
  /* lauteste Stelle der Spur auf -6 dB (nur Lautstaerke, ganze Spur, damit alte und neue Teile gleich laut bleiben) */
  if (SET.autoNorm) { try { const tr = P.t[cur]; const r = await W.call('peak6', { L: tr.L, R: tr.R }); let g = -6 - r.tp; if (g > 40) g = 40;
      if (r.tp > -100 && Math.abs(g) >= 0.05) { const k = lin(g), st = tr.R !== tr.L, L = tr.L.slice(), R = st ? tr.R.slice() : L; for (let i = 0; i < L.length; i++) L[i] *= k; if (st) for (let i = 0; i < R.length; i++) R[i] *= k;
        tr.L = L; tr.R = R; tr.ver++; tr.calOk = false; note += ' · lauteste Stelle auf −6 dB (' + (g > 0 ? '+' : '') + g.toFixed(1).replace('.', ',') + ' dB)'; } } catch (e) { } }
  afterChange();
  if (SET.autoSplit && cur === 1 && mode === 'new') setTimeout(() => toolSplit(1, true), 300);   /* gleichzeitig gesungen + gespielt: automatisch trennen */
  let pk = 0; for (let i = 0; i < res.L.length; i += 3) { const v = Math.abs(res.L[i]); if (v > pk) pk = v; }
  const pdb = 20 * Math.log10(pk + 1e-9);
  if (pdb < -30) msg('⚠ Die Aufnahme ist sehr leise (lauteste Stelle ' + Math.round(pdb) + ' dB). Mikrofon richtig gewählt? ⚙ Einstellungen.', 1);
  else msg((mode === 'insert' ? 'Eingefügt ✓' : mode === 'range' ? 'Bereich ' + fmtTime(at / SR) + '–' + fmtTime(V.recEnd / SR) + ' neu aufgenommen ✓ (davor und danach ist alles geblieben)' : mode === 'replace' ? 'Neu ab ' + fmtTime(at / SR) + ' ✓ (davor ist alles geblieben)' : 'Aufgenommen ✓') + ' ' + fmtTime(res.L.length / SR) + (pk >= 0.999 ? ' · ⚠ war übersteuert (rot) – Mikrofon leiser stellen' : '') + note);
}
/* Klick-Spur genau so, wie sie gespielt wurde (fuer das Herausrechnen) */
function clickRef(N, at, ci, met) {
  const r = new Float32Array(N); const bf = beatSec() * SR, bpb = SIG_BEATS[P.sig], g = SET.metDb <= -47.9 ? 0 : lin(SET.metDb), c = E.clicks;
  const from = ci ? at - Math.round(barSec() * SR) : at;
  for (let k = Math.ceil(from / bf - 1e-9); k * bf < N; k++) { const x = Math.round(k * bf); if (!(x < at ? ci : met)) continue; const src = ((k % bpb) + bpb) % bpb === 0 ? c.A : c.N;
    for (let i = 0; i < c.len && x + i < N; i++) if (x + i >= 0) r[x + i] += src[i] * g; }
  return r;
}
async function alignDelta(t, force) {
  if (!hasTrack(t)) return 0; const r = await W.call('firstOnset', { L: P.t[t].L, R: P.t[t].R }); const o = r.o; if (o < 0) return 0;
  const bf = beatSec() * SR, B = barSec() * SR; const qb = Math.round(o / B) * B, qbeat = Math.round(o / bf) * bf;
  const q = Math.abs(o - qb) <= 0.5 * bf ? qb : qbeat; const d = Math.round(q - o);
  if (Math.abs(d) < SR * 3 / 1000) return 0; if (!force && Math.abs(d) > 0.5 * bf) return 0; if (o + d < 0) return 0; return d;
}
function shiftTrack(i, d) { const t = P.t[i]; if (!t.L || !d) return; const n = t.L.length;
  const nt = d < 0 ? sliceT(t, -d, n) : concatT([silenceT(d), sliceT(t, 0, n)], 0); P.t[i].L = nt.L; P.t[i].R = nt.R; P.t[i].ver++; P.t[i].calOk = false; }

/* ---------- Werkzeuge ---------- */
function rangeAB(t) { const n = tlen(t); return hasSel() ? [Math.max(0, Math.round(V.selA)), Math.min(n, Math.round(V.selB))] : [0, n]; }
async function toolAlignBeat() { const tg = targets(); if (!tg.length) return; undoPush(); let txt = [];
  for (const i of tg) { const d = await alignDelta(i, true); if (d) { shiftTrack(i, d); txt.push(TRK[i].name + ' ' + (d > 0 ? '+' : '') + Math.round(d * 1000 / SR) + ' ms'); } }
  afterChange(); msg(txt.length ? 'Auf den Takt geschoben: ' + txt.join(', ') : 'Der erste Anschlag sitzt schon auf dem Takt (oder wurde nicht gefunden).'); }
async function toolDeclick() { const t = V.cur; if (!hasTrack(t)) return; busy('Suche den Metronom-Klick in der Aufnahme …');
  try { const [A, B] = rangeAB(t); const ref = clickRef(tlen(t), 0, false, true); const r = await W.call('declick', { L: P.t[t].L, R: P.t[t].R, A, B, ref });
    if (r.db > -200 && r.db < -70) r.db = -250;
    if (r.db <= -200) msg('Kein mitgeschnittener Klick gefunden (oder schon so leise, dass er nicht stört).');
    else { undoPush(); setTrack(t, { L: r.L, R: P.t[t].R === P.t[t].L ? r.L : r.R }); msg('Metronom-Klick herausgerechnet (Rest-Klick ' + Math.round(r.db) + ' dB). Rückgängig = Original.'); } }
  finally { busy(); } }
async function toolQuant(opts) {
  const ref = V.cur; if (!hasTrack(ref)) return; const [A, B] = rangeAB(ref); busy('Suche die Anschläge und schiebe sie behutsam aufs Raster …');
  try { const other = 1 - ref, withOther = SET.both && hasTrack(other);
    const r = await W.call('quant', { L: P.t[ref].L, R: P.t[ref].R, bpm: P.bpm * (P.sig === 2 ? 2 : 1), A, B, grid: SET.qGrid, str: SET.qStr, dir: SET.qDir, human: SET.qHuman, also: withOther ? { L: P.t[other].L, R: P.t[other].R } : null });
    if (r.k <= 0 || !r.L) { msg('Keine Anschläge gefunden, die man verschieben könnte.'); return; }
    undoPush(); setTrack(ref, { L: r.L, R: P.t[ref].R === P.t[ref].L ? r.L : r.R }); if (withOther && r.L2) setTrack(other, { L: r.L2, R: P.t[other].R === P.t[other].L ? r.L2 : r.R2 });
    msg('Quantisiert: ' + r.k + ' Anschläge, im Schnitt ' + Math.round(r.before) + ' → ' + Math.round(r.after) + ' ms neben dem Raster' + (withOther ? ' (beide Spuren gleich verschoben)' : '') + '. Rückgängig = Original.'); }
  catch (e) { msg('Quantisieren hat nicht geklappt: ' + e.message, 1); } finally { busy(); } }
async function toolAlign(tgt, mode, str) {
  const ref = 1 - tgt; if (!hasTrack(ref) || !hasTrack(tgt)) { msg('Zum Angleichen braucht es Gitarre und Gesang.'); return; }
  const [A, B] = rangeAB(tgt); busy('Lege die Anschläge von „' + TRK[tgt].name + '“ auf die von „' + TRK[ref].name + '“ …');
  try { const r = await W.call('align', { ref: { L: P.t[ref].L, R: P.t[ref].R }, tgt: { L: P.t[tgt].L, R: P.t[tgt].R }, A, B, mode, str });
    if (r.k <= 0 || !r.L) { msg('Keine passenden Anschläge gefunden.'); return; }
    undoPush(); setTrack(tgt, { L: r.L, R: P.t[tgt].R === P.t[tgt].L ? r.L : r.R });
    msg('Angeglichen: ' + r.k + ' Stellen · Gesamtversatz ' + (r.gms > 0 ? '+' : '') + Math.round(r.gms) + ' ms · im Schnitt ' + Math.round(r.before) + ' → ' + Math.round(r.after) + ' ms. Rückgängig = Original.'); }
  catch (e) { msg('Angleichen hat nicht geklappt: ' + e.message, 1); } finally { busy(); } }
async function toolRepair() {
  if (!hasTrack(0)) { msg('Auf der Gitarren-Spur ist noch keine Aufnahme.'); return; } const [A, B] = rangeAB(0); busy('Höre die Gitarre Takt für Takt durch …');
  try { const bl = barSec() * SR; const r = await W.call('gtr', { L: P.t[0].L, R: P.t[0].R, barLen: bl, A, B, apply: 1 });
    if (!r.fixes.length || !r.L) { msg('Keine verpatzten Takte gefunden. (Tempo und Taktart müssen stimmen, mit Metronom eingespielt.)'); return; }
    undoPush(); setTrack(0, { L: r.L, R: P.t[0].R === P.t[0].L ? r.L : r.R });
    msg('Gitarre repariert: ' + r.fixes.slice(0, 8).map(f => 'Takt ' + (f.bar + 1) + ' (← Takt ' + (f.src + 1) + ')').join(', ') + (r.fixes.length > 8 ? ' …' : '') + '. Erster ist markiert – anhören! Rückgängig = Original.');
    V.selA = Math.round(r.fixes[0].bar * bl); V.selB = Math.round((r.fixes[0].bar + 1) * bl); V.pos = Math.max(0, V.selA - SR); }
  catch (e) { msg('Reparieren hat nicht geklappt: ' + e.message, 1); } finally { busy(); } }
async function toolTune(str) {
  if (!hasTrack(1)) { msg('Auf der Gesangs-Spur ist noch keine Aufnahme.'); return; } const [A, B] = rangeAB(1); busy('Höre den Gesang Note für Note durch …');
  try { const t = P.t[1]; const part = sliceT(t, A, B); const r = await W.call('tune', { L: part.L, R: part.R, key: P.key, strength: str });
    if (!r.ok) { msg('Die Tonhöhen-Korrektur hat leider nicht geklappt.'); return; }
    if (!r.corrected) { msg(r.notes + ' Noten geprüft – alle sitzen gut genug. Nichts verändert.'); return; }
    undoPush(); const nt = copyT(t); nt.L.set(r.L, A); if (nt.R !== nt.L) nt.R.set(r.R, A); setTrack(1, nt);
    msg(r.notes + ' Noten geprüft, ' + r.corrected + ' sanft korrigiert: im Schnitt ' + Math.round(r.before) + ' → ' + Math.round(r.after) + ' Cent daneben. Vibrato bleibt. Rückgängig = Original.'); }
  catch (e) { msg('Korrektur hat nicht geklappt: ' + e.message, 1); } finally { busy(); } }

/* ---------- Effekte einmessen (Lautheit raus = rein) ---------- */
let calTimer = null;
function scheduleCal() { clearTimeout(calTimer); calTimer = setTimeout(runCal, 350); }
async function runCal() {
  for (let i = 0; i < 2; i++) { const t = P.t[i]; if (!t.L || !t.fx || t.calOk) continue;
    const key = t.ver + ':' + JSON.stringify(t.fx);
    try { const r = await W.call('calibrate', { fx: t.fx, L: t.L, R: t.R }); if (t.ver + ':' + JSON.stringify(t.fx) !== key) continue;
      t.ref = r.ref; t.mk = r.mk; t.calOk = true; E.syncTrack(i); } catch (e) { } }
}

/* ---------- Import ---------- */
async function importFile(file, t) {
  busy('Lese „' + file.name + '“ …');
  try { const ab = await file.arrayBuffer(); const ac = new OfflineAudioContext(2, 1, SR); const b = await ac.decodeAudioData(ab);
    const L = b.getChannelData(0).slice(), R = b.numberOfChannels > 1 ? b.getChannelData(1).slice() : L;
    undoPush(); setTrack(t, { L, R }); V.cur = t; zoomAll();
    msg('„' + file.name + '“ in die Spur „' + TRK[t].name + '“ geladen (' + fmtTime(L.length / SR) + (b.sampleRate !== SR ? ', auf 48 kHz umgerechnet' : '') + ').'); }
  catch (e) { msg('Diese Datei kann ich nicht lesen: ' + e.message, 1); } finally { busy(); } }

/* ---------- Export ---------- */
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
async function shareOrDownload(blob, name) {
  try { const f = new File([blob], name, { type: blob.type }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return 'geteilt'; } } catch (e) { if (e.name === 'AbortError') return 'abgebrochen'; }
  download(blob, name); return 'gespeichert (Download-Ordner)';
}
function safeName(s) { return (s || 'Song').replace(/[\\/:*?"<>|]+/g, '-').trim(); }
function stamp() { const d = new Date(), z = n => (n < 10 ? '0' : '') + n; return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + '.' + z(d.getMinutes()); }
async function exportRaw(which, fmt, share) {   /* Spuren so, wie sie klingen (mit Effekten und Lautstaerke), ohne Mastering */
  busy('Rechne die Spur(en) mit Effekten …');
  try { const parts = []; for (const i of which) { const t = P.t[i]; if (!t.L || t.mute) continue; const r = await W.call('trackfx', { t: { L: t.L, R: t.R, fx: t.fx, fxOn: t.fxOn && !!t.fx, gainDb: t.gainDb } }); parts.push(r); }
    if (!parts.length) { msg('Nichts zu speichern (Spur leer oder stumm).'); return; }
    let n = 0; parts.forEach(p => n = Math.max(n, p.L.length)); const L = new Float32Array(n), R = new Float32Array(n);
    parts.forEach(p => { for (let k = 0; k < p.L.length; k++) { L[k] += p.L[k]; R[k] += p.R[k]; } });
    let e = n; while (e > 0 && Math.abs(L[e - 1]) < 3e-4 && Math.abs(R[e - 1]) < 3e-4) e--; const Lx = L.subarray(0, Math.min(n, e + SR / 2)), Rx = R.subarray(0, Lx.length);
    let pk = 0; for (let k = 0; k < Lx.length; k++) pk = Math.max(pk, Math.abs(Lx[k]), Math.abs(Rx[k])); if (pk > 0.999) { const g = 0.999 / pk; for (let k = 0; k < Lx.length; k++) { Lx[k] *= g; Rx[k] *= g; } }
    const r = await W.call('encode', { L: Lx.slice(), R: Rx.slice(), fmt, bits: fmt === 'wav16' ? 16 : 24 });
    const blob = r.blob || new Blob([r.buf], { type: 'audio/wav' }); const nm = safeName(P.name) + (which.length > 1 ? '' : ' – ' + TRK[which[0]].name) + ' ' + stamp() + (fmt === 'mp3' ? '.mp3' : '.wav');
    const how = share ? await shareOrDownload(blob, nm) : (download(blob, nm), 'gespeichert (Download-Ordner)'); msg('„' + nm + '“ ' + how + '.'); }
  catch (e) { msg('Speichern hat nicht geklappt: ' + e.message, 1); } finally { busy(); } }

/* ---------- Mixdown ---------- */
let MIX = null;
async function doMixdown() {
  const tr = [0, 1].map(i => { const t = P.t[i]; return t.L && !t.mute ? { L: t.L, R: t.R, fx: t.fx, fxOn: t.fxOn && !!t.fx, gainDb: t.gainDb } : null; });
  if (!tr[0] && !tr[1]) { msg('Für den Mixdown braucht es mindestens eine Aufnahme (nicht stumm).'); return; }
  busy('Mixdown läuft: Effekte, Balance Gitarre/Gesang, Wärme, Mastering auf −14 LUFS … (bei langen Songs eine Weile)');
  try { const r = await W.call('mix', { tracks: tr }); if (!r.ok) { msg('Der Mixdown ist leer (nur Stille?).'); return; }
    MIX = { L: r.L, R: r.R, lufs: r.lufs, tp: r.tp, wav24: r.wav24, name: safeName(P.name) + ' – Mixdown ' + stamp() }; showMixPanel(); }
  catch (e) { msg('Der Mixdown hat nicht geklappt: ' + e.message + ' (zu wenig Speicher? Song kürzer machen oder Browser neu starten)', 1); } finally { busy(); } }

/* ---------- Speichern mit automatischem Mastering ---------- */
const dbs = v => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace('.', ',');
async function saveMastered(which, fmt, share) {
  if (V.state !== 'stop') await stopAll();
  const ts = which.filter(i => P.t[i].L && !P.t[i].mute); if (!ts.length) { msg('Nichts zu speichern (Spur leer oder stumm).'); return; }
  const kind = ts.some(i => P.t[i].kind === 2) ? 2 : 1;
  busy(kind === 2 ? 'Hörbuch-Master wird erstellt: Lautheit, Spitzen, Rauschen, Raumton … (bei langen Aufnahmen eine Weile)' : 'Wird gemastert: −14 LUFS, −1,0 dBTP …');
  try {
    const tr = [0, 1].map(i => ts.includes(i) ? { L: P.t[i].L, R: P.t[i].R, fx: P.t[i].fx, fxOn: P.t[i].fxOn && !!P.t[i].fx, gainDb: ts.length > 1 ? P.t[i].gainDb : 0 } : null);
    const r = await W.call('master', { tracks: tr, kind, fmt });
    if (!r.ok) { msg('Da war nichts Hörbares zum Mastern.'); return; }
    const base = safeName(P.name) + (ts.length > 1 ? '' : ' – ' + TRK[ts[0]].name) + ' ' + stamp(), I = r.info;
    if (kind === 2) {
      const nm = base + ' (Hörbuch).mp3', nw = base + ' (Hörbuch-Master 44,1 kHz).wav';
      const how = share ? await shareOrDownload(r.mp3, nm) : (download(r.mp3, nm), 'gespeichert (Download-Ordner)');
      if (!share) setTimeout(() => download(new Blob([r.wav], { type: 'audio/wav' }), nw), 600);
      const ok = (v, a, b) => v >= a && v <= b ? '✓' : '⚠';
      await dialog(`<p><b>Als Hörbuch gemastert (ACX/Audible-Vorgaben)</b></p><table class="mt">
        <tr><td>Lautheit</td><td>${dbs(I.lufs)} LUFS</td><td></td></tr>
        <tr><td>RMS</td><td>${dbs(I.rms)} dB</td><td>${ok(I.rms, -23, -18)} verlangt −23 bis −18</td></tr>
        <tr><td>Spitzen</td><td>${dbs(I.tp)} dB</td><td>${ok(I.tp, -99, -3)} höchstens −3</td></tr>
        <tr><td>Grundrauschen</td><td>${dbs(I.noise)} dB</td><td>${ok(I.noise, -200, -60)} unter −60</td></tr>
        <tr><td>Raumton</td><td colspan="2">${I.head.toFixed(2).replace('.', ',')} s vorn · ${I.tail.toFixed(1).replace('.', ',')} s hinten</td></tr>
        <tr><td>Format</td><td colspan="2">MP3 192 kbit/s CBR, 44,1 kHz, ${I.mono ? 'Mono' : 'Stereo'}</td></tr></table>
        <p style="font-size:13.5px">„${nm}“ ${how}.${share ? '' : ' Daneben kommt der WAV-Master (24 Bit, 44,1 kHz) zum Archivieren.'}</p>
        ${I.noise > -60 ? '<p class="warnp">⚠ Das Rauschen im Raum ist für ACX zu laut, auch nach dem sanften Absenken in den Pausen. Tipp: leiserer Raum (Lüfter, Heizung, Kühlschrank aus), näher ans Mikrofon.</p>' : ''}
        <div class="btns"><button class="pill primary" data-o>OK</button></div>`, (d, done) => { d.querySelector('[data-o]').onclick = () => done(true); });
      msg('Hörbuch gespeichert ✓  ' + dbs(I.lufs) + ' LUFS · RMS ' + dbs(I.rms) + ' dB · Spitze ' + dbs(I.tp) + ' dB · Rauschen ' + dbs(I.noise) + ' dB' + (I.noise > -60 ? '  ⚠ Rauschen zu hoch' : ''));
    } else {
      const blob = r.mp3 || new Blob([r.wav], { type: 'audio/wav' }), nm = base + (fmt === 'mp3' ? '.mp3' : fmt === 'wav16' ? ' (16 Bit).wav' : ' (24 Bit).wav');
      const how = share ? await shareOrDownload(blob, nm) : (download(blob, nm), 'gespeichert (Download-Ordner)');
      msg('„' + nm + '“ ' + how + ' ✓  Spotify-fertig: ' + dbs(I.lufs) + ' LUFS · ' + dbs(I.tp) + ' dBTP.');
    }
  } catch (e) { msg('Speichern hat nicht geklappt: ' + e.message + ' (zu wenig Speicher? Browser neu starten)', 1); } finally { busy(); }
}

/* ---------- Spuren trennen: Gesang + Gitarre aus einer Aufnahme (KI, im Browser) ---------- */
let SEPW = null;
async function norm6(tr) { const r = await W.call('peak6', { L: tr.L, R: tr.R }); let g = -6 - r.tp; if (g > 40) g = 40; if (!(r.tp > -100) || Math.abs(g) < 0.05) return tr;
  const k = lin(g), st = tr.R !== tr.L, L = tr.L.slice(), R = st ? tr.R.slice() : L; for (let i = 0; i < L.length; i++) L[i] *= k; if (st) for (let i = 0; i < R.length; i++) R[i] *= k; return { L, R }; }
async function toolSplit(src, auto) {
  src = src == null ? 1 : src;
  if (!hasTrack(src)) { msg('Auf der Spur „' + TRK[src].name + '“ ist noch keine Aufnahme.'); return; }
  if (V.state !== 'stop') await stopAll();
  if (!SEPW) SEPW = new Worker('js/sepworker.js');
  busy('Trenne Gesang und Gitarre … (Start)');
  const tr = P.t[src];
  try {
    const r = await new Promise((ok, no) => { SEPW.onmessage = (e) => { const d = e.data; if (d.err) no(new Error(d.err)); else if (d.done) ok(d); else if (d.txt) busy(d.txt); };
      SEPW.onerror = (e) => no(new Error(e.message || 'Worker-Fehler')); SEPW.postMessage({ L: tr.L, R: tr.R, sr: SR }); });
    let v = r.v, a = r.a;
    if (SET.autoNorm) { v = await norm6(v); a = await norm6(a); }
    undoPush(); setTrack(1, v); setTrack(0, a); P.t[1].kind = P.t[1].kind === 2 ? 2 : 1;
    msg('Getrennt ✓ Gesang liegt auf „Gesang“, die Gitarre auf „Gitarre“ (' + Math.round(r.secs) + ' s gerechnet). „↶ Zurück“ holt die gemeinsame Aufnahme zurück.');
  } catch (e) { msg('Trennen hat nicht geklappt: ' + e.message + (/fetch|Modell/.test(e.message) ? ' – beim ersten Mal ist Internet nötig (Modell laden).' : ''), 1); }
  finally { busy(); }
}
