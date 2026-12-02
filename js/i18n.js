/*
 * Two languages: Hebrew (the page as written) and English.
 * Static text carries data-i18n="key" (its Hebrew is in the HTML); strings made in code use t(key).
 */
import { EN, HE } from './strings.js';

const original = {};
const listeners = [];
let current = 'he';

function grab() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    if (!(k in original)) original[k] = el.innerHTML;
  });
  document.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    el.getAttribute('data-i18n-attr').split(',').forEach((pair) => {
      const [attr, k] = pair.split(':');
      if (!(k in original)) original[k] = el.getAttribute(attr);
    });
  });
}

export function t(key, vars) {
  let s = current === 'en' ? (EN[key] ?? HE[key] ?? original[key]) : (HE[key] ?? original[key] ?? EN[key]);
  if (s == null) s = key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}

export function lang() { return current; }

export function apply(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    el.innerHTML = current === 'en' ? (EN[k] ?? original[k]) : original[k];
  });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    el.getAttribute('data-i18n-attr').split(',').forEach((pair) => {
      const [attr, k] = pair.split(':');
      el.setAttribute(attr, current === 'en' ? (EN[k] ?? original[k]) : original[k]);
    });
  });
}

export function setLang(l) {
  current = l === 'en' ? 'en' : 'he';
  document.documentElement.lang = current;
  document.documentElement.dir = current === 'he' ? 'rtl' : 'ltr';
  apply();
  try { localStorage.setItem('kol-site-lang', current); } catch (e) {}
  listeners.forEach((fn) => fn(current));
}

export function onLang(fn) { listeners.push(fn); }

grab();
let saved = null;
try { saved = localStorage.getItem('kol-site-lang'); } catch (e) {}
// first visit: Hebrew for a Hebrew browser, English for everyone else
if (!saved) {
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'he'];
  saved = langs.some((l) => /^(he|iw)\b/i.test(l)) ? 'he' : 'en';
}
if (saved === 'en') setLang('en');
document.documentElement.classList.remove('i18n-wait');
