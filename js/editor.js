/*
 * The simulator: a pretend Premiere Pro / After Effects around the real Kol panel (an iframe).
 * The panel's host calls and engine jobs arrive here as messages (panel/sim/bridge.js) and are
 * answered from a small timeline model: sequences, tracks and clips. The program monitor draws
 * the 3D studio (studio.js) and lays the subtitles, pictures and cut-outs on top.
 */
import { t as tr, lang, onLang } from './i18n.js';

const FPS = 25;
const SRC_DUR = 30;
const PROJECT_DIR = 'C:\\Users\\Demo\\Videos\\Kol Demo';
const $ = (id) => document.getElementById(id);

const FONTS = [
  ['ArialMT', 'Arial', 'Regular'], ['Arial-BoldMT', 'Arial', 'Bold'],
  ['Heebo-Regular', 'Heebo', 'Regular'], ['Heebo-Bold', 'Heebo', 'Bold'], ['Heebo-Black', 'Heebo', 'Black'],
  ['Rubik-Regular', 'Rubik', 'Regular'], ['Rubik-Bold', 'Rubik', 'Bold'], ['Rubik-Black', 'Rubik', 'Black'],
  ['Assistant-Regular', 'Assistant', 'Regular'], ['Assistant-ExtraBold', 'Assistant', 'ExtraBold'],
  ['SecularOne-Regular', 'Secular One', 'Regular'], ['SuezOne-Regular', 'Suez One', 'Regular'],
  ['VarelaRound-Regular', 'Varela Round', 'Regular'],
  ['FrankRuhlLibre-Regular', 'Frank Ruhl Libre', 'Regular'], ['FrankRuhlLibre-Bold', 'Frank Ruhl Libre', 'Bold'],
  ['Inter-Regular', 'Inter', 'Regular', false], ['Inter-Bold', 'Inter', 'Bold', false],
  ['SegoeUI', 'Segoe UI', 'Regular'], ['SegoeUI-Bold', 'Segoe UI', 'Bold']
].map(([ps, family, style, heb]) => ({ ps, family, style, hebrew: heb !== false }));
const FONT_BY_PS = Object.fromEntries(FONTS.map((f) => [f.ps, f]));

/* ---------- small helpers ---------- */

let uidN = 0;
const uid = (p) => p + (++uidN);
const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function wait(ms, job) {
  return new Promise((resolve, reject) => setTimeout(() => (job && job.cancelled ? reject(new Error('cancelled')) : resolve()), ms));
}
function tc(sec) {
  const f = Math.floor(sec * FPS + 0.0001);
  const pad = (n) => String(n).padStart(2, '0');
  return pad(Math.floor(f / (FPS * 3600))) + ':' + pad(Math.floor(f / (FPS * 60)) % 60) + ':' + pad(Math.floor(f / FPS) % 60) + ':' + pad(f % FPS);
}
function weight(style) {
  const s = String(style || '').toLowerCase();
  if (/black|heavy/.test(s)) return 900;
  if (/extra ?bold/.test(s)) return 800;
  if (/bold/.test(s)) return 700;
  return 400;
}
function rgba(hex, a) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ---------- speech: the host talks where the transcript has words ---------- */

let WORDS = { he: null, en: null };
let envelope = new Float32Array(SRC_DUR * 100);
function buildEnvelope() {
  envelope = new Float32Array(SRC_DUR * 100);
  (WORDS.he ? WORDS.he.words : []).forEach((w) => {
    for (let i = Math.floor(w.s * 100); i < Math.ceil(w.e * 100) && i < envelope.length; i++) {
      const x = (i / 100 - w.s) / Math.max(0.05, w.e - w.s);
      envelope[i] = Math.max(envelope[i], Math.pow(Math.sin(Math.PI * clamp(x, 0, 1)), 0.6));
    }
  });
}
function amp(src) {
  const i = Math.floor(src * 100);
  return i >= 0 && i < envelope.length ? envelope[i] : 0;
}

/* ---------- the timeline model ---------- */

const sim = { host: 'PPRO', projects: {}, media: {}, pasteN: 0, objFrame: null, count: { transcribe: 0, place: 0 } };

function clip(kind, start, end, extra) {
  return Object.assign({ id: uid('c'), kind, start, end, src: start }, extra || {});
}
function track(name, clips) { return { name, clips: clips || [] }; }

function newProject(host) {
  const isAE = host === 'AEFT';
  const seq = {
    id: uid('seq'),
    nameKey: isAE ? 'ed_comp' : 'ed_seq',
    duration: SRC_DUR,
    video: [
      track('V1', [
        clip('video', 0, 11, { cam: 'A', name: 'Cam_A.mp4' }),
        clip('video', 11, 20, { cam: 'B', shaky: true, name: 'Cam_B_handheld.mp4' }),
        clip('video', 20, SRC_DUR, { cam: 'A', name: 'Cam_A.mp4' })
      ]),
      track('V2'), track('V3')
    ],
    audio: [
      track('A1', [clip('audio', 0, SRC_DUR, { role: 'dialog', name: 'Mic_01.wav' })]),
      track('A2', [clip('audio', 0, SRC_DUR, { role: 'music', name: 'Music_bed.wav' })]),
      track('A3')
    ]
  };
  return { seqs: [seq], active: seq.id, playhead: 0, selected: null };
}

// Sequence names follow the page language ("… – edited" for a dead-air copy).
function nameOf(seq) {
  return tr(seq.nameKey) + (seq.edited ? (lang() === 'en' ? ' – edited' : ' – ערוך') : '');
}

function proj() { return sim.projects[sim.host] || (sim.projects[sim.host] = newProject(sim.host)); }
function seqById(id) { return proj().seqs.find((s) => s.id === id) || activeSeq(); }
function activeSeq() { const p = proj(); return p.seqs.find((s) => s.id === p.active); }
function allClips(seq) {
  const out = [];
  seq.video.forEach((tk, i) => tk.clips.forEach((c) => out.push({ c, tk, i, type: 'video' })));
  seq.audio.forEach((tk, i) => tk.clips.forEach((c) => out.push({ c, tk, i, type: 'audio' })));
  return out;
}
function findClip(id, seq) {
  for (const s of seq ? [seq] : proj().seqs) {
    const hit = allClips(s).find((x) => x.c.id === id);
    if (hit) return Object.assign(hit, { seq: s });
  }
  return null;
}
const at = (tk, t) => tk.clips.find((c) => t >= c.start && t < c.end);
const free = (tk, a, b) => !tk.clips.some((c) => c.start < b - 1e-3 && c.end > a + 1e-3);

// First track (from index `from`) with room for [a, b); adds one when all are taken.
function freeTrack(list, a, b, from, prefix) {
  for (let i = from; i < list.length; i++) if (free(list[i], a, b)) return i;
  list.push(track(prefix + (list.length + 1)));
  return list.length - 1;
}

function selectClip(id) {
  proj().selected = id;
  renderTimeline();
}

// What the selection means for a request: the clip itself, or the V1 clip under the playhead.
function pickVideo() {
  const p = proj(), seq = activeSeq();
  const sel = p.selected && findClip(p.selected, seq);
  if (sel && sel.type === 'video' && sel.c.kind !== 'sub') return sel.c;
  const c = at(seq.video[0], clamp(p.playhead, 0, seq.duration - 0.01)) || seq.video[0].clips[0];
  if (c) selectClip(c.id);
  return c;
}
function pickAudio() {
  const p = proj(), seq = activeSeq();
  const sel = p.selected && findClip(p.selected, seq);
  if (sel && sel.type === 'audio') return sel.c;
  const c = seq.audio[0].clips.find((x) => x.role === 'dialog') || seq.audio[0].clips[0];
  if (c) selectClip(c.id);
  return c;
}

