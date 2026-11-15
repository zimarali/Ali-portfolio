/*
 * The Tank: a slow, chill aquarium meant to sit on an old iPad all day.
 *
 * Plain canvas 2D + Web Audio, no dependencies, no build step. Written in
 * conservative ES (no class fields, no ?. / ??, no object spread) so it runs on
 * old iOS Safari.
 *
 * URL params for testing:
 *   ?hour=21.5        pretend it's that time of day
 *   ?date=10-31       pretend it's that month-day (holidays)
 *   ?month=4          pretend it's that month (seasons)
 *   ?season=winter    force a season
 *   ?speed=600        run the clock faster (600 = a day in ~2.4 minutes)
 *   ?event=turtle     run an event right away (see EVENTS below)
 *   ?fps=60 ?dpr=2    override the frame cap / pixel ratio cap
 *   ?nointro          skip the tap-to-start card
 * From the console: tank.event('whale'), tank.feed().
 */
(function () {
  'use strict';

  /* ================================================================ utils */

  var TAU = Math.PI * 2;
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function chance(p) { return Math.random() < p; }
  function pick(a) { return a[(Math.random() * a.length) | 0]; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function hex(h) { h = h.replace('#', ''); return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
  function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function css(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a == null ? 1 : a) + ')'; }
  function seeded(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function removeAt(arr, i) { arr[i] = arr[arr.length - 1]; arr.pop(); }
  function mk(w, h) { var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h)); return cv; }

  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('tank:' + k); return v == null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('tank:' + k, v); } catch (e) { /* private mode */ } }
  };

  var Q = {};
  location.search.replace(/^\?/, '').split('&').forEach(function (kv) {
    if (!kv) return;
    var p = kv.split('=');
    Q[decodeURIComponent(p[0])] = p.length > 1 ? decodeURIComponent(p[1]) : '';
  });

  /* ================================================================ clock */

  var realStart = Date.now();
  var clockSpeed = parseFloat(Q.speed) || 1;
  var baseTime = (function () {
    var d = new Date();
    if (Q.date) { var md = Q.date.split('-'); d.setMonth(+md[0] - 1, +md[1]); }
    if (Q.month) d.setMonth(+Q.month - 1, 15);
    if (Q.hour != null && Q.hour !== '') {
      var h = parseFloat(Q.hour);
      d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
    }
    return d.getTime();
  })();
  function nowDate() { return new Date(baseTime + (Date.now() - realStart) * clockSpeed); }

  /* ======================================================== environment */

  // Water colour by hour: [surface, middle, deep].
  var PAL = [
    [0, ['#1d4677', '#0e2a55', '#051329']],
    [4.6, ['#1d4677', '#0e2a55', '#051329']],
    [6.0, ['#53679c', '#284579', '#0c1c3c']],
    [7.0, ['#f2a48c', '#6a86b8', '#173462']],
    [8.6, ['#9fe0ea', '#3a9cc8', '#0f4270']],
    [12.5, ['#a6f0f2', '#22a8cc', '#0a4c78']],
    [16.5, ['#a8e2dc', '#2b96b8', '#0e4068']],
    [18.4, ['#f6c08a', '#3f86ad', '#123a62']],
    [19.4, ['#f0907c', '#76609e', '#1b2552']],
    [20.6, ['#3d4e86', '#1b3566', '#07122b']],
    [21.5, ['#1d4677', '#0e2a55', '#051329']],
    [24, ['#1d4677', '#0e2a55', '#051329']]
  ].map(function (k) { return [k[0], k[1].map(hex)]; });
  var LIGHT = [[0, 0], [5, 0], [6, 0.15], [7.2, 0.6], [9, 1], [17.5, 1], [19.3, 0.5], [20.6, 0.12], [21.5, 0], [24, 0]];
  var SEASON_TINT = {
    winter: [hex('#cfe3f5'), 0.12], spring: [hex('#f3c6d6'), 0.06],
    summer: [hex('#7ff0e0'), 0.05], autumn: [hex('#e8a65a'), 0.1]
  };

  function frame(list, h) {
    for (var i = 0; i < list.length - 1; i++) {
      if (h >= list[i][0] && h <= list[i + 1][0]) return [i, smooth((h - list[i][0]) / (list[i + 1][0] - list[i][0]))];
    }
    return [list.length - 2, 1];
  }
  function seasonOf(m) {
    if (Q.season) return Q.season;
    return m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
  }
  function holidaysOf(m, d) {
    return {
      halloween: m === 10 && d >= 20,
      spooky: m === 10 && d === 31,
      xmas: m === 12 && d <= 26,
      santa: m === 12 && (d === 24 || d === 25),
      newyear: (m === 12 && d === 31) || (m === 1 && d === 1),
      valentine: m === 2 && d >= 13 && d <= 14
    };
  }
  function phaseName(h) {
    return h < 5 ? 'night' : h < 8 ? 'dawn' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 20.5 ? 'evening' : 'night';
  }

  var env = { hour: 12, light: 1, baseLight: 1, night: false, sleepy: false, season: 'autumn', hol: holidaysOf(1, 5), pal: PAL[5][1], overlay: [255, 255, 255], rain: 0, date: new Date() };
  var rainDim = 0;

  function updateEnv() {
    var d = nowDate();
    var h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    var m = d.getMonth() + 1;
    var prevSeason = env.season;
    env.date = d; env.hour = h; env.month = m; env.day = d.getDate();
    env.season = seasonOf(m);
    env.hol = holidaysOf(m, d.getDate());
    var k = frame(PAL, h), a = PAL[k[0]][1], b = PAL[k[0] + 1][1], tint = SEASON_TINT[env.season] || SEASON_TINT.autumn;
    env.pal = [0, 1, 2].map(function (i) { return mix(mix(a[i], b[i], k[1]), tint[0], tint[1]); });
    var kl = frame(LIGHT, h);
    env.baseLight = lerp(LIGHT[kl[0]][1], LIGHT[kl[0] + 1][1], kl[1]);
    env.light = env.baseLight * (1 - rainDim * 0.3);
    env.night = env.baseLight < 0.25;
    env.sleepy = h >= 22.5 || h < 5.5;
    env.overlay = mix([255, 255, 255], [72, 92, 156], (1 - env.light) * 0.72);
    if (prevSeason !== env.season && W) buildVignette();
  }

  /* ======================================================= canvas setup */

  var canvas = document.getElementById('tank');
  var c = canvas.getContext('2d');
  var W = 0, H = 0, DPR = 1, S = 1, waterTop = 0, sandTop = 0;
  var touchy = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  var dprCap = Q.dpr ? parseFloat(Q.dpr) : (touchy ? 1.5 : 2);
  var fps = Q.fps ? parseFloat(Q.fps) : (touchy ? 30 : 60);
  var T = 0; // seconds of tank time

  function sandY(x) { return sandTop + Math.sin(x / W * 5.2 + 1.3) * H * 0.016 + Math.sin(x / W * 13.7) * H * 0.006; }
  function surfY(x) { return waterTop + Math.sin(x * 0.018 + T * 0.9) * 2.2 * S + Math.sin(x * 0.043 - T * 1.4) * 1.3 * S; }
  function zoneY(zone, u) { return lerp(waterTop + 34 * S, sandTop - 24 * S, lerp(zone[0], zone[1], u)); }

  function ell(x, y, rx, ry, rot) { c.ellipse(x, y, Math.abs(rx) + 0.01, Math.abs(ry) + 0.01, rot || 0, 0, TAU); }
  function rrect(x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function vgrad(h, a, b) { var g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, a); g.addColorStop(1, b); return g; }

  // Soft glow sprites, drawn additively after the night overlay so they shine.
  var GLOW_COLS = ['#7ff6ff', '#ff9be8', '#ffd27a', '#ffffff', '#9dffb0', '#c4a0ff', '#ff9a2e', '#ff6b6b', '#7fb2ff', '#ffe066'];
  var GLOW = { cyan: 0, pink: 1, warm: 2, white: 3, green: 4, violet: 5, orange: 6, red: 7, blue: 8, gold: 9 };
  var glowSprites = GLOW_COLS.map(function (col) {
    var cv = mk(64, 64), g = cv.getContext('2d'), rgb = hex(col);
    var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, css(rgb, 1)); gr.addColorStop(0.25, css(rgb, 0.45)); gr.addColorStop(1, css(rgb, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return cv;
  });
  var glows = []; // flat: x, y, r, alpha, colour index
  function glow(x, y, r, a, col) { if (glows.length < 1500) glows.push(x, y, r, a, col); }

  /* ============================================================== sound */

  var Sound = (function () {
    var ac = null, master, wet, bedFilter, bedGain, panOK = false, ready = false;
    var enabled = store.get('sound', '1') === '1';
    var nextPad = 0, nextPlink = 0, chord = 0, lastBubble = 0;
    var CHORDS = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 64], [45, 52, 57, 61, 64]];
    var SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86];
    function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

    function init() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ac = new AC(); } catch (e) { ac = null; return; }
      panOK = typeof ac.createStereoPanner === 'function';
      var comp = ac.createDynamicsCompressor();
      comp.threshold.value = -20; comp.ratio.value = 3; comp.connect(ac.destination);
      master = ac.createGain(); master.gain.value = 0; master.connect(comp);

      // A soft echo that everything can send into.
      var delay = ac.createDelay(2); delay.delayTime.value = 0.43;
      var fb = ac.createGain(); fb.gain.value = 0.4;
      var damp = ac.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 1700;
      wet = ac.createGain(); wet.gain.value = 0.55;
      wet.connect(delay); delay.connect(damp); damp.connect(fb); fb.connect(delay); damp.connect(master);

      // Water bed: looped brown noise through a slowly breathing low-pass.
      var sr = ac.sampleRate, n = Math.floor(sr * 5), fade = Math.floor(sr * 0.5);
      var raw = new Float32Array(n + fade), last = 0, i;
      for (i = 0; i < n + fade; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; raw[i] = last * 3.2; }
      var buf = ac.createBuffer(1, n, sr), d = buf.getChannelData(0);
      for (i = 0; i < n; i++) d[i] = raw[i];
      for (i = 0; i < fade; i++) { var k = i / fade; d[i] = raw[i] * k + raw[n + i] * (1 - k); } // seamless loop
      var src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      bedFilter = ac.createBiquadFilter(); bedFilter.type = 'lowpass'; bedFilter.frequency.value = 420; bedFilter.Q.value = 0.6;
      bedGain = ac.createGain(); bedGain.gain.value = 0.5;
      var lfo = ac.createOscillator(); lfo.frequency.value = 0.045;
      var lfoG = ac.createGain(); lfoG.gain.value = 160;
      lfo.connect(lfoG); lfoG.connect(bedFilter.frequency);
      src.connect(bedFilter); bedFilter.connect(bedGain); bedGain.connect(master);
      src.start(0); lfo.start(0);
      nextPad = ac.currentTime + 1.5; nextPlink = ac.currentTime + 4;
      ready = true;
    }
    // Very old webkitAudioContext has no .state at all; treat that as running.
    function live() { return ready && enabled && (!ac.state || ac.state === 'running'); }
    function route(g, send, pan) {
      var tgt = g;
      if (panOK && pan) { var p = ac.createStereoPanner(); p.pan.value = clamp(pan, -0.9, 0.9); g.connect(p); tgt = p; }
      tgt.connect(master);
      if (send) { var s = ac.createGain(); s.gain.value = send; tgt.connect(s); s.connect(wet); }
    }
    function voice(type, f0, f1, t0, dur, peak, attack, send, pan) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.7);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); route(g, send, pan);
      o.start(t0); o.stop(t0 + dur + 0.05);
      o.onended = function () { try { g.disconnect(); } catch (e) { /* already gone */ } };
    }
    function plink(note, t0, vel, pan) {
      var f = mtof(note);
      voice('sine', f, 0, t0, 2.2, 0.06 * vel, 0.006, 0.6, pan);
      voice('sine', f * 3.01, 0, t0, 0.45, 0.014 * vel, 0.004, 0.4, pan);
    }
    function pad(night) {
      var t0 = ac.currentTime + 0.05, notes = CHORDS[chord++ % CHORDS.length], shift = night ? -5 : 0;
      var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = night ? 520 : 880; f.Q.value = 0.3;
      var g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.045, t0 + 4);
      g.gain.setValueAtTime(0.045, t0 + 7);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 12.5);
      f.connect(g); route(g, 0.35, 0);
      notes.forEach(function (m, i) {
        [-7, 7].forEach(function (det) {
          var o = ac.createOscillator(), og = ac.createGain();
          o.type = i === 0 ? 'sine' : 'triangle';
          o.frequency.value = mtof(m + shift); o.detune.value = det;
          og.gain.value = i === 0 ? 0.5 : 0.2;
          o.connect(og); og.connect(f);
          o.start(t0); o.stop(t0 + 12.6);
          o.onended = function () { try { og.disconnect(); } catch (e) { /* gone */ } };
        });
      });
      setTimeout(function () { try { g.disconnect(); f.disconnect(); } catch (e) { /* gone */ } }, 14000);
    }

    return {
      start: function () {
        if (!ac) init();
        if (!ac) return;
        if (ac.resume) ac.resume();
        // Old iOS needs a sound started inside the gesture to unlock audio.
        try { var b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); } catch (e) { /* fine */ }
      },
      resume: function () { if (ac && ac.state !== 'running' && ac.resume) ac.resume(); },
      isOn: function () { return enabled; },
      toggle: function () { enabled = !enabled; store.set('sound', enabled ? '1' : '0'); if (enabled) this.start(); return enabled; },
      tick: function () {
        if (!ready) return;
        var now = ac.currentTime;
        var vol = enabled ? (env.night ? 0.42 : 0.7) : 0;
        master.gain.setTargetAtTime(vol, now, enabled ? 1.5 : 0.3);
        bedFilter.frequency.setTargetAtTime((env.night ? 300 : 460) + rainDim * 380, now, 2);
        bedGain.gain.setTargetAtTime(0.5 + rainDim * 0.25, now, 2);
        if (!live()) return;
        if (now > nextPad) { pad(env.night); nextPad = now + rand(9.5, 12.5); }
        if (now > nextPlink) {
          var n = chance(0.25) ? 3 : chance(0.35) ? 2 : 1, idx = (Math.random() * (SCALE.length - 4)) | 0, step = chance(0.5) ? 1 : 2;
          for (var k = 0; k < n; k++) plink(SCALE[idx + k * step] - (env.night ? 12 : 0), now + 0.05 + k * 0.34, rand(0.5, 1), rand(-0.6, 0.6));
          nextPlink = now + (env.night ? rand(7, 15) : rand(3.5, 9));
        }
      },
      bubble: function (pan, size) {
        if (!live()) return;
        var now = ac.currentTime;
        if (now - lastBubble < 0.13) return;
        lastBubble = now;
        var f0 = rand(380, 700) / (size || 1);
        voice('sine', f0, f0 * 2.6, now, 0.11, 0.035, 0.01, 0.2, pan);
      },
      sparkle: function (pan) {
        if (!live()) return;
        var now = ac.currentTime, base = (Math.random() * 3) | 0;
        for (var k = 0; k < 4; k++) plink(SCALE[base + 5 + k], now + k * 0.07, 0.55, pan);
      },
      chime: function (pan) {
        if (!live()) return;
        var now = ac.currentTime;
        plink(81, now, 0.8, pan); plink(86, now + 0.16, 0.7, pan);
      },
      note: function (pan) {
        if (!live()) return;
        plink(pick(SCALE) - 12, ac.currentTime + 0.01, 0.6, pan);
      },
      puff: function (pan) {
        if (!live()) return;
        var now = ac.currentTime;
        voice('sine', 160, 70, now, 0.45, 0.12, 0.02, 0.2, pan);
        voice('triangle', 320, 140, now, 0.3, 0.03, 0.02, 0.2, pan);
      },
      chomp: function (pan) {
        if (!live()) return;
        voice('sine', 900, 260, ac.currentTime, 0.07, 0.035, 0.005, 0, pan);
      },
      click: function (pan) {
        if (!live()) return;
        voice('square', 2400, 1800, ac.currentTime, 0.03, 0.012, 0.002, 0.1, pan);
      },
      drip: function (pan) {
        if (!live()) return;
        var f = rand(1300, 2200);
        voice('sine', f, f * 0.45, ac.currentTime, 0.09, 0.02, 0.004, 0.5, pan);
      },
      bloop: function (pan) {
        if (!live()) return;
        voice('sine', 200, 520, ac.currentTime, 0.35, 0.07, 0.02, 0.5, pan);
      },
      creak: function (pan) {
        if (!live()) return;
        var now = ac.currentTime;
        voice('sawtooth', 85, 130, now, 0.7, 0.012, 0.1, 0.2, pan);
        for (var k = 0; k < 6; k++) voice('sine', rand(300, 600), rand(900, 1400), now + 0.5 + k * rand(0.06, 0.14), 0.1, 0.03, 0.01, 0.3, pan);
      },
      whale: function () {
        if (!live()) return;
        var now = ac.currentTime;
        voice('sine', 190, 290, now, 3.2, 0.05, 1.2, 0.9, -0.3);
        voice('sine', 260, 170, now + 2.6, 3.6, 0.04, 1.2, 0.9, 0.3);
      },
      pop: function (pan) {
        if (!live()) return;
        var now = ac.currentTime;
        voice('sine', 600, 1500, now, 0.12, 0.04, 0.005, 0.5, pan);
        plink(pick([86, 88, 90]), now + 0.05, 0.4, pan);
      }
    };
  })();

  function panOf(x) { return W ? (x / W) * 1.6 - 0.8 : 0; }

  /* ========================================================== particles */

  var bubbles = [], food = [], sparks = [], hearts = [], texts = [], ripples = [], plankton = [], air = [], floaters = [], rings = [];

  function bubble(x, y, r, big) {
    if (bubbles.length > 180) return;
    bubbles.push({ x: x, y: y, r: r * S, ph: rand(0, TAU), w: rand(6, 16) * S, big: !!big });
  }
  function spark(x, y, col, size, vx, vy, life) {
    if (sparks.length > 200) return;
    var l = life || rand(0.6, 1.3);
    sparks.push({ x: x, y: y, vx: vx == null ? rand(-30, 30) * S : vx, vy: vy == null ? rand(-40, 10) * S : vy, life: l, max: l, s: (size || rand(3, 6)) * S, col: col == null ? GLOW.gold : col, g: 0 });
  }
  function sparkBurst(x, y, n, col) { for (var i = 0; i < n; i++) spark(x, y, col == null ? pick([GLOW.gold, GLOW.white, GLOW.pink, GLOW.cyan]) : col); }
  function heart(x, y, size) { if (hearts.length < 16) hearts.push({ x: x, y: y, life: 2.4, max: 2.4, s: (size || 9) * S, ph: rand(0, TAU) }); }
  function say(s, x, y, pill, size) {
    if (texts.length > 12) texts.shift();
    texts.push({ s: s, x: x, y: y, life: pill ? 3.2 : 2.6, max: pill ? 3.2 : 2.6, pill: !!pill, size: size || 15 });
  }
  function ripple(x, y, max, flat) { if (ripples.length < 24) ripples.push({ x: x, y: y, r: 2, max: (max || 40) * S, flat: !!flat, life: 0 }); }

  /* ============================================================ species */

  var NAMES = ['Biscuit', 'Noodle', 'Pip', 'Mochi', 'Bubbles', 'Sunny', 'Waffles', 'Pebble', 'Marbles', 'Juniper', 'Tofu', 'Comet',
    'Clementine', 'Pickle', 'Dumpling', 'Rocket', 'Olive', 'Ziggy', 'Peaches', 'Bean', 'Nori', 'Sprout', 'Miso', 'Captain',
    'Fig', 'Wobble', 'Kiwi', 'Lulu', 'Gus', 'Toast', 'Basil', 'Pudding', 'Moss', 'Gizmo', 'Taco', 'Nugget', 'Ripple', 'Doodle'];
  var nameBag = [];
  function nextName() {
    if (!nameBag.length) { nameBag = NAMES.slice(); for (var i = nameBag.length - 1; i > 0; i--) { var j = (Math.random() * (i + 1)) | 0, t = nameBag[i]; nameBag[i] = nameBag[j]; nameBag[j] = t; } }
    return nameBag.pop();
  }
  var TRAITS = ['chill', 'zoomy', 'curious', 'shy', 'show-off', 'dreamy', 'snacky'];

  var SPECIES = {
    clown: { len: 46, speed: 38, zone: [0.45, 0.95], eye: [0.31, -0.06] },
    tang: { len: 62, speed: 52, zone: [0.15, 0.75], eye: [0.3, -0.05] },
    angel: { len: 48, speed: 26, zone: [0.2, 0.7], eye: [0.27, -0.06] },
    tetra: { len: 15, speed: 50, zone: [0.2, 0.8], eye: [0.31, -0.02] },
    puffer: { len: 48, speed: 20, zone: [0.4, 0.92], eye: [0.18, -0.09] },
    betta: { len: 36, speed: 18, zone: [0.05, 0.4], eye: [0.31, -0.04] },
    goldfish: { len: 46, speed: 28, zone: [0.15, 0.8], eye: [0.27, -0.05] },
    guppy: { len: 22, speed: 42, zone: [0.05, 0.55], eye: [0.31, -0.03] },
    angler: { len: 54, speed: 12, zone: [0.82, 0.98], eye: [0.13, -0.15], nocturnal: true },
    fry: { len: 9, speed: 40, zone: [0.1, 0.8], eye: [0.26, -0.04] }
  };
  var BETTA_COLS = [['#e0234e', '#7a1fa2'], ['#2f6bff', '#a23bf2'], ['#ff5a36', '#ffd23a'], ['#20c4b0', '#2f4fd6'], ['#f4f0ff', '#ff7ab6']];

  function eye(x, y, r, f) {
    var close = f.blinkAmt || 0;
    c.fillStyle = '#fff';
    c.beginPath(); ell(x, y, r, r * (1 - close * 0.92)); c.fill();
    if (close < 0.85) {
      c.fillStyle = '#18202e';
      c.beginPath(); ell(x + r * 0.2, y + r * 0.05, r * 0.6, r * 0.6 * (1 - close)); c.fill();
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(x + r * 0.4, y - r * 0.25 * (1 - close), r * 0.22, 0, TAU); c.fill();
    }
  }
  function bodyPath(L, H) {
    var a = L / 2;
    c.beginPath();
    c.moveTo(a, 0);
    c.bezierCurveTo(a, -H * 0.42, a * 0.3, -H * 0.5, -a * 0.15, -H * 0.48);
    c.bezierCurveTo(-a * 0.6, -H * 0.45, -a * 0.85, -H * 0.2, -a * 0.92, -H * 0.08);
    c.lineTo(-a * 0.92, H * 0.08);
    c.bezierCurveTo(-a * 0.85, H * 0.2, -a * 0.6, H * 0.45, -a * 0.15, H * 0.48);
    c.bezierCurveTo(a * 0.3, H * 0.5, a, H * 0.42, a, 0);
    c.closePath();
  }
  function tail(x, len, h, ang, type, col) {
    c.save(); c.translate(x, 0); c.rotate(ang); c.fillStyle = col; c.beginPath();
    if (type === 'fork') {
      c.moveTo(len * 0.1, 0);
      c.quadraticCurveTo(-len * 0.4, -h * 0.15, -len, -h * 0.55);
      c.quadraticCurveTo(-len * 0.55, 0, -len, h * 0.55);
      c.quadraticCurveTo(-len * 0.4, h * 0.15, len * 0.1, 0);
    } else {
      c.moveTo(len * 0.1, -h * 0.12);
      c.bezierCurveTo(-len * 0.5, -h * 0.65, -len * 1.1, -h * 0.45, -len, 0);
      c.bezierCurveTo(-len * 1.1, h * 0.45, -len * 0.5, h * 0.65, len * 0.1, h * 0.12);
    }
    c.closePath(); c.fill(); c.restore();
  }
  function fin(x, y, len, w, ang, col) {
    c.save(); c.translate(x, y); c.rotate(ang); c.fillStyle = col;
    c.beginPath(); ell(-len * 0.5, 0, len * 0.5, w); c.fill(); c.restore();
  }
  function eyeOf(f, r) { var e = f.sp.eye; eye(f.len * e[0], f.len * e[1], f.len * r, f); }

  var DRAW = {
    clown: function (f) {
      var L = f.len, H = L * 0.58, a = L / 2;
      c.fillStyle = '#f26a12';
      c.beginPath(); c.moveTo(a * 0.45, -H * 0.4); c.bezierCurveTo(a * 0.2, -H * 0.88, -a * 0.35, -H * 0.82, -a * 0.62, -H * 0.3); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(a * 0.1, H * 0.4); c.quadraticCurveTo(-a * 0.3, H * 0.8, -a * 0.62, H * 0.28); c.closePath(); c.fill();
      tail(-a * 0.85, L * 0.34, H * 0.95, f.wag * 0.35, 'round', '#f26a12');
      bodyPath(L, H); c.fillStyle = f._g || (f._g = vgrad(H, '#ffa04a', '#e8560a')); c.fill();
      c.save(); c.clip();
      var bands = [[a * 0.52, 0.1], [-a * 0.02, 0.13], [-a * 0.66, 0.09]];
      for (var i = 0; i < 3; i++) {
        c.fillStyle = '#20140c'; c.beginPath(); ell(bands[i][0], 0, L * (bands[i][1] * 0.5 + 0.022), H * 0.64); c.fill();
        c.fillStyle = '#fffaf2'; c.beginPath(); ell(bands[i][0], 0, L * bands[i][1] * 0.5, H * 0.64); c.fill();
      }
      c.restore();
      fin(a * 0.15, H * 0.14, L * 0.22, L * 0.07, 0.5 + Math.sin(f.phase * 1.6) * 0.35, '#ff8a30');
      eyeOf(f, 0.085);
    },
    tang: function (f) {
      var L = f.len, H = L * 0.6, a = L / 2;
      c.fillStyle = '#1d3c9e';
      c.beginPath(); c.moveTo(a * 0.5, -H * 0.38); c.quadraticCurveTo(0, -H * 0.74, -a * 0.78, -H * 0.26); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(a * 0.1, H * 0.4); c.quadraticCurveTo(-a * 0.3, H * 0.72, -a * 0.78, H * 0.24); c.closePath(); c.fill();
      tail(-a * 0.86, L * 0.3, H * 0.9, f.wag * 0.3, 'fork', '#ffd43a');
      bodyPath(L, H); c.fillStyle = f._g || (f._g = vgrad(H, '#5a8fff', '#1c3fb0')); c.fill();
      c.save(); c.clip();
      c.strokeStyle = '#0d1330'; c.lineCap = 'round';
      c.lineWidth = H * 0.17; c.beginPath(); c.moveTo(a * 0.55, -H * 0.2); c.quadraticCurveTo(-a * 0.1, -H * 0.5, -a * 0.82, -H * 0.02); c.stroke();
      c.lineWidth = H * 0.11; c.beginPath(); c.moveTo(-a * 0.15, -H * 0.3); c.quadraticCurveTo(-a * 0.05, H * 0.06, -a * 0.58, H * 0.18); c.stroke();
      c.fillStyle = '#ffd43a'; c.beginPath(); ell(-a * 0.95, 0, L * 0.06, H * 0.2); c.fill();
      c.restore();
      fin(a * 0.2, H * 0.12, L * 0.2, L * 0.06, 0.5 + Math.sin(f.phase * 1.4) * 0.35, '#ffd43a');
      eyeOf(f, 0.075);
    },
    angel: function (f) {
      var L = f.len, H = L * 1.05, a = L / 2, sw = Math.sin(f.phase * 0.5) * H * 0.06, finc = 'rgba(240,225,180,0.82)';
      c.fillStyle = finc;
      c.beginPath(); c.moveTo(a * 0.2, -H * 0.38); c.quadraticCurveTo(-a * 0.4, -H * 0.95, -a * 1.25, -H * 0.95 + sw); c.quadraticCurveTo(-a * 0.75, -H * 0.45, -a * 0.55, -H * 0.12); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(a * 0.2, H * 0.38); c.quadraticCurveTo(-a * 0.4, H * 0.95, -a * 1.25, H * 0.95 - sw); c.quadraticCurveTo(-a * 0.75, H * 0.45, -a * 0.55, H * 0.12); c.closePath(); c.fill();
      tail(-a * 0.62, L * 0.32, H * 0.42, f.wag * 0.3, 'round', finc);
      c.beginPath(); c.moveTo(a, 0);
      c.quadraticCurveTo(a * 0.55, -H * 0.5, -a * 0.05, -H * 0.42); c.quadraticCurveTo(-a * 0.55, -H * 0.3, -a * 0.68, 0);
      c.quadraticCurveTo(-a * 0.55, H * 0.3, -a * 0.05, H * 0.42); c.quadraticCurveTo(a * 0.55, H * 0.5, a, 0); c.closePath();
      c.fillStyle = f._g || (f._g = vgrad(H, '#fff6dc', '#dcc285')); c.fill();
      c.save(); c.clip();
      c.fillStyle = 'rgba(40,38,52,0.72)';
      c.beginPath(); ell(a * 0.55, 0, L * 0.035, H * 0.6); c.fill();
      c.beginPath(); ell(a * 0.02, 0, L * 0.07, H * 0.6); c.fill();
      c.beginPath(); ell(-a * 0.46, 0, L * 0.05, H * 0.6); c.fill();
      c.restore();
      c.strokeStyle = finc; c.lineWidth = L * 0.018;
      c.beginPath(); c.moveTo(a * 0.2, H * 0.3); c.quadraticCurveTo(a * 0.05, H * 0.7, -a * 0.2, H * 1.05 + sw); c.stroke();
      eyeOf(f, 0.08);
    },
    tetra: function (f) {
      var L = f.len, H = L * 0.36, a = L / 2;
      tail(-a * 0.85, L * 0.28, H * 0.9, f.wag * 0.4, 'fork', 'rgba(220,230,240,0.6)');
      bodyPath(L, H); c.fillStyle = 'rgba(205,220,232,0.92)'; c.fill();
      c.save(); c.clip(); c.fillStyle = '#ff3348'; c.fillRect(-a, H * 0.02, a * 1.05, H); c.restore();
      c.strokeStyle = '#38e8ff'; c.lineWidth = H * 0.22; c.lineCap = 'round';
      c.beginPath(); c.moveTo(a * 0.55, -H * 0.08); c.lineTo(-a * 0.75, -H * 0.04); c.stroke();
      eyeOf(f, 0.09);
    },
    puffer: function (f) {
      var L = f.len, p = f.puff, R = L * 0.36 * (1 + p * 0.6), i;
      tail(-R * 0.95, L * 0.22, L * 0.3, f.wag * 0.4, 'round', '#d8b24a');
      if (p > 0.05) {
        c.fillStyle = '#b8933a';
        c.beginPath();
        for (i = 0; i < 18; i++) {
          var an = i / 18 * TAU, tip = R * (1 + 0.24 * p);
          c.moveTo(Math.cos(an - 0.09) * R * 0.92, Math.sin(an - 0.09) * R * 0.92);
          c.lineTo(Math.cos(an) * tip, Math.sin(an) * tip);
          c.lineTo(Math.cos(an + 0.09) * R * 0.92, Math.sin(an + 0.09) * R * 0.92);
        }
        c.fill();
      }
      c.fillStyle = vgrad(R * 2, '#f6df86', '#c99d3c');
      c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
      c.save(); c.clip();
      c.fillStyle = 'rgba(255,250,225,0.88)'; c.beginPath(); ell(R * 0.05, R * 0.55, R * 0.8, R * 0.45); c.fill();
      c.fillStyle = 'rgba(110,80,30,0.5)';
      c.beginPath();
      for (i = 0; i < f.spots.length; i++) { var sp = f.spots[i]; c.moveTo(sp[0] * R + sp[2] * R, sp[1] * R); c.arc(sp[0] * R, sp[1] * R, sp[2] * R, 0, TAU); }
      c.fill();
      c.restore();
      fin(-R * 0.05, R * 0.1, L * 0.18, L * 0.06, 0.4 + Math.sin(f.phase * 3) * 0.5, 'rgba(230,200,110,0.9)');
      eyeOf(f, 0.11);
      if (p > 0.3) { c.strokeStyle = '#7a5520'; c.lineWidth = L * 0.025; c.beginPath(); c.arc(R * 0.92, R * 0.12, L * 0.035, 0, TAU); c.stroke(); }
    },
    betta: function (f) {
      var L = f.len, H = L * 0.36, a = L / 2, ph = f.phase * 0.45, T2 = L * 0.95;
      var s1 = Math.sin(ph) * H * 0.5, s2 = Math.sin(ph + 1.3) * H * 0.5;
      if (!f._tg) { f._tg = c.createLinearGradient(-a, 0, -a - T2, 0); f._tg.addColorStop(0, f.col[0]); f._tg.addColorStop(1, f.col[1]); }
      var ga = c.globalAlpha;
      c.globalAlpha = ga * 0.86; c.fillStyle = f._tg;
      c.beginPath(); c.moveTo(-a * 0.6, -H * 0.3);
      c.bezierCurveTo(-a - T2 * 0.3, -H * 1.6 + s1, -a - T2, -H * 1.4 + s1, -a - T2 * 0.95, s2 * 0.5);
      c.bezierCurveTo(-a - T2, H * 1.4 + s2, -a - T2 * 0.3, H * 1.6 + s2, -a * 0.6, H * 0.3); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(a * 0.1, -H * 0.42); c.bezierCurveTo(-a * 0.3, -H * 1.6 + s1 * 0.5, -a * 0.9, -H * 1.4 + s1, -a * 0.85, -H * 0.3); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(a * 0.3, H * 0.4); c.bezierCurveTo(0, H * 1.7 + s2 * 0.5, -a * 0.9, H * 1.5 + s2, -a * 0.8, H * 0.3); c.closePath(); c.fill();
      c.globalAlpha = ga;
      bodyPath(L, H); c.fillStyle = f._g || (f._g = vgrad(H, f.col[0], f.col[1])); c.fill();
      fin(a * 0.2, H * 0.15, L * 0.18, L * 0.05, 0.6 + Math.sin(f.phase * 1.5) * 0.4, f.col[1]);
      eyeOf(f, 0.07);
    },
    goldfish: function (f) {
      var L = f.len, H = L * 0.66, a = L / 2, ph = f.phase * 0.6;
      var s1 = Math.sin(ph) * H * 0.35, s2 = Math.sin(ph + 0.9) * H * 0.35, finc = 'rgba(255,160,60,0.6)';
      c.fillStyle = finc;
      c.beginPath(); c.moveTo(-a * 0.8, -H * 0.08); c.bezierCurveTo(-a * 1.3, -H * 0.9 + s1, -a * 2.0, -H * 0.7 + s1, -a * 1.85, -H * 0.05 + s1 * 0.4); c.quadraticCurveTo(-a * 1.3, -H * 0.05, -a * 0.8, 0); c.fill();
      c.beginPath(); c.moveTo(-a * 0.8, H * 0.08); c.bezierCurveTo(-a * 1.3, H * 0.9 + s2, -a * 2.0, H * 0.7 + s2, -a * 1.85, H * 0.05 + s2 * 0.4); c.quadraticCurveTo(-a * 1.3, H * 0.05, -a * 0.8, 0); c.fill();
      c.beginPath(); c.moveTo(a * 0.2, -H * 0.42); c.bezierCurveTo(0, -H * 1.0, -a * 0.6, -H * 0.9 + s1 * 0.3, -a * 0.7, -H * 0.3); c.fill();
      bodyPath(L, H); c.fillStyle = f._g || (f._g = vgrad(H, '#ffc34d', '#ee6210')); c.fill();
      if (f.patch) {
        c.save(); c.clip(); c.fillStyle = 'rgba(255,248,236,0.9)';
        c.beginPath(); ell(f.patch[0] * a, f.patch[1] * H, L * 0.2, H * 0.3, 0.5); c.fill(); c.restore();
      }
      fin(a * 0.15, H * 0.16, L * 0.2, L * 0.07, 0.5 + Math.sin(f.phase * 1.3) * 0.4, finc);
      eyeOf(f, 0.09);
    },
    guppy: function (f) {
      var L = f.len, H = L * 0.32, a = L / 2;
      c.save(); c.translate(-a * 0.8, 0); c.rotate(f.wag * 0.25);
      c.fillStyle = f.col;
      c.beginPath(); c.moveTo(0, -H * 0.2); c.lineTo(-L * 0.75, -H * 1.35); c.quadraticCurveTo(-L * 0.98, 0, -L * 0.75, H * 1.35); c.lineTo(0, H * 0.2); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.4)';
      c.beginPath(); c.arc(-L * 0.5, -H * 0.4, L * 0.05, 0, TAU); c.arc(-L * 0.62, H * 0.35, L * 0.04, 0, TAU); c.fill();
      c.restore();
      c.fillStyle = f.col; c.beginPath(); c.moveTo(-a * 0.1, -H * 0.4); c.quadraticCurveTo(-a * 0.5, -H * 1.3, -a * 0.75, -H * 0.3); c.fill();
      bodyPath(L, H); c.fillStyle = f._g || (f._g = vgrad(H, '#d6dac2', '#8d9480')); c.fill();
      eyeOf(f, 0.1);
    },
    fry: function (f) {
      var L = f.len, H = L * 0.4, a = L / 2;
      tail(-a * 0.8, L * 0.3, H, f.wag * 0.5, 'round', 'rgba(255,220,180,0.5)');
      bodyPath(L, H); c.fillStyle = 'rgba(255,214,170,0.7)'; c.fill();
      eyeOf(f, 0.14);
    },
    angler: function (f) {
      var L = f.len, R = L * 0.42, bob = Math.sin(T * 1.7) * R * 0.08, i;
      tail(-R * 0.9, L * 0.25, L * 0.35, f.wag * 0.3, 'round', '#2a2433');
      c.fillStyle = f._g || (f._g = vgrad(R * 1.7, '#4a3d58', '#251d2e'));
      c.beginPath(); ell(0, 0, R, R * 0.85); c.fill();
      c.fillStyle = '#17111d';
      c.beginPath(); c.moveTo(R * 0.98, -R * 0.08); c.quadraticCurveTo(R * 0.55, R * 0.6, R * 0.1, R * 0.38); c.lineTo(R * 1.08, R * 0.26); c.closePath(); c.fill();
      c.fillStyle = '#f2efe6';
      c.beginPath();
      for (i = 0; i < 5; i++) { var tx = R * (0.35 + i * 0.15); c.moveTo(tx, R * (0.3 - i * 0.02)); c.lineTo(tx + R * 0.04, R * (0.12 - i * 0.02)); c.lineTo(tx + R * 0.08, R * (0.3 - i * 0.02)); }
      c.fill();
      c.strokeStyle = '#4a3d58'; c.lineWidth = L * 0.025; c.lineCap = 'round';
      c.beginPath(); c.moveTo(R * 0.2, -R * 0.78); c.quadraticCurveTo(R * 0.9, -R * 1.8, R * 1.5, -R * 1.05 + bob); c.stroke();
      c.fillStyle = '#eafff6'; c.beginPath(); c.arc(R * 1.5, -R * 1.05 + bob, L * 0.055, 0, TAU); c.fill();
      fin(-R * 0.1, R * 0.2, L * 0.2, L * 0.06, 0.6 + Math.sin(f.phase) * 0.3, '#3a3046');
      eyeOf(f, 0.06);
      var w = f.toWorld(R * 1.5, -R * 1.05 + bob);
      var s = f.scale();
      glow(w[0], w[1], L * s * 0.9, 0.9 * f.alpha * (0.85 + Math.sin(T * 3) * 0.15), GLOW.cyan);
      glow(w[0], w[1], L * s * 0.3, f.alpha, GLOW.white);
    }
  };

  function drawHat(f) {
    var L = f.len, e = f.sp.eye, x = L * (e[0] - 0.06), y = L * (e[1] - (f.kind === 'puffer' ? 0.16 + f.puff * 0.1 : f.kind === 'angel' ? 0.3 : 0.15));
    c.save(); c.translate(x, y); c.rotate(-0.3);
    var hw = L * 0.13, hh = L * 0.3;
    if (f.hat === 'santa') {
      c.fillStyle = '#d7263d';
      c.beginPath(); c.moveTo(-hw, 0); c.quadraticCurveTo(-hw * 0.2, -hh * 0.7, -hw * 1.5, -hh * 0.9); c.lineTo(hw, 0); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); ell(0, 0, hw * 1.15, hh * 0.13); c.fill();
      c.beginPath(); c.arc(-hw * 1.5, -hh * 0.9, hw * 0.32, 0, TAU); c.fill();
    } else {
      c.fillStyle = '#251a33';
      c.beginPath(); ell(0, 0, hw * 1.6, hh * 0.1); c.fill();
      c.beginPath(); c.moveTo(-hw * 0.8, 0); c.quadraticCurveTo(-hw * 0.3, -hh * 0.7, -hw * 0.9, -hh * 1.1); c.lineTo(hw * 0.8, 0); c.closePath(); c.fill();
      c.fillStyle = '#9b5de5'; c.fillRect(-hw * 0.78, -hh * 0.2, hw * 1.56, hh * 0.12);
    }
    c.restore();
  }

  /* =============================================================== fish */

  function Fish(kind) {
    var sp = SPECIES[kind];
    this.kind = kind; this.sp = sp;
    this.len = sp.len * rand(0.88, 1.12);
    this.z = rand(0.55, 1);
    this.x = rand(0.1, 0.9) * W; this.y = zoneY(sp.zone, Math.random());
    this.vx = 0; this.vy = 0;
    this.face = chance(0.5) ? 1 : -1; this.faceT = this.face;
    this.phase = rand(0, TAU); this.bob = rand(0, TAU); this.wag = 0; this.rot = 0;
    this.tx = this.x; this.ty = this.y; this.retarget = rand(0, 3);
    this.mood = 'chill'; this.moodT = 0; this.spin = -1; this.spinDur = 1.2;
    this.blinkT = rand(2, 7); this.blinking = 0; this.blinkAmt = 0;
    this.happy = 0; this.puff = 0; this.puffT = 0;
    this.trait = pick(TRAITS); this.name = nextName();
    this.speedMul = { zoomy: 1.35, shy: 0.85, dreamy: 0.75 }[this.trait] || 1;
    this.wakesForFood = this.trait === 'snacky' || chance(0.4);
    this.alpha = sp.nocturnal ? 0 : 1; this.hat = null;
    this.trailT = 0; this.zzT = rand(3, 8); this.life = Infinity;
    this.school = null; this.follow = null;
    if (kind === 'puffer') { this.spots = []; for (var i = 0; i < 9; i++) { var an = rand(-Math.PI, 0.2), rr = rand(0.2, 0.8); this.spots.push([Math.cos(an) * rr, Math.sin(an) * rr, rand(0.05, 0.1)]); } }
    if (kind === 'betta') this.col = pick(BETTA_COLS);
    if (kind === 'guppy') { var hue = pick([10, 30, 190, 280, 320, 50, 160]); this.col = 'hsla(' + hue + ',90%,62%,0.85)'; }
    if (kind === 'goldfish' && chance(0.5)) this.patch = [rand(-0.3, 0.4), rand(-0.3, 0.1)];
  }
  Fish.prototype.scale = function () { return S * (0.55 + 0.45 * this.z); };
  Fish.prototype.drawRot = function () {
    var r = this.rot;
    if (this.spin >= 0) r -= smooth(this.spin) * TAU * (this.face >= 0 ? 1 : -1);
    return r;
  };
  Fish.prototype.toWorld = function (lx, ly) {
    var s = this.scale(), a = this.drawRot(), co = Math.cos(a), si = Math.sin(a), px = lx * this.face * s, py = ly * s;
    return [this.x + px * co - py * si, this.y + px * si + py * co];
  };
  Fish.prototype.radius = function () { return this.len * this.scale() * (this.kind === 'puffer' ? 0.5 + this.puff * 0.25 : 0.55) + 10; };
  Fish.prototype.excite = function (d) { if (this.alpha < 0.5) return; this.mood = 'excited'; this.moodT = d || 3; this.retarget = 0; this.pause = 0; };
  Fish.prototype.loop = function () { if (this.spin < 0) { this.spin = 0; this.spinDur = rand(1, 1.4); } };
  Fish.prototype.curious = function (px, py) {
    if (this.alpha < 0.5) return;
    this.mood = 'curious'; this.moodT = rand(3, 5);
    this.tx = px + rand(-70, 70) * S; this.ty = py + rand(-45, 45) * S; this.retarget = 99;
  };
  Fish.prototype.inflate = function () {
    if (this.puffT > 0) return;
    this.puffT = 3.2; Sound.puff(panOf(this.x));
    var r = this.len * this.scale() * 0.7;
    for (var i = 0; i < 6; i++) { var an = i / 6 * TAU + 0.3; spark(this.x + Math.cos(an) * r, this.y + Math.sin(an) * r, GLOW.white, 2.5, Math.cos(an) * 30 * S, Math.sin(an) * 30 * S, 0.6); }
  };
  Fish.prototype.tap = function () {
    if (this.kind === 'puffer') { this.inflate(); say(this.name + ' · ' + this.trait, this.x, this.y - this.radius() - 14, true); return; }
    this.excite(3); this.loop(); this.happy = 1;
    heart(this.x, this.y - this.radius());
    say(this.name + ' · ' + this.trait, this.x, this.y - this.radius() - 16, true);
    Sound.sparkle(panOf(this.x));
  };
  Fish.prototype.update = function (dt) {
    var sp = this.sp, s = this.scale(), i;
    if (sp.nocturnal) {
      this.alpha += ((env.night ? 1 : 0) - this.alpha) * Math.min(1, dt * 0.25);
      if (this.alpha < 0.01) return;
    }
    if (this.life !== Infinity) { this.life -= dt; if (this.life < 3) this.alpha = Math.max(0, this.life / 3); }
    var sleepy = env.sleepy && !sp.nocturnal && !this.follow;
    if (this.moodT > 0) { this.moodT -= dt; if (this.moodT <= 0) { this.mood = 'chill'; this.retarget = 0; } }
    var mood = this.mood;
    var hungry = food.length > 0 && !sp.nocturnal && (!sleepy || this.wakesForFood);

    var spd = sp.speed * this.speedMul * S;
    if (mood === 'excited') spd *= 2.6; else if (hungry) spd *= 1.8; else if (mood === 'curious') spd *= 1.4; else if (sleepy) spd *= 0.35;
    if (this.puff > 0.3) spd *= 0.15;

    this.retarget -= dt;
    var dx = this.tx - this.x, dy = this.ty - this.y;
    if (hungry) {
      var best = null, bd = 1e9;
      for (i = 0; i < food.length; i++) { var fd = food[i], ddx = fd.x - this.x, ddy = fd.y - this.y, dd = ddx * ddx + ddy * ddy; if (dd < bd) { bd = dd; best = fd; } }
      if (best) {
        this.tx = best.x; this.ty = best.y;
        if (Math.sqrt(bd) < Math.max(8, this.len * s * 0.4)) eatFood(this, best);
      }
    } else if (this.school && mood !== 'excited') {
      var sc = this.school;
      this.tx = sc.x + this.off[0] * 70 * S + Math.sin(T * 0.7 + this.bob) * 12 * S;
      this.ty = sc.y + this.off[1] * 42 * S + Math.cos(T * 0.6 + this.bob) * 8 * S;
      spd = (sc.dash > 0 ? 190 : sleepy ? 22 : 62) * S;
    } else if (this.follow && mood !== 'excited') {
      var p = this.follow;
      this.tx = p.x - p.face * p.len * p.scale() * (0.9 + this.off[0] * 0.4); this.ty = p.y + this.off[1] * 20 * S;
      spd = 70 * S;
    } else if (this.retarget <= 0 || (mood !== 'curious' && dx * dx + dy * dy < 400 * S * S && !this.pause)) {
      var zone = sleepy ? [Math.max(0.62, sp.zone[0]), 0.98] : sp.zone;
      var m = 40 * S + this.len * s;
      this.pause = 0;
      if (mood === 'excited') {
        this.retarget = rand(0.5, 1.3);
        this.tx = clamp(this.x + rand(-280, 280) * S, m, W - m); this.ty = clamp(this.y + rand(-160, 160) * S, waterTop + 30 * S, sandTop - 30 * S);
      } else if (chance(this.trait === 'dreamy' ? 0.45 : sleepy ? 0.6 : 0.25)) {
        this.pause = rand(2, 6) * (sleepy ? 2 : 1); this.retarget = this.pause; this.tx = this.x; this.ty = this.y;
      } else {
        this.retarget = rand(5, 13) * (sleepy ? 1.8 : 1);
        this.tx = rand(m, W - m); this.ty = zoneY(zone, Math.random());
      }
    }
    if (this.trait === 'zoomy' && !sleepy && mood === 'chill' && chance(dt * 0.015)) this.excite(2.2);
    if (this.trait === 'show-off' && !sleepy && mood === 'chill' && chance(dt * 0.008)) { this.excite(2); this.loop(); }

    dx = this.tx - this.x; dy = this.ty - this.y;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    var want = spd * Math.min(1, d / (60 * S));
    var acc = mood === 'excited' || hungry || this.school ? 3.2 : 1.1;
    this.vx += (dx / d * want - this.vx) * Math.min(1, dt * acc);
    this.vy += (dy / d * want * 0.7 - this.vy) * Math.min(1, dt * acc);
    this.x += this.vx * dt;
    this.y += this.vy * dt + Math.sin(T * 1.3 + this.bob) * 4 * S * dt;
    var mx = 10 * S;
    if (this.x < mx) { this.x = mx; this.vx = Math.abs(this.vx) * 0.5; }
    if (this.x > W - mx) { this.x = W - mx; this.vx = -Math.abs(this.vx) * 0.5; }
    var top = waterTop + 16 * S, bot = sandY(this.x) - 12 * S - this.len * s * 0.2;
    if (this.y < top) { this.y = top; this.vy = Math.abs(this.vy) * 0.3; }
    if (this.y > bot) { this.y = bot; this.vy = -Math.abs(this.vy) * 0.3; }

    if (Math.abs(this.vx) > 4 * S) this.faceT = this.vx > 0 ? 1 : -1;
    this.face += (this.faceT - this.face) * Math.min(1, dt * 5);
    var effort = Math.min(1.6, Math.sqrt(this.vx * this.vx + this.vy * this.vy) / (sp.speed * S));
    this.phase += dt * (3 + effort * 9) * (sleepy ? 0.6 : 1);
    this.wag = Math.sin(this.phase) * (0.35 + effort * 0.5);
    var tilt = clamp(Math.atan2(this.vy, Math.abs(this.vx) + 8 * S), -0.45, 0.45);
    this.rot += (tilt * (this.face >= 0 ? 1 : -1) - this.rot) * Math.min(1, dt * 3);
    if (this.spin >= 0) {
      this.spin += dt / this.spinDur;
      if (chance(dt * 25)) spark(this.x, this.y, pick([GLOW.gold, GLOW.white, GLOW.pink]), 4);
      if (this.spin >= 1) this.spin = -1;
    }

    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinking = 0.18; this.blinkT = rand(3, 9); }
    var b = 0;
    if (this.blinking > 0) { this.blinking -= dt; b = Math.sin((1 - this.blinking / 0.18) * Math.PI); }
    this.blinkAmt = Math.max(b, sleepy ? 0.62 : 0);
    this.happy = Math.max(0, this.happy - dt * 0.25);

    if (this.kind === 'puffer') {
      var tgt = this.puffT > 0 ? 1 : 0;
      if (this.puffT > 0) { this.puffT -= dt; if (this.puffT <= 0) for (i = 0; i < 6; i++) bubble(this.x + rand(-8, 8) * S, this.y, rand(1.5, 3)); }
      this.puff += (tgt - this.puff) * Math.min(1, dt * (tgt ? 6 : 1.2));
    }
    if (mood === 'excited') {
      this.trailT -= dt;
      if (this.trailT <= 0) { var tw = this.toWorld(-this.len * 0.5, 0); spark(tw[0], tw[1], pick([GLOW.gold, GLOW.cyan, GLOW.white]), 3, 0, 0, 0.7); this.trailT = 0.09; }
    }
    if (sleepy && this.pause > 0) {
      this.zzT -= dt;
      if (this.zzT <= 0) { var nw = this.toWorld(this.len * 0.5, -this.len * 0.2); say('z', nw[0], nw[1], false, 11 + this.len * 0.12); this.zzT = rand(5, 11); }
    }
    if (!sleepy && chance(dt * 0.04)) {
      var mw = this.toWorld(this.len * 0.5, 0); bubble(mw[0], mw[1], rand(1.2, 2.4));
      if (chance(0.3)) Sound.bubble(panOf(this.x), 1.3);
    }
  };
  Fish.prototype.draw = function () {
    if (this.alpha < 0.01) return;
    var s = this.scale(), fx = this.face;
    if (Math.abs(fx) < 0.08) fx = fx < 0 ? -0.08 : 0.08;
    c.save();
    c.translate(this.x, this.y); c.rotate(this.drawRot()); c.scale(fx * s, s);
    c.globalAlpha = this.alpha * (0.62 + 0.38 * this.z);
    DRAW[this.kind](this);
    if (this.happy > 0.05) {
      var e = this.sp.eye;
      c.fillStyle = 'rgba(255,120,150,' + (this.happy * 0.55).toFixed(3) + ')';
      c.beginPath(); ell(this.len * (e[0] - 0.04), this.len * (e[1] + 0.1), this.len * 0.06, this.len * 0.035); c.fill();
    }
    if (this.hat) drawHat(this);
    c.restore();
    if (this.kind === 'tetra' && env.light < 0.5) {
      var w = this.toWorld(0, -this.len * 0.02);
      glow(w[0], w[1], this.len * s * 1.3, (0.5 - env.light) * 0.9, GLOW.cyan);
    }
  };

  function eatFood(f, fd) {
    var i = food.indexOf(fd);
    if (i < 0) return;
    removeAt(food, i);
    f.happy = Math.max(f.happy, 0.6);
    if (chance(0.5)) Sound.chomp(panOf(f.x));
    bubble(fd.x, fd.y, 1.2);
  }

  /* ============================================================= school */

  function School(n) {
    this.x = W * rand(0.3, 0.7); this.y = zoneY([0.3, 0.7], 0.5);
    this.vx = 0; this.vy = 0; this.tx = this.x; this.ty = this.y; this.retarget = 0; this.dash = 0;
    this.z = rand(0.62, 0.85); this.members = [];
    for (var i = 0; i < n; i++) {
      var m = new Fish('tetra');
      m.z = clamp(this.z + rand(-0.06, 0.06), 0.5, 1); m.off = [rand(-1, 1), rand(-0.6, 0.6)]; m.school = this;
      m.x = this.x + m.off[0] * 70 * S; m.y = this.y + m.off[1] * 40 * S;
      this.members.push(m);
    }
  }
  School.prototype.update = function (dt) {
    this.retarget -= dt;
    if (this.dash > 0) this.dash -= dt;
    var sleepy = env.sleepy;
    if (this.retarget <= 0) {
      this.retarget = this.dash > 0 ? rand(1.2, 2) : rand(6, 14);
      this.tx = this.dash > 0 ? (this.x < W / 2 ? W * 0.88 : W * 0.12) : rand(0.15, 0.85) * W;
      this.ty = zoneY(sleepy ? [0.6, 0.9] : [0.15, 0.8], Math.random());
    }
    var dx = this.tx - this.x, dy = this.ty - this.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    var spd = (this.dash > 0 ? 170 : sleepy ? 14 : 40) * S * Math.min(1, d / (80 * S));
    this.vx += (dx / d * spd - this.vx) * Math.min(1, dt * 1.2);
    this.vy += (dy / d * spd * 0.6 - this.vy) * Math.min(1, dt * 1.2);
    this.x += this.vx * dt; this.y += this.vy * dt;
  };

  /* ============================================================== jelly */

  var JELLY_COLS = [hex('#ffaadc'), hex('#c2a6ff'), hex('#9ee6ff')];
  function Jelly() {
    this.x = rand(0.12, 0.88) * W; this.y = rand(waterTop + 80 * S, sandTop - 160 * S);
    this.z = rand(0.5, 0.92); this.size = rand(22, 34); this.ph = rand(0, TAU); this.period = rand(2.6, 4);
    this.vx = rand(-6, 6) * S; this.vy = 0; this.sq = 0; this.flash = 0; this.base = pick(JELLY_COLS); this.name = nextName();
  }
  Jelly.prototype.scale = function () { return S * (0.55 + 0.45 * this.z); };
  Jelly.prototype.radius = function () { return this.size * this.scale() * 1.3; };
  Jelly.prototype.update = function (dt) {
    this.ph += dt / this.period * TAU * (this.flash > 0.3 ? 1.8 : 1);
    var p = (this.ph % TAU) / TAU, pulse = p < 0.3 ? Math.sin(p / 0.3 * Math.PI) : 0;
    this.sq = pulse;
    this.vy += (-pulse * 70 * S + 7 * S) * dt;
    this.vy *= 1 - Math.min(1, 1.2 * dt);
    this.vx += (Math.sin(T * 0.05 + this.ph * 0.1) * 9 * S - this.vx) * Math.min(1, dt * 0.3);
    this.x += this.vx * dt; this.y += this.vy * dt;
    var r = this.radius();
    if (this.y < waterTop + r * 1.4) this.vy += 30 * S * dt;
    if (this.y > sandTop - r * 3) this.vy -= 40 * S * dt;
    if (this.x < r) this.vx += 10 * S * dt;
    if (this.x > W - r) this.vx -= 10 * S * dt;
    this.flash = Math.max(0, this.flash - dt * 0.5);
    this.col = env.hol.spooky ? hex('#d8ffe6') : this.base;
  };
  Jelly.prototype.tap = function () { this.flash = 1; this.vy -= 50 * S; Sound.chime(panOf(this.x)); say(this.name + ' · drifty', this.x, this.y - this.radius() - 12, true); };
  Jelly.prototype.draw = function () {
    var s = this.scale(), r = this.size * s, sq = this.sq, col = this.col, i, k;
    var bw = r * (1 - sq * 0.16), bh = r * 0.78 * (1 + sq * 0.1);
    c.save(); c.translate(this.x, this.y); c.rotate(this.vx * 0.004 / S);
    c.globalAlpha = 0.6 + 0.3 * this.z;
    c.strokeStyle = css(col, 0.45); c.lineWidth = Math.max(1, r * 0.035); c.lineCap = 'round';
    c.beginPath();
    for (i = 0; i < 6; i++) {
      var x0 = (i / 5 - 0.5) * bw * 1.5;
      c.moveTo(x0, 0);
      for (k = 1; k <= 6; k++) c.lineTo(x0 + Math.sin(T * 2.2 + i + k * 0.7 + this.ph * 0.3) * r * 0.1 * k / 3, k * r * 0.38 * (1 - sq * 0.15));
    }
    c.stroke();
    c.strokeStyle = css(col, 0.55); c.lineWidth = r * 0.1;
    c.beginPath();
    for (i = -1; i <= 1; i += 2) {
      c.moveTo(i * r * 0.15, 0);
      for (k = 1; k <= 5; k++) c.lineTo(i * r * 0.15 + Math.sin(T * 1.6 + k * 0.9 + i) * r * 0.14, k * r * 0.26);
    }
    c.stroke();
    var g = c.createRadialGradient(0, -bh * 0.5, r * 0.1, 0, -bh * 0.2, r * 1.1);
    g.addColorStop(0, css(mix(col, [255, 255, 255], 0.5), 0.85)); g.addColorStop(1, css(col, 0.3));
    c.fillStyle = g;
    c.beginPath(); c.moveTo(-bw, 0); c.bezierCurveTo(-bw, -bh * 1.35, bw, -bh * 1.35, bw, 0);
    var n = 7;
    for (k = n - 1; k >= 0; k--) { var xk = -bw + k * 2 * bw / n; c.quadraticCurveTo(xk + bw / n, bh * 0.2, xk, 0); }
    c.closePath(); c.fill();
    c.fillStyle = css(mix(col, [255, 255, 255], 0.3), 0.35);
    c.beginPath(); ell(0, -bh * 0.35, bw * 0.38, bh * 0.28); c.fill();
    if (env.hol.spooky) {
      c.fillStyle = 'rgba(30,40,50,0.8)';
      c.beginPath(); ell(-bw * 0.3, -bh * 0.55, bw * 0.1, bh * 0.16); c.fill();
      c.beginPath(); ell(bw * 0.3, -bh * 0.55, bw * 0.1, bh * 0.16); c.fill();
      c.beginPath(); ell(0, -bh * 0.2, bw * 0.1, bh * 0.12); c.fill();
    }
    c.restore();
    var ga = (env.night ? 0.55 : 0.08) + this.flash * 0.8;
    glow(this.x, this.y - bh * 0.4, r * 2.6, ga, env.hol.spooky ? GLOW.green : this.base === JELLY_COLS[0] ? GLOW.pink : this.base === JELLY_COLS[1] ? GLOW.violet : GLOW.cyan);
  };

  /* =========================================================== seahorse */

  var SH_COLS = [['#ffb347', '#e9801c'], ['#ff9cb0', '#e0567a'], ['#f9e07a', '#dcae2c']];
  var SH_TAIL = [[-0.04, 0.26], [-0.06, 0.42], [-0.02, 0.56], [0.06, 0.64], [0.14, 0.62], [0.17, 0.54], [0.12, 0.49], [0.07, 0.53]];
  function Seahorse(ax) {
    this.ax = ax; this.x = ax; this.byF = rand(0.14, 0.3); this.by = sandTop - this.byF * (sandTop - waterTop); this.y = this.by;
    this.ph = rand(0, TAU); this.face = chance(0.5) ? 1 : -1; this.faceT = this.face; this.flipT = rand(5, 12);
    this.z = rand(0.82, 0.95); this.size = 60; this.col = pick(SH_COLS); this.happy = 0; this.hop = 0; this.blinkAmt = 0;
    this.name = nextName();
  }
  Seahorse.prototype.scale = function () { return S * (0.55 + 0.45 * this.z); };
  Seahorse.prototype.radius = function () { return this.size * this.scale() * 0.5; };
  Seahorse.prototype.update = function (dt) {
    this.flipT -= dt;
    if (this.flipT <= 0) { this.faceT *= -1; this.flipT = rand(6, 15); }
    this.face += (this.faceT - this.face) * Math.min(1, dt * 3);
    this.hop = Math.max(0, this.hop - dt);
    this.happy = Math.max(0, this.happy - dt * 0.3);
    this.x = this.ax + Math.sin(T * 0.21 + this.ph) * 24 * S;
    this.y = this.by + Math.sin(T * 0.55 + this.ph) * 12 * S - Math.sin(Math.min(1, this.hop) * Math.PI) * 30 * S;
    this.blinkAmt = env.sleepy ? 0.6 : (Math.sin(T * 0.7 + this.ph) > 0.995 ? 1 : 0);
  };
  Seahorse.prototype.tap = function () {
    this.hop = 1; this.happy = 1; heart(this.x, this.y - this.radius()); Sound.chime(panOf(this.x));
    say(this.name + ' · bouncy', this.x, this.y - this.radius() - 18, true);
  };
  Seahorse.prototype.draw = function () {
    var u = this.size * this.scale(), col = this.col, fx = this.face, i;
    if (Math.abs(fx) < 0.08) fx = fx < 0 ? -0.08 : 0.08;
    c.save(); c.translate(this.x, this.y);
    c.rotate(Math.sin(T * 0.8 + this.ph) * 0.06 + (this.hop > 0 ? Math.sin(this.hop * Math.PI) * 0.4 : 0));
    c.scale(fx, 1);
    c.globalAlpha = 0.7 + 0.3 * this.z;
    c.strokeStyle = col[1]; c.lineCap = 'round';
    for (i = 1; i < SH_TAIL.length; i++) {
      var k = i / SH_TAIL.length, sw = Math.sin(T * 1.2 + this.ph) * 0.03 * k;
      c.lineWidth = u * lerp(0.12, 0.035, k);
      c.beginPath();
      c.moveTo((SH_TAIL[i - 1][0] + sw) * u, SH_TAIL[i - 1][1] * u);
      c.lineTo((SH_TAIL[i][0] + sw) * u, SH_TAIL[i][1] * u);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.beginPath(); ell(-0.17 * u, 0.06 * u, 0.06 * u, 0.12 * u * (0.75 + 0.25 * Math.sin(T * 14)), 0.2); c.fill();
    c.fillStyle = vgrad(u * 0.6, col[0], col[1]);
    c.beginPath(); ell(0, 0.06 * u, 0.17 * u, 0.26 * u, -0.15); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.25)'; c.beginPath(); ell(0.08 * u, 0.1 * u, 0.07 * u, 0.17 * u, -0.15); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.12)'; c.lineWidth = 0.012 * u;
    c.beginPath(); for (i = 0; i < 5; i++) { var yy = (-0.12 + i * 0.08) * u; c.moveTo(-0.13 * u, yy); c.quadraticCurveTo(0, yy + 0.03 * u, 0.15 * u, yy - 0.02 * u); } c.stroke();
    c.fillStyle = col[0];
    c.beginPath(); ell(0.03 * u, -0.24 * u, 0.11 * u, 0.12 * u); c.fill();
    c.beginPath(); ell(0.06 * u, -0.34 * u, 0.13 * u, 0.1 * u, 0.3); c.fill();
    c.strokeStyle = col[0]; c.lineWidth = 0.075 * u;
    c.beginPath(); c.moveTo(0.12 * u, -0.32 * u); c.lineTo(0.3 * u, -0.27 * u); c.stroke();
    c.fillStyle = col[1]; c.beginPath(); c.moveTo(-0.04 * u, -0.42 * u); c.lineTo(0.02 * u, -0.52 * u); c.lineTo(0.07 * u, -0.42 * u); c.fill();
    eye(0.08 * u, -0.37 * u, 0.045 * u, this);
    if (this.happy > 0.05) { c.fillStyle = 'rgba(255,120,150,' + (this.happy * 0.5).toFixed(3) + ')'; c.beginPath(); ell(0.08 * u, -0.29 * u, 0.04 * u, 0.025 * u); c.fill(); }
    c.restore();
  };

  /* =============================================================== crab */

  function Crab() {
    this.x = W * 0.38; this.tx = this.x; this.state = 'idle'; this.t = rand(2, 5);
    this.leg = 0; this.claw = 0; this.dance = 0; this.size = 24; this.name = nextName(); this.z = 1;
  }
  Crab.prototype.radius = function () { return this.size * S * 1.2; };
  Crab.prototype.yPos = function () { return sandY(this.x) - this.size * S * 0.32; };
  Crab.prototype.update = function (dt) {
    this.t -= dt;
    var tgtClaw = 0;
    if (this.dance > 0) {
      this.dance -= dt; tgtClaw = 0.5 + 0.5 * Math.sin(T * 9);
      this.x += Math.sin(T * 5) * 22 * S * dt; this.leg += dt * 14;
      if (chance(dt * 3)) Sound.click(panOf(this.x));
      if (chance(dt * 5)) spark(this.x + rand(-20, 20) * S, this.yPos() - 20 * S, GLOW.gold, 3);
    } else if (this.state === 'walk') {
      var d = this.tx - this.x;
      if (Math.abs(d) < 3) { this.state = 'idle'; this.t = rand(4, 12); }
      else { this.x += (d > 0 ? 1 : -1) * 26 * S * dt * (env.night ? 1.3 : 1); this.leg += dt * 16; }
    } else if (this.t <= 0) {
      this.state = 'walk';
      this.tx = clamp(this.x + rand(-1, 1) * W * 0.3, W * 0.05, W * 0.95);
    }
    if (this.state === 'idle' && chance(dt * 0.05)) tgtClaw = 0.6;
    this.claw += (tgtClaw - this.claw) * Math.min(1, dt * 8);
  };
  Crab.prototype.tap = function () { this.dance = 3; Sound.click(panOf(this.x)); say(this.name + ' · dancing', this.x, this.yPos() - 40 * S, true); };
  Crab.prototype.draw = function () {
    var sz = this.size * S, y = this.yPos(), i, side, k;
    c.save(); c.translate(this.x, y);
    c.strokeStyle = '#b8402e'; c.lineWidth = sz * 0.09; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    for (side = -1; side <= 1; side += 2) {
      for (k = 0; k < 3; k++) {
        var lp = Math.sin(this.leg + k * 1.2 + (side > 0 ? 0 : Math.PI)) * sz * 0.12;
        c.moveTo(side * sz * (0.3 + k * 0.12), sz * 0.05);
        c.lineTo(side * sz * (0.72 + k * 0.14), -sz * 0.12 + lp * 0.5);
        c.lineTo(side * sz * (0.88 + k * 0.17) + lp, sz * 0.4);
      }
    }
    c.stroke();
    for (side = -1; side <= 1; side += 2) {
      var cx = side * sz * 0.92, cy = -sz * (0.35 + this.claw * 0.55);
      c.strokeStyle = '#d9472f'; c.lineWidth = sz * 0.12;
      c.beginPath(); c.moveTo(side * sz * 0.45, -sz * 0.05); c.quadraticCurveTo(side * sz * 0.85, -sz * 0.15, cx, cy + sz * 0.15); c.stroke();
      c.fillStyle = '#ef5a3c';
      c.beginPath(); ell(cx, cy, sz * 0.2, sz * 0.15, side * -0.6); c.fill();
      c.fillStyle = '#c23a26';
      c.beginPath(); c.moveTo(cx + side * sz * 0.05, cy - sz * 0.02); c.lineTo(cx + side * sz * 0.24, cy - sz * (0.14 + this.claw * 0.08)); c.lineTo(cx + side * sz * 0.22, cy + sz * 0.02); c.fill();
    }
    c.fillStyle = vgrad(sz * 0.8, '#ff7d5e', '#d4422c');
    c.beginPath(); ell(0, 0, sz * 0.6, sz * 0.38); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.beginPath(); ell(-sz * 0.12, -sz * 0.16, sz * 0.3, sz * 0.1); c.fill();
    c.strokeStyle = '#c23a26'; c.lineWidth = sz * 0.06;
    c.beginPath(); c.moveTo(-sz * 0.16, -sz * 0.3); c.lineTo(-sz * 0.22, -sz * 0.6); c.moveTo(sz * 0.16, -sz * 0.3); c.lineTo(sz * 0.22, -sz * 0.6); c.stroke();
    var blink = env.night ? 0 : (Math.sin(T * 0.9) > 0.99 ? 1 : 0);
    for (i = -1; i <= 1; i += 2) eye(i * sz * 0.22, -sz * 0.64, sz * 0.1, { blinkAmt: blink });
    c.strokeStyle = 'rgba(90,20,10,0.55)'; c.lineWidth = sz * 0.04;
    c.beginPath(); c.arc(0, -sz * 0.06, sz * 0.12, 0.3, Math.PI - 0.3); c.stroke();
    c.restore();
  };

  /* ============================================================= turtle */

  function Turtle() {
    this.dir = chance(0.5) ? 1 : -1; this.x = this.dir > 0 ? -160 * S : W + 160 * S;
    this.y = zoneY([0.2, 0.55], Math.random()); this.z = 0.85; this.ph = 0; this.len = 120; this.happy = 0; this.name = 'Shelly';
    this.blinkAmt = 0;
  }
  Turtle.prototype.radius = function () { return this.len * S * 0.5; };
  Turtle.prototype.update = function (dt) {
    this.x += this.dir * 20 * S * dt * (this.happy > 0.5 ? 1.8 : 1); this.y += Math.sin(T * 0.4) * 6 * S * dt;
    this.ph += dt * 1.5; this.happy = Math.max(0, this.happy - dt * 0.3);
    this.blinkAmt = Math.sin(T * 0.8) > 0.99 ? 1 : 0;
    return this.dir > 0 ? this.x > W + 180 * S : this.x < -180 * S;
  };
  Turtle.prototype.tap = function () { this.happy = 1; heart(this.x, this.y - this.radius()); Sound.chime(panOf(this.x)); say('Shelly · just visiting', this.x, this.y - this.radius() - 18, true); };
  Turtle.prototype.draw = function () {
    var u = this.len * S * (0.55 + 0.45 * this.z) / 100, sw = Math.sin(this.ph), i;
    c.save(); c.translate(this.x, this.y); c.rotate(Math.sin(this.ph * 0.5) * 0.05); c.scale(this.dir * u, u);
    c.fillStyle = '#8fae6a';
    c.save(); c.translate(18, 14); c.rotate(0.5 + sw * 0.6); c.beginPath(); ell(-22, 0, 26, 8); c.fill(); c.restore();
    c.save(); c.translate(-30, 16); c.rotate(0.6 - sw * 0.4); c.beginPath(); ell(-8, 0, 12, 6); c.fill(); c.restore();
    c.beginPath(); ell(52, -2, 15, 12); c.fill();
    eye(57, -6, 4, this);
    c.strokeStyle = 'rgba(40,60,30,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(56, 1, 5, 0.4, 1.6); c.stroke();
    c.fillStyle = '#e7d38c'; c.beginPath(); ell(0, 8, 46, 12); c.fill();
    c.fillStyle = vgrad(70, '#7c9f52', '#4f6e36');
    c.beginPath(); c.moveTo(-48, 6); c.bezierCurveTo(-44, -38, 44, -38, 48, 6); c.closePath(); c.fill();
    c.fillStyle = 'rgba(190,220,140,0.35)'; c.strokeStyle = 'rgba(40,60,25,0.45)'; c.lineWidth = 1.5;
    var plates = [[0, -16, 12], [-24, -8, 10], [24, -8, 10], [-12, -30, 8], [12, -30, 8]];
    for (i = 0; i < plates.length; i++) {
      var p = plates[i];
      c.beginPath();
      for (var k = 0; k < 6; k++) { var an = k / 6 * TAU + 0.5; c[k ? 'lineTo' : 'moveTo'](p[0] + Math.cos(an) * p[2], p[1] + Math.sin(an) * p[2] * 0.7); }
      c.closePath(); c.fill(); c.stroke();
    }
    c.fillStyle = '#8fae6a';
    c.save(); c.translate(26, 10); c.rotate(-0.3 - sw * 0.7); c.beginPath(); ell(-4, 14, 8, 22); c.fill(); c.restore();
    c.restore();
  };

  /* ============================================================== whale */

  function Whale() { this.dir = chance(0.5) ? 1 : -1; this.w = Math.max(W, H) * 0.55; this.x = this.dir > 0 ? -this.w : W + this.w; this.y = waterTop + (sandTop - waterTop) * rand(0.25, 0.45); this.ph = 0; }
  Whale.prototype.update = function (dt) { this.x += this.dir * 26 * S * dt; this.ph += dt * 0.6; return this.dir > 0 ? this.x > W + this.w : this.x < -this.w; };
  Whale.prototype.draw = function () {
    var w = this.w, h = w * 0.22, fl = Math.sin(this.ph) * 0.25;
    c.save(); c.translate(this.x, this.y); c.scale(this.dir, 1);
    c.fillStyle = css(mix(env.pal[2], [0, 0, 0], 0.35), 0.32);
    c.beginPath();
    c.moveTo(w * 0.5, 0);
    c.bezierCurveTo(w * 0.48, -h * 0.75, w * 0.05, -h * 0.7, -w * 0.3, -h * 0.25);
    c.quadraticCurveTo(-w * 0.42, -h * 0.05, -w * 0.48, 0);
    c.quadraticCurveTo(-w * 0.42, h * 0.12, -w * 0.3, h * 0.2);
    c.bezierCurveTo(0, h * 0.55, w * 0.42, h * 0.6, w * 0.5, 0);
    c.fill();
    c.save(); c.translate(-w * 0.47, 0); c.rotate(fl);
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-w * 0.06, -h * 0.4, -w * 0.13, -h * 0.5); c.quadraticCurveTo(-w * 0.08, 0, -w * 0.13, h * 0.5); c.quadraticCurveTo(-w * 0.06, h * 0.4, 0, 0); c.fill();
    c.restore();
    c.beginPath(); c.moveTo(w * 0.15, h * 0.3); c.quadraticCurveTo(w * 0.05, h * 0.9, -w * 0.05, h * 0.75); c.quadraticCurveTo(w * 0.05, h * 0.45, w * 0.15, h * 0.3); c.fill();
    c.restore();
  };

  /* ============================================================ floaters */

  var LEAF_COLS = ['#e8742a', '#d9482b', '#f2b33d', '#b5562a', '#c9932e'];
  function Floater(type) {
    this.type = type; this.dir = chance(0.5) ? 1 : -1;
    this.x = this.dir > 0 ? -40 * S : W + 40 * S; this.y = waterTop;
    this.vx = this.dir * rand(9, 18) * S; this.rot = rand(0, TAU); this.vr = rand(-0.3, 0.3);
    this.state = 'float'; this.ph = rand(0, TAU); this.alpha = 1; this.rest = 0;
    this.sinks = (type === 'leaf' || type === 'petal') && chance(0.45);
    this.sinkAt = rand(0.2, 0.8) * W;
    this.size = (type === 'duck' ? 26 : type === 'ball' ? 22 : type === 'lily' ? 26 : type === 'bottle' ? 24 : type === 'petal' ? 7 : 14) * S * rand(0.85, 1.15);
    this.col = type === 'leaf' ? pick(LEAF_COLS) : type === 'petal' ? pick(['#ffc6d9', '#ffd9e6', '#fbb1c8']) : null;
  }
  Floater.prototype.update = function (dt) {
    if (this.state === 'float') {
      this.x += this.vx * dt; this.y = surfY(this.x); this.rot += this.vr * dt;
      if (this.sinks && ((this.dir > 0 && this.x > this.sinkAt) || (this.dir < 0 && this.x < this.sinkAt))) { this.state = 'sink'; ripple(this.x, this.y, 22, true); }
      return this.x < -60 * S || this.x > W + 60 * S;
    }
    if (this.state === 'sink') {
      this.y += 14 * S * dt; this.x += Math.sin(T * 1.3 + this.ph) * 14 * S * dt; this.rot = Math.sin(T * 1.3 + this.ph) * 0.8;
      if (this.y >= sandY(this.x) - 3 * S) { this.state = 'rest'; this.rest = 30; }
      return false;
    }
    this.rest -= dt; this.alpha = clamp(this.rest / 6, 0, 1);
    return this.rest <= 0;
  };
  Floater.prototype.draw = function () {
    var s = this.size, bob = this.state === 'float' ? Math.sin(T * 2 + this.ph) * 1.5 * S : 0;
    c.save(); c.translate(this.x, this.y + bob); c.globalAlpha = this.alpha;
    if (this.type === 'leaf') {
      c.rotate(this.rot);
      c.fillStyle = this.col;
      c.beginPath(); c.moveTo(s, 0);
      for (var i = 1; i <= 10; i++) { var an = i / 10 * TAU, rr = s * (i % 2 ? 0.55 : 1) * (0.7 + 0.3 * Math.abs(Math.cos(an))); c.lineTo(Math.cos(an) * rr, Math.sin(an) * rr * 0.9); }
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(90,40,10,0.5)'; c.lineWidth = Math.max(1, s * 0.07);
      c.beginPath(); c.moveTo(-s * 1.2, 0); c.lineTo(s * 0.8, 0); c.moveTo(0, 0); c.lineTo(s * 0.5, -s * 0.45); c.moveTo(0, 0); c.lineTo(s * 0.5, s * 0.45); c.stroke();
    } else if (this.type === 'petal') {
      c.rotate(this.rot); c.fillStyle = this.col;
      c.beginPath(); c.moveTo(-s, 0); c.quadraticCurveTo(0, -s * 0.9, s, -s * 0.15); c.lineTo(s * 0.7, 0); c.lineTo(s, s * 0.15); c.quadraticCurveTo(0, s * 0.9, -s, 0); c.fill();
    } else if (this.type === 'duck') {
      c.scale(-this.dir, 1);
      c.fillStyle = '#ffd93b';
      c.beginPath(); ell(0, -s * 0.15, s, s * 0.55); c.fill();
      c.beginPath(); c.moveTo(s * 0.6, -s * 0.4); c.quadraticCurveTo(s * 1.25, -s * 0.5, s * 1.1, -s * 0.9); c.lineTo(s * 0.7, -s * 0.5); c.fill();
      c.beginPath(); c.arc(-s * 0.55, -s * 0.85, s * 0.45, 0, TAU); c.fill();
      c.fillStyle = '#ff8a1f'; c.beginPath(); ell(-s * 1.05, -s * 0.78, s * 0.28, s * 0.12); c.fill();
      c.fillStyle = '#1b1b1b'; c.beginPath(); c.arc(-s * 0.7, -s * 0.95, s * 0.07, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); ell(0, -s * 0.35, s * 0.5, s * 0.15); c.fill();
    } else if (this.type === 'ball') {
      c.translate(0, -s * 0.55); c.rotate(this.x / (s * 1.0));
      var cols = ['#ff5a5f', '#ffffff', '#3fa7ff', '#ffffff', '#ffd23a', '#ffffff'];
      for (var k = 0; k < 6; k++) { c.fillStyle = cols[k]; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, s, k / 6 * TAU, (k + 1) / 6 * TAU); c.closePath(); c.fill(); }
      c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, s * 0.18, 0, TAU); c.fill();
    } else if (this.type === 'lily') {
      c.scale(1, 0.32);
      c.fillStyle = '#4f9a45'; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, s, 0.3, TAU - 0.05); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(30,70,30,0.5)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(-s * 0.8, -s * 0.3); c.moveTo(0, 0); c.lineTo(-s * 0.6, s * 0.6); c.stroke();
      c.scale(1, 1 / 0.32);
      c.fillStyle = '#ffb0d0';
      for (var pt = 0; pt < 5; pt++) { c.save(); c.translate(-s * 0.2, -s * 0.12); c.rotate(-Math.PI / 2 + (pt - 2) * 0.45); c.beginPath(); ell(0, -s * 0.22, s * 0.1, s * 0.24); c.fill(); c.restore(); }
    } else if (this.type === 'bottle') {
      c.rotate(-0.25 + Math.sin(T + this.ph) * 0.15);
      c.fillStyle = 'rgba(140,210,170,0.55)'; c.beginPath(); ell(0, -s * 0.1, s, s * 0.35); c.fill();
      c.fillRect(s * 0.85, -s * 0.24, s * 0.45, s * 0.28);
      c.fillStyle = '#9b6b3c'; c.fillRect(s * 1.25, -s * 0.24, s * 0.16, s * 0.28);
      c.fillStyle = '#f3e4c0'; c.save(); c.rotate(0.08); c.fillRect(-s * 0.55, -s * 0.3, s * 1.1, s * 0.32); c.restore();
    }
    c.restore();
  };
  function seasonalFloater() {
    var s = env.season;
    if (s === 'autumn') return 'leaf';
    if (s === 'spring') return 'petal';
    if (s === 'summer') return pick(['lily', 'ball', 'lily']);
    return 'leaf';
  }

  /* ===================================================== tank furniture */

  var plants = [], ridges = [], chest = null, bubbler = null, pumpkin = null;

  function layout() {
    var r = seeded(1234), i;
    plants = [];
    var back = [0.03, 0.12, 0.24, 0.5, 0.75, 0.87, 0.97];
    for (i = 0; i < back.length; i++) {
      plants.push({ kind: 'ribbon', layer: 0, x: back[i] * W + (r() - 0.5) * 30 * S, h: (sandTop - waterTop) * (0.32 + r() * 0.35), w: (9 + r() * 6) * S, segs: 14, ph: r() * TAU, col: ['#3f8f4a', '#5aa548', '#2f7a52', '#4c9a3c'][(r() * 4) | 0] });
    }
    var leafy = [0.42, 0.7, 0.18];
    for (i = 0; i < leafy.length; i++) plants.push({ kind: 'leafy', layer: 0, x: leafy[i] * W, h: (sandTop - waterTop) * (0.22 + r() * 0.18), w: 2.5 * S, segs: 10, ph: r() * TAU, col: i === 1 ? '#c4553a' : '#6db04e' });
    var grass = [0.08, 0.36, 0.6, 0.8, 0.93];
    for (i = 0; i < grass.length; i++) plants.push({ kind: 'grass', layer: 1, x: grass[i] * W, h: (26 + r() * 30) * S, n: 7, ph: r() * TAU, col: '#5fae4c' });
    plants.push({ kind: 'ribbon', layer: 2, x: -6 * S, h: (sandTop - waterTop) * 0.62, w: 16 * S, segs: 16, ph: 1, col: '#2c6b3c' });
    plants.push({ kind: 'ribbon', layer: 2, x: W + 4 * S, h: (sandTop - waterTop) * 0.5, w: 15 * S, segs: 16, ph: 2.3, col: '#2e7240' });
    plants.forEach(function (p) { p.pts = []; for (var k = 0; k <= (p.segs || 0); k++) p.pts.push([0, 0]); });

    ridges = [];
    for (i = 0; i < 2; i++) { var arr = []; for (var k = 0; k <= 24; k++) arr.push(r()); ridges.push(arr); }

    chest = { x: W * 0.66, lid: 0, openT: -1, w: 54 * S, h: 34 * S };
    chest.y = sandY(chest.x) - chest.h * 0.72;
    bubbler = { x: W * 0.3, y: sandY(W * 0.3) - 34 * S, t: 0 };
    pumpkin = { x: W * 0.53, y: sandY(W * 0.53) - 14 * S };
  }

  // Back cache: water gradient + distant ridges. Low resolution on purpose:
  // it's soft anyway and makes the far stuff read as "out of focus".
  var backCv = null, backTimer = 0;
  function buildBack() {
    var sc = 0.5, cv = backCv && backCv.width === Math.round(W * sc) && backCv.height === Math.round(H * sc) ? backCv : mk(W * sc, H * sc), b = cv.getContext('2d');
    b.setTransform(sc, 0, 0, sc, 0, 0);
    var p = env.pal, g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, css(p[0])); g.addColorStop(waterTop / H + 0.06, css(mix(p[0], p[1], 0.5))); g.addColorStop(0.5, css(p[1])); g.addColorStop(1, css(p[2]));
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    for (var ri = 0; ri < 2; ri++) {
      var arr = ridges[ri], baseY = sandTop - H * (ri === 0 ? 0.12 : 0.05), amp = H * (ri === 0 ? 0.12 : 0.07);
      b.fillStyle = css(mix(p[2], ri === 0 ? p[1] : [0, 0, 0], ri === 0 ? 0.35 : 0.15), ri === 0 ? 0.55 : 0.6);
      b.beginPath(); b.moveTo(0, H);
      for (var k = 0; k <= 24; k++) { var x = k / 24 * W; b.lineTo(x, baseY - arr[k] * amp - Math.sin(k * 0.7 + ri) * amp * 0.25); }
      b.lineTo(W, H); b.closePath(); b.fill();
    }
    b.strokeStyle = css(mix(p[2], p[1], 0.3), 0.5); b.lineWidth = 3 * S; b.lineCap = 'round';
    for (var j = 0; j < 9; j++) {
      var kx = (j + 0.5) / 9 * W + Math.sin(j * 3.1) * 30 * S, kh = H * (0.15 + (j % 3) * 0.06);
      b.beginPath(); b.moveTo(kx, sandTop - H * 0.04);
      b.quadraticCurveTo(kx + 14 * S, sandTop - H * 0.04 - kh * 0.5, kx - 6 * S, sandTop - H * 0.04 - kh); b.stroke();
    }
    var hz = b.createLinearGradient(0, sandTop - H * 0.25, 0, sandTop);
    hz.addColorStop(0, css(p[1], 0)); hz.addColorStop(1, css(mix(p[1], p[2], 0.5), 0.5));
    b.fillStyle = hz; b.fillRect(0, sandTop - H * 0.25, W, H * 0.25);
    backCv = cv;
  }

  var sandCv = null, sandTopY = 0;
  function buildSand() {
    var r = seeded(42), i;
    sandTopY = Math.max(0, Math.floor(sandTop - H * 0.2));
    sandCv = mk(W * DPR, (H - sandTopY) * DPR);
    var s = sandCv.getContext('2d');
    s.setTransform(DPR, 0, 0, DPR, 0, -sandTopY * DPR);
    var g = s.createLinearGradient(0, sandTop - H * 0.03, 0, H);
    g.addColorStop(0, '#e6d3a6'); g.addColorStop(1, '#a98a5c');
    s.fillStyle = g;
    s.beginPath(); s.moveTo(0, H);
    for (var x = 0; x <= W + 8; x += 8) s.lineTo(x, sandY(x));
    s.lineTo(W, H); s.closePath(); s.fill();
    s.strokeStyle = 'rgba(255,248,225,0.45)'; s.lineWidth = 2 * S;
    s.beginPath(); for (x = 0; x <= W + 8; x += 8) s[x ? 'lineTo' : 'moveTo'](x, sandY(x) + 1); s.stroke();
    for (i = 0; i < W * H / 900; i++) {
      var sx = r() * W, sy = sandY(sx) + 3 + r() * (H - sandY(sx));
      s.fillStyle = r() < 0.5 ? 'rgba(120,90,50,0.35)' : 'rgba(255,255,255,0.35)';
      s.fillRect(sx, sy, (0.6 + r()) * S, (0.6 + r()) * S);
    }
    for (i = 0; i < 40; i++) {
      var px = r() * W, py = sandY(px) + 4 * S + r() * 26 * S;
      s.fillStyle = ['#9c9282', '#7f7468', '#c4b59a', '#8a6f55', '#d9cdb8'][(r() * 5) | 0];
      s.beginPath(); s.ellipse(px, py, (2 + r() * 4) * S, (1.5 + r() * 2.5) * S, 0, 0, TAU); s.fill();
    }
    function rock(rx, rr, flat) {
      var by = sandY(rx) + rr * 0.35, n = 10, pts = [];
      for (var k = 0; k < n; k++) { var an = Math.PI + k / (n - 1) * Math.PI; var q = rr * (0.78 + r() * 0.3); pts.push([rx + Math.cos(an) * q * 1.2, by + Math.sin(an) * q * (flat || 1)]); }
      var rg = s.createLinearGradient(0, by - rr, 0, by);
      rg.addColorStop(0, '#87909e'); rg.addColorStop(1, '#474d5a');
      s.fillStyle = rg; s.beginPath(); s.moveTo(pts[0][0], by + 4 * S);
      for (k = 0; k < n; k++) s.lineTo(pts[k][0], pts[k][1]);
      s.lineTo(pts[n - 1][0], by + 4 * S); s.closePath(); s.fill();
      s.strokeStyle = 'rgba(255,255,255,0.16)'; s.lineWidth = 2 * S;
      s.beginPath(); for (k = 2; k < n - 2; k++) s[k === 2 ? 'moveTo' : 'lineTo'](pts[k][0], pts[k][1] + 2 * S); s.stroke();
      s.fillStyle = 'rgba(96,150,72,0.6)';
      for (k = 0; k < 4; k++) { var mp = pts[2 + ((r() * (n - 4)) | 0)]; s.beginPath(); s.ellipse(mp[0], mp[1] + 3 * S, (4 + r() * 6) * S, (2 + r() * 2) * S, 0, 0, TAU); s.fill(); }
    }
    rock(W * 0.07, 46 * S, 0.9); rock(W * 0.31, 40 * S, 0.8); rock(W * 0.35, 26 * S); rock(W * 0.92, 54 * S, 1); rock(W * 0.86, 24 * S);
    function branch(x, y, an, len, w, d) {
      var ex = x + Math.cos(an) * len, ey = y + Math.sin(an) * len;
      s.lineWidth = w; s.beginPath(); s.moveTo(x, y); s.lineTo(ex, ey); s.stroke();
      if (d <= 0) { s.beginPath(); s.arc(ex, ey, w * 0.65, 0, TAU); s.fill(); return; }
      branch(ex, ey, an - 0.35 - r() * 0.3, len * 0.75, w * 0.72, d - 1);
      branch(ex, ey, an + 0.35 + r() * 0.3, len * 0.75, w * 0.72, d - 1);
    }
    s.strokeStyle = '#ff8b8b'; s.fillStyle = '#ffb3a7'; s.lineCap = 'round';
    branch(W * 0.46, sandY(W * 0.46) + 4 * S, -Math.PI / 2, 26 * S, 8 * S, 3);
    s.strokeStyle = '#ffa95e'; s.fillStyle = '#ffd08a';
    branch(W * 0.49, sandY(W * 0.49) + 4 * S, -Math.PI / 2 + 0.3, 18 * S, 6 * S, 2);
    var fx = W * 0.8, fy = sandY(fx) + 2 * S;
    s.strokeStyle = 'rgba(176,124,198,0.85)'; s.lineWidth = 1.6 * S;
    for (i = 0; i < 14; i++) { var fa = -Math.PI + 0.25 + i / 13 * (Math.PI - 0.5); s.beginPath(); s.moveTo(fx, fy); s.quadraticCurveTo(fx + Math.cos(fa) * 30 * S, fy + Math.sin(fa) * 40 * S, fx + Math.cos(fa) * 46 * S, fy + Math.sin(fa) * 56 * S); s.stroke(); }
    for (i = 1; i < 4; i++) { s.beginPath(); s.ellipse(fx, fy, 14 * i * S, 18 * i * S, 0, Math.PI + 0.25, TAU - 0.25); s.stroke(); }
    var bx = W * 0.2, byy = sandY(bx) + 6 * S;
    s.fillStyle = '#d98b6a'; s.beginPath(); s.ellipse(bx, byy, 26 * S, 18 * S, 0, Math.PI, TAU); s.fill();
    s.strokeStyle = 'rgba(120,60,40,0.45)'; s.lineWidth = 1.5 * S;
    for (i = 0; i < 4; i++) { s.beginPath(); for (var k = 0; k <= 12; k++) { var ax = bx - 22 * S + k / 12 * 44 * S; s[k ? 'lineTo' : 'moveTo'](ax, byy - (4 + i * 3.5) * S + Math.sin(k * 1.3 + i) * 2 * S); } s.stroke(); }
    var stx = W * 0.58, sty = sandY(stx) + 10 * S;
    s.fillStyle = '#ff8a4c'; s.beginPath();
    for (i = 0; i < 10; i++) { var sa = i / 10 * TAU - Math.PI / 2, sr = (i % 2 ? 4.5 : 11) * S; s[i ? 'lineTo' : 'moveTo'](stx + Math.cos(sa) * sr, sty + Math.sin(sa) * sr * 0.6); }
    s.closePath(); s.fill();
    s.fillStyle = 'rgba(255,230,200,0.7)'; for (i = 0; i < 5; i++) { var da = i / 5 * TAU - Math.PI / 2; s.beginPath(); s.arc(stx + Math.cos(da) * 6 * S, sty + Math.sin(da) * 3.6 * S, 0.9 * S, 0, TAU); s.fill(); }
    for (i = 0; i < 6; i++) {
      var shx = r() * W, shy = sandY(shx) + (6 + r() * 20) * S;
      s.fillStyle = ['#f6e7dc', '#f3c7b3', '#fbe0c8'][(r() * 3) | 0];
      s.beginPath(); s.moveTo(shx, shy); s.arc(shx, shy, 5 * S, Math.PI, TAU); s.closePath(); s.fill();
      s.strokeStyle = 'rgba(150,100,80,0.4)'; s.lineWidth = 0.8 * S; s.beginPath();
      for (var q = 1; q < 5; q++) { var qa = Math.PI + q / 5 * Math.PI; s.moveTo(shx, shy); s.lineTo(shx + Math.cos(qa) * 5 * S, shy + Math.sin(qa) * 5 * S); }
      s.stroke();
    }
    var vx = bubbler.x;
    s.fillStyle = '#5d6470'; s.beginPath(); s.ellipse(vx, bubbler.y + 8 * S, 9 * S, 6 * S, 0, 0, TAU); s.fill();
    s.fillStyle = '#3b404a'; s.beginPath(); s.ellipse(vx, bubbler.y + 4 * S, 3.5 * S, 2 * S, 0, 0, TAU); s.fill();
  }

  var vigCv = null;
  function buildVignette() {
    var sc = 0.5;
    vigCv = mk(W * sc, H * sc);
    var v = vigCv.getContext('2d');
    v.setTransform(sc, 0, 0, sc, 0, 0);
    var g = v.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.45, Math.max(W, H) * 0.78);
    g.addColorStop(0, 'rgba(0,8,20,0)'); g.addColorStop(1, 'rgba(0,8,20,0.5)');
    v.fillStyle = g; v.fillRect(0, 0, W, H);
    var e = v.createLinearGradient(0, 0, W, 0);
    e.addColorStop(0, 'rgba(255,255,255,0.07)'); e.addColorStop(0.012, 'rgba(255,255,255,0)'); e.addColorStop(0.988, 'rgba(255,255,255,0)'); e.addColorStop(1, 'rgba(255,255,255,0.07)');
    v.fillStyle = e; v.fillRect(0, 0, W, H);
    if (env.season === 'winter') {
      var corners = [[0, 0], [W, 0], [0, H], [W, H]], rr = Math.min(W, H) * 0.32, r = seeded(9);
      for (var i = 0; i < 4; i++) {
        var fg = v.createRadialGradient(corners[i][0], corners[i][1], 0, corners[i][0], corners[i][1], rr);
        fg.addColorStop(0, 'rgba(235,245,255,0.42)'); fg.addColorStop(0.6, 'rgba(235,245,255,0.1)'); fg.addColorStop(1, 'rgba(235,245,255,0)');
        v.fillStyle = fg; v.fillRect(0, 0, W, H);
        v.fillStyle = 'rgba(255,255,255,0.5)';
        for (var k = 0; k < 60; k++) {
          var an = r() * TAU, dd = Math.pow(r(), 2) * rr * 0.7;
          v.beginPath(); v.arc(corners[i][0] + Math.cos(an) * dd, corners[i][1] + Math.sin(an) * dd, (0.6 + r() * 1.6) * S, 0, TAU); v.fill();
        }
      }
    }
  }

  function drawPlant(p, layerAlpha) {
    var base = sandY(clamp(p.x, 0, W)) + 8 * S, i, n, an, x, y;
    if (p.kind === 'grass') {
      c.strokeStyle = p.col; c.lineWidth = 2.6 * S; c.lineCap = 'round';
      c.beginPath();
      for (i = 0; i < p.n; i++) {
        var off = (i - p.n / 2) * 4 * S, hh = p.h * (0.6 + 0.4 * Math.sin(i * 2.3 + p.ph)), sw = Math.sin(T * 0.8 + p.ph + i * 0.6) * 8 * S + (i - p.n / 2) * 3 * S;
        c.moveTo(p.x + off, base); c.quadraticCurveTo(p.x + off + sw * 0.3, base - hh * 0.6, p.x + off + sw, base - hh);
      }
      c.stroke();
      return;
    }
    n = p.segs; var segL = p.h / n; an = -Math.PI / 2; x = p.x; y = base;
    var pts = p.pts;
    for (i = 0; i <= n; i++) {
      pts[i][0] = x; pts[i][1] = y;
      an += Math.sin(T * 0.6 + p.ph + i * 0.32) * 0.05 + Math.sin(T * 0.23 + p.ph) * 0.012;
      x += Math.cos(an) * segL; y += Math.sin(an) * segL;
    }
    c.globalAlpha = layerAlpha;
    if (p.kind === 'ribbon') {
      c.fillStyle = p.col;
      c.beginPath();
      for (i = 0; i <= n; i++) {
        var w = p.w * (1 - i / n * 0.75) * (0.82 + 0.18 * Math.sin(i * 1.7 + p.ph));
        c[i ? 'lineTo' : 'moveTo'](pts[i][0] - w * 0.5, pts[i][1]);
      }
      for (i = n; i >= 0; i--) {
        var w2 = p.w * (1 - i / n * 0.75) * (0.82 + 0.18 * Math.cos(i * 1.3 + p.ph));
        c.lineTo(pts[i][0] + w2 * 0.5, pts[i][1]);
      }
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,255,220,0.18)'; c.lineWidth = Math.max(1, p.w * 0.12);
      c.beginPath(); for (i = 0; i < n; i++) c[i ? 'lineTo' : 'moveTo'](pts[i][0], pts[i][1]); c.stroke();
    } else {
      c.strokeStyle = p.col; c.lineWidth = p.w; c.lineCap = 'round';
      c.beginPath(); for (i = 0; i <= n; i++) c[i ? 'lineTo' : 'moveTo'](pts[i][0], pts[i][1]); c.stroke();
      c.fillStyle = p.col;
      for (i = 2; i <= n; i += 1) {
        var px = pts[i][0], py = pts[i][1], ls = (11 - i * 0.4) * S;
        for (var sd = -1; sd <= 1; sd += 2) {
          c.save(); c.translate(px, py); c.rotate(sd * (1.0 + Math.sin(T * 0.9 + i + p.ph) * 0.15));
          c.beginPath(); ell(0, -ls * 0.55, ls * 0.26, ls * 0.6); c.fill();
          c.restore();
        }
      }
    }
    c.globalAlpha = 1;
  }

  function drawChest(dt) {
    var ch = chest, w = ch.w, h = ch.h;
    if (ch.openT >= 0) {
      ch.openT += dt;
      var tgt = ch.openT < 2.6 ? 1 : 0;
      ch.lid += (tgt - ch.lid) * Math.min(1, dt * (tgt ? 4 : 2.5));
      if (ch.openT < 1.6 && chance(dt * 30)) bubble(ch.x + rand(-w * 0.3, w * 0.3), ch.y - h * 0.2, rand(2, 5), true);
      if (ch.openT < 1.8 && chance(dt * 14)) spark(ch.x + rand(-w * 0.3, w * 0.3), ch.y - h * 0.15, GLOW.gold, rand(3, 6), rand(-20, 20) * S, rand(-60, -20) * S, 1.4);
      if (ch.openT > 4) { ch.openT = -1; ch.lid = 0; }
    }
    c.save(); c.translate(ch.x, ch.y); c.rotate(-0.05);
    if (ch.lid > 0.05) { c.fillStyle = 'rgba(255,214,90,' + (0.85 * ch.lid).toFixed(3) + ')'; c.beginPath(); ell(0, -h * 0.02, w * 0.42, h * 0.12); c.fill(); }
    c.fillStyle = '#7a4a24'; c.fillRect(-w / 2, 0, w, h * 0.62);
    c.fillStyle = '#5e3719'; c.fillRect(-w / 2, h * 0.24, w, h * 0.05);
    c.fillStyle = '#c9a14a'; c.fillRect(-w / 2, 0, w * 0.08, h * 0.62); c.fillRect(w / 2 - w * 0.08, 0, w * 0.08, h * 0.62);
    c.save(); c.translate(-w / 2, 0); c.rotate(-ch.lid * 1.1);
    c.fillStyle = '#8a5530';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -h * 0.18); c.quadraticCurveTo(w / 2, -h * 0.55, w, -h * 0.18); c.lineTo(w, 0); c.closePath(); c.fill();
    c.fillStyle = '#c9a14a'; c.fillRect(0, -h * 0.2, w * 0.08, h * 0.2); c.fillRect(w * 0.92, -h * 0.2, w * 0.08, h * 0.2);
    c.fillRect(w * 0.44, -h * 0.12, w * 0.12, h * 0.18);
    c.restore();
    c.restore();
  }

  function drawPumpkin() {
    var p = pumpkin, s = S, x = p.x, y = p.y;
    c.save(); c.translate(x, y);
    c.fillStyle = '#e8741c';
    for (var i = -2; i <= 2; i++) { c.beginPath(); ell(i * 7 * s, 0, 11 * s, 14 * s); c.fill(); }
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.beginPath(); ell(-6 * s, -6 * s, 6 * s, 4 * s); c.fill();
    c.fillStyle = '#4c7a2a'; c.fillRect(-2 * s, -18 * s, 4 * s, 6 * s);
    var lit = env.night ? '#ffd35a' : '#3a1a08';
    c.fillStyle = lit;
    c.beginPath(); c.moveTo(-10 * s, -4 * s); c.lineTo(-4 * s, -4 * s); c.lineTo(-7 * s, -9 * s); c.closePath();
    c.moveTo(10 * s, -4 * s); c.lineTo(4 * s, -4 * s); c.lineTo(7 * s, -9 * s); c.closePath();
    c.moveTo(-11 * s, 3 * s); for (var k = 0; k <= 6; k++) c.lineTo(-11 * s + k * 22 / 6 * s, (k % 2 ? 7 : 4) * s); c.lineTo(11 * s, 6 * s); c.quadraticCurveTo(0, 13 * s, -11 * s, 6 * s); c.closePath();
    c.fill();
    c.restore();
    if (env.light < 0.6) glow(x, y, 46 * s, (0.6 - env.light) * 1.1 * (0.85 + Math.sin(T * 7) * 0.08 + Math.sin(T * 13) * 0.05), GLOW.orange);
  }

  function drawFairyLights() {
    var cols = [GLOW.red, GLOW.gold, GLOW.green, GLOW.blue, GLOW.pink], spans = Math.max(3, Math.round(W / (260 * S))), sp = W / spans, top = waterTop * 0.25;
    c.strokeStyle = 'rgba(30,40,30,0.7)'; c.lineWidth = 1.4 * S;
    c.beginPath();
    for (var i = 0; i < spans; i++) { c.moveTo(i * sp, top); c.quadraticCurveTo((i + 0.5) * sp, top + waterTop * 1.1, (i + 1) * sp, top); }
    c.stroke();
    var idx = 0;
    for (i = 0; i < spans; i++) {
      for (var k = 1; k < 8; k++) {
        var t = k / 8, x = (i + t) * sp, y = (1 - t) * (1 - t) * top + 2 * (1 - t) * t * (top + waterTop * 1.1) + t * t * top;
        var ci = cols[idx++ % cols.length], tw = 0.6 + 0.4 * Math.sin(T * 1.7 + idx * 1.9);
        c.fillStyle = GLOW_COLS[ci]; c.beginPath(); ell(x, y + 3 * S, 2.6 * S, 3.6 * S); c.fill();
        glow(x, y + 3 * S, 16 * S, (0.25 + (1 - env.light) * 0.6) * tw, ci);
      }
    }
  }

  /* ================================================================ world */

  var fishes = [], schools = [], jellies = [], seahorses = [], crab = null, turtle = null, whale = null, drawList = [];
  var friends = null, rainbow = null, bloom = 0, snowT = 0, raining = 0, fireworksT = 0, floaterT = 20;

  function populate() {
    fishes = []; schools = []; jellies = []; seahorses = [];
    var plan = [['clown', 2], ['tang', 2], ['angel', 2], ['puffer', 1], ['betta', 1], ['goldfish', 2], ['guppy', 4], ['angler', 1]];
    plan.forEach(function (p) { for (var i = 0; i < p[1]; i++) fishes.push(new Fish(p[0])); });
    schools.push(new School(touchy ? 11 : 14));
    jellies.push(new Jelly(), new Jelly());
    seahorses.push(new Seahorse(W * 0.16), new Seahorse(W * 0.73));
    crab = new Crab();
    for (var i = 0; i < 70; i++) plankton.push({ x: rand(0, 1), y: rand(0.1, 0.95), ph: rand(0, TAU), b: 0 });
    applyHats();
  }
  function applyHats() {
    fishes.forEach(function (f) { f.hat = null; });
    if (env.hol.santa) { byKind('goldfish').concat(byKind('clown')).slice(0, 2).forEach(function (f) { f.hat = 'santa'; }); }
    if (env.hol.spooky) { byKind('puffer').forEach(function (f) { f.hat = 'witch'; }); var a = byKind('angel')[0]; if (a) a.hat = 'witch'; }
  }
  function byKind(k) { return fishes.filter(function (f) { return f.kind === k; }); }
  function awakeFish() { return fishes.filter(function (f) { return f.alpha > 0.5 && !f.sp.nocturnal && f.life === Infinity; }); }

  function feed(x) {
    if (x == null) x = rand(0.2, 0.8) * W;
    for (var i = 0; i < 14 && food.length < 70; i++) {
      food.push({ x: clamp(x + rand(-45, 45) * S, 10, W - 10), y: waterTop + rand(-2, 6) * S, vx: rand(-8, 8) * S, vy: rand(6, 14) * S, rot: rand(0, TAU), life: 0, c: pick(['#c8743a', '#e0a050', '#a8552c', '#d9c27a']) });
    }
    ripple(x, waterTop, 50, true); ripple(x + 20 * S, waterTop, 30, true);
    Sound.note(panOf(x));
  }

  var EVENTS = {
    chest: { w: 3, run: function () { openChest(); } },
    loop: { w: 4, ok: function () { return !env.sleepy; }, run: function () { var f = pick(awakeFish()); if (f) { f.excite(4); f.loop(); f.happy = 1; Sound.sparkle(panOf(f.x)); } } },
    puff: { w: 2, run: function () { byKind('puffer').forEach(function (f) { f.inflate(); }); } },
    friends: { w: function () { return env.hol.valentine ? 8 : 3; }, ok: function () { return !env.sleepy && !friends; }, run: startFriends },
    dash: { w: 2, ok: function () { return !env.sleepy; }, run: function () { schools.forEach(function (s) { s.dash = 5; s.retarget = 0; }); } },
    floater: { w: 3, run: function () { floaters.push(new Floater(seasonalFloater())); } },
    duck: { w: 0.8, run: function () { floaters.push(new Floater('duck')); } },
    bottle: { w: 0.4, run: function () { floaters.push(new Floater('bottle')); } },
    whale: { w: 0.6, ok: function () { return !whale; }, run: function () { whale = new Whale(); Sound.whale(); } },
    turtle: { w: 0.9, ok: function () { return !turtle && !env.night; }, run: function () { turtle = new Turtle(); } },
    ring: { w: 2, run: function () { rings.push({ x: bubbler.x, y: bubbler.y, r: 6 * S, life: 0 }); Sound.bloop(panOf(bubbler.x)); } },
    crab: { w: 2, run: function () { crab.dance = 4; } },
    party: { w: 1.2, ok: function () { return !env.sleepy; }, run: function () { awakeFish().forEach(function (f, i) { f.excite(3 + i * 0.1); if (chance(0.4)) f.loop(); }); Sound.sparkle(0); } },
    seahorses: { w: 1.5, run: function () { seahorses.forEach(function (s, i) { setTimeout(function () { s.hop = 1; s.happy = 1; heart(s.x, s.y - s.radius()); }, i * 500); }); Sound.chime(0); } },
    rain: { w: function () { return env.season === 'spring' || env.season === 'autumn' ? 1.4 : env.season === 'summer' ? 0.7 : 0; }, ok: function () { return !raining; }, run: function () { raining = rand(50, 90); } },
    snow: { w: function () { return env.season === 'winter' ? 3 : 0; }, run: function () { snowT = rand(60, 120); } },
    bloom: { w: 3, ok: function () { return env.light < 0.3; }, run: function () { bloom = 18; Sound.sparkle(0); } },
    rainbow: { w: 1.5, ok: function () { return env.light > 0.8 && !raining && !rainbow; }, run: function () { rainbow = { t: 0, x: rand(0.2, 0.7) * W }; } },
    fry: { w: function () { return env.season === 'spring' ? 2 : 0.3; }, ok: function () { return !env.sleepy && !fishes.some(function (f) { return f.kind === 'fry'; }); }, run: spawnFry },
    zoomies: { w: 1.5, ok: function () { return !env.sleepy; }, run: function () { var f = pick(awakeFish()); if (f) { f.excite(6); say('zoom!', f.x, f.y - f.radius() - 8, false, 14); } } }
  };
  function weightOf(e) { return typeof e.w === 'function' ? e.w() : e.w; }
  function runEvent(name) {
    if (!name) {
      var keys = Object.keys(EVENTS).filter(function (k) { var e = EVENTS[k]; return weightOf(e) > 0 && (!e.ok || e.ok()); });
      var tot = keys.reduce(function (a, k) { return a + weightOf(EVENTS[k]); }, 0), r = Math.random() * tot;
      for (var i = 0; i < keys.length; i++) { r -= weightOf(EVENTS[keys[i]]); if (r <= 0) { name = keys[i]; break; } }
      if (!name) name = keys[keys.length - 1];
    }
    if (EVENTS[name]) EVENTS[name].run();
    return name;
  }
  function openChest() {
    if (chest.openT >= 0) return;
    chest.openT = 0; Sound.creak(panOf(chest.x));
  }
  function startFriends() {
    var pool = awakeFish().filter(function (f) { return !f.school && f.kind !== 'puffer'; });
    if (pool.length < 2) return;
    var a = pick(pool), b = pick(pool.filter(function (f) { return f !== a; }));
    friends = { a: a, b: b, t: 0, mx: clamp((a.x + b.x) / 2, W * 0.2, W * 0.8), my: clamp((a.y + b.y) / 2, waterTop + 80 * S, sandTop - 80 * S) };
  }
  function updateFriends(dt) {
    var fr = friends; fr.t += dt;
    var d = 26 * S;
    [fr.a, fr.b].forEach(function (f, i) { f.mood = 'curious'; f.moodT = 1; f.tx = fr.mx + (i ? d : -d); f.ty = fr.my; f.retarget = 9; });
    var close = Math.abs(fr.a.x - fr.b.x) < 80 * S && Math.abs(fr.a.y - fr.b.y) < 40 * S;
    if (close && fr.t > 1.5 && !fr.met) {
      fr.met = fr.t;
      fr.a.faceT = fr.a.x < fr.b.x ? 1 : -1; fr.b.faceT = -fr.a.faceT;
      heart((fr.a.x + fr.b.x) / 2, Math.min(fr.a.y, fr.b.y) - 18 * S, 12); heart((fr.a.x + fr.b.x) / 2 + 10 * S, Math.min(fr.a.y, fr.b.y) - 8 * S, 8);
      fr.a.happy = fr.b.happy = 1; Sound.chime(panOf(fr.mx));
    }
    if ((fr.met && fr.t - fr.met > 3) || fr.t > 14) {
      fr.a.mood = fr.b.mood = 'chill'; fr.a.retarget = fr.b.retarget = 0;
      friends = null;
    }
  }
  function spawnFry() {
    var parent = pick(byKind('goldfish').concat(byKind('guppy')));
    if (!parent) return;
    for (var i = 0; i < 6; i++) {
      var f = new Fish('fry');
      f.follow = parent; f.off = [rand(0, 1), rand(-1, 1)]; f.x = parent.x + rand(-20, 20) * S; f.y = parent.y + rand(-15, 15) * S; f.z = parent.z; f.life = rand(100, 140);
      fishes.push(f);
    }
    say('babies!', parent.x, parent.y - 30 * S, false, 14);
  }
  function firework() {
    var x = rand(0.12, 0.88) * W, y = rand(waterTop + H * 0.04, H * 0.32), col = pick([GLOW.gold, GLOW.pink, GLOW.cyan, GLOW.green, GLOW.red, GLOW.violet]);
    for (var i = 0; i < 26; i++) { var an = i / 26 * TAU, sp = rand(50, 80) * S; spark(x, y, col, rand(3, 5), Math.cos(an) * sp, Math.sin(an) * sp, rand(1.4, 2.2)); }
    flashes.push({ x: x, y: y, col: col, life: 0.8 });
    Sound.pop(panOf(x));
  }
  var flashes = [];

  /* =============================================================== update */

  var envTimer = 0, nextEvent = 14, lastFeedKey = store.get('fed', ''), lastHatDay = -1;

  function update(dt) {
    T += dt;
    envTimer -= dt;
    rainDim += ((raining > 0 ? 1 : 0) - rainDim) * Math.min(1, dt * 0.2);
    if (envTimer <= 0) {
      updateEnv(); envTimer = 1;
      if (env.day !== lastHatDay) { lastHatDay = env.day; applyHats(); }
      var slot = env.hour >= 8 && env.hour < 8.1 ? 'am' : env.hour >= 18 && env.hour < 18.1 ? 'pm' : null;
      if (slot) {
        var key = env.date.toDateString() + slot;
        if (key !== lastFeedKey) { lastFeedKey = key; store.set('fed', key); feed(); say(slot === 'am' ? 'breakfast!' : 'dinner time!', W / 2, waterTop + 60 * S, false, 18); }
      }
    }
    backTimer -= dt;
    if (backTimer <= 0) { buildBack(); backTimer = 4; }
    Sound.tick();

    if (T > nextEvent) { runEvent(); nextEvent = T + (env.sleepy ? rand(40, 90) : rand(22, 60)); }

    var i;
    for (i = 0; i < schools.length; i++) schools[i].update(dt);
    for (i = fishes.length - 1; i >= 0; i--) { fishes[i].update(dt); if (fishes[i].life <= 0) fishes.splice(i, 1); }
    for (i = 0; i < schools.length; i++) for (var k = 0; k < schools[i].members.length; k++) schools[i].members[k].update(dt);
    for (i = 0; i < jellies.length; i++) jellies[i].update(dt);
    for (i = 0; i < seahorses.length; i++) seahorses[i].update(dt);
    crab.update(dt);
    if (turtle && turtle.update(dt)) turtle = null;
    if (whale && whale.update(dt)) whale = null;
    if (friends) updateFriends(dt);

    bubbler.t -= dt;
    if (bubbler.t <= 0) {
      bubbler.t = rand(0.12, 0.3);
      if (env.hol.valentine && chance(0.04)) heart(bubbler.x, bubbler.y, 7);
      else bubble(bubbler.x + rand(-2, 2) * S, bubbler.y, rand(1.5, 3.4));
      if (chance(0.05)) Sound.bubble(panOf(bubbler.x));
    }

    // seasonal / weather ambience
    floaterT -= dt;
    if (floaterT <= 0) {
      var s = env.season;
      floaterT = s === 'spring' ? rand(8, 18) : s === 'autumn' ? rand(12, 28) : rand(40, 90);
      if (s !== 'winter' && floaters.length < 14) { var nn = s === 'spring' ? (1 + (Math.random() * 3) | 0) : 1; for (var q = 0; q < nn; q++) floaters.push(new Floater(seasonalFloater())); }
    }
    for (i = floaters.length - 1; i >= 0; i--) if (floaters[i].update(dt)) removeAt(floaters, i);
    if (raining > 0) raining -= dt;
    if (snowT > 0) snowT -= dt;
    var snowRate = env.season === 'winter' ? (snowT > 0 ? 9 : env.month === 12 || env.month === 1 ? 0.5 : 0) : 0;
    if (snowRate && chance(dt * snowRate) && air.length < 120) air.push({ type: 'snow', x: rand(0, W), y: rand(-5, waterTop * 0.5), vy: rand(10, 20) * S, ph: rand(0, TAU), r: rand(1.2, 2.6) * S, melt: 0 });
    if (rainDim > 0.2 && raining > 0 && air.length < 120) for (var rr = 0; rr < 2; rr++) if (chance(dt * 14)) air.push({ type: 'rain', x: rand(0, W), y: rand(-10, 0), vy: rand(220, 300) * S, ph: 0, r: 1, melt: 0 });
    for (i = air.length - 1; i >= 0; i--) {
      var a = air[i];
      if (a.melt > 0) { a.melt -= dt; if (a.melt <= 0) removeAt(air, i); continue; }
      a.y += a.vy * dt;
      if (a.type === 'snow') a.x += Math.sin(T * 1.5 + a.ph) * 10 * S * dt;
      if (a.y >= surfY(a.x)) {
        if (a.type === 'rain') { ripple(a.x, surfY(a.x), rand(14, 24), true); if (chance(0.15)) Sound.drip(panOf(a.x)); if (chance(0.3)) bubble(a.x, surfY(a.x) + 8 * S, 1.2); removeAt(air, i); }
        else { a.melt = 2.5; a.y = surfY(a.x); }
      }
    }

    // holidays
    if (env.hol.newyear) {
      var midnight = (env.month === 12 && env.hour >= 23.5) || (env.month === 1 && env.hour < 1);
      fireworksT -= dt;
      if (fireworksT <= 0) { fireworksT = midnight ? rand(0.8, 2) : rand(25, 60); if (midnight || env.light < 0.4) firework(); }
    }
    for (i = flashes.length - 1; i >= 0; i--) { flashes[i].life -= dt; if (flashes[i].life <= 0) removeAt(flashes, i); }

    if (rainbow) { rainbow.t += dt; if (rainbow.t > 16) rainbow = null; }
    if (bloom > 0) bloom -= dt;

    // plankton: only really visible in the dark; brightens near fish
    if (env.light < 0.45) {
      for (i = 0; i < plankton.length; i++) {
        var p = plankton[i];
        p.x += (Math.sin(T * 0.1 + p.ph) * 0.004 + (bloom > 0 ? Math.cos(T * 0.3 + p.y * 6) * 0.01 : 0)) * dt;
        p.y += Math.cos(T * 0.13 + p.ph) * 0.003 * dt;
        if (p.x < 0) p.x += 1; if (p.x > 1) p.x -= 1;
        p.b = Math.max(0, p.b - dt * 0.6);
        if ((i + Math.floor(T * 10)) % 6 === 0) {
          var px = p.x * W, py = waterTop + p.y * (sandTop - waterTop);
          for (var f = 0; f < fishes.length; f++) { var fi = fishes[f]; if (fi.alpha > 0.5 && Math.abs(fi.x - px) < 40 * S && Math.abs(fi.y - py) < 40 * S) { p.b = 1; break; } }
        }
      }
    }

    // particles
    for (i = bubbles.length - 1; i >= 0; i--) {
      var b = bubbles[i];
      b.y -= (16 * S + b.r * 6) * dt;
      b.x += Math.cos(T * 2.4 + b.ph) * b.w * dt;
      if (b.y < surfY(b.x) + b.r) { if (b.big || chance(0.15)) ripple(b.x, surfY(b.x), 10 + b.r * 2, true); removeAt(bubbles, i); }
    }
    for (i = food.length - 1; i >= 0; i--) {
      var fd = food[i];
      fd.life += dt; fd.vx *= 1 - Math.min(1, dt); fd.x += fd.vx * dt;
      var floor = sandY(fd.x) - 2 * S;
      if (fd.y < floor) { fd.y += (fd.vy + Math.sin(T * 2 + fd.rot) * 4 * S) * dt; fd.rot += dt; }
      if (fd.life > 35) removeAt(food, i);
    }
    for (i = sparks.length - 1; i >= 0; i--) {
      var sp = sparks[i];
      sp.life -= dt; sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vx *= 1 - Math.min(1, dt * 1.5); sp.vy = sp.vy * (1 - Math.min(1, dt * 1.5)) + 8 * S * dt;
      if (sp.life <= 0) removeAt(sparks, i);
    }
    for (i = hearts.length - 1; i >= 0; i--) { var h = hearts[i]; h.life -= dt; h.y -= 18 * S * dt; h.x += Math.sin(T * 3 + h.ph) * 10 * S * dt; if (h.life <= 0) removeAt(hearts, i); }
    for (i = texts.length - 1; i >= 0; i--) { var tx = texts[i]; tx.life -= dt; tx.y -= (tx.pill ? 4 : 12) * S * dt; if (tx.life <= 0) texts.splice(i, 1); }
    for (i = ripples.length - 1; i >= 0; i--) { var rp = ripples[i]; rp.life += dt; rp.r += 40 * S * dt; if (rp.r > rp.max) removeAt(ripples, i); }
    for (i = rings.length - 1; i >= 0; i--) {
      var rg = rings[i]; rg.life += dt; rg.y -= 34 * S * dt; rg.r += 5 * S * dt; rg.x += Math.sin(T * 1.4) * 6 * S * dt;
      if (rg.y < waterTop + rg.r * 0.3) { ripple(rg.x, waterTop, 40, true); removeAt(rings, i); }
    }
  }

  /* ================================================================= draw */

  function byZ(a, b) { return a.z - b.z; }

  function drawRays() {
    var L = env.light * (env.season === 'summer' ? 1.25 : 1), moon = env.light < 0.2;
    if (moon) L = 0.35;
    if (L < 0.03) return;
    var col = moon ? [170, 195, 255] : mix([255, 252, 235], env.pal[0], 0.35);
    var g = c.createLinearGradient(0, waterTop, 0, sandTop);
    g.addColorStop(0, css(col, 0.13 * L)); g.addColorStop(0.7, css(col, 0.03 * L)); g.addColorStop(1, css(col, 0));
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = g;
    var n = moon ? 2 : 5;
    for (var i = 0; i < n; i++) {
      var x0 = W * ((i + 0.5) / n) + Math.sin(T * 0.05 + i * 2.1) * W * 0.05, w = W * (0.05 + (i % 3) * 0.025);
      c.globalAlpha = 0.6 + 0.4 * Math.sin(T * 0.35 + i * 1.7);
      c.beginPath(); c.moveTo(x0 - w * 0.5, waterTop); c.lineTo(x0 + w * 0.5, waterTop);
      c.lineTo(x0 + w * 1.3 - H * 0.22, sandTop); c.lineTo(x0 - w * 1.3 - H * 0.22, sandTop); c.closePath(); c.fill();
    }
    c.globalAlpha = 1;
    if (rainbow) {
      var ra = Math.sin(clamp(rainbow.t / 16, 0, 1) * Math.PI) * 0.16, rx = rainbow.x;
      var rcols = ['#ff5a5a', '#ffa64d', '#ffe866', '#66e08a', '#5ab4ff', '#9b7bff'];
      for (var k = 0; k < 6; k++) {
        c.fillStyle = rcols[k]; c.globalAlpha = ra;
        var o = k * 9 * S;
        c.beginPath(); c.moveTo(rx + o, waterTop); c.lineTo(rx + o + 9 * S, waterTop); c.lineTo(rx + o * 2.2 + 18 * S - H * 0.3, sandTop); c.lineTo(rx + o * 2.2 - H * 0.3, sandTop); c.closePath(); c.fill();
      }
      c.globalAlpha = 1;
    }
    if (!moon) {
      c.globalAlpha = 0.09 * L;
      var cs = glowSprites[GLOW.white];
      for (var j = 0; j < 12; j++) {
        var cx = ((j / 12 + Math.sin(T * 0.07 + j * 1.3) * 0.04) % 1) * W, cy = sandY(cx) + (6 + (j % 3) * 8) * S;
        c.drawImage(cs, cx - 50 * S, cy - 8 * S, 100 * S, 16 * S);
      }
      c.globalAlpha = 1;
    }
    c.globalCompositeOperation = 'source-over';
  }

  function drawSurface() {
    var x, p = env.pal, airCol = mix(mix(p[0], [255, 255, 255], 0.25 * env.light), [10, 18, 34], (1 - env.light) * 0.75);
    c.fillStyle = css(airCol);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0);
    for (x = W; x >= -8; x -= 12) c.lineTo(x, surfY(x));
    c.closePath(); c.fill();
    var g = c.createLinearGradient(0, waterTop, 0, waterTop + H * 0.06);
    g.addColorStop(0, 'rgba(255,255,255,' + (0.08 + 0.14 * env.light).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, waterTop - 3 * S, W, H * 0.06);
    c.strokeStyle = 'rgba(255,255,255,' + (0.25 + 0.35 * env.light).toFixed(3) + ')'; c.lineWidth = 1.5 * S;
    c.beginPath(); for (x = 0; x <= W + 12; x += 12) c[x ? 'lineTo' : 'moveTo'](x, surfY(x)); c.stroke();
    if (env.light > 0.4) {
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = (env.light - 0.4) * 0.5;
      var spr = glowSprites[GLOW.white];
      for (var i = 0; i < 9; i++) {
        var gx = ((i * 0.13 + T * 0.006 * (1 + i % 3)) % 1) * W, tw = Math.max(0, Math.sin(T * 1.3 + i * 2.7));
        c.drawImage(spr, gx - 18 * S * tw, surfY(gx) - 4 * S, 36 * S * tw + 1, 8 * S);
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
  }

  function heartPath(x, y, s) {
    c.beginPath(); c.moveTo(x, y + s * 0.35);
    c.bezierCurveTo(x - s * 1.1, y - s * 0.35, x - s * 0.45, y - s * 1.05, x, y - s * 0.45);
    c.bezierCurveTo(x + s * 0.45, y - s * 1.05, x + s * 1.1, y - s * 0.35, x, y + s * 0.35);
    c.closePath();
  }

  function draw() {
    var i, b;
    glows.length = 0;
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.drawImage(backCv, 0, 0, W, H);
    if (whale) whale.draw();
    drawRays();
    for (i = 0; i < plants.length; i++) if (plants[i].layer === 0) drawPlant(plants[i], 0.92);
    c.drawImage(sandCv, 0, sandTopY, W, H - sandTopY);
    for (i = 0; i < plants.length; i++) if (plants[i].layer === 1) drawPlant(plants[i], 1);
    if (env.hol.halloween) drawPumpkin();
    drawChest(lastDt);
    for (i = 0; i < floaters.length; i++) if (floaters[i].state !== 'float') floaters[i].draw();
    for (i = 0; i < food.length; i++) {
      var fd = food[i];
      c.fillStyle = fd.c; c.save(); c.translate(fd.x, fd.y); c.rotate(fd.rot); c.fillRect(-2.2 * S, -1.4 * S, 4.4 * S, 2.8 * S); c.restore();
    }
    crab.draw();

    drawList.length = 0;
    for (i = 0; i < fishes.length; i++) if (fishes[i].alpha > 0.01) drawList.push(fishes[i]);
    for (i = 0; i < schools.length; i++) for (var k = 0; k < schools[i].members.length; k++) drawList.push(schools[i].members[k]);
    for (i = 0; i < jellies.length; i++) drawList.push(jellies[i]);
    for (i = 0; i < seahorses.length; i++) drawList.push(seahorses[i]);
    if (turtle) drawList.push(turtle);
    drawList.sort(byZ);
    for (i = 0; i < drawList.length; i++) drawList[i].draw();
    c.globalAlpha = 1;

    for (i = 0; i < plants.length; i++) if (plants[i].layer === 2) drawPlant(plants[i], 1);

    // bubbles: one path for all of them
    if (bubbles.length) {
      c.beginPath();
      for (i = 0; i < bubbles.length; i++) { b = bubbles[i]; c.moveTo(b.x + b.r, b.y); c.arc(b.x, b.y, b.r, 0, TAU); }
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.fill();
      c.strokeStyle = 'rgba(225,245,255,0.55)'; c.lineWidth = Math.max(0.8, 0.9 * S); c.stroke();
      c.beginPath();
      for (i = 0; i < bubbles.length; i++) { b = bubbles[i]; if (b.r > 1.6 * S) { c.moveTo(b.x - b.r * 0.35 + b.r * 0.22, b.y - b.r * 0.35); c.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.22, 0, TAU); } }
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.fill();
    }
    for (i = 0; i < rings.length; i++) {
      var rg = rings[i], ra = clamp(1 - rg.life / 12, 0.2, 0.8);
      c.strokeStyle = 'rgba(235,250,255,' + ra.toFixed(3) + ')'; c.lineWidth = 3.5 * S;
      c.beginPath(); ell(rg.x, rg.y, rg.r * 2.2, rg.r * 0.55); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,' + (ra * 0.6).toFixed(3) + ')'; c.lineWidth = 1.2 * S;
      c.beginPath(); ell(rg.x, rg.y - rg.r * 0.18, rg.r * 1.8, rg.r * 0.3); c.stroke();
    }
    for (i = 0; i < ripples.length; i++) {
      var rp = ripples[i], al = (1 - rp.r / rp.max) * 0.5;
      c.strokeStyle = 'rgba(255,255,255,' + al.toFixed(3) + ')'; c.lineWidth = 1.2 * S;
      c.beginPath(); ell(rp.x, rp.y, rp.r, rp.flat ? rp.r * 0.22 : rp.r); c.stroke();
    }

    drawSurface();
    for (i = 0; i < floaters.length; i++) if (floaters[i].state === 'float') floaters[i].draw();
    for (i = 0; i < air.length; i++) {
      var a = air[i];
      if (a.type === 'rain') { c.strokeStyle = 'rgba(200,220,255,0.45)'; c.lineWidth = 1 * S; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a.x - 1 * S, a.y - 10 * S); c.stroke(); }
      else { c.fillStyle = 'rgba(255,255,255,' + (a.melt > 0 ? (a.melt / 2.5 * 0.8).toFixed(3) : '0.9') + ')'; c.beginPath(); c.arc(a.x, a.y, a.r, 0, TAU); c.fill(); }
    }
    if (env.hol.xmas) drawFairyLights();

    // night: multiply everything down, then let glowing things shine through
    if (env.light < 0.98 || rainDim > 0.05) {
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = css(env.overlay); c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'source-over';
    }
    if (env.light < 0.45) {
      var pv = (0.45 - env.light) / 0.45;
      for (i = 0; i < plankton.length; i++) {
        var p = plankton[i], tw = 0.5 + 0.5 * Math.sin(T * 1.3 + p.ph * 3);
        glow(p.x * W, waterTop + p.y * (sandTop - waterTop), (5 + p.b * 12 + (bloom > 0 ? 6 : 0)) * S, pv * (0.25 + tw * 0.3 + p.b * 0.6 + (bloom > 0 ? 0.35 : 0)), i % 5 === 0 ? GLOW.green : GLOW.cyan);
      }
    }
    for (i = 0; i < flashes.length; i++) glow(flashes[i].x, flashes[i].y, 160 * S * (1.2 - flashes[i].life), flashes[i].life * 0.5, flashes[i].col);

    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < glows.length; i += 5) {
      var gr = glows[i + 2];
      c.globalAlpha = clamp(glows[i + 3], 0, 1);
      c.drawImage(glowSprites[glows[i + 4]], glows[i] - gr, glows[i + 1] - gr, gr * 2, gr * 2);
    }
    for (i = 0; i < sparks.length; i++) {
      var sp = sparks[i], sa = clamp(sp.life / sp.max, 0, 1), ss = sp.s * (0.6 + sa * 0.6);
      c.globalAlpha = sa;
      c.drawImage(glowSprites[sp.col], sp.x - ss * 2, sp.y - ss * 2, ss * 4, ss * 4);
      c.fillStyle = '#fff';
      c.fillRect(sp.x - ss, sp.y - 0.5 * S, ss * 2, 1 * S); c.fillRect(sp.x - 0.5 * S, sp.y - ss, 1 * S, ss * 2);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';

    for (i = 0; i < hearts.length; i++) {
      var h = hearts[i], ha = clamp(h.life / h.max * 1.5, 0, 1);
      c.globalAlpha = ha; c.fillStyle = '#ff6f9a';
      heartPath(h.x, h.y, h.s * (1 + (1 - ha) * 0.3)); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.5)'; c.beginPath(); c.arc(h.x - h.s * 0.4, h.y - h.s * 0.4, h.s * 0.15, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;

    c.drawImage(vigCv, 0, 0, W, H);

    for (i = 0; i < texts.length; i++) {
      var t = texts[i], ta = clamp(Math.min(t.life / 0.8, (t.max - t.life) / 0.3), 0, 1);
      c.globalAlpha = ta;
      c.font = '600 ' + Math.round(t.size * S) + 'px Fredoka, "Avenir Next", -apple-system, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      var tx = clamp(t.x, 60 * S, W - 60 * S);
      if (t.pill) {
        var tw2 = c.measureText(t.s).width + 18 * S, th = t.size * S * 1.7;
        c.fillStyle = 'rgba(6,24,44,0.55)'; rrect(tx - tw2 / 2, t.y - th / 2, tw2, th, th / 2); c.fill();
        c.fillStyle = '#fff';
      } else c.fillStyle = 'rgba(255,255,255,0.85)';
      c.fillText(t.s, tx, t.y + 0.5);
    }
    c.globalAlpha = 1;
  }

  /* ============================================================ the loop */

  var lastTs = 0, lastDraw = 0, lastDt = 0.016, workAvg = 0, workN = 0, running = true;
  function tick(ts) {
    window.requestAnimationFrame(tick);
    if (!running) return;
    if (!lastTs) lastTs = ts;
    if (ts - lastDraw < 1000 / fps - 2) return;
    lastDraw = ts;
    var dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts; lastDt = dt;
    var t0 = performance.now();
    update(dt);
    draw();
    // If frames are heavy on this device, drop the pixel ratio a notch.
    workAvg += performance.now() - t0; workN++;
    if (workN >= 90) {
      var avg = workAvg / workN; workAvg = 0; workN = 0;
      if (avg > Math.min(26, 1000 / fps * 0.75) && DPR > 1.01) { dprCap = Math.max(1, DPR - 0.35); resize(); }
    }
  }

  function resize() {
    var oldW = W || window.innerWidth, oldH = H || window.innerHeight;
    W = window.innerWidth; H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, dprCap);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    S = clamp(Math.min(W, H) / 720, 0.55, 1.6);
    waterTop = Math.round(H * 0.085); sandTop = Math.round(H * 0.84);
    layout(); buildBack(); buildSand(); buildVignette();
    var sx = W / oldW, sy = H / oldH;
    var all = fishes.concat(jellies);
    schools.forEach(function (s) { s.x *= sx; s.y *= sy; s.tx *= sx; s.ty *= sy; all = all.concat(s.members); });
    all.forEach(function (e) { e.x *= sx; e.y *= sy; if (e.tx != null) { e.tx *= sx; e.ty *= sy; } });
    seahorses.forEach(function (s, i) { s.ax = W * (i ? 0.73 : 0.16); s.by = sandTop - s.byF * (sandTop - waterTop); });
    if (crab) crab.x = clamp(crab.x * sx, 0, W);
  }

  /* ================================================================== ui */

  var $ = function (id) { return document.getElementById(id); };
  var started = false, uiTimer = 0, clockOn = store.get('clock', '1') === '1';
  var controls = $('controls'), hud = $('hud');

  function showUI() {
    controls.className = 'controls show';
    document.body.classList.remove('idle');
    clearTimeout(uiTimer);
    uiTimer = setTimeout(function () { controls.className = 'controls'; document.body.classList.add('idle'); }, 5000);
  }
  function syncButtons() {
    $('btn-sound').setAttribute('aria-pressed', Sound.isOn() ? 'true' : 'false');
    $('btn-clock').setAttribute('aria-pressed', clockOn ? 'true' : 'false');
    hud.className = 'hud' + (clockOn ? '' : ' off');
  }
  var toastTimer = 0;
  function toast(msg) {
    var el = $('toast'); el.textContent = msg; el.className = 'toast show';
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.className = 'toast'; }, 5000);
  }
  function updateClock() {
    var d = env.date;
    var time;
    try { time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { time = d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
    $('time').textContent = time;
    var sub = env.season + ' · ' + phaseName(env.hour);
    if (env.hol.spooky) sub += ' · spooky'; else if (env.hol.santa) sub += ' · merry'; else if (env.hol.newyear) sub += ' · happy new year'; else if (env.hol.valentine) sub += ' · ♥';
    if (raining > 0) sub += ' · rain'; else if (snowT > 0) sub += ' · snow';
    $('sub').textContent = sub;
    // tiny drift so nothing sits on the same pixels all day
    var m = Math.floor(Date.now() / 600000);
    $('clock').style.transform = 'translate(' + ((m * 7) % 9 - 4) + 'px,' + ((m * 5) % 7 - 3) + 'px)';
  }

  function hitTest(x, y) {
    for (var i = drawList.length - 1; i >= 0; i--) {
      var e = drawList[i];
      if (e.alpha != null && e.alpha < 0.5) continue;
      var r = e.radius ? e.radius() : 20, dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy < r * r) return e;
    }
    var cy = crab.yPos();
    if (Math.abs(crab.x - x) < crab.radius() && Math.abs(cy - y) < crab.radius()) return crab;
    return null;
  }

  function onTap(x, y) {
    showUI();
    Sound.resume();
    if (!started) { start(); return; }
    var hit = hitTest(x, y);
    if (hit) { hit.tap(); return; }
    if (Math.abs(x - chest.x) < chest.w * 0.7 && Math.abs(y - chest.y - chest.h * 0.2) < chest.h) { openChest(); return; }
    if (y < waterTop + (sandTop - waterTop) * 0.15) { feed(x); return; }
    ripple(x, y, 44); ripple(x, y, 26);
    for (var i = 0; i < 3; i++) bubble(x + rand(-6, 6) * S, y, rand(1.5, 3));
    Sound.bubble(panOf(x));
    var near = 0;
    fishes.forEach(function (f) { var dx = f.x - x, dy = f.y - y; if (near < 4 && dx * dx + dy * dy < Math.pow(320 * S, 2) && !f.follow && f.alpha > 0.5) { f.curious(x, y); near++; } });
  }

  function start() {
    if (started) return;
    started = true;
    $('intro').className = 'intro gone';
    Sound.start();
    requestWake();
    var hol = env.hol;
    var greet = hol.spooky ? 'happy halloween' : hol.santa ? 'merry christmas' : hol.newyear ? 'happy new year' : hol.valentine ? 'happy valentine’s' : null;
    if (greet) setTimeout(function () { toast(greet); }, 1500);
  }

  var wakeLock = null;
  function requestWake() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }, function () { /* not allowed */ });
    } catch (e) { /* unsupported */ }
  }

  function pointFrom(e) { var t = e.changedTouches ? e.changedTouches[0] : e; return [t.clientX, t.clientY]; }
  var lastTouch = 0;
  document.addEventListener('touchstart', function (e) {
    if (e.target.closest && e.target.closest('button')) return;
    lastTouch = Date.now();
    var p = pointFrom(e); onTap(p[0], p[1]);
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('mousedown', function (e) {
    if (Date.now() - lastTouch < 600) return;
    if (e.target.closest && e.target.closest('button')) return;
    onTap(e.clientX, e.clientY);
  });
  document.addEventListener('mousemove', function () { if (started) showUI(); });
  document.addEventListener('keydown', function (e) {
    if (!started) { start(); return; }
    if (e.key === 'e') runEvent();
    if (e.key === 'f') feed();
    if (e.key === 'm') { Sound.toggle(); syncButtons(); }
  });
  function bindBtn(id, fn) {
    var el = $(id), fire = function (e) { e.preventDefault(); e.stopPropagation(); if (!started) start(); fn(); syncButtons(); showUI(); };
    el.addEventListener('touchend', fire, { passive: false });
    el.addEventListener('click', function (e) { if (Date.now() - lastTouch < 600) return; fire(e); });
  }
  bindBtn('btn-sound', function () { Sound.toggle(); });
  bindBtn('btn-feed', function () { feed(); });
  bindBtn('btn-clock', function () { clockOn = !clockOn; store.set('clock', clockOn ? '1' : '0'); });

  document.addEventListener('visibilitychange', function () {
    running = !document.hidden;
    lastTs = 0;
    if (!document.hidden && started) { requestWake(); Sound.resume(); }
  });
  window.addEventListener('resize', function () { clearTimeout(resize._t); resize._t = setTimeout(resize, 150); });
  window.addEventListener('orientationchange', function () { setTimeout(resize, 300); });

  /* ================================================================ boot */

  updateEnv();
  resize();
  populate();
  // a few seconds of head start so things aren't all bunched up
  for (var w = 0; w < 60; w++) update(0.05);
  syncButtons();
  updateClock();
  setInterval(updateClock, 1000);
  if (Q.nointro != null) { $('intro').style.display = 'none'; started = true; }
  if (Q.event) setTimeout(function () { runEvent(Q.event); }, 1500);
  window.requestAnimationFrame(tick);
  window.tank = { event: runEvent, feed: feed, env: env, events: Object.keys(EVENTS), fish: function () { return fishes; },
    step: function (sec) { for (var k = 0; k < sec * 30; k++) update(1 / 30); draw(); } };
})();
