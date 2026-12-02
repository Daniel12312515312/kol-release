/*
 * Video tab (Premiere): the stabilizer and the object cut-out.
 * Stabilizer: kol_stab.py measures the shake; the counter-motion goes on the clip itself as
 * keyframes (ppro.jsx applyStab) – no new file, undoable. A scan lists the shaky clips.
 * Object cut-out: click the object on a frame (kol_object.py, SAM 2), it's followed through the
 * clip, and the object alone (with transparency) is added as a layer above the original.
 */
(function () {
  'use strict';

  var H = window.KolHost, E = window.KolEngine, A = window.KolApp, UI = window.KolUI;
  if (H.id === 'AEFT') return; // Premiere only
  var req = H.node;
  var fs = req && req('fs');
  var path = req && req('path');
  var os = req && req('os');
  var settings = A.settings;

  function $(id) { return document.getElementById(id); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function fwd(p) { return String(p).replace(/\\/g, '/'); }
  function fileUrl(p) { return /^(data|blob|https?):/.test(p) ? p : 'file:///' + fwd(p); }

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
    $(prefix + 'Error').textContent = msg || '';
    $(prefix + 'Error').classList.toggle('hidden', !msg);
  }
  function eta(sec) {
    if (sec == null) return '';
    return sec < 60 ? ' · עוד ~' + Math.max(1, Math.round(sec)) + ' שנ׳' : ' · עוד ~' + Math.round(sec / 60) + ' דק׳';
  }
  function clock(sec) {
    sec = Math.max(0, sec);
    var m = Math.floor(sec / 60), s = Math.floor(sec - m * 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function writeTemp(name, data) {
    var file = path.join(E.tempDir(), name + '-' + Date.now() + '.json');
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');
    return file;
  }

  /* ---------- stabilizer ---------- */

  // The clip's own position/rotation/size before Kol touched it, per clip, for undoing.
  function bases() { try { return JSON.parse(localStorage.getItem('kol.stab') || '{}'); } catch (e) { return {}; } }
  function saveBase(nodeId, base) {
    var all = bases();
    if (base) all[nodeId] = base; else delete all[nodeId];
    try { localStorage.setItem('kol.stab', JSON.stringify(all)); } catch (e) {}
  }

  var stabJob = null, stabBusy = false, shaky = null;

  function setStabBusy(on) {
    stabBusy = on;
    $('stabGo').disabled = on;
    $('stabScan').disabled = on;
    $('stabUndo').disabled = on;
    $('stabAll').disabled = on;
    $('stabCancel').classList.toggle('hidden', !on);
  }

  // Analyses the clips (one engine run) and puts the counter-motion on each.
  function stabilize(seqId, clips) {
    var job = writeTemp('stab-job', {
      mode: 'stabilize', strength: settings.stabStrength, zoom: settings.stabZoom, max_zoom: 1.12,
      clips: clips.map(function (c) { return { id: c.nodeId, path: c.path, src: c.src, dur: c.dur }; })
    });
    var n = clips.length;
    progress('stab', 'מנתח את התנועה' + (n > 1 ? ' (' + n + ' קליפים)' : '') + '…', 0);
    stabJob = E.run(settings.engineRoot, 'kol_stab.py', ['--job', job], function (ev) {
      if (ev.type === 'progress') progress('stab', 'מנתח את התנועה' + (n > 1 ? ' · קליפ ' + (ev.clip + 1) + ' מתוך ' + n : '') + '…', ev.pct);
    });
    var done = [], failed = [], skipped = [];
    return stabJob.promise.then(function (res) {
      try { fs.unlinkSync(job); } catch (e) {}
      stabJob = null;
      return (res.clips || []).reduce(function (chain, r, k) {
        return chain.then(function () {
          if (r.error) { failed.push(r.error); return; }
          var clip = clips.filter(function (c) { return c.nodeId === r.id; })[0];
          // the engine's own check: correcting this clip wouldn't make it steadier, so it stays as it is
          if (r.helps === false) { skipped.push({ clip: clip, steady: r.reason === 'steady' }); return; }
          return applyKeys(seqId, clip, r, k, n).then(function () { done.push(clip); }, function (e) {
            if (e.message !== 'skip') failed.push(clip.name + ': ' + e.message);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      return { done: done, failed: failed, skipped: skipped };
    });
  }

  // Keyframes in short batches (Premiere is locked while each runs).
  function applyKeys(seqId, clip, r, k, n) {
    var file = writeTemp('stab-keys', { keys: r.keys, zoom: r.zoom });
    var prev = bases()[clip.nodeId] || null, base = null;
    function step(from, replace) {
      if (stabBusy === 'cancel') return Promise.reject(new Error('cancelled'));
      return H.call('applyStab', {
        seqId: seqId, nodeId: clip.nodeId, jsonPath: fwd(file), from: from, budgetMs: 250,
        base: base, replace: replace, base0: prev
      }).then(function (res) {
        base = res.base;
        if (from === 0 && !prev) saveBase(clip.nodeId, base);
        progress('stab', 'מוסיף את הייצוב לקליפ' + (n > 1 ? ' ' + (k + 1) + ' מתוך ' + n : '') + '…', res.next / res.total * 100);
        return res.next < res.total ? wait(30).then(function () { return step(res.next, replace); }) : res;
      }, function (e) {
        if (from !== 0 || !/KOL_HAS_KEYS/.test(e.message || '')) throw e;
        // the clip already moves: a previous stabilization (just redo it) or the user's own animation (ask)
        if (prev) return step(0, true);
        return UI.alert({
          title: 'לקליפ כבר יש תנועה',
          message: '"' + clip.name + '" כבר זז, מסתובב או משנה גודל (keyframes). הייצוב יחליף את התנועה הזאת.',
          buttons: [{ label: 'דלג', value: false, cancel: true }, { label: 'החלף', value: true, red: true }]
        }).then(function (ok) {
          if (!ok) throw new Error('skip');
          return step(0, true);
        });
      });
    }
    return step(0, false).then(function (res) {
      try { fs.unlinkSync(file); } catch (e) {}
      return res;
    }, function (e) {
      try { fs.unlinkSync(file); } catch (x) {}
      throw e;
    });
  }

  function runStab(promiseOfClips) {
    if (stabBusy) return;
    showError('stab', '');
    setStabBusy(true);
    var seqId;
    A.refreshInfo().catch(function () {}).then(promiseOfClips).then(function (r) {
      seqId = r.seqId;
      return stabilize(seqId, r.clips).then(function (res) { res.clips = r.clips; return res; });
    }).then(function (res) {
      hideProgress('stab');
      if (res.failed.length && !res.done.length && !res.skipped.length) throw new Error(res.failed.join('\n'));
      var n = res.done.length;
      if (n) {
        // undo touches only the clips that got keyframes now (never a skipped one's own animation)
        UI.toast(n === 1 ? (res.clips.length === 1 ? 'הקליפ יוצב' : 'קליפ אחד יוצב') : n + ' קליפים יוצבו', {
          kind: 'ok', action: 'בטל',
          onAction: function () { undoStab(seqId, res.done); }
        });
      }
      if (res.failed.length) showError('stab', 'לא יוצבו: ' + res.failed.join('\n'));
      if (shaky) markStabilized(res.done, res.skipped);
      if (res.skipped.length) explainSkipped(res.skipped);
    }).catch(function (e) {
      hideProgress('stab');
      if (e.message === 'cancelled') UI.toast('הייצוב בוטל');
      else showError('stab', e.message);
    }).then(function () {
      stabJob = null;
      setStabBusy(false);
    });
  }

  // Clips the stabilizer measured and left alone, and why.
  function explainSkipped(list) {
    function names(l) { return l.map(function (s) { return '"' + s.clip.name + '"'; }).join(', '); }
    var wild = list.filter(function (s) { return !s.steady; }), calm = list.filter(function (s) { return s.steady; });
    var msg = [];
    if (wild.length) {
      msg.push('ב-' + names(wild) + ' הרעד חזק או מורכב מדי לתיקון עם זום קטן – למשל טשטוש מתנועה מהירה, ' +
        'צילום מתוך רכב שקופץ, או אנשים שממלאים את רוב התמונה. ייצוב רק היה מחליף רעד ברעד אחר, אז השארתי ' +
        (wild.length > 1 ? 'אותם' : 'אותו') + ' כמו שהוא.');
    }
    if (calm.length) msg.push(names(calm) + (calm.length > 1 ? ' כמעט לא רועדים' : ' כמעט לא רועד') + ' – אין כאן מה לשפר.');
    return UI.alert({
      title: list.length > 1 ? list.length + ' קליפים נשארו בלי שינוי' : 'הקליפ נשאר בלי שינוי',
      message: msg.join('\n\n'),
      buttons: [{ label: 'הבנתי', value: true, bold: true }]
    });
  }

  function undoStab(seqId, clips) {
    return clips.reduce(function (chain, c) {
      return chain.then(function () {
        return H.call('clearStab', { seqId: seqId, nodeId: c.nodeId, base: bases()[c.nodeId] || null }).then(function () {
          saveBase(c.nodeId, null);
        });
      });
    }, Promise.resolve()).then(function () {
      UI.toast(clips.length > 1 ? 'הייצוב הוסר מ-' + clips.length + ' קליפים' : 'הייצוב הוסר', 'ok');
    }, function (e) { showError('stab', e.message); });
  }

  /* shake scan: which clips of the sequence need it */

  function scan() {
    if (stabBusy) return;
    showError('stab', '');
    setStabBusy(true);
    $('stabResult').classList.add('hidden');
    var seqId, all;
    A.refreshInfo().catch(function () {}).then(function () {
      return H.call('videoClips', {});
    }).then(function (r) {
      seqId = r.seqId;
      // the same piece of media used twice is checked once
      var seen = {};
      all = r.clips;
      var unique = all.filter(function (c) {
        var key = c.path + '|' + c.src.toFixed(2) + '|' + c.dur.toFixed(2);
        if (seen[key]) return false;
        seen[key] = 1;
        return true;
      });
      if (!unique.length) throw new Error('אין ברצף קליפי וידאו.');
      var job = writeTemp('scan-job', { mode: 'scan', clips: unique.map(function (c) { return { id: c.nodeId, path: c.path, src: c.src, dur: c.dur }; }) });
      progress('stab', 'בודק ' + unique.length + ' קליפים…', 0);
      stabJob = E.run(settings.engineRoot, 'kol_stab.py', ['--job', job], function (ev) {
        if (ev.type === 'progress') progress('stab', 'בודק קליפ ' + (ev.clip + 1) + ' מתוך ' + unique.length + '…', ev.pct);
      });
      return stabJob.promise.then(function (res) {
        try { fs.unlinkSync(job); } catch (e) {}
        var byId = {};
        (res.clips || []).forEach(function (x) { byId[x.id] = x; });
        var bykey = {};
        unique.forEach(function (c) { bykey[c.path + '|' + c.src.toFixed(2) + '|' + c.dur.toFixed(2)] = byId[c.nodeId]; });
        all.forEach(function (c) { c.scan = bykey[c.path + '|' + c.src.toFixed(2) + '|' + c.dur.toFixed(2)] || {}; });
      });
    }).then(function () {
      hideProgress('stab');
      shaky = { seqId: seqId, total: all.length, clips: all.filter(function (c) { return c.scan.level && c.scan.level !== 'none'; }) };
      renderShaky();
    }).catch(function (e) {
      hideProgress('stab');
      if (e.message !== 'cancelled') showError('stab', e.message);
    }).then(function () {
      stabJob = null;
      setStabBusy(false);
    });
  }

  function renderShaky() {
    var list = $('stabList'), total = shaky.total;
    list.innerHTML = '';
    var n = shaky.clips.length;
    $('stabSummary').innerHTML = '';
    var b = document.createElement('b');
    b.textContent = n ? n + ' קליפים רועדים' : 'אין קליפים רועדים';
    $('stabSummary').appendChild(b);
    $('stabSummary').appendChild(document.createTextNode(' מתוך ' + total + ' קליפי וידאו ברצף' + (n ? ' · לחיצה על קליף בוחרת אותו בטיימליין' : '')));
    shaky.clips.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'cut-row stab-row';
      var t = document.createElement('button');
      t.className = 'time';
      t.dir = 'ltr';
      t.textContent = clock(c.start);
      var name = document.createElement('span');
      name.className = 'name';
      name.dir = 'auto';
      name.textContent = c.name;
      [t, name].forEach(function (el) {
        el.addEventListener('click', function () { H.call('showClip', { seqId: shaky.seqId, nodeId: c.nodeId }).catch(function () {}); });
      });
      var chip = document.createElement('span');
      chip.className = 'chip' + (c.scan.level === 'strong' ? ' strong' : '');
      chip.textContent = c.scan.level === 'strong' ? 'רועד מאוד' : 'קצת רועד';
      var go = document.createElement('button');
      go.className = 'text-btn';
      go.textContent = c.done ? 'יוצב ✓' : (c.skipped ? 'אין שיפור' : 'ייצב');
      go.disabled = !!(c.done || c.skipped);
      go.addEventListener('click', function () { runStab(function () { return { seqId: shaky.seqId, clips: [c] }; }); });
      row.appendChild(t);
      row.appendChild(name);
      row.appendChild(chip);
      row.appendChild(go);
      list.appendChild(row);
    });
    $('stabAll').classList.toggle('hidden', n < 2);
    $('stabList').classList.toggle('hidden', !n);
    $('stabResult').classList.remove('hidden');
  }

  function markStabilized(clips, skipped) {
    var ids = {}, left = {};
    clips.forEach(function (c) { ids[c.nodeId] = 1; });
    (skipped || []).forEach(function (s) { left[s.clip.nodeId] = 1; });
    shaky.clips.forEach(function (c) {
      if (ids[c.nodeId]) c.done = true;
      if (left[c.nodeId]) c.skipped = true;
    });
    renderShaky();
  }

  /* ---------- object cut-out ---------- */

  var obj = null; // { seqId, clip, at, objects: [{points: [[x, y, 1|0]]}], current, history: [] }
  var objWork = null, maskQueued = false, maskBusy = false;

  function setObjBusy(on) {
    $('objPick').disabled = on;
    $('objCancel').classList.toggle('hidden', !on);
  }

  function pick() {
    showError('obj', '');
    A.refreshInfo().catch(function () {}).then(function () {
      return H.call('videoClips', { selected: true });
    }).then(function (r) {
      var c = r.clips[0];
      var at = Math.min(Math.max(0, (r.playhead - c.start) * (c.speed || 1)), c.dur);
      if (r.playhead < c.start || r.playhead > c.end) at = c.dur / 2;
      obj = { seqId: r.seqId, clip: c, at: at, objects: [{ points: [] }], current: 0, history: [] };
      openSheet();
      return loadFrame(at);
    }).catch(function (e) {
      closeSheet();
      showError('obj', e.message);
    });
  }

  function busy(on) { $('objBusy').classList.toggle('hidden', !on); }

  function loadFrame(at) {
    busy(true);
    var t = $('objTime');
    t.max = Math.max(0.01, obj.clip.dur);
    t.value = at;
    $('objTimeVal').textContent = clock(at);
    return E.object(settings.engineRoot, { cmd: 'open', path: obj.clip.path, src: obj.clip.src, dur: obj.clip.dur, at: at },
      function (ev) { if (ev.stage === 'loading') $('objTimeVal').textContent = 'טוען את המודל…'; }).promise.then(function (r) {
      obj.at = r.at;
      $('objTimeVal').textContent = clock(r.at);
      $('objFrame').src = fileUrl(r.image);
      $('objOverlay').removeAttribute('src');
      obj.objects = [{ points: [] }];
      obj.current = 0;
      obj.history = [];
      renderObjects();
      busy(false);
    }, function (e) {
      busy(false);
      throw e;
    });
  }

  function renderObjects() {
    var list = $('objList');
    list.innerHTML = '';
    obj.objects.forEach(function (o, i) {
      var b = document.createElement('button');
      b.className = 'chip-btn' + (i === obj.current ? ' on' : '');
      b.textContent = 'אובייקט ' + (i + 1);
      b.addEventListener('click', function () { obj.current = i; renderObjects(); });
      list.appendChild(b);
    });
    var add = document.createElement('button');
    add.className = 'chip-btn add';
    add.innerHTML = UI.icon('plus');
    add.appendChild(document.createTextNode('אובייקט'));
    add.disabled = !obj.objects[obj.objects.length - 1].points.length;
    add.addEventListener('click', function () {
      obj.objects.push({ points: [] });
      obj.current = obj.objects.length - 1;
      renderObjects();
    });
    list.appendChild(add);
    var dots = $('objDots');
    dots.innerHTML = '';
    obj.objects.forEach(function (o) {
      o.points.forEach(function (p) {
        var d = document.createElement('i');
        if (!p[2]) d.className = 'neg';
        d.style.left = (p[0] * 100) + '%';
        d.style.top = (p[1] * 100) + '%';
        dots.appendChild(d);
      });
    });
    var any = obj.objects.some(function (o) { return o.points.some(function (p) { return p[2]; }); });
    $('objDone').disabled = !any;
    $('objUndoClick').disabled = !obj.history.length;
  }

  // Clicks come faster than masks: only the latest set of points is sent.
  function updateMask() {
    if (maskBusy) { maskQueued = true; return; }
    maskBusy = true;
    busy(true);
    E.object(settings.engineRoot, { cmd: 'mask', objects: obj.objects }).promise.then(function (r) {
      $('objOverlay').src = fileUrl(r.overlay);
    }, function (e) {
      UI.toast(e.message, 'bad');
    }).then(function () {
      maskBusy = false;
      busy(false);
      if (maskQueued) { maskQueued = false; updateMask(); }
    });
  }

  var objMode = 'add';
  function click(e, negative) {
    if (!obj || !$('objFrame').src) return;
    var r = $('objFrame').getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    var o = obj.objects[obj.current];
    o.points.push([Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000, negative || objMode === 'remove' ? 0 : 1]);
    obj.history.push(obj.current);
    renderObjects();
    updateMask();
  }

  function openSheet() {
    $('objSheet').classList.remove('hidden');
    $('objFrame').removeAttribute('src');
    $('objOverlay').removeAttribute('src');
    renderObjects();
  }
  function closeSheet() { $('objSheet').classList.add('hidden'); }

  function cutOut() {
    var o = obj;
    closeSheet();
    setObjBusy(true);
    showError('obj', '');
    var dir = (A.info() || {}).projectDir ? path.join(A.info().projectDir, 'Kol Video') : path.join(os.homedir(), 'Documents', 'Kol Video');
    var base = o.clip.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 50);
    var out = path.join(dir, base + '_object_' + Date.now() + '.mov');
    var labels = { frames: 'קורא את הקליפ', track: 'עוקב אחרי האובייקט', write: 'כותב את השכבה' };
    progress('obj', 'מתחיל…', null);
    objWork = E.object(settings.engineRoot, {
      cmd: 'track', out: out, sharp: settings.objSharp,
      objects: o.objects.filter(function (x) { return x.points.length; })
    }, function (ev) {
      if (ev.type === 'progress') progress('obj', (labels[ev.stage] || '') + '…' + eta(ev.eta), ev.pct);
      if (ev.stage === 'loading') progress('obj', 'טוען את המודל…', null);
    });
    objWork.promise.then(function (r) {
      progress('obj', 'מוסיף את השכבה לטיימליין…', null);
      return H.call('applyMatted', { nodeId: o.clip.nodeId, path: fwd(r.out), kind: 'video', keep: true, bin: 'Kol Video' });
    }).then(function () {
      hideProgress('obj');
      UI.toast('השכבה של האובייקט נוספה מעל הקליפ', 'ok');
    }).catch(function (e) {
      hideProgress('obj');
      if (e.message === 'cancelled') UI.toast('החיתוך בוטל');
      else showError('obj', e.message);
    }).then(function () {
      objWork = null;
      setObjBusy(false);
    });
  }

  /* ---------- wire up ---------- */

  var strength = $('stabStrength');
  strength.value = settings.stabStrength;
  $('stabStrengthVal').textContent = settings.stabStrength + '%';
  strength.addEventListener('input', function () {
    settings.stabStrength = +strength.value;
    $('stabStrengthVal').textContent = strength.value + '%';
    A.saveSettings();
  });
  $('stabZoom').checked = settings.stabZoom;
  $('stabZoom').addEventListener('change', function () { settings.stabZoom = this.checked; A.saveSettings(); });
  $('stabGo').addEventListener('click', function () { runStab(function () { return H.call('videoClips', { selected: true }); }); });
  $('stabScan').addEventListener('click', scan);
  $('stabAll').addEventListener('click', function () {
    var todo = shaky.clips.filter(function (c) { return !c.done && !c.skipped; });
    if (todo.length) runStab(function () { return { seqId: shaky.seqId, clips: todo }; });
  });
  $('stabUndo').addEventListener('click', function () {
    H.call('videoClips', { selected: true }).then(function (r) { return undoStab(r.seqId, r.clips); })
      .catch(function (e) { showError('stab', e.message); });
  });
  $('stabCancel').addEventListener('click', function () {
    if (stabJob) stabJob.cancel();
    stabBusy = 'cancel';
  });

  $('objSharp').checked = settings.objSharp;
  $('objSharp').addEventListener('change', function () { settings.objSharp = this.checked; A.saveSettings(); });
  $('objPick').addEventListener('click', pick);
  $('objCancel').addEventListener('click', function () { if (objWork) objWork.cancel(); });
  (function () {
    var bs = $('objMode').querySelectorAll('button');
    function mark(v) { for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-v') === v); }
    for (var i = 0; i < bs.length; i++) {
      bs[i].addEventListener('click', function () { objMode = this.getAttribute('data-v'); mark(objMode); });
    }
    mark(objMode);
  })();
  $('objStage').addEventListener('click', function (e) { click(e, false); });
  $('objStage').addEventListener('contextmenu', function (e) { e.preventDefault(); click(e, true); });
  $('objUndoClick').addEventListener('click', function () {
    if (!obj.history.length) return;
    var i = obj.history.pop();
    obj.objects[i].points.pop();
    renderObjects();
    updateMask();
  });
  $('objTime').addEventListener('change', function () {
    loadFrame(+this.value).catch(function (e) { UI.toast(e.message, 'bad'); });
  });
  $('objTime').addEventListener('input', function () { $('objTimeVal').textContent = clock(+this.value); });
  $('objClose').addEventListener('click', closeSheet);
  $('objDone').addEventListener('click', cutOut);
  document.addEventListener('keydown', function (e) {
    if ($('objSheet').classList.contains('hidden')) return;
    if (e.key === 'Escape') closeSheet();
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.keyCode === 90)) $('objUndoClick').click();
  });
})();