// Removes [a, b) from every track except the music ones; later clips move back.
function rippleDelete(seq, a, b, keepAudio) {
  const d = b - a;
  const cut = (tk) => {
    const out = [];
    tk.clips.forEach((c) => {
      if (c.end <= a) { out.push(c); return; }
      if (c.start >= b) { c.start -= d; c.end -= d; out.push(c); return; }
      if (c.start < a) {
        const left = Object.assign(clone(c), { end: a });
        out.push(left);
      }
      if (c.end > b) {
        const right = Object.assign(clone(c), { id: uid('c'), start: a, end: c.end - d });
        right.src = (c.src || 0) + (b - c.start);
        if (c.words) right.words = c.words;
        out.push(right);
      }
    });
    tk.clips = out;
  };
  seq.video.forEach(cut);
  seq.audio.forEach((tk, i) => { if (keepAudio.indexOf(i) < 0) cut(tk); });
}

// The transcript's words in sequence time, through the dialog clips (so cuts are respected).
function wordsInSeq(seq, lng) {
  const data = WORDS[lng] || WORDS.he;
  const dialog = [];
  seq.audio.forEach((tk) => tk.clips.forEach((c) => {
    if (c.role === 'dialog' || c.kind === 'voice') dialog.push(c);
  }));
  const out = [], seen = {};
  data.words.forEach((w, i) => {
    const c = dialog.find((x) => w.s >= x.src - 1e-3 && w.s < x.src + (x.end - x.start));
    if (!c || seen[i]) return;
    seen[i] = 1;
    const shift = c.start - c.src;
    out.push({ t: w.t, s: +(w.s + shift).toFixed(3), e: +(Math.min(w.e + shift, c.end)).toFixed(3), p: w.p, seg: w.seg });
  });
  return out.sort((a, b) => a.s - b.s);
}

/* ---------- stills from the studio ---------- */

let studio = null;
function videoState(c, t) {
  const src = (c.src || 0) + (t - c.start);
  return { cam: c.cam || 'A', t: src, amp: amp(src), shake: c.shaky && !c.stab ? 1 : 0, zoom: c.stab ? (c.stabZoom || 1.06) : 1 };
}
function fallbackStill(w, h, label) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#2a2a2e'); grd.addColorStop(1, '#0b0b0c');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = '#9a9aa0';
  g.beginPath(); g.arc(w / 2, h * 0.42, h * 0.16, 0, Math.PI * 2); g.fill();
  g.fillRect(w / 2 - h * 0.24, h * 0.62, h * 0.48, h * 0.4);
  if (label) { g.fillStyle = '#fff'; g.font = `${Math.round(h / 12)}px Inter, Arial`; g.textAlign = 'center'; g.fillText(label, w / 2, h * 0.92); }
  return cv.toDataURL('image/jpeg', 0.85);
}
function still(o, w, h) {
  if (studio) try { return studio.still(o, w, h); } catch (e) { console.warn(e); }
  return fallbackStill(w || 960, h || 540);
}
function frameAtPlayhead(w = 960, h = 540) {
  const seq = activeSeq(), t = clamp(proj().playhead, 0, seq.duration - 0.01);
  const c = at(seq.video[0], t);
  return c ? still(Object.assign(videoState(c, t), { mode: 'full' }), w, h) : fallbackStill(w, h);
}

/* ---------- the panel's requests ---------- */

