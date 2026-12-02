/*
 * Bridge between the panel and the host app (After Effects / Premiere).
 * Outside the host (a normal browser) it runs in mock mode so the UI can be previewed.
 */
(function (root) {
  'use strict';

  var cep = root.__adobe_cep__;
  var nodeRequire = typeof root.require === 'function' ? root.require
    : (root.cep_node && root.cep_node.require) || null;

  function systemPath(type) {
    if (!cep) return '';
    var p = decodeURI(cep.getSystemPath(type));
    return p.replace(/^file:\/{2,3}/, '').replace(/\//g, '\\');
  }

  function hostId() {
    if (!cep) return 'MOCK';
    try { return JSON.parse(cep.getHostEnvironment()).appName; } catch (e) { return 'UNKNOWN'; }
  }

  function evalScript(script) {
    return new Promise(function (resolve) { cep.evalScript(script, resolve); });
  }

  function parseResult(raw) {
    var res;
    try { res = JSON.parse(raw); } catch (e) {
      throw new Error('ExtendScript: ' + raw);
    }
    if (!res.ok) throw new Error(res.error + (res.line ? ' (line ' + res.line + ')' : ''));
    return res.data;
  }

  var initialized = null;

  function init() {
    if (!cep) return Promise.resolve();
    if (!initialized) {
      var ext = systemPath('extension').replace(/\\/g, '/');
      initialized = evalScript('$.evalFile(new File("' + ext + '/jsx/host.jsx")); Kol_init("' + ext + '")')
        .then(function (raw) { return parseResult(raw); });
    }
    return initialized;
  }

  function call(name, args) {
    if (!cep) return mock(name, args || {});
    return init().then(function () {
      var payload = encodeURIComponent(JSON.stringify(args || {}));
      return evalScript('Kol_call("' + name + '","' + payload + '")');
    }).then(parseResult);
  }

  /* ---------- mock host (browser preview) ---------- */

  var MOCK_HOST = (root.location && /host=ppro/i.test(root.location.search)) ? 'PPRO' : 'AEFT';

  function delay(ms, v) { return new Promise(function (r) { setTimeout(function () { r(v); }, ms); }); }

  function mock(name, args) {
    if (name === 'info') {
      return delay(80, MOCK_HOST === 'AEFT'
        ? { host: 'AEFT', hasComp: true, name: 'Interview_Final', fps: 25, width: 1920, height: 1080, duration: 95, workStart: 0, workDuration: 95, selectedAudio: 1 }
        : { host: 'PPRO', hasSeq: true, name: 'Episode 03', fps: 25, width: 1080, height: 1920, duration: 95, inPoint: 0, outPoint: 95, hasInOut: false });
    }
    if (name === 'fonts') {
      return delay(50, [
        { ps: 'ArialMT', family: 'Arial', style: 'Regular' },
        { ps: 'Arial-BoldMT', family: 'Arial', style: 'Bold' },
        { ps: 'Heebo-Regular', family: 'Heebo', style: 'Regular' },
        { ps: 'Heebo-Black', family: 'Heebo', style: 'Black' },
        { ps: 'SegoeUI', family: 'Segoe UI', style: 'Regular' }
      ]);
    }
    if (name === 'exportAudio') return delay(600, { path: 'mock.wav', offset: 0, fps: 25 });
    if (name === 'place' || name === 'placeCaptions') return delay(500, { count: (args.count || 0) });
    if (name === 'placeGraphics') return delay(300, { count: args.to - args.from, track: 2 });
    if (name === 'seek') return delay(10, true);
    if (name === 'placeMedia') return delay(300, { count: args.files.length });
    if (name === 'selectedMedia') return delay(100, { kind: 'video', path: 'interview.mp4', name: 'interview.mp4', start: 2, end: 6, index: 1 });
    if (name === 'applyMatted') return delay(300, true);
    return Promise.reject(new Error('mock: ' + name));
  }

  root.KolHost = {
    inHost: !!cep,
    id: cep ? hostId() : MOCK_HOST,
    node: nodeRequire,
    systemPath: systemPath,
    init: init,
    call: call
  };
})(window);
