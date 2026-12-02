(function () {
  'use strict';

  var H = window.KolHost, E = window.KolEngine, S = window.KolSeg;
  var req = H.node;
  var fs = req && req('fs');
  var path = req && req('path');
  var isAE = H.id === 'AEFT';

  function $(id) { return document.getElementById(id); }

  /* ---------- settings ---------- */

  var DEFAULTS = {
    engineRoot: 'E:\\Kol',
    device: 'auto',
    batched: true,
    view: 'subs',
    pvPlaying: true,
    posMode: { classic: 'auto', social: 'auto' },
    dlKind: 'mp4',
    dlHeight: 1080,
    sndWant: 'voice',
    sndDenoise: true,
    sndDereverb: false,
    cutMin: 0.5,
    cutPad: 0.15,
    cutMusic: [],
    pasteRemoveBg: false,
    autoImport: false,
    skipLyrics: true,
    stabStrength: 50,
    stabZoom: true,
    objSharp: false,
    lang: 'he',
    prompt: '',
    rangeAE: 'all',
    rangePR: 'all',
    style: 'classic',
    maxChars: 42,
    maxLines: 2,
    minDur: 1.0,
    maxDur: 6.0,
    wordsPerChunk: 3,
    stripPunct: true
  };

  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function merge(base, over) {
    var out = {};
    for (var k in base) {
      if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = merge(base[k], (over || {})[k] || {});
      else out[k] = over && over[k] !== undefined ? over[k] : base[k];
    }
    return out;
  }

  // Each app's panel has its own localStorage, so things both apps share live in %APPDATA%\Kol.
  var SHARED_DIR = req ? path.join(process.env.APPDATA || req('os').homedir(), 'Kol') : null;
  function sharedRead(name, fallback) {
    if (!SHARED_DIR) return fallback;
    try { return JSON.parse(fs.readFileSync(path.join(SHARED_DIR, name), 'utf8')); } catch (e) { return fallback; }
  }
  function sharedWrite(name, data) {
    if (!SHARED_DIR) return;
    try {
      if (!fs.existsSync(SHARED_DIR)) fs.mkdirSync(SHARED_DIR, { recursive: true });
      fs.writeFileSync(path.join(SHARED_DIR, name), JSON.stringify(data), 'utf8');
    } catch (e) {}
  }

  var savedSettings = load('kol.settings', {});
  var settings = merge(DEFAULTS, savedSettings);
  settings.look = {
    classic: KolStyle.normalize('classic', (savedSettings.look || {}).classic, savedSettings),
    social: KolStyle.normalize('social', (savedSettings.look || {}).social, savedSettings)
  };
  settings.presets = sharedRead('presets.json', null) || (Array.isArray(savedSettings.presets) ? savedSettings.presets : []);
  settings.animPresets = sharedRead('anims.json', null) || [];
  var saveTimer;
  function saveSettings() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { store('kol.settings', settings); }, 200);
  }
  function look() { return settings.look[settings.style]; }

  /* ---------- state ---------- */

  var SESSION_KEY = 'kol.session.' + H.id;
  var state = {
    info: null,
    words: null,
    fps: 25,
    offset: 0,
    subs: [],
    history: [],
    fonts: null,
    job: null,
    placing: null
  };
  var saved = load(SESSION_KEY, null);
  if (saved && saved.words) {
    state.words = saved.words;
    state.fps = saved.fps || 25;
    state.offset = saved.offset || 0;
    state.subs = saved.subs || [];
  }
  var sessionTimer;
  function saveSession() {
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(function () {
      store(SESSION_KEY, { words: state.words, fps: state.fps, offset: state.offset, subs: state.subs });
    }, 400);
  }

  /* ---------- small UI helpers ---------- */

  function segmented(el, value, onPick) {
    var buttons = el.querySelectorAll('button');
    function mark(v) {
      for (var i = 0; i < buttons.length; i++) buttons[i].classList.toggle('on', buttons[i].getAttribute('data-v') === String(v));
    }
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function () {
        if (this.disabled) return;
        var v = this.getAttribute('data-v');
        if (onPick(v) !== false) mark(v);
      });
    }
    mark(value);
    return mark;
  }

  function toast(msg, opts) { KolUI.toast(msg, opts); }

  function askName(title, message) {
    return KolUI.alert({
      title: title, message: message, input: { placeholder: 'שם' },
      buttons: [{ label: 'ביטול', value: false, cancel: true }, { label: 'שמור', value: true, bold: true }]
    }).then(function (r) { return r.value && r.text ? r.text : null; });
  }

  function askDelete(name) {
    return KolUI.alert({
      title: 'למחוק את "' + name + '"?',
      buttons: [{ label: 'ביטול', value: false, cancel: true }, { label: 'מחק', value: true, red: true }]
    });
  }

  function fmtDur(sec) { return S.clock(sec, 1).slice(0, 5); }

  /* ---------- host info ---------- */

  // Nothing open to work on: say so plainly, with what to do.
  function showNoTarget(on) {
    $('noTarget').classList.toggle('hidden', !on);
    if (!on) return;
    $('noTargetTitle').textContent = isAE ? 'אין קומפוזיציה פעילה' : 'אין רצף פעיל';
    $('noTargetText').textContent = isAE
      ? 'פתח קומפוזיציה בחלון Project (לחיצה כפולה) או לחץ עליה בטיימליין, ואז בדוק שוב.'
      : 'פתח רצף בטיימליין, ואז בדוק שוב.';
  }
  $('noTargetRetry').addEventListener('click', function () { refreshInfo().catch(function () {}); });

  function hasTarget(info) { return info && (isAE ? info.hasComp : info.hasSeq); }

  function refreshInfo() {
    return H.call('info').then(function (info) {
      state.info = info;
      var el = $('hostText');
      el.textContent = '';
      var b = document.createElement('b');
      b.textContent = isAE ? 'After Effects' : 'Premiere Pro';
      el.appendChild(b);
      if (hasTarget(info)) {
        // name and numbers in their own direction, so Hebrew names don't scramble the numbers
        var nm = document.createElement('bdi');
        nm.textContent = info.name;
        var spec = document.createElement('bdi');
        spec.dir = 'ltr';
        spec.textContent = info.width + '×' + info.height + ' · ' + (Math.round(info.fps * 100) / 100) + 'fps';
        el.appendChild(document.createTextNode(' · '));
        el.appendChild(nm);
        el.appendChild(document.createTextNode(' · '));
        el.appendChild(spec);
      } else {
        el.appendChild(document.createTextNode(isAE ? ' · אין קומפוזיציה פעילה' : ' · אין רצף פעיל'));
      }
      $('hostBar').classList.toggle('live', hasTarget(info));
      showNoTarget(!hasTarget(info));
      updateRangeAvailability();
      previewSoon();
      autoFrame();
      return info;
    }).catch(function (e) {
      $('hostBar').classList.remove('live');
      $('hostText').textContent = 'שגיאה בחיבור לתוכנה: ' + e.message;
      throw e;
    });
  }

  /* ---------- engine status ---------- */

  function setBadge(kind, text) {
    var b = $('engineBadge');
    b.className = 'badge ' + kind;
    b.querySelector('span').textContent = text;
  }

  function checkEngine() {
    setBadge('', 'בודק מנוע…');
    return E.check(settings.engineRoot).then(function (info) {
      $('engineInfo').textContent = JSON.stringify(info, null, 2);
      var models = info.models || {};
      var missing = Object.keys(models).filter(function (k) { return !models[k]; });
      if (missing.length) setBadge('bad', 'חסר מודל');
      else if (info.cuda_devices > 0) setBadge('ok', 'מוכן · GPU');
      else setBadge('warn', 'מוכן · CPU');
      return info;
    }).catch(function (e) {
      $('engineInfo').textContent = e.message;
      setBadge('bad', 'המנוע לא נמצא');
    });
  }

  /* ---------- 1. transcribe ---------- */

  var RANGES = isAE
    ? [['all', 'כל הקומפוזיציה'], ['work', 'Work Area'], ['selected', 'שכבות נבחרות']]
    : [['all', 'כל הרצף'], ['inout', 'In → Out']];

  var markRange;
  (function buildRange() {
    var seg = $('rangeSeg');
    RANGES.forEach(function (r) {
      var b = document.createElement('button');
      b.setAttribute('data-v', r[0]);
      b.textContent = r[1];
      seg.appendChild(b);
    });
    markRange = segmented(seg, isAE ? settings.rangeAE : settings.rangePR, function (v) {
      if (isAE) settings.rangeAE = v; else settings.rangePR = v;
      saveSettings();
    });
  })();

  function updateRangeAvailability() {
    var info = state.info || {};
    if (isAE) return;
    var inout = $('rangeSeg').querySelector('[data-v=inout]');
    inout.disabled = !info.hasInOut;
    if (!info.hasInOut && settings.rangePR === 'inout') { settings.rangePR = 'all'; markRange('all'); }
  }

  function setProgress(label, pct, line) {
    $('progress').classList.remove('hidden');
    $('progressLabel').textContent = label;
    var bar = $('progressFill').parentNode;
    bar.classList.toggle('busy', pct == null);
    $('progressFill').style.width = (pct || 0) + '%';
    $('progressPct').textContent = pct == null ? '' : Math.round(pct) + '%';
    if (line !== undefined) $('progressLine').textContent = line;
  }

  // New subtitles from a transcription come in one after another.
  function markFresh() {
    var list = $('subsList'), rows = list.querySelectorAll('.row');
    for (var i = 0; i < rows.length && i < 30; i++) rows[i].style.setProperty('--i', i);
    list.classList.remove('fresh');
    void list.offsetWidth;
    list.classList.add('fresh');
    clearTimeout(markFresh.timer);
    markFresh.timer = setTimeout(function () { list.classList.remove('fresh'); }, 1800);
  }

  function setBusy(busy) {
    $('btnTranscribe').disabled = busy;
    $('btnCancel').classList.toggle('hidden', !busy);
    $('btnPlace').disabled = busy || !state.subs.length;
  }

  function showError(msg) {
    var el = $('transcribeError');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
  }

  // Clips the engine can't read from the timeline by itself (Premiere).
  var PROBLEM_TEXT = {
    multicam: 'קליפ מולטי-קאם',
    merged: 'קליפ ממוזג (Merged Clip)',
    reverse: 'קליפ בהילוך אחורה',
    nestedspeed: 'רצף מקונן עם שינוי מהירות',
    deep: 'רצף מקונן עמוק מדי',
    offline: 'הקובץ לא נמצא (Offline)',
    nomedia: 'קליפ בלי קובץ מדיה'
  };

  // Resolves 'export' (Premiere's own export, locks Premiere), 'skip' or 'cancel'.
  function askProblems(problems, canSkip) {
    return new Promise(function (resolve) {
      var list = $('problemList');
      list.textContent = '';
      problems.slice(0, 8).forEach(function (p) {
        var li = document.createElement('li');
        var b = document.createElement('b');
        b.dir = 'auto';
        b.textContent = p.name;
        li.appendChild(b);
        li.appendChild(document.createTextNode(' · ' + (PROBLEM_TEXT[p.reason] || p.reason) + ' · '));
        var t = document.createElement('span');
        t.dir = 'ltr';
        t.textContent = S.clock(p.start, state.info && state.info.fps).slice(0, 5);
        li.appendChild(t);
        list.appendChild(li);
      });
      if (problems.length > 8) {
        var more = document.createElement('li');
        more.textContent = 'ועוד ' + (problems.length - 8) + '…';
        list.appendChild(more);
      }
      $('btnProblemSkip').disabled = !canSkip;
      var modal = $('problemModal');
      modal.classList.remove('hidden');
      function pick(v) {
        modal.classList.add('hidden');
        resolve(v);
      }
      $('btnProblemExport').onclick = function () { pick('export'); };
      $('btnProblemSkip').onclick = function () { pick('skip'); };
      $('btnProblemCancel').onclick = function () { pick('cancel'); };
    });
  }

  // After Effects (and the browser preview): the host exports the audio.
  // Premiere: the engine mixes the timeline's media itself, so Premiere stays usable meanwhile.
  function getAudio() {
    var range = isAE ? settings.rangeAE : settings.rangePR;
    function hostExport() {
      setProgress(isAE ? 'מכין את האודיו…' : 'מייצא אודיו מפרימייר (פרימייר נעול עד שזה נגמר)…', null);
      var out = E.available ? path.join(E.tempDir(), 'audio-' + Date.now() + (isAE ? '.aif' : '.wav')) : 'mock';
      return H.call('exportAudio', { range: range, outPath: out.replace(/\\/g, '/') }).then(function (a) {
        return { audio: a.path, offset: a.offset || 0, fps: a.fps, cleanup: a.path };
      });
    }
    if (isAE || !E.available) return hostExport();
    setProgress('קורא את הטיימליין…', null);
    return H.call('timelineAudio', { range: range }).then(function (tl) {
      function background() {
        var file = writeTemp('timeline', tl);
        return { timeline: file, offset: tl.offset || 0, fps: tl.fps, cleanup: file };
      }
      if (!tl.problems.length) {
        if (!tl.clips.length) throw new Error('אין ברצף קליפים עם סאונד.');
        return background();
      }
      return askProblems(tl.problems, tl.clips.length > 0).then(function (choice) {
        if (choice === 'export') return hostExport();
        if (choice === 'skip') return background();
        throw new Error('cancelled');
      });
    });
  }

  function transcribe(opts) {
    opts = opts || {};
    showError('');
    $('lyricsNote').classList.add('hidden');
    setBusy(true);
    setProgress('בודק את הפרויקט…', null, '');
    var tempFile = null;
    refreshInfo().then(function (info) {
      if (!hasTarget(info)) throw new Error(isAE ? 'פתח קומפוזיציה בטיימליין ונסה שוב.' : 'פתח רצף (Sequence) בטיימליין ונסה שוב.');
      return getAudio();
    }).then(function (src) {
      tempFile = src.cleanup;
      state.pendingOffset = src.offset;
      state.pendingFps = src.fps || (state.info && state.info.fps) || 25;
      if (!src.timeline) setProgress('טוען את מודל הזיהוי…', null);
      state.job = E.transcribe({
        engineRoot: settings.engineRoot,
        device: settings.device,
        audio: src.audio,
        timeline: src.timeline,
        batched: settings.batched,
        skipLyrics: !isAE && settings.skipLyrics && !opts.includeLyrics,
        lang: settings.lang,
        prompt: settings.prompt
      }, onEngineEvent);
      return state.job.promise;
    }).then(function (data) {
      if (!data.words || !data.words.length) throw new Error('לא זוהה דיבור באודיו.');
      state.words = data.words;
      state.offset = state.pendingOffset;
      state.fps = state.pendingFps;
      state.history = [];
      rebuild();
      markFresh();
      setProgress('הושלם · ' + data.words.length + ' מילים' + (data.seconds ? ' · ' + data.seconds + ' שניות' : ''), 100, '');
      var skipped = data.skipped || [];
      if (skipped.length) toast('התמלול הושלם · לא הצלחתי לקרוא ' + skipped.length + ' קליפים: ' + skipped[0].name, 'bad');
      else toast('התמלול הושלם', 'ok');
    }).catch(function (e) {
      if (e.message === 'cancelled') { setProgress('בוטל', 0, ''); return; }
      $('progress').classList.add('hidden');
      showError(e.message);
    }).then(function () {
      state.job = null;
      setBusy(false);
      if (tempFile && fs) try { fs.unlinkSync(tempFile); } catch (e) {}
    });
  }

  function onEngineEvent(ev) {
    if (ev.type === 'status') {
      if (ev.stage === 'mixing') setProgress('בונה את האודיו ברקע · פרמייר פנוי לעבודה', 0, '');
      if (ev.stage === 'loading') setProgress('טוען את מודל הזיהוי…', null);
      if (ev.stage === 'loaded') setProgress('המודל נטען (' + (ev.device === 'cuda' ? 'כרטיס מסך' : 'מעבד') + ')', null);
      if (ev.stage === 'transcribing') setProgress('מתמלל…', 0);
      if (ev.stage === 'fallback') toast('כרטיס המסך לא זמין – עובר למעבד (איטי יותר)', 'bad');
      if (ev.stage === 'checking') setProgress('בודק אם יש שירים במסלולי האודיו…', null, '');
      if (ev.stage === 'tracks') showLyrics(ev.tracks || [], ev.dropped || []);
    } else if (ev.type === 'progress') {
      if (ev.stage === 'mixing') setProgress('בונה את האודיו ברקע · פרמייר פנוי לעבודה', ev.pct, ev.text || '');
      else setProgress('מתמלל…', ev.pct, ev.text || '');
    }
  }

  // Songs with lyrics on their own tracks are left out of the subtitles; say which.
  // (dropped: the tracks left out; a song on the only track with a voice is kept and just mentioned)
  function showLyrics(tracks, dropped) {
    var songs = tracks.filter(function (t) { return t.lyrics; });
    if (!songs.length) return;
    var names = songs.map(function (t) { return 'A' + (t.track + 1); });
    $('lyricsTitle').textContent = 'מצאתי שיר עם מילים ב' + (names.length > 1 ? 'מסלולים ' : 'מסלול ') + names.join(', ');
    $('lyricsText').textContent = dropped.length ? 'המילים של השיר לא נכנסו לכתוביות.'
      : 'אין מסלול דיבור אחר, אז תמללתי גם אותו – אפשר למחוק את מילות השיר בעריכה.';
    $('lyricsInclude').classList.toggle('hidden', !dropped.length);
    $('lyricsNote').classList.remove('hidden');
  }
  $('lyricsInclude').addEventListener('click', function () {
    $('lyricsNote').classList.add('hidden');
    transcribe({ includeLyrics: true });
  });

  /* ---------- 2. style ---------- */

  // Social lines must fit the frame width at the chosen font size.
  function socialMaxChars() {
    var info = state.info || {};
    if (!info.width) return 22;
    var fontPx = Math.min(info.width, info.height) * settings.look.social.size / 100;
    return Math.max(10, Math.min(40, Math.floor(info.width * 0.88 / (fontPx * 0.6))));
  }

  function segSettings() {
    return {
      style: settings.style,
      fps: state.fps,
      maxChars: settings.maxChars,
      maxLines: settings.maxLines,
      minDur: settings.minDur,
      maxDur: settings.maxDur,
      wordsPerChunk: settings.wordsPerChunk,
      stripPunct: settings.stripPunct,
      upperEnglish: false,
      socialMaxChars: socialMaxChars()
    };
  }

  function hasEdits() { return state.subs.some(function (s) { return s.edited; }); }

  var asking = null;
  function askRebuild() {
    if (!state.words || !hasEdits()) return Promise.resolve(true);
    if (asking) return asking;
    asking = KolUI.alert({
      title: 'לחלק מחדש?',
      message: 'החלוקה החדשה תמחק את התיקונים שעשית בעריכה. אפשר להחזיר אותם עם "בטל".',
      buttons: [{ label: 'ביטול', value: false, cancel: true }, { label: 'חלק מחדש', value: true, bold: true }]
    }).then(function (ok) { asking = null; return ok; });
    return asking;
  }

  function rebuild() {
    if (!state.words) return;
    if (state.subs.length) pushHistory();
    state.subs = S.build(state.words, segSettings());
    render();
    saveSession();
  }

  // A setting that changes the split: asks first when there are edits, then applies and re-splits.
  function resplit(apply) {
    return askRebuild().then(function (ok) {
      if (ok) { apply(); rebuild(); }
      return ok;
    });
  }

  var rebuildTimer;
  function rebuildSoon() {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(function () { resplit(function () {}); }, 150);
  }

  function applyStyleClass() {
    document.body.classList.toggle('style-classic', settings.style === 'classic');
    document.body.classList.toggle('style-social', settings.style === 'social');
  }

  function bindRange(id, key, fmt, after) {
    var el = $(id), out = $(id + 'Val');
    function show() { if (out) out.textContent = fmt(el.value); }
    el.value = settings[key];
    show();
    el.addEventListener('input', function () {
      settings[key] = parseFloat(el.value);
      show();
      saveSettings();
      if (after) after();
    });
  }

  // A bigger social font means shorter lines, so re-split (only if the width changed).
  var lastSocialChars = null;
  function socialSizeChanged() {
    if (settings.style !== 'social') return;
    var n = socialMaxChars();
    if (n === lastSocialChars) return;
    lastSocialChars = n;
    rebuildSoon();
  }

  var styleTabsMark = segmented($('styleTabs'), settings.style, function (v) {
    if (v === settings.style) return;
    resplit(function () { settings.style = v; }).then(function (ok) {
      if (!ok) return;
      styleTabsMark(v);
      applyStyleClass();
      syncLook();
      saveSettings();
    });
    return false;
  });

  segmented($('langSeg'), settings.lang, function (v) { settings.lang = v; saveSettings(); });
  $('prompt').value = settings.prompt;
  $('prompt').addEventListener('input', function () { settings.prompt = this.value; saveSettings(); });

  bindRange('maxChars', 'maxChars', function (v) { return v; }, rebuildSoon);
  bindRange('minDur', 'minDur', function (v) { return (+v).toFixed(1) + 's'; }, rebuildSoon);
  bindRange('maxDur', 'maxDur', function (v) { return (+v).toFixed(1) + 's'; }, rebuildSoon);
  var markLines = segmented($('maxLinesSeg'), settings.maxLines, function (v) {
    resplit(function () { settings.maxLines = +v; }).then(function (ok) { if (ok) { markLines(v); saveSettings(); } });
    return false;
  });
  var markWords = segmented($('wordsSeg'), settings.wordsPerChunk, function (v) {
    resplit(function () { settings.wordsPerChunk = +v; }).then(function (ok) { if (ok) { markWords(v); saveSettings(); } });
    return false;
  });
  $('stripPunct').checked = settings.stripPunct;
  $('stripPunct').addEventListener('change', function () {
    var box = this, want = box.checked;
    box.checked = !want;
    resplit(function () { settings.stripPunct = want; }).then(function (ok) { if (ok) { box.checked = want; saveSettings(); } });
  });

  /* ---------- look: properties, presets, animation, live preview ---------- */

  function changeLook(k, v) {
    look()[k] = v;
    if (k === 'animIn') look().anim = KolAnim.toLegacy(v);
    saveSettings();
    previewSoon();
    if (k === 'size') socialSizeChanged();
    if (k === 'animIn' || k === 'animOut') {
      syncAnimRows();
      markAnimPresets();
      replayQueued = true;
    }
  }

  var previewIndex = 0; // which subtitle the preview shows
  function previewText() {
    var s = state.subs[previewIndex] || state.subs[0];
    if (s) return s.text;
    return settings.lang === 'en' ? 'This is how your\nsubtitles will look' : 'ככה ייראו\nהכתוביות שלך';
  }

  // Wide panel: preview beside the settings (tall); narrow: pinned above them (short).
  var wideMq = window.matchMedia('(min-width: 620px), (min-width: 520px) and (max-height: 520px), (min-width: 400px) and (max-height: 440px)');
  function stageVisible() { return settings.view === 'subs' || settings.view === 'style'; }

  var pv = new KolStyle.Preview($('preview'), function (x, y, done) {
    var lk = look();
    lk.posX = x;
    lk.posY = y;
    settings.posMode[settings.style] = 'custom';
    syncPosition();
    previewSoon();
    if (done) saveSettings();
  });

  var previewQueued = false, replayQueued = false;
  function previewSoon() {
    if (previewQueued) return;
    previewQueued = true;
    requestAnimationFrame(function () {
      previewQueued = false;
      if (!stageVisible()) return; // drawn when its tab opens (it has no size while hidden)
      var info = state.info || {};
      // while pointing at a font in the picker, the preview tries it on
      var lk = previewFont ? Object.assign({}, look(), { font: previewFont }) : look();
      pv.update(lk, {
        width: info.width || 1920,
        height: info.height || 1080,
        style: settings.style,
        text: previewText(),
        fontInfo: KolFonts.info(lk.font),
        wordAnims: isAE,
        // a short panel keeps a smaller preview, so the settings under it still have room;
        // smaller still while an editor sits under it (narrow panels)
        maxHeight: wideMq.matches ? window.innerHeight - 150
          : document.body.classList.contains('editing') ? Math.max(90, window.innerHeight * 0.2)
            : Math.max(100, window.innerHeight * (window.innerHeight < 560 ? 0.27 : 0.34))
      });
      if (replayQueued) { replayQueued = false; pv.replay(); }
      applyFrame();
      KolUI.placeOpenEditors(); // the preview's size may have changed under an open editor
    });
  }
  window.addEventListener('resize', previewSoon);
  document.addEventListener('visibilitychange', function () { pv.schedule(); });

  function setPlaying(on) {
    settings.pvPlaying = on;
    pv.setPlaying(on);
    $('pvPlay').querySelector('i').setAttribute('data-icon', on ? 'pause' : 'play');
    KolUI.fillIcons($('pvPlay'));
  }
  $('pvPlay').addEventListener('click', function () { setPlaying(!settings.pvPlaying); saveSettings(); });

  /* the real picture under the subtitle: the frame at the playhead, from the host */

  var frame = { key: null, url: null, file: null, busy: false, tried: {} };
  function frameKey(info) { return [info.seqId || info.name, info.width, info.height].join('|'); }
  function fileUrl(p) { return 'file:///' + p.replace(/\\/g, '/').split('/').map(function (s, i) { return i ? encodeURIComponent(s) : s; }).join('/'); }
  function applyFrame() {
    var f = pv.frame;
    if (!f) return;
    if (!f.querySelector('.pv-sheen')) f.appendChild(KolUI.el('div', 'pv-sheen'));
    f.classList.toggle('has-frame', !!frame.url);
    if (frame.url) f.style.setProperty('--pv-img', 'url("' + frame.url + '")');
  }
  // Premiere's QE writes the PNG at once; AE may finish a moment later – wait until the size holds.
  function waitFile(p, ms) {
    var t0 = Date.now(), last = -1;
    return new Promise(function (resolve, reject) {
      (function poll() {
        try {
          var size = fs.statSync(p).size;
          if (size > 0 && size === last) return resolve(p);
          last = size;
        } catch (e) {}
        if (Date.now() - t0 > ms) return reject(new Error('no frame'));
        setTimeout(poll, 120);
      })();
    });
  }
  function grabFrame(manual) {
    var info = state.info;
    if (frame.busy) return;
    if (!hasTarget(info)) { if (manual) toast(isAE ? 'פתח קומפוזיציה כדי לראות ממנה פריים.' : 'פתח רצף כדי לראות ממנו פריים.', 'bad'); return; }
    frame.busy = true;
    frame.tried[frameKey(info)] = true;
    if (pv.frame) pv.frame.classList.add('loading');
    $('pvFrame').classList.add('spin');
    var base = fs ? path.join(E.tempDir(), 'frame-' + Date.now()) : 'mock-frame';
    H.call('previewFrame', { outPath: base }).then(function (r) {
      if (r.url) return r.url; // the browser preview hands a picture directly
      return waitFile(r.path, 5000).then(function (p) {
        var old = frame.file;
        frame.file = p;
        if (old && old !== p) try { fs.unlinkSync(old); } catch (e) {}
        return fileUrl(p) + '?v=' + Date.now();
      });
    }).then(function (url) {
      // decoded before it shows, so it appears whole
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = img.onerror = function () { resolve(url); };
        img.src = url;
      });
    }).then(function (url) {
      frame.url = url;
      frame.key = frameKey(info);
      applyFrame();
      if (manual) toast('הפריים מהרצף מאחורי הכתובית', 'ok');
    }).catch(function () {
      if (manual) toast('לא הצלחתי לקחת פריים מהרצף', 'bad');
    }).then(function () {
      frame.busy = false;
      if (pv.frame) pv.frame.classList.remove('loading');
      $('pvFrame').classList.remove('spin');
    });
  }
  // A new sequence: its own picture, once, when Premiere is idle (QE renders it; it takes a moment).
  var autoFrameTimer;
  function autoFrame() {
    var info = state.info;
    if (!hasTarget(info)) return;
    var key = frameKey(info);
    if (frame.key && frame.key !== key) { frame.url = null; applyFrame(); } // the old picture isn't this sequence
    if (isAE || frame.key === key || frame.tried[key]) return;
    clearTimeout(autoFrameTimer);
    autoFrameTimer = setTimeout(function () { if (!state.job && stageVisible()) grabFrame(false); }, 900);
  }
  $('pvFrame').addEventListener('click', function () { grabFrame(true); });

  /* text properties + appearance (props.js) */

  var HEB = /[\u0590-\u05FF]/;
  var previewFont = null;
  function openFonts() {
    var wantHeb = HEB.test(previewText()) || settings.lang === 'he';
    KolFonts.open(look().font, wantHeb, function (ps) {
      previewFont = null;
      changeLook('font', ps);
      syncProps();
    }, function (ps) {
      previewFont = ps;
      previewSoon();
    });
  }
  var syncProps = KolProps.build($('textProps'), $('appearProps'), {
    look: look,
    change: changeLook,
    openFonts: openFonts,
    fontInfo: function (ps) { return KolFonts.info(ps); },
    faces: function (family) { return KolFonts.faces(family); }
  });

  /* position */

  var POS = {
    classic: { top: 86, middle: 46, bottom: 7 },
    social: { top: 78, middle: 50, bottom: 28 }
  };

  function posModeOf() {
    var lk = look(), p = POS[settings.style];
    if (settings.posMode[settings.style] === 'custom') return 'custom';
    for (var k in p) if (lk.posX === 50 && lk.posY === p[k]) return k;
    return 'custom';
  }
  var markPos = segmented($('posSeg'), posModeOf(), function (v) {
    settings.posMode[settings.style] = v;
    if (v !== 'custom') {
      var lk = look();
      lk.posX = 50;
      lk.posY = POS[settings.style][v];
    }
    syncPosition();
    saveSettings();
    previewSoon();
  });
  function syncPosition() {
    var mode = posModeOf(), lk = look();
    markPos(mode);
    $('posCustom').classList.toggle('hidden', mode !== 'custom');
    if (document.activeElement !== $('posX')) $('posX').value = lk.posX;
    if (document.activeElement !== $('posY')) $('posY').value = lk.posY;
  }
  ['posX', 'posY'].forEach(function (k) {
    $(k).addEventListener('input', function () {
      var v = parseFloat(this.value);
      if (isNaN(v)) return;
      var max = k === 'posX' ? 100 : 95;
      settings.posMode[settings.style] = 'custom';
      changeLook(k, Math.max(0, Math.min(max, v)));
    });
  });

  /* chips: built-in and saved styles / animations */

  function chip(label, cls, onClick) {
    var b = document.createElement('button');
    b.className = 'chip-btn' + (cls ? ' ' + cls : '');
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }
  function addChip(label, onClick) {
    var b = chip('', 'add', onClick);
    b.innerHTML = KolUI.icon('plus');
    b.appendChild(document.createTextNode(label));
    return b;
  }
  function deleteX(name, onDelete) {
    var x = document.createElement('span');
    x.className = 'x';
    x.textContent = '✕';
    x.title = 'מחיקה';
    x.addEventListener('click', function (e) {
      e.stopPropagation();
      askDelete(name).then(function (ok) { if (ok) onDelete(); });
    });
    return x;
  }

  function applyLook(part) {
    var lk = look();
    for (var k in part) if (k in lk) lk[k] = part[k] && typeof part[k] === 'object' ? KolStyle.copy(part[k]) : part[k];
    lk.anim = KolAnim.toLegacy(lk.animIn);
    saveSettings();
    syncLook();
    replayQueued = true;
    socialSizeChanged();
  }

  function renderPresets() {
    var bar = $('presetBar');
    bar.innerHTML = '';
    KolStyle.BUILTIN.forEach(function (p) {
      var b = chip(p.name, '', function () { applyLook(p.look); });
      b.title = 'מחליף צבעים, קו מתאר, צל ורקע (בלי לשנות גודל ומיקום)';
      bar.appendChild(b);
    });
    settings.presets.forEach(function (p, i) {
      var b = chip(p.name, 'mine', function () { applyLook(p.look); });
      b.title = 'הסגנון השמור שלך';
      b.appendChild(deleteX(p.name, function () {
        settings.presets.splice(i, 1);
        sharedWrite('presets.json', settings.presets);
        renderPresets();
      }));
      bar.appendChild(b);
    });
    bar.appendChild(addChip('שמור סגנון', function () {
      askName('שמירת סגנון', 'כל העיצוב הנוכחי – גופן, צבעים, מיקום ואנימציה – יישמר בשם הזה.').then(function (name) {
        if (!name) return;
        var entry = { name: name, look: KolStyle.copy(look()) };
        var at = -1;
        settings.presets.forEach(function (p, i) { if (p.name === name) at = i; });
        if (at >= 0) settings.presets[at] = entry; else settings.presets.push(entry);
        sharedWrite('presets.json', settings.presets);
        renderPresets();
        toast('הסגנון "' + name + '" נשמר', 'ok');
      });
    }));
  }

  /* animation: entrance / exit rows, the editor sheet (anim.js), saved animations */

  function syncAnimRows() {
    $('animInVal').textContent = KolAnim.summary(look().animIn);
    $('animOutVal').textContent = KolAnim.summary(look().animOut);
  }
  function openAnim(which) {
    KolAnim.open(which, { look: look, change: changeLook, isAE: isAE, savePreset: saveAnimPreset });
  }
  $('animInRow').addEventListener('click', function () { openAnim('in'); });
  $('animOutRow').addEventListener('click', function () { openAnim('out'); });

  function animPair(p) {
    return { animIn: KolAnim.fill(p.animIn, KolAnim.DEFAULT_IN), animOut: KolAnim.fill(p.animOut, KolAnim.DEFAULT_OUT) };
  }
  // Letter by letter needs After Effects' text animators.
  function letterOnly(p) { return !isAE && (p.animIn.by === 'letter' || (p.animOut && p.animOut.by === 'letter')); }

  function applyAnim(p) {
    if (letterOnly(p)) { toast('אות-אות עובד רק באפטר אפקטס'); return; }
    var pair = animPair(p);
    changeLook('animOut', pair.animOut);
    changeLook('animIn', pair.animIn);
  }

  function renderAnimPresets() {
    var bar = $('animPresetBar');
    bar.innerHTML = '';
    function add(p, mine, i) {
      var b = chip(p.name, mine ? 'mine' : '', function () { applyAnim(p); });
      b._pair = JSON.stringify(animPair(p));
      if (letterOnly(p)) { b.classList.add('dim'); b.title = 'אות-אות עובד רק באפטר אפקטס'; }
      if (mine) {
        b.appendChild(deleteX(p.name, function () {
          settings.animPresets.splice(i, 1);
          sharedWrite('anims.json', settings.animPresets);
          renderAnimPresets();
        }));
      }
      bar.appendChild(b);
    }
    KolAnim.BUILTIN.forEach(function (p) { add(p, false); });
    settings.animPresets.forEach(function (p, i) { add(p, true, i); });
    bar.appendChild(addChip('שמור', function () {
      askName('שמירת אנימציה', 'הכניסה והיציאה הנוכחיות יישמרו יחד בשם הזה.').then(function (name) { if (name) saveAnimPreset(name); });
    }));
    markAnimPresets();
  }
  function markAnimPresets() {
    var cur = JSON.stringify({ animIn: look().animIn, animOut: look().animOut });
    var bs = $('animPresetBar').querySelectorAll('.chip-btn');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i]._pair === cur);
  }
  function saveAnimPreset(name) {
    var entry = { name: name, animIn: KolStyle.copy(look().animIn), animOut: KolStyle.copy(look().animOut) };
    var at = -1;
    settings.animPresets.forEach(function (p, i) { if (p.name === name) at = i; });
    if (at >= 0) settings.animPresets[at] = entry; else settings.animPresets.push(entry);
    sharedWrite('anims.json', settings.animPresets);
    renderAnimPresets();
    toast('האנימציה "' + name + '" נשמרה', 'ok');
  }

  function syncLook() {
    syncProps();
    syncPosition();
    syncAnimRows();
    markAnimPresets();
    previewSoon();
  }

  // Styles and animations saved in the other app show up when this panel gets focus again.
  window.addEventListener('focus', function () {
    var shared = sharedRead('presets.json', null);
    if (shared && JSON.stringify(shared) !== JSON.stringify(settings.presets)) {
      settings.presets = shared;
      renderPresets();
    }
    var anims = sharedRead('anims.json', null);
    if (anims && JSON.stringify(anims) !== JSON.stringify(settings.animPresets)) {
      settings.animPresets = anims;
      renderAnimPresets();
    }
  });

  var sharedStore = { dir: SHARED_DIR, read: sharedRead, write: sharedWrite };
  function loadFonts() {
    return KolFonts.load(settings.engineRoot, isAE, sharedStore).then(function () {
      syncProps();
      previewSoon();
    }).catch(function (e) { console.error(e); });
  }

  /* ---------- 3. editor ---------- */

  function pushHistory(entry) {
    state.history.push(entry || JSON.stringify(state.subs));
    if (state.history.length > 40) state.history.shift();
    $('btnUndo').disabled = false;
  }

  function undo() {
    if (!state.history.length) return;
    var h = JSON.parse(state.history.pop());
    if (Array.isArray(h)) {
      state.subs = h;
    } else { // "clear all"
      state.subs = h.subs;
      state.words = h.words;
      state.offset = h.offset;
      state.fps = h.fps;
    }
    $('btnUndo').disabled = !state.history.length;
    render();
    saveSession();
  }

  function clearAll() {
    if (!state.subs.length && !state.words) return;
    KolUI.alert({
      title: 'למחוק את כל הכתוביות?',
      message: 'הכתוביות והתמלול יימחקו מהרשימה (לא מהטיימליין). אפשר לבטל מיד אחרי.',
      buttons: [{ label: 'ביטול', value: false, cancel: true }, { label: 'מחק הכול', value: true, red: true }]
    }).then(function (ok) {
      if (!ok) return;
      var n = state.subs.length;
      pushHistory(JSON.stringify({ subs: state.subs, words: state.words, offset: state.offset, fps: state.fps }));
      state.subs = [];
      state.words = null;
      render();
      saveSession();
      toast(n + ' כתוביות נמחקו', { action: 'בטל', onAction: undo });
    });
  }

  function cps(s) {
    var chars = s.text.replace(/\s/g, '').length;
    return chars / Math.max(s.end - s.start, 0.01);
  }

  function lowWords(s) {
    return (s.words || []).filter(function (w) { return w.p != null && w.p < 0.45; }).length;
  }

  function chips(s, holder) {
    holder.innerHTML = '';
    if (settings.style === 'classic') {
      var c = cps(s);
      if (c > 20) {
        var ch = document.createElement('span');
        ch.className = 'chip warn';
        ch.title = 'קצב קריאה: ' + c.toFixed(1) + ' תווים לשנייה (מומלץ עד 17)';
        ch.textContent = 'מהיר לקריאה';
        holder.appendChild(ch);
      }
    }
    if (!s.edited && lowWords(s)) {
      var lw = document.createElement('span');
      lw.className = 'chip low';
      lw.title = 'המודל לא בטוח בחלק מהמילים כאן';
      lw.textContent = '⚠ בדוק';
      holder.appendChild(lw);
    }
  }

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
  }

  function seek(t) {
    H.call('seek', { t: t + state.offset + 0.001 }).catch(function (e) { toast(e.message, 'bad'); });
  }

  function rowEl(s, i) {
    var row = document.createElement('div');
    row.className = 'row';

    var head = document.createElement('div');
    head.className = 'row-head';

    var idx = document.createElement('span');
    idx.className = 'idx';
    idx.textContent = i + 1;

    var time = document.createElement('button');
    time.className = 'time';
    time.dir = 'ltr';
    time.title = 'קפוץ לזמן הזה בטיימליין';
    time.textContent = S.clock(s.start + state.offset, state.fps) + ' → ' + S.clock(s.end + state.offset, state.fps);
    time.addEventListener('click', function () { seek(s.start); });

    var chipBox = document.createElement('span');
    chips(s, chipBox);

    var spacer = document.createElement('span');
    spacer.className = 'spacer';

    function icon(name, title, fn, disabled) {
      var b = document.createElement('button');
      b.className = 'icon';
      b.innerHTML = KolUI.icon(name);
      b.title = title;
      b.disabled = !!disabled;
      b.addEventListener('click', fn);
      return b;
    }

    var ta = document.createElement('textarea');
    ta.rows = 1;
    ta.dir = 'auto';
    ta.value = s.text;
    ta.spellcheck = false;
    var typed = false;
    ta.addEventListener('focus', function () { typed = false; previewIndex = i; previewSoon(); });
    ta.addEventListener('input', function () {
      if (!typed) { pushHistory(); typed = true; }
      S.resyncWords(s, ta.value);
      chips(s, chipBox);
      previewSoon();
      autosize(ta);
      saveSession();
    });

    head.appendChild(idx);
    head.appendChild(time);
    head.appendChild(chipBox);
    head.appendChild(spacer);
    var actions = document.createElement('span'); // the row's buttons stay together when the head wraps
    actions.className = 'row-actions';
    head.appendChild(actions);
    actions.appendChild(icon('split', 'פיצול במיקום הסמן', function () {
      var parts = S.splitSub(s, ta.selectionStart, segSettings());
      if (!parts) { toast('שים את הסמן בין שתי מילים ואז לחץ פיצול'); return; }
      pushHistory();
      state.subs.splice(i, 1, parts[0], parts[1]);
      render(i + 1);
      saveSession();
    }));
    actions.appendChild(icon('merge', 'מיזוג עם הכתובית הבאה', function () {
      pushHistory();
      state.subs.splice(i, 2, S.mergeSubs(s, state.subs[i + 1], segSettings()));
      render(i);
      saveSession();
    }, i === state.subs.length - 1));
    actions.appendChild(icon('x', 'מחיקת הכתובית', function () {
      pushHistory();
      state.subs.splice(i, 1);
      render(Math.min(i, state.subs.length - 1));
      saveSession();
    }));

    row.appendChild(head);
    row.appendChild(ta);
    return row;
  }

  // Hundreds of subtitles: rows are built in chunks only when they scroll near the screen,
  // so opening the panel and every split/merge/undo stays instant.
  var CHUNK = 30, ROW_EST = 64;
  var chunkObserver = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) { if (en.isIntersecting) fillChunk(en.target); });
  }, { rootMargin: '800px 0px' }) : null;

  function fillChunk(el) {
    if (el._filled) return;
    el._filled = true;
    if (chunkObserver) chunkObserver.unobserve(el);
    var frag = document.createDocumentFragment();
    for (var i = el._from; i < el._to; i++) frag.appendChild(rowEl(state.subs[i], i));
    el.appendChild(frag);
    // size all text boxes with one layout pass instead of one per box
    var areas = el.querySelectorAll('textarea'), k;
    for (k = 0; k < areas.length; k++) areas[k].style.height = 'auto';
    var hs = [];
    for (k = 0; k < areas.length; k++) hs.push(areas[k].scrollHeight);
    for (k = 0; k < areas.length; k++) areas[k].style.height = hs[k] + 'px';
    el.style.minHeight = '';
  }

  function render(focusIndex) {
    var list = $('subsList');
    if (chunkObserver) chunkObserver.disconnect();
    list.innerHTML = '';
    for (var c = 0; c < state.subs.length; c += CHUNK) {
      var ch = document.createElement('div');
      ch.className = 'chunk';
      ch._from = c;
      ch._to = Math.min(state.subs.length, c + CHUNK);
      ch.style.minHeight = ((ch._to - c) * ROW_EST) + 'px';
      list.appendChild(ch);
      if (chunkObserver) chunkObserver.observe(ch); else fillChunk(ch);
    }

    var n = state.subs.length;
    $('empty').classList.toggle('hidden', n > 0);
    $('btnPlace').disabled = !n || !!state.job;
    $('btnExportSrt').disabled = !n;
    $('btnClearAll').disabled = !n && !state.words;
    $('btnRebuild').disabled = !state.words;
    $('btnUndo').disabled = !state.history.length;
    if (n) {
      var total = state.subs[n - 1].end - state.subs[0].start;
      $('subsSummary').textContent = n + ' כתוביות · ' + fmtDur(total);
    } else {
      $('subsSummary').textContent = '';
    }
    previewSoon();

    if (focusIndex != null && focusIndex >= 0 && focusIndex < n) {
      var chEl = list.children[Math.floor(focusIndex / CHUNK)];
      fillChunk(chEl);
      var ta = chEl.querySelectorAll('textarea')[focusIndex % CHUNK];
      if (ta) {
        ta.focus();
        ta.parentNode.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  /* ---------- place & export ---------- */

  function safeName(s) { return String(s || 'Kol').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60); }

  function stamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  // Whisper sometimes squeezes a word to a few ms; a subtitle that short rounds to zero frames and
  // Premiere drops it. Give each at least MIN_SUB_S, taking the time from the next one's start
  // when there's no gap (only while the next one keeps its own minimum).
  var MIN_SUB_S = 0.2;
  function withMinDuration(subs, fps) {
    var min = Math.max(MIN_SUB_S, 2 / (fps || 25));
    for (var i = 0; i < subs.length; i++) {
      var s = subs[i], next = subs[i + 1];
      if (s.end - s.start >= min) continue;
      var want = s.start + min;
      if (!next || want <= next.start) s.end = want;
      else if (next.end - want >= min) { s.end = want; next.start = want; }
      else s.end = Math.max(s.end, next.start);
    }
    return subs;
  }

  function placePayload() {
    return {
      style: settings.style,
      offset: state.offset,
      look: KolStyle.copy(look()),
      subs: withMinDuration(state.subs.map(function (s) {
        return {
          start: s.start, end: s.end, text: s.text,
          words: s.words.map(function (w) { return { t: w.t, s: w.s, e: w.e }; })
        };
      }), state.fps)
    };
  }

  function writeTemp(name, data) {
    if (!fs) return 'mock.json';
    var file = path.join(E.tempDir(), name + '-' + Date.now() + '.json');
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');
    return file;
  }

  // Premiere: one styled graphic clip per subtitle. Each call locks Premiere while it runs, so
  // a call adds as many as fit in ~0.3 s, then a short break – Premiere stays responsive.
  // Premiere slows down with every graphics clip already in a sequence (2–4 s each with 600),
  // so long lists are built in fresh "Kol" sequences of up to DIRECT_MAX and nested on the
  // timeline: same look, one clip per part instead of hundreds.
  var BATCH = 16, BUDGET_MS = 280, PAUSE_MS = 40, DIRECT_MAX = 160;
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function fwd(p) { return String(p).replace(/\\/g, '/'); }

  // Fills subtitles [from, to) into one sequence; status(i) reports progress, placed(seqId, track, from, to)
  // records what went in (so a stop can take it out again).
  function fillSeq(jsonPath, seqId, from, to, fromTrack, status, placed) {
    var tpl = H.systemPath('extension') + '/templates/Kol Subtitle.mogrt';
    var track = -1, done = 0, run = state.placing;
    function step(i) {
      if (i >= to) return Promise.resolve(done);
      if (run && run.stop) return Promise.reject(new Error('KOL_STOPPED'));
      status(i);
      return H.call('placeGraphics', {
        jsonPath: fwd(jsonPath), templatePath: fwd(tpl),
        from: i, to: Math.min(i + BATCH, to), track: track, seqId: seqId, budgetMs: BUDGET_MS, fromTrack: fromTrack
      }).then(function (res) {
        track = res.track;
        done += res.count || 0;
        var next = res.next > i ? res.next : i + (res.count || 1);
        if (res.count) placed(seqId, track, i, Math.min(next, to));
        return wait(PAUSE_MS).then(function () { return step(next); });
      }, function (e) {
        // A new track is needed, and Premiere can only add one to the sequence that's open.
        var m = /KOL_NEED_ACTIVE:(.*?)(?: \(line \d+\))?$/.exec(e.message || '');
        if (!m) throw e;
        $('placeStatus').textContent = 'צריך מסלול וידאו חדש ברצף "' + m[1] + '" – פתח אותו בטיימליין ואמשיך לבד';
        return wait(1500).then(function () { return step(i); });
      });
    }
    return step(from);
  }

  function placeGraphics(payload, seqId) {
    var jsonPath = writeTemp('place', payload);
    var n = payload.subs.length;
    function cleanup(v) { if (fs) try { fs.unlinkSync(jsonPath); } catch (e) {} return v; }
    var run = n <= DIRECT_MAX ? placeDirect(jsonPath, seqId, n) : placeNested(jsonPath, payload, seqId, n).catch(function (e) {
      if (/KOL_NO_MEDIA/.test(e.message || '')) return placeDirect(jsonPath, seqId, n); // nothing to build a sequence from
      throw e;
    });
    return run.then(cleanup, function (e) { cleanup(); throw e; });
  }

  function placeProgress(i, n) {
    $('placeFill').style.width = (n ? i / n * 100 : 0) + '%';
  }

  // Direct: remember which subtitles went onto which track of the user's sequence.
  function recordDirect(seqId, track, from, to) {
    var run = state.placing;
    run.done += to - from;
    var last = run.direct[run.direct.length - 1];
    if (last && last.seqId === seqId && last.track === track && last.to === from) last.to = to;
    else run.direct.push({ seqId: seqId, track: track, from: from, to: to });
  }

  function placeDirect(jsonPath, seqId, n) {
    return fillSeq(jsonPath, seqId, 0, n, 1, function (i) {
      placeProgress(i, n);
      $('placeStatus').textContent = 'מוסיף כתוביות לטיימליין… ' + i + '/' + n + ' · אפשר להמשיך לעבוד';
    }, recordDirect).then(function (count) {
      return { msg: 'נוספו ' + count + ' כתוביות מעוצבות לטיימליין' };
    });
  }

  function placeNested(jsonPath, payload, seqId, n) {
    var parts = Math.ceil(n / DIRECT_MAX), size = Math.ceil(n / parts);
    var base = (state.info && state.info.name) || 'רצף';
    var chunks = [], nestTrack = -1, count = 0, t0 = Date.now();
    function status(i) {
      placeProgress(i, n);
      var eta = i > 20 ? Math.round((Date.now() - t0) / i * (n - i) / 1000) : null;
      $('placeStatus').textContent = 'בונה את שכבת הכתוביות… ' + i + '/' + n +
        (eta != null ? ' · עוד ~' + (eta >= 60 ? Math.ceil(eta / 60) + ' דק׳' : eta + ' שנ׳') : '') +
        ' · בסוף הטיימליין יחזור לרצף שלך';
    }
    function part(k) {
      if (k >= parts) return Promise.resolve();
      var from = k * size, to = Math.min(n, from + size);
      // no "/" – Premiere drops everything before it in a sequence name
      var name = 'Kol כתוביות – ' + base + (parts > 1 ? ' (חלק ' + (k + 1) + ' מתוך ' + parts + ')' : '');
      return H.call('makeSubtitleSeq', { seqId: seqId, name: name }).then(function (r) {
        chunks.push(r.seqId);
        state.placing.chunks = chunks;
        state.placing.pending = r.seqId; // filled but not on the timeline yet
        return fillSeq(jsonPath, r.seqId, from, to, 0, status, function (sid, track, a, b) { state.placing.done += b - a; });
      }).then(function (c) {
        count += c;
        return H.call('placeNest', { seqId: seqId, nestId: chunks[k], track: nestTrack });
      }).then(function (r) {
        nestTrack = r.track;
        state.placing.nestTrack = nestTrack;
        state.placing.pending = null;
        return part(k + 1);
      });
    }
    var first = payload.subs[0].start + (payload.offset || 0);
    return part(0).then(function () {
      return H.call('finishNested', { seqId: seqId, chunkIds: chunks, playhead: first });
    }, function (e) {
      H.call('finishNested', { seqId: seqId, chunkIds: chunks, playhead: first }).catch(function () {});
      throw e;
    }).then(function () {
      var secs = Math.round((Date.now() - t0) / 1000);
      return {
        msg: 'נוספו ' + count + ' כתוביות בשכבת כתוביות (' + (secs >= 60 ? Math.round(secs / 60) + ' דק׳' : secs + ' שנ׳') + ')',
        tip: 'הכתוביות נמצאות ב' + (parts > 1 ? '-' + parts + ' שכבות' : 'שכבה') + ' "Kol כתוביות" מעל הסרטון. לעריכת כתובית: לחיצה כפולה על השכבה. ' +
          'רוצה כל כתובית כקליפ נפרד ברצף שלך? לחיצה כפולה על השכבה ← Ctrl+A ← Ctrl+C ← חזרה לרצף, הסמן בתחילת השכבה ' +
          '(כבר שמתי אותו בתחילת הראשונה) ← בחר מסלול פנוי ← Ctrl+V.'
      };
    });
  }

  function setPlacing(on) {
    $('btnPlace').classList.toggle('hidden', on);
    $('btnStopPlace').classList.toggle('hidden', !on);
    $('btnStopPlace').disabled = false;
    $('placeProgress').classList.toggle('hidden', !on);
    placeProgress(0, 1);
    $('btnPlace').disabled = on || !state.subs.length;
  }

  function place() {
    if (!state.subs.length || state.placing) return;
    var run = state.placing = { stop: false, done: 0, total: state.subs.length, direct: [], chunks: [], nestTrack: -1, seqId: null };
    setPlacing(true);
    $('placeStatus').textContent = 'מכניס לטיימליין…';
    refreshInfo().then(function (info) {
      if (!hasTarget(info)) throw new Error(isAE ? 'פתח את הקומפוזיציה בטיימליין.' : 'פתח את הרצף בטיימליין.');
      var payload = placePayload();
      run.seqId = info.seqId;
      run.subs = payload.subs.map(function (x) { return x.start + (payload.offset || 0); });
      if (!isAE) return placeGraphics(payload, info.seqId);
      var jsonPath = writeTemp('place', payload);
      return H.call('place', { jsonPath: jsonPath.replace(/\\/g, '/'), count: payload.subs.length })
        .then(function (res) {
          if (fs) try { fs.unlinkSync(jsonPath); } catch (e) {}
          var msg = 'נוספו ' + res.count + ' שכבות כתוביות לקומפוזיציה';
          if (res.fontFallback) {
            msg += ' · הגופן ' + res.fontFallback.split(' → ')[0] + ' לא מציג את הטקסט, אז השתמשתי ב-Arial';
          }
          return msg;
        });
    }).then(function (res) {
      var r = typeof res === 'string' ? { msg: res } : res;
      $('placeStatus').textContent = r.tip || '';
      toast(r.msg, 'ok');
    }).catch(function (e) {
      if (/KOL_STOPPED/.test(e.message || '')) return askKeep(run);
      $('placeStatus').textContent = 'שגיאה: ' + e.message;
      toast('ההכנסה נכשלה', 'bad');
    }).then(function () {
      state.placing = null;
      setPlacing(false);
    });
  }

  // After a stop: keep what already went in, or take it out again.
  function askKeep(run) {
    if (!run.done) { $('placeStatus').textContent = 'ההכנסה נעצרה – לא נוסף כלום'; return; }
    return KolUI.alert({
      title: 'ההכנסה נעצרה',
      message: 'נכנסו ' + run.done + ' מתוך ' + run.total + ' כתוביות. מה לעשות איתן?',
      buttons: [{ label: 'להשאיר אותן', value: 'keep', bold: true, cancel: true }, { label: 'למחוק אותן', value: 'delete', red: true }],
      stack: true
    }).then(function (v) {
      if (v !== 'delete') {
        // Long lists: the layer being filled when Stop came isn't on the timeline yet – put it there.
        var nest = run.pending ? H.call('placeNest', { seqId: run.seqId, nestId: run.pending, track: run.nestTrack }).then(function () {
          return H.call('finishNested', { seqId: run.seqId, chunkIds: run.chunks, playhead: run.subs[0] || 0 });
        }) : Promise.resolve();
        return nest.then(function () {
          $('placeStatus').textContent = 'נשארו ' + run.done + ' כתוביות בטיימליין';
        }, function (e) {
          $('placeStatus').textContent = 'שגיאה: ' + e.message;
        });
      }
      $('placeStatus').textContent = 'מוחק את מה שנכנס…';
      var items = run.direct.map(function (d) { return { seqId: d.seqId, track: d.track, starts: run.subs.slice(d.from, d.to) }; });
      return H.call('removePlaced', { seqId: run.seqId, items: items, chunkIds: run.chunks, nestTrack: run.nestTrack }).then(function () {
        $('placeStatus').textContent = '';
        toast('הכתוביות שנכנסו נמחקו', 'ok');
      }, function (e) {
        $('placeStatus').textContent = 'לא הצלחתי למחוק: ' + e.message + ' · אפשר לבטל ב-Ctrl+Z בפרמייר';
      });
    });
  }

  $('btnStopPlace').addEventListener('click', function () {
    if (!state.placing) return;
    state.placing.stop = true;
    this.disabled = true;
    $('placeStatus').textContent = 'עוצר…';
  });

  function exportSrt() {
    if (!state.subs.length) return;
    var srt = S.toSRT(state.subs, state.offset);
    var name = safeName(state.info && state.info.name) + '.srt';
    if (window.cep && window.cep.fs && fs) {
      var start = (state.info && state.info.projectDir) || '';
      var res = window.cep.fs.showSaveDialogEx('שמירת קובץ כתוביות', start, ['srt'], name);
      if (res.err || !res.data) return;
      var file = /\.srt$/i.test(res.data) ? res.data : res.data + '.srt';
      fs.writeFileSync(file, '\ufeff' + srt, 'utf8');
      toast('נשמר: ' + file, 'ok');
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + srt], { type: 'text/plain' }));
    a.download = name;
    a.click();
  }

  /* ---------- settings modal ---------- */

  $('btnSettings').addEventListener('click', function () { $('settingsModal').classList.remove('hidden'); });
  $('engineBadge').addEventListener('click', function () { $('settingsModal').classList.remove('hidden'); });
  $('btnCloseSettings').addEventListener('click', function () { $('settingsModal').classList.add('hidden'); });
  $('engineRoot').value = settings.engineRoot;
  $('engineRoot').addEventListener('change', function () { settings.engineRoot = this.value.trim(); saveSettings(); checkEngine(); });
  segmented($('deviceSeg'), settings.device, function (v) { settings.device = v; saveSettings(); });
  $('batched').checked = settings.batched;
  $('batched').addEventListener('change', function () { settings.batched = this.checked; saveSettings(); });
  $('btnCheckEngine').addEventListener('click', checkEngine);

  /* ---------- wire up ---------- */

  $('btnTranscribe').addEventListener('click', function () { transcribe(); });
  $('btnCancel').addEventListener('click', function () { if (state.job) state.job.cancel(); });
  $('btnRefresh').addEventListener('click', function () { refreshInfo().catch(function () {}); });
  $('btnPlace').addEventListener('click', place);
  $('btnExportSrt').addEventListener('click', exportSrt);
  $('btnUndo').addEventListener('click', undo);
  $('btnRebuild').addEventListener('click', function () { resplit(function () {}); });
  $('btnClearAll').addEventListener('click', clearAll);

  $('skipLyrics').checked = settings.skipLyrics;
  $('skipLyrics').addEventListener('change', function () { settings.skipLyrics = this.checked; saveSettings(); });

  var VIEWS = isAE ? ['subs', 'style', 'images', 'sound', 'download'] : ['subs', 'style', 'images', 'video', 'sound', 'download'];
  if (VIEWS.indexOf(settings.view) < 0) settings.view = 'subs';
  var viewIndex = -1;
  function showView(v) {
    // the page slides in from the side of the tab that was picked
    var i = VIEWS.indexOf(v);
    document.body.setAttribute('data-nav', i < viewIndex ? 'back' : 'fwd');
    viewIndex = i;
    ['subs', 'style', 'images', 'video', 'sound', 'download'].forEach(function (x) { document.body.classList.toggle('view-' + x, x === v); });
    pv.setVisible(stageVisible());
    previewSoon();
    KolUI.paintRanges();
    window.scrollTo(0, 0);
  }
  segmented($('viewTabs'), settings.view, function (v) { settings.view = v; showView(v); saveSettings(); });
  showView(settings.view);

  document.body.classList.add(isAE ? 'host-ae' : 'host-pr');
  KolUI.fillIcons();

  // The sticky preview sits right under the top bar, which gets taller when the tabs wrap.
  var topBar = document.querySelector('.top');
  function syncTopHeight() { document.documentElement.style.setProperty('--top-h', topBar.offsetHeight + 'px'); }
  if (window.ResizeObserver) new ResizeObserver(syncTopHeight).observe(topBar);
  syncTopHeight();
  applyStyleClass();
  renderPresets();
  renderAnimPresets();
  setPlaying(settings.pvPlaying !== false);
  syncLook();
  render();

  // Tell the launcher the panel is open, so it stops trying to open it.
  try {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.dispatchEvent({
        type: 'com.kol.panelOpened', scope: 'APPLICATION', appId: H.id,
        extensionId: 'com.kol.subtitles.panel', data: ''
      });
    }
  } catch (e) {}

  // Show the panel first; the slower start-up work comes right after.
  H.init().then(refreshInfo).catch(function (e) { console.error(e); }).then(function () {
    // AE's font list call blocks AE for a moment, so it waits until the panel is up.
    setTimeout(loadFonts, isAE ? 1500 : 0);
  });
  setTimeout(checkEngine, 600);
  setTimeout(function () { KolUI.paintRanges(); }, 0); // after the other tabs set their sliders

  // Shared with images.js.
  window.KolApp = {
    settings: settings,
    saveSettings: saveSettings,
    toast: toast,
    refreshInfo: refreshInfo,
    hasTarget: hasTarget,
    info: function () { return state.info; }
  };
})();
