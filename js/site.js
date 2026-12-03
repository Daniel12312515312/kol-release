/*
 * The page: language, the bar, reveals and highlighter strokes, counters, the feature tiles (each a
 * small slice of the real thing that plays only while it's on screen), the questions, and the
 * simulator (editor.js), which loads right after the page has drawn: it is the hero.
 */
import { t, setLang, lang, onLang } from './i18n.js';

const $ = (id) => document.getElementById(id);
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* language */
$('langBtn').addEventListener('click', () => setLang(lang() === 'he' ? 'en' : 'he'));

/* the bar gets a hairline once the page moves */
const bar = $('top');
const onScroll = () => bar.classList.toggle('scrolled', scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* the bar marks the section you're in: whichever crosses the middle of the screen */
const navLinks = [...document.querySelectorAll('.top-links a')];
const sectionObs = new IntersectionObserver((es) => {
  es.forEach((e) => {
    if (!e.isIntersecting) return;
    navLinks.forEach((a) => {
      const on = a.getAttribute('href') === '#' + e.target.id;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  });
}, { rootMargin: '-50% 0px -50% 0px' });
document.querySelectorAll('main > section').forEach((s) => sectionObs.observe(s));

/* reveals (staggered within a group) and highlighter strokes, once each */
const seen = new IntersectionObserver((es) => {
  es.forEach((e) => {
    if (!e.isIntersecting) return;
    const el = e.target;
    if (el.classList.contains('rv')) {
      const sibs = [...el.parentElement.children].filter((c) => c.classList.contains('rv'));
      el.style.transitionDelay = Math.min(0.32, sibs.indexOf(el) * 0.07) + 's';
    }
    el.classList.add('on');
    seen.unobserve(el);
  });
}, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
function watch() { document.querySelectorAll('.rv:not(.on), mark:not(.on)').forEach((el) => seen.observe(el)); }
watch();
// switching language rebuilds the headings, and their marks with them: the ones already read
// are drawn at once, the rest wait to be scrolled to
onLang(() => {
  document.querySelectorAll('mark:not(.on)').forEach((m) => { if (m.getBoundingClientRect().top < innerHeight) m.classList.add('on'); });
  watch();
});

/* numbers count up once */
const countObs = new IntersectionObserver((es) => {
  es.forEach((e) => {
    if (!e.isIntersecting) return;
    const el = e.target, to = parseFloat(el.dataset.to), dec = +(el.dataset.dec || 0);
    countObs.unobserve(el);
    if (reduce) { el.textContent = to.toFixed(dec); return; }
    const t0 = performance.now(), dur = 1500;
    (function tick(now) {
      const k = Math.min(1, (now - t0) / dur), v = to * (1 - Math.pow(1 - k, 4));
      el.textContent = v.toFixed(dec);
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  });
}, { threshold: 0.6 });
document.querySelectorAll('.count').forEach((el) => { el.textContent = (0).toFixed(+(el.dataset.dec || 0)); countObs.observe(el); });

/* ---------- feature tiles ---------- */
// a faint light follows the mouse inside each tile and along its edge; the tiles never move
document.querySelectorAll('.tile').forEach((tile) => {
  tile.addEventListener('pointermove', (e) => {
    const r = tile.getBoundingClientRect();
    tile.style.setProperty('--mx', `${e.clientX - r.left}px`);
    tile.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
});

// each tile plays only while it is on screen (CSS animations hang on .play; the JS ones check it)
const playObs = new IntersectionObserver((es) => {
  es.forEach((e) => e.target.classList.toggle('play', e.isIntersecting && !reduce));
}, { threshold: 0.3 });
document.querySelectorAll('[data-play]').forEach((el) => playObs.observe(el));
const playing = (el) => el.closest('[data-play]').classList.contains('play') && !document.hidden;

// waveforms: the same made-up speech every time (a seeded random), drawn as bars
function rand(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
const SPEECH = [[0.03, 0.2], [0.26, 0.47], [0.53, 0.69], [0.76, 0.96]];
const inSpeech = (k) => SPEECH.some(([a, b]) => k >= a && k <= b);
function bars(el, n, height, cls) {
  el.textContent = '';
  const r = rand(n * 7 + 3);
  for (let i = 0; i < n; i++) {
    const b = document.createElement('i');
    const h = height(i / (n - 1), r);
    b.style.setProperty('--h', Math.max(4, Math.min(100, h)).toFixed(1) + '%');
    if (cls) { const c = cls(i / (n - 1)); if (c) b.className = c; }
    el.append(b);
  }
}
const voice = (k, r) => (inSpeech(k) ? 30 + 62 * Math.abs(Math.sin(k * 61)) * (0.55 + 0.45 * r()) : 0);
bars($('trWave'), 96, (k, r) => (inSpeech(k) ? voice(k, r) : 8 + 6 * r()));
bars($('tlAud'), 120, (k, r) => (inSpeech(k) ? 25 + 55 * r() : 8 + 6 * r()));
bars($('sndIn'), 104, (k, r) => Math.max(voice(k, r), 26 + 26 * r()));
bars($('sndOut'), 104, (k, r) => (inSpeech(k) ? voice(k, r) : 4), (k) => (inSpeech(k) ? '' : 'q'));
const sizeScan = () => document.querySelectorAll('.snd-wave').forEach((w) => w.style.setProperty('--sw', w.clientWidth + 'px'));
sizeScan();
window.addEventListener('resize', sizeScan, { passive: true });

/* 1. the transcript: every word lights up as it is said; the unsure word stays flagged */
const TR_TIMES = [1.2, 3.84, 6.1, 8.92];
const WORD = 0.42; // seconds per word, for the clock
let trWords = [];
function fmt(s) {
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `00:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
}
function buildTranscript() {
  const ol = $('trLines');
  ol.textContent = '';
  trWords = [];
  TR_TIMES.forEach((t0, li) => {
    const row = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = fmt(t0);
    const p = document.createElement('p');
    t('tr_l' + (li + 1)).split(/\s+/).forEach((w, k) => {
      if (k) p.append(' ');
      const flag = /^\[(.+)\](\W*)$/.exec(w);
      const s = document.createElement('span');
      s.className = 'w';
      if (flag) {                            // the unsure word: underlined, then its badge
        const u = document.createElement('span');
        u.className = 'flag';
        u.textContent = flag[1];
        const em = document.createElement('em');
        em.textContent = t('tr_flag');
        s.append(u, flag[2], em);
      } else s.textContent = w;
      p.append(s);
      trWords.push({ el: s, row, at: t0 + k * WORD });
    });
    row.append(time, p);
    ol.append(row);
  });
  if (reduce) trWords.forEach((w) => w.el.classList.add('said'));
}
buildTranscript();
onLang(buildTranscript);
(function karaoke() {
  if (reduce) return;
  const waveBars = [...$('trWave').children];
  const clock = $('trClock'), tile = $('trLines');
  let i = 0;
  const step = () => {
    if (!playing(tile)) { setTimeout(step, 400); return; }
    if (i >= trWords.length) {             // a breath at the end, then from the top
      setTimeout(() => {
        trWords.forEach((w) => w.el.classList.remove('said', 'now'));
        trWords.forEach((w) => w.row.classList.remove('cur'));
        waveBars.forEach((b) => b.classList.remove('on'));
        i = 0;
        step();
      }, 2600);
      return;
    }
    const w = trWords[i];
    trWords.forEach((x, j) => { x.el.classList.toggle('now', j === i); if (j < i) x.el.classList.add('said'); });
    trWords.forEach((x) => x.row.classList.toggle('cur', x.row === w.row));
    clock.textContent = fmt(w.at);
    const upto = Math.round(((i + 1) / trWords.length) * waveBars.length);
    waveBars.forEach((b, j) => b.classList.toggle('on', j < upto));
    i++;
    setTimeout(step, i < trWords.length && trWords[i].row !== w.row ? 900 : 380);
  };
  step();
})();

/* 2. looks: the panel's built-in styles, drawn the way its preview draws them, one after another */
// The values of panel/js/style.js (BUILTIN, over the classic or the social style): fill, outline
// (in em: % of the font size), shadow opacity, box colour/opacity/radius, and the spoken word's colour.
const LOOKS = [
  { fill: '#FFFFFF', shadow: 0.8 },
  { fill: '#FFFFFF', box: ['0, 0, 0', 0.7, 0.12] },
  { fill: '#FFFFFF', stroke: 0.1, shadow: 0.45 },
  { fill: '#FFE94D', shadow: 0.9 },
  { social: true, fill: '#FFFFFF', stroke: 0.14, shadow: 0.55, hl: '#FFD60A' },
  { social: true, fill: '#FFFFFF', stroke: 0.14, shadow: 0.55, hl: '#3DFF8B' },
  { social: true, fill: '#FFFFFF', box: ['255, 59, 127', 1, 0.35], hl: '#FFE94D' },
];
let looks = [], lookAt = 0;
function buildLooks() {
  const frame = $('lkFrame'), dots = $('lkDots');
  const words = t('ls_sample').split(/\s+/);
  frame.textContent = '';
  dots.textContent = '';
  looks = LOOKS.map((L) => {
    const line = document.createElement('span');
    line.className = 'line';
    line.style.color = L.fill;
    if (L.stroke) { line.style.webkitTextStroke = `${L.stroke}em #000`; line.style.paintOrder = 'stroke fill'; }
    if (L.box) Object.assign(line.style, { background: `rgba(${L.box[0]}, ${L.box[1]})`, padding: '.16em .33em', borderRadius: `${L.box[2]}em` });
    const spans = words.map((w, k) => {
      if (k) line.append(' ');
      const s = document.createElement('span');
      s.className = 'w';
      s.textContent = w;
      line.append(s);
      return s;
    });
    const sub = document.createElement('p');
    sub.className = 'sub' + (L.social ? ' social' : '');
    sub.dir = lang() === 'he' ? 'rtl' : 'ltr';
    if (L.shadow) sub.style.textShadow = `0 .05em .14em rgba(0, 0, 0, ${L.shadow})`;
    sub.append(line);
    frame.append(sub);
    dots.append(document.createElement('i'));
    return { L, sub, spans };
  });
  showLook(lookAt);
}
function showLook(i) {
  lookAt = i;
  looks.forEach((x, j) => x.sub.classList.toggle('on', j === i));
  [...$('lkDots').children].forEach((d, j) => d.classList.toggle('on', j === i));
  const L = LOOKS[i];
  $('lkName').textContent = `${t('ls_' + (i + 1))} · ${t(L.social ? 'ls_social' : 'ls_classic')}`;
}
buildLooks();
onLang(buildLooks);
(function cycleLooks() {
  if (reduce) return;
  let word = 0, ticks = 0;
  setInterval(() => {
    if (!playing($('lkFrame'))) return;
    const cur = looks[lookAt];
    if (cur && cur.L.hl) {                  // the social looks colour the word being said
      word = (word + 1) % cur.spans.length;
      cur.spans.forEach((s, j) => { s.style.color = j === word ? cur.L.hl : ''; });
    }
    if (++ticks % 7 === 0) { word = 0; showLook((lookAt + 1) % looks.length); }
  }, 380);
})();

/* ---------- questions: answers slide open and shut ---------- */
document.querySelectorAll('.qa details').forEach((d) => {
  const sum = d.querySelector('summary'), p = d.querySelector('p');
  const ans = document.createElement('div');
  ans.className = 'ans';
  p.before(ans);
  ans.append(p);
  sum.addEventListener('click', (e) => {
    if (reduce || !ans.animate) return;
    e.preventDefault();
    if (d.dataset.busy) return;
    d.dataset.busy = '1';
    const opening = !d.open;
    d.open = true;
    d.classList.toggle('shutting', !opening);
    const h = ans.scrollHeight;
    const frames = [{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }];
    ans.animate(opening ? frames : frames.reverse(), { duration: 420, easing: 'cubic-bezier(.2, .7, .2, 1)' }).onfinish = () => {
      if (!opening) d.open = false;
      d.classList.remove('shutting');
      delete d.dataset.busy;
    };
  });
});

/* ---------- the simulator: the hero, loaded as soon as the page has drawn ---------- */
// The fonts of the panel's subtitle styles come with it: only the demo monitor draws them.
const SIM_FONTS = 'https://fonts.googleapis.com/css2?family=Heebo:wght@800;900&family=Frank+Ruhl+Libre:wght@400;700&family=Rubik:wght@400;700;900&family=Assistant:wght@400;800&family=Secular+One&family=Suez+One&family=Varela+Round&display=swap';
let simLoading = false;
const loadSim = () => {
  if (simLoading) return;
  simLoading = true;
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = SIM_FONTS;
  document.head.appendChild(fonts);
  import('./editor.js').catch((e) => console.warn('simulator unavailable', e));
};
// after the first paint, or soon anyway (a tab opened in the background doesn't paint)
requestAnimationFrame(loadSim);
setTimeout(loadSim, 400);
