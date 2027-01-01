/* Audio: Abspielen mit Effekten (WebAssembly-Worklet je Spur), Metronom, Aufnahme mit genauem Zeitabgleich. */
'use strict';
const E = {
  ctx: null, core: null, module: null, nodes: [], master: null, metGain: null, srcs: [], T0: 0, p0: 0, endS: 0, timer: null, nextBeat: 0,
  clicks: null, clkBuf: null, mic: null, micSrc: null, rec: null, recNode: null, bufCache: [null, null], level: 0, levelT: 0, outMeter: [0, 0],

  async init() {
    if (this.ctx) { if (this.ctx.state !== 'running') await this.ctx.resume(); return; }
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SR, latencyHint: 'interactive' });
    await this.ctx.audioWorklet.addModule('js/worklets.js');
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    /* Metronom: Lautstaerke bis +18 dB; ein schneller Begrenzer + weiche Saettigung verhindern Knacksen/Uebersteuern, machen den Klick aber dichter und lauter */
    this.metGain = this.ctx.createGain();
    const lim = this.ctx.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 4; lim.ratio.value = 20; lim.attack.value = 0.0005; lim.release.value = 0.06;
    const sat = this.ctx.createWaveShaper(); { const n = 2048, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = 0.89 * Math.tanh(1.6 * x) / Math.tanh(1.6); } sat.curve = c; sat.oversample = 'none'; }
    const mk = this.ctx.createGain(); mk.gain.value = 1.9;   /* Begrenzer holt die Spitzen herunter – danach wieder aufholen */
    this.metGain.connect(lim); lim.connect(mk); mk.connect(sat); sat.connect(this.master); this.setMetVol();
    for (let i = 0; i < 2; i++) {
      const g = this.ctx.createGain(); const fx = new AudioWorkletNode(this.ctx, 'aep-fx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { module: this.module } });
      fx.port.onmessage = (e) => { if (e.data.meter !== undefined) this.outMeter[i] = e.data.meter; };
      g.connect(fx); fx.connect(this.master); this.nodes.push({ g, fx });
      this.syncTrack(i);
    }
    this.makeClicks();
    if (this.ctx.state !== 'running') await this.ctx.resume();
  },
  makeClicks() { if (!this.core) return; this.clicks = this.core.clicks(SET.metSnd); const mk = (a) => { const b = (this.ctx || new OfflineAudioContext(1, 1, SR)).createBuffer(1, a.length, SR); b.copyToChannel(a, 0); return b; };
    if (this.ctx) this.clkBuf = { A: mk(this.clicks.A), N: mk(this.clicks.N) }; },
  setMetVol() { if (this.metGain) this.metGain.gain.value = SET.metDb <= -47.9 ? 0 : lin(SET.metDb); },
  syncTrack(i) {   /* Lautstaerke, Stumm, Effekte einer Spur an den Klang-Pfad geben */
    if (!this.ctx) return; const t = P.t[i], n = this.nodes[i];
    n.g.gain.value = t.mute ? 0 : lin(t.gainDb);
    if (t.fx) { t.fx.bpm = P.bpm; n.fx.port.postMessage({ params: this.core.fxBytes(t.fx) }); }
    n.fx.port.postMessage({ on: !!(t.fxOn && t.fx), level: [t.ref, t.mk] });
  },
  syncAll() { for (let i = 0; i < 2; i++) this.syncTrack(i); },
  audioBuf(i) {
    const t = P.t[i]; if (!t.L) return null; const c = this.bufCache[i];
    if (c && c.ver === t.ver && c.L === t.L) return c.b;
    const b = this.ctx.createBuffer(2, t.L.length, SR); b.copyToChannel(t.L, 0); b.copyToChannel(t.R || t.L, 1);
    this.bufCache[i] = { ver: t.ver, L: t.L, b }; return b;
  },
  /* ---- Abspielen ab Zeitleisten-Sample "from"; opts: { end, met, countFrom, countTo, skipTrack } ---- */
  start(from, opts) {
    opts = opts || {}; const T0 = this.ctx.currentTime + 0.12;
    if (opts.handoff) { clearInterval(this.timer); this.timer = null; for (const s of this.srcs) { try { s.stop(T0); } catch (e) { } } this.srcs = []; }   /* nahtlos: Altes laeuft bis genau zum neuen Start */
    else this.stopSources();
    this.T0 = T0; this.p0 = from; this.endS = opts.end || 0;
    for (let i = 0; i < 2; i++) { this.nodes[i].fx.port.postMessage({ reset: true }); const t = P.t[i]; if (!t.L || opts.skipTrack === i) continue;
      const b = this.audioBuf(i); const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.nodes[i].g);
      let off = from / SR, when = T0; if (off < 0) { when = T0 - off; off = 0; } if (off < b.duration) { const dur = opts.end ? Math.max(0, (opts.end - Math.max(from, 0)) / SR) : undefined; if (dur === undefined) s.start(when, off); else if (dur > 0) s.start(when, off, dur); this.srcs.push(s); } }
    if (opts.ownTo !== undefined && opts.own !== undefined) {   /* eigene Spur nur im Vorzaehler (Einfuegen) */
      const t = P.t[opts.own]; if (t.L) { const b = this.audioBuf(opts.own); const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.nodes[opts.own].g);
        const off = Math.max(0, from) / SR, dur = Math.max(0, (opts.ownTo - Math.max(0, from)) / SR); if (dur > 0 && off < b.duration) { s.start(T0 + Math.max(0, -from) / SR, off, dur); this.srcs.push(s); } } }
    if (opts.ownFrom != null && opts.own !== undefined) {   /* nach dem Bereich: eigene Spur wieder hoerbar */
      const t = P.t[opts.own]; if (t.L) { const b = this.audioBuf(opts.own); const off = opts.ownFrom / SR; if (off < b.duration) { const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.nodes[opts.own].g); s.start(T0 + (opts.ownFrom - from) / SR, off); this.srcs.push(s); } } }
    this.metOpts = { met: !!opts.met, ciFrom: opts.ciFrom != null ? opts.ciFrom : -1, ciTo: opts.ciTo != null ? opts.ciTo : -1 };
    const bf = beatSec() * SR; this.nextBeat = Math.ceil(from / bf - 1e-9);
    clearInterval(this.timer); this.timer = setInterval(() => this.schedule(), 25); this.schedule();
    return T0;
  },
  schedule() {   /* Metronom: Klicks 0,25 s im Voraus genau planen */
    if (!this.ctx || !this.clkBuf) return; const bf = beatSec() * SR, bpb = SIG_BEATS[P.sig], ahead = this.ctx.currentTime + 0.25, o = this.metOpts;
    for (;;) {
      const x = this.nextBeat * bf, when = this.T0 + (x - this.p0) / SR; if (when > ahead) break;
      if (this.endS && x >= this.endS) break;
      const inCount = o.ciFrom >= 0 && x >= o.ciFrom - 0.5 && x < o.ciTo - 0.5;
      const after = o.met && (o.ciTo < 0 || x >= o.ciTo - 0.5);
      if ((inCount || after) && when >= this.ctx.currentTime - 0.005) {
        const acc = ((this.nextBeat % bpb) + bpb) % bpb === 0;
        const s = this.ctx.createBufferSource(); s.buffer = acc ? this.clkBuf.A : this.clkBuf.N; s.connect(this.metGain); s.start(Math.max(when, this.ctx.currentTime));
        this.srcs.push(s); s.onended = () => { const k = this.srcs.indexOf(s); if (k >= 0) this.srcs.splice(k, 1); };
      }
      this.nextBeat++;
    }
  },
  stopSources() { clearInterval(this.timer); this.timer = null; for (const s of this.srcs) { try { s.stop(); } catch (e) { } } this.srcs = []; },
  /* Gehoerte Position (Zeitleisten-Sample) */
  heardPos() { if (!this.ctx) return 0; const lat = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0); return this.p0 + (this.ctx.currentTime - lat - this.T0) * SR; },
  rtLatency() { /* Rundweg Lautsprecher/Kopfhoerer -> Mikrofon in Samples */
    let ms = SET.latMs; if (ms == null) ms = ((this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)) * 1000 + 12; return (ms + (SET.latExtra || 0)) * SR / 1000; },

  /* ---- Mikrofon ---- */
  async openMic() {
    if (this.mic && this.mic.active) return true;
    const c = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, sampleRate: SR };
    if (SET.micId) c.deviceId = { exact: SET.micId };
    try { this.mic = await navigator.mediaDevices.getUserMedia({ audio: c }); }
    catch (e) { if (SET.micId) { SET.micId = ''; saveSet(); try { delete c.deviceId; this.mic = await navigator.mediaDevices.getUserMedia({ audio: c }); } catch (e2) { throw e2; } } else throw e; }
    this.micSrc = this.ctx.createMediaStreamSource(this.mic);
    this.recNode = new AudioWorkletNode(this.ctx, 'aep-rec', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const z = this.ctx.createGain(); z.gain.value = 0; this.micSrc.connect(this.recNode); this.recNode.connect(z); z.connect(this.ctx.destination);
    this.recNode.port.onmessage = (e) => this.onRec(e.data);
    const tr = this.mic.getAudioTracks()[0]; this.micName = tr ? tr.label : '';
    return true;
  },
  closeMic() { if (this.mic) { this.mic.getTracks().forEach(t => t.stop()); this.mic = null; } if (this.recNode) { this.recNode.disconnect(); this.recNode = null; } },
  onRec(d) {
    if (d.level !== undefined) { this.level = Math.max(this.level * 0.7, d.level); if (d.level >= 0.999) this.clipT = performance.now(); return; }
    if (d.stopped) { if (this.rec && this.rec.onStopped) this.rec.onStopped(); return; }
    const R = this.rec; if (!R || !d.L) return;
    /* Zeitleisten-Stelle: x = p0 + (Frame - T0*SR) - Rundweg-Latenz */
    let x = R.p0 + (d.frame - R.T0 * SR) - R.lat; const n = d.L.length; let i0 = 0;
    if (x < R.at) { i0 = Math.ceil(R.at - x); if (i0 >= n) return; }
    const xs = Math.round(x + i0);
    if (R.next === null) R.next = xs;
    /* Luecken (verlorene Pakete) mit Stille fuellen, Ueberlappungen abschneiden */
    let skip = 0; if (xs > R.next) { const gap = xs - R.next; if (gap < SR * 2) R.chunks.push({ L: new Float32Array(gap), R: null }); R.len += gap; R.next = xs; }
    else if (xs < R.next) skip = R.next - xs;
    const a = d.L.subarray(i0 + skip), b = d.R.subarray(i0 + skip); if (!a.length) return;
    let same = true; for (let i = 0; i < a.length; i += 7) if (a[i] !== b[i]) { same = false; break; } if (!same) R.stereo = true;
    R.chunks.push({ L: a.slice(), R: b.slice() }); R.len += a.length; R.next += a.length;
    let pk = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > pk) pk = v; if ((R.len - a.length + i) % 480 === 479) { R.peaks.push(pk); pk = 0; } }
  },
  /* Position, die in genau 0,12 s (beim naechsten Start) gerade laeuft - fuer nahtloses Einsteigen */
  handoffPos() { return this.p0 + (this.ctx.currentTime + 0.12 - this.T0) * SR; },
  async startRec(at, p0, opts) {
    await this.openMic();
    const lat = this.rtLatency();
    if (opts && opts.handoff) { p0 = Math.round(this.handoffPos()); at = p0 + (at || 0); opts.ownTo = at; }
    const T0 = this.start(p0, opts);
    this.rec = { at, p0, T0, lat, chunks: [], len: 0, next: null, stereo: false, peaks: [] };
    if (opts && opts.handoff) V.pos = at;
    this.recNode.port.postMessage({ start: true });
    return this.rec;
  },
  stopRec() { return new Promise((ok) => {
    const R = this.rec; if (!R) return ok(null);
    R.onStopped = () => { this.stopSources(); this.rec = null;
      const L = new Float32Array(R.len), Rr = R.stereo ? new Float32Array(R.len) : null; let o = 0;
      for (const c of R.chunks) { L.set(c.L, o); if (Rr) Rr.set(c.R || c.L, o); o += c.L.length; }
      ok({ L, R: Rr || L, at: R.at }); };
    this.recNode.port.postMessage({ stop: true });
    setTimeout(() => { if (this.rec === R) R.onStopped(); }, 1500);
  }); },

  /* ---- Latenz messen: 6 Klicks ueber den Lautsprecher, im Mikrofon wiederfinden ---- */
  async measureLatency() {
    await this.openMic(); const ctx = this.ctx, n = 6, gap = 0.5;
    const T0 = ctx.currentTime + 0.4; const caps = []; let f0 = null;
    const click = ctx.createBuffer(1, 480, SR); const cd = click.getChannelData(0); for (let i = 0; i < 480; i++) cd[i] = (i < 48 ? 0.9 : 0.9 * Math.exp(-(i - 48) / 60)) * (i % 2 ? -1 : 1);
    for (let k = 0; k < n; k++) { const s = ctx.createBufferSource(); s.buffer = click; s.connect(this.master); s.start(T0 + k * gap); }
    const old = this.recNode.port.onmessage; const got = [];
    this.recNode.port.onmessage = (e) => { if (e.data.L) got.push(e.data); else old(e); };
    this.recNode.port.postMessage({ start: true });
    await new Promise(r => setTimeout(r, (0.4 + n * gap + 0.6) * 1000));
    this.recNode.port.postMessage({ stop: true }); await new Promise(r => setTimeout(r, 200));
    this.recNode.port.onmessage = old;
    if (!got.length) return null;
    const start = got[0].frame; let len = 0; got.forEach(g => len = Math.max(len, g.frame - start + g.L.length));
    const x = new Float32Array(len); got.forEach(g => x.set(g.L, g.frame - start));
    const res = [];
    for (let k = 0; k < n; k++) { const exp = Math.round((T0 + k * gap) * SR) - start; let best = -1, bi = -1;
      for (let i = Math.max(1, exp); i < Math.min(len - 1, exp + SR * 0.45); i++) { const v = Math.abs(x[i]); if (v > best) { best = v; bi = i; } }
      if (best < 0.01) continue; let on = bi; for (let i = Math.max(exp, bi - SR * 0.02); i <= bi; i++) if (Math.abs(x[i]) > best * 0.3) { on = i; break; }
      res.push((on - exp) / SR * 1000); }
    if (res.length < 3) return null; res.sort((a, b) => a - b); const med = res[Math.floor(res.length / 2)];
    const spread = res[res.length - 1] - res[0]; return { ms: med, spread, n: res.length };
  },
};
