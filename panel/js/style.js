/*
 * Kol text styles: the full look model, presets, the advanced style editor and the live preview.
 * Sizes are % of the frame's short side; outline/shadow/box sizes are % of the font size,
 * so a look carries over between resolutions and between After Effects and Premiere.
 */
(function (root) {
  'use strict';

  var DEFAULTS = {
    classic: {
      font: 'ArialMT', size: 4.6, fill: '#FFFFFF', bold: false, italic: false, caps: false,
      tracking: 0, leading: 0, align: 'center', posX: 50, posY: 7,
      stroke: false, strokeColor: '#000000', strokeWidth: 8,
      shadow: true, shadowColor: '#000000', shadowOpacity: 80, shadowAngle: 135, shadowDistance: 4, shadowSoftness: 25,
      box: false, boxColor: '#000000', boxOpacity: 62, boxPadX: 35, boxPadY: 18, boxRadius: 12,
      highlight: false, highlightColor: '#FFD60A',
      anim: 'fade',
      animIn: { type: 'fade', dur: 0.25, ease: 'smooth', dir: 'up', amount: 50, by: 'all', stagger: 40 },
      animOut: { type: 'fade', dur: 0.2, ease: 'smooth', dir: 'down', amount: 50, by: 'all', stagger: 30 }
    },
    social: {
      font: 'Arial-BoldMT', size: 7.5, fill: '#FFFFFF', bold: false, italic: false, caps: true,
      tracking: 0, leading: 0, align: 'center', posX: 50, posY: 28,
      stroke: true, strokeColor: '#000000', strokeWidth: 14,
      shadow: true, shadowColor: '#000000', shadowOpacity: 55, shadowAngle: 135, shadowDistance: 5, shadowSoftness: 18,
      box: false, boxColor: '#000000', boxOpacity: 80, boxPadX: 30, boxPadY: 15, boxRadius: 20,
      highlight: true, highlightColor: '#FFD60A',
      anim: 'pop',
      animIn: { type: 'pop', dur: 0.3, ease: 'back', dir: 'up', amount: 60, by: 'all', stagger: 40 },
      animOut: { type: 'none', dur: 0.2, ease: 'smooth', dir: 'down', amount: 50, by: 'all', stagger: 30 }
    }
  };

  // Built-in looks change only the appearance (not font size or position).
  var BUILTIN = [
    { name: 'צל עדין', look: { fill: '#FFFFFF', stroke: false, shadow: true, shadowOpacity: 80, shadowDistance: 4, shadowSoftness: 25, box: false } },
    { name: 'פס כהה', look: { fill: '#FFFFFF', stroke: false, shadow: false, box: true, boxColor: '#000000', boxOpacity: 70, boxRadius: 12 } },
    { name: 'קו מתאר', look: { fill: '#FFFFFF', stroke: true, strokeColor: '#000000', strokeWidth: 10, shadow: true, shadowOpacity: 45, box: false } },
    { name: 'צהוב קלאסי', look: { fill: '#FFE94D', stroke: false, shadow: true, shadowOpacity: 90, shadowDistance: 5, shadowSoftness: 20, box: false } },
    { name: 'רשתות צהוב', look: { fill: '#FFFFFF', stroke: true, strokeWidth: 14, shadow: true, shadowOpacity: 55, box: false, highlight: true, highlightColor: '#FFD60A' } },
    { name: 'רשתות ירוק', look: { fill: '#FFFFFF', stroke: true, strokeWidth: 14, shadow: true, shadowOpacity: 55, box: false, highlight: true, highlightColor: '#3DFF8B' } },
    { name: 'קופסה ורודה', look: { fill: '#FFFFFF', stroke: false, shadow: false, box: true, boxColor: '#FF3B7F', boxOpacity: 100, boxRadius: 35, highlight: true, highlightColor: '#FFE94D' } }
  ];

  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  // Fill missing keys and convert looks saved by older versions.
  function normalize(style, look, legacy) {
    var out = copy(DEFAULTS[style]);
    look = look || {};
    if (look.preset === 'box') { out.box = true; out.shadow = false; }
    if (look.preset === 'outline') { out.stroke = true; out.strokeWidth = 8; out.shadowOpacity = 50; }
    if (look.highlightOn !== undefined) out.highlight = look.highlightOn;
    if (typeof look.highlight === 'string') out.highlightColor = look.highlight;
    if (look.pos !== undefined && look.posY === undefined) out.posY = look.pos;
    if (legacy && legacy.upperEnglish !== undefined && style === 'social' && look.caps === undefined) out.caps = legacy.upperEnglish;
    for (var k in out) {
      if (k === 'animIn' || k === 'animOut') continue;
      if (look[k] !== undefined && typeof look[k] === typeof out[k]) out[k] = look[k];
    }
    // entrance / exit: filled key by key; looks from before them only had `anim`
    var A = root.KolAnim;
    out.animIn = A.fill(look.animIn || (look.anim ? A.fill(A.fromLegacy(look.anim), out.animIn) : null), out.animIn);
    out.animOut = A.fill(look.animOut, out.animOut);
    out.anim = A.toLegacy(out.animIn);
    return out;
  }

  /* ---------- helpers ---------- */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function rgba(hex, a) {
    var n = parseInt(String(hex).replace('#', ''), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function cssWeight(style) {
    var s = String(style || '').toLowerCase();
    if (/black|heavy/.test(s)) return 900;
    if (/extra ?bold|ultra ?bold/.test(s)) return 800;
    if (/semi ?bold|demi/.test(s)) return 600;
    if (/bold/.test(s)) return 700;
    if (/medium/.test(s)) return 500;
    if (/extra ?light|ultra ?light/.test(s)) return 200;
    if (/light/.test(s)) return 300;
    if (/thin|hairline/.test(s)) return 100;
    return 400;
  }

  /* ---------- live preview ---------- */

  // The frame stays in place (so a drag keeps its pointer); only the text is redrawn.
  // A loop replays the entry animation and walks the spoken-word highlight, like the result.
  function Preview(box, onDrag) {
    this.box = box;
    this.onDrag = onDrag;
    this.playing = true;
    this.visible = true;
    this.frame = null;
    this.look = null;
    this.opts = null;
    this.spans = [];   // [front spans, stroke spans] per word
    this.word = -1;
    this.timer = null;
    this.cycleStart = 0;
  }

  Preview.prototype.ensureFrame = function (W, H, maxH) {
    var boxW = this.box.clientWidth || 360;
    var scale = Math.min(boxW / W, (maxH || 400) / H);
    var key = W + 'x' + H + '@' + scale.toFixed(4);
    if (this.frame && this.frameKey === key) return scale;
    if (!this.frame) {
      var f = this.frame = el('div', 'pv-frame');
      this.safe = el('div', 'pv-safe');
      this.gv = el('div', 'pv-guide v');
      this.gh = el('div', 'pv-guide h');
      f.appendChild(this.safe);
      f.appendChild(this.gv);
      f.appendChild(this.gh);
      this.box.innerHTML = '';
      this.box.appendChild(f);
      this.bindDrag();
    }
    this.frame.style.width = Math.round(W * scale) + 'px';
    this.frame.style.height = Math.round(H * scale) + 'px';
    this.frameKey = key;
    return scale;
  };

  Preview.prototype.update = function (look, opts) {
    this.look = look;
    this.opts = opts;
    var W = opts.width || 1920, H = opts.height || 1080;
    var scale = this.ensureFrame(W, H, opts.maxHeight);
    var fontPx = Math.min(W, H) * look.size / 100 * scale;
    var font = opts.fontInfo || {};
    var social = opts.style === 'social';

    var holder = el('div', 'pv-holder');
    holder.style.left = (W * look.posX / 100 * scale) + 'px';
    holder.style.textAlign = look.align;
    var tx = look.align === 'left' ? '0' : look.align === 'right' ? '-100%' : '-50%';
    if (social) {
      holder.style.top = (H * (1 - look.posY / 100) * scale) + 'px';
      holder.style.transform = 'translate(' + tx + ', -50%)';
    } else {
      holder.style.bottom = (H * look.posY / 100 * scale) + 'px';
      holder.style.transform = 'translateX(' + tx + ')';
    }

    var parts = String(opts.text || 'כתובית לדוגמה').split(/(\s+)/);
    var byLetter = look.animIn.by === 'letter' || look.animOut.by === 'letter';
    var perWord = byLetter || look.animIn.by === 'word' || look.animOut.by === 'word';
    var spans = [], letters = [];
    function textNode(layer) {
      var t = el('div', 'pv-text');
      t.dir = 'auto';
      var w = 0;
      parts.forEach(function (p) {
        if (!/\S/.test(p)) { t.appendChild(el('span', null, p)); return; }
        var s = el('span', perWord ? 'w' : null);
        if (perWord) s.dir = 'auto';
        if (byLetter) {
          var ls = (letters[w] = letters[w] || [])[layer] = [];
          Array.from(p).forEach(function (ch) { var l = el('span', 'l', ch); ls.push(l); s.appendChild(l); });
        } else {
          s.textContent = p;
        }
        (spans[w] = spans[w] || [])[layer] = s;
        w++;
        t.appendChild(s);
      });
      t.style.fontFamily = '"' + (font.family || 'Arial') + '", Arial, sans-serif';
      t.style.fontWeight = look.bold ? 800 : cssWeight(font.style || (/bold/i.test(look.font) ? 'Bold' : 'Regular'));
      t.style.fontStyle = look.italic || /italic|oblique/i.test(font.style || '') ? 'italic' : 'normal';
      t.style.fontSize = fontPx + 'px';
      t.style.letterSpacing = (look.tracking / 1000) + 'em';
      t.style.lineHeight = look.leading > 0 ? (look.leading / 100) : 1.2;
      t.style.textTransform = look.caps ? 'uppercase' : 'none';
      t.style.textAlign = look.align;
      return t;
    }

    var inner = el('div', 'pv-inner');
    if (look.box) {
      inner.style.background = rgba(look.boxColor, look.boxOpacity / 100);
      inner.style.padding = (fontPx * look.boxPadY / 100) + 'px ' + (fontPx * look.boxPadX / 100) + 'px';
      inner.style.borderRadius = (fontPx * look.boxRadius / 100) + 'px';
    }
    // Outline: a stroked copy underneath, so the fill sits on top (like After Effects).
    if (look.stroke) {
      var back = textNode(1);
      back.style.webkitTextStroke = (fontPx * look.strokeWidth / 100) + 'px ' + look.strokeColor;
      back.style.color = look.strokeColor;
      inner.appendChild(back);
    }
    var front = textNode(0);
    front.style.color = look.fill;
    if (look.shadow) {
      var rad = look.shadowAngle * Math.PI / 180;
      var d = fontPx * look.shadowDistance / 100;
      front.style.textShadow = (Math.sin(rad) * d).toFixed(1) + 'px ' + (-Math.cos(rad) * d).toFixed(1) + 'px ' +
        (fontPx * look.shadowSoftness / 100 * 0.6).toFixed(1) + 'px ' + rgba(look.shadowColor, look.shadowOpacity / 100);
    }
    inner.appendChild(front);
    holder.appendChild(inner);

    if (this.holder) this.frame.replaceChild(holder, this.holder);
    else this.frame.appendChild(holder);
    this.holder = holder;
    this.inner = inner;
    this.spans = spans;
    this.letters = letters;
    this.fontPx = fontPx;
    this.anims = [];
    this.revealed = spans.length;
    // a redraw mid-loop (a drag, a colour) shows the current moment without replaying the entrance
    if (this.timer && this.elapsed() >= this.exitAt()) this.restart();
    else this.paintWords(this.timer ? this.elapsed() : -1);
    this.schedule();
  };

  // One loop: entrance, the highlight walks the spoken words, a pause, the exit, a short gap.
  // "Word as it's spoken" reveals each word (with the entrance) when its turn comes.
  var WORD_S = 0.32, HOLD_S = 0.7, GAP_S = 0.45;
  Preview.prototype.byWord = function () { return this.look.animIn.by === 'word' && this.look.animIn.type !== 'none'; };
  Preview.prototype.speechAt = function () {
    return this.byWord() ? 0.15 : Math.max(0.45, root.KolAnim.totalTime(this.look.animIn, this.groups('in').length));
  };
  Preview.prototype.exitAt = function () { return this.speechAt() + this.spans.length * WORD_S + HOLD_S; };
  Preview.prototype.cycleLength = function () {
    return this.exitAt() + root.KolAnim.totalTime(this.look.animOut, this.groups('out').length) + GAP_S;
  };
  Preview.prototype.elapsed = function () { return (Date.now() - this.cycleStart) / 1000; };

  // What moves together: the whole subtitle (with its background), each word, or each letter.
  Preview.prototype.groups = function (which) {
    var a = which === 'in' ? this.look.animIn : this.look.animOut;
    if (a.by === 'word') return this.spans.map(function (p) { return [p[0], p[1]]; });
    if (a.by === 'letter') {
      var g = [];
      (this.letters || []).forEach(function (w) {
        (w[0] || []).forEach(function (l, j) { g.push([l, w[1] && w[1][j]]); });
      });
      return g;
    }
    return [[this.inner]];
  };

  // t < 0: static (everything shown, no highlight).
  Preview.prototype.paintWords = function (t) {
    var lk = this.look;
    if (!lk) return;
    var n = this.spans.length, t0 = t < 0 ? 0 : this.speechAt();
    var cur = t < 0 || t >= this.exitAt() ? -1 : Math.floor((t - t0) / WORD_S);
    if (cur >= n) cur = -1;
    if (t >= 0 && this.byWord()) {
      var should = Math.max(0, Math.min(n, Math.floor((t - t0) / WORD_S) + 1));
      // Premiere's template shows each word as it's said, without the entrance type
      if (this.timer && should > this.revealed && this.opts.wordAnims !== false) {
        for (var k = this.revealed; k < should; k++) {
          this.anims = this.anims.concat(root.KolAnim.play([[this.spans[k][0], this.spans[k][1]]], lk.animIn, this.fontPx, false));
        }
      }
      this.revealed = Math.max(this.revealed, should);
      for (var w = 0; w < n; w++) this.showWord(w, w < this.revealed);
    } else {
      for (var v = 0; v < n; v++) this.showWord(v, true);
    }
    for (var i = 0; i < n; i++) {
      var s = this.spans[i][0];
      if (s) s.style.color = lk.highlight && i === cur ? lk.highlightColor : '';
    }
  };
  Preview.prototype.showWord = function (i, on) {
    var p = this.spans[i];
    for (var j = 0; j < 2; j++) if (p[j]) p[j].style.visibility = on ? '' : 'hidden';
  };

  Preview.prototype.stopAnims = function () {
    (this.anims || []).forEach(function (a) { try { a.cancel(); } catch (e) {} });
    this.anims = [];
  };

  Preview.prototype.restart = function () {
    this.stopAnims();
    this.cycleStart = Date.now();
    this.exited = false;
    this.revealed = 0;
    if (!this.byWord()) this.anims = root.KolAnim.play(this.groups('in'), this.look.animIn, this.fontPx, false);
    this.paintWords(0);
  };

  Preview.prototype.schedule = function () {
    var self = this;
    var run = (this.playing || this.once) && this.visible && !document.hidden && this.look;
    if (!run) {
      clearTimeout(this.timer);
      this.timer = null;
      this.stopAnims();
      this.revealed = this.spans.length;
      this.paintWords(-1);
      return;
    }
    if (this.timer) return;
    this.timer = -1;
    this.restart();
    (function tick() {
      var t = self.elapsed();
      if (t > self.cycleLength()) {
        if (self.once && !self.playing) { self.once = false; self.timer = null; self.schedule(); return; }
        self.restart();
        t = 0;
      }
      if (!self.exited && t >= self.exitAt()) {
        self.exited = true;
        self.anims = self.anims.concat(root.KolAnim.play(self.groups('out'), self.look.animOut, self.fontPx, true));
      }
      self.paintWords(t);
      self.timer = setTimeout(tick, 50);
    })();
  };

  // Plays the loop again from the start (after an animation change) – once, even when paused.
  Preview.prototype.replay = function () {
    if (!this.playing) this.once = true;
    clearTimeout(this.timer);
    this.timer = null;
    this.schedule();
  };

  Preview.prototype.setPlaying = function (on) { this.playing = on; this.schedule(); };
  Preview.prototype.setVisible = function (on) { this.visible = on; this.schedule(); };

  // Drag anywhere in the frame to move the subtitle; snaps to the centre lines.
  Preview.prototype.bindDrag = function () {
    var self = this, start = null;
    var SNAP = 1.8;
    this.frame.addEventListener('pointerdown', function (e) {
      if (!self.look || e.button !== 0) return;
      self.frame.setPointerCapture(e.pointerId);
      self.frame.classList.add('dragging');
      var r = self.frame.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, posX: self.look.posX, posY: self.look.posY, w: r.width, h: r.height };
    });
    this.frame.addEventListener('pointermove', function (e) {
      if (!start) return;
      var x = start.posX + (e.clientX - start.x) / start.w * 100;
      var y = start.posY - (e.clientY - start.y) / start.h * 100;
      var snapX = Math.abs(x - 50) < SNAP, snapY = Math.abs(y - 50) < SNAP;
      if (snapX) x = 50;
      if (snapY) y = 50;
      x = Math.max(0, Math.min(100, Math.round(x * 2) / 2));
      y = Math.max(0, Math.min(95, Math.round(y * 2) / 2));
      self.gv.classList.toggle('show', snapX);
      self.gh.classList.toggle('show', snapY);
      self.gh.style.top = '50%';
      self.onDrag(x, y, false);
    });
    function end() {
      if (!start) return;
      start = null;
      self.frame.classList.remove('dragging');
      self.gv.classList.remove('show');
      self.gh.classList.remove('show');
      self.onDrag(self.look.posX, self.look.posY, true);
    }
    this.frame.addEventListener('pointerup', end);
    this.frame.addEventListener('pointercancel', end);
  };

  root.KolStyle = {
    DEFAULTS: DEFAULTS,
    BUILTIN: BUILTIN,
    normalize: normalize,
    Preview: Preview,
    cssWeight: cssWeight,
    copy: copy
  };
})(window);