const HOSTCALLS = {
  async info() {
    const seq = activeSeq();
    const base = { fps: FPS, width: 1920, height: 1080, duration: seq.duration, name: nameOf(seq), seqId: seq.id, projectDir: PROJECT_DIR };
    return sim.host === 'AEFT'
      ? Object.assign(base, { host: 'AEFT', hasComp: true, workStart: 0, workDuration: seq.duration, selectedAudio: 1 })
      : Object.assign(base, { host: 'PPRO', hasSeq: true, inPoint: 0, outPoint: seq.duration, hasInOut: false });
  },
  async fonts() { return FONTS.map((f) => ({ ps: f.ps, family: f.family, style: f.style })); },
  async exportAudio(a, job) {
    await wait(450, job);
    return { path: 'C:\\Users\\Demo\\AppData\\Local\\Temp\\kol\\audio.aif', offset: 0, fps: FPS };
  },
  async timelineAudio() {
    const seq = activeSeq();
    const clips = [];
    seq.audio.forEach((tk, i) => tk.clips.forEach((c) => { if (!c.muted) clips.push({ track: i, start: c.start, end: c.end, src: c.src, path: PROJECT_DIR + '\\' + c.name }); }));
    return { seqId: seq.id, name: nameOf(seq), fps: FPS, offset: 0, clips, problems: [] };
  },
  async previewFrame() { return { url: frameAtPlayhead(960, 540) }; },
  async seek(a) { proj().playhead = clamp(+a.t || 0, 0, activeSeq().duration); dirty(); return true; },

  // After Effects: every subtitle a text layer, all under one null.
  async place(a, job) {
    const seq = activeSeq(), payload = a.json;
    if (!payload) throw new Error('no payload');
    const ti = freeTrack(seq.video, payload.subs[0].start, payload.subs[payload.subs.length - 1].end, 1, 'V');
    seq.video[ti].name = 'Kol ▸ Subtitles';
    for (let i = 0; i < payload.subs.length; i += 4) {
      payload.subs.slice(i, i + 4).forEach((s) => seq.video[ti].clips.push(subClip(s, payload)));
      renderTimeline();
      await wait(90, job);
    }
    tour.mark('place');
    sim.count.place++;
    return { count: payload.subs.length };
  },
  // Premiere: one graphic clip per subtitle, a few per call.
  async placeGraphics(a, job) {
    const seq = seqById(a.seqId), payload = a.json;
    if (!payload) throw new Error('no payload');
    const list = payload.subs.slice(a.from, a.to);
    let ti = a.track;
    if (ti < 0 || !seq.video[ti]) {
      const first = payload.subs[a.from], last = payload.subs[payload.subs.length - 1];
      ti = freeTrack(seq.video, first.start + (payload.offset || 0), last.end + (payload.offset || 0), Math.max(1, a.fromTrack || 1), 'V');
    }
    const n = Math.min(list.length, 3);
    list.slice(0, n).forEach((s) => seq.video[ti].clips.push(subClip(s, payload)));
    renderTimeline();
    await wait(110, job);
    if (a.from + n >= payload.subs.length) { tour.mark('place'); sim.count.place++; }
    return { count: n, track: ti, next: a.from + n };
  },
  async makeSubtitleSeq() { throw new Error('KOL_NO_MEDIA'); },
  async removePlaced(a) {
    (a.items || []).forEach((it) => {
      const seq = seqById(it.seqId), tk = seq.video[it.track];
      if (!tk) return;
      tk.clips = tk.clips.filter((c) => !(c.kind === 'sub' && it.starts.some((s) => Math.abs(s - c.start) < 0.05)));
    });
    renderTimeline();
    return true;
  },

  async placeMedia(a) {
    const seq = activeSeq();
    const t0 = clamp(proj().playhead, 0, seq.duration - 4);
    a.files.forEach((f, k) => {
      const s = t0 + k * 4;
      const ti = freeTrack(seq.video, s, s + 4, 1, 'V');
      seq.video[ti].clips.push(clip('image', s, s + 4, { name: f.split('/').pop(), path: f, fresh: true }));
    });
    renderTimeline();
    tour.mark('images');
    return { count: a.files.length };
  },
  async importImages(a) { return { count: a.files.length }; },
  async selectedMedia() {
    const p = proj(), seq = activeSeq();
    const sel = p.selected && findClip(p.selected, seq);
    const c = sel && sel.type === 'video' && sel.c.kind !== 'sub' ? sel.c : pickVideo();
    if (!c) throw new Error(tr('ed_err_select'));
    const isImg = c.kind === 'image' || c.kind === 'imageMatte';
    return {
      kind: isImg ? 'image' : 'video', nodeId: c.id, index: 1, full: true,
      path: c.path || PROJECT_DIR + '\\' + c.name, name: c.name, start: c.start, end: c.end
    };
  },
  async applyMatted(a) {
    const hit = findClip(a.nodeId);
    if (!hit) throw new Error(tr('ed_err_select'));
    const src = hit.c, seq = hit.seq;
    const isImg = src.kind === 'image' || src.kind === 'imageMatte';
    const kind = a.keep ? 'object' : (isImg ? 'imageMatte' : 'matte');
    const ti = freeTrack(seq.video, src.start, src.end, hit.i + 1, 'V');
    const name = String(a.path).split('/').pop();
    seq.video[ti].clips.push(Object.assign(clone(src), { id: uid('c'), kind, name, path: a.path, fresh: true }));
    if (!a.keep) src.hidden = true;
    renderTimeline();
    dirty();
    tour.mark(isImg ? 'images' : 'video');
    return true;
  },

  async selectedAudio() {
    const c = pickAudio(), seq = activeSeq();
    return { seqId: seq.id, clips: [{ nodeId: c.id, path: PROJECT_DIR + '\\' + c.name, name: c.name.replace(/\.[^.]+$/, ''), start: c.start, end: c.end, srcIn: c.src, group: 1, rank: 0 }] };
  },
  async placeIsolated(a) {
    const hit = findClip(a.nodeId);
    if (!hit) throw new Error('clip');
    const src = hit.c, seq = hit.seq;
    a.files.forEach((f) => {
      const ti = freeTrack(seq.audio, src.start, src.end, hit.i + 1, 'A');
      seq.audio[ti].clips.push(Object.assign(clone(src), {
        id: uid('c'), kind: 'voice', role: f.kind === 'music' ? 'music' : 'voice', name: f.path.split('/').pop(), fresh: true, muted: false
      }));
    });
    src.muted = true;
    renderTimeline();
    tour.mark('sound');
    return true;
  },
  async audioTrackList() {
    const seq = activeSeq();
    return { tracks: seq.audio.map((tk, i) => ({ index: i, name: tk.name, clips: tk.clips.length, muted: false })) };
  },
  async makeCutCopy(a) {
    const p = proj(), base = seqById(a.seqId);
    const copy = clone(base);
    copy.id = uid('seq');
    copy.edited = true;
    allClips(copy).forEach((x) => { x.c.id = uid('c'); });
    p.seqs.push(copy);
    p.active = copy.id;
    p.playhead = 0;
    renderTimeline();
    return { seqId: copy.id, name: nameOf(copy) };
  },
  async applyCuts(a, job) {
    const seq = seqById(a.seqId);
    const end = Math.min(a.cuts.length, a.from + 1);
    for (let i = a.from; i < end; i++) rippleDelete(seq, a.cuts[i].start, a.cuts[i].end, a.musicTracks || []);
    renderTimeline();
    await wait(260, job);
    return { next: end };
  },
  async finishCuts(a) {
    const seq = seqById(a.seqId);
    let len = 0;
    seq.video.forEach((tk) => tk.clips.forEach((c) => { len = Math.max(len, c.end); }));
    seq.duration = Math.max(1, len);
    seq.audio.forEach((tk) => tk.clips.forEach((c) => { c.end = Math.min(c.end, seq.duration); }));
    seq.audio.forEach((tk) => { tk.clips = tk.clips.filter((c) => c.end - c.start > 0.01); });
    renderTimeline();
    tour.mark('sound');
    return { duration: seq.duration };
  },

  async videoClips(a) {
    const seq = activeSeq();
    const list = a.selected ? [pickVideo()] : seq.video[0].clips;
    const clips = list.filter(Boolean).map((c) => ({
      nodeId: c.id, path: PROJECT_DIR + '\\' + c.name, name: c.name, start: c.start, end: c.end,
      src: c.src || 0, dur: c.end - c.start, speed: 1
    }));
    if (a.selected) sim.objClip = list[0];
    return { seqId: seq.id, playhead: proj().playhead, clips };
  },
  async applyStab(a, job) {
    const hit = findClip(a.nodeId);
    if (!hit) throw new Error('clip');
    const keys = (a.json && a.json.keys) || [];
    const total = Math.max(1, keys.length), next = Math.min(total, a.from + Math.ceil(total / 3));
    await wait(160, job);
    if (next >= total) {
      hit.c.stab = true;
      hit.c.stabZoom = (a.json && a.json.zoom) || 1.06;
      hit.c.thumb = null;
      renderTimeline();
      dirty();
      tour.mark('video');
    }
    return { base: { pos: [960, 540], rot: 0, scale: 100 }, next, total };
  },
  async clearStab(a) {
    const hit = findClip(a.nodeId);
    if (hit) { hit.c.stab = false; hit.c.thumb = null; }
    renderTimeline();
    dirty();
    return true;
  },
  async showClip(a) {
    const hit = findClip(a.nodeId);
    if (hit) { proj().playhead = hit.c.start + 0.5; selectClip(hit.c.id); dirty(); }
    return true;
  }
};

function subClip(s, payload) {
  const off = payload.offset || 0;
  return clip('sub', s.start + off, s.end + off, {
    text: s.text, words: (s.words || []).map((w) => ({ t: w.t, s: w.s + off, e: w.e + off })),
    look: payload.look, style: payload.style, name: s.text, fresh: true
  });
}

/* ---------- the engine (what Python does in the real plugin) ---------- */

async function progressRun(job, steps, ms, make) {
  for (let i = 1; i <= steps; i++) {
    await wait(ms, job);
    job.event(make(i / steps * 100, i));
  }
}

