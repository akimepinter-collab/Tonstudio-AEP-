/* AudioWorklets: Effekt-Kette je Spur (WebAssembly, wie im Windows-Programm) und Aufnahme. */

class FxProc extends AudioWorkletProcessor {
  constructor(opt) {
    super();
    const inst = new WebAssembly.Instance(opt.processorOptions.module, {});
    this.ex = inst.exports; if (this.ex._initialize) this.ex._initialize();
    this.size = this.ex.wc_fx_size();
    this.st = this.ex.wc_fx_new(); this.par = this.ex.wc_malloc(this.size); this.buf = this.ex.wc_malloc(128 * 2 * 4 + 64);
    this.on = false; this.ref = -18; this.mk = 0; this.have = false; this.meter = 0; this.mcount = 0;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.params) { new Uint8Array(this.ex.memory.buffer, this.par, this.size).set(d.params); this.have = true; }
      if (d.on !== undefined) this.on = !!d.on;
      if (d.level) { this.ref = d.level[0]; this.mk = d.level[1]; }
      if (d.reset) this.ex.wc_fx_reset(this.st);
    };
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0]; const n = out[0].length;
    const iL = inp && inp.length ? inp[0] : null, iR = inp && inp.length > 1 ? inp[1] : iL;
    let pk = 0;
    if (this.on && this.have) {
      const a = new Float32Array(this.ex.memory.buffer, this.buf, n * 2);
      for (let i = 0; i < n; i++) { a[i * 2] = iL ? iL[i] : 0; a[i * 2 + 1] = iR ? iR[i] : 0; }
      this.ex.wc_fx_set_level(this.st, this.ref, this.mk);
      this.ex.wc_fx_process(this.st, this.par, this.buf, n);
      const b = new Float32Array(this.ex.memory.buffer, this.buf, n * 2);
      for (let i = 0; i < n; i++) { const l = b[i * 2], r = b[i * 2 + 1]; out[0][i] = l; if (out[1]) out[1][i] = r; const m = Math.max(Math.abs(l), Math.abs(r)); if (m > pk) pk = m; }
    } else {
      for (let i = 0; i < n; i++) { const l = iL ? iL[i] : 0, r = iR ? iR[i] : 0; out[0][i] = l; if (out[1]) out[1][i] = r; const m = Math.max(Math.abs(l), Math.abs(r)); if (m > pk) pk = m; }
    }
    if (pk > this.meter) this.meter = pk;
    if (++this.mcount >= 8) { this.port.postMessage({ meter: this.meter }); this.meter = 0; this.mcount = 0; }
    return true;
  }
}
registerProcessor('aep-fx', FxProc);

/* Aufnahme: schickt das Mikrofon-Signal unveraendert in Paketen mit dem genauen Zeitpunkt (Frame der Audio-Uhr) */
class RecProc extends AudioWorkletProcessor {
  constructor() {
    super(); this.active = false; this.N = 4096; this.L = new Float32Array(this.N); this.R = new Float32Array(this.N); this.k = 0; this.f0 = 0; this.pk = 0; this.mc = 0; this.mpk = 0;
    this.port.onmessage = (e) => { if (e.data.start) { this.active = true; this.k = 0; } if (e.data.stop) { this.flush(); this.active = false; this.port.postMessage({ stopped: true }); } };
  }
  flush() { if (this.k > 0) { this.port.postMessage({ frame: this.f0, L: this.L.slice(0, this.k), R: this.R.slice(0, this.k), pk: this.pk }); } this.k = 0; this.pk = 0; }
  process(inputs) {
    const inp = inputs[0]; if (!inp || !inp.length) return true;
    const a = inp[0], b = inp.length > 1 ? inp[1] : inp[0]; const n = a.length;
    let mp = 0; for (let i = 0; i < n; i++) { const v = Math.abs(a[i]); if (v > mp) mp = v; }
    if (mp > this.mpk) this.mpk = mp; if (++this.mc >= 6) { this.port.postMessage({ level: this.mpk }); this.mpk = 0; this.mc = 0; }
    if (!this.active) return true;
    if (this.k === 0) this.f0 = currentFrame;
    for (let i = 0; i < n; i++) { this.L[this.k] = a[i]; this.R[this.k] = b[i]; this.k++; if (Math.abs(a[i]) > this.pk) this.pk = Math.abs(a[i]); }
    if (this.k + n > this.N) this.flush();
    return true;
  }
}
registerProcessor('aep-rec', RecProc);
