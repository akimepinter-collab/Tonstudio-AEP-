/* Rechen-Worker: alles Schwere (Effekte einmessen, Mixdown, Quantisieren, Klick entfernen, Gitarre reparieren,
 * Gesang stimmen, WAV/MP3 erzeugen) laeuft hier, damit die Bedienung fluessig bleibt. */
importScripts('core.js', 'master.js', 'pitchdsp.js', 'bestofdsp.js');
let C = null; const SR = 48000;
let lameOk = false;
function mp3Lib() { if (!lameOk) { importScripts('lame.min.js'); lameOk = true; } }

function put(L, R, extra) { return C.putStereo(L, R || L, L.length, extra || 0); }
function take(p, n) { const s = C.getStereo(p, n); C.free(p); return s; }

function wav(L, R, bits) {
  const n = L.length, ch = 2, bps = bits / 8, data = n * ch * bps, buf = new ArrayBuffer(44 + data), d = new DataView(buf);
  const S = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
  S(0, 'RIFF'); d.setUint32(4, 36 + data, true); S(8, 'WAVE'); S(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true);
  d.setUint32(24, SR, true); d.setUint32(28, SR * ch * bps, true); d.setUint16(32, ch * bps, true); d.setUint16(34, bits, true); S(36, 'data'); d.setUint32(40, data, true);
  let o = 44; const u8 = new Uint8Array(buf);
  let e1 = 0, e2 = 0, rnd = 12345;   /* 16 Bit: mit leichtem Dither */
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) {
    let v = c ? R[i] : L[i]; if (v > 1) v = 1; if (v < -1) v = -1;
    if (bits === 24) { let q = Math.round(v * 8388607); u8[o] = q & 255; u8[o + 1] = (q >> 8) & 255; u8[o + 2] = (q >> 16) & 255; o += 3; }
    else { rnd = (rnd * 1103515245 + 12345) >>> 0; const r1 = (rnd >>> 8) / 16777216; rnd = (rnd * 1103515245 + 12345) >>> 0; const r2 = (rnd >>> 8) / 16777216;
      let q = Math.round(v * 32767 + (r1 - r2)); if (q > 32767) q = 32767; if (q < -32768) q = -32768; d.setInt16(o, q, true); o += 2; }
  }
  return buf;
}
function mp3(L, R, kbps) {
  mp3Lib(); const enc = new lamejs.Mp3Encoder(2, SR, kbps || 320); const n = L.length, B = 1152, parts = [];
  const a = new Int16Array(B), b = new Int16Array(B);
  for (let i = 0; i < n; i += B) { const m = Math.min(B, n - i);
    for (let k = 0; k < m; k++) { let x = L[i + k], y = R[i + k]; a[k] = Math.max(-32768, Math.min(32767, Math.round(x * 32767))); b[k] = Math.max(-32768, Math.min(32767, Math.round(y * 32767))); }
    const o = enc.encodeBuffer(a.subarray(0, m), b.subarray(0, m)); if (o.length) parts.push(new Uint8Array(o)); }
  const e = enc.flush(); if (e.length) parts.push(new Uint8Array(e));
  return new Blob(parts, { type: 'audio/mpeg' });
}

/* Spur mit ihrer Effekt-Kette (offline, inkl. Ausklang) */
function renderTrack(t, n) {
  const p = put(t.L, t.R, n - t.L.length > 0 ? n - t.L.length : 0); const g = Math.pow(10, (t.gainDb || 0) / 20);
  const a = C.f32(p, n * 2); for (let i = 0; i < n * 2; i++) a[i] *= g;
  if (t.fxOn) {
    const pp = C.alloc(C.fxSize); C.packFx(t.fx, pp);
    const ref = C.ex.wc_fx_ref_level(p, t.L.length), mk = C.ex.wc_fx_calibrate(pp, ref, p, t.L.length);
    const st = C.ex.wc_fx_new(); C.ex.wc_fx_set_level(st, ref, mk);
    for (let q = 0; q < n; q += 1024) C.ex.wc_fx_process(st, pp, p + q * 8, Math.min(1024, n - q));
    C.ex.wc_fx_free(st); C.free(pp);
  }
  return p;
}

