/*
 * Sound tab (Premiere and After Effects): isolate voices from music and background noise on the selected clip(s).
 * The engine (engine/kol_audio.py) separates on the GPU; the result goes on a free audio track
 * under the original, same timing, and the original is muted (not deleted).
 */
(function () {
  'use strict';

  var H = window.KolHost, E = window.KolEngine, A = window.KolApp;
  var req = H.node;
  var path = req && req('path');
  var os = req && req('os');
  var settings = A.settings;

  function $(id) { return document.getElementById(id); }

  var job = null, cancelled = false;

  function outDir() {
    var info = A.info() || {};
    var base = info.projectDir || (os ? path.join(os.homedir(), 'Documents') : '');
    return path ? path.join(base, 'Kol Audio') : 'Kol Audio';
  }

  function progress(label, pct) {
    $('sndProgress').classList.remove('hidden');
    $('sndLabel').textContent = label;
    var fill = $('sndFill');
    fill.parentNode.classList.toggle('busy', pct == null);
    fill.style.width = (pct || 0) + '%';
    $('sndPct').textContent = pct == null ? '' : Math.round(pct) + '%';
  }

  function showError(msg) {
    $('sndError').textContent = msg || '';
    $('sndError').classList.toggle('hidden', !msg);
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    return sec >= 60 ? Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2) + ' דק׳' : sec + ' שנ׳';
  }

  var STAGES = {
    extract: 'מכין את הסאונד',
    models: 'טוען מודל',
    download: 'מוריד מודל (פעם אחת)',
    separate: 'מפריד קול ממוזיקה',
    denoise: 'מנקה רעשי רקע',
    dereverb: 'מסיר הד',
    write: 'שומר'
  };

  // "models" progress events only come while a model file is downloading.
  function label(ev, prefix) {
    var name = STAGES[ev.stage === 'models' && ev.type === 'progress' ? 'download' : ev.stage] || '';
    var eta = ev.eta != null ? ' · עוד ~' + fmtTime(ev.eta) : '';
    var step = ev.step && ev.steps > 1 ? ' (' + ev.step + '/' + ev.steps + ')' : '';
    return prefix + name + step + eta;
  }

  function runClip(clip, info, index, total) {
    var prefix = total > 1 ? 'קליפ ' + (index + 1) + '/' + total + ' · ' : '';
    var args = [
      '--input', clip.path,
      '--start', String(clip.srcIn),
      '--duration', String(clip.end - clip.start),
      '--stream', String(clip.group > 1 ? clip.rank : -1),
      '--out-dir', outDir(),
      '--name', clip.name,
      '--want', settings.sndWant,
      '--device', settings.device || 'auto'
    ];
    if (settings.sndDenoise) args.push('--denoise');
    if (settings.sndDereverb) args.push('--dereverb');
    progress(prefix + 'מתחיל…', null);
    job = E.run(settings.engineRoot, 'kol_audio.py', args, function (ev) {
      if (ev.type === 'progress' || ev.type === 'status') progress(label(ev, prefix), ev.pct == null ? null : ev.pct);
    });
    return job.promise.then(function (ev) {
      progress(prefix + 'מכניס לטיימליין…', null);
      var files = (ev.files || []).map(function (f) { return { path: f.path.replace(/\\/g, '/'), kind: f.kind }; });
      return H.call('placeIsolated', { seqId: info.seqId, nodeId: clip.nodeId, files: files });
    });
  }

  function go() {
    if (job) return;
    cancelled = false;
    showError('');
    $('sndGo').disabled = true;
    $('sndCancel').classList.remove('hidden');
    progress('בודק מה נבחר…', null);
    var t0 = Date.now(), done = 0;
    A.refreshInfo().catch(function () {}).then(function () {
      return H.call('selectedAudio');
    }).then(function (info) {
      var clips = info.clips;
      return clips.reduce(function (p, clip, i) {
        return p.then(function () {
          if (cancelled) throw new Error('cancelled');
          return runClip(clip, info, i, clips.length).then(function () { done++; });
        });
      }, Promise.resolve());
    }).then(function () {
      progress('הושלם · ' + done + (done === 1 ? ' קליפ' : ' קליפים') + ' · ' + fmtTime((Date.now() - t0) / 1000), 100);
      A.toast('הקול בודד – הוא במסלול מתחת למקור, והמקור מושתק', 'ok');
    }).catch(function (e) {
      $('sndProgress').classList.add('hidden');
      if (e.message === 'cancelled') { A.toast('בוטל'); return; }
      showError(e.message);
    }).then(function () {
      job = null;
      $('sndGo').disabled = false;
      $('sndCancel').classList.add('hidden');
    });
  }

  /* ---------- wire up ---------- */

  var want = $('sndWant').querySelectorAll('button');
  function markWant() {
    for (var i = 0; i < want.length; i++) want[i].classList.toggle('on', want[i].getAttribute('data-v') === settings.sndWant);
  }
  for (var i = 0; i < want.length; i++) {
    want[i].addEventListener('click', function () {
      settings.sndWant = this.getAttribute('data-v');
      A.saveSettings();
      markWant();
    });
  }
  markWant();
  ['sndDenoise', 'sndDereverb'].forEach(function (k) {
    $(k).checked = !!settings[k];
    $(k).addEventListener('change', function () { settings[k] = this.checked; A.saveSettings(); });
  });
  $('sndGo').addEventListener('click', go);
  $('sndCancel').addEventListener('click', function () {
    cancelled = true;
    if (job) job.cancel();
  });
})();
