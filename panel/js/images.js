/*
 * Images tab: full-quality paste from the clipboard and background removal.
 */
(function () {
  'use strict';

  var H = window.KolHost, E = window.KolEngine, A = window.KolApp;
  var req = H.node;
  var path = req && req('path');
  var os = req && req('os');
  var isAE = H.id === 'AEFT';
  var settings = A.settings;

  function $(id) { return document.getElementById(id); }

  function imagesDir() {
    if (!req) return '';
    var info = A.info() || {};
    return info.projectDir ? path.join(info.projectDir, 'Kol Images') : path.join(os.homedir(), 'Documents', 'Kol Images');
  }

  function fwd(p) { return String(p).replace(/\\/g, '/'); }

  function progress(prefix, label, pct) {
    $(prefix + 'Progress').classList.remove('hidden');
    $(prefix + 'Label').textContent = label;
    var fill = $(prefix + 'Fill');
    fill.parentNode.classList.toggle('busy', pct == null);
    fill.style.width = (pct || 0) + '%';
    $(prefix + 'Pct').textContent = pct == null ? '' : Math.round(pct) + '%';
  }

  function hideProgress(prefix) { $(prefix + 'Progress').classList.add('hidden'); }

  function showError(prefix, msg) {
    var el = $(prefix + 'Error');
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
  }

  function fmtEta(sec) {
    if (sec == null) return '';
    if (sec < 60) return 'עוד ~' + Math.max(1, Math.round(sec)) + ' שנ׳';
    return 'עוד ~' + Math.round(sec / 60) + ' דק׳';
  }

  function bgLabel(ev, what) {
    if (ev.type === 'status' && ev.stage === 'loading') return 'טוען את מודל הסרת הרקע…';
    if (ev.type === 'status' && ev.stage === 'loaded') return 'מסיר רקע ' + what + '…';
    if (ev.type === 'progress' && ev.frames) return 'פריים ' + ev.frame + '/' + ev.frames + ' · ' + fmtEta(ev.eta);
    return 'מסיר רקע ' + what + '…';
  }

  function nobgName(file, suffix) {
    var base = path.basename(file).replace(/\.[^.]+$/, '');
    return path.join(imagesDir(), base + '_nobg' + (suffix || '') );
  }

  function ensureTarget() {
    return A.refreshInfo().then(function (info) {
      if (!A.hasTarget(info)) throw new Error(isAE ? 'פתח קומפוזיציה בטיימליין.' : 'פתח רצף (Sequence) בטיימליין.');
      return info;
    });
  }

  /* ---------- paste ---------- */

  var pasting = false;

  function preview(file, note) {
    var fig = $('pastePreview');
    if (file.kind !== 'image') { fig.classList.add('hidden'); return; }
    fig.classList.remove('hidden');
    $('pasteImg').src = req ? 'file:///' + fwd(file.path) + '?t=' + Date.now() : file.path;
    var meta = file.width ? file.width + '×' + file.height + ' · ' : '';
    $('pasteMeta').textContent = meta + file.name + (note ? ' · ' + note : '');
  }

  function paste() {
    if (pasting) return;
    pasting = true;
    $('btnPaste').disabled = true;
    showError('paste', '');
    progress('paste', 'קורא מהלוח…', null);
    var files;
    ensureTarget().then(function () {
      return E.clipboard(settings.engineRoot, imagesDir()).promise;
    }).then(function (res) {
      files = res.files;
      preview(files[0], files.length > 1 ? '+' + (files.length - 1) + ' קבצים' : '');
      if (!settings.pasteRemoveBg) return;
      // Remove the background from each pasted image, one after another.
      return files.reduce(function (chain, f) {
        return chain.then(function () {
          if (f.kind !== 'image') return;
          var out = nobgName(f.path, '.png');
          return E.removeBg({ engineRoot: settings.engineRoot, device: settings.device, input: f.path, out: out },
            function (ev) { progress('paste', bgLabel(ev, ''), ev.pct != null ? ev.pct : null); })
            .promise.then(function () {
              f.path = out;
              f.name = path ? path.basename(out) : out;
              preview(f, 'ללא רקע');
            });
        });
      }, Promise.resolve());
    }).then(function () {
      progress('paste', 'מכניס לטיימליין…', null);
      return H.call('placeMedia', { files: files.map(function (f) { return fwd(f.path); }) });
    }).then(function (res) {
      hideProgress('paste');
      var f = files[0];
      A.toast(files.length > 1 ? 'נוספו ' + res.count + ' קבצים באיכות מלאה'
        : 'נוספה תמונה באיכות מלאה' + (f.width ? ' (⁦' + f.width + '×' + f.height + '⁩)' : ''), 'ok');
    }).catch(function (e) {
      hideProgress('paste');
      showError('paste', e.message);
    }).then(function () {
      pasting = false;
      $('btnPaste').disabled = false;
    });
  }

  /* ---------- remove background from the selected layer/clip ---------- */

  var bgJob = null;

  function removeSelected() {
    if (bgJob) return;
    showError('bg', '');
    $('btnRemoveBg').disabled = true;
    progress('bg', 'בודק את השכבה הנבחרת…', null);
    var sel;
    ensureTarget().then(function () {
      return H.call('selectedMedia');
    }).then(function (s) {
      sel = s;
      var video = sel.kind === 'video';
      var suffix = video
        ? (sel.full ? '' : '_' + Math.round(sel.start * 100) + '-' + Math.round(sel.end * 100)) + '.mov'
        : '.png';
      sel.out = nobgName(sel.path, suffix);
      $('btnCancelBg').classList.remove('hidden');
      bgJob = E.removeBg({
        engineRoot: settings.engineRoot, device: settings.device,
        input: sel.path, out: sel.out,
        start: video && !sel.full ? sel.start : 0,
        end: video && !sel.full ? sel.end : 0
      }, function (ev) {
        progress('bg', bgLabel(ev, video ? 'מהווידאו' : 'מהתמונה'), ev.type === 'progress' ? ev.pct : null);
      });
      return bgJob.promise;
    }).then(function (res) {
      progress('bg', 'מכניס לטיימליין…', null);
      sel.path = fwd(res.out);
      return H.call('applyMatted', sel);
    }).then(function () {
      hideProgress('bg');
      A.toast('הרקע הוסר – השכבה החדשה מעל המקור', 'ok');
    }).catch(function (e) {
      hideProgress('bg');
      if (e.message !== 'cancelled') showError('bg', e.message);
      else A.toast('הסרת הרקע בוטלה');
    }).then(function () {
      bgJob = null;
      $('btnRemoveBg').disabled = false;
      $('btnCancelBg').classList.add('hidden');
    });
  }

  /* ---------- auto import: every image copied anywhere goes into the project ---------- */

  // A tiny engine process (kol_clipwatch.py) watches the clipboard while the switch is on and
  // reports each copied picture or image file; it ends with the panel.
  var watcher = null, importing = Promise.resolve();

  function importCopied(files) {
    importing = importing.then(function () {
      return H.call('importImages', { files: files.map(function (f) { return fwd(f.path); }) });
    }).then(function (r) {
      var f = files[0];
      A.toast(r.count > 1 ? r.count + ' תמונות נכנסו לפרויקט · Kol Images'
        : 'התמונה נכנסה לפרויקט · Kol Images' + (f.width ? ' (⁦' + f.width + '×' + f.height + '⁩)' : ''), 'ok');
    }, function (e) {
      A.toast('הייבוא האוטומטי נכשל: ' + e.message, 'bad');
    });
  }

  function setAutoImport(on) {
    if (watcher) { watcher.cancel(); watcher = null; }
    if (!on || !E.available) return;
    var job = watcher = E.run(settings.engineRoot, 'kol_clipwatch.py', ['--out-dir', imagesDir()], function (ev) {
      if (ev.type === 'image' && ev.files && ev.files.length) importCopied(ev.files);
    });
    job.promise.catch(function (e) {
      if (watcher !== job || e.message === 'cancelled') return;
      watcher = null;
      A.toast('הייבוא האוטומטי נעצר: ' + e.message.split('\n')[0], 'bad');
    });
  }

  $('autoImport').checked = settings.autoImport;
  $('autoImport').addEventListener('change', function () {
    settings.autoImport = this.checked;
    A.saveSettings();
    setAutoImport(this.checked);
    if (this.checked) A.toast('מעכשיו כל תמונה שתעתיק תיכנס לפרויקט');
  });
  // Started once the panel knows the project (pictures are saved next to it).
  if (settings.autoImport) A.refreshInfo().catch(function () {}).then(function () { setAutoImport(true); });

  /* ---------- wire up ---------- */

  $('pasteRemoveBg').checked = settings.pasteRemoveBg;
  $('pasteRemoveBg').addEventListener('change', function () {
    settings.pasteRemoveBg = this.checked;
    A.saveSettings();
  });
  $('btnPaste').addEventListener('click', paste);
  $('btnRemoveBg').addEventListener('click', removeSelected);
  $('btnCancelBg').addEventListener('click', function () { if (bgJob) bgJob.cancel(); });

  // Ctrl+V inside the panel pastes (when not typing in a field).
  document.addEventListener('paste', function (e) {
    if (!document.body.classList.contains('view-images')) return;
    var t = e.target && e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA') return;
    e.preventDefault();
    paste();
  });
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey && (e.key === 'v' || e.keyCode === 86))) return;
    if (!document.body.classList.contains('view-images')) return;
    var t = e.target && e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA') return;
    paste();
  });
  // Ask the host to deliver Ctrl+V to the panel instead of handling it itself.
  try {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.registerKeyEventsInterest(JSON.stringify([{ keyCode: 86, ctrlKey: true }]));
    }
  } catch (e) {}
})();
