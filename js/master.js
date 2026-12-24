/* Automatisches Mastering beim Speichern (laeuft im Rechen-Worker).
 *   Gesang / Musik : -14 LUFS integriert, Spitzen hoechstens -1,0 dBTP (Spotify-Niveau), 48 kHz
 *   Hoerbuch (ACX) : RMS zwischen -23 und -18 dB (Ziel um -20 LUFS), Spitzen hoechstens -3 dB, Grundrauschen unter -60 dB,
 *                    0,5-1 s Raumton am Anfang, 1-5 s am Ende, 44,1 kHz, MP3 192 kbit/s CBR.
 * Lautheit (LUFS) und True Peak rechnet der C-Kern (WebAssembly), alles andere hier.
 * Audio: verschachtelt (L,R,L,R …) in einem Float32Array. */
'use strict';
const MS = (function () {
  const dbp = p => p > 1e-20 ? 10 * Math.log10(p) : -200;
  function lufs(C, x, sr) { const n = x.length / 2; const p = C.alloc(x.length * 4 + 16); C.f32(p, x.length).set(x); const v = sr === 48000 ? C.ex.wc_lufs(p, n) : lufsAny(C, x, sr, p); C.free(p); return v; }
  function lufsAny(C, x, sr, p) { /* der Kern misst bei 48 kHz – fuer 44,1 kHz kurz hochrechnen */ const y = resample(x, sr, 48000); C.free(p); const q = C.alloc(y.length * 4 + 16); C.f32(q, y.length).set(y); const v = C.ex.wc_lufs(q, y.length / 2); C.free(q); return v; }
  function tp(C, x) { const p = C.alloc(x.length * 4 + 16); C.f32(p, x.length).set(x); const v = C.ex.wc_true_peak(p, x.length / 2); C.free(p); return v; }
  function rmsDb(x) { let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i]; return x.length ? dbp(e / x.length) : -200; }
  function peakDb(x) { let p = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; } return p > 1e-10 ? 20 * Math.log10(p) : -200; }
  function win(x, w) { const n = x.length / 2, k = Math.max(1, Math.floor(n / w)), e = new Float64Array(k);
    for (let j = 0; j < k; j++) { let s = 0; const a = j * w, b = Math.min(n, a + w); for (let i = a; i < b; i++) s += x[i * 2] * x[i * 2] + x[i * 2 + 1] * x[i * 2 + 1]; e[j] = b > a ? s / (2 * (b - a)) : 0; } return e; }
  function noiseDb(x, sr) { const e = Array.from(win(x, Math.round(sr / 20))).filter(v => v > 1e-13); if (!e.length) return -200; e.sort((a, b) => a - b); return dbp(e[Math.floor(e.length / 10)]); }
  function scale(x, g) { for (let i = 0; i < x.length; i++) x[i] *= g; }
  function hp(x, sr, f) {   /* 2. Ordnung, Butterworth */
    const w = 2 * Math.PI * f / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * 0.7071), a0 = 1 + al;
    const b0 = (1 + cs) / 2 / a0, b1 = -(1 + cs) / a0, b2 = b0, a1 = -2 * cs / a0, a2 = (1 - al) / a0;
    for (let c = 0; c < 2; c++) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = c; i < x.length; i += 2) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; } } }
  /* sanfter Kompressor (Ausgleich laut/leise): weiches Knie, Verhaeltnis ratio, Schwelle thr dB */
  function comp(x, sr, thr, ratio, atkMs, relMs, knee) {
    const aA = 1 - Math.exp(-1 / (atkMs * 1e-3 * sr)), aR = 1 - Math.exp(-1 / (relMs * 1e-3 * sr)); let env = 0;
    for (let i = 0; i < x.length; i += 2) { const p = (x[i] * x[i] + x[i + 1] * x[i + 1]) * 0.5; env += (p - env) * (p > env ? aA : aR);
      const l = dbp(env), o = l - thr; let gr = 0;
      if (o > knee / 2) gr = o * (1 - 1 / ratio); else if (o > -knee / 2) { const z = o + knee / 2; gr = (1 - 1 / ratio) * z * z / (2 * knee); }
      if (gr > 0.001) { const g = Math.pow(10, -gr / 20); x[i] *= g; x[i + 1] *= g; } } }
  /* Limiter mit Vorausschau (2 ms): nie ueber ceil (linear), weich, kein Knacksen */
  function limit(x, sr, ceil) {
    const n = x.length / 2, la = Math.max(8, Math.round(sr * 0.002)), aR = 1 - Math.exp(-1 / (0.06 * sr));
    const req = new Float32Array(n); for (let i = 0; i < n; i++) { const a = Math.max(Math.abs(x[i * 2]), Math.abs(x[i * 2 + 1])); req[i] = a > ceil ? ceil / a : 1; }
    const mn = new Float32Array(n); const dq = new Int32Array(n); let h = 0, t = 0;   /* gleitendes Minimum ueber [i, i+la] */
    for (let j = 0; j < n + la; j++) { if (j < n) { while (t > h && req[dq[t - 1]] >= req[j]) t--; dq[t++] = j; } const i = j - la; if (i < 0) continue; while (dq[h] < i) h++; mn[i] = req[dq[h]]; }
    let g = 1; for (let i = 0; i < n; i++) { const m = mn[i]; g = m < g ? m : g + (m - g) * aR; mn[i] = g; }   /* schnell runter, langsam (60 ms) wieder hoch */
    let s = 0;   /* Mittel ueber die letzten la Werte: jeder davon ist <= dem hier noetigen Wert, also nie zu laut - und ohne Knick */
    for (let i = 0; i < n; i++) { s += mn[i]; if (i >= la) s -= mn[i - la]; const gg = s / Math.min(i + 1, la); x[i * 2] *= gg; x[i * 2 + 1] *= gg; }
  }
  /* Lautheit auf target LUFS, True Peak hoechstens tpMax dBTP. Liefert neues Array. */
  function master(C, src, sr, target, tpMax) {
    let g = target - lufs(C, src, sr); let y = null, L = 0, ceil = tpMax - 0.3;
    for (let it = 0; it < 6; it++) {
      y = src.slice(); scale(y, Math.pow(10, g / 20)); limit(y, sr, Math.pow(10, ceil / 20));
      const T = tp(C, y); if (T > tpMax) { ceil -= (T - tpMax) + 0.05; continue; }
      L = lufs(C, y, sr); if (Math.abs(L - target) < 0.1 || L < -69) break; g += target - L; if (g > 40) { g = 40; }
    }
    return { y, lufs: L };
  }
  /* sanfter Abwaerts-Expander: nur in den Pausen leiser, 5 ms Vorausschau */
  function expand(x, sr, thr, range) {
    if (range <= 0.1) return; const n = x.length / 2, la = Math.round(sr / 200), aE = 1 - Math.exp(-1 / (0.008 * sr)),
      aO = 1 - Math.exp(-1 / (0.002 * sr)), aC = 1 - Math.exp(-1 / (0.06 * sr)), hold = Math.round(sr / 16);
    let env = 0, gr = 0, hc = 0; const g = new Float32Array(n);
    for (let i = 0; i < n; i++) { const j = Math.min(n - 1, i + la); env += ((x[j * 2] * x[j * 2] + x[j * 2 + 1] * x[j * 2 + 1]) * 0.5 - env) * aE;
      const l = dbp(env); let want = l < thr ? (thr - l) * 3 : 0; if (want > range) want = range;
      if (want < gr) { gr += (want - gr) * aO; hc = hold; } else if (hc > 0) hc--; else gr += (want - gr) * aC;
      g[i] = Math.pow(10, -gr / 20); }
    for (let i = 0; i < n; i++) { x[i * 2] *= g[i]; x[i * 2 + 1] *= g[i]; } }
  function bounds(x, sr, nz) { const w = Math.round(sr / 100), e = win(x, w); let th = Math.min(-35, Math.max(-55, nz + 15)); const tpw = Math.pow(10, th / 10); let f = -1, l = -1;
    for (let j = 0; j < e.length; j++) if (e[j] > tpw) { if (f < 0) f = j; l = j; } const n = x.length / 2; if (f < 0) return [0, n]; return [f * w, Math.min(n, (l + 1) * w)]; }
  function quietest(x, a, b, len) { let best = a, be = 1e30; const st = Math.max(1, len >> 2);
    for (let p = a; p + len <= b; p += st) { let s = 0; for (let i = p; i < p + len; i++) s += x[i * 2] * x[i * 2] + x[i * 2 + 1] * x[i * 2 + 1]; if (s > 1e-12 * len && s < be) { be = s; best = p; } } return best; }
  function fillRoom(dst, off, cnt, room, k) { const len = room.length / 2, xf = Math.max(1, Math.floor(len / 6)), per = len - xf;
    for (let i = 0; i < cnt; i++) { const c = Math.floor(i / per), p = i - c * per;
      for (let ch = 0; ch < 2; ch++) { let v = room[p * 2 + ch]; if (p < xf && c > 0) { const t = p / xf; v = v * Math.sin(t * Math.PI / 2) + room[(per + p) * 2 + ch] * Math.cos(t * Math.PI / 2); } dst[(off + i) * 2 + ch] = v * k; } } }
  /* Abtastrate umrechnen (gefensterter Sinc, 48 Stuetzstellen) */
  function resample(x, from, to) {
    if (from === to) return x.slice(); const n = x.length / 2, m = Math.floor(n * to / from), r = from / to, HW = 24, fc = Math.min(1, to / from) * 0.95;
    const PH = 512, tab = new Float32Array((PH + 1) * 2 * HW);
    for (let ph = 0; ph <= PH; ph++) { const fr = ph / PH; let sum = 0; for (let k = -HW + 1; k <= HW; k++) { const d = k - fr; const s = d === 0 ? fc : Math.sin(Math.PI * fc * d) / (Math.PI * d);
        const w = 0.42 + 0.5 * Math.cos(Math.PI * d / HW) + 0.08 * Math.cos(2 * Math.PI * d / HW); const v = s * w; tab[ph * 2 * HW + (k + HW - 1)] = v; sum += v; }
      for (let k = 0; k < 2 * HW; k++) tab[ph * 2 * HW + k] /= sum; }
    const y = new Float32Array(m * 2);
    for (let j = 0; j < m; j++) { const t = j * r, i0 = Math.floor(t), ph = Math.round((t - i0) * PH), base = ph * 2 * HW; let a = 0, b = 0;
      for (let k = -HW + 1; k <= HW; k++) { const i = i0 + k; if (i < 0 || i >= n) continue; const c = tab[base + k + HW - 1]; a += x[i * 2] * c; b += x[i * 2 + 1] * c; }
      y[j * 2] = a; y[j * 2 + 1] = b; }
    return y;
  }
  function music(C, x, sr) { const r = master(C, x, sr, -14, -1.0); const y = r.y; return { y, sr, info: { lufs: lufs(C, y, sr), tp: tp(C, y), peak: peakDb(y), rms: rmsDb(y), noise: noiseDb(y, sr) } }; }
  function audiobook(C, x, sr) {
    const n = x.length / 2; if (n < sr / 10) return null;
    let dif = 0, sum = 0; for (let i = 0; i < n; i++) { const d = x[i * 2] - x[i * 2 + 1]; dif += d * d; sum += x[i * 2] * x[i * 2]; } const mono = dif < sum * 1e-6;
    hp(x, sr, 70);
    const L0 = lufs(C, x, sr); if (L0 < -69) return null;
    comp(x, sr, L0 + 3, 2.0, 10, 180, 8);
    const L1 = lufs(C, x, sr), d = rmsDb(x) - L1;   /* RMS liegt bei Sprache mit Pausen meist 1-4 dB unter LUFS */
    let tgt = -20; if (tgt + d < -22.3) tgt = -22.0 - d; if (tgt + d > -18.7) tgt = -19.0 - d; tgt = Math.max(-23, Math.min(-16, tgt));
    let y = master(C, x, sr, tgt, -3.5).y;
    { const r = rmsDb(y); if (r < -22.6 || r > -18.4) y = master(C, x, sr, Math.min(-15, tgt + (-21 - r)), -3.5).y; }
    let nz = noiseDb(y, sr); const lev = nz; let gate = 0;
    if (nz > -63) { const Lm = lufs(C, y, sr); let thr = nz + 8; if (thr > Lm - 16) thr = Lm - 16; gate = Math.min(24, nz + 66); expand(y, sr, thr, gate); }
    nz = noiseDb(y, sr);
    /* Raumton: 0,75 s vorn, 2 s hinten (nur wenn ausserhalb 0,5-1 s bzw. 1-5 s) */
    const [a, b] = bounds(y, sr, nz); const hs = a / sr, ts = (n - b) / sr;
    const head = (hs < 0.5 || hs > 1.0) ? Math.round(0.75 * sr) : a, tail = (ts < 1.0 || ts > 5.0) ? Math.round(2 * sr) : n - b;
    const kA = Math.max(0, a - head), kB = Math.min(n, b + tail), padH = head - (a - kA), padT = tail - (kB - b), rl = Math.round(0.3 * sr);
    let room = null, rk = 1;
    if ((padH > 0 || padT > 0) && b - a > rl) { const q = quietest(y, kA, kB, rl); room = y.subarray(q * 2, (q + rl) * 2); const rr = rmsDb(room); if (rr > -64) rk = Math.pow(10, (-64 - rr) / 20); }
    const m = Math.max(0, padH) + (kB - kA) + Math.max(0, padT), o = new Float32Array(m * 2); let w = 0;
    if (padH > 0) { if (room) fillRoom(o, 0, padH, room, rk); w = padH; }
    o.set(y.subarray(kA * 2, kB * 2), w * 2); const j0 = w; w += kB - kA;
    if (padT > 0 && room) fillRoom(o, w, padT, room, rk);
    const xf = Math.round(sr / 50);
    if (padH > 0) for (let i = 0; i < xf && j0 + i < m; i++) { const t = i / xf; o[(j0 + i) * 2] *= t; o[(j0 + i) * 2 + 1] *= t; }
    if (padT > 0) for (let i = 0; i < xf && w - 1 - i >= j0; i++) { const t = i / xf; o[(w - 1 - i) * 2] *= t; o[(w - 1 - i) * 2 + 1] *= t; }
    { const f = Math.round(sr / 200); for (let i = 0; i < f && i < m; i++) { const t = i / f; o[i * 2] *= t; o[i * 2 + 1] *= t; o[(m - 1 - i) * 2] *= t; o[(m - 1 - i) * 2 + 1] *= t; } }
    const headS = (a - kA + Math.max(0, padH)) / sr, tailS = ((kB - b) + Math.max(0, padT)) / sr;
    const r2 = resample(o, sr, 44100);
    if (mono) for (let i = 0; i < r2.length; i += 2) { const v = (r2[i] + r2[i + 1]) * 0.5; r2[i] = r2[i + 1] = v; }
    { const T = tp(C, r2); if (T > -3.3) scale(r2, Math.pow(10, (-3.3 - T) / 20)); }
    return { y: r2, sr: 44100, mono, info: { lufs: lufs(C, r2, 44100), rms: rmsDb(r2), peak: peakDb(r2), tp: tp(C, r2), noise: noiseDb(r2, 44100), head: headS, tail: tailS, mono, noiseIn: lev, gate } };
  }
  return { music, audiobook, master, limit, resample, lufs, tp, rmsDb, noiseDb, peakDb };
})();
