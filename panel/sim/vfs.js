/*
 * Simulator: a tiny in-memory stand-in for Node's fs / path / os, so the real Kol panel code
 * runs inside a web page. Loaded before host.js, which picks up window.require as "node".
 * Files under %APPDATA%\Kol (saved styles, font list) are kept in localStorage between visits.
 */
(function (root) {
  'use strict';

  var files = {};
  var KEEP = /\\appdata\\roaming\\kol\\/i;

  function norm(p) { return String(p).replace(/\//g, '\\').replace(/\\+/g, '\\'); }
  function key(p) { return norm(p).toLowerCase(); }
  function store(k) { try { return localStorage.getItem('kolsim:' + k); } catch (e) { return null; } }

  var path = {
    sep: '\\',
    join: function () {
      return norm(Array.prototype.filter.call(arguments, function (a) { return a != null && a !== ''; }).join('\\'));
    },
    basename: function (p, ext) {
      var b = norm(p).split('\\').pop();
      return ext && b.slice(-ext.length) === ext ? b.slice(0, -ext.length) : b;
    },
    dirname: function (p) { var a = norm(p).split('\\'); a.pop(); return a.join('\\'); },
    extname: function (p) { var m = /\.[^.\\]*$/.exec(norm(p)); return m ? m[0] : ''; }
  };

  function missing(p) {
    var e = new Error('ENOENT: no such file, ' + p);
    e.code = 'ENOENT';
    return e;
  }

  var fs = {
    existsSync: function (p) { return key(p) in files || store(key(p)) != null || !path.extname(p); },
    mkdirSync: function () {},
    writeFileSync: function (p, data) {
      files[key(p)] = String(data);
      if (KEEP.test(norm(p))) try { localStorage.setItem('kolsim:' + key(p), String(data)); } catch (e) {}
    },
    readFileSync: function (p) {
      if (key(p) in files) return files[key(p)];
      var kept = store(key(p));
      if (kept != null) return kept;
      throw missing(p);
    },
    unlinkSync: function (p) { delete files[key(p)]; },
    statSync: function (p) {
      if (!(key(p) in files)) throw missing(p);
      return { size: files[key(p)].length, isFile: function () { return true; } };
    },
    readdirSync: function () { return []; },
    rmSync: function () {}
  };

  var os = {
    tmpdir: function () { return 'C:\\Users\\Demo\\AppData\\Local\\Temp'; },
    homedir: function () { return 'C:\\Users\\Demo'; },
    platform: function () { return 'win32'; }
  };

  var childProcess = {
    spawn: function () { throw new Error('בהדגמה באתר אין תהליכים אמיתיים'); }
  };

  var mods = { fs: fs, path: path, os: os, child_process: childProcess };
  root.require = function (name) { return mods[name] || null; };
  if (!root.process) root.process = { env: { APPDATA: 'C:\\Users\\Demo\\AppData\\Roaming' }, platform: 'win32' };

  root.KolSimFS = {
    has: function (p) { return key(p) in files; },
    read: function (p) { return files[key(p)]; },
    readJSON: function (p) { try { return JSON.parse(files[key(p)]); } catch (e) { return null; } },
    key: key
  };
})(window);