/* verschachteltes Audio (beliebige Abtastrate, 1 oder 2 Kanaele) als WAV */
function wavI(x, sr, ch, bits) {
  const n = x.length / 2, bps = bits / 8, data = n * ch * bps, buf = new ArrayBuffer(44 + data), d = new DataView(buf), u8 = new Uint8Array(buf);
  const S = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
  S(0, 'RIFF'); d.setUint32(4, 36 + data, true); S(8, 'WAVE'); S(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true);
  d.setUint32(24, sr, true); d.setUint32(28, sr * ch * bps, true); d.setUint16(32, ch * bps, true); d.setUint16(34, bits, true); S(36, 'data'); d.setUint32(40, data, true);
  let o = 44, rnd = 12345;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    let v = ch === 1 ? (x[i * 2] + x[i * 2 + 1]) * 0.5 : x[i * 2 + c]; if (v > 1) v = 1; if (v < -1) v = -1;
    if (bits === 24) { const q = Math.round(v * 8388607); u8[o] = q & 255; u8[o + 1] = (q >> 8) & 255; u8[o + 2] = (q >> 16) & 255; o += 3; }
    else { rnd = (rnd * 1103515245 + 12345) >>> 0; const r1 = (rnd >>> 8) / 16777216; rnd = (rnd * 1103515245 + 12345) >>> 0; const r2 = (rnd >>> 8) / 16777216;
      let q = Math.round(v * 32767 + (r1 - r2)); if (q > 32767) q = 32767; if (q < -32768) q = -32768; d.setInt16(o, q, true); o += 2; } }
  return buf;
}
function mp3I(x, sr, ch, kbps) {   /* MP3 mit fester Bitrate (CBR) */
  mp3Lib(); const enc = new lamejs.Mp3Encoder(ch, sr, kbps); const n = x.length / 2, B = 1152, parts = []; const a = new Int16Array(B), b = new Int16Array(B); let rnd = 777;
  const q = v => { rnd = (rnd * 1103515245 + 12345) >>> 0; const r1 = (rnd >>> 8) / 16777216; rnd = (rnd * 1103515245 + 12345) >>> 0; const r2 = (rnd >>> 8) / 16777216; return Math.max(-32768, Math.min(32767, Math.round(v * 32767 + r1 - r2))); };
  for (let i = 0; i < n; i += B) { const m = Math.min(B, n - i);
    for (let k = 0; k < m; k++) { const l = x[(i + k) * 2], r = x[(i + k) * 2 + 1]; if (ch === 1) a[k] = q((l + r) * 0.5); else { a[k] = q(l); b[k] = q(r); } }
    const o = ch === 1 ? enc.encodeBuffer(a.subarray(0, m)) : enc.encodeBuffer(a.subarray(0, m), b.subarray(0, m)); if (o.length) parts.push(new Uint8Array(o)); }
  const e = enc.flush(); if (e.length) parts.push(new Uint8Array(e));
  return new Blob(parts, { type: 'audio/mpeg' });
}

