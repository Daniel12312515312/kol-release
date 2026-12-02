/*
 * Installed fonts for both apps, and the font picker sheet.
 * Premiere: the engine scans the PC's font folders (engine/kol_fonts.py).
 * After Effects: its own list (includes Adobe Fonts) plus the scan's "can draw Hebrew" check.
 */
(function (root) {
  'use strict';

  var H = root.KolHost, E = root.KolEngine;
  var req = H.node;
  var path = req && req('path');

  var FALLBACK = [
    { ps: 'ArialMT', family: 'Arial', style: 'Regular', hebrew: true },
    { ps: 'Arial-BoldMT', family: 'Arial', style: 'Bold', hebrew: true },
    { ps: 'SegoeUI', family: 'Segoe UI', style: 'Regular', hebrew: true },
    { ps: 'SegoeUI-Bold', family: 'Segoe UI', style: 'Bold', hebrew: true },
    { ps: 'Tahoma', family: 'Tahoma', style: 'Regular', hebrew: true },
    { ps: 'Tahoma-Bold', family: 'Tahoma', style: 'Bold', hebrew: true }
  ];

  var list = FALLBACK, byPs = {}, families = [], famIndex = {};

  function index(fonts) {
    list = fonts && fonts.length ? fonts : FALLBACK;
    byPs = {};
    famIndex = {};
    families = [];
    list.forEach(function (f) {
      byPs[f.ps] = f;
      var fam = famIndex[f.family];
      if (!fam) { fam = famIndex[f.family] = { family: f.family, faces: [], hebrew: false, key: f.family.toLowerCase() }; families.push(fam); }
      fam.faces.push(f);
      if (f.hebrew) fam.hebrew = true;
    });
    families.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
  }
  index(FALLBACK);

  // Resolves to the font list; `shared` is { read(name), write(name, data) } for %APPDATA%\Kol.
  function load(engineRoot, isAE, shared) {
    var cache = shared.dir ? path.join(shared.dir, 'fonts-index.json') : '';
    var scan = E.available
      ? E.run(engineRoot, 'kol_fonts.py', [cache]).promise.then(function (ev) { return ev.fonts || []; })
      : Promise.resolve(FALLBACK);
    return scan.catch(function () { return []; }).then(function (scanned) {
      var heb = {};
      scanned.forEach(function (f) { heb[f.ps] = f.hebrew; });
      if (isAE) {
        // AE knows Adobe Fonts too; it's slow to ask, so this runs after the panel is up.
        return H.call('fonts').then(function (aeFonts) {
          var out = (aeFonts || []).map(function (f) {
            return { ps: f.ps, family: f.family, style: f.style, hebrew: heb[f.ps] === undefined ? null : heb[f.ps] };
          });
          if (out.length) shared.write('fonts.json', out);
          return out.length ? out : scanned;
        }, function () { return scanned; });
      }
      // Premiere: the scan, plus fonts only AE knows about (Adobe Fonts) from its last list.
      var seen = {};
      scanned.forEach(function (f) { seen[f.ps] = 1; });
      var fromAE = (shared.read('fonts.json', []) || []).filter(function (f) { return !seen[f.ps]; });
      return scanned.concat(fromAE.map(function (f) { return { ps: f.ps, family: f.family, style: f.style, hebrew: f.hebrew == null ? null : f.hebrew }; }));
    }).then(function (fonts) {
      index(fonts);
      return list;
    });
  }

  /* ---------- picker sheet ---------- */

  var ROW_H = 44;
  var sheet, listEl, spacer, searchEl, hebEl, countEl, onPick = null, onHover = null, current = null, shown = [];

  function $(id) { return document.getElementById(id); }

  function filter() {
    var q = searchEl.value.trim().toLowerCase();
    var hebOnly = hebEl.checked;
    shown = families.filter(function (f) {
      if (hebOnly && f.hebrew !== true) return false;
      return !q || f.key.indexOf(q) >= 0;
    });
    countEl.textContent = shown.length + ' גופנים' + (hebOnly ? ' עם עברית' : '');
    spacer.style.height = (shown.length * ROW_H) + 'px';
    listEl.scrollTop = 0;
    paint();
  }

  // Only the rows on screen exist, so hundreds of fonts don't load at once.
  var painted = {};
  function paint() {
    var top = listEl.scrollTop, h = listEl.clientHeight || 400;
    var from = Math.max(0, Math.floor(top / ROW_H) - 4), to = Math.min(shown.length, Math.ceil((top + h) / ROW_H) + 4);
    var keep = {};
    for (var i = from; i < to; i++) {
      var fam = shown[i];
      var id = i + ':' + fam.family;
      keep[id] = 1;
      if (painted[id]) continue;
      var row = document.createElement('div');
      row.className = 'font-row' + (current && current.family === fam.family ? ' on' : '');
      row.style.top = (i * ROW_H) + 'px';
      var name = document.createElement('span');
      name.className = 'fn';
      name.textContent = fam.family;
      name.style.fontFamily = '"' + fam.family + '", Arial';
      row.appendChild(name);
      if (fam.hebrew) {
        var b = document.createElement('span');
        b.className = 'heb';
        b.textContent = 'עברית';
        b.style.fontFamily = '"' + fam.family + '", Arial';
        row.appendChild(b);
      }
      var n = document.createElement('span');
      n.className = 'styles';
      n.textContent = fam.faces.length > 1 ? fam.faces.length + ' משקלים' : '';
      row.appendChild(n);
      row.addEventListener('click', choose.bind(null, fam));
      row.addEventListener('mouseenter', hover.bind(null, fam));
      listEl.appendChild(row);
      painted[id] = row;
    }
    Object.keys(painted).forEach(function (k) {
      if (!keep[k]) { listEl.removeChild(painted[k]); delete painted[k]; }
    });
  }

  function clearRows() {
    Object.keys(painted).forEach(function (k) { listEl.removeChild(painted[k]); });
    painted = {};
  }

  // Keeps the weight the user had (bold stays bold) when switching family.
  function bestFace(fam) {
    var was = current ? String(current.style) : 'Regular';
    var w = root.KolStyle.cssWeight(was), italic = /italic|oblique/i.test(was);
    var best = fam.faces[0], bestScore = 1e9;
    fam.faces.forEach(function (f) {
      var score = Math.abs(root.KolStyle.cssWeight(f.style) - w) + (/italic|oblique/i.test(f.style) !== italic ? 1000 : 0);
      if (score < bestScore) { best = f; bestScore = score; }
    });
    return best;
  }

  function choose(fam) {
    var ps = bestFace(fam).ps, pick = onPick;
    close();
    if (pick) pick(ps);
  }

  // Pointing at a font shows it on the live preview (which the sheet leaves visible).
  function hover(fam) { if (onHover) onHover(fam ? bestFace(fam).ps : null); }

  var scrollQueued = false;
  function init() {
    if (sheet) return;
    sheet = $('fontSheet');
    listEl = $('fontList');
    searchEl = $('fontSearch');
    hebEl = $('fontHebOnly');
    countEl = $('fontCount');
    spacer = document.createElement('div');
    listEl.appendChild(spacer);
    listEl.addEventListener('scroll', function () {
      if (scrollQueued) return;
      scrollQueued = true;
      requestAnimationFrame(function () { scrollQueued = false; paint(); });
    });
    searchEl.addEventListener('input', function () { clearRows(); filter(); });
    hebEl.addEventListener('change', function () { clearRows(); filter(); });
    $('fontClose').addEventListener('click', close);
    listEl.addEventListener('mouseleave', function () { hover(null); });
    sheet.addEventListener('click', function (e) { if (e.target === sheet) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.classList.contains('hidden')) close(); });
  }

  // pick(ps) when a font is chosen; hover(ps | null) while pointing at one.
  function open(ps, hebrewText, pick, hoverFn) {
    init();
    current = byPs[ps] || null;
    onPick = pick;
    onHover = hoverFn || null;
    hebEl.checked = !!hebrewText;
    searchEl.value = '';
    clearRows();
    sheet.classList.remove('hidden');
    root.KolUI.besidePreview(sheet);
    filter();
    if (current) {
      var at = shown.map(function (f) { return f.family; }).indexOf(current.family);
      if (at > 3) listEl.scrollTop = (at - 3) * ROW_H;
      paint();
    }
    searchEl.focus();
  }

  function close() {
    if (sheet) sheet.classList.add('hidden');
    clearRows();
    if (root.KolUI) root.KolUI.endEditing();
    if (onHover) onHover(null);
    onHover = null;
  }

  root.KolFonts = {
    load: load,
    open: open,
    info: function (ps) { return byPs[ps]; },
    faces: function (family) { return famIndex[family] ? famIndex[family].faces : []; },
    list: function () { return list; }
  };
})(window);
