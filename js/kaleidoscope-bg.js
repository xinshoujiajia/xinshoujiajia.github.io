(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var HALF_PI = Math.PI / 2;
  var WEDGE = Math.PI / 4;
  var R0 = 0.035;

  var GEO = {
    octDelta: 0.025,
    petPow: 1.5,
    petEps: 0.08,
    petRho: 0.30
  };
  var GEO_PET_GN = Math.pow(1 + GEO.petEps * GEO.petEps, GEO.petPow * 0.5);

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var TB = 8192, TBM = TB - 1, TBK = TB / TAU;
  var COS = new Float32Array(TB), SIN = new Float32Array(TB);
  for (var ti = 0; ti < TB; ti++) {
    var ta = ti * TAU / TB;
    COS[ti] = Math.cos(ta);
    SIN[ti] = Math.sin(ta);
  }

  function buildParams(seed) {
    var rng = mulberry32(seed);
    var R = function (a, b) { return a + (b - a) * rng(); };
    var RI = function (a, b) { return Math.floor(R(a, b + 1)); };
    var SGN = function () { return rng() < 0.5 ? -1 : 1; };

    var P = { seed: seed >>> 0 };

    var kap = R(4.5, 5.2);
    P.kappa = kap;
    P.modes = [
      { n: 0, k: kap,     w: 0.50, ph: R(0, TAU),
        f: SGN() * R(0.16, 0.34), a: R(0.35, 0.95), g: R(0.06, 0.19), p: R(0, TAU),
        br: 0.16, bf: R(0.25, 0.55), bp: R(0, TAU), br2: 0.06, bf2: R(0.60, 0.95), bp2: R(0, TAU) },
      { n: 1, k: kap,     w: 0.78, ph: R(0, TAU),
        f: SGN() * R(0.28, 0.62), a: R(0.45, 1.25), g: R(0.06, 0.21), p: R(0, TAU),
        br: 0.22, bf: R(0.32, 0.62), bp: R(0, TAU), br2: 0.08, bf2: R(0.66, 1.05), bp2: R(0, TAU) },
      { n: 2, k: 2 * kap, w: 0.42, ph: R(0, TAU),
        f: SGN() * R(0.40, 0.85), a: R(0.5, 1.4), g: R(0.07, 0.24), p: R(0, TAU),
        br: 0.26, bf: R(0.36, 0.68), bp: R(0, TAU), br2: 0.09, bf2: R(0.72, 1.12), bp2: R(0, TAU) },
      { n: 3, k: 3 * kap, w: 0.20, ph: R(0, TAU),
        f: SGN() * R(0.48, 0.98), a: R(0.55, 1.5), g: R(0.08, 0.26), p: R(0, TAU),
        br: 0.30, bf: R(0.40, 0.74), bp: R(0, TAU), br2: 0.10, bf2: R(0.78, 1.20), bp2: R(0, TAU) }
    ];

    function makeWaves(n, kmin, kmax, ampFn, fLo, fHi) {
      var W = { n: n, kx: new Float32Array(n), ky: new Float32Array(n),
                a: new Float32Array(n), ph: new Float32Array(n),
                f: new Float32Array(n), ma: new Float32Array(n),
                mf: new Float32Array(n), mp: new Float32Array(n) };
      for (var i = 0; i < n; i++) {
        var ang = R(0, TAU), k = R(kmin, kmax);
        W.kx[i] = k * Math.cos(ang);
        W.ky[i] = k * Math.sin(ang);
        W.a[i] = ampFn(k) * SGN();
        W.ph[i] = R(0, TAU);
        W.f[i] = SGN() * R(fLo, fHi);
        W.ma[i] = R(0.5, 1.5);
        W.mf[i] = R(0.05, 0.22);
        W.mp[i] = R(0, TAU);
      }
      return W;
    }

    P.tex = makeWaves(5, 4.2, 14.0, function (k) { return 1.25 / k; }, 0.38, 1.85);

    P.warp = makeWaves(3, 1.7, 4.2, function (k) { return 0.9 / k; }, 0.30, 1.10);

    P.blob = makeWaves(2, 0.9, 1.7, function () { return 0.55; }, 0.16, 0.62);

    P.sweepA = R(0.40, 0.54);
    P.sweepF1 = R(0.40, 0.62); P.sweepF2 = P.sweepF1 * R(1.58, 1.76);
    P.sweepP1 = R(0, TAU); P.sweepP2 = R(0, TAU);
    P.spacing = R(0.38, 0.44);
    P.spF1 = R(0.26, 0.44); P.spF2 = P.spF1 * R(1.60, 1.85);
    P.spP1 = R(0, TAU); P.spP2 = R(0, TAU);
    P.warpGain = R(0.12, 0.155);
    P.warpF1 = R(0.34, 0.56); P.warpF2 = P.warpF1 * R(1.55, 1.80);
    P.warpP1 = R(0, TAU); P.warpP2 = R(0, TAU);
    P.envBase = R(0.86, 0.96);
    P.envAmp = R(0.34, 0.44);
    P.envF1 = R(0.55, 0.85); P.envF2 = P.envF1 * R(1.58, 1.75);
    P.envP1 = R(0, TAU); P.envP2 = R(0, TAU);

    P.geo = {
      oct: {
        w: R(0.46, 0.68),
        ph: R(0, TAU),
        f: SGN() * R(0.12, 0.26), a: R(0.35, 0.95), g: R(0.05, 0.15), p: R(0, TAU),
        af1: R(0.18, 0.36), af2: R(0.32, 0.62), ap1: R(0, TAU), ap2: R(0, TAU),
        w0: R(0.55, 0.72),
        k: R(10, 13)
      },
      pet: {
        w: R(0.50, 0.74),
        ph: R(0, TAU),
        f: SGN() * R(0.16, 0.32), a: R(0.35, 1.0), g: R(0.05, 0.16), p: R(0, TAU),
        af1: R(0.20, 0.40), af2: R(0.36, 0.66), ap1: R(0, TAU), ap2: R(0, TAU),
        w0: R(0.55, 0.72),
        k: R(13, 17)
      }
    };

    P.nScale = R(0.52, 0.74);
    var ns = P.nScale, kk;

    for (kk = 0; kk < P.modes.length; kk++) P.modes[kk].w *= ns;

    function lattice(o) {
      var rings = [], r = o.r0 / o.q, j, n, wf;
      for (j = 0; r < 2.35; j++, r *= o.q) {
        n = r < 0.26 ? 8 : r < 0.62 ? 16 : r < 1.20 ? 24 : 32;
        if (n > o.maxN) n = o.maxN;
        wf = R(0.40, 0.90);
        rings.push({
          r: r, n: n, d: n >> 3, ph: (j & 1) ? Math.PI / n : 0,
          dl: R(0.016, 0.052), df: R(0.34, 0.80), dp: R(0, TAU),
          wf: wf, wk: wf * R(1.58, 1.78), wp: R(0, TAU), wpp: R(0, TAU),
          sz: o.size0 + o.sizeR * r, br: R(0.72, 1.0)
        });
      }
      o.rings = rings;
      o.brF2 = o.brF1 * R(1.58, 1.78);
      return o;
    }

    P.stars = lattice({
      q: R(1.36, 1.46), r0: R(0.21, 0.255), pair: true,
      size0: 0.0062, sizeR: 0.0042, maxN: 32,
      brA: R(0.36, 0.48), brF1: R(0.17, 0.27), brP1: R(0, TAU), brP2: R(0, TAU)
    });

    P.motes = lattice({
      q: R(1.20, 1.30), r0: R(0.085, 0.12), pair: false,
      size0: 0.0022, sizeR: 0.0016, maxN: 32,
      brA: R(0.28, 0.40), brF1: R(0.13, 0.21), brP1: R(0, TAU), brP2: R(0, TAU)
    });

    P.pal = {
      h: R(0.52, 0.80),
      d1: SGN() * R(0.02, 0.09),
      d2: SGN() * R(0.03, 0.11),
      s0: R(0.86, 1.0), s1: R(0.72, 0.92), s2: R(0.55, 0.75),
      s3: R(0.34, 0.52), s4: R(0.14, 0.28),
      amp: R(0.040, 0.120),
      hk: R(1.2, 3.2), hp: R(0, TAU),
      driftA: R(0.30, 0.55),
      df1: R(0.16, 0.30), df2: 1, dp1: R(0, TAU), dp2: R(0, TAU)
    };
    P.pal.df2 = P.pal.df1 * R(1.58, 1.78);

    P.seedStr = P.seed.toString(16).toUpperCase().padStart(8, '0').slice(-6);
    return P;
  }

  var PAL_N = 16, PAL_LAST = PAL_N - 1;

  function h2(p, q, t) {
    if (t < 0) t += 1; else if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 0.5) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hsl2rgb(h, s, l, out, o) {
    h = h - Math.floor(h);
    if (l <= 0) { out[o] = out[o + 1] = out[o + 2] = 0; return; }
    if (l >= 1) { out[o] = out[o + 1] = out[o + 2] = 255; return; }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    out[o] = (h2(p, q, h + 1 / 3) * 255 + 0.5) | 0;
    out[o + 1] = (h2(p, q, h) * 255 + 0.5) | 0;
    out[o + 2] = (h2(p, q, h - 1 / 3) * 255 + 0.5) | 0;
  }

  function buildPalette(P) {
    var pal = P.pal, lut = new Uint8Array((PAL_N + 1) * 256 * 3);
    var stops = [
      [0.00, 0, pal.s0, 0.038],
      [0.18, pal.d1 * 0.45, pal.s1, 0.300],
      [0.42, pal.d1, pal.s2, 0.500],
      [0.66, pal.d1 + pal.d2 * 0.5, pal.s3, 0.730],
      [0.86, pal.d1 + pal.d2, pal.s4, 0.895],
      [1.00, pal.d1 + pal.d2, 0.06, 1.000]
    ];
    var hr = new Float32Array(256), sa = new Float32Array(256), li = new Float32Array(256);
    for (var q = 0; q < 256; q++) {
      var t = q / 255, j = 0;
      while (j < stops.length - 2 && t > stops[j + 1][0]) j++;
      var A = stops[j], B = stops[j + 1], f = (t - A[0]) / (B[0] - A[0]);
      if (f < 0) f = 0; else if (f > 1) f = 1;
      hr[q] = A[1] + (B[1] - A[1]) * f;
      sa[q] = A[2] + (B[2] - A[2]) * f;
      li[q] = A[3] + (B[3] - A[3]) * f;
    }
    for (var k = 0; k < PAL_N; k++) {
      var sh = (k / PAL_LAST * 2 - 1) * pal.amp;
      for (q = 0; q < 256; q++) {
        hsl2rgb(pal.h + hr[q] + sh, sa[q], li[q], lut, (k * 256 + q) * 3);
      }
    }
    lut.copyWithin(PAL_N * 768, PAL_LAST * 768, PAL_N * 768);
    return lut;
  }

  var MS_TABLE = [
    '', 'LB', 'BR', 'LR', 'TR', '', 'TB', 'TL',
    'TL', 'TB', '', 'TR', 'LR', 'BR', 'LB', ''
  ];

  function traceIsolines(gw, gh, val, level, x0, y0, dx, dy, cache) {
    var n = gw * gh;
    var hPt = cache.hPt, vPt = cache.vPt, px = cache.px, py = cache.py;
    if (!hPt || hPt.length !== n) {
      cache.hPt = hPt = new Int32Array(n);
      cache.vPt = vPt = new Int32Array(n);
      cache.px = px = []; cache.py = py = [];
    } else {
      hPt.fill(-1); vPt.fill(-1); px.length = 0; py.length = 0;
    }

    function hEdge(ix, iy) {
      var id = hPt[iy * gw + ix];
      if (id >= 0) return id;
      var a = val[iy * gw + ix], b = val[iy * gw + ix + 1];
      var t = (level - a) / (b - a);
      px.push(x0 + (ix + t) * dx); py.push(y0 + iy * dy);
      id = px.length - 1; hPt[iy * gw + ix] = id;
      return id;
    }
    function vEdge(ix, iy) {
      var id = vPt[iy * gw + ix];
      if (id >= 0) return id;
      var a = val[iy * gw + ix], c = val[(iy + 1) * gw + ix];
      var t = (level - a) / (c - a);
      px.push(x0 + ix * dx); py.push(y0 + (iy + t) * dy);
      id = px.length - 1; vPt[iy * gw + ix] = id;
      return id;
    }

    var adj = cache.adj || (cache.adj = new Map());
    adj.clear();
    function link(u, v) {
      var l = adj.get(u); if (!l) { l = []; adj.set(u, l); } l.push(v);
      var m = adj.get(v); if (!m) { m = []; adj.set(v, m); } m.push(u);
    }

    for (var iy = 0; iy < gh - 1; iy++) {
      for (var ix = 0; ix < gw - 1; ix++) {
        var p = iy * gw + ix;
        var a = val[p], b = val[p + 1], c = val[p + gw], d = val[p + gw + 1];
        var idx = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (d > level ? 2 : 0) | (c > level ? 1 : 0);
        if (idx === 0 || idx === 15) continue;

        var pairs;
        if (idx === 5) pairs = ((a + b + c + d) * 0.25 > level) ? 'TL,BR' : 'TR,LB';
        else if (idx === 10) pairs = ((a + b + c + d) * 0.25 > level) ? 'TR,LB' : 'TL,BR';
        else pairs = MS_TABLE[idx];
        if (!pairs) continue;

        var E = {};
        for (var s = 0; s < pairs.length; s += 3) {
          var e1 = pairs.charAt(s), e2 = pairs.charAt(s + 1);
          var u = E[e1], v = E[e2];
          if (u === undefined) {
            u = e1 === 'T' ? hEdge(ix, iy) : e1 === 'B' ? hEdge(ix, iy + 1)
              : e1 === 'L' ? vEdge(ix, iy) : vEdge(ix + 1, iy);
            E[e1] = u;
          }
          if (v === undefined) {
            v = e2 === 'T' ? hEdge(ix, iy) : e2 === 'B' ? hEdge(ix, iy + 1)
              : e2 === 'L' ? vEdge(ix, iy) : vEdge(ix + 1, iy);
            E[e2] = v;
          }
          link(u, v);
        }
      }
    }

    var loops = cache.loops || (cache.loops = []);
    loops.length = 0;
    var used = cache.used || (cache.used = new Set());
    used.clear();
    var BIG = 1 << 24;
    var key = function (u, v) { return u < v ? u * BIG + v : v * BIG + u; };

    adj.forEach(function (lst, start) {
      for (var k = 0; k < lst.length; k++) {
        var nb = lst[k];
        if (used.has(key(start, nb))) continue;
        var pts = [start];
        used.add(key(start, nb));
        var cur = nb, guard = 0;
        while (cur !== start && guard++ < 1e6) {
          pts.push(cur);
          var cands = adj.get(cur), next = -1;
          if (cands) {
            for (var q = 0; q < cands.length; q++) {
              if (!used.has(key(cur, cands[q]))) { next = cands[q]; break; }
            }
          }
          if (next < 0) break;
          used.add(key(cur, next));
          cur = next;
        }
        loops.push({ pts: pts, closed: cur === start });
      }
    });
    return loops;
  }

  var TUNE = {
    wCore: 0.95, wHalo: 2.6, wBloom: 8.0,
    gRidge: 1.30, gHalo: 0.26, gBloom: 0.06,
    gBand: 0.12, gVeil: 0.55, gCore: 0.30,
    beltMin: 0.25, beltSpan: 0.75, beltOff: 0.35, beltK: 0.95,
    veilCap: 0.40,
    filmK: 1.90, preGain: 1.25, amb: 0.008,
    geoGain: 1.2,
    dotR: 0.006, dotA: 0.55,
    starGain: 1.0, moteGain: 1.0
  };

  function Engine(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });

    this.opts = Object.assign({
      seed: 20250607,
      loopSeconds: 24,
      autoQuality: true,
      grain: true,
      color: true,
      vector: true,
      interactive: true
    }, opts || {});

    this.fieldCanvas = document.createElement('canvas');
    this.fctx = this.fieldCanvas.getContext('2d');

    this.P = null;
    this.K = {};
    this.maps = null;
    this.pal = null;
    this.msCache = {};

    this.time = 0;
    this.playing = false;
    this.lastNow = 0;
    this.raf = 0;
    this.quality = 1;

    this.pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false, last: -1e9 };

    this.stats = { fps: 0, ms: 0, rasterW: 0, rasterH: 0, quality: 1, loops: 0 };
    this.onStats = null;

    this._frameMs = 0; this._frames = 0; this._statT = 0;

    this._frame = this._frame.bind(this);
    this._onResize = this._onResize.bind(this);

    this.resize();
    this.setSeed(this.opts.seed);
    if (this.opts.interactive) this._bindPointer();
  }

  Engine.prototype.setSeed = function (seed) {
    this.opts.seed = (seed >>> 0) || 1;
    this.P = buildParams(this.opts.seed);
    this.pal = buildPalette(this.P);
    this.update(this.time);
  };

  Engine.prototype.reseed = function () {
    var s = ((Math.random() * 0xFFFFFF) | 0) || 7;
    this.setSeed(s);
    return s;
  };

  Engine.prototype.resize = function () {
    var cv = this.canvas;
    var cssW = cv.clientWidth || global.innerWidth || 1280;
    var cssH = cv.clientHeight || global.innerHeight || 720;
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    if (cssW * dpr > 2300) dpr = 2300 / cssW;

    var W = Math.max(2, Math.round(cssW * dpr));
    var H = Math.max(2, Math.round(cssH * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }

    this.cw = W; this.ch = H; this.dpr = dpr;
    this.unit = Math.min(W, H) / 2;
    this.aspect = W / H;

    var rw = Math.round(clamp(W * 0.36 * this.quality, 220, 600));
    var rh = Math.max(2, Math.round(rw * H / W));
    if (this.rw !== rw || this.rh !== rh) {
      this.rw = rw; this.rh = rh;
      this.fieldCanvas.width = rw;
      this.fieldCanvas.height = rh;
      this.fieldImg = this.fctx.createImageData(rw, rh);
      this._buildMaps();
    }
  };

  Engine.prototype._onResize = function () {
    this.resize();
    this.update(this.time);
  };

  Engine.prototype._buildMaps = function () {
    var rw = this.rw, rh = this.rh, N = rw * rh, aspect = this.aspect;
    var pfx = new Float32Array(N), pfy = new Float32Array(N);
    var pr = new Float32Array(N), plnr = new Float32Array(N), pinvr = new Float32Array(N);
    var pcs = new Float32Array(N * 8);
    var psm = new Float32Array(N), pcm = new Float32Array(N);
    var pmask = new Float32Array(N), pcore = new Float32Array(N);
    var pgrain = new Int8Array(N);

    var gOctS = new Float32Array(N), gOctDs = new Float32Array(N);
    var gPetS = new Float32Array(N), gPetDs = new Float32Array(N);
    var gPetE = new Float32Array(N), gPetEr = new Float32Array(N);
    var rng = mulberry32(0x9E3779B9);
    var dlt = GEO.octDelta, pp = GEO.petPow, pe = GEO.petEps;
    var invRho2 = 1 / (GEO.petRho * GEO.petRho);
    var p8 = Math.PI / 8;

    for (var iy = 0, i = 0; iy < rh; iy++) {
      var Y = (0.5 - (iy + 0.5) / rh) * 2;
      for (var ix = 0; ix < rw; ix++, i++) {
        var X = ((ix + 0.5) / rw - 0.5) * 2 * aspect;

        var th = Math.atan2(Y, X);
        var m = th % HALF_PI; if (m < 0) m += HALF_PI;
        if (m > WEDGE) m = HALF_PI - m;
        var r = Math.sqrt(X * X + Y * Y);
        pfx[i] = r * Math.cos(m);
        pfy[i] = r * Math.sin(m);
        pr[i] = r;
        plnr[i] = Math.log(r + R0);
        pinvr[i] = 1 / (r + R0);
        pcm[i] = Math.cos(m);
        psm[i] = Math.sin(m);
        for (var n = 1; n <= 3; n++) {
          pcs[i * 8 + n * 2] = Math.cos(4 * n * m);
          pcs[i * 8 + n * 2 + 1] = Math.sin(4 * n * m);
        }

        var mask = 1 / (1 + Math.pow(r / 0.92, 2.0));
        mask *= clamp((1.58 - r) / 0.48, 0, 1);
        pmask[i] = mask;
        pcore[i] = Math.exp(-(r / 0.20) * (r / 0.20));
        pgrain[i] = ((rng() * 7) | 0) - 3;

        var uu = m - p8;
        var sq = Math.sqrt(uu * uu + dlt * dlt);
        var dd = p8 - sq;
        gOctS[i] = Math.cos(dd);
        gOctDs[i] = Math.sin(dd) * uu / sq;

        var c4 = Math.cos(4 * m);
        var gg = c4 * c4 + pe * pe;
        var gp = Math.pow(gg, pp * 0.5);
        var rr0 = 0.42 + 0.58 * gp / GEO_PET_GN;
        var drr = 0.58 * (pp * 0.5) * (gp / gg) * (-4 * Math.sin(8 * m)) / GEO_PET_GN;
        gPetS[i] = 1 / rr0;
        gPetDs[i] = -drr / (rr0 * rr0);
        var ee = Math.exp(-r * r * invRho2);
        gPetE[i] = ee;
        gPetEr[i] = -2 * r * invRho2 * ee;
      }
    }
    this.maps = { pfx: pfx, pfy: pfy, pr: pr, plnr: plnr, pinvr: pinvr, pcs: pcs, pcm: pcm, psm: psm,
                  pmask: pmask, pcore: pcore, pgrain: pgrain,
                  gOctS: gOctS, gOctDs: gOctDs, gPetS: gPetS, gPetDs: gPetDs, gPetE: gPetE, gPetEr: gPetEr };
  };

  function dsin(f1, p1, f2, p2, t) {
    return 0.64 * Math.sin(f1 * t + p1) + 0.36 * Math.sin(f2 * t + p2);
  }

  function sstep(a, b, x) {
    var t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }

  function dotPath(ctx, th, r, rad) {
    var ci = (th * TBK) | 0;
    var x = COS[ci & TBM] * r, y = SIN[ci & TBM] * r;
    if (x < -2.4 || x > 2.4 || y < -1.3 || y > 1.3) return;
    ctx.moveTo(x + rad, y);
    ctx.arc(x, y, rad, 0, TAU);
  }

  Engine.prototype.update = function (t) {
    var P = this.P, K = this.K;

    var T = this.opts.loopSeconds, base = TAU / T;

    var pt = this.pointer;
    if ((global.performance || Date).now() - pt.last > 1400) { pt.tx = 0; pt.ty = 0; }
    pt.x += (pt.tx - pt.x) * 0.06;
    pt.y += (pt.ty - pt.y) * 0.06;

    var i, n;

    K.mph = K.mph || new Float32Array(P.modes.length);
    K.mw = K.mw || new Float32Array(P.modes.length);
    K.mk = K.mk || new Float32Array(P.modes.length);
    for (i = 0; i < P.modes.length; i++) {
      var md = P.modes[i];
      K.mk[i] = md.k;
      K.mph[i] = md.ph + md.f * base * t + md.a * Math.sin(md.g * base * t + md.p);
      K.mw[i] = md.w * (1 + md.br * Math.sin(md.bf * base * t + md.bp)
                          + md.br2 * Math.sin(md.bf2 * base * t + md.bp2));
    }

    var tx = P.tex;
    K.tph = K.tph || new Float32Array(tx.n);
    for (i = 0, n = tx.n; i < n; i++) {
      K.tph[i] = tx.ph[i] + tx.f[i] * base * t + tx.ma[i] * Math.sin(tx.mf[i] * base * t + tx.mp[i]);
    }
    var wp = P.warp;
    K.wph = K.wph || new Float32Array(wp.n);
    for (i = 0, n = wp.n; i < n; i++) {
      K.wph[i] = wp.ph[i] + wp.f[i] * base * t + wp.ma[i] * Math.sin(wp.mf[i] * base * t + wp.mp[i]);
    }
    var bl = P.blob;
    K.bph = K.bph || new Float32Array(bl.n);
    for (i = 0, n = bl.n; i < n; i++) {
      K.bph[i] = bl.ph[i] + bl.f[i] * base * t + bl.ma[i] * Math.sin(bl.mf[i] * base * t + bl.mp[i]);
    }

    var go = P.geo.oct, gq = P.geo.pet, gg = TUNE.geoGain;
    K.geoOctK = go.k; K.geoPetK = gq.k;
    K.geoOctPh = go.ph + go.f * base * t + go.a * Math.sin(go.g * base * t + go.p);
    K.geoPetPh = gq.ph + gq.f * base * t + gq.a * Math.sin(gq.g * base * t + gq.p);
    K.geoOctA = gg * go.w * (go.w0 + (1 - go.w0) * (0.5 + 0.5 * dsin(go.af1, go.ap1, go.af2, go.ap2, base * t)));
    K.geoPetA = gg * gq.w * (gq.w0 + (1 - gq.w0) * (0.5 + 0.5 * dsin(gq.af1, gq.ap1, gq.af2, gq.ap2, base * t)));

    K.sweep = P.sweepA * dsin(P.sweepF1, P.sweepP1, P.sweepF2, P.sweepP2, base * t) + pt.x * 0.26;

    K.invSp = 1 / (P.spacing * (1 + 0.055 * dsin(P.spF1, P.spP1, P.spF2, P.spP2, base * t)));

    K.warp = P.warpGain * (0.86 + 0.22 * dsin(P.warpF1, P.warpP1, P.warpF2, P.warpP2, base * t)) + pt.y * 0.035;

    var gn = 0.5 + 0.5 * dsin(P.envF1, P.envP1, P.envF2, P.envP2, base * t);
    K.gain = P.envBase + P.envAmp * gn;
    K.w0 = base;
    K.base = base;
    K.colorOff = P.pal.driftA * dsin(P.pal.df1, P.pal.dp1, P.pal.df2, P.pal.dp2, base * t);
  };

  Engine.prototype.renderField = function () {
    var P = this.P, K = this.K, M = this.maps;
    var W = this.rw, H = this.rh, N = W * H;
    var d = this.fieldImg.data;
    var PFX = M.pfx, PFY = M.pfy, PLNR = M.plnr, PCS = M.pcs, PCM = M.pcm, PSM = M.psm;
    var PMASK = M.pmask, PCORE = M.pcore, PG = M.pgrain, PINVR = M.pinvr, PR = M.pr;
    var GOS = M.gOctS, GODS = M.gOctDs, GPS = M.gPetS, GPDS = M.gPetDs, GPE = M.gPetE, GPER = M.gPetEr;
    var kOct = K.geoOctK, phOct = K.geoOctPh, aOct = K.geoOctA;
    var kPet = K.geoPetK, phPet = K.geoPetPh, aPet = K.geoPetA;

    var nT = P.tex.n, tKx = P.tex.kx, tKy = P.tex.ky, tA = P.tex.a, tPh = K.tph;
    var nW = P.warp.n, wKx = P.warp.kx, wKy = P.warp.ky, wA = P.warp.a, wPh = K.wph;
    var nB = P.blob.n, bKx = P.blob.kx, bKy = P.blob.ky, bA = P.blob.a, bPh = K.bph;
    var nm = P.modes.length, mk = K.mk, mph = K.mph, mw = K.mw;

    var warpG = K.warp, sweep = K.sweep, invSp = K.invSp, gain = K.gain;
    var grainOn = this.opts.grain;
    var colorOn = this.opts.color, palLUT = this.pal;
    var colorOff = K.colorOff, hueK = P.pal.hk, hueP = P.pal.hp;

    var pxK = (H * 0.5) / invSp;
    var T = TUNE;
    var invCore = 1 / T.wCore, invHalo = 1 / T.wHalo, invBloom = 1 / T.wBloom;
    var gRidge = T.gRidge, gHalo = T.gHalo, gBloom = T.gBloom, gBand = T.gBand;
    var gVeil = T.gVeil, gCore = T.gCore, filmK = T.filmK, preGain = T.preGain * gain;
    var beltMin = T.beltMin, beltSpan = T.beltSpan, beltOff = T.beltOff, beltK = T.beltK;
    var veilCap = T.veilCap;

    for (var i = 0; i < N; i++) {
      var fx = PFX[i], fy = PFY[i];
      var cm = PCM[i], sm = PSM[i];

      var dx = 0, dy = 0, k, s, arg, c;
      for (k = 0; k < nW; k++) {
        arg = wKx[k] * fx + wKy[k] * fy + wPh[k];
        s = SIN[((arg * TBK) | 0) & TBM];
        dx -= wA[k] * wKy[k] * s;
        dy += wA[k] * wKx[k] * s;
      }
      var qx = fx + dx * warpG, qy = fy + dy * warpG;

      var u = 0, gx = 0, gy = 0;
      for (k = 0; k < nT; k++) {
        var kx = tKx[k], ky = tKy[k];
        arg = kx * qx + ky * qy + tPh[k];
        var ii = ((arg * TBK) | 0) & TBM;
        c = COS[ii];
        u += tA[k] * c;
        s = SIN[ii];
        var as = -tA[k] * s;
        gx += as * kx; gy += as * ky;
      }

      var lnr = PLNR[i], invR = PINVR[i];
      for (k = 0; k < nm; k++) {
        arg = mk[k] * lnr + mph[k];
        var ii2 = ((arg * TBK) | 0) & TBM;
        var cr = COS[ii2], sr = SIN[ii2];
        var ddr = -mw[k] * mk[k] * sr * invR;
        if (k === 0) {
          u += mw[k] * cr;
          gx += ddr * cm; gy += ddr * sm;
        } else {
          var cn = PCS[(i << 3) + (k << 1)], sn = PCS[(i << 3) + (k << 1) + 1];
          var ddt = -4 * k * mw[k] * sn * cr * invR;
          u += mw[k] * cn * cr;
          var dr = ddr * cn;
          gx += dr * cm - ddt * sm;
          gy += dr * sm + ddt * cm;
        }
      }

      var rr = PR[i];
      var Sc = GOS[i], dSc = GODS[i];
      arg = kOct * rr * Sc + phOct;
      var ig = ((arg * TBK) | 0) & TBM;
      var cg = COS[ig], sg = SIN[ig];
      u += aOct * cg;
      var gkO = -aOct * kOct * sg;
      gx += gkO * (Sc * cm - dSc * sm);
      gy += gkO * (Sc * sm + dSc * cm);

      var Sp = GPS[i], dSp = GPDS[i], Ew = GPE[i];
      arg = kPet * rr * Sp + phPet;
      var ip = ((arg * TBK) | 0) & TBM;
      var cp = COS[ip], sp = SIN[ip];
      u += aPet * Ew * cp;
      var grr = aPet * (GPER[i] * cp - Ew * sp * kPet * Sp);
      var gmm = -aPet * Ew * sp * kPet * dSp;
      gx += grr * cm - gmm * sm;
      gy += grr * sm + gmm * cm;

      var bl = 0;
      for (k = 0; k < nB; k++) {
        arg = bKx[k] * qx + bKy[k] * qy + bPh[k];
        var ii3 = ((arg * TBK) | 0) & TBM;
        bl += bA[k] * COS[ii3];
        var sb = SIN[ii3];
        gx -= bA[k] * bKx[k] * sb; gy -= bA[k] * bKy[k] * sb;
      }

      var g = (u - sweep) * invSp;
      var gi = g > 0 ? (g + 0.5) | 0 : (g - 0.5) | 0;
      var dg = g - gi; if (dg < 0) dg = -dg;

      var gu = Math.sqrt(gx * gx + gy * gy);
      if (gu < 0.35) gu = 0.35;
      var gmax = pxK * 0.30;
      if (gu > gmax) gu = gmax;
      var t = dg * pxK / gu;

      var s1 = 1 - t * invCore; if (s1 < 0) s1 = 0;
      var ridge = s1 * s1 * s1;
      var s2 = 1 - t * invHalo; if (s2 < 0) s2 = 0;
      var halo = s2 * s2;
      var s3 = 1 - t * invBloom; if (s3 < 0) s3 = 0;
      var bloom = s3 * s3 * s3;

      var band = 0.5 + 0.5 * COS[((g * Math.PI * TBK) | 0) & TBM];
      band = band * band * band;

      var mask = PMASK[i];
      var belt = beltMin + beltSpan * ((bl + beltOff) * beltK > 1 ? 1 : ((bl + beltOff) * beltK < 0 ? 0 : (bl + beltOff) * beltK));

      var v = (ridge * gRidge + halo * gHalo + bloom * gBloom + band * gBand) * belt * mask;
      if (bl > 0) { var bg = bl * bl; if (bg > veilCap) bg = veilCap; v += bg * gVeil * belt * mask; }
      v += PCORE[i] * gCore;
      v *= preGain;

      v = 1 - Math.exp(-filmK * v);
      v += T.amb;

      var q = (v * 255) | 0;
      if (q > 255) q = 255; else if (q < 0) q = 0;
      if (grainOn) { q += PG[i]; if (q > 255) q = 255; else if (q < 0) q = 0; }

      var o = i << 2;
      if (colorOn) {
        var cs = 0.5 + 0.5 * (colorOff + 0.58 * COS[(((hueK * rr + hueP) * TBK) | 0) & TBM] + 0.32 * bl);
        if (cs < 0) cs = 0; else if (cs > 1) cs = 1;
        cs *= PAL_LAST;
        var c0 = cs | 0, cf = cs - c0;
        if (c0 >= PAL_LAST) { c0 = PAL_LAST; cf = 0; }
        var i0 = ((c0 << 8) + q) * 3, i1 = i0 + 768;
        d[o] = palLUT[i0] + (palLUT[i1] - palLUT[i0]) * cf;
        d[o + 1] = palLUT[i0 + 1] + (palLUT[i1 + 1] - palLUT[i0 + 1]) * cf;
        d[o + 2] = palLUT[i0 + 2] + (palLUT[i1 + 2] - palLUT[i0 + 2]) * cf;
      } else {
        d[o] = q; d[o + 1] = q; d[o + 2] = q;
      }
      d[o + 3] = 255;
    }

    this.fctx.putImageData(this.fieldImg, 0, 0);
  };

  Engine.prototype.heroValue = function (X, Y, t) {
    var P = this.P, K = this.K;
    var th = Math.atan2(Y, X);
    var m = th % HALF_PI; if (m < 0) m += HALF_PI;
    if (m > WEDGE) m = HALF_PI - m;
    var r = Math.sqrt(X * X + Y * Y);
    if (r < 1e-6) r = 1e-6;
    var mi = ((m * TBK) | 0) & TBM;
    var fx = r * COS[mi], fy = r * SIN[mi];

    var dx = 0, dy = 0, k, arg;
    for (k = 0; k < P.warp.n; k++) {
      arg = P.warp.kx[k] * fx + P.warp.ky[k] * fy + K.wph[k];
      var s = SIN[((arg * TBK) | 0) & TBM];
      dx -= P.warp.a[k] * P.warp.ky[k] * s;
      dy += P.warp.a[k] * P.warp.kx[k] * s;
    }
    var qx = fx + dx * K.warp, qy = fy + dy * K.warp;

    var u = 0;
    for (k = 0; k < P.tex.n; k++) {
      arg = P.tex.kx[k] * qx + P.tex.ky[k] * qy + K.tph[k];
      u += P.tex.a[k] * COS[((arg * TBK) | 0) & TBM];
    }
    var lnr = Math.log(r + R0);
    for (k = 0; k < P.modes.length; k++) {
      var md = P.modes[k];
      var cr = COS[((md.k * lnr + K.mph[k]) * TBK | 0) & TBM];
      if (md.n === 0) u += K.mw[k] * cr;
      else u += K.mw[k] * COS[((4 * md.n * m) * TBK | 0) & TBM] * cr;
    }
    var gu = m - Math.PI / 8;
    var gS = COS[(((Math.PI / 8 - Math.sqrt(gu * gu + GEO.octDelta * GEO.octDelta)) * TBK) | 0) & TBM];
    u += K.geoOctA * COS[((K.geoOctK * r * gS + K.geoOctPh) * TBK | 0) & TBM];
    var gc4 = COS[((4 * m) * TBK | 0) & TBM];
    var gR = 0.42 + 0.58 * Math.pow(gc4 * gc4 + GEO.petEps * GEO.petEps, GEO.petPow * 0.5) / GEO_PET_GN;
    var gE = Math.exp(-r * r / (GEO.petRho * GEO.petRho));
    u += K.geoPetA * gE * COS[((K.geoPetK * r / gR + K.geoPetPh) * TBK | 0) & TBM];
    for (k = 0; k < P.blob.n; k++) {
      arg = P.blob.kx[k] * qx + P.blob.ky[k] * qy + K.bph[k];
      u += P.blob.a[k] * COS[((arg * TBK) | 0) & TBM];
    }
    return u;
  };

  function seamDist(x, y) {
    var a = x < 0 ? -x : x, b = y < 0 ? -y : y;
    var d1 = a < b ? a : b;
    var d2 = (a - b) * 0.70710678; if (d2 < 0) d2 = -d2;
    return d1 < d2 ? d1 : d2;
  }

  Engine.prototype.drawSeamDots = function (t) {
    var dDot = TUNE.dotR, aDot = TUNE.dotA;
    if (dDot <= 0 || aDot <= 0) return 0;
    var ctx = this.ctx, K = this.K;

    var gw = 136, gh = Math.max(40, Math.round(136 * (this.ch / this.cw)));
    var cache = this.msCache;
    if (!cache.val || cache.gw !== gw || cache.gh !== gh) {
      cache.gw = gw; cache.gh = gh;
      cache.val = new Float32Array(gw * gh);
      cache.hPt = cache.vPt = null;
    }
    var val = cache.val;
    var ax = this.aspect, ay = 1.05;
    var x0 = -ax, y0 = -ay, dx = 2 * ax / (gw - 1), dy = 2 * ay / (gh - 1);
    for (var iy = 0, i = 0; iy < gh; iy++) {
      var Y = y0 + iy * dy;
      for (var ix = 0; ix < gw; ix++, i++) val[i] = this.heroValue(x0 + ix * dx, Y, t);
    }

    var loops = traceIsolines(gw, gh, val, K.sweep, x0, y0, dx, dy, cache);
    var total = 0;
    for (var l = 0; l < loops.length; l++) {
      var pts = loops[l].pts;
      if (pts.length < 8) continue;

      var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
      for (var k = 0; k < pts.length; k++) {
        var pxi = cache.px[pts[k]], pyi = cache.py[pts[k]];
        if (pxi < minx) minx = pxi; if (pxi > maxx) maxx = pxi;
        if (pyi < miny) miny = pyi; if (pyi > maxy) maxy = pyi;
      }
      var cx = (minx + maxx) * 0.5, cy = (miny + maxy) * 0.5;
      if (Math.sqrt(cx * cx + cy * cy) > 1.85) continue;

      var len = 0, q;
      for (q = 1; q < pts.length; q++) {
        var ox = cache.px[pts[q]] - cache.px[pts[q - 1]];
        var oy = cache.py[pts[q]] - cache.py[pts[q - 1]];
        len += Math.sqrt(ox * ox + oy * oy);
      }
      var alpha = clamp(0.16 + len * 0.10, 0.14, 0.85);
      alpha *= 0.68 + 0.32 * Math.sin(K.w0 * (0.37 + 0.29 * (l % 4)) * t + cx * 3.1 + cy * 5.3);

      var np = pts.length;
      var Xp = cache.px[pts[np - 1]], Yp = cache.py[pts[np - 1]];
      var Xc = cache.px[pts[0]], Yc = cache.py[pts[0]];
      var dPrev = seamDist(Xp, Yp), dCur = seamDist(Xc, Yc);
      for (q = 0; q < np; q++) {
        var nq = q + 1 < np ? q + 1 : 0;
        var Xn = cache.px[pts[nq]], Yn = cache.py[pts[nq]];
        var dNext = seamDist(Xn, Yn);
        if (dCur < 0.02 && dCur <= dPrev && dCur <= dNext) {
          var rr2 = Xc * Xc + Yc * Yc;
          if (rr2 > 0.05 && rr2 < 2.4) {
            var tw = 0.5 + 0.5 * Math.sin(K.w0 * (0.45 + 0.19 * (q % 5)) * t + q * 0.7 + Xc * 3.1);
            tw = tw * tw * tw;
            var rad = dDot * (0.65 + 0.75 * tw);
            ctx.fillStyle = 'rgba(255,255,255,' + (alpha * aDot * (0.30 + 0.70 * tw)).toFixed(3) + ')';
            ctx.beginPath(); ctx.arc(Xc, Yc, rad, 0, TAU); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,' + (alpha * aDot * 0.14).toFixed(3) + ')';
            ctx.beginPath(); ctx.arc(Xc, Yc, rad * 3.4, 0, TAU); ctx.fill();
          }
        }
        dPrev = dCur; dCur = dNext; Xc = Xn; Yc = Yn;
      }
      total++;
    }
    return total;
  };

  Engine.prototype.drawLattice = function (L, tt, gain, halo) {
    var ctx = this.ctx, pair = L.pair;
    var sc = Math.exp(L.brA * dsin(L.brF1, L.brP1, L.brF2, L.brP2, tt));
    for (var j = 0; j < L.rings.length; j++) {
      var g = L.rings[j];
      var r = g.r * sc;
      if (r < 0.045 || r > 2.1) continue;
      var env = sstep(0.05, 0.16, r) * (1 - sstep(1.50, 2.00, r));
      if (env <= 0.002) continue;
      var wv = 0.30 + 0.70 * Math.pow(0.5 + 0.5 * dsin(g.wf, g.wp, g.wk, g.wpp, tt), 1.35);
      var alpha0 = gain * g.br * env * (0.48 + 0.62 * Math.exp(-r * r / 0.42)) * wv;
      if (alpha0 < 0.010) continue;
      var dl = g.dl * (0.28 + 0.72 * (0.5 + 0.5 * Math.sin(g.df * tt + g.dp)));
      var rad = g.sz * (0.82 + 0.40 * wv);
      var dth = TAU / g.n, k, kk, th, a, c8, gi;

      if (halo) {
        ctx.fillStyle = 'rgba(255,255,255,' + (alpha0 * 0.15).toFixed(3) + ')';
        ctx.beginPath();
        for (k = 0; k < g.n; k++) {
          th = g.ph + dth * k;
          if (pair) { dotPath(ctx, th - dl, r, rad * 2.5); dotPath(ctx, th + dl, r, rad * 2.5); }
          else dotPath(ctx, th, r, rad * 2.5);
        }
        ctx.fill();
      }
      for (kk = 0; kk < 3; kk++) {
        a = alpha0 * (kk === 0 ? 1 : kk === 1 ? 0.82 : 0.64);
        if (a < 0.010) continue;
        ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
        ctx.beginPath();
        for (k = 0; k < g.n; k++) {
          th = g.ph + dth * k;
          c8 = COS[((th * 8 * TBK) | 0) & TBM];
          gi = c8 > 0.75 ? 0 : c8 > -0.25 ? 1 : 2;
          if (gi !== kk) continue;
          if (pair) { dotPath(ctx, th - dl, r, rad); dotPath(ctx, th + dl, r, rad); }
          else dotPath(ctx, th, r, rad);
        }
        ctx.fill();
      }
    }
  };

  Engine.prototype.draw = function (t) {
    var ctx = this.ctx, W = this.cw, H = this.ch;

    this.update(t);
    this.renderField();

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fieldCanvas, 0, 0, this.rw, this.rh, 0, 0, W, H);

    if (this.opts.vector) {
      var loops = 0;
      ctx.save();
      ctx.setTransform(this.unit, 0, 0, -this.unit, W / 2, H / 2);
      ctx.globalCompositeOperation = 'lighter';

      loops = this.drawSeamDots(t);

      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      this.stats.loops = loops;
    }
  };

  Engine.prototype._frame = function (now) {
    if (!this.playing) return;

    if (!this.lastNow) this.lastNow = now;
    var dt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (dt > 0.25) dt = 0.25;

    this.time += dt;

    var perf = global.performance || Date;
    var t0 = perf.now();
    this.draw(this.time);
    var t1 = perf.now();

    this._frameMs += (t1 - t0);
    this._frames++;

    if (now - this._statT > 700) {
      var ms = this._frameMs / Math.max(1, this._frames);
      this.stats.ms = ms;
      this.stats.fps = 1000 / Math.max(1, dt * 1000);
      this.stats.quality = this.quality;
      this.stats.rasterW = this.rw; this.stats.rasterH = this.rh;
      if (this.onStats) this.onStats(this.stats);
      if (this.opts.autoQuality && this._frames > 8) {
        if (ms > 20 && this.quality > 0.62) {
          this.quality = Math.max(0.62, this.quality - 0.12);
          this.resize();
        } else if (ms < 8 && this.quality < 1) {
          this.quality = Math.min(1, this.quality + 0.06);
          this.resize();
        }
      }
      this._frameMs = 0; this._frames = 0; this._statT = now;
    }

    this.raf = global.requestAnimationFrame(this._frame);
  };

  Engine.prototype.start = function () {
    if (this.playing) return this;
    this.playing = true;
    this.lastNow = 0;
    this._frameMs = 0; this._frames = 0; this._statT = 0;
    this.raf = global.requestAnimationFrame(this._frame);
    return this;
  };

  Engine.prototype.stop = function () {
    this.playing = false;
    if (this.raf) global.cancelAnimationFrame(this.raf);
    this.raf = 0;
    return this;
  };

  Engine.prototype.pause = function (on) {
    if (on === undefined) on = this.playing;
    return on ? this.stop() : this.start();
  };

  Engine.prototype.seek = function (t) {
    this.time = t;
    this.draw(this.time);
    return this;
  };

  Engine.prototype.savePNG = function (name) {
    var a = document.createElement('a');
    a.download = name || ('wanhuajing-' + this.P.seedStr + '.png');
    a.href = this.canvas.toDataURL('image/png');
    a.click();
  };

  Engine.prototype._bindPointer = function () {
    var self = this, cv = this.canvas;
    function move(e) {
      var r = cv.getBoundingClientRect();
      var x = ((e.clientX - r.left) / r.width) * 2 - 1;
      var y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      self.pointer.tx = clamp(x, -1, 1) * 0.9;
      self.pointer.ty = clamp(y, -1, 1) * 0.9;
      self.pointer.active = true;
      self.pointer.last = (global.performance || Date).now();
    }
    cv.addEventListener('pointermove', move, { passive: true });
    cv.addEventListener('pointerleave', function () {
      self.pointer.tx = 0; self.pointer.ty = 0; self.pointer.active = false;
    });
  };

  function WanHuaJing(canvas, opts) {
    if (typeof canvas === 'string') canvas = document.querySelector(canvas);
    if (!canvas) throw new Error('WanHuaJing: canvas not found');
    var app = new Engine(canvas, opts);
    if (global.ResizeObserver) {
      app._ro = new ResizeObserver(function () { app._onResize(); });
      app._ro.observe(canvas);
    } else {
      global.addEventListener('resize', app._onResize);
    }
    return app;
  }

  WanHuaJing.Engine = Engine;
  WanHuaJing.TUNE = TUNE;
  WanHuaJing.PAL_N = PAL_N;
  WanHuaJing.traceIsolines = traceIsolines;
  WanHuaJing.buildParams = buildParams;
  WanHuaJing.attach = WanHuaJing;

  global.WanHuaJing = WanHuaJing;

})(typeof window !== 'undefined' ? window : this);

window.addEventListener('load', function () {
  var canvas = document.createElement('canvas');
  canvas.id = 'canvas';
  document.body.appendChild(canvas);

  var app = new WanHuaJing(canvas, {
    seed: 20261231,
    loopSeconds: 24,
    autoQuality: true,
    interactive: false
  });
  app.start();
});
