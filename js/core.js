/* Klang-Kern (WebAssembly aus den C-Quellen des Windows-Programms) – fuer Hauptseite und Rechen-Worker.
 * Klassisches Skript: definiert die globale Klasse "Core". */
(function (G) {
  'use strict';
  const FX_NB = 10;
  class Core {
    constructor(instance) {
      this.ex = instance.exports;
      if (this.ex._initialize) this.ex._initialize();
      this.mem = this.ex.memory;
      this.fxSize = this.ex.wc_fx_size();
      const lp = this.ex.wc_malloc(64 * 4); this.ex.wc_fx_layout(lp);
      const o = new Int32Array(this.mem.buffer, lp, 29).slice(); this.ex.wc_free(lp);
      this.L = { eqOn: o[0], nb: o[1], b: o[2], bsz: o[3], bOn: o[4], bType: o[5], bF: o[6], bG: o[7], bQ: o[8],
        pkOn: o[9], pkAmt: o[10], wmOn: o[11], wmComp: o[12], wmDrive: o[13],
        dlOn: o[14], dlNote: o[15], dlPing: o[16], dlFb: o[17], dlMix: o[18], dlHc: o[19],
        rvOn: o[20], rvNote: o[21], rvPre: o[22], rvMix: o[23], rvDamp: o[24], bpm: o[25], rvPreset: o[26], dlPreset: o[27] };
      this.fxPtr = this.ex.wc_malloc(this.fxSize);
    }
    static async load(url) { const r = await fetch(url); const m = await WebAssembly.compile(await r.arrayBuffer()); return { module: m, core: new Core(new WebAssembly.Instance(m, {})) }; }
    static fromModule(m) { return new Core(new WebAssembly.Instance(m, {})); }
    dv() { return new DataView(this.mem.buffer); }
    f32(p, n) { return new Float32Array(this.mem.buffer, p, n); }
    f64(p, n) { return new Float64Array(this.mem.buffer, p, n); }
    alloc(bytes) { const p = this.ex.wc_malloc(bytes); if (!p) throw new Error('Speicher voll'); return p; }
    free(p) { if (p) this.ex.wc_free(p); }
    /* ---- Effekt-Parameter: JS-Objekt <-> C-Struktur ---- */
    packFx(fx, ptr) {
      ptr = ptr || this.fxPtr; const d = this.dv(), L = this.L;
      new Uint8Array(this.mem.buffer, ptr, this.fxSize).fill(0);
      const I = (o, v) => d.setInt32(ptr + o, v | 0, true), D = (o, v) => d.setFloat64(ptr + o, +v || 0, true);
      I(L.eqOn, fx.eqOn); const nb = Math.min(FX_NB, fx.bands.length); I(L.nb, nb);
      for (let i = 0; i < nb; i++) { const b = fx.bands[i], base = L.b + i * L.bsz; I(base + L.bOn, b.on); I(base + L.bType, b.type); D(base + L.bF, b.f); D(base + L.bG, b.g); D(base + L.bQ, b.q); }
      I(L.pkOn, fx.pkOn); D(L.pkAmt, fx.pkAmt); I(L.wmOn, fx.wmOn); D(L.wmComp, fx.wmComp); D(L.wmDrive, fx.wmDrive);
      I(L.dlOn, fx.dlOn); I(L.dlNote, fx.dlNote); I(L.dlPing, fx.dlPing); D(L.dlFb, fx.dlFb); D(L.dlMix, fx.dlMix); D(L.dlHc, fx.dlHc);
      I(L.rvOn, fx.rvOn); I(L.rvNote, fx.rvNote); I(L.rvPre, fx.rvPre); D(L.rvMix, fx.rvMix); D(L.rvDamp, fx.rvDamp);
      D(L.bpm, fx.bpm); I(L.rvPreset, fx.rvPreset); I(L.dlPreset, fx.dlPreset);
      return ptr;
    }
    unpackFx(ptr) {
      ptr = ptr || this.fxPtr; const d = this.dv(), L = this.L;
      const I = o => d.getInt32(ptr + o, true), D = o => d.getFloat64(ptr + o, true);
      const fx = { eqOn: I(L.eqOn), bands: [] }; const nb = I(L.nb);
      for (let i = 0; i < nb; i++) { const base = L.b + i * L.bsz; fx.bands.push({ on: I(base + L.bOn), type: I(base + L.bType), f: D(base + L.bF), g: D(base + L.bG), q: D(base + L.bQ) }); }
      Object.assign(fx, { pkOn: I(L.pkOn), pkAmt: D(L.pkAmt), wmOn: I(L.wmOn), wmComp: D(L.wmComp), wmDrive: D(L.wmDrive),
        dlOn: I(L.dlOn), dlNote: I(L.dlNote), dlPing: I(L.dlPing), dlFb: D(L.dlFb), dlMix: D(L.dlMix), dlHc: D(L.dlHc),
        rvOn: I(L.rvOn), rvNote: I(L.rvNote), rvPre: I(L.rvPre), rvMix: D(L.rvMix), rvDamp: D(L.rvDamp), bpm: D(L.bpm), rvPreset: I(L.rvPreset), dlPreset: I(L.dlPreset) });
      return fx;
    }
    fxBytes(fx) { this.packFx(fx); return new Uint8Array(this.mem.buffer, this.fxPtr, this.fxSize).slice(); }
    preset(kind, bpm) { const p = this.fxPtr; this.packFx({ bands: [], bpm: bpm || 90 }, p); this.ex.wc_fx_preset(p, kind); const fx = this.unpackFx(p); fx.bpm = bpm || 90; return fx; }
    revPreset(fx, i) { this.packFx(fx); this.ex.wc_fx_rev_preset(this.fxPtr, i); return this.unpackFx(); }
    dlyPreset(fx, i) { this.packFx(fx); this.ex.wc_fx_dly_preset(this.fxPtr, i); return this.unpackFx(); }
    eqCurve(fx, freqs) { this.packFx(fx); const out = new Float64Array(freqs.length); for (let i = 0; i < freqs.length; i++) out[i] = this.ex.wc_fx_eq_db(this.fxPtr, freqs[i]); return out; }
    bandStages(fx, i) { this.packFx(fx); return this.ex.wc_fx_band_stages(this.fxPtr, i); }
    reverbSec(fx) { this.packFx(fx); return this.ex.wc_fx_reverb_sec(this.fxPtr); }
    delaySec(fx) { this.packFx(fx); return this.ex.wc_fx_delay_sec(this.fxPtr); }
    /* ---- Audio rein/raus (planar <-> verschachtelt) ---- */
    putStereo(L, R, n, extra) { n = n || L.length; const p = this.alloc(((n + (extra || 0)) * 2 + 2) * 4); const a = this.f32(p, (n + (extra || 0)) * 2); a.fill(0); R = R || L;
      for (let i = 0; i < n; i++) { a[i * 2] = L[i]; a[i * 2 + 1] = R[i]; } return p; }
    getStereo(p, n) { const a = this.f32(p, n * 2), L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i++) { L[i] = a[i * 2]; R[i] = a[i * 2 + 1]; } return { L, R }; }
    clicks(snd) { const n = this.ex.wc_clicks(snd); return { len: n, A: this.f32(this.ex.wc_click_ptr(1), n).slice(), N: this.f32(this.ex.wc_click_ptr(0), n).slice() }; }
    lufs(L, R) { const n = L.length; const p = this.putStereo(L, R, n); const v = this.ex.wc_lufs(p, n); this.free(p); return v; }
  }
  Core.FX_NB = FX_NB;
  Core.NOTE_N = ['1/16', '1/8', '1/8 punktiert', '1/4', '1/4 punktiert', '1/2', '1 Takt', '2 Takte'];
  Core.EQT = ['Glocke', 'Tiefen-Kuhle (Shelf)', 'Höhen-Shelf', 'Tiefen weg (Low-Cut)', 'Höhen weg (High-Cut)'];
  Core.RVP = ['Raum (kurz)', 'Kammer', 'Platte (warm)', 'Halle (groß)', 'Kirche'];
  Core.DLP = ['Slapback', '1/8 dezent', '1/4 Echo', '1/8 punktiert', 'Ping-Pong 1/4'];
  G.Core = Core;
})(typeof self !== 'undefined' ? self : globalThis);