const ENGINE = {
  async check(a, job) {
    await wait(250, job);
    return { cuda_devices: 1, device: 'NVIDIA GeForce RTX 3060', models: { 'he-ivrit-turbo': true, 'multi-turbo': true, birefnet: true } };
  },

  async transcribe(a, job) {
    const seq = activeSeq();
    const lng = a.lang === 'en' ? 'en' : 'he';
    if (a.timeline) {
      job.event({ type: 'status', stage: 'mixing' });
      await progressRun(job, 4, 140, (pct) => ({ type: 'progress', stage: 'mixing', pct }));
    }
    job.event({ type: 'status', stage: 'loading' });
    await wait(650, job);
    job.event({ type: 'status', stage: 'loaded', device: 'cuda' });
    await wait(300, job);
    job.event({ type: 'status', stage: 'transcribing', duration: seq.duration });
    const words = wordsInSeq(seq, lng);
    const segs = WORDS[lng].segments;
    for (let i = 0; i < 12; i++) {
      await wait(230, job);
      const seg = segs[Math.min(segs.length - 1, Math.floor(i / 12 * segs.length))];
      job.event({ type: 'progress', pct: (i + 1) / 12 * 100, text: seg.text });
    }
    tour.mark('transcribe');
    sim.count.transcribe++;
    return { language: lng, duration: seq.duration, device: 'cuda', words, segments: segs, seconds: 3.8 };
  },

  async clipboard(a, job) {
    await wait(260, job);
    sim.pasteN++;
    const p = PROJECT_DIR + '\\Kol Images\\Kol paste ' + sim.pasteN + '.png';
    const url = studio ? studio.still({ mode: 'product' }, 1600, 1000, 'image/jpeg') : fallbackStill(1600, 1000, 'Kol');
    sim.media[p.toLowerCase()] = url;
    job.media[p] = url;
    return { source: 'bitmap', files: [{ path: p, kind: 'image', name: 'Kol paste ' + sim.pasteN + '.png', width: 1600, height: 1000 }] };
  },

  async removebg(a, job) {
    const isImg = /\.png$/i.test(String(a.out)) && !/\.mov$/i.test(String(a.out));
    job.event({ type: 'status', stage: 'loading' });
    await wait(500, job);
    job.event({ type: 'status', stage: 'loaded' });
    if (isImg) {
      await progressRun(job, 2, 260, (pct) => ({ type: 'progress', pct }));
      const url = studio ? studio.still({ mode: 'productCut' }, 1600, 1000) : fallbackStill(1600, 1000);
      sim.media[String(a.out).toLowerCase()] = url;
      job.media[a.out] = url;
      return { out: a.out, kind: 'image', device: 'cuda' };
    }
    const frames = Math.round(((a.end - a.start) || 9) * FPS);
    await progressRun(job, 10, 280, (pct) => ({ type: 'progress', pct, frame: Math.round(frames * pct / 100), frames, eta: (100 - pct) / 100 * 2.8 }));
    return { out: a.out, kind: 'video', device: 'cuda' };
  },

  async 'kol_fonts.py'() { return { fonts: FONTS }; },

  async 'kol_clipwatch.py'(a, job) {
    for (;;) await wait(1000, job); // runs until the switch is turned off
  },

  async 'kol_audio.py'(a, job) {
    const arg = (k) => { const i = a.argv.indexOf(k); return i >= 0 ? a.argv[i + 1] : null; };
    const name = arg('--name') || 'clip', want = arg('--want') || 'voice';
    const denoise = a.argv.indexOf('--denoise') >= 0, dereverb = a.argv.indexOf('--dereverb') >= 0;
    job.event({ type: 'status', stage: 'extract' });
    await wait(350, job);
    job.event({ type: 'status', stage: 'models' });
    await wait(450, job);
    const steps = 1 + (denoise ? 1 : 0) + (dereverb ? 1 : 0);
    let step = 1;
    await progressRun(job, 8, 170, (pct) => ({ type: 'progress', stage: 'separate', pct, step, steps, eta: (100 - pct) / 100 * 1.4 + (steps - 1) }));
    if (denoise) { step++; await progressRun(job, 4, 150, (pct) => ({ type: 'progress', stage: 'denoise', pct, step, steps })); }
    if (dereverb) { step++; await progressRun(job, 4, 150, (pct) => ({ type: 'progress', stage: 'dereverb', pct, step, steps })); }
    job.event({ type: 'status', stage: 'write' });
    await wait(250, job);
    const dir = PROJECT_DIR + '\\Kol Audio\\';
    const files = [];
    if (want !== 'music') files.push({ path: dir + name + ' – voice.wav', kind: 'voice' });
    if (want !== 'voice') files.push({ path: dir + name + ' – music.wav', kind: 'music' });
    return { type: 'done', files };
  },

  async 'kol_silence.py'(a, job) {
    const arg = (k, d) => { const i = a.argv.indexOf(k); return i >= 0 ? parseFloat(a.argv[i + 1]) : d; };
    const min = arg('--min-silence', 0.5), pad = arg('--pad', 0.15), long = arg('--long', 5);
    const seq = activeSeq();
    job.event({ type: 'status', stage: 'mixing' });
    await progressRun(job, 4, 140, (pct) => ({ type: 'progress', stage: 'mixing', pct }));
    job.event({ type: 'status', stage: 'detecting' });
    await wait(700, job);
    const words = wordsInSeq(seq, 'he');
    const cuts = [];
    const add = (a0, b0) => { if (b0 - a0 >= min) cuts.push({ start: +a0.toFixed(2), end: +b0.toFixed(2), long: b0 - a0 > long }); };
    if (words.length) {
      add(0, words[0].s - pad);
      for (let i = 1; i < words.length; i++) {
        const gap = words[i].s - words[i - 1].e;
        if (gap - 2 * pad >= min) add(words[i - 1].e + pad, words[i].s - pad);
      }
      add(words[words.length - 1].e + pad, seq.duration);
    }
    return { type: 'done', duration: seq.duration, cuts };
  },

  async 'kol_stab.py'(a, job) {
    const spec = a.job || { clips: [] };
    const out = [];
    for (let k = 0; k < spec.clips.length; k++) {
      const c = findClip(spec.clips[k].id);
      await progressRun(job, 4, 160, (pct) => ({ type: 'progress', clip: k, pct: (k + pct / 100) / spec.clips.length * 100 }));
      const shaky = c && c.c.shaky;
      if (spec.mode === 'scan') out.push({ id: spec.clips[k].id, level: shaky && !c.c.stab ? 'strong' : 'none' });
      else if (!shaky) out.push({ id: spec.clips[k].id, helps: false, reason: 'steady' });
      else out.push({ id: spec.clips[k].id, helps: true, zoom: spec.zoom ? 1.06 : 1, keys: Array.from({ length: 45 }, (x, i) => [i / FPS, 0, 0, 0]) });
    }
    return { type: 'done', clips: out };
  },

  async object(a, job) {
    if (a.cmd === 'open') {
      const c = sim.objClip || pickVideo();
      if (!sim.objLoaded) { job.event({ type: 'status', stage: 'loading' }); await wait(700, job); sim.objLoaded = true; }
      const st = videoState(c, c.start + clamp(a.at, 0, c.end - c.start - 0.01));
      sim.objFrame = { state: st, mask: studio ? await studio.maskPixels(st, 480, 270) : null };
      return { at: a.at, image: still(Object.assign({}, st, { mode: 'full' }), 960, 540) };
    }
    if (a.cmd === 'mask') {
      await wait(180, job);
      return { overlay: overlay(a.objects || []) };
    }
    if (a.cmd === 'track') {
      job.event({ type: 'status', stage: 'loading' });
      await wait(400, job);
      await progressRun(job, 3, 220, (pct) => ({ type: 'progress', stage: 'frames', pct }));
      await progressRun(job, 8, 260, (pct) => ({ type: 'progress', stage: 'track', pct, eta: (100 - pct) / 100 * 2 }));
      await progressRun(job, 2, 220, (pct) => ({ type: 'progress', stage: 'write', pct }));
      return { out: a.out };
    }
    throw new Error('object: ' + a.cmd);
  }
};

