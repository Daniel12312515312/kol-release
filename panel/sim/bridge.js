/*
 * Simulator: the real panel talks to a pretend Premiere / After Effects – the web page around it
 * (js/editor.js on the site). Host calls (KolHost.call) and engine jobs (KolEngine) become
 * messages to that page; it answers with progress events and a result, like Python would.
 * Loaded right after engine.js; it changes the two objects in place, so the panel's own
 * references to them keep working.
 */
(function (root) {
  'use strict';

  var H = root.KolHost, E = root.KolEngine, FS = root.KolSimFS;
  var page = root.parent !== root ? root.parent : null;
  var nextId = 1, jobs = {}, media = {};

  function send(msg) {
    msg.kolSim = true;
    if (page) page.postMessage(msg, '*');
  }

  // One request to the page: zero or more events, then done or error.
  function ask(kind, name, args, onEvent) {
    var id = nextId++;
    var promise = new Promise(function (resolve, reject) {
      if (!page) { reject(new Error('ההדגמה עובדת מתוך האתר')); return; }
      jobs[id] = { resolve: resolve, reject: reject, onEvent: onEvent };
      send({ type: 'call', id: id, kind: kind, name: name, args: args || {} });
    });
    return { promise: promise, cancel: function () { send({ type: 'cancel', id: id }); } };
  }

  function readJob(p) { return p && FS.has(p) ? FS.readJSON(p) : null; }

  root.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || !d.kolSim || e.source !== page) return;
    if (d.type === 'reply') {
      var job = jobs[d.id];
      if (!job) return;
      if (d.media) Object.keys(d.media).forEach(function (k) { media[FS.key(k)] = d.media[k]; });
      if (d.event) { if (job.onEvent) job.onEvent(d.event); return; }
      delete jobs[d.id];
      if (d.error) job.reject(new Error(d.error));
      else job.resolve(d.data);
    } else if (d.type === 'do') {
      act(d);
    }
  });

  /* ---------- host ---------- */

  H.call = function (name, args) {
    args = args || {};
    var out = {};
    for (var k in args) out[k] = args[k];
    if (args.jsonPath) out.json = readJob(args.jsonPath); // the place payload the panel wrote
    return ask('host', name, out).promise;
  };

  /* ---------- engine ---------- */

  E.tempDir = function () { return 'C:\\Users\\Demo\\AppData\\Local\\Temp\\kol'; };
  E.check = function () { return ask('engine', 'check', {}).promise; };
  E.transcribe = function (opts, onEvent) {
    return ask('engine', 'transcribe', {
      lang: opts.lang, prompt: opts.prompt, batched: opts.batched,
      timeline: readJob(opts.timeline), skipLyrics: opts.skipLyrics
    }, onEvent);
  };
  E.run = function (engineRoot, script, args, onEvent) {
    var a = { argv: args || [] };
    ['--job', '--timeline'].forEach(function (flag) {
      var i = a.argv.indexOf(flag);
      if (i >= 0) a[flag.slice(2)] = readJob(a.argv[i + 1]);
    });
    return ask('engine', script, a, onEvent);
  };
  E.object = function (engineRoot, job, onEvent) { return ask('engine', 'object', job, onEvent); };
  E.clipboard = function () { return ask('engine', 'clipboard', {}); };
  E.removeBg = function (opts, onEvent) {
    return ask('engine', 'removebg', { input: opts.input, out: opts.out, start: opts.start, end: opts.end }, onEvent);
  };

  /* ---------- pictures the panel shows by file path ---------- */

  // images.js shows a pasted picture as file:///<path>; the page sent the picture itself.
  function fixImg(img) {
    var src = img.getAttribute('src') || '';
    if (!/^file:\/\/\//.test(src)) return;
    var p = decodeURI(src.replace(/^file:\/\/\//, '').replace(/\?.*$/, ''));
    var url = media[FS.key(p)];
    if (url) img.setAttribute('src', url);
  }
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      if (m.type === 'attributes' && m.target.tagName === 'IMG') fixImg(m.target);
    });
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['src'] });

  /* ---------- the page can point at things (guided tour) ---------- */

  // Bring a control into view inside the panel only. scrollIntoView would also scroll the page
  // around this iframe, and the demo runs while the reader is somewhere else on it.
  function reveal(t, smooth) {
    var s = t.parentElement;
    while (s && s !== document.body && !(/(auto|scroll)/.test(getComputedStyle(s).overflowY) && s.scrollHeight > s.clientHeight)) s = s.parentElement;
    var sc = s && s !== document.body ? s : document.scrollingElement;
    var box = sc === document.scrollingElement ? { top: 0, height: innerHeight } : sc.getBoundingClientRect();
    var b = t.getBoundingClientRect();
    sc.scrollBy({ top: b.top + b.height / 2 - (box.top + box.height / 2), behavior: smooth ? 'smooth' : 'auto' });
  }

  function act(d) {
    // auto demo: where a control is (brought into view first), and pressing it
    if (d.action === 'rect' || d.action === 'click') {
      var t = document.querySelector(d.selector);
      var out = null;
      if (t && t.offsetParent !== null) {
        if (d.action === 'rect') {
          var b = t.getBoundingClientRect();
          if (b.top < 60 || b.bottom > innerHeight - 70) reveal(t, false);
          b = t.getBoundingClientRect();
          out = { x: b.left, y: b.top, w: b.width, h: b.height };
        } else {
          t.click();
          out = true;
        }
      }
      send({ type: 'answer', id: d.id, data: out });
      return;
    }
    if (d.action === 'view') {
      var b = document.querySelector('#viewTabs [data-v="' + d.view + '"]');
      if (b) b.click();
    }
    if (d.action === 'point') {
      var el = document.getElementById(d.target);
      if (!el) return;
      reveal(el, true);
      el.classList.remove('sim-point');
      void el.offsetWidth;
      el.classList.add('sim-point');
      setTimeout(function () { el.classList.remove('sim-point'); }, 2600);
    }
    if (d.action === 'reset') {
      try {
        Object.keys(localStorage).forEach(function (k) { if (/^kol/i.test(k)) localStorage.removeItem(k); });
      } catch (e) {}
      location.reload();
    }
  }

  // Tell the page which tab is open and which buttons were pressed (for the tour).
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('button');
    if (!t) return;
    var tab = t.closest('#viewTabs');
    send({ type: 'ui', view: tab ? t.getAttribute('data-v') : null, id: t.id || null });
  }, true);
  root.addEventListener('load', function () { send({ type: 'ready', host: H.id }); });
})(window);
