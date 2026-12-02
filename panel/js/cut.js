/*
 * Dead-air cut (Premiere, Sound tab): find where nobody speaks, review the list, then build
 * "<sequence> – ערוך": a copy with those parts extracted. Music tracks are locked, so they
 * stay whole; the original sequence isn't touched.
 */
(function () {
  'use strict';

  var H = window.KolHost, E = window.KolEngine, A = window.KolApp;
  var req = H.node;
  var fs = req && req('fs');
  var path = req && req('path');
  var settings = A.settings;

  function $(id) { return document.getElementById(id); }

  var job = null, busy = false, found = null; // found: { seqId, name, duration, fps, cuts: [{start,end,long,on}] }

  function progress(label, pct) {
    $('cutProgress').classList.remove('hidden');
    $('cutLabel').textContent = label;
    var fill = $('cutFill');
    fill.parentNode.classList.toggle('busy', pct == null);
    fill.style.width = (pct || 0) + '%';
    $('cutPct').textContent = pct == null ? '' : Math.round(pct) + '%';
  }
  function hideProgress() { $('cutProgress').classList.add('hidden'); }
  function showError(msg) {
    $('cutError').textContent = msg || '';
    $('cutError').classList.toggle('hidden', !msg);
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function clock(sec) {
    sec = Math.max(0, sec);
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  function span(sec) {
    sec = Math.round(sec);
    return sec >= 60 ? Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2) + ' דק׳' : sec + ' שנ׳';
  }

  /* ---------- music tracks ---------- */

  function loadTracks() {
    return H.call('audioTrackList').then(function (r) {
      var box = $('cutTracks');
      box.innerHTML = '';
      r.tracks.forEach(function (t) {
        var b = document.createElement('button');
        b.className = 'chip-btn' + (settings.cutMusic.indexOf(t.index) >= 0 ? ' on' : '');
        b.textContent = 'A' + (t.index + 1) + ' ';
        var n = document.createElement('span');
        n.className = 'n';
        n.textContent = (t.name && t.name !== 'A' + (t.index + 1) ? t.name + ' · ' : '') + t.clips + ' קליפים' + (t.muted ? ' · מושתק' : '');
        b.appendChild(n);
        b.title = 'לחיצה: מסלול מוזיקה (לא נחתך)';
        b.addEventListener('click', function () {
          var at = settings.cutMusic.indexOf(t.index);
          if (at >= 0) settings.cutMusic.splice(at, 1); else settings.cutMusic.push(t.index);
          b.classList.toggle('on', at < 0);
          A.saveSettings();
        });
        box.appendChild(b);
      });
    }).catch(function () { $('cutTracks').textContent = 'פתח רצף בטיימליין'; });
  }

  /* ---------- 1. find ---------- */

  function find() {
    if (busy) return;
    busy = true;
    showError('');
    $('cutResult').classList.add('hidden');
    $('cutFind').disabled = true;
    $('cutCancel').classList.remove('hidden');
    progress('קורא את הטיימליין…', null);
    var tmp = null;
    A.refreshInfo().catch(function () {}).then(function () {
      return H.call('timelineAudio', { range: 'all' });
    }).then(function (tl) {
      if (!tl.clips.length) throw new Error('אין ברצף קליפים עם סאונד.');
      tmp = path.join(E.tempDir(), 'cut-' + Date.now() + '.json');
      fs.writeFileSync(tmp, JSON.stringify(tl), 'utf8');
      job = E.run(settings.engineRoot, 'kol_silence.py', [
        '--timeline', tmp, '--exclude', settings.cutMusic.join(','),
        '--min-silence', String(settings.cutMin), '--pad', String(settings.cutPad), '--long', '5'
      ], function (ev) {
        if (ev.stage === 'mixing') progress('בונה את הסאונד ברקע…', ev.pct == null ? null : ev.pct);
        if (ev.stage === 'detecting') progress('מזהה איפה מדברים…', null);
      });
      return job.promise.then(function (r) { r.seqId = tl.seqId; r.name = tl.name; r.fps = tl.fps; return r; });
    }).then(function (r) {
      found = r;
      r.cuts.forEach(function (c) { c.on = !c.long; });
      hideProgress();
      render();
    }).catch(function (e) {
      hideProgress();
      if (e.message !== 'cancelled') showError(e.message);
    }).then(function () {
      if (tmp) try { fs.unlinkSync(tmp); } catch (e) {}
      job = null;
      busy = false;
      $('cutFind').disabled = false;
      $('cutCancel').classList.add('hidden');
    });
  }

  /* ---------- 2. review ---------- */

  function summary() {
    var n = 0, total = 0;
    found.cuts.forEach(function (c) { if (c.on) { n++; total += c.end - c.start; } });
    var el = $('cutSummary');
    el.textContent = '';
    if (!found.cuts.length) { el.textContent = 'לא נמצאו קטעים מתים – הדיבור רציף.'; return; }
    el.appendChild(document.createTextNode(n + ' חיתוכים · חוסך '));
    var b = document.createElement('b');
    b.textContent = span(total);
    el.appendChild(b);
    el.appendChild(document.createTextNode(' · ' + span(found.duration) + ' ← ' + span(found.duration - total)));
    var longs = found.cuts.filter(function (c) { return c.long; }).length;
    if (longs) el.appendChild(document.createTextNode(' · ' + longs + ' שקטים ארוכים (מעל 5 שנ׳) לא מסומנים – אולי B-roll או פתיח'));
    $('cutApply').disabled = !n;
  }

  function render() {
    var list = $('cutList');
    list.innerHTML = '';
    var frag = document.createDocumentFragment();
    found.cuts.forEach(function (c) {
      var row = document.createElement('label');
      row.className = 'cut-row';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = c.on;
      cb.addEventListener('change', function () { c.on = cb.checked; summary(); });
      var t = document.createElement('button');
      t.className = 'time';
      t.dir = 'ltr';
      t.textContent = clock(c.start) + ' → ' + clock(c.end);
      t.title = 'קפוץ לכאן בטיימליין';
      t.addEventListener('click', function (e) {
        e.preventDefault();
        H.call('seek', { t: c.start }).catch(function () {});
      });
      var len = document.createElement('span');
      len.className = 'len';
      len.textContent = (c.end - c.start).toFixed(1) + 's';
      row.appendChild(cb);
      row.appendChild(t);
      if (c.long) {
        var ch = document.createElement('span');
        ch.className = 'chip';
        ch.textContent = 'ארוך';
        row.appendChild(ch);
      }
      row.appendChild(len);
      frag.appendChild(row);
    });
    list.appendChild(frag);
    $('cutResult').classList.remove('hidden');
    summary();
  }

  function setAll(on) {
    if (!found) return;
    found.cuts.forEach(function (c) { c.on = on; });
    render();
  }

  /* ---------- 3. apply in a copy ---------- */

  function apply() {
    if (busy || !found) return;
    var cuts = found.cuts.filter(function (c) { return c.on; })
      .map(function (c) { return { start: c.start, end: c.end }; })
      .sort(function (a, b) { return b.start - a.start; }); // latest first: earlier times stay put
    if (!cuts.length) return;
    busy = true;
    showError('');
    $('cutApply').disabled = true;
    $('cutFind').disabled = true;
    progress('משכפל את הרצף…', null);
    var copy = null, t0 = Date.now();
    H.call('makeCutCopy', { seqId: found.seqId, musicTracks: settings.cutMusic.slice() }).then(function (r) {
      copy = r;
      function step(from) {
        if (from >= cuts.length) return Promise.resolve();
        progress('חותך… ' + from + '/' + cuts.length, from / cuts.length * 100);
        return H.call('applyCuts', { seqId: copy.seqId, cuts: cuts, from: from, budgetMs: 300, musicTracks: settings.cutMusic.slice() }).then(function (res) {
          return wait(40).then(function () { return step(res.next > from ? res.next : from + 1); });
        }, function (e) {
          var m = /KOL_NEED_ACTIVE:(.*?)(?: \(line \d+\))?$/.exec(e.message || '');
          if (!m) throw e;
          progress('פתח את הרצף "' + m[1] + '" בטיימליין ואמשיך לבד', null);
          return wait(1500).then(function () { return step(from); });
        });
      }
      return step(0);
    }).then(function () {
      return H.call('finishCuts', { seqId: copy.seqId, musicTracks: settings.cutMusic.slice() });
    }).then(function (r) {
      progress('הושלם · ' + cuts.length + ' חיתוכים · ' + span((Date.now() - t0) / 1000), 100);
      A.toast('נוצר "' + copy.name + '" · ' + span(found.duration) + ' ← ' + span(r.duration), 'ok');
    }).catch(function (e) {
      hideProgress();
      showError(e.message);
      if (copy) H.call('finishCuts', { seqId: copy.seqId, musicTracks: settings.cutMusic.slice(), repair: false }).catch(function () {});
    }).then(function () {
      busy = false;
      $('cutApply').disabled = false;
      $('cutFind').disabled = false;
    });
  }

  /* ---------- wire up ---------- */

  function bindRange(id, key, fmt) {
    var el = $(id), out = $(id + 'Val');
    el.value = settings[key];
    out.textContent = fmt(settings[key]);
    el.addEventListener('input', function () {
      settings[key] = parseFloat(el.value);
      out.textContent = fmt(settings[key]);
      A.saveSettings();
    });
  }
  bindRange('cutMin', 'cutMin', function (v) { return (+v).toFixed(2) + 's'; });
  bindRange('cutPad', 'cutPad', function (v) { return (+v).toFixed(2) + 's'; });
  $('cutFind').addEventListener('click', find);
  $('cutCancel').addEventListener('click', function () { if (job) job.cancel(); });
  $('cutAll').addEventListener('click', function () { setAll(true); });
  $('cutNone').addEventListener('click', function () { setAll(false); });
  $('cutApply').addEventListener('click', apply);

  // Track list follows the open sequence: refresh when the Sound tab is opened.
  var tabBtn = document.querySelector('#viewTabs [data-v=sound]');
  if (tabBtn) tabBtn.addEventListener('click', loadTracks);
  if (settings.view === 'sound') H.init().then(loadTracks).catch(function () {});
})();
