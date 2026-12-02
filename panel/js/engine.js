/*
 * Runs the local transcription engine (embedded Python + faster-whisper).
 */
(function (root) {
  'use strict';

  var req = root.KolHost && root.KolHost.node;
  var cp = req && req('child_process');
  var fs = req && req('fs');
  var path = req && req('path');
  var os = req && req('os');

  var MODELS = {
    he: { dir: 'he-ivrit-turbo', lang: 'he' },
    en: { dir: 'multi-turbo', lang: 'en' },
    auto: { dir: 'multi-turbo', lang: 'auto' }
  };

  function paths(engineRoot) {
    var ext = root.KolHost.systemPath('extension');
    return {
      python: path.join(engineRoot, 'python', 'python.exe'),
      script: path.join(ext, 'engine', 'kol_transcribe.py'),
      models: path.join(engineRoot, 'models')
    };
  }

  function tempDir() {
    var dir = path.join(os.tmpdir(), 'kol');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  // Spawns an engine script (default: the transcriber); calls onEvent for each JSON line.
  // Returns { promise, cancel }.
  function spawnEngine(engineRoot, args, onEvent, scriptName) {
    var p = paths(engineRoot);
    var script = scriptName ? path.join(root.KolHost.systemPath('extension'), 'engine', scriptName) : p.script;
    var child, cancelled = false;
    var promise = new Promise(function (resolve, reject) {
      if (!fs.existsSync(p.python)) {
        reject(new Error('לא נמצא פייתון בתיקיית המנוע: ' + p.python));
        return;
      }
      // -B: never write __pycache__ into the extension folder – any extra file there
      // breaks the signature and Adobe then shows a blank panel.
      child = cp.spawn(p.python, ['-u', '-B', script].concat(args), {
        windowsHide: true,
        env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1', HF_HUB_OFFLINE: '1' })
      });
      var buf = '', errBuf = '', last = null;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', function (chunk) {
        buf += chunk;
        var lines = buf.split(/\r?\n/);
        buf = lines.pop();
        lines.forEach(function (line) {
          if (!line.trim()) return;
          var ev;
          try { ev = JSON.parse(line); } catch (e) { return; }
          last = ev;
          if (onEvent) onEvent(ev);
        });
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', function (d) { errBuf = (errBuf + d).slice(-4000); });
      child.on('error', reject);
      child.on('close', function (code) {
        if (cancelled) return reject(new Error('cancelled'));
        if (last && last.type === 'done') return resolve(last);
        if (last && last.type === 'error') return reject(new Error(last.message));
        reject(new Error('המנוע נסגר (קוד ' + code + ')\n' + errBuf.split('\n').slice(-6).join('\n')));
      });
    });
    return {
      promise: promise,
      cancel: function () { cancelled = true; if (child) try { child.kill(); } catch (e) {} }
    };
  }

  function check(engineRoot) {
    if (!req) return Promise.resolve({ mock: true, cuda_devices: 1, models: {} });
    var p = paths(engineRoot);
    var models = Object.keys(MODELS).map(function (k) { return path.join(p.models, MODELS[k].dir); });
    models.push(path.join(p.models, 'birefnet'));
    return spawnEngine(engineRoot, ['--check', '--models', models.join(';')]).promise
      .then(function (ev) { return ev.check; });
  }

  /* ---------- workers: stay alive so a model loads once (images: BiRefNet, objects: SAM 2) ---------- */

  var IDLE_MS = 10 * 60 * 1000; // free the GPU memory after 10 idle minutes
  var stoppers = [];

  // A long-lived engine script reading JSON jobs on stdin ("serve"); returns run(engineRoot, job, onEvent).
  function makeWorker(scriptName, label) {
    var worker = null, jobs = {}, nextId = 1, idleTimer = null;

    function stop(reason) {
      if (!worker) return;
      worker.reason = reason;
      try { worker.child.kill(); } catch (e) {}
    }

    stoppers.push(stop);

    function touchIdle() {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(function () {
        if (!Object.keys(jobs).length) stop('idle');
      }, IDLE_MS);
    }

    function start(engineRoot) {
      var p = paths(engineRoot);
      if (!fs.existsSync(p.python)) throw new Error('לא נמצא פייתון בתיקיית המנוע: ' + p.python);
      var script = path.join(root.KolHost.systemPath('extension'), 'engine', scriptName);
      var child = cp.spawn(p.python, ['-u', '-B', script, 'serve'], {
        windowsHide: true,
        env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' })
      });
      var w = { child: child, root: engineRoot, reason: null };
      var buf = '', errTail = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', function (chunk) {
        buf += chunk;
        var lines = buf.split(/\r?\n/);
        buf = lines.pop();
        lines.forEach(function (line) {
          var ev;
          try { ev = JSON.parse(line); } catch (e) { return; }
          var job = jobs[ev.id];
          if (!job) return;
          if (ev.type === 'done') { delete jobs[ev.id]; job.resolve(ev); }
          else if (ev.type === 'error') { delete jobs[ev.id]; job.reject(new Error(ev.message)); }
          else if (job.onEvent) job.onEvent(ev);
        });
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', function (d) { errTail = (errTail + d).slice(-3000); });
      child.on('close', function (code) {
        if (worker === w) worker = null;
        var msg = w.reason === 'cancel' ? 'cancelled'
          : label + ' נסגר (קוד ' + code + ')\n' + errTail.split('\n').slice(-5).join('\n');
        Object.keys(jobs).forEach(function (id) { jobs[id].reject(new Error(msg)); });
        jobs = {};
      });
      worker = w;
    }

    return function run(engineRoot, job, onEvent) {
      if (!worker || worker.root !== engineRoot) {
        stop('restart');
        start(engineRoot);
      }
      var id = nextId++;
      job.id = id;
      var promise = new Promise(function (resolve, reject) {
        jobs[id] = { resolve: resolve, reject: reject, onEvent: onEvent };
        worker.child.stdin.write(JSON.stringify(job) + '\n');
      });
      touchIdle();
      promise.then(touchIdle, touchIdle);
      return { promise: promise, cancel: function () { stop('cancel'); } };
    };
  }

  var imageJob = makeWorker('kol_images.py', 'מנוע התמונות');
  var objectJob = makeWorker('kol_object.py', 'מנוע חיתוך האובייקטים');

  // Object cut-out (kol_object.py): {cmd: 'open' | 'mask' | 'track', ...}
  function objectCmd(engineRoot, job, onEvent) {
    if (!req) return { cancel: function () {}, promise: Promise.reject(new Error('no engine')) }; // browser preview
    return objectJob(engineRoot, job, onEvent);
  }

  function clipboard(engineRoot, outDir) {
    if (!req) return { promise: mockClipboard(), cancel: function () {} };
    return imageJob(engineRoot, { cmd: 'clipboard', out_dir: outDir });
  }

  function removeBg(opts, onEvent) {
    if (!req) return mockRemoveBg(opts, onEvent);
    return imageJob(opts.engineRoot, {
      cmd: 'removebg',
      input: opts.input,
      out: opts.out,
      start: opts.start || 0,
      end: opts.end || 0,
      device: opts.device || 'auto',
      model: path.join(paths(opts.engineRoot).models, 'birefnet', 'model.onnx')
    }, onEvent);
  }

  if (typeof window !== 'undefined') window.addEventListener('beforeunload', function () { stoppers.forEach(function (s) { s('unload'); }); });

  function transcribe(opts, onEvent) {
    if (!req) return mockTranscribe(onEvent);
    var p = paths(opts.engineRoot);
    var m = MODELS[opts.lang] || MODELS.he;
    var out = path.join(tempDir(), 'transcript-' + Date.now() + '.json');
    // opts.timeline: a Premiere timeline description; the engine mixes it in the background.
    var args = opts.timeline ? ['--timeline', opts.timeline] : ['--audio', opts.audio];
    args = args.concat([
      '--model', path.join(p.models, m.dir),
      '--lang', m.lang,
      '--out', out,
      '--device', opts.device || 'auto',
      '--batch', String(opts.batched === false ? 0 : 8)
    ]);
    if (opts.prompt) args.push('--prompt', opts.prompt);
    if (opts.saveMix) args.push('--save-mix', opts.saveMix);
    if (opts.timeline && opts.skipLyrics) args.push('--skip-lyrics');
    var job = spawnEngine(opts.engineRoot, args, onEvent);
    return {
      cancel: job.cancel,
      promise: job.promise.then(function () {
        var data = JSON.parse(fs.readFileSync(out, 'utf8'));
        try { fs.unlinkSync(out); } catch (e) {}
        return data;
      })
    };
  }

  /* ---------- browser preview ---------- */

  function mockTranscribe(onEvent) {
    var timer, cancelled = false;
    var promise = fetch('tests/sample-words.json').then(function (r) { return r.json(); }).then(function (data) {
      return new Promise(function (resolve, reject) {
        var steps = [
          { type: 'status', stage: 'loading' },
          { type: 'status', stage: 'transcribing', duration: data.duration },
          { type: 'progress', pct: 35, text: data.segments[0] ? data.segments[0].text : '' },
          { type: 'progress', pct: 80, text: data.segments[1] ? data.segments[1].text : '' },
          { type: 'progress', pct: 100, text: '' }
        ];
        var i = 0;
        (function next() {
          if (cancelled) return reject(new Error('cancelled'));
          if (i >= steps.length) return resolve(data);
          onEvent(steps[i++]);
          timer = setTimeout(next, 350);
        })();
      });
    });
    return { promise: promise, cancel: function () { cancelled = true; clearTimeout(timer); } };
  }

  function mockClipboard() {
    return new Promise(function (r) {
      setTimeout(function () {
        r({ source: 'bitmap', files: [{ path: 'tests/sample.png', kind: 'image', name: 'paste.png', width: 1600, height: 1000 }] });
      }, 300);
    });
  }

  function mockRemoveBg(opts, onEvent) {
    var timer, cancelled = false, n = 0;
    var promise = new Promise(function (resolve, reject) {
      (function tick() {
        if (cancelled) return reject(new Error('cancelled'));
        n += 25;
        onEvent({ type: 'progress', pct: n, frame: n, frames: 100, eta: (100 - n) / 10 });
        if (n >= 100) return resolve({ out: opts.out, kind: 'image', device: 'cuda' });
        timer = setTimeout(tick, 300);
      })();
    });
    return { promise: promise, cancel: function () { cancelled = true; clearTimeout(timer); } };
  }

  // Any other engine script (fonts, downloads): same JSON-lines protocol.
  function run(engineRoot, scriptName, args, onEvent) {
    if (!req) return { promise: Promise.reject(new Error('no engine')), cancel: function () {} };
    return spawnEngine(engineRoot, args, onEvent, scriptName);
  }

  root.KolEngine = {
    available: !!req,
    run: run,
    object: objectCmd,
    tempDir: function () { return req ? tempDir() : ''; },
    check: check,
    transcribe: transcribe,
    clipboard: clipboard,
    removeBg: removeBg
  };
})(window);
