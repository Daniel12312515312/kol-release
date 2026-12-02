/*
 * Kol subtitle animations: an entrance and an exit, each with a type, duration, easing,
 * direction and strength, for the whole subtitle, word by word as it's spoken, or letter by
 * letter (After Effects only). The panel previews them with the Web Animations API; in
 * Premiere they become keyframes on the subtitle clip, so no After Effects is needed.
 */
(function (root) {
  'use strict';

  var TYPES = [
    ['none', 'ללא'], ['fade', 'עמעום'], ['pop', 'קפיצה'], ['zoom', 'זום'],
    ['slide', 'החלקה'], ['blur', 'טשטוש']
  ];
  var EASES = [['smooth', 'רך'], ['back', 'קפיצי'], ['ease', 'רגיל'], ['linear', 'קבוע']];
  var BY = [['all', 'כל הכתובית'], ['word', 'מילה כשנאמרת'], ['letter', 'אות-אות']];

  var DEFAULT_IN = { type: 'fade', dur: 0.25, ease: 'smooth', dir: 'up', amount: 50, by: 'all', stagger: 40 };
  var DEFAULT_OUT = { type: 'fade', dur: 0.2, ease: 'smooth', dir: 'down', amount: 50, by: 'all', stagger: 30 };

  // Built-in pairs; the user's own are saved next to them (shared by both apps).
  var BUILTIN = [
    { name: 'עדין', animIn: { type: 'fade', dur: 0.25, ease: 'smooth' }, animOut: { type: 'fade', dur: 0.2, ease: 'smooth' } },
    { name: 'קופץ', animIn: { type: 'pop', dur: 0.3, ease: 'back', amount: 60 }, animOut: { type: 'fade', dur: 0.15 } },
    { name: 'מילה-מילה', animIn: { type: 'pop', dur: 0.2, ease: 'back', by: 'word', amount: 50 }, animOut: { type: 'none' } },
    { name: 'החלקה', animIn: { type: 'slide', dur: 0.3, ease: 'smooth', dir: 'up', amount: 40 }, animOut: { type: 'slide', dur: 0.25, dir: 'down', amount: 40 } },
    { name: 'קולנועי', animIn: { type: 'blur', dur: 0.5, ease: 'smooth', amount: 60 }, animOut: { type: 'blur', dur: 0.4, amount: 60 } },
    { name: 'מכונת כתיבה', animIn: { type: 'fade', dur: 0.05, ease: 'linear', by: 'letter', stagger: 35 }, animOut: { type: 'fade', dur: 0.2 } }
  ];

  function fill(a, def) {
    var out = {};
    for (var k in def) out[k] = a && a[k] !== undefined && typeof a[k] === typeof def[k] ? a[k] : def[k];
    return out;
  }

  // Looks saved before entrance/exit existed only had `anim`.
  function fromLegacy(anim) {
    if (anim === 'none') return { type: 'none' };
    if (anim === 'pop') return { type: 'pop', ease: 'back', dur: 0.3, amount: 60 };
    if (anim === 'slide') return { type: 'slide', dir: 'up', amount: 40, dur: 0.3 };
    if (anim === 'words') return { type: 'fade', by: 'word', dur: 0.15 };
    return { type: 'fade' };
  }

  // The Premiere template's own Anim menu (until the keyframes do it all).
  function toLegacy(a) {
    if (!a || a.type === 'none') return 'none';
    if (a.by === 'word') return 'words';
    if (a.type === 'pop' || a.type === 'zoom') return 'pop';
    if (a.type === 'slide') return 'slide';
    return 'fade';
  }

  var EASE_IN = { smooth: 'cubic-bezier(.22,.61,.36,1)', back: 'cubic-bezier(.34,1.56,.64,1)', ease: 'ease-in-out', linear: 'linear' };
  var EASE_OUT = { smooth: 'cubic-bezier(.55,0,.75,.06)', back: 'cubic-bezier(.36,0,.66,-.56)', ease: 'ease-in-out', linear: 'linear' };

  // The hidden state of an animation (the visible state is the plain text). `dir` is where the
  // text moves: an entrance going up starts below, an exit going down ends below.
  function hiddenFrame(a, fontPx, exit) {
    var k = a.amount / 100, f = { opacity: 0 };
    if (a.type === 'pop') f.transform = 'scale(' + (1 - 0.6 * k).toFixed(3) + ')';
    if (a.type === 'zoom') f.transform = 'scale(' + (1 + 0.8 * k).toFixed(3) + ')';
    if (a.type === 'slide') {
      var d = fontPx * 1.4 * k * (exit ? -1 : 1);
      f.transform = a.dir === 'up' ? 'translateY(' + d + 'px)' : a.dir === 'down' ? 'translateY(' + -d + 'px)'
        : a.dir === 'left' ? 'translateX(' + d + 'px)' : 'translateX(' + -d + 'px)';
    }
    if (a.type === 'blur') f.filter = 'blur(' + (fontPx * 0.4 * k).toFixed(1) + 'px)';
    return f;
  }
  function shownFrame(h) {
    var f = { opacity: 1 };
    if (h.transform) f.transform = 'none';
    if (h.filter) f.filter = 'blur(0px)';
    return f;
  }

  // Plays `a` on targets (one array of elements per step: the whole text, each word or each letter).
  // exit=true animates out. Returns the Animation objects (to cancel on the next loop).
  function play(groups, a, fontPx, exit) {
    var out = [];
    if (!a || a.type === 'none' || !groups.length) return out;
    var hid = hiddenFrame(a, fontPx, exit), shown = shownFrame(hid);
    var frames = exit ? [shown, hid] : [hid, shown];
    var step = a.by === 'letter' ? a.stagger : a.by === 'word' ? Math.max(a.stagger, 60) : 0;
    groups.forEach(function (els, i) {
      els.forEach(function (e) {
        if (!e || !e.animate) return;
        out.push(e.animate(frames, {
          duration: Math.max(16, a.dur * 1000),
          delay: (exit ? groups.length - 1 - i : i) * step,
          easing: (exit ? EASE_OUT : EASE_IN)[a.ease] || 'ease',
          fill: 'both'
        }));
      });
    });
    return out;
  }

  function totalTime(a, n) {
    if (!a || a.type === 'none') return 0;
    var step = a.by === 'letter' ? a.stagger : a.by === 'word' ? Math.max(a.stagger, 60) : 0;
    return a.dur + Math.max(0, n - 1) * step / 1000;
  }

  function label(list, v) {
    for (var i = 0; i < list.length; i++) if (list[i][0] === v) return list[i][1];
    return v;
  }
  function summary(a) {
    if (!a || a.type === 'none') return 'ללא';
    var s = label(TYPES, a.type) + ' · ' + a.dur.toFixed(2).replace(/0$/, '') + ' שנ׳';
    if (a.by !== 'all') s += ' · ' + label(BY, a.by);
    return s;
  }

  /* ---------- the editor sheet ---------- */

  var UI = root.KolUI;
  function $(id) { return document.getElementById(id); }

  // open(which: 'in'|'out', api: { look(), change(key, value), isAE, presets() , savePreset(name) })
  var editor = null;
  function buildEditor() {
    if (editor) return editor;
    var wrap = $('animSheet');
    var ed = editor = { wrap: wrap, which: 'in', api: null, a: null, scrubs: {} };

    var types = $('animTypes');
    TYPES.forEach(function (t) {
      var b = UI.el('button', 'anim-type');
      b.setAttribute('data-v', t[0]);
      var demo = UI.el('span', 'demo', 'אב');
      b.appendChild(demo);
      b.appendChild(UI.el('span', null, t[1]));
      b.addEventListener('click', function () {
        set('type', t[0]);
        if (t[0] !== 'none') play([[demo]], fill({ type: t[0], dur: 0.45, ease: ed.a.ease, dir: ed.a.dir, amount: 70 }, DEFAULT_IN), 14, false);
      });
      types.appendChild(b);
    });

    function seg(id, list, key) {
      var box = $(id);
      list.forEach(function (o) {
        var b = UI.el('button', null, o[1]);
        b.setAttribute('data-v', o[0]);
        b.addEventListener('click', function () { if (!b.disabled) set(key, o[0]); });
        box.appendChild(b);
      });
    }
    seg('animEase', EASES, 'ease');
    seg('animBy', BY, 'by');

    var dirs = $('animDir');
    [['up', 'up'], ['down', 'down'], ['right', 'right'], ['left', 'left']].forEach(function (d) {
      var b = UI.el('button');
      b.setAttribute('data-v', d[0]);
      b.innerHTML = UI.icon(d[1]);
      b.addEventListener('click', function () { set('dir', d[0]); });
      dirs.appendChild(b);
    });

    function addScrub(id, key, o) {
      o.change = function (v) { set(key, v, true); };
      var s = UI.scrub(o);
      $(id).appendChild(s.root);
      ed.scrubs[key] = s;
    }
    addScrub('animDurBox', 'dur', { icon: 'clock', unit: 'שנ׳', min: 0.05, max: 2, step: 0.05, px: 0.01, fmt: function (v) { return v.toFixed(2); } });
    addScrub('animAmountBox', 'amount', { icon: 'bolt', unit: '%', min: 0, max: 100, step: 1, px: 0.5 });
    addScrub('animStaggerBox', 'stagger', { icon: 'words', unit: 'ms', min: 10, max: 300, step: 5, px: 1 });

    $('animDone').addEventListener('click', function () { UI.closeSheet(wrap, true); });
    $('animReset').addEventListener('click', function () {
      ed.a = fill(null, ed.which === 'in' ? DEFAULT_IN : DEFAULT_OUT);
      commit();
    });
    $('animSave').addEventListener('click', function () {
      UI.alert({
        title: 'שמירת אנימציה', message: 'הכניסה והיציאה הנוכחיות יישמרו יחד בשם הזה.',
        input: { placeholder: 'שם האנימציה' },
        buttons: [{ label: 'ביטול', value: false, cancel: true }, { label: 'שמור', value: true, bold: true }]
      }).then(function (r) {
        if (r.value && r.text) ed.api.savePreset(r.text);
      });
    });

    function set(key, v, fromScrub) {
      ed.a[key] = v;
      if (key === 'type' && v === 'pop' && ed.a.ease === 'smooth') ed.a.ease = 'back';
      commit(fromScrub);
    }
    function commit(fromScrub) {
      ed.api.change(ed.which === 'in' ? 'animIn' : 'animOut', fill(ed.a, DEFAULT_IN));
      sync(fromScrub);
    }
    ed.sync = sync;
    function sync(fromScrub) {
      var a = ed.a;
      mark(types, a.type);
      mark($('animEase'), a.ease);
      mark($('animBy'), a.by);
      mark(dirs, a.dir);
      var letter = $('animBy').querySelector('[data-v=letter]');
      letter.disabled = !ed.api.isAE;
      var none = a.type === 'none';
      $('animOptions').classList.toggle('hidden', none);
      $('animDirRow').classList.toggle('hidden', a.type !== 'slide');
      $('animAmountRow').classList.toggle('hidden', a.type === 'fade');
      $('animStaggerRow').classList.toggle('hidden', a.by !== 'letter');
      $('animByFoot').textContent = ed.api.isAE
        ? 'אות-אות: כל אות נכנסת בנפרד, לפי ההשהיה שבחרת.'
        : 'מילה כשנאמרת: כל מילה מופיעה בדיוק כשאומרים אותה (בפרמייר בלי סוג האנימציה). אות-אות עובד רק באפטר אפקטס.';
      if (!fromScrub) for (var k in ed.scrubs) ed.scrubs[k].set(a[k]);
    }
    function mark(box, v) {
      var bs = box.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-v') === v);
    }
    return ed;
  }

  function open(which, api) {
    var ed = buildEditor();
    ed.which = which;
    ed.api = api;
    ed.a = fill(api.look()[which === 'in' ? 'animIn' : 'animOut'], which === 'in' ? DEFAULT_IN : DEFAULT_OUT);
    $('animTitle').textContent = which === 'in' ? 'אנימציית כניסה' : 'אנימציית יציאה';
    ed.sync();
    UI.openSheet(ed.wrap, api.closed);
  }

  root.KolAnim = {
    TYPES: TYPES,
    BUILTIN: BUILTIN,
    DEFAULT_IN: DEFAULT_IN,
    DEFAULT_OUT: DEFAULT_OUT,
    fill: fill,
    fromLegacy: fromLegacy,
    toLegacy: toLegacy,
    play: play,
    totalTime: totalTime,
    summary: summary,
    open: open
  };
})(window);
