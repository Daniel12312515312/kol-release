/*
 * Kol text properties, laid out like Premiere's Properties panel but simpler:
 * Text (font, weight, size, B / I / caps, alignment, tracking, leading) and
 * Appearance (fill, stroke, shadow, background, spoken-word highlight – a checkbox and colour each).
 */
(function (root) {
  'use strict';

  var UI = root.KolUI;
  var el = UI.el;
  var SWATCHES = ['#FFFFFF', '#FFE94D', '#FFD60A', '#3DFF8B', '#0A84FF', '#FF3B7F', '#000000'];

  // api: { look(), change(key, value, done), openFonts(), fontInfo(ps), faces(family) }
  function build(textHost, appearHost, api) {
    var syncers = [];
    function onSync(fn) { syncers.push(fn); }

    function row(cls) {
      var r = el('div', cls || 'props-row');
      return r;
    }
    function scrub(key, o) {
      o.change = function (v, done) { api.change(key, v, done); };
      var s = UI.scrub(o);
      onSync(function (lk) { s.set(lk[key]); });
      return s.root;
    }

    /* ---------- Text ---------- */

    var r1 = row();
    var fontBtn = el('button', 'picker-btn');
    fontBtn.id = 'fontBtn';
    fontBtn.title = 'בחירת גופן מהמחשב';
    var fontName = el('span');
    fontName.id = 'fontName';
    var chev = el('span', 'chev');
    chev.innerHTML = UI.icon('chev');
    fontBtn.appendChild(fontName);
    fontBtn.appendChild(chev);
    fontBtn.addEventListener('click', function () { api.openFonts(); });
    r1.appendChild(fontBtn);
    textHost.appendChild(r1);

    var r2 = row();
    var weight = el('select');
    weight.id = 'fontStyle';
    weight.title = 'משקל';
    weight.addEventListener('change', function () { api.change('font', weight.value, true); });
    r2.appendChild(weight);
    r2.appendChild(el('span', 'spacer'));
    r2.appendChild(scrub('size', { icon: 'size', title: 'גודל (אחוז מגובה המסך)', unit: '%', min: 2, max: 15, step: 0.1, px: 0.05 }));
    textHost.appendChild(r2);

    onSync(function (lk) {
      var f = api.fontInfo(lk.font);
      fontName.textContent = f ? f.family : lk.font;
      fontName.style.fontFamily = '"' + (f ? f.family : 'Arial') + '", Arial';
      weight.innerHTML = '';
      var faces = f ? api.faces(f.family) : [];
      if (!faces.length) faces = [{ ps: lk.font, style: f ? f.style : 'Regular' }];
      faces.forEach(function (x) {
        var o = el('option', null, x.style + (x.hebrew === false ? ' (בלי עברית)' : ''));
        o.value = x.ps;
        weight.appendChild(o);
      });
      weight.value = lk.font;
    });

    function iconGroup(items) {
      var g = el('div', 'icon-group');
      items.forEach(function (it) {
        var b = el('button');
        b.title = it.title;
        if (it.icon) b.innerHTML = UI.icon(it.icon);
        else b.innerHTML = it.html;
        b.addEventListener('click', function () { it.click(); });
        it.btn = b;
        g.appendChild(b);
      });
      return g;
    }

    var r3 = row();
    var styleItems = [
      { html: 'B', title: 'מודגש', key: 'bold' },
      { html: '<i>I</i>', title: 'נטוי', key: 'italic' },
      { html: '<span style="font-size:12px;letter-spacing:-.5px">TT</span>', title: 'אנגלית באותיות גדולות', key: 'caps' }
    ];
    styleItems.forEach(function (it) { it.click = function () { api.change(it.key, !api.look()[it.key], true); sync(); }; });
    var alignItems = [
      { icon: 'alignR', title: 'יישור לימין', v: 'right' },
      { icon: 'alignC', title: 'מרכוז', v: 'center' },
      { icon: 'alignL', title: 'יישור לשמאל', v: 'left' }
    ];
    alignItems.forEach(function (it) { it.click = function () { api.change('align', it.v, true); sync(); }; });
    r3.appendChild(iconGroup(styleItems));
    r3.appendChild(el('span', 'spacer'));
    r3.appendChild(iconGroup(alignItems));
    textHost.appendChild(r3);
    onSync(function (lk) {
      styleItems.forEach(function (it) { it.btn.classList.toggle('on', !!lk[it.key]); });
      alignItems.forEach(function (it) { it.btn.classList.toggle('on', lk.align === it.v); });
    });

    var r4 = row();
    var tr = scrub('tracking', { icon: 'tracking', title: 'ריווח בין אותיות', min: -100, max: 300, step: 5, px: 1 });
    var ld = scrub('leading', { icon: 'leading', title: 'גובה שורה', unit: '', min: 0, max: 200, step: 5, px: 1,
      fmt: function (v) { return v ? v + '%' : 'אוטו'; } });
    tr.classList.add('wide');
    ld.classList.add('wide');
    r4.appendChild(tr);
    r4.appendChild(ld);
    textHost.appendChild(r4);

    /* ---------- Appearance ---------- */

    var open = {};
    function colorDot(key) {
      var c = el('input', 'color-dot');
      c.type = 'color';
      c.title = 'צבע';
      c.addEventListener('input', function () { api.change(key, c.value.toUpperCase(), false); });
      c.addEventListener('change', function () { api.change(key, c.value.toUpperCase(), true); });
      onSync(function (lk) { c.value = lk[key]; });
      return c;
    }

    // One Appearance line: [check] name … [values] [colour] [more ▾]; `more` scrubs open below.
    function appear(o) {
      var line = el('div', 'appear');
      var check = el('button', 'check');
      check.title = o.toggle ? 'הפעלה / כיבוי' : '';
      if (o.toggle) {
        check.addEventListener('click', function () { api.change(o.toggle, !api.look()[o.toggle], true); sync(); });
      } else {
        check.classList.add('on');
        check.disabled = true;
        check.style.cursor = 'default';
      }
      line.appendChild(check);
      line.appendChild(el('span', 'name', o.name));
      (o.inline || []).forEach(function (n) { line.appendChild(n); });
      if (o.color) line.appendChild(colorDot(o.color));
      appearHost.appendChild(line);

      var more = null;
      if (o.more) {
        var exp = el('button', 'expand-btn');
        exp.title = 'עוד הגדרות';
        exp.innerHTML = UI.icon('chevDown');
        line.appendChild(exp);
        more = el('div', 'appear-more');
        o.more.forEach(function (n) { more.appendChild(n); });
        appearHost.appendChild(more);
        var setOpen = function (v) {
          open[o.name] = v;
          exp.classList.toggle('open', v);
          more.classList.toggle('hidden', !v);
        };
        exp.addEventListener('click', function () { setOpen(!open[o.name]); });
        setOpen(!!o.openByDefault);
      } else if (o.below) {
        more = el('div', 'appear-more');
        more.appendChild(o.below);
        appearHost.appendChild(more);
      }
      onSync(function (lk) {
        var on = o.toggle ? !!lk[o.toggle] : true;
        check.classList.toggle('on', on);
        line.classList.toggle('off', !on);
      });
    }

    // Fill: always on; quick colours underneath.
    var sw = el('div', 'swatches');
    sw.id = 'fillSwatches';
    SWATCHES.forEach(function (c) {
      var b = el('button');
      b.style.setProperty('--c', c);
      b.title = c;
      b.setAttribute('data-c', c);
      b.addEventListener('click', function () { api.change('fill', c, true); sync(); });
      sw.appendChild(b);
    });
    onSync(function (lk) {
      var bs = sw.querySelectorAll('button'), f = String(lk.fill).toUpperCase();
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-c') === f);
    });
    appear({ name: 'מילוי', color: 'fill', below: sw });

    appear({ name: 'קו מתאר', toggle: 'stroke', color: 'strokeColor',
      inline: [scrub('strokeWidth', { label: 'עובי', title: 'עובי הקו (אחוז מגודל הגופן)', unit: '%', min: 1, max: 40, step: 1, px: 0.25 })] });

    appear({ name: 'צל', toggle: 'shadow', color: 'shadowColor', more: [
      scrub('shadowOpacity', { label: 'אטימות', unit: '%', min: 0, max: 100, step: 1, px: 0.5 }),
      scrub('shadowDistance', { label: 'מרחק', unit: '%', min: 0, max: 50, step: 1, px: 0.25 }),
      scrub('shadowSoftness', { label: 'טשטוש', unit: '%', min: 0, max: 100, step: 1, px: 0.5 }),
      scrub('shadowAngle', { label: 'כיוון', unit: '°', min: 0, max: 359, step: 1, px: 1 })
    ] });

    appear({ name: 'רקע', toggle: 'box', color: 'boxColor', more: [
      scrub('boxOpacity', { label: 'אטימות', unit: '%', min: 0, max: 100, step: 1, px: 0.5 }),
      scrub('boxPadX', { label: 'ריווח לצדדים', unit: '%', min: 0, max: 150, step: 1, px: 0.5 }),
      scrub('boxPadY', { label: 'ריווח למעלה ולמטה', unit: '%', min: 0, max: 100, step: 1, px: 0.5 }),
      scrub('boxRadius', { label: 'פינות', unit: '%', min: 0, max: 100, step: 1, px: 0.5 })
    ] });

    appear({ name: 'הדגשת המילה שנאמרת', toggle: 'highlight', color: 'highlightColor' });

    function sync() {
      var lk = api.look();
      syncers.forEach(function (fn) { fn(lk); });
    }
    return sync;
  }

  root.KolProps = { build: build, SWATCHES: SWATCHES };
})(window);
