/*
 * The page: language, the bar, reveals and highlighter strokes, counters, the light under the mouse,
 * the feature cards' glow, the copy button, and the simulator (editor.js), which loads right
 * after the page has drawn: it is the hero.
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
      el.style.transitionDelay = Math.min(0.3, sibs.indexOf(el) * 0.06) + 's';
    }
    el.classList.add('on');
    seen.unobserve(el);
  });
}, { threshold: 0.2, rootMargin: '0px 0px -40px 0px' });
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
    const t0 = performance.now(), dur = 1400;
    (function tick(now) {
      const k = Math.min(1, (now - t0) / dur), v = to * (1 - Math.pow(1 - k, 4));
      el.textContent = v.toFixed(dec);
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  });
}, { threshold: 0.6 });
document.querySelectorAll('.count').forEach((el) => { el.textContent = '0'; countObs.observe(el); });

/* ---------- a soft light that trails the mouse ---------- */
(function spotlight() {
  const spot = $('spot');
  if (reduce || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let x = innerWidth / 2, y = innerHeight / 3, tx = x, ty = y, raf = 0;
  const tick = () => {
    x += (tx - x) * 0.14;
    y += (ty - y) * 0.14;
    spot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(tick) : 0;
  };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX;
    ty = e.clientY;
    if (!spot.classList.contains('on')) { x = tx; y = ty; tick(); spot.classList.add('on'); }
    if (!raf) raf = requestAnimationFrame(tick);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => spot.classList.remove('on'));
})();

/* ---------- feature cards: a yellow glow under the mouse ---------- */
// The cards themselves stay still.
document.querySelectorAll('.card').forEach((card) => {
  card.addEventListener('pointermove', (e) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
});

/* ---------- looks: the panel's built-in styles, drawn the way its preview draws them ---------- */
// The values of panel/js/style.js (BUILTIN, over the classic or the social style): fill, outline
// (in em: % of the font size), shadow opacity, box colour/opacity/radius, and the colour of the
// spoken word. With a mouse, the highlight walks the words while you look.
const LOOKS = [
  { fill: '#FFFFFF', shadow: 0.8 },
  { fill: '#FFFFFF', box: ['0, 0, 0', 0.7, 0.12] },
  { fill: '#FFFFFF', stroke: 0.1, shadow: 0.45 },
  { fill: '#FFE94D', shadow: 0.9 },
  { social: true, fill: '#FFFFFF', stroke: 0.14, shadow: 0.55, hl: '#FFD60A' },
  { social: true, fill: '#FFFFFF', stroke: 0.14, shadow: 0.55, hl: '#3DFF8B' },
  { social: true, fill: '#FFFFFF', box: ['255, 59, 127', 1, 0.35], hl: '#FFE94D' },
];
function buildLooks(seen) {
  const grid = $('lookGrid');
  const words = t('ls_sample').split(/\s+/);
  grid.textContent = '';
  LOOKS.forEach((L, i) => {
    const fig = document.createElement('figure');
    fig.className = 'look rv' + (seen ? ' on' : '');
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
    const say = (k) => spans.forEach((s, j) => { s.style.color = L.hl && j === k ? L.hl : ''; });
    say(1);
    const sub = document.createElement('p');
    sub.className = 'sub' + (L.social ? ' social' : '');
    sub.dir = lang() === 'he' ? 'rtl' : 'ltr';
    if (L.shadow) sub.style.textShadow = `0 .05em .14em rgba(0, 0, 0, ${L.shadow})`;
    sub.append(line);
    const frame = document.createElement('div');
    frame.className = 'frame';
    frame.append(sub);
    const cap = document.createElement('figcaption');
    cap.innerHTML = `<span>${t('ls_' + (i + 1))}</span><small>${t(L.social ? 'ls_social' : 'ls_classic')}</small>`;
    fig.append(frame, cap);
    if (L.hl && !reduce) {
      let timer = 0;
      fig.addEventListener('pointerenter', () => {
        let k = 0;
        say(k);
        timer = setInterval(() => { k = (k + 1) % spans.length; say(k); }, 380);
      });
      fig.addEventListener('pointerleave', () => { clearInterval(timer); say(1); });
    }
    grid.append(fig);
  });
  const mine = document.createElement('figure');
  mine.className = 'look mine rv' + (seen ? ' on' : '');
  mine.innerHTML = `<div class="frame"><span><svg><use href="#i-plus"/></svg>${t('ls_8p')}</span></div><figcaption><span>${t('ls_8')}</span></figcaption>`;
  grid.append(mine);
  watch();
}
buildLooks(false);
onLang(() => buildLooks(true));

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

/* ---------- contact: copy the address ---------- */
$('copyMail').addEventListener('click', () => {
  const btn = $('copyMail'), label = btn.querySelector('span'), mail = $('mail');
  const done = () => {
    btn.classList.add('ok');
    label.textContent = t('copied');
    setTimeout(() => { btn.classList.remove('ok'); label.textContent = t('copy'); }, 1600);
  };
  const select = () => {
    const r = document.createRange();
    r.selectNodeContents(mail);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  };
  try {
    navigator.clipboard.writeText(mail.textContent.trim()).then(done, select);
  } catch (e) {
    select();
  }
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