// The cut-out picker's highlight: the person when a click lands on them, else a soft area.
function overlay(objects) {
  const W = 480, H = 270;
  const region = document.createElement('canvas');
  region.width = W; region.height = H;
  const g = region.getContext('2d');
  const m = sim.objFrame && sim.objFrame.mask;
  const inside = (p) => {
    if (!m) return false;
    const x = Math.round(p[0] * (W - 1)), y = Math.round(p[1] * (H - 1));
    return m.data[(y * W + x) * 4 + 3] > 100;
  };
  objects.forEach((o) => {
    const pos = o.points.filter((p) => p[2]);
    if (pos.some(inside)) {
      const tmp = document.createElement('canvas');
      tmp.width = W; tmp.height = H;
      tmp.getContext('2d').putImageData(m, 0, 0);
      g.drawImage(tmp, 0, 0);
    }
    pos.filter((p) => !inside(p)).forEach((p) => {
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(p[0] * W, p[1] * H, 34, 0, Math.PI * 2); g.fill();
    });
    g.globalCompositeOperation = 'destination-out';
    o.points.filter((p) => !p[2]).forEach((p) => { g.beginPath(); g.arc(p[0] * W, p[1] * H, 26, 0, Math.PI * 2); g.fill(); });
    g.globalCompositeOperation = 'source-over';
  });
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const o2 = out.getContext('2d');
  [[-2, 0], [2, 0], [0, -2], [0, 2], [-1.5, -1.5], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5]].forEach(([dx, dy]) => o2.drawImage(region, dx, dy));
  o2.globalCompositeOperation = 'destination-out';
  o2.drawImage(region, 0, 0);
  o2.globalCompositeOperation = 'source-over';
  o2.globalAlpha = 0.42;
  o2.drawImage(region, 0, 0);
  return out.toDataURL('image/png');
}

/* ---------- messages from the panel ---------- */

const frame = $('kolPanel');
const running = {};

function reply(id, msg) {
  if (!frame.contentWindow) return;
  frame.contentWindow.postMessage(Object.assign({ kolSim: true, type: 'reply', id }, msg), '*');
}

async function onCall(m) {
  const job = running[m.id] = {
    cancelled: false,
    media: {},
    event(ev) { if (!job.cancelled) reply(m.id, { event: ev }); }
  };
  try {
    const fn = (m.kind === 'host' ? HOSTCALLS : ENGINE)[m.name];
    if (!fn) throw new Error('mock: ' + m.name);
    const data = await fn(m.args || {}, job);
    if (!job.cancelled) reply(m.id, { done: true, data, media: job.media });
    else reply(m.id, { error: 'cancelled' });
  } catch (e) {
    reply(m.id, { error: job.cancelled ? 'cancelled' : (e.message || String(e)) });
  }
  delete running[m.id];
}

window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || !d.kolSim || e.source !== frame.contentWindow) return;
  if (d.type === 'call') onCall(d);
  else if (d.type === 'cancel' && running[d.id]) running[d.id].cancelled = true;
  else if (d.type === 'ui') tour.ui(d);
  else if (d.type === 'answer' && answers[d.id]) { answers[d.id](d.data); delete answers[d.id]; }
  else if (d.type === 'ready') { $('app').classList.add('panel-ready'); tour.ready(); autoplay(); }
});

function tell(msg) {
  if (frame.contentWindow) frame.contentWindow.postMessage(Object.assign({ kolSim: true, type: 'do' }, msg), '*');
}

/* ---------- guided tour ---------- */

const tour = {
  done: {},
  el: $('tour'),
  steps: {
    transcribe: { view: 'subs', target: 'btnTranscribe' },
    style: { view: 'style', target: 'presetBar' },
    place: { view: 'subs', target: 'btnPlace' },
    play: { target: null },
    images: { view: 'images', target: 'btnPaste' },
    sound: { view: 'sound', target: 'sndGo' },
    video: { view: 'video', target: 'stabScan' }
  },
  mark(step) {
    $('app').classList.add('touched');
    if (this.done[step]) return;
    this.done[step] = true;
    const b = this.el && this.el.querySelector(`[data-step="${step}"]`);
    if (b) b.classList.add('done');
    this.hint();
    // on a phone the new subtitles land in the viewer, which is hidden behind the panel: flag it
    if (step === 'place' && $('app').classList.contains('show-panel')) paneSwitch.querySelector('[data-pane="main"]').classList.add('news');
  },
  ui(d) {
    if (d.view === 'style') this.mark('style');
  },
  ready() { this.hint(); },
  go(step) {
    if (step === 'auto') { runDemo(); return; }
    const s = this.steps[step];
    if (!s) return;
    if (step === 'play') { showPane('main'); play(true); return; }
    showPane('panel');
    if (s.view) tell({ action: 'view', view: s.view });
    if (s.target) setTimeout(() => tell({ action: 'point', target: s.target }), 260);
  },
  hint() {
    const order = ['transcribe', 'style', 'place', 'play'];
    const next = order.find((k) => !this.done[k]);
    const el = $('tourHint');
    if (el) el.textContent = next ? tr('tour_next_' + next) : tr('tour_next_more');
    this.el && this.el.querySelectorAll('[data-step]').forEach((b) => b.classList.toggle('next', b.getAttribute('data-step') === next));
  }
};
if (tour.el) {
  tour.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (b) tour.go(b.getAttribute('data-step'));
  });
}

/* ---------- phones: the viewer and the panel take turns ---------- */
// Below 735px the window is too narrow for both, so a switch (#paneSwitch) shows one at a time.
// The hidden one keeps its layout (css/site.css), so the demo can still find the panel's buttons;
// the demo and the tour switch to whichever side they are about to use. On wider screens the
// switch is hidden and the class does nothing.
const paneSwitch = $('paneSwitch');
const narrow = () => getComputedStyle(paneSwitch).display !== 'none';
function showPane(p) {
  const panel = p === 'panel';
  if ($('app').classList.contains('show-panel') === panel) return false;
  $('app').classList.toggle('show-panel', panel);
  paneSwitch.querySelectorAll('[data-pane]').forEach((b) => {
    b.classList.toggle('on', b.dataset.pane === p);
    if (b.dataset.pane === p) b.classList.remove('news');
  });
  return true;
}
paneSwitch.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pane]');
  if (b) showPane(b.dataset.pane);
});

/* ---------- monitor ---------- */

const monitor = $('monitor');
const canvas = $('studio');
const subsLayer = $('monSubs');
const imgLayer = $('monImages');
let needsDraw = true, monitorVisible = true;
function dirty() { needsDraw = true; }

function drawMonitor(now) {
  const p = proj(), seq = activeSeq();
  const t = clamp(p.playhead, 0, Math.max(0, seq.duration - 0.001));
  const w = monitor.clientWidth, h = Math.round(w * 9 / 16);

  // bottom to top: V1 (unless hidden), cut-outs, pictures, subtitles
  const base = at(seq.video[0], t);
  let matte = null;
  const pics = [], subs = [];
  seq.video.forEach((tk, i) => {
    const c = at(tk, t);
    if (!c || c.hidden) return;
    if (c.kind === 'matte') matte = c;
    if (c.kind === 'image' || c.kind === 'imageMatte') pics.push(c);
    if (c.kind === 'sub') subs.push(c);
  });
  const showBase = base && !base.hidden;
  monitor.classList.toggle('transparent', !showBase && !!matte);
  monitor.classList.toggle('empty', !showBase && !matte);
  const v = showBase ? base : matte;
  if (v && studio) {
    // idle: real time, so the host breathes and glances around even while paused
    studio.draw(Object.assign(videoState(v, t), { mode: showBase ? 'full' : 'subject', idle: (now || performance.now()) / 1000 }), w, h);
  }
  monitor.classList.toggle('no3d', !studio);

  drawPictures(pics);
  drawSubs(subs, t, w, h);
  $('tc').textContent = tc(t);
  $('tcDur').textContent = tc(seq.duration);
  placePlayhead();
}

