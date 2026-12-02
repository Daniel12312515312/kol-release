/*
 * Download tab (Premiere): paste a video link, pick MP4 quality or MP3 320, and it lands in the
 * "Kol Downloads" folder next to the project and in the Project panel. Runs in the background.
 */
(function () {
  'use strict';

  var H = window.KolHost, E = window.KolEngine, A = window.KolApp;
  var req = H.node;
  var fs = req && req('fs');
  var path = req && req('path');
  var os = req && req('os');
  var cp = req && req('child_process');
  var settings = A.settings;

  function $(id) { return document.getElementById(id); }

  var meta = null, job = null, lastUrl = '', useHelium = false;

  function outDir() {
    var info = A.info() || {};
    var base = info.projectDir || (os ? path.join(os.homedir(), 'Documents') : '');
    return path ? path.join(base, 'Kol Downloads') : 'Kol Downloads';
  }

  function setState(text) { $('dlState').textContent = text || ''; }
  function showError(msg) {
    $('dlError').textContent = msg || '';
    $('dlError').classList.toggle('hidden', !msg);
  }
  function progress(label, pct) {
    $('dlProgress').classList.remove('hidden');
    $('dlLabel').textContent = label;
    var fill = $('dlFill');
    fill.parentNode.classList.toggle('busy', pct == null);
    fill.style.width = (pct || 0) + '%';
    $('dlPct').textContent = pct == null ? '' : Math.round(pct) + '%';
  }

  function looksLikeUrl(s) { return /^https?:\/\/\S+\.\S+/i.test(s); }

  function fmtDur(sec) {
    sec = Math.round(sec || 0);
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function fmtSize(b) {
    if (!b) return '';
    return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB/s' : Math.round(b / 1024) + ' KB/s';
  }

  /* ---------- 1. read the link ---------- */

  var infoTimer = null, infoSeq = 0;
  function fetchInfoSoon() {
    clearTimeout(infoTimer);
    infoTimer = setTimeout(fetchInfo, 450);
  }

  function fetchInfo() {
    var url = $('dlUrl').value.trim();
    if (url === lastUrl) return;
    lastUrl = url;
    meta = null;
    useHelium = false;
    $('dlCard').classList.add('hidden');
    $('dlOptions').classList.add('hidden');
    $('dlLogin').classList.add('hidden');
    $('dlGo').disabled = true;
    showError('');
    if (!url) { setState(''); return; }
    if (!looksLikeUrl(url)) { setState('הדבק קישור שמתחיל ב-https://'); return; }
    readInfo(url);
  }

  function readInfo(url) {
    var seq = ++infoSeq;
    setState('קורא את פרטי הסרטון…');
    var args = ['info', '--url', url];
    if (useHelium) args.push('--cookies-helium');
    E.run(settings.engineRoot, 'kol_download.py', args).promise.then(function (ev) {
      if (seq !== infoSeq) return;
      meta = ev;
      setState('');
      showCard();
    }, function (e) {
      if (seq !== infoSeq) return;
      setState('');
      failed(e);
    });
  }

  // The engine reports "login" when YouTube wants a signed-in account.
  function failed(e) {
    var msg = e.message || String(e);
    showError(msg);
    var needLogin = /כניסה לחשבון/.test(msg) && !useHelium;
    var locked = /Helium פתוח/.test(msg);
    $('dlLogin').classList.toggle('hidden', !(needLogin || locked));
  }

  function showCard() {
    $('dlTitle').textContent = meta.title;
    $('dlMeta').textContent = [meta.channel, fmtDur(meta.duration)].filter(Boolean).join(' · ');
    var img = $('dlThumb');
    img.src = meta.thumbnail || '';
    img.classList.toggle('hidden', !meta.thumbnail);
    $('dlCard').classList.remove('hidden');

    var sel = $('dlQuality');
    sel.innerHTML = '';
    var heights = meta.heights && meta.heights.length ? meta.heights : [1080];
    heights.forEach(function (h) {
      var o = document.createElement('option');
      o.value = h;
      var convert = h > (meta.h264 || 1080);
      o.textContent = h + 'p' + (h >= 2160 ? ' (4K)' : h === 1440 ? ' (2K)' : '') + (convert ? ' · המרה בכרטיס המסך, לוקח יותר זמן' : '');
      sel.appendChild(o);
    });
    var want = settings.dlHeight || 1080;
    var pick = heights.filter(function (h) { return h <= want; })[0] || heights[heights.length - 1];
    sel.value = pick;
    $('dlDest').textContent = outDir();
    $('dlDest').title = outDir();
    $('dlOptions').classList.remove('hidden');
    syncKind();
    $('dlGo').disabled = false;
  }

  function syncKind() {
    $('dlQualityRow').classList.toggle('hidden', settings.dlKind === 'mp3');
    var btns = $('dlKind').querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i].getAttribute('data-v') === settings.dlKind);
  }

  /* ---------- 2. download ---------- */

  function cleanupTemp(dir) {
    if (!fs) return;
    try {
      fs.readdirSync(dir).forEach(function (n) {
        if (/^\.kol-tmp-/.test(n)) try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch (e) {}
      });
    } catch (e) {}
  }

  // Re-read which project is open first: the file goes next to *that* project.
  function download() {
    if (!meta || job) return;
    $('dlGo').disabled = true;
    A.refreshInfo().catch(function () {}).then(start);
  }

  function start() {
    var dir = outDir();
    $('dlDest').textContent = dir;
    var kind = settings.dlKind;
    var height = +$('dlQuality').value || 1080;
    showError('');
    $('dlLogin').classList.add('hidden');
    $('dlGo').disabled = true;
    $('dlCancel').classList.remove('hidden');
    progress('מתחיל…', null);
    var args = ['download', '--url', meta.url || lastUrl, '--kind', kind, '--height', String(height), '--out-dir', dir];
    if (useHelium) args.push('--cookies-helium');
    job = E.run(settings.engineRoot, 'kol_download.py', args, function (ev) {
      if (ev.type === 'progress' && ev.stage === 'downloading') {
        var what = kind === 'mp3' ? 'מוריד סאונד' : ev.part === 'audio' ? 'מוריד סאונד' : 'מוריד וידאו';
        var extra = [fmtSize(ev.speed), ev.eta ? 'עוד ' + fmtDur(ev.eta) : ''].filter(Boolean).join(' · ');
        progress(what + (extra ? ' · ' + extra : ''), ev.pct);
      } else if (ev.type === 'status' && ev.stage === 'retrying') {
        progress('יוטיוב סירב לרגע – מנסה שוב…', null);
      } else if (ev.type === 'status' && ev.stage === 'processing') {
        progress(kind === 'mp3' ? 'ממיר ל-MP3 320…' : 'מחבר וידאו וסאונד…', null);
      } else if (ev.type === 'status' && ev.stage === 'converting') {
        progress(ev.gpu ? 'ממיר ל-H.264 בכרטיס המסך…' : 'ממיר ל-H.264 (מעבד)…', 0);
      } else if (ev.type === 'progress' && ev.stage === 'converting') {
        progress('ממיר ל-H.264 בכרטיס המסך…', ev.pct);
      }
    });
    job.promise.then(function (ev) {
      // Premiere's import is synchronous: a big 4K file can freeze it for ~15 s
      progress(height > 1080 && kind === 'mp4' ? 'מוסיף לפרויקט… (קובץ גדול – פרמייר עשוי להיתקע לכמה שניות)' : 'מוסיף לפרויקט…', null);
      return H.call('importDownload', { path: ev.file.replace(/\\/g, '/') }).then(function () {
        progress('הושלם · ' + path.basename(ev.file), 100);
        A.toast('נוסף לפרויקט (Kol Downloads)', 'ok');
      });
    }).catch(function (e) {
      $('dlProgress').classList.add('hidden');
      if (e.message === 'cancelled') { cleanupTemp(dir); setState('ההורדה בוטלה'); return; }
      failed(e);
    }).then(function () {
      job = null;
      $('dlGo').disabled = !meta;
      $('dlCancel').classList.add('hidden');
    });
  }

  /* ---------- wire up ---------- */

  $('dlUrl').addEventListener('input', fetchInfoSoon);
  $('dlUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { clearTimeout(infoTimer); fetchInfo(); } });

  // CEP has no clipboard API, so read it through PowerShell (fast enough for one click).
  $('dlPaste').addEventListener('click', function () {
    if (!cp) return;
    cp.execFile('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { windowsHide: true, encoding: 'utf8' }, function (err, out) {
      var text = String(out || '').trim().split(/\s+/)[0] || '';
      if (err || !text) { A.toast('אין קישור בלוח', 'bad'); return; }
      $('dlUrl').value = text;
      clearTimeout(infoTimer);
      fetchInfo();
    });
  });

  var kindBtns = $('dlKind').querySelectorAll('button');
  for (var i = 0; i < kindBtns.length; i++) {
    kindBtns[i].addEventListener('click', function () {
      settings.dlKind = this.getAttribute('data-v');
      A.saveSettings();
      syncKind();
    });
  }
  $('dlQuality').addEventListener('change', function () { settings.dlHeight = +this.value; A.saveSettings(); });
  $('dlGo').addEventListener('click', download);
  $('dlCancel').addEventListener('click', function () { if (job) job.cancel(); });
  $('dlLogin').addEventListener('click', function () {
    useHelium = true;
    $('dlLogin').classList.add('hidden');
    showError('');
    if (meta) download(); else readInfo(lastUrl);
  });
  syncKind();
})();