const jobs = {
  /* Best-of: Neuanfaenge/Wiederholungen/lange Pausen finden */
  boAnalyze(d) { return BO.analyze(d.L, d.R, SR, { thr: d.thr, maxPause: d.maxPause }); },
  /* Tonhoehen-Editor */
  pitchAnalyze(d) { const r = PD.analyze(d.L, d.R, SR); return { hop: r.hop, pitch: r.pitch, rms: r.rms, notes: r.notes, transfer: [r.pitch.buffer, r.rms.buffer] }; },
  pitchRender(d) { const r = PD.render(d.L, d.R, SR, { pitch: d.pitch, hop: d.hop }, d.notes, d.drift || 0); const tr = [r.L.buffer]; if (r.R !== r.L) tr.push(r.R.buffer); return { L: r.L, R: r.R, transfer: tr }; },
  /* Speichern mit Mastering: kind 2 = Hoerbuch (ACX), sonst Spotify (-14 LUFS, -1 dBTP) */
  master(d) {
    let n = 0; for (const t of d.tracks) if (t) n = Math.max(n, t.L.length); if (!n) return { ok: 0 };
    n += Math.round(SR * (d.kind === 2 ? 1 : 2));
    const x = new Float32Array(n * 2);
    for (const t of d.tracks) { if (!t) continue; const p = renderTrack(t, n); const a = C.f32(p, n * 2); for (let i = 0; i < n * 2; i++) x[i] += a[i]; C.free(p); }
    if (d.kind === 2) {
      const r = MS.audiobook(C, x, SR); if (!r) return { ok: 0 };
      const ch = r.mono ? 1 : 2;
      const w = wavI(r.y, 44100, ch, 24), m = mp3I(r.y, 44100, ch, 192);
      return { ok: 1, info: r.info, wav: w, mp3: m, transfer: [w] };
    }
    const r = MS.music(C, x, SR);
    const res = { ok: 1, info: r.info };
    if (d.fmt === 'mp3') res.mp3 = mp3I(r.y, SR, 2, 320); else { res.wav = wavI(r.y, SR, 2, d.fmt === 'wav16' ? 16 : 24); res.transfer = [res.wav]; }
    return res;
  },
  /* Spur auf -6 dB (lauteste Stelle, True Peak) bringen: liefert die Verstaerkung in dB */
  peak6(d) { const p = put(d.L, d.R); const t = C.ex.wc_true_peak(p, d.L.length); C.free(p); return { tp: t }; },
  init(d) { C = Core.fromModule(d.module); return { ok: 1 }; },
  calibrate(d) { const n = d.L.length; const p = put(d.L, d.R); const pp = C.alloc(C.fxSize); C.packFx(d.fx, pp);
    const ref = C.ex.wc_fx_ref_level(p, n), mk = C.ex.wc_fx_calibrate(pp, ref, p, n); C.free(p); C.free(pp); return { ref, mk }; },
  mix(d) {
    let n = 0; for (const t of d.tracks) if (t) n = Math.max(n, t.L.length); n += SR * 3;
    const ps = d.tracks.map(t => t ? renderTrack(t, n) : 0);
    const out = C.alloc(8 * 8); const ok = C.ex.wc_mix(ps[0] || 0, ps[1] || 0, n, out);
    const r = C.f64(out, 5).slice(); C.free(out);
    if (!ok) { ps.forEach(p => C.free(p)); return { ok: 0 }; }
    const m = ps[0] || ps[1]; const a0 = r[0], nx = r[1];
    const s = C.getStereo(m + a0 * 8, nx); ps.forEach(p => C.free(p));
    const w24 = wav(s.L, s.R, 24);
    return { ok: 1, L: s.L, R: s.R, lufs: r[2], tp: r[3], voxDb: r[4], wav24: w24, transfer: [s.L.buffer, s.R.buffer, w24] };
  },
  trackfx(d) { const n = d.t.L.length + SR * 3; const p = renderTrack(d.t, n); const s = take(p, n); return { L: s.L, R: s.R, transfer: [s.L.buffer, s.R.buffer] }; },
  encode(d) {
    if (d.fmt === 'mp3') return { blob: mp3(d.L, d.R, 320) };
    const b = wav(d.L, d.R, d.bits || 24); return { buf: b, transfer: [b] };
  },
  quant(d) {
    const n = d.L.length; const p = put(d.L, d.R); const rep = C.alloc(64);
    const k = C.ex.wc_quant(p, n, d.bpm, d.A, d.B, d.grid, d.str, d.dir, d.human, rep); const r = C.f64(rep, 3).slice(); C.free(rep);
    if (k <= 0) { C.free(p); return { k, before: 0, after: 0, moved: 0 }; }
    C.ex.wc_quant_apply(p, n); const s = take(p, n); const res = { k, before: r[0], after: r[1], moved: r[2], L: s.L, R: s.R, transfer: [s.L.buffer, s.R.buffer] };
    if (d.also) { const n2 = d.also.L.length, p2 = put(d.also.L, d.also.R); C.ex.wc_quant_apply(p2, n2); const s2 = take(p2, n2); res.L2 = s2.L; res.R2 = s2.R; res.transfer.push(s2.L.buffer, s2.R.buffer); }
    return res;
  },
  align(d) {
    const pr = put(d.ref.L, d.ref.R), pt = put(d.tgt.L, d.tgt.R), nt = d.tgt.L.length, rep = C.alloc(64);
    const k = C.ex.wc_align(pr, d.ref.L.length, pt, nt, d.A, d.B, d.mode, d.str, rep); const r = C.f64(rep, 4).slice(); C.free(rep); C.free(pr);
    if (k <= 0) { C.free(pt); return { k }; }
    C.ex.wc_quant_apply(pt, nt); const s = take(pt, nt); return { k, before: r[0], after: r[1], moved: r[2], gms: r[3], L: s.L, R: s.R, transfer: [s.L.buffer, s.R.buffer] };
  },
  firstOnset(d) { const p = put(d.L, d.R); const o = C.ex.wc_first_onset(p, d.L.length); C.free(p); return { o }; },
  declick(d) {
    const n = d.L.length, p = put(d.L, d.R), r = C.alloc(n * 4 + 8); C.f32(r, n).set(d.ref.subarray(0, n));
    const db = C.ex.wc_declick(p, n, d.A, d.B, r); C.free(r);
    const s = take(p, n); return { db, L: s.L, R: s.R, transfer: [s.L.buffer, s.R.buffer] };
  },
  gtr(d) {
    const n = d.L.length, p = put(d.L, d.R); const k = C.ex.wc_gtr_find(p, n, d.barLen, d.A, d.B); const fixes = []; const o = C.alloc(64);
    for (let i = 0; i < k; i++) { C.ex.wc_gtr_fix_info(i, o); const v = C.f64(o, 6); fixes.push({ bar: v[0], src: v[1], score: v[2], fam: v[3], gain: v[4] }); } C.free(o);
    if (!d.apply || !k) { C.free(p); return { fixes }; }
    C.ex.wc_gtr_apply(p, n, d.barLen, k); const s = take(p, n); return { fixes, L: s.L, R: s.R, transfer: [s.L.buffer, s.R.buffer] };
  },
  tune(d) {
    const n = d.L.length, p = put(d.L, d.R), rep = C.alloc(64);
    const ok = C.ex.wc_vocal_tune(p, n, d.key, d.strength, rep); const r = C.f64(rep, 4).slice(); C.free(rep);
    const s = take(p, n); return { ok, notes: r[0], corrected: r[1], before: r[2], after: r[3], L: s.L, R: s.R, transfer: [s.L.buffer, s.R.buffer] };
  },
  lufs(d) { const p = put(d.L, d.R); const v = C.ex.wc_lufs(p, d.L.length), tp = C.ex.wc_true_peak(p, d.L.length); C.free(p); return { lufs: v, tp }; },
};
onmessage = (e) => {
  const { id, cmd, data } = e.data;
  try { const r = jobs[cmd](data) || {}; const tr = r.transfer || []; delete r.transfer; postMessage({ id, ok: true, r }, tr); }
  catch (err) { postMessage({ id, ok: false, err: String(err && err.message || err) }); }
};
