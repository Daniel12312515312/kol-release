/*
 * Kol iOS-style UI helpers: line icons, alerts (with an optional text field), bottom sheets,
 * a toast with an action (Undo) and scrubby numbers (drag sideways like Premiere, click to type).
 */
(function (root) {
  'use strict';

  var P = {
    wave: '<path d="M3 12h1.5M7 8v8M11 4v16M15 7v10M19 10v4M21.5 12H21"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    resplit: '<path d="M4 7h10M4 12h16M4 17h7"/><path d="M17 4l3 3-3 3"/>',
    srt: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    split: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
    merge: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    play: '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M6.5 4h3.5v16H6.5zM14 4h3.5v16H14z" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none"/>',
    alignR: '<path d="M21 6H3M21 10H9M21 14H3M21 18H9"/>',
    alignC: '<path d="M21 6H3M17 10H7M21 14H3M17 18H7"/>',
    alignL: '<path d="M3 6h18M3 10h12M3 14h18M3 18h12"/>',
    size: '<path d="M3 19 8 6h1l5 13M5 15h7M17 8v11M15 10l2-2 2 2M15 17l2 2 2-2"/>',
    tracking: '<path d="M5 15 8.5 5h1L13 15M6.3 12h5.4M16 5l2.5 10L21 5"/><path d="M4 20h16M7 18l-3 2 3 2M17 18l3 2-3 2"/>',
    leading: '<path d="M10 6h11M10 12h11M10 18h11M4 4v16M2 6l2-2 2 2M2 18l2 2 2-2"/>',
    chevDown: '<path d="m6 9 6 6 6-6"/>',
    chevBack: '<path d="m9 18 6-6-6-6"/>',
    chev: '<path d="m15 18-6-6 6-6"/>',
    sparkles: '<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8z"/>',
    enter: '<path d="M14 7l-5 5 5 5M9 12h12M3 4v16"/>',
    exit: '<path d="M10 7l5 5-5 5M15 12H3M21 4v16"/>',
    photo: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5L5 20"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    wand: '<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5"/>',
    mic: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V21"/>',
    echo: '<path d="M3 12h1.5M7 9v6M11 6v12"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pad: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    film: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4M3 12h18"/>',
    hd: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6.5 9.5v5M6.5 12h3.5M10 9.5v5M13.5 9.5h1.8a2.5 2.5 0 0 1 0 5h-1.8z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    position: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 15.5h10"/>',
    lines: '<path d="M4 7h16M4 12h16M4 17h10"/>',
    words: '<rect x="3" y="8" width="7" height="8" rx="2"/><rect x="14" y="8" width="7" height="8" rx="2"/>',
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
    left: '<path d="M19 12H5M12 5l-7 7 7 7"/>',
    right: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    captions: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 15h4M14 15h3M7 11.5h2M12 11.5h5"/>',
    brush: '<path d="M18.4 3.6a2 2 0 0 1 2.8 2.8L12 15.6 8.4 12z"/><path d="M8.4 12c-2.3 0-4 1.8-4 4 0 1.7-.9 2.6-2 3 1 1 2.5 1.6 4 1.6a4.6 4.6 0 0 0 4.6-4.6"/>',
    video: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
    camera: '<path d="M4 8h2.6l1.9-2.6h7l1.9 2.6H20a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.3" r="3.4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>'
  };

  function icon(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || '') + '</svg>';
  }

  // <i data-icon="wave"></i> anywhere in the page gets its SVG.
  function fillIcons(scope) {
    var els = (scope || document).querySelectorAll('[data-icon]');
    for (var i = 0; i < els.length; i++) {
      if (els[i]._icon === els[i].getAttribute('data-icon')) continue;
      els[i]._icon = els[i].getAttribute('data-icon');
      els[i].innerHTML = icon(els[i]._icon);
    }
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---------- alert ---------- */

  // alert({ title, message, buttons: [{ label, value, red, bold, cancel }], input: { value, placeholder } })
  // -> Promise of the chosen button's value (with input: { value, text }). Esc picks the cancel button.
  function alert(o) {
    return new Promise(function (resolve) {
      var wrap = el('div', 'modal');
      var card = el('div', 'modal-card ios-alert');
      var body = el('div', 'a-body');
      if (o.title) body.appendChild(el('p', 'a-title', o.title));
      if (o.message) body.appendChild(el('p', 'a-msg', o.message));
      var field = null;
      if (o.input) {
        field = el('input');
        field.type = 'text';
        field.dir = 'auto';
        field.value = o.input.value || '';
        field.placeholder = o.input.placeholder || '';
        field.style.marginTop = '12px';
        body.appendChild(field);
      }
      card.appendChild(body);
      var buttons = o.buttons || [{ label: 'אישור', value: true, bold: true }];
      var row = el('div', 'a-btns' + (buttons.length > 2 || o.stack ? ' stack' : ''));
      var cancelValue = null;
      buttons.forEach(function (b) {
        var btn = el('button', (b.red ? 'red' : '') + (b.bold ? ' bold' : ''), b.label);
        if (b.cancel) cancelValue = b.value;
        btn.addEventListener('click', function () { done(b.value); });
        row.appendChild(btn);
      });
      card.appendChild(row);
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      if (field) { field.focus(); field.select(); }

      function key(e) {
        if (e.key === 'Escape') done(cancelValue);
        if (e.key === 'Enter' && field) {
          var main = buttons.filter(function (b) { return b.bold; })[0] || buttons[buttons.length - 1];
          done(main.value);
        }
      }
      document.addEventListener('keydown', key, true);
      function done(v) {
        document.removeEventListener('keydown', key, true);
        wrap.classList.add('closing'); // fades out; the answer counts right away
        wrap.style.pointerEvents = 'none';
        setTimeout(function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }, 200);
        resolve(field ? { value: v, text: field.value.trim() } : v);
      }
    });
  }

  /* ---------- keep the live preview in view ---------- */

  // Editors that change the look (animation, font) open next to the preview instead of over it:
  // beside it when the panel is wide, under it when the panel is narrow.
  // While one is open a narrow panel shows a smaller preview (body.editing), to leave the editor room.
  var MIN_FREE = 230;
  function besidePreview(wrap) {
    ['top', 'left', 'right'].forEach(function (k) { wrap.style[k] = ''; });
    wrap.classList.remove('beside');
    var st = document.querySelector('.stage');
    if (!st || st.offsetParent === null) return; // the preview isn't on this tab
    if (!document.body.classList.contains('editing')) {
      document.body.classList.add('editing');
      window.dispatchEvent(new Event('resize')); // redraws the preview at its editing size
    }
    var r = st.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
    if (r.height < 40 || r.width < 40) return;
    var stuck = parseFloat(getComputedStyle(st).top) || 0;
    if (r.width >= W * 0.75 && r.top > stuck + 2) {
      // stacked: scroll so the preview sits right under the tabs, leaving the editor more room
      window.scrollBy(0, r.top - stuck);
      r = st.getBoundingClientRect();
    }
    if (r.width < W * 0.75) {
      // side by side: the editor takes the settings column, under the tabs
      if (W - r.right >= r.left) wrap.style.left = Math.round(r.right) + 'px';
      else wrap.style.right = Math.round(W - r.left) + 'px';
      var bar = document.querySelector('.top');
      if (bar) wrap.style.top = Math.max(0, Math.round(bar.getBoundingClientRect().bottom - 16)) + 'px';
    } else {
      wrap.style.top = Math.round(Math.max(0, Math.min(r.bottom, H - MIN_FREE))) + 'px';
    }
    wrap.classList.add('beside');
  }
  function placeOpenEditors() {
    var open = document.querySelectorAll('.modal.beside:not(.hidden)');
    for (var i = 0; i < open.length; i++) besidePreview(open[i]);
  }
  window.addEventListener('resize', placeOpenEditors);

  // Called when an editor closes: back to the full-size preview once none is open.
  function endEditing() {
    if (document.querySelector('.modal.beside:not(.hidden)')) return;
    if (!document.body.classList.contains('editing')) return;
    document.body.classList.remove('editing');
    window.dispatchEvent(new Event('resize'));
  }

  /* ---------- bottom sheet ---------- */

  // The sheet markup lives in the page (a .modal.sheet-wrap with a .sheet-panel inside).
  function openSheet(wrap, onClose) {
    clearTimeout(wrap._closing);
    wrap.classList.remove('closing');
    wrap.classList.remove('hidden');
    if (wrap.hasAttribute('data-beside')) besidePreview(wrap);
    wrap._onClose = onClose;
    if (!wrap._bound) {
      wrap._bound = true;
      wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(wrap); });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !wrap.classList.contains('hidden')) closeSheet(wrap);
      });
    }
  }
  function closeSheet(wrap, result) {
    if (wrap.classList.contains('hidden') || wrap.classList.contains('closing')) return;
    // slides away first; what it changed counts right away
    wrap.classList.add('closing');
    wrap._closing = setTimeout(function () {
      wrap.classList.remove('closing');
      wrap.classList.add('hidden');
      endEditing();
    }, 200);
    var cb = wrap._onClose;
    wrap._onClose = null;
    if (cb) cb(result);
  }

  /* ---------- toast ---------- */

  var toastTimer, toastGone;
  function hideToast(t) {
    if (t.classList.contains('hidden')) return;
    t.classList.add('leaving');
    clearTimeout(toastGone);
    toastGone = setTimeout(function () { t.classList.add('hidden'); t.classList.remove('leaving'); }, 220);
  }
  // toast(msg, kind) or toast(msg, { kind, action, onAction, ms })
  // With an action (Undo) a small ring counts down the time left to press it.
  function toast(msg, opts) {
    if (typeof opts === 'string' || !opts) opts = { kind: opts };
    var t = document.getElementById('toast');
    var ms = opts.ms || (opts.action ? 6000 : 3200);
    clearTimeout(toastGone);
    t.textContent = '';
    t.appendChild(el('span', null, msg));
    t.className = 'toast ' + (opts.kind || '');
    t.style.animation = 'none';
    void t.offsetWidth; // a new message springs in again even when one is showing
    t.style.animation = '';
    if (opts.action) {
      var a = el('button', 't-action');
      a.innerHTML = '<svg class="t-ring" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" style="animation-duration:' + ms + 'ms"/></svg>';
      a.appendChild(document.createTextNode(opts.action));
      a.addEventListener('click', function () {
        hideToast(t);
        if (opts.onAction) opts.onAction();
      });
      t.appendChild(a);
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { hideToast(t); }, ms);
  }

  /* ---------- feel: sliding selection, live progress, instant feedback ---------- */

  // Segmented controls get a thumb that slides (with a little spring) to the chosen option,
  // instead of the highlight jumping. Works for every .seg, also ones built later.
  function placeThumb(seg) {
    var t = seg._thumb;
    if (t.parentNode !== seg) seg.insertBefore(t, seg.firstChild); // the options were rebuilt
    var on = seg.querySelector(':scope > button.on');
    if (!on || !seg.offsetWidth || on.offsetParent === null) { t.style.opacity = '0'; return; }
    var jump = !t._placed || t.style.opacity === '0'; // first time, or just became visible: no slide
    if (jump) t.classList.add('still');
    t.style.width = on.offsetWidth + 'px';
    t.style.height = on.offsetHeight + 'px';
    t.style.transform = 'translate(' + on.offsetLeft + 'px,' + on.offsetTop + 'px)';
    t.style.opacity = '1';
    t._placed = true;
    if (jump) { void t.offsetWidth; t.classList.remove('still'); }
  }
  function attachSeg(seg) {
    if (seg._thumb) return;
    var t = el('span', 'seg-thumb');
    seg._thumb = t;
    seg.insertBefore(t, seg.firstChild);
    seg.classList.add('has-thumb');
    var queued = false;
    function soon() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; placeThumb(seg); });
    }
    new MutationObserver(soon).observe(seg, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'disabled'] });
    if (window.ResizeObserver) new ResizeObserver(soon).observe(seg);
    window.addEventListener('resize', soon);
    soon();
  }
  function attachSegs(scope) {
    if (scope.matches && scope.matches('.seg')) attachSeg(scope);
    var segs = scope.querySelectorAll ? scope.querySelectorAll('.seg') : [];
    for (var i = 0; i < segs.length; i++) attachSeg(segs[i]);
  }

  // Every .progress (label + percent + bar, set by each feature) becomes a live display: the percent
  // counts smoothly, the finished steps collect with a check, and the time spent and the time left
  // show – nothing in the features has to change for it.
  function clock(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function stepKey(text) {
    return text.split(' · ')[0].replace(/\d+([.,:]\d+)*/g, '#').replace(/[….\s]+$/, '').trim();
  }
  function liveProgress(box) {
    if (box._live) return;
    var bar = box.querySelector('.bar'), fill = bar && bar.querySelector('i'), txt = box.querySelector('.progress-text');
    if (!fill || !txt || !txt.children.length) return;
    box._live = true;
    box.classList.add('live');
    var label = txt.children[0];
    var top = el('div', 'pg-top'), num = el('div', 'pg-num'), meta = el('div', 'pg-meta'), steps = el('ul', 'pg-steps');
    box.insertBefore(top, box.firstChild);
    top.appendChild(txt);
    txt.appendChild(meta);
    top.appendChild(num);
    box.appendChild(steps);
    var line = box.querySelector('.progress-line');
    var mine = [num, meta, steps];
    var st = { visible: false, key: '', t0: 0, shown: 0, from: 0, target: 0, tween: 0, samples: [], end: '', raf: 0, tick: 0, lineText: '' };

    function reset() {
      steps.innerHTML = '';
      st.key = ''; st.samples = []; st.t0 = st.stepT0 = Date.now(); st.shown = st.from = st.target = st.p = 0; st.end = '';
      box.classList.remove('done', 'stopped');
      num.innerHTML = '';
    }
    // eases by the clock, so it lands on the right number however few frames there are
    function drawNum() {
      st.raf = 0;
      if (st.end === 'done') return;
      var k = 1 - Math.exp(-(Date.now() - st.tween) / 220);
      st.shown = k > 0.995 ? st.target : st.from + (st.target - st.from) * k;
      var v = String(Math.round(st.shown));
      if (num._v !== v) { num._v = v; num.innerHTML = v + '<small>%</small>'; }
      if (st.shown !== st.target) st.raf = requestAnimationFrame(drawNum);
    }
    // a step that reports no percent (one clip being checked) shows the moving bar, not a stuck 0%
    function markWaiting() {
      box.classList.toggle('waiting', !st.busy && !st.end && st.p <= 0 && Date.now() - st.stepT0 > 1200);
    }
    function drawMeta() {
      if (!st.visible) return;
      markWaiting();
      var parts = [clock((Date.now() - st.t0) / 1000)];
      var text = label.textContent || '';
      var s = st.samples;
      if (!st.end && s.length > 1 && text.indexOf('עוד ~') < 0) {
        var a = s[0], b = s[s.length - 1];
        if (b[0] - a[0] > 2500 && b[1] - a[1] > 0.4 && b[1] < 99.5) {
          var left = (100 - b[1]) / ((b[1] - a[1]) / (b[0] - a[0])) / 1000;
          left += (Date.now() - b[0]) / -1000; // it's been counting down since the last step
          if (left > 1 && left < 36000) parts.push('עוד ~' + clock(left));
        }
      }
      var v = parts.join(' · ');
      if (meta.textContent !== v) meta.textContent = v;
    }
    function sync() {
      var visible = !box.classList.contains('hidden');
      if (!visible) { st.visible = false; clearInterval(st.tick); st.tick = 0; return; }
      if (!st.visible) { st.visible = true; reset(); }
      if (!st.tick) st.tick = setInterval(drawMeta, 1000);
      var text = label.textContent || '';
      var busy = bar.classList.contains('busy');
      var p = parseFloat(fill.style.width) || 0;
      // a run ends with its own words; a step reaching 100% (the audio mix) isn't the end
      var end = /^הושלם/.test(text) ? 'done' : (/^בוטל/.test(text) ? 'stopped' : '');
      if (st.end && !end) reset(); // a new run in the same place
      var key = stepKey(text);
      if (key && key !== st.key) {
        // the step that was running is finished: it joins the list with a check
        if (st.key && st.keyText) {
          var li = el('li', 'done', st.keyText);
          steps.appendChild(li);
          while (steps.children.length > 3) steps.removeChild(steps.firstChild);
        }
        st.key = key;
        st.keyText = text.split(' · ')[0].replace(/[….\s]+$/, '');
        st.samples = [];
        st.stepT0 = Date.now();
      }
      if (end && end !== st.end) {
        st.end = end;
        box.classList.add(end);
        if (end === 'done') { num._v = ''; num.innerHTML = '<span class="done-mark">' + icon('check') + '</span>'; }
        clearInterval(st.tick); st.tick = 0;
      }
      box.classList.toggle('busy', busy && !end);
      st.busy = busy;
      st.p = p;
      if (!busy && !end) {
        var now = Date.now(), s = st.samples;
        if (!s.length || s[s.length - 1][1] !== p) s.push([now, p]);
        while (s.length > 2 && now - s[0][0] > 20000) s.shift();
        if (p !== st.target) { st.from = st.shown; st.target = p; st.tween = Date.now(); }
        if (!st.raf) st.raf = requestAnimationFrame(drawNum);
      }
      drawMeta();
      if (line && line.textContent !== st.lineText) {
        st.lineText = line.textContent;
        if (!line._t || Date.now() - line._t > 280) {
          line._t = Date.now();
          line.classList.remove('tick');
          void line.offsetWidth;
          line.classList.add('tick');
        }
      }
    }
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var n = recs[i].target;
        var ours = mine.some(function (m) { return m === n || m.contains(n); });
        if (!ours) { sync(); return; }
      }
    }).observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
    sync();
  }

  // A main button pressed to start a job shows a spinner while the job keeps it disabled.
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('.primary');
    if (!b || b.disabled) return;
    setTimeout(function () {
      if (!b.disabled || b.classList.contains('loading')) return;
      b.classList.add('loading');
      var mo = new MutationObserver(function () {
        if (!b.disabled) { b.classList.remove('loading'); mo.disconnect(); }
      });
      mo.observe(b, { attributes: true, attributeFilter: ['disabled'] });
    }, 0);
  }, true);

  // The top bar gets its hairline once the page scrolls under it.
  function onScroll() { document.body.classList.toggle('scrolled', window.scrollY > 4); }
  window.addEventListener('scroll', onScroll, { passive: true });

  function initFeel() {
    attachSegs(document);
    var ps = document.querySelectorAll('.progress');
    for (var i = 0; i < ps.length; i++) liveProgress(ps[i]);
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var added = recs[i].addedNodes;
        for (var j = 0; j < added.length; j++) if (added[j].nodeType === 1 && !added[j].closest('.pv-frame')) attachSegs(added[j]);
      }
    }).observe(document.body, { childList: true, subtree: true });
    onScroll();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFeel);
  else initFeel();

  /* ---------- scrubby number ---------- */

  // scrub({ icon | label, unit, min, max, step, px (units per pixel), fmt, change(v, done) })
  // -> { root, set(v) }. Drag sideways to change, click to type a value.
  function scrub(o) {
    var root = el('div', 'scrub' + (o.wide ? ' wide' : ''));
    if (o.title) root.title = o.title;
    var ic = el('span', 's-icon');
    if (o.icon) ic.innerHTML = icon(o.icon); else ic.textContent = o.label || '';
    var val = el('span', 's-val');
    var unit = el('span', 's-unit', o.unit || '');
    root.appendChild(ic);
    root.appendChild(val);
    if (o.unit) root.appendChild(unit);
    var value = o.min;
    var decimals = String(o.step).indexOf('.') >= 0 ? String(o.step).split('.')[1].length : 0;
    function fmt(v) { return o.fmt ? o.fmt(v) : v.toFixed(decimals); }
    function clamp(v) {
      v = Math.round(v / o.step) * o.step;
      return +Math.max(o.min, Math.min(o.max, v)).toFixed(decimals);
    }
    function set(v) { value = clamp(+v); val.textContent = fmt(value); }

    var start = null;
    root.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || root.querySelector('input')) return;
      start = { x: e.clientX, v: value, moved: false };
      root.setPointerCapture(e.pointerId);
    });
    root.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x;
      if (!start.moved && Math.abs(dx) < 3) return;
      start.moved = true;
      var v = clamp(start.v + dx * (o.px || o.step) * (e.shiftKey ? 10 : 1));
      if (v !== value) { set(v); o.change(value, false); }
    });
    function end() {
      if (!start) return;
      var moved = start.moved;
      start = null;
      if (moved) o.change(value, true); else edit();
    }
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', function () { start = null; });

    function edit() {
      var inp = el('input');
      inp.type = 'number';
      inp.step = o.step;
      inp.value = value;
      root.replaceChild(inp, val);
      inp.focus();
      inp.select();
      var closed = false;
      function close(save) {
        if (closed) return;
        closed = true;
        if (save && inp.value !== '' && !isNaN(+inp.value)) { set(+inp.value); o.change(value, true); }
        root.replaceChild(val, inp);
      }
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') close(true);
        if (e.key === 'Escape') close(false);
        e.stopPropagation();
      });
      inp.addEventListener('blur', function () { close(true); });
    }

    return { root: root, set: set, get: function () { return value; } };
  }

  // A range slider whose filled part follows the thumb (iOS look).
  function paintRange(r) {
    var p = (r.value - r.min) / ((r.max - r.min) || 1) * 100;
    r.style.setProperty('--p', p + '%');
  }
  document.addEventListener('input', function (e) {
    if (e.target && e.target.type === 'range') paintRange(e.target);
  }, true);
  function paintRanges(scope) {
    var rs = (scope || document).querySelectorAll('input[type=range]');
    for (var i = 0; i < rs.length; i++) paintRange(rs[i]);
  }

  root.KolUI = {
    icon: icon,
    fillIcons: fillIcons,
    alert: alert,
    openSheet: openSheet,
    closeSheet: closeSheet,
    besidePreview: besidePreview,
    placeOpenEditors: placeOpenEditors,
    endEditing: endEditing,
    toast: toast,
    scrub: scrub,
    paintRange: paintRange,
    paintRanges: paintRanges,
    el: el
  };
})(window);
