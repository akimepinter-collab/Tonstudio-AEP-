/* Tonhoehen-Editor: Analyse (Tonhoehe je 5 ms, Noten = "Blobs") und Umrechnung (PSOLA).
 * Laeuft im Rechen-Worker. Nur fuer einstimmiges Material (Gesang, Sprache, einzelne Gitarrentoene).
 * Zeiten in Samples (48 kHz), Tonhoehen als MIDI-Zahl mit Nachkommastellen (69 = A4 = 440 Hz, 0,01 = 1 Cent). */
'use strict';
const PD = (function () {
  const HOP = 240;                      /* 5 ms */
  const midi = f => 69 + 12 * Math.log2(f / 440);
  /* ---------- Tonhoehe (YIN), grob bei 12 kHz, fein bei 48 kHz ---------- */
  function analyze(L, R, sr) {
    const n = L.length, x = new Float32Array(n);
    if (R && R !== L) for (let i = 0; i < n; i++) x[i] = (L[i] + R[i]) * 0.5; else x.set(L);
    /* 4:1 heruntergerechnet (einfacher Tiefpass, reicht fuer die Grobsuche) */
    const D = 4, m = Math.floor(n / D), y = new Float32Array(m);
    { let a = 0, b = 0, c = 0; const k = 0.35; for (let i = 0; i < n; i++) { a += (x[i] - a) * k; b += (a - b) * k; c += (b - c) * k; if (i % D === 0 && i / D < m) y[i / D] = c; } }
    const srd = sr / D, W = Math.round(0.03 * srd), minLag = Math.floor(srd / 1100), maxLag = Math.ceil(srd / 65);
    const nf = Math.ceil(n / HOP), f0 = new Float32Array(nf), rms = new Float32Array(nf), ap = new Float32Array(nf);
    const d = new Float32Array(maxLag + 2), cm = new Float32Array(maxLag + 2);
    let gmax = 1e-9;
    for (let f = 0; f < nf; f++) { const c = f * HOP; let e = 0, cnt = 0; for (let i = Math.max(0, c - 480); i < Math.min(n, c + 480); i++) { e += x[i] * x[i]; cnt++; } rms[f] = cnt ? Math.sqrt(e / cnt) : 0; if (rms[f] > gmax) gmax = rms[f]; }
    const gate = gmax * Math.pow(10, -45 / 20);
    for (let f = 0; f < nf; f++) {
      f0[f] = 0; ap[f] = 1; if (rms[f] < gate) continue;
      const c = Math.floor(f * HOP / D) - (W >> 1); if (c < 0 || c + W + maxLag >= m) continue;
      for (let t = 1; t <= maxLag; t++) { let s = 0; for (let j = 0; j < W; j++) { const v = y[c + j] - y[c + j + t]; s += v * v; } d[t] = s; }
      let run = 0; cm[0] = 1; for (let t = 1; t <= maxLag; t++) { run += d[t]; cm[t] = run > 0 ? d[t] * t / run : 1; }
      let tau = -1; for (let t = minLag; t < maxLag; t++) if (cm[t] < 0.15) { while (t + 1 < maxLag && cm[t + 1] < cm[t]) t++; tau = t; break; }
      if (tau < 0) { let b = minLag; for (let t = minLag; t < maxLag; t++) if (cm[t] < cm[b]) b = t; if (cm[b] < 0.3) tau = b; else continue; }
      ap[f] = cm[tau];
      /* Feinsuche bei 48 kHz um 4*tau */
      const cc = f * HOP - 2 * W; if (cc < 0) continue; const W2 = W * D, t0 = tau * D;
      let best = t0, bv = 1e30; const dd = [];
      for (let t = t0 - D - 1; t <= t0 + D + 1; t++) { let s = 0; if (cc + W2 + t >= n) { dd.push(1e30); continue; } for (let j = 0; j < W2; j += 2) { const v = x[cc + j] - x[cc + j + t]; s += v * v; } dd.push(s); if (s < bv) { bv = s; best = t; } }
      const k = best - (t0 - D - 1); let fr = best;
      if (k > 0 && k < dd.length - 1) { const a = dd[k - 1], b = dd[k], c2 = dd[k + 1], den = a - 2 * b + c2; if (den > 0) fr = best + 0.5 * (a - c2) / den; }
      f0[f] = sr / fr;
    }
    /* Ausreisser (Oktavsprung fuer 1-2 Rahmen) glaetten: Median ueber 5 */
    const mi = new Float32Array(nf);
    for (let f = 0; f < nf; f++) mi[f] = f0[f] > 0 ? midi(f0[f]) : NaN;
    const out = new Float32Array(nf);
    for (let f = 0; f < nf; f++) { if (isNaN(mi[f])) { out[f] = NaN; continue; } const w = []; for (let k = -2; k <= 2; k++) { const v = mi[f + k]; if (v === v && v !== undefined) w.push(v); } w.sort((a, b) => a - b); const md = w[w.length >> 1]; out[f] = Math.abs(mi[f] - md) > 0.8 ? md : mi[f]; }
    /* kurze stimmhafte Fetzen (< 30 ms) weg */
    for (let f = 0; f < nf;) { if (isNaN(out[f])) { f++; continue; } let g = f; while (g < nf && !isNaN(out[g])) g++; if (g - f < 6) for (let k = f; k < g; k++) out[k] = NaN; f = g; }
    return { hop: HOP, pitch: out, rms, notes: segment(out, rms, gmax) };
  }
  /* ---------- Noten finden: stimmhafte Strecken, geteilt bei Tonsprung oder neuem Anschlag ---------- */
  function segment(p, rms, gmax) {
    const nf = p.length, notes = [];
    const med = (a, b) => { const w = []; for (let k = a; k < b; k++) if (p[k] === p[k]) w.push(p[k]); if (!w.length) return NaN; w.sort((x, y) => x - y); return w[w.length >> 1]; };
    for (let f = 0; f < nf;) {
      if (isNaN(p[f])) { f++; continue; } let g = f; while (g < nf && !isNaN(p[g])) g++;
      /* innerhalb der Strecke teilen, wo sich der gleitende Median um > 0,7 Halbtoene dauerhaft aendert */
      let a = f;
      for (let k = f + 8; k < g - 8; k++) {
        const m1 = med(Math.max(a, k - 8), k), m2 = med(k, Math.min(g, k + 8));
        const onset = rms[k] > 2.2 * rms[k - 4] && rms[k] > gmax * 0.05;
        if ((Math.abs(m2 - m1) > 0.7 || onset) && k - a >= 10 && g - k >= 10) {
          /* genaue Grenze: groesster Sprung in der Naehe */
          let bk = k, bj = 0; for (let j = k - 4; j <= k + 4; j++) { const v = Math.abs(p[j] - p[j - 1]); if (v > bj) { bj = v; bk = j; } }
          if (onset && Math.abs(m2 - m1) <= 0.7) bk = k;
          notes.push(mkNote(p, rms, a, bk)); a = bk; k = bk + 8;
        }
      }
      notes.push(mkNote(p, rms, a, g)); f = g;
    }
    return notes;
  }
  function mkNote(p, rms, a, b) {
    /* Mitte der Note: energiegewichteter Mittelwert ohne die ersten/letzten 15 % (Ein-/Ausschwingen) */
    const q = Math.floor((b - a) * 0.15); let s = 0, w = 0;
    for (let k = a + q; k < b - q; k++) if (p[k] === p[k]) { const ww = rms[k]; s += p[k] * ww; w += ww; }
    if (!w) for (let k = a; k < b; k++) if (p[k] === p[k]) { s += p[k]; w += 1; }
    return { a, b, c: s / w };
  }

  /* ---------- Umrechnen (TD-PSOLA) ----------
   * notes: [{a,b (Rahmen, original), s2,e2 (Samples, neu), sh (Halbtoene Verschiebung der Mitte)}], drift: 0..1
   * Ergebnis: neue Kanaele. Unveraenderte Stellen bleiben bit-genau das Original. */
  function render(L, R, sr, an, notes, drift) {
    const n = L.length, H = an.hop, p = an.pitch, nf = p.length, st = R && R !== L;
    /* Rahmen -> Verschiebung in Halbtoenen (Mitte + Drift-Glaettung), 0 ausserhalb der Noten */
    const shF = new Float32Array(nf), inNote = new Int32Array(nf).fill(-1);
    notes.forEach((nt, i) => { for (let k = nt.a; k < nt.b; k++) inNote[k] = i; });
    if (drift > 0) {   /* langsame Abweichung von der Notenmitte (ohne Vibrato) */
      notes.forEach(nt => { const len = nt.b - nt.a, sl = new Float32Array(len); let v = 0, init = false;
        for (let k = 0; k < len; k++) { const pv = p[nt.a + k]; const dv = pv === pv ? pv - nt.c : 0; if (!init) { v = dv; init = true; } v += (dv - v) * 0.06; sl[k] = v; }
        for (let k = len - 1, w = sl[len - 1]; k >= 0; k--) { w += (sl[k] - w) * 0.06; sl[k] = (sl[k] + w) * 0.5; }
        for (let k = 0; k < len; k++) shF[nt.a + k] = -Math.max(-1.5, Math.min(1.5, sl[k])) * drift; });   /* nur leichte Schwankungen glaetten, keine Gleiter */
    }
    notes.forEach(nt => { for (let k = nt.a; k < nt.b; k++) shF[k] += nt.sh; });
    /* weiche Uebergaenge 15 ms */
    { const r = 3, t = shF.slice(); for (let k = 0; k < nf; k++) { let s = 0, c = 0; for (let j = -r; j <= r; j++) { const q = k + j; if (q >= 0 && q < nf) { s += t[q]; c++; } } shF[k] = s / c; } }
    /* Zeit-Abbildung: Ankerpunkte (orig -> neu) an Notengrenzen */
    const anc = [[0, 0]]; const sorted = notes.slice().sort((x, y) => x.a - y.a);
    for (const nt of sorted) { const a = nt.a * H, b = Math.min(n, nt.b * H); const la = anc[anc.length - 1];
      if (a > la[0] && nt.s2 >= la[1]) anc.push([a, nt.s2]); else if (a <= la[0]) { la[1] = Math.max(la[1], nt.s2); }
      if (b > anc[anc.length - 1][0]) anc.push([b, Math.max(anc[anc.length - 1][1] + 1, nt.e2)]); }
    const lastA = anc[anc.length - 1]; const n2 = Math.max(1, Math.round(lastA[1] + (n - lastA[0])));
    anc.push([n, n2]);
    const o2i = t => { let lo = 0, hi = anc.length - 1; while (hi - lo > 1) { const md = (lo + hi) >> 1; if (anc[md][1] <= t) lo = md; else hi = md; }
      const A = anc[lo], B = anc[hi]; return B[1] > A[1] ? A[0] + (t - A[1]) * (B[0] - A[0]) / (B[1] - A[1]) : A[0]; };
    /* Analyse-Marken: je Periode eine, an der Spitze des tiefpassgefilterten Signals; stimmlos alle 5 ms */
    const mono = new Float32Array(n); for (let i = 0; i < n; i++) mono[i] = st ? (L[i] + R[i]) * 0.5 : L[i];
    const lp = new Float32Array(n); { let a = 0, b = 0; for (let i = 0; i < n; i++) { a += (mono[i] - a) * 0.12; b += (a - b) * 0.12; lp[i] = b; } }
    const mk = [], per = [];
    let t = 0;
    while (t < n) {
      const f = Math.min(nf - 1, Math.floor(t / H)), pv = p[f];
      if (pv === pv) { const P = sr / (440 * Math.pow(2, (pv - 69) / 12));
        /* naechste Marke: eine Periode weiter, an der hoechsten Stelle (+/- 25 %) */
        let lo = Math.floor(t + P * 0.75), hi = Math.ceil(t + P * 1.25); if (!mk.length || per[per.length - 1] === 0) { lo = Math.floor(t); hi = Math.ceil(t + P); }
        let b = lo, bv = -1e9; for (let i = lo; i <= hi && i < n; i++) if (lp[i] > bv) { bv = lp[i]; b = i; }
        mk.push(b); per.push(P); t = b + 1; if (b <= (mk.length > 1 ? mk[mk.length - 2] : -1)) t = b + P * 0.5;
      } else { mk.push(Math.floor(t)); per.push(0); t += H; }
    }
    /* doppelte/zu enge Marken weg */
    const M = [], PP = []; for (let i = 0; i < mk.length; i++) { if (M.length && mk[i] - M[M.length - 1] < 20) continue; M.push(mk[i]); PP.push(per[i]); }
    const near = ti => { let lo = 0, hi = M.length - 1; while (hi - lo > 1) { const md = (lo + hi) >> 1; if (M[md] <= ti) lo = md; else hi = md; } return Math.abs(M[lo] - ti) <= Math.abs(M[hi] - ti) ? lo : hi; };
    /* Synthese: Koerner (Hann, 2 Perioden) an den neuen Stellen ueberlagern, durch Fenstersumme teilen */
    const oL = new Float32Array(n2), oR = st ? new Float32Array(n2) : null, ws = new Float32Array(n2);
    let to = 0;
    while (to < n2) {
      const ti = o2i(to), j = near(ti), P0 = PP[j], f = Math.min(nf - 1, Math.max(0, Math.floor(ti / H)));
      const voiced = P0 > 0, hl = voiced ? Math.round(P0) : H, c = M[j], r = voiced ? Math.pow(2, shF[f] / 12) : 1;
      const tc = Math.round(to);
      for (let k = -hl; k < hl; k++) { const si = c + k, di = tc + k; if (si < 0 || si >= n || di < 0 || di >= n2) continue;
        const w = 0.5 + 0.5 * Math.cos(Math.PI * k / hl); oL[di] += L[si] * w; if (st) oR[di] += R[si] * w; ws[di] += w; }
      to += voiced ? P0 / r : H;
    }
    for (let i = 0; i < n2; i++) { const w = ws[i]; if (w > 1e-3) { oL[i] /= w; if (st) oR[i] /= w; } }
    /* Wo nichts veraendert ist (keine Verschiebung, Zeit 1:1): exakt das Original, mit 10-ms-Uebergaengen */
    const mask = new Float32Array(n2);
    for (let i = 0; i < n2; i += 1) { const ti = o2i(i); const f = Math.min(nf - 1, Math.floor(ti / H)); mask[i] = (Math.abs(ti - i) > 0.5 || Math.abs(shF[f]) > 0.003) ? 1 : 0; }
    { const r = 480, m2 = new Float32Array(n2);
      let last = -1e9; for (let i = 0; i < n2; i++) { if (mask[i]) last = i; m2[i] = i - last < r ? 1 : 0; }
      last = 1e9; for (let i = n2 - 1; i >= 0; i--) { if (mask[i]) last = i; if (last - i < r) m2[i] = 1; }
      let s = 0; for (let i = 0; i < n2; i++) { s += m2[i]; if (i >= r) s -= m2[i - r]; const k = s / r; if (k >= 1) continue;
        const si = Math.round(o2i(i)); const ol = si < n ? L[si] : 0, orr = st && si < n ? R[si] : ol; oL[i] = oL[i] * k + ol * (1 - k); if (st) oR[i] = oR[i] * k + orr * (1 - k); } }
    return { L: oL, R: st ? oR : oL };
  }
  return { analyze, render, HOP };
})();