let picKey = '';
function drawPictures(pics) {
  const key = pics.map((c) => c.id).join('|');
  if (key === picKey) return;
  picKey = key;
  imgLayer.innerHTML = '';
  pics.forEach((c) => {
    const img = document.createElement('img');
    img.alt = '';
    const k = String(c.path || '').replace(/\//g, '\\').toLowerCase();
    img.src = sim.media[k] || '';
    imgLayer.appendChild(img);
  });
}

// A subtitle clip drawn like Kol's own preview (look model: sizes in % of the frame / font).
let subKey = '';
function drawSubs(subs, t, w, h) {
  const c = subs[subs.length - 1];
  if (!c) { if (subKey) { subsLayer.innerHTML = ''; subKey = ''; } return; }
  const lk = c.look || {};
  const scale = w / 1920;
  const fontPx = 1080 * (lk.size || 4.6) / 100 * scale;
  const font = FONT_BY_PS[lk.font] || { family: /arial/i.test(lk.font || '') ? 'Arial' : (lk.font || 'Arial'), style: /bold/i.test(lk.font || '') ? 'Bold' : 'Regular' };
  const key = c.id + '|' + w;
  if (key !== subKey) {
    subKey = key;
    subsLayer.innerHTML = '';
    const holder = document.createElement('div');
    holder.className = 'sub-holder';
    const social = c.style === 'social';
    holder.style.left = (w * (lk.posX ?? 50) / 100) + 'px';
    const tx = lk.align === 'left' ? '0' : lk.align === 'right' ? '-100%' : '-50%';
    if (social) { holder.style.top = (h * (1 - (lk.posY ?? 28) / 100)) + 'px'; holder.style.transform = `translate(${tx}, -50%)`; }
    else { holder.style.bottom = (h * (lk.posY ?? 7) / 100) + 'px'; holder.style.transform = `translateX(${tx})`; }
    const inner = document.createElement('div');
    inner.className = 'sub-inner';
    if (lk.box) {
      inner.style.background = rgba(lk.boxColor, lk.boxOpacity / 100);
      inner.style.padding = `${fontPx * lk.boxPadY / 100}px ${fontPx * lk.boxPadX / 100}px`;
      inner.style.borderRadius = `${fontPx * lk.boxRadius / 100}px`;
    }
    // the text as edited in the panel; word timing only when the words still line up
    const words = String(c.text).trim().split(/\s+/);
    c.timed = c.words && c.words.length === words.length ? c.words : null;
    const layer = (stroke) => {
      const el = document.createElement('div');
      el.className = 'sub-text';
      el.dir = 'auto';
      el.style.fontFamily = `"${font.family}", Arial, sans-serif`;
      el.style.fontWeight = lk.bold ? 800 : weight(font.style);
      el.style.fontStyle = lk.italic ? 'italic' : 'normal';
      el.style.fontSize = fontPx + 'px';
      el.style.letterSpacing = ((lk.tracking || 0) / 1000) + 'em';
      el.style.lineHeight = lk.leading > 0 ? lk.leading / 100 : 1.2;
      el.style.textTransform = lk.caps ? 'uppercase' : 'none';
      el.style.textAlign = lk.align || 'center';
      words.forEach((wd, i) => {
        if (i) el.appendChild(document.createTextNode(' '));
        const s = document.createElement('span');
        s.textContent = wd;
        el.appendChild(s);
      });
      if (stroke) {
        el.style.webkitTextStroke = `${fontPx * lk.strokeWidth / 100}px ${lk.strokeColor}`;
        el.style.color = lk.strokeColor;
        el.classList.add('stroke');
      } else {
        el.style.color = lk.fill || '#fff';
        if (lk.shadow) {
          const rad = (lk.shadowAngle || 135) * Math.PI / 180, d = fontPx * (lk.shadowDistance || 4) / 100;
          el.style.textShadow = `${(Math.sin(rad) * d).toFixed(1)}px ${(-Math.cos(rad) * d).toFixed(1)}px ${(fontPx * (lk.shadowSoftness || 25) / 100 * 0.6).toFixed(1)}px ${rgba(lk.shadowColor || '#000', (lk.shadowOpacity || 80) / 100)}`;
        }
      }
      return el;
    };
    if (lk.stroke) inner.appendChild(layer(true));
    inner.appendChild(layer(false));
    holder.appendChild(inner);
    subsLayer.appendChild(holder);
  }
  // timing: entrance / exit, word reveal and the spoken-word highlight
  const holder = subsLayer.firstChild;
  const inner = holder.firstChild;
  const ai = lk.animIn || {}, ao = lk.animOut || {};
  const into = t - c.start, left = c.end - t;
  let op = 1, sc = 1, dy = 0;
  if (ai.type && ai.type !== 'none' && ai.by !== 'word' && into < (ai.dur || 0.25)) {
    const k = clamp(into / (ai.dur || 0.25), 0, 1);
    op = k;
    if (ai.type === 'pop' || ai.type === 'scale' || ai.type === 'zoom') sc = 0.6 + 0.4 * (1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2));
    if (ai.type === 'slide' || ai.type === 'rise' || ai.type === 'move') dy = (1 - k) * fontPx * 0.6;
  }
  if (ao.type && ao.type !== 'none' && left < (ao.dur || 0.2)) op = Math.min(op, clamp(left / (ao.dur || 0.2), 0, 1));
  inner.style.opacity = op;
  inner.style.transform = `translateY(${dy}px) scale(${sc})`;
  const cur = c.timed ? c.timed.findIndex((x) => t >= x.s && t < x.e) : -1;
  const byWord = ai.by === 'word' && ai.type !== 'none';
  inner.querySelectorAll('.sub-text').forEach((el) => {
    const stroke = el.classList.contains('stroke');
    el.querySelectorAll('span').forEach((s, i) => {
      const w = c.timed && c.timed[i];
      s.style.visibility = byWord && w && t < w.s ? 'hidden' : '';
      if (!stroke) s.style.color = lk.highlight && i === cur ? lk.highlightColor : '';
    });
  });
}

/* ---------- playback ---------- */

let playing = false, last = 0;
function play(on) {
  playing = on === undefined ? !playing : on;
  const p = proj(), seq = activeSeq();
  if (playing && p.playhead >= seq.duration - 0.05) p.playhead = 0;
  $('app').classList.toggle('playing', playing);
  $('tPlay').setAttribute('aria-label', playing ? tr('ed_pause') : tr('ed_play'));
  if (playing) tour.mark('play');
  last = performance.now();
}
$('tPlay').addEventListener('click', () => play());
$('tStart').addEventListener('click', () => { proj().playhead = 0; dirty(); });
// Space plays / pauses after a click in the editor (never while the page is just being scrolled).
let appActive = false;
document.addEventListener('pointerdown', (e) => { appActive = $('app').contains(e.target); });
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || !appActive || !monitorVisible) return;
  if (/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return;
  e.preventDefault();
  play();
});

