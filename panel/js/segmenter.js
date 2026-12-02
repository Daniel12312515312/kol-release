/*
 * Kol segmenter: turns word-level timings into subtitles.
 *
 * Classic: broadcast rules (max chars per line, max lines, min/max duration,
 * frame-accurate gaps, breaks at punctuation/pauses, balanced lines).
 * Social: short chunks of N words that follow the speech closely, with per-word
 * timings kept for highlighting.
 */
(function (root) {
  'use strict';

  var HEB = /[֐-׿]/;
  var SENT_END = /[.?!…]["'”’)\]]*$/;
  var CLAUSE_END = /[,;:–—\-]["'”’)\]]*$/;
  var PUNCT_ONLY = /^[\s.,?!…;:\-–—"'”“’‘()\[\]]+$/;
  var STRIP_PUNCT = /[.,;:…"“”]+/g;

  function wordSet(s) {
    var o = {};
    s.split(/\s+/).forEach(function (w) { if (w) o[w] = true; });
    return o;
  }

  // Good words to start a new line/subtitle with.
  var BREAK_BEFORE = wordSet(
    'and but or because so that which who whom whose when while if then although though since until unless where whether ' +
    'אבל או כי אז גם רק אם כאשר למרות בגלל אלא לכן אחרי לפני כדי מתי איפה למה איך שאני שהוא שהיא שזה וזה ואז ואני');
  // Words that lean on the next word and should not end a line/subtitle.
  var NO_BREAK_AFTER = wordSet(
    'a an the of to in on at for with from by into onto my your his her our their its this these those very ' +
    'של את על עם אל מן בין לא כל כמו הכי אותו אותה יותר מאוד עוד ' +
    'בשביל לפי בלי מול ליד אצל עד דרך בתוך מתוך נגד לגבי כמה איזה איזו אותם אותן בערך ממש די');

  function bare(t) {
    return t.toLowerCase().replace(/^[^\w֐-׿']+|[^\w֐-׿']+$/g, '');
  }

  function isHebrew(text) { return HEB.test(text || ''); }

  /* ---------- word cleanup ---------- */

  function prepareWords(raw) {
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var w = raw[i];
      var t = String(w.t || '').trim();
      if (!t) continue;
      var s = +w.s, e = +w.e;
      if (PUNCT_ONLY.test(t) && out.length) {
        out[out.length - 1].t += t;
        out[out.length - 1].e = Math.max(out[out.length - 1].e, e);
        continue;
      }
      if (out.length) {
        var prev = out[out.length - 1];
        if (s < prev.s) s = prev.s;
        if (s < prev.e) prev.e = Math.max(prev.s + 0.01, s);
      }
      if (e <= s) e = s + 0.05;
      out.push({ t: t, s: s, e: e, p: w.p == null ? 1 : +w.p, seg: w.seg == null ? -1 : w.seg });
    }
    return out;
  }

  /* ---------- helpers ---------- */

  function lenOf(words, a, b) { // chars of words[a..b) joined with spaces
    var n = 0;
    for (var i = a; i < b; i++) n += words[i].t.length + (i > a ? 1 : 0);
    return n;
  }

  function joinWords(words) {
    return words.map(function (w) { return w.t; }).join(' ');
  }

  // How good it is to break between words[i-1] and words[i].
  function breakScore(words, i) {
    var a = words[i - 1], b = words[i];
    var score = 0;
    var gap = b.s - a.e;
    score += Math.min(Math.max(gap, 0), 1.2) * 6;
    if (SENT_END.test(a.t)) score += 6;
    else if (CLAUSE_END.test(a.t)) score += 3.5;
    if (BREAK_BEFORE[bare(b.t)]) score += 1.5;
    if (NO_BREAK_AFTER[bare(a.t)]) score -= 4;
    // Keep names together ("After Effects", "New York").
    if (/^[A-Z]/.test(a.t) && /^[A-Z]/.test(b.t) && !SENT_END.test(a.t) && !CLAUSE_END.test(a.t)) score -= 5;
    // Numbers stay with their unit/next word.
    if (/^\d/.test(a.t) && !CLAUSE_END.test(a.t) && !SENT_END.test(a.t)) score -= 2;
    if (a.seg !== b.seg && a.seg >= 0) score += 1;
    return score;
  }

  // Hard breaks: sentence ends followed by a pause, or long silences.
  function splitHard(words, pauseBreak) {
    var phrases = [], cur = [];
    for (var i = 0; i < words.length; i++) {
      if (cur.length) {
        var gap = words[i].s - words[i - 1].e;
        var sentence = SENT_END.test(words[i - 1].t) && gap > 0.25;
        if (gap >= pauseBreak || sentence) { phrases.push(cur); cur = []; }
      }
      cur.push(words[i]);
    }
    if (cur.length) phrases.push(cur);
    return phrases;
  }

  /* ---------- line breaking ---------- */

  // Returns array of lines (strings), or null if it can't fit the limits.
  function breakLines(words, maxChars, maxLines) {
    var total = lenOf(words, 0, words.length);
    if (total <= maxChars || words.length === 1) return [joinWords(words)];
    if (maxLines < 2) return null;
    var best = -1, bestScore = -Infinity;
    for (var i = 1; i < words.length; i++) {
      var l = lenOf(words, 0, i), r = lenOf(words, i, words.length);
      if (l > maxChars || r > maxChars) continue;
      var sc = breakScore(words, i) - Math.abs(l - r) / total * 6 + (r >= l ? 0.4 : 0);
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    if (best < 0) return null;
    return [joinWords(words.slice(0, best)), joinWords(words.slice(best))];
  }

  /* ---------- chunking (shared DP) ---------- */

  // Splits a phrase into chunks minimizing: chunk count, bad breaks, imbalance.
  function chunkPhrase(words, fits, opts) {
    var n = words.length;
    var total = lenOf(words, 0, n);
    var best = [0], from = [-1];
    for (var j = 1; j <= n; j++) { best[j] = Infinity; from[j] = -1; }

    // Estimate how many chunks we need, for a balance target.
    var minCount = Math.max(1, Math.ceil(total / Math.max(opts.capacity, 1)));
    if (opts.maxWords) minCount = Math.max(minCount, Math.ceil(n / opts.maxWords));
    var target = total / minCount;

    for (j = 1; j <= n; j++) {
      for (var i = j - 1; i >= 0; i--) {
        if (best[i] === Infinity) continue;
        var ok = fits(words, i, j);
        if (!ok && j - i > 1) {
          if (lenOf(words, i, j) > opts.capacity * 2) break;
          continue;
        }
        var len = lenOf(words, i, j);
        var cost = best[i] + opts.chunkCost;
        cost += Math.abs(len - target) / Math.max(target, 1) * opts.balance;
        if (j < n) cost -= breakScore(words, j);
        if (opts.minDur && words[j - 1].e - words[i].s < opts.minDur * 0.6) cost += 2;
        // Avoid a lonely single word when chunks may hold several (a one-word sentence is fine).
        if (j - i === 1 && n > 1 && !SENT_END.test(words[i].t)) cost += opts.maxWords >= 3 ? 5 : opts.maxWords ? 0 : 2.5;
        if (cost < best[j]) { best[j] = cost; from[j] = i; }
      }
    }
    var cuts = [], k = n;
    while (k > 0) { cuts.unshift(k); k = from[k]; if (k < 0) break; }
    var chunks = [], start = 0;
    cuts.forEach(function (c) { chunks.push(words.slice(start, c)); start = c; });
    return chunks;
  }

  /* ---------- timing ---------- */

  function snap(t, fps) { return Math.round(t * fps) / fps; }

  function applyTiming(subs, o) {
    var fps = o.fps || 25;
    var gap = (o.gapFrames || 0) / fps;
    for (var i = 0; i < subs.length; i++) {
      var s = subs[i];
      s.start = Math.max(0, s.words[0].s - (o.leadIn || 0));
      s.end = s.words[s.words.length - 1].e + (o.tail || 0);
      // long enough to read (characters per second), when there's room before the next one
      if (o.cps) s.end = Math.max(s.end, s.start + s.text.replace(/\s/g, '').length / o.cps);
    }
    for (i = 0; i < subs.length; i++) {
      s = subs[i];
      var next = subs[i + 1];
      var limit = next ? next.start - gap : Infinity;
      if (s.end > limit) s.end = Math.max(limit, s.words[s.words.length - 1].e - 0.05);
      if (s.end - s.start < o.minDur) s.end = Math.min(s.start + o.minDur, limit);
      if (next && next.start - s.end < o.closeGap) s.end = limit;
      if (o.maxDur && s.end - s.start > o.maxDur) s.end = Math.max(s.start + o.maxDur, s.words[s.words.length - 1].e);
    }
    // Frame-accurate, no overlaps, at least one frame long.
    for (i = 0; i < subs.length; i++) {
      s = subs[i];
      s.start = snap(s.start, fps);
      s.end = snap(s.end, fps);
      if (i > 0 && s.start < subs[i - 1].end + gap) s.start = snap(subs[i - 1].end + gap, fps);
      if (s.end - s.start < 1 / fps) s.end = s.start + 1 / fps;
    }
    return subs;
  }

  /* ---------- styles ---------- */

  function socialWord(t, o) {
    if (o.stripPunct) t = t.replace(STRIP_PUNCT, '');
    if (o.upperEnglish && !HEB.test(t)) t = t.toUpperCase();
    return t;
  }

  function makeSub(words, lines) {
    return {
      words: words.map(function (w) { return { t: w.t, s: w.s, e: w.e, p: w.p }; }),
      text: lines.join('\n'),
      start: 0, end: 0,
      edited: false
    };
  }

  function buildClassic(words, o) {
    var maxChars = o.maxChars, maxLines = o.maxLines;
    var fits = function (ws, a, b) {
      if (ws[b - 1].e - ws[a].s > o.maxDur) return false;
      var len = lenOf(ws, a, b);
      if (len > maxChars * maxLines) return false;
      return breakLines(ws.slice(a, b), maxChars, maxLines) !== null;
    };
    var subs = [];
    splitHard(words, o.pauseBreak).forEach(function (ph) {
      chunkPhrase(ph, fits, { capacity: maxChars * maxLines, balance: 3, minDur: o.minDur, chunkCost: 10 }).forEach(function (ws) {
        subs.push(makeSub(ws, breakLines(ws, maxChars, maxLines) || [joinWords(ws)]));
      });
    });
    // Broadcast practice: in a couple of frames before the voice, readable at ~17 chars/s.
    return applyTiming(subs, {
      fps: o.fps, gapFrames: o.gapFrames, minDur: o.minDur, maxDur: o.maxDur,
      tail: 0.3, leadIn: 0.08, closeGap: o.closeGap, cps: 17
    });
  }

  function buildSocial(words, o) {
    var shown = words.map(function (w) {
      return { t: socialWord(w.t, o), s: w.s, e: w.e, p: w.p };
    });
    // Break scoring uses the original words (with punctuation); `i` maps back.
    var scoring = words.map(function (w, i) { return { t: w.t, s: w.s, e: w.e, seg: w.seg, i: i }; })
      .filter(function (w) { return shown[w.i].t.length; });
    var maxChars = o.socialMaxChars;
    var fits = function (ws, a, b) {
      if (b - a > o.wordsPerChunk) return false;
      if (lenOf(ws, a, b) > maxChars * 2) return false;
      return ws[b - 1].e - ws[a].s <= 4;
    };
    var subs = [];
    splitHard(scoring, 0.5).forEach(function (ph) {
      chunkPhrase(ph, fits, { capacity: maxChars, balance: 2, minDur: 0, chunkCost: 4, maxWords: o.wordsPerChunk }).forEach(function (chunk) {
        var real = chunk.map(function (w) { return shown[w.i]; });
        subs.push(makeSub(real, breakLines(real, maxChars, 2) || [joinWords(real)]));
      });
    });
    return applyTiming(subs, {
      fps: o.fps, gapFrames: 0, minDur: 0.3, maxDur: 0,
      tail: 0.12, leadIn: 0.02, closeGap: 0.45, cps: 18
    });
  }

  var DEFAULTS = {
    style: 'classic',
    fps: 25,
    maxChars: 42,
    maxLines: 2,
    minDur: 1.0,
    maxDur: 6.0,
    gapFrames: 2,
    closeGap: 0.5,
    pauseBreak: 0.8,
    wordsPerChunk: 3,
    socialMaxChars: 22,
    stripPunct: true,
    upperEnglish: true
  };

  function build(rawWords, settings) {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in settings || {}) if (settings[k] !== undefined && settings[k] !== null) o[k] = settings[k];
    var words = prepareWords(rawWords || []);
    if (!words.length) return [];
    var subs = o.style === 'social' ? buildSocial(words, o) : buildClassic(words, o);
    subs.forEach(function (s, i) { s.id = i + 1; });
    return subs;
  }

  /* ---------- editing ---------- */

  // After the user edits a subtitle's text, keep word timings usable.
  function resyncWords(sub, text) {
    sub.text = text;
    var tokens = text.replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
    var old = sub.words || [];
    if (tokens.length === old.length) {
      sub.words = old.map(function (w, i) { return { t: tokens[i], s: w.s, e: w.e }; });
    } else {
      var a = old.length ? old[0].s : sub.start;
      var b = old.length ? old[old.length - 1].e : sub.end;
      var total = tokens.reduce(function (n, t) { return n + t.length + 1; }, 0) || 1;
      var acc = 0;
      sub.words = tokens.map(function (t) {
        var s = a + (b - a) * acc / total;
        acc += t.length + 1;
        return { t: t, s: s, e: a + (b - a) * acc / total };
      });
    }
    sub.edited = true;
    return sub;
  }

  function rewrap(sub, o) {
    var maxChars = o.style === 'social' ? o.socialMaxChars : o.maxChars;
    var maxLines = o.style === 'social' ? 2 : o.maxLines;
    var lines = breakLines(sub.words, maxChars, maxLines) || [joinWords(sub.words)];
    sub.text = lines.join('\n');
    return sub;
  }

  function mergeSubs(a, b, o) {
    var m = {
      words: a.words.concat(b.words),
      start: Math.min(a.start, b.start),
      end: Math.max(a.end, b.end),
      edited: true
    };
    return rewrap(m, o);
  }

  // Split at a character offset in sub.text; returns [left, right] or null.
  function splitSub(sub, charOffset, o) {
    // A cursor inside a word splits after that word.
    var before = sub.text.slice(0, charOffset).replace(/\n/g, ' ').split(/\s+/).filter(Boolean).length;
    if (before <= 0 || before >= sub.words.length) return null;
    var lw = sub.words.slice(0, before), rw = sub.words.slice(before);
    var fps = o.fps || 25;
    var cut = snap((lw[lw.length - 1].e + rw[0].s) / 2, fps);
    var gap = o.style === 'social' ? 0 : 2 / fps;
    var left = rewrap({ words: lw, start: sub.start, end: cut - gap, edited: true }, o);
    var right = rewrap({ words: rw, start: cut, end: sub.end, edited: true }, o);
    return [left, right];
  }

  /* ---------- export ---------- */

  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }

  function srtTime(t) {
    var ms = Math.max(0, Math.round(t * 1000));
    var h = Math.floor(ms / 3600000); ms -= h * 3600000;
    var m = Math.floor(ms / 60000); ms -= m * 60000;
    var s = Math.floor(ms / 1000); ms -= s * 1000;
    return pad(h, 2) + ':' + pad(m, 2) + ':' + pad(s, 2) + ',' + pad(ms, 3);
  }

  function toSRT(subs, offset) {
    offset = offset || 0;
    return subs.map(function (s, i) {
      return (i + 1) + '\r\n' + srtTime(s.start + offset) + ' --> ' + srtTime(s.end + offset) + '\r\n' +
        s.text.replace(/\r?\n/g, '\r\n') + '\r\n';
    }).join('\r\n');
  }

  function clock(t, fps) {
    fps = fps || 25;
    var neg = t < 0; t = Math.abs(t);
    var totalFrames = Math.round(t * fps);
    var f = totalFrames % Math.round(fps);
    var secs = Math.floor(totalFrames / Math.round(fps));
    var m = Math.floor(secs / 60), s = secs % 60;
    return (neg ? '-' : '') + pad(m, 2) + ':' + pad(s, 2) + ':' + pad(f, 2);
  }

  var api = {
    DEFAULTS: DEFAULTS,
    build: build,
    prepareWords: prepareWords,
    breakLines: breakLines,
    resyncWords: resyncWords,
    rewrap: rewrap,
    mergeSubs: mergeSubs,
    splitSub: splitSub,
    toSRT: toSRT,
    srtTime: srtTime,
    clock: clock,
    isHebrew: isHebrew
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KolSeg = api;
})(typeof window !== 'undefined' ? window : this);
