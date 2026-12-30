/* Best-of: Wiederholungen, abgebrochene Saetze und zu lange Pausen in einer durchgesprochenen Aufnahme finden.
 * Ohne Spracherkennung: die Saetze werden am Klang verglichen (MFCC + DTW). Wird derselbe Anfang kurz darauf
 * noch einmal gesprochen, ist das ein Neuanfang: der fruehere Versuch (oder sein Rest ab der Wiederholung) faellt weg.
 * Laeuft im Rechen-Worker. Zeiten in Samples bei 48 kHz. */
'use strict';
const BO = (function () {
  const FR = 160, WL = 400, NF = 512, SR16 = 16000, NMEL = 26, NC = 12;   /* 10 ms Raster */
  /* ---------- Merkmale ---------- */
  function feats(L, R, sr) {
    const n = L.length, D = Math.round(sr / SR16), m = Math.floor(n / D), x = new Float32Array(m);
    { let a = 0, b = 0; const k = 0.42; for (let i = 0, j = 0; i < n; i++) { const v = R && R !== L ? (L[i] + R[i]) * 0.5 : L[i]; a += (v - a) * k; b += (a - b) * k; if (i % D === 0 && j < m) x[j++] = b; } }
    const nf = Math.max(0, Math.floor((m - WL) / FR) + 1);
    /* Mel-Filter */
    const mel = f => 2595 * Math.log10(1 + f / 700), imel = v => 700 * (Math.pow(10, v / 2595) - 1);
    const lo = mel(100), hi = mel(7600), pts = []; for (let i = 0; i < NMEL + 2; i++) pts.push(Math.floor((NF + 1) * imel(lo + (hi - lo) * i / (NMEL + 1)) / SR16));
    const win = new Float32Array(WL); for (let i = 0; i < WL; i++) win[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (WL - 1));
    const re = new Float32Array(NF), im = new Float32Array(NF), F = new Float32Array(nf * NC), E = new Float32Array(nf), me = new Float32Array(NMEL);
    const rev = new Uint16Array(NF); for (let i = 0; i < NF; i++) { let r = 0; for (let k = 0; k < 9; k++) r |= ((i >> k) & 1) << (8 - k); rev[i] = r; }
    const fft = () => { for (let i = 0; i < NF; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let s = 2; s <= NF; s <<= 1) { const h = s >> 1, a = -2 * Math.PI / s; for (let i = 0; i < NF; i += s) for (let k = 0; k < h; k++) { const c = Math.cos(a * k), sn = Math.sin(a * k), p = i + k, q = p + h, tr = re[q] * c - im[q] * sn, ti = re[q] * sn + im[q] * c; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; } } };
    for (let f = 0; f < nf; f++) {
      const o = f * FR; let e = 0; for (let i = 0; i < NF; i++) { const v = i < WL ? (x[o + i] - (i ? 0.97 * x[o + i - 1] : 0)) * win[i] : 0; re[i] = v; im[i] = 0; if (i < WL) e += x[o + i] * x[o + i]; }
      E[f] = 10 * Math.log10(e / WL + 1e-12); fft();
      for (let b = 0; b < NMEL; b++) { let s = 0; for (let k = pts[b]; k < pts[b + 2]; k++) { const w = k < pts[b + 1] ? (k - pts[b]) / Math.max(1, pts[b + 1] - pts[b]) : (pts[b + 2] - k) / Math.max(1, pts[b + 2] - pts[b + 1]); s += w * (re[k] * re[k] + im[k] * im[k]); } me[b] = Math.log(s + 1e-10); }
      for (let c = 1; c <= NC; c++) { let s = 0; for (let b = 0; b < NMEL; b++) s += me[b] * Math.cos(Math.PI * c * (b + 0.5) / NMEL); F[f * NC + c - 1] = s; }
    }
    return { F, E, nf };
  }
  /* ---------- Sprechstellen (Phrasen) ---------- */
  function phrases(E, nf, minGap) {
    const s = Array.from(E).sort((a, b) => a - b), floor = s[Math.floor(s.length * 0.1)] || -100, peak = s[Math.floor(s.length * 0.98)] || 0;
    const th = Math.max(floor + 10, peak - 38);
    const on = new Uint8Array(nf); for (let f = 0; f < nf; f++) on[f] = E[f] > th ? 1 : 0;
    /* Luecken < 120 ms fuellen, Fetzen < 80 ms weg */
    for (let f = 0; f < nf;) { if (on[f]) { f++; continue; } let g = f; while (g < nf && !on[g]) g++; if (f > 0 && g < nf && g - f < 12) for (let k = f; k < g; k++) on[k] = 1; f = g; }
    const P = []; for (let f = 0; f < nf;) { if (!on[f]) { f++; continue; } let g = f; while (g < nf && on[g]) g++; if (g - f >= 8) P.push([f, g]); f = g; }
    /* Phrasen = Sprechstrecken, getrennt durch Pausen >= minGap */
    const out = []; for (const p of P) { const l = out[out.length - 1]; if (l && p[0] - l[1] < minGap) l[1] = p[1]; else out.push([p[0], p[1]]); }
    return { ph: out, th, floor };
  }
  /* ---------- Vergleich (DTW, Kosinus-Abstand, freier Anfang/Ende im frueheren Stueck) ---------- */
  function norm(F, nf) {   /* Mittelwert/Streuung je Koeffizient ueber die ganze Aufnahme, dann je Rahmen auf Laenge 1 */
    const mu = new Float32Array(NC), sd = new Float32Array(NC);
    for (let f = 0; f < nf; f++) for (let c = 0; c < NC; c++) mu[c] += F[f * NC + c]; for (let c = 0; c < NC; c++) mu[c] /= Math.max(1, nf);
    for (let f = 0; f < nf; f++) for (let c = 0; c < NC; c++) { const d = F[f * NC + c] - mu[c]; sd[c] += d * d; } for (let c = 0; c < NC; c++) sd[c] = Math.sqrt(sd[c] / Math.max(1, nf)) + 1e-6;
    for (let f = 0; f < nf; f++) { let q = 0; for (let c = 0; c < NC; c++) { const v = (F[f * NC + c] - mu[c]) / sd[c]; F[f * NC + c] = v; q += v * v; } q = Math.sqrt(q) + 1e-6; for (let c = 0; c < NC; c++) F[f * NC + c] /= q; }
  }
  function dist(F, a, b) { let s = 0; for (let c = 0; c < NC; c++) s += F[a * NC + c] * F[b * NC + c]; return 1 - s; }
  /* Teilfolgen-DTW: der Anfang von B (Laenge k, fuer alle k <= Kmax) gegen ein beliebiges Stueck von A.
   * A, B: Listen von Rahmen-Nummern (nur Sprache, Pausen herausgenommen). Liefert je k: Kosten, Anfang/Ende in A. */
  function subDTW(F, A, B, Kmax) {
    const n = A.length, INF = 1e9; let prev = new Float32Array(n), prevL = new Float32Array(n), prevS = new Int32Array(n), cur = new Float32Array(n), curL = new Float32Array(n), curS = new Int32Array(n);
    const best = []; let bad = 0;
    for (let k = 0; k < Kmax; k++) {
      const b = B[k];
      for (let a = 0; a < n; a++) {
        const d = dist(F, A[a], b);
        if (k === 0) { cur[a] = d; curL[a] = 1; curS[a] = a; continue; }
        let c = prev[a] + d, l = prevL[a] + 1, s = prevS[a];
        if (a > 0) { const c2 = prev[a - 1] + d; if (c2 / (prevL[a - 1] + 1) < c / l) { c = c2; l = prevL[a - 1] + 1; s = prevS[a - 1]; }
          const c3 = cur[a - 1] + d; if (c3 / (curL[a - 1] + 1) < c / l) { c = c3; l = curL[a - 1] + 1; s = curS[a - 1]; } }
        cur[a] = c; curL[a] = l; curS[a] = s;
      }
      let bc = INF, ba = 0; for (let a = 0; a < n; a++) { const v = cur[a] / curL[a]; if (v < bc) { bc = v; ba = a; } }
      best.push({ cost: bc, aS: curS[ba], aE: ba + 1 });
      if (k > 40) { if (bc > 0.42) bad++; else bad = 0; if (bad > 40) break; }   /* passt schon laenger nicht mehr: aufhoeren */
      [prev, cur] = [cur, prev]; [prevL, curL] = [curL, prevL]; [prevS, curS] = [curS, prevS];
    }
    return best;
  }

  /* ---------- Gesamtanalyse ---------- */
  function analyze(L, R, sr, opt) {
    opt = opt || {}; const thr = opt.thr || 0.16;
    const { F, E, nf } = feats(L, R, sr); norm(F, nf);
    const { ph } = phrases(E, nf, 30);   /* Pausen ab 300 ms trennen */
    const on = new Uint8Array(nf); for (const p of ph) for (let f = p[0]; f < p[1]; f++) on[f] = 1;
    const S = []; for (let f = 0; f < nf; f++) if (on[f]) S.push(f);
    const sIdx = new Int32Array(nf).fill(-1); S.forEach((f, k) => { sIdx[f] = k; });
    const dropped = new Uint8Array(nf), events = [];
    const clipF = new Uint8Array(nf); { const H = sr / 100; for (let f = 0; f < nf; f++) { const a = f * H, b = Math.min(L.length, a + H); for (let i = a; i < b; i += 4) if (Math.abs(L[i]) > 0.985) { clipF[f] = 1; break; } } }
    const quality = (f0, f1) => { let gap = 0, run = 0, clip = 0; for (let f = f0; f < f1; f++) { if (!on[f]) { run++; } else { if (run > 45) gap += run - 45; run = 0; } if (clipF[f]) clip++; } return -gap * 0.01 - clip * 0.05; };
    for (let j = 1; j < ph.length; j++) {
      const sj = sIdx[ph[j][0]]; if (sj < 1 || dropped[ph[j][0]]) continue;
      const A = []; for (let k = sj - 1; k >= 0 && A.length < 1200; k--) { const f = S[k]; if (ph[j][0] - f > 2500) break; if (!dropped[f]) A.push(f); } A.reverse();
      if (A.length < 35) continue;
      const B = []; for (let k = sj; k < S.length && B.length < 1000; k++) if (!dropped[S[k]]) B.push(S[k]);
      const r = subDTW(F, A, B, Math.min(B.length, Math.round(A.length * 1.5)));
      let K = -1; for (let k = 34; k < r.length; k++) if (r[k].cost < thr && A.length - r[k].aE <= 40) K = k;
      if (K < 0) continue;
      const m = r[K], f1 = ph[j][0]; let f0 = A[m.aS];   /* frueherer Versuch: von f0 bis kurz vor j */
      { const pi = ph.findIndex(p => p[0] <= f0 && f0 < p[1]); if (pi >= 0) { if (ph[pi][1] - f0 < 20 && pi + 1 < ph.length) f0 = ph[pi + 1][0]; else if (f0 - ph[pi][0] < 20) f0 = ph[pi][0]; } }   /* an Satzanfang einrasten, Pause davor bleibt */
      if (f0 >= f1) continue;
      const spoken = A.length - m.aS;                /* gesprochene Rahmen im frueheren Versuch */
      const atPhrase = ph.some(p => p[0] === f0);
      const bEnd = B[Math.min(B.length - 1, K)] + 1;
      /* spricht B nach der passenden Strecke ohne Pause weiter, war der fruehere Versuch unvollstaendig (abgebrochen) */
      let cont = 0; for (let f = bEnd; f < Math.min(nf, bEnd + 60) && on[f]; f++) cont++;
      let type = !atPhrase ? 'part' : (cont >= 25 ? 'abort' : 'repeat'), keep = 'later';
      if (type === 'repeat') { const qa = quality(f0, ph[j - 1][1]), qb = quality(ph[j][0], bEnd); if (qa > qb + 0.3) keep = 'earlier'; }   /* meist ist die spaetere Fassung gewollt */
      if (type === 'abort' && spoken < 25) continue;
      events.push({ type, a: f0, b: f1, pe: ph[j - 1][1], ja: ph[j][0], jb: bEnd, keep, cost: m.cost, K, on: true });
      if (keep === 'earlier') { /* die spaetere Fassung faellt weg: von j bis zum Ende der passenden Strecke */ } else for (let f = f0; f < f1; f++) dropped[f] = 1;
    }
    /* zu lange Pausen */
    const maxP = opt.maxPause || 1.0;
    for (let k = 0; k + 1 < ph.length; k++) { const g = (ph[k + 1][0] - ph[k][1]) / 100; if (g > maxP * 1.4 && !dropped[ph[k][1]] && !dropped[ph[k + 1][0] - 1]) events.push({ type: 'pause', a: ph[k][1], b: ph[k + 1][0], len: g, on: true }); }
    events.sort((x, y) => x.a - y.a);
    const H = sr / 100; return { nf, H, ph, events };
  }
  /* Schnittliste aus den (ggf. vom Nutzer geaenderten) Ereignissen: Bereiche in Samples, die bleiben, mit Pausen */
  function plan(an, opt) {
    const { nf, H, events } = an, maxP = (opt && opt.maxPause) || 1.0, keepP = (opt && opt.keepPause) || 0.7;
    const cut = new Uint8Array(nf);
    for (const e of events) { if (!e.on) continue;
      if (e.type === 'pause') { const h = Math.round(maxP * 50); for (let f = e.a + h; f < e.b - h; f++) cut[f] = 1; continue; }   /* Anfang und Ende der Pause bleiben, die Mitte faellt weg */
      const a = e.keep === 'earlier' ? e.pe : e.a, b = e.keep === 'earlier' ? e.jb : e.b;
      for (let f = a; f < b; f++) cut[f] = 1; }
    const segs = []; let f = 0;
    while (f < nf) { if (cut[f]) { f++; continue; } let g = f; while (g < nf && !cut[g]) g++; segs.push([f * H, g * H]); f = g; }
    return segs;
  }
  /* Schnitt ausfuehren: Stuecke aneinanderhaengen, 15-ms-Uebergaenge */
  function build(L, R, sr, segs) {
    const st = R && R !== L, xf = Math.round(sr * 0.015);
    let n = 0; for (const p of segs) n += Math.max(0, p[1] - p[0]);
    const oL = new Float32Array(n), oR = st ? new Float32Array(n) : null; let w = 0;
    for (const [a, b0] of segs) { const b = Math.min(b0, L.length), len = b - a; if (len <= 0) continue; const ov = w ? Math.min(xf, len, w) : 0;
      for (let i = 0; i < ov; i++) { const t = (i + 0.5) / ov, o = w - ov + i; oL[o] = oL[o] * (1 - t) + L[a + i] * t; if (st) oR[o] = oR[o] * (1 - t) + R[a + i] * t; }
      for (let i = ov; i < len; i++) { oL[w - ov + i] = L[a + i]; if (st) oR[w - ov + i] = R[a + i]; }
      w += len - ov; }
    return { L: oL.slice(0, w), R: st ? oR.slice(0, w) : null };
  }
  return { analyze, plan, build, feats, phrases, norm, subDTW };
})();