let lastIdle = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!monitorVisible) return;
  const p = proj(), seq = activeSeq();
  if (playing) {
    p.playhead += dt;
    if (p.playhead >= seq.duration) { p.playhead = seq.duration; play(false); }
    needsDraw = true;
  }
  // paused: the studio stays alive at ~30 fps
  if (studio && !playing && !reduceMotion && now - lastIdle > 33) needsDraw = true;
  if (needsDraw) { lastIdle = now; drawMonitor(now); needsDraw = false; }
}
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- timeline ---------- */

const tlBody = $('tlBody'), tlHeads = $('tlHeads'), tlTabs = $('tlTabs'), lanes = $('tlLanes'), ruler = $('tlRuler'), playheadEl = $('tlPlayhead');

function renderTabs() {
  const p = proj();
  tlTabs.innerHTML = '';
  p.seqs.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-tab' + (s.id === p.active ? ' on' : '');
    b.textContent = nameOf(s);
    b.addEventListener('click', () => { p.active = s.id; p.playhead = Math.min(p.playhead, s.duration); renderTimeline(); dirty(); });
    tlTabs.appendChild(b);
  });
}

function renderRuler(seq) {
  ruler.innerHTML = '';
  const step = seq.duration > 40 ? 10 : 5;
  for (let s = 0; s <= seq.duration + 0.001; s += 1) {
    const tick = document.createElement('i');
    tick.className = s % step === 0 ? 'major' : '';
    tick.style.left = (s / seq.duration * 100) + '%';
    if (s % step === 0) tick.dataset.label = tc(s).slice(3, 8);
    ruler.appendChild(tick);
  }
}

function waveform(cv, c, seq) {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.fillStyle = c.muted ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.78)';
  const dur = c.end - c.start;
  for (let x = 0; x < w; x += 3) {
    const src = (c.src || 0) + x / w * dur;
    let v;
    if (c.role === 'music') v = 0.22 + 0.12 * Math.abs(Math.sin(src * 7.1)) + 0.08 * Math.abs(Math.sin(src * 2.3));
    else if (c.kind === 'voice') v = amp(src) * (0.6 + 0.4 * Math.abs(Math.sin(src * 31)));
    else v = Math.max(amp(src) * (0.55 + 0.45 * Math.abs(Math.sin(src * 29))), 0.1 + 0.06 * Math.abs(Math.sin(src * 13)));
    const bh = Math.max(1, v * (h - 6));
    g.fillRect(x, (h - bh) / 2, 2, bh);
  }
}

function thumbFor(c) {
  if (c.thumb || !studio) return c.thumb;
  const mid = (c.end - c.start) / 2;
  c.thumb = studio.still(Object.assign(videoState(c, c.start + mid), { shake: 0, mode: c.kind === 'matte' ? 'subject' : 'full' }), 192, 108, 'image/jpeg');
  return c.thumb;
}

function renderTimeline() {
  const p = proj(), seq = activeSeq();
  renderTabs();
  renderRuler(seq);
  $('seqName').textContent = nameOf(seq);
  $('appTitle').textContent = (sim.host === 'AEFT' ? 'After Effects' : 'Premiere Pro') + ' — ' + nameOf(seq);
  dirty();
  tlHeads.innerHTML = '';
  lanes.innerHTML = '';
  const rows = [];
  for (let i = seq.video.length - 1; i >= 0; i--) rows.push({ tk: seq.video[i], type: 'video', i });
  seq.audio.forEach((tk, i) => rows.push({ tk, type: 'audio', i }));
  rows.forEach((r) => {
    const head = document.createElement('div');
    head.className = 'tl-head ' + r.type + (r.type === 'video' && r.i === 0 ? ' tall' : '');
    const nm = document.createElement('b');
    nm.textContent = sim.host === 'AEFT' && r.tk.name.startsWith('Kol') ? r.tk.name : (sim.host === 'AEFT' ? (r.type === 'video' ? tr('ed_layer') + ' ' + (r.i + 1) : r.tk.name) : r.tk.name);
    head.appendChild(nm);
    tlHeads.appendChild(head);

    const lane = document.createElement('div');
    lane.className = 'tl-lane ' + r.type + (r.type === 'video' && r.i === 0 ? ' tall' : '');
    r.tk.clips.forEach((c) => {
      const el = document.createElement('div');
      el.className = 'tl-clip k-' + c.kind + (c.role ? ' r-' + c.role : '') + (c.id === p.selected ? ' sel' : '') + (c.hidden ? ' off' : '') + (c.muted ? ' muted' : '') + (c.fresh ? ' fresh' : '');
      el.style.left = (c.start / seq.duration * 100) + '%';
      el.style.width = Math.max(0.2, (c.end - c.start) / seq.duration * 100) + '%';
      el.title = c.name || '';
      if (c.fresh) { el.style.animationDelay = (Math.random() * 0.12).toFixed(2) + 's'; c.fresh = false; }
      const label = document.createElement('span');
      label.className = 'tl-name';
      label.textContent = c.kind === 'sub' ? c.text : c.name;
      label.dir = 'auto';
      if (c.kind === 'video' || c.kind === 'matte' || c.kind === 'object') {
        const th = thumbFor(c);
        if (th) el.style.backgroundImage = `url("${th}")`;
      }
      if (c.kind === 'image' || c.kind === 'imageMatte') {
        const u = sim.media[String(c.path || '').replace(/\//g, '\\').toLowerCase()];
        if (u) el.style.backgroundImage = `url("${u}")`;
      }
      el.appendChild(label);
      if (c.stab) { const fx = document.createElement('em'); fx.className = 'fx'; fx.textContent = 'fx'; el.appendChild(fx); }
      if (r.type === 'audio') {
        const cv = document.createElement('canvas');
        el.appendChild(cv);
        requestAnimationFrame(() => waveform(cv, c, seq));
      }
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); selectClip(c.id); });
      lane.appendChild(el);
    });
    lanes.appendChild(lane);
  });
  placePlayhead();
}

function placePlayhead() {
  const seq = activeSeq();
  playheadEl.style.left = (clamp(proj().playhead, 0, seq.duration) / seq.duration * 100) + '%';
}

// Click or drag on the ruler / empty lane space to move the playhead.
(function scrub() {
  let drag = false;
  const area = $('tlScroll');
  function to(e) {
    const r = ruler.getBoundingClientRect();
    proj().playhead = clamp((e.clientX - r.left) / r.width, 0, 1) * activeSeq().duration;
    placePlayhead();
    dirty();
  }
  area.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tl-clip')) return;
    drag = true;
    area.setPointerCapture(e.pointerId);
    if (e.target.closest('.tl-lane') && !e.target.closest('.tl-clip')) { proj().selected = null; renderTimeline(); }
    to(e);
  });
  area.addEventListener('pointermove', (e) => { if (drag) to(e); });
  area.addEventListener('pointerup', () => { drag = false; });
  area.addEventListener('pointercancel', () => { drag = false; });
})();

/* ---------- auto demo: a cursor drives the real panel ---------- */

const ghost = $('ghost');
const answers = {};
let askN = 0, demo = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Where a control inside the panel is, or press it (panel/sim/bridge.js answers).
function askPanel(msg) {
  return new Promise((resolve) => {
    const id = 'q' + (++askN);
    answers[id] = resolve;
    tell(Object.assign({ id }, msg));
    setTimeout(() => { if (answers[id]) { delete answers[id]; resolve(null); } }, 1500);
  });
}

function stillRunning() { if (!demo || demo.stopped) throw new Error('stopped'); }

