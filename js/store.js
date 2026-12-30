/* Zustand, Einstellungen, Song-Speicher (IndexedDB), Rueckgaengig, Rechen-Worker. */
'use strict';
const STAND = 'Stand 30.12. 06:15';
const SR = 48000;
const TRK = [{ name: 'Gitarre', col: '#e2832a', bg: '#fdeedd' }, { name: 'Gesang', col: '#159a9c', bg: '#dff4f3' }];
const SIG_BEATS = [4, 3, 6, 2], SIG_N = ['4/4', '3/4', '6/8', '2/4'];
const KEY_NAME = ['Tonart –', 'C-Dur', 'G-Dur', 'D-Dur', 'A-Dur', 'E-Dur', 'H-Dur', 'Fis-Dur', 'Des-Dur', 'As-Dur', 'Es-Dur', 'B-Dur', 'F-Dur',
  'a-Moll', 'e-Moll', 'h-Moll', 'fis-Moll', 'cis-Moll', 'gis-Moll', 'es-Moll', 'b-Moll', 'f-Moll', 'c-Moll', 'g-Moll', 'd-Moll'];
const SNAPN = ['aus (frei)', 'Takt', 'Ganze', 'Halbe', 'Viertel', 'Achtel'];
const MET_SND = ['Bassdrum', 'Holz', 'Klick', 'Kick knackig'];
const FADE_IN = 0.5, FADE_OUT = 1.5;

/* ---------- Einstellungen (pro Geraet) ---------- */
const SET = Object.assign({ countIn: 1, met: 0, metSnd: 3, metDb: -4, fade: 1, hpHint: 1, autoAlign: 1, declick: 1, snap: 0, qGrid: 1, qStr: 1, qDir: 0, qHuman: 1,
  latMs: null, latExtra: 0, micId: '', wake: 1, both: 0, lastProject: null, userPresets: {}, presetKind: {}, autoNorm: 1, autoSplit: 0, autoBest: 1 }, JSON.parse(localStorage.getItem('aepLite.set') || '{}'));
if (!SET.snapFree) { SET.snap = 0; SET.snapFree = 1; }   /* 24.12.: Markieren standardmaessig stufenlos (Raster aus) */
function saveSet() { try { localStorage.setItem('aepLite.set', JSON.stringify(SET)); } catch (e) { } }

/* ---------- Song (Projekt) ---------- */
function newTrack(i) { return { L: null, R: null, gainDb: 0, mute: 0, fxOn: 0, fx: null, ver: 0, ref: -18, mk: 0, calOk: false, kind: i === 1 ? 1 : 0 }; }   /* kind: Mastering beim Speichern – 0 Instrument, 1 Gesang, 2 Hoerbuch */
const KIND_N = ['Instrument (Spotify)', 'Gesang (Spotify)', 'Hörbuch (ACX)'];
const P = { id: null, name: 'Mein Song', bpm: 90, sig: 0, key: 0, t: [newTrack(0), newTrack(1)], created: Date.now() };
const V = { cur: 1, pos: 0, selA: -1, selB: -1, v0: 0, span: 30, state: 'stop', loop: 0, clip: null, playEnd: 0 };   /* Ansicht */

function tlen(t) { return P.t[t].L ? P.t[t].L.length : 0; }
function hasTrack(t) { return tlen(t) > 0; }
function tlLen() { return Math.max(tlen(0), tlen(1)); }
function beatSec() { return (P.sig === 2 ? 30 : 60) / P.bpm; }
function barSec() { return SIG_BEATS[P.sig] * beatSec(); }
function hasSel() { return V.selA >= 0 && V.selB > V.selA + SR / 100; }
function fmtTime(s) { if (s < 0) s = 0; const m = Math.floor(s / 60), x = s - m * 60; return m + ':' + (x < 10 ? '0' : '') + x.toFixed(1).replace('.', ','); }
function fmtBar(sm) { const b = sm / SR / beatSec(); const bpb = SIG_BEATS[P.sig]; const bar = Math.floor(b / bpb) + 1, beat = Math.floor(b - (bar - 1) * bpb) + 1; return bar + ' · ' + beat; }
function dB(g) { return 20 * Math.log10(g); } function lin(db) { return Math.pow(10, db / 20); }

