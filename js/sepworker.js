/* Spuren trennen: Gesang und Begleitung (Gitarre) aus EINER Aufnahme.
 * KI-Modell: Spleeter 2stems von Deezer (MIT-Lizenz), nach ONNX umgewandelt, laeuft mit ONNX Runtime Web (MIT) im Browser.
 * Ablauf: 44,1 kHz -> STFT (4096/1024, Hann) -> Betrag 0-11 kHz -> Modell -> Wiener-Masken -> auf das komplexe Spektrum -> ISTFT -> 48 kHz. */
'use strict';
importScripts('../ort/ort.wasm.min.js', 'master.js');
ort.env.wasm.wasmPaths = new URL('../ort/', self.location).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
let sess = null;
const N = 4096, HOP = 1024, F = 1024, CH = 512, NB = N / 2 + 1;
const WIN = new Float32Array(N); for (let i = 0; i < N; i++) WIN[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
/* FFT (radix 2, komplex, in place) */
const REV = new Uint16Array(N); { const b = Math.log2(N); for (let i = 0; i < N; i++) { let r = 0; for (let k = 0; k < b; k++) r |= ((i >> k) & 1) << (b - 1 - k); REV[i] = r; } }
const COS = new Float32Array(N / 2), SIN = new Float32Array(N / 2); for (let i = 0; i < N / 2; i++) { COS[i] = Math.cos(2 * Math.PI * i / N); SIN[i] = Math.sin(2 * Math.PI * i / N); }
function fft(re, im, inv) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let s = 2; s <= N; s <<= 1) { const h = s >> 1, st = N / s;
    for (let i = 0; i < N; i += s) for (let k = 0; k < h; k++) { const c = COS[k * st], sn = inv ? SIN[k * st] : -SIN[k * st], a = i + k, b = a + h;
      const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
}
async function load(post) {
  if (sess) return;
  post({ prog: 0, txt: 'KI-Modell wird geladen (einmalig ca. 50 MB, danach offline) …' });
  const r = await fetch('../models/spleeter2.onnx'); if (!r.ok) throw new Error('Modell nicht erreichbar (' + r.status + ')');
  const buf = await r.arrayBuffer();
  sess = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}
onmessage = async (e) => {
  const post = (m, tr) => postMessage(m, tr || []);
  try {
    const { L, R, sr } = e.data; await load(post);
    const st = R && R !== L;
    /* 1) 44,1 kHz, stereo verschachtelt (fuer MS.resample) */
    const n0 = L.length, xi = new Float32Array(n0 * 2); for (let i = 0; i < n0; i++) { xi[i * 2] = L[i]; xi[i * 2 + 1] = st ? R[i] : L[i]; }
    const x44 = MS.resample(xi, sr, 44100), n = x44.length / 2;
    /* vorne N Nullen (wie Spleeter), hinten auffuellen */
    const T = Math.ceil((n + N) / HOP) + 1, len = (T - 1) * HOP + N, chans = [new Float32Array(len), new Float32Array(len)];
    for (let i = 0; i < n; i++) { chans[0][N + i] = x44[i * 2]; chans[1][N + i] = x44[i * 2 + 1]; }
    const outV = [new Float32Array(len), new Float32Array(len)], outA = [new Float32Array(len), new Float32Array(len)], wsum = new Float32Array(len);
    const nChunks = Math.ceil(T / CH);
    const re = new Float32Array(N), im = new Float32Array(N);
    const t0 = Date.now();
    for (let c = 0; c < nChunks; c++) {
      const f0 = c * CH, cnt = Math.min(CH, T - f0);
      /* STFT dieses Abschnitts */
      const SR_ = [new Float32Array(CH * NB), new Float32Array(CH * NB)], SI_ = [new Float32Array(CH * NB), new Float32Array(CH * NB)];
      const mag = new Float32Array(2 * CH * F);
      for (let ch = 0; ch < 2; ch++) for (let f = 0; f < cnt; f++) {
        const off = (f0 + f) * HOP, x = chans[ch];
        for (let i = 0; i < N; i++) { re[i] = x[off + i] * WIN[i]; im[i] = 0; }
        fft(re, im, false);
        const b = f * NB; for (let k = 0; k < NB; k++) { SR_[ch][b + k] = re[k]; SI_[ch][b + k] = im[k]; }
        const mb = ch * CH * F + f * F; for (let k = 0; k < F; k++) mag[mb + k] = Math.hypot(re[k], im[k]);
      }
      /* Modell */
      const res = await sess.run({ mag: new ort.Tensor('float32', mag, [1, 2, CH, F]) });
      const V = res.vocals.data, A = res.accompaniment.data;
      /* Masken (Spleeter: Quadrat-Verhaeltnis), oberhalb 11 kHz: Mittel aus 8-11 kHz; anwenden, ISTFT, Ueberlagern */
      for (let ch = 0; ch < 2; ch++) for (let f = 0; f < cnt; f++) {
        const mb = ch * CH * F + f * F; let hi = 0;
        const m = new Float32Array(NB);
        for (let k = 0; k < F; k++) { const v = V[mb + k], a = A[mb + k], d = v * v + a * a + 1e-10; m[k] = (v * v + 5e-11) / d; if (k >= 768) hi += m[k]; }
        hi /= (F - 768); for (let k = F; k < NB; k++) m[k] = hi;
        const b = f * NB, off = (f0 + f) * HOP;
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 0; k < NB; k++) { const g = pass ? 1 - m[k] : m[k]; re[k] = SR_[ch][b + k] * g; im[k] = SI_[ch][b + k] * g; }
          for (let k = 1; k < N / 2; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
          fft(re, im, true);
          const o = pass ? outA[ch] : outV[ch]; for (let i = 0; i < N; i++) o[off + i] += re[i] / N * WIN[i];
        }
        if (ch === 0) for (let i = 0; i < N; i++) wsum[off + i] += WIN[i] * WIN[i];
      }
      const el = (Date.now() - t0) / 1000, left = el / (c + 1) * (nChunks - c - 1);
      post({ prog: (c + 1) / nChunks, txt: 'Trenne Gesang und Gitarre … ' + Math.round((c + 1) / nChunks * 100) + ' %' + (c > 0 ? ' (noch ca. ' + Math.max(1, Math.round(left)) + ' s)' : '') });
    }
    /* normieren, Nullen vorne weg, zurueck auf 48 kHz */
    const back = (o) => { const y = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const w = Math.max(wsum[N + i], 1e-6); y[i * 2] = o[0][N + i] / w; y[i * 2 + 1] = o[1][N + i] / w; }
      const z = MS.resample(y, 44100, sr), m = z.length / 2, l = new Float32Array(n0), r = st ? new Float32Array(n0) : l;
      for (let i = 0; i < n0; i++) { const s = i < m ? i : m - 1; if (st) { l[i] = z[s * 2]; r[i] = z[s * 2 + 1]; } else l[i] = (z[s * 2] + z[s * 2 + 1]) * 0.5; }
      return { L: l, R: r }; };
    const v = back(outV), a = back(outA);
    const tr = [v.L.buffer, a.L.buffer]; if (st) tr.push(v.R.buffer, a.R.buffer);
    post({ done: 1, v, a, secs: (Date.now() - t0) / 1000, threads: ort.env.wasm.numThreads }, tr);
  } catch (err) { post({ err: String(err && err.message || err) }); }
};
