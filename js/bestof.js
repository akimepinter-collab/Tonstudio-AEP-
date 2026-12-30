/* Best-of: einfach durchsprechen – Versprecher, Neuanfaenge und zu lange Pausen werden gefunden und herausgeschnitten.
 * Vorschlaege erst ansehen/anhoeren, dann „Uebernehmen“ (mit ↶ Zurueck rueckgaengig). */
'use strict';
const BOX = { open: false };
const BO_SENS = [0.11, 0.13, 0.145, 0.16, 0.18, 0.2, 0.225];   /* Empfindlichkeit: vorsichtig ... mutig */
async function openBestOf(t, auto) {
  if (!hasTrack(t)) { msg('Auf dieser Spur ist noch keine Aufnahme.'); return; }
  if (V.state !== 'stop') await stopAll();
  Object.assign(BOX, { open: true, t, sens: SET.boSens == null ? 3 : SET.boSens, maxP: SET.boMaxPause || 1.0, an: null, auto });
  const el = document.createElement('div'); el.id = 'boPanel'; document.body.appendChild(el); BOX.el = el;
  el.innerHTML = `<div class="bobox"><div class="bohead"><h2>✂ Best-of · ${TRK[t].name}</h2><div class="grow"></div><button class="pill" id="boX">Abbrechen</button><button class="pill" id="boOk" style="background:#3fbf6f;color:#06240f">Übernehmen</button></div>
    <p class="bointro">Ich suche Stellen, an denen du neu angefangen oder etwas wiederholt hast, und nehme jeweils die <b>spätere Fassung</b>. Zu lange Pausen werden gekürzt. Häkchen weg = Stelle bleibt, wie sie ist. ▶ zum Anhören.</p>
    <div class="boctl"><span>Empfindlichkeit</span><span class="bomute">vorsichtig</span><input type="range" id="boS" min="0" max="6" step="1"><span class="bomute">mutig</span>
      <span style="margin-left:18px">Längste Pause</span><input type="range" id="boP" min="0.5" max="2.5" step="0.1"><b id="boPv"></b><button class="pill" id="boRe">Neu suchen</button></div>
    <div id="boSum" class="bosum"></div><div id="boList" class="bolist"></div></div>`;
  const $b = id => document.getElementById(id);
  $b('boS').value = BOX.sens; $b('boP').value = BOX.maxP; $b('boPv').textContent = BOX.maxP.toFixed(1).replace('.', ',') + ' s';
  $b('boS').onchange = () => { BOX.sens = +$b('boS').value; SET.boSens = BOX.sens; saveSet(); boRun(); };
  $b('boP').oninput = () => { BOX.maxP = +$b('boP').value; $b('boPv').textContent = BOX.maxP.toFixed(1).replace('.', ',') + ' s'; };
  $b('boP').onchange = () => { SET.boMaxPause = BOX.maxP; saveSet(); boRun(); };
  $b('boRe').onclick = boRun; $b('boX').onclick = boClose; $b('boOk').onclick = boApply;
  BOX.key = e => { if (!BOX.open) return; if (e.key === 'Escape') { e.stopPropagation(); boClose(); } if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); boStopAud(); } };
  window.addEventListener('keydown', BOX.key, true);
  await boRun();
}
async function boRun() {
  const tr = P.t[BOX.t]; const $b = id => document.getElementById(id); $b('boList').innerHTML = '<p class="bomute">Höre die Aufnahme durch …</p>'; $b('boSum').textContent = '';
  busy('Best-of: suche Neuanfänge und Wiederholungen …');
  try { BOX.an = await W.call('boAnalyze', { L: tr.L, R: tr.R, thr: BO_SENS[BOX.sens], maxPause: BOX.maxP }); }
  catch (e) { busy(); msg('Suche hat nicht geklappt: ' + e.message, 1); return; } busy();
  boList();
}
function boTypeName(e) { return e.type === 'pause' ? 'Lange Pause' : e.type === 'part' ? 'Teil wiederholt' : 'Neu angefangen'; }
function boList() {
  const an = BOX.an, $b = id => document.getElementById(id), ev = an.events;
  if (!ev.length) { $b('boList').innerHTML = '<p>Nichts gefunden – keine Wiederholungen und keine zu langen Pausen. (Mit „mutig“ sucht es großzügiger.)</p>'; boSum(); return; }
  $b('boList').innerHTML = ev.map((e, k) => {
    const t0 = fmtTime(e.a / 100), cutS = boCutLen(e);
    let txt;
    if (e.type === 'pause') txt = 'Pause ' + (e.len).toFixed(1).replace('.', ',') + ' s → ' + BOX.maxP.toFixed(1).replace('.', ',') + ' s';
    else if (e.type === 'part') txt = 'Ein Stück (' + cutS + ' s) wurde gleich noch einmal gesagt – das erste Mal fällt weg.';
    else txt = e.keep === 'earlier' ? 'Zwei Fassungen – die <b>frühere</b> bleibt, die spätere (' + ((e.jb - e.ja) / 100).toFixed(1).replace('.', ',') + ' s) fällt weg.' : 'Früherer Versuch (' + cutS + ' s) fällt weg, die spätere Fassung bleibt.';
    const ver = e.type === 'pause' ? '' : `<button class="pill sm" data-p="${k}" data-w="a">▶ früher</button><button class="pill sm" data-p="${k}" data-w="b">▶ später</button>`;
    const sw = (e.type === 'abort' || e.type === 'repeat') ? `<button class="pill sm" data-sw="${k}" title="Welche Fassung bleibt?">${e.keep === 'earlier' ? 'lieber die spätere' : 'lieber die frühere'}</button>` : '';
    return `<div class="borow ${e.on ? '' : 'off'}"><label><input type="checkbox" data-c="${k}" ${e.on ? 'checked' : ''}> <b>${t0}</b> · ${boTypeName(e)}</label><span class="botxt">${txt}</span>
      <span class="bobtn">${ver}<button class="pill sm" data-p="${k}" data-w="r" title="So klingt es nach dem Schnitt">▶ Ergebnis</button>${sw}</span></div>`; }).join('');
  $b('boList').querySelectorAll('[data-c]').forEach(c => c.onchange = () => { ev[+c.dataset.c].on = c.checked; boList(); });
  $b('boList').querySelectorAll('[data-sw]').forEach(b => b.onclick = () => { const e = ev[+b.dataset.sw]; e.keep = e.keep === 'earlier' ? 'later' : 'earlier'; boList(); });
  $b('boList').querySelectorAll('[data-p]').forEach(b => b.onclick = () => boHear(ev[+b.dataset.p], b.dataset.w));
  boSum();
}
function boCutLen(e) { const f = e.type === 'pause' ? Math.max(0, e.b - e.a - Math.round(BOX.maxP * 100)) : e.keep === 'earlier' ? e.jb - e.pe : e.b - e.a; return (f / 100).toFixed(1).replace('.', ','); }
function boSum() { const ev = BOX.an.events, on = ev.filter(e => e.on); let cut = 0; for (const e of on) cut += parseFloat(boCutLen(e).replace(',', '.'));
  const n1 = on.filter(e => e.type === 'abort' || e.type === 'repeat').length, n2 = on.filter(e => e.type === 'part').length, n3 = on.filter(e => e.type === 'pause').length;
  document.getElementById('boSum').innerHTML = on.length ? `<b>${n1}</b> Neuanfänge, <b>${n2}</b> Teil-Wiederholungen, <b>${n3}</b> lange Pausen · die Aufnahme wird <b>${cut.toFixed(1).replace('.', ',')} s</b> kürzer.` : 'Nichts ausgewählt – es bleibt alles, wie es ist.'; }