/* ---------- IndexedDB ---------- */
const DB = { db: null,
  open() { return new Promise((ok, no) => { const r = indexedDB.open('aep-lite', 1); r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('audio'); }; r.onsuccess = () => { this.db = r.result; ok(); }; r.onerror = () => no(r.error); }); },
  tx(store, mode) { return this.db.transaction(store, mode).objectStore(store); },
  req(r) { return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  list() { return this.req(this.tx('projects', 'readonly').getAll()); },
  getMeta(id) { return this.req(this.tx('projects', 'readonly').get(id)); },
  putMeta(m) { return this.req(this.tx('projects', 'readwrite').put(m)); },
  getAudio(k) { return this.req(this.tx('audio', 'readonly').get(k)); },
  putAudio(k, v) { return this.req(this.tx('audio', 'readwrite').put(v, k)); },
  delAudio(k) { return this.req(this.tx('audio', 'readwrite').delete(k)); },
  delMeta(id) { return this.req(this.tx('projects', 'readwrite').delete(id)); },
};
function projMeta() { return { id: P.id, name: P.name, bpm: P.bpm, sig: P.sig, key: P.key, created: P.created, changed: Date.now(),
  t: P.t.map(t => ({ gainDb: t.gainDb, mute: t.mute, fxOn: t.fxOn, fx: t.fx, len: t.L ? t.L.length : 0, ver: t.ver, kind: t.kind })) }; }
let saveTimer = null, savedVer = [-1, -1];
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 700); }
async function saveNow() {
  if (!P.id) return; try {
    await DB.putMeta(projMeta());
    for (let i = 0; i < 2; i++) { const t = P.t[i]; if (savedVer[i] === t.ver) continue;
      if (t.L) await DB.putAudio(P.id + '/' + i, { L: t.L, R: t.R === t.L ? null : t.R }); else await DB.delAudio(P.id + '/' + i);
      savedVer[i] = t.ver; }
  } catch (e) { msg('⚠ Speichern im Browser hat nicht geklappt: ' + e.message + ' – Speicher voll? Alte Songs löschen.', 1); }
}
async function loadProject(id) {
  const m = await DB.getMeta(id); if (!m) return false;
  Object.assign(P, { id: m.id, name: m.name, bpm: m.bpm, sig: m.sig, key: m.key, created: m.created });
  for (let i = 0; i < 2; i++) { const mt = m.t[i] || {}; const t = newTrack(i); Object.assign(t, { gainDb: mt.gainDb || 0, mute: mt.mute || 0, fxOn: mt.fxOn || 0, fx: mt.fx || null, ver: (mt.ver || 0) + 1, kind: mt.kind >= 0 && mt.kind <= 2 ? mt.kind : (i === 1 ? 1 : 0) });
    if (mt.kind == null && t.fx && typeof E !== 'undefined' && E.core) { try { const q = E.core.preset(2, t.fx.bpm); if (JSON.stringify(q.bands) === JSON.stringify(t.fx.bands) && !t.fx.rvOn) t.kind = 2; } catch (e) { } }   /* aeltere Songs: Sprach-Vorlage erkennen */
    const a = await DB.getAudio(id + '/' + i); if (a && a.L) { t.L = a.L; t.R = a.R || a.L; }
    P.t[i] = t; }
  savedVer = [P.t[0].ver, P.t[1].ver]; SET.lastProject = id; saveSet(); undoClear(); return true;
}
function newProject(name) { P.id = 'p' + Date.now().toString(36); P.name = name || 'Mein Song'; P.created = Date.now(); P.t = [newTrack(0), newTrack(1)]; savedVer = [-1, -1]; SET.lastProject = P.id; saveSet(); undoClear(); }

/* ---------- Rueckgaengig (bis 40 Schritte) ---------- */
let UND = [], RED = [];
function snap() { return { t: P.t.map(t => ({ L: t.L, R: t.R, gainDb: t.gainDb, mute: t.mute, fxOn: t.fxOn, fx: t.fx ? JSON.parse(JSON.stringify(t.fx)) : null })), pos: V.pos, selA: V.selA, selB: V.selB }; }
function restore(s) { s.t.forEach((x, i) => { const t = P.t[i]; const audioChanged = t.L !== x.L || t.R !== x.R; Object.assign(t, x); if (audioChanged) t.ver++; t.calOk = false; }); V.pos = s.pos; V.selA = s.selA; V.selB = s.selB; }
function undoPush() { UND.push(snap()); if (UND.length > 40) UND.shift(); RED = []; }
function undoClear() { UND = []; RED = []; }
function undo() { if (!UND.length) return false; RED.push(snap()); restore(UND.pop()); return true; }
function redo() { if (!RED.length) return false; UND.push(snap()); restore(RED.pop()); return true; }

/* ---------- Rechen-Worker ---------- */
const W = { w: null, id: 0, cb: {},
  start(module) { this.w = new Worker('js/dspworker.js'); this.w.onmessage = (e) => { const c = this.cb[e.data.id]; delete this.cb[e.data.id]; if (c) e.data.ok ? c[0](e.data.r) : c[1](new Error(e.data.err)); }; return this.call('init', { module }); },
  call(cmd, data, transfer) { return new Promise((ok, no) => { const id = ++this.id; this.cb[id] = [ok, no]; this.w.postMessage({ id, cmd, data }, transfer || []); }); },
};