function moveGhost(x, y, ms) {
  ghost.style.transitionDuration = ms + 'ms';
  ghost.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  return sleep(ms + 40);
}

// Glides to a control (scrolling the page when it's out of view); target: { panel: selector } or { page: element }
async function pointAt(target, depth = 0) {
  stillRunning();
  if (narrow() && showPane(target.panel ? 'panel' : 'main')) await sleep(380);
  let r;
  if (target.panel) {
    const f = frame.getBoundingClientRect();
    const inner = await askPanel({ action: 'rect', selector: target.panel });
    if (!inner) return false;
    r = { x: f.left + inner.x, y: f.top + inner.y, w: inner.w, h: inner.h };
  } else {
    const b = target.page.getBoundingClientRect();
    r = { x: b.left, y: b.top, w: b.width, h: b.height };
  }
  const cy = r.y + r.h / 2;
  if ((cy < 90 || cy > innerHeight - 70) && depth < 2 && !demo.quiet) {
    window.scrollBy({ top: cy - innerHeight / 2, behavior: 'smooth' });
    await sleep(650);
    return pointAt(target, depth + 1);
  }
  const app = $('app').getBoundingClientRect();
  const x = r.x - app.left + r.w / 2, y = r.y - app.top + r.h / 2;
  const d = Math.hypot(x - (demo.x || 0), y - (demo.y || 0));
  demo.x = x; demo.y = y;
  await moveGhost(x, y, Math.min(1100, 380 + d * 0.9));
  return true;
}

async function press(target) {
  if (!(await pointAt(target))) return false;
  stillRunning();
  ghost.classList.add('down');
  await sleep(170);
  ghost.classList.remove('down');
  if (target.panel) await askPanel({ action: 'click', selector: target.panel });
  else target.page.click();
  return true;
}

async function until(fn, ms) {
  const t0 = performance.now();
  while (!fn()) {
    stillRunning();
    if (performance.now() - t0 > ms) return false;
    await sleep(150);
  }
  return true;
}

function setDemoUI(on) {
  $('app').classList.toggle('demo', on);
  ghost.classList.toggle('on', on);
  document.querySelectorAll('[data-step="auto"]').forEach((b) => b.classList.toggle('running', on));
  document.body.classList.add('demo-seen');
}

// quiet: the demo that starts by itself; it never moves the page, wherever the reader has scrolled
async function runDemo({ quiet = false } = {}) {
  if (demo) { demo.stopped = true; return; }
  demo = { stopped: false, quiet };
  setDemoUI(true);
  try {
    if (!quiet) {
      $('app').scrollIntoView({ behavior: 'smooth', block: 'start' });
      await sleep(700);
    }
    play(false);
    const box = $('app').getBoundingClientRect();
    demo.x = box.width * 0.4; demo.y = box.height * 0.3;
    await moveGhost(demo.x, demo.y, 0);
    tell({ action: 'view', view: 'subs' });
    await sleep(450);

    let n = sim.count.transcribe;
    await press({ panel: '#btnTranscribe' });
    await until(() => sim.count.transcribe > n, 20000);
    await sleep(900);

    await press({ panel: '#viewTabs [data-v="style"]' });
    await sleep(700);
    await press({ panel: '#styleTabs [data-v="social"]' });
    await sleep(1100);
    await press({ panel: '#presetBar .chip-btn:nth-child(2)' });
    await sleep(1300);

    await press({ panel: '#viewTabs [data-v="subs"]' });
    await sleep(600);
    n = sim.count.place;
    await press({ panel: '#btnPlace' });
    await until(() => sim.count.place > n, 25000);
    await sleep(600);

    await press({ page: $('tStart') });
    await sleep(250);
    await press({ page: $('tPlay') });
    await until(() => !playing, 32000);
  } catch (e) {
    if (e.message !== 'stopped') console.warn(e);
  }
  demo = null;
  setDemoUI(false);
}

// A real press anywhere in the editor takes over from the demo.
document.addEventListener('pointerdown', (e) => {
  if (!demo || !e.isTrusted || e.target.closest('[data-step="auto"]')) return;
  if ($('app').contains(e.target)) demo.stopped = true;
}, true);
$('monCta').addEventListener('click', () => runDemo());

// The page opens on the demo: it starts by itself once the panel is ready and the window is on
// screen. Only once, never over the reader's own clicks, and not for reduced motion.
let autoplayed = false, appInView = false;
function autoplay() {
  if (autoplayed || reduceMotion || demo || !appInView) return;
  if (!$('app').classList.contains('panel-ready') || $('app').classList.contains('touched')) return;
  autoplayed = true;
  setTimeout(() => { if (!demo && !$('app').classList.contains('touched')) runDemo({ quiet: true }); }, 900);
}
new IntersectionObserver((es) => { appInView = es[0].isIntersecting; autoplay(); }, { threshold: 0.3 }).observe($('app'));

/* ---------- host switch, reset ---------- */

function panelSrc() { return 'panel/index.html' + (sim.host === 'PPRO' ? '?host=ppro' : ''); }

function setHost(h) {
  if (h === sim.host) return;
  sim.host = h;
  play(false);
  $('app').dataset.host = h;
  $('app').classList.remove('panel-ready');
  document.querySelectorAll('#hostSwitch button').forEach((b) => b.classList.toggle('on', b.dataset.host === h));
  frame.src = panelSrc();
  renderTimeline();
  dirty();
}
document.querySelectorAll('#hostSwitch button').forEach((b) => b.addEventListener('click', () => setHost(b.dataset.host)));
$('simReset').addEventListener('click', () => {
  play(false);
  sim.projects = {};
  tour.done = {};
  document.querySelectorAll('#tour [data-step]').forEach((b) => b.classList.remove('done'));
  tour.hint();
  renderTimeline();
  dirty();
  tell({ action: 'reset' });
});

onLang(() => { renderTimeline(); tour.hint(); });

/* ---------- start ---------- */

// Each visit starts clean: no subtitles left from last time.
try {
  Object.keys(localStorage).forEach((k) => { if (/^kol\.(session|stab)/.test(k)) localStorage.removeItem(k); });
} catch (e) {}

async function start() {
  try {
    const [he, en] = await Promise.all(['he', 'en'].map((l) => fetch('panel/sim/words-' + l + '.json').then((r) => r.json())));
    WORDS = { he, en };
  } catch (e) {
    console.warn('transcripts', e);
    WORDS = { he: { words: [], segments: [{ text: '' }] }, en: { words: [], segments: [{ text: '' }] } };
  }
  buildEnvelope();
  renderTimeline();
  frame.src = panelSrc();

  new IntersectionObserver((es) => { monitorVisible = es[0].isIntersecting; if (!monitorVisible) play(false); }, { rootMargin: '120px' }).observe($('app'));
  if (window.ResizeObserver) new ResizeObserver(() => { subKey = ''; dirty(); renderTimeline(); }).observe(monitor);
  requestAnimationFrame(loop);

  try {
    const mod = await import('./studio.js');
    studio = mod.createStudio(canvas);
    monitor.classList.add('ready');
    window.dispatchEvent(new CustomEvent('kol:studio', { detail: studio }));
    allClips(activeSeq()).forEach((x) => { x.c.thumb = null; });
    renderTimeline();
    dirty();
  } catch (e) {
    console.warn('3D studio unavailable', e);
    monitor.classList.add('no3d');
  }
}
start();