/* Anhoeren: fruehere/spaetere Fassung oder das Ergebnis an der Stelle */
async function boHear(e, w) {
  if (!(await ensureAudio())) return; const ctx = E.ctx; if (ctx.state !== 'running') await ctx.resume();
  const tr = P.t[BOX.t], H = BOX.an.H; let src = tr, a, b;
  if (w === 'a') { a = e.a * H; b = (e.type === 'pause' ? e.b : e.pe) * H; }
  else if (w === 'b') { a = e.ja * H; b = Math.min(tr.L.length, e.jb * H + SR * 1.5); }
  else { /* Ergebnis: nur diese eine Stelle geschnitten, 2,5 s davor bis 3 s danach */
    const one = Object.assign({}, BOX.an, { events: [Object.assign({}, e, { on: true })] }); const segs = BO.plan(one, { maxPause: BOX.maxP });
    const lo = Math.max(0, e.a * H - 2.5 * SR), hi = Math.min(tr.L.length, (e.keep === 'earlier' ? e.jb : e.b) * H + 3 * SR);
    const part = segs.map(([x, y]) => [Math.max(x, lo), Math.min(y, hi)]).filter(([x, y]) => y > x);
    src = BO.build(tr.L, tr.R, SR, part); if (!src.R) src.R = src.L; a = 0; b = src.L.length; }
  b = Math.min(b, a + 20 * SR); const len = Math.max(0, Math.round(b - a)); if (len < 100) return;
  const buf = ctx.createBuffer(2, len, SR), l = buf.getChannelData(0), r = buf.getChannelData(1), g = lin(tr.gainDb || 0);
  for (let i = 0; i < len; i++) { l[i] = src.L[a + i] * g; r[i] = (src.R || src.L)[a + i] * g; }
  boStopAud(); const s = ctx.createBufferSource(); s.buffer = buf; s.connect(E.master || ctx.destination); s.start(); BOX.aud = s;
}
function boStopAud() { if (BOX.aud) { try { BOX.aud.stop(); } catch (e) { } BOX.aud = null; } }
function boClose() { boStopAud(); window.removeEventListener('keydown', BOX.key, true); if (BOX.el) BOX.el.remove(); BOX.open = false; BOX.an = null; }
async function boApply() {
  const an = BOX.an; if (!an || !an.events.some(e => e.on)) { boClose(); return; }
  const t = BOX.t, tr = P.t[t], segs = BO.plan(an, { maxPause: BOX.maxP }), r = BO.build(tr.L, tr.R, SR, segs);
  const before = tr.L.length / SR, after = r.L.length / SR, n = an.events.filter(e => e.on).length;
  undoPush(); setTrack(t, { L: r.L, R: r.R || r.L }); boClose();
  msg('Best-of übernommen ✓ ' + n + ' Stellen geschnitten, ' + (before - after).toFixed(1).replace('.', ',') + ' s kürzer (jetzt ' + fmtTime(after) + '). „↶ Zurück“ holt die ungeschnittene Aufnahme zurück.');
}
