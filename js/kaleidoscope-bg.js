/*!
 * ============================================================================
 *  万华镜场 · KALEIDOSCOPE FIELD
 *  纯 JavaScript + Canvas 2D，只输出 256 级灰度（无任何彩色像素）。
 * ============================================================================
 *
 *  对参考序列（302 帧 / 1280×720 / 301 帧无缝循环）的逆向分析结论：
 *
 *   1. 对称性：x=640 镜像、y=360 镜像、90° 旋转的误差与噪声底相同 → 全局 D4
 *      （8 个群元素，基本域 45° 楔形）；而 45° 旋转 / 22.5° 镜像只在内盘
 *      r < 120~150 成立 → 内核是更高一阶的 D8（16 个群元素）。
 *   2. 形态：直方图严重右偏（最暗 1/16 桶占 15~34%），亮部是长尾 →
 *      "暗底 + 细亮线 + 柔光晕"，即标量场的等值线（iso-contour）发光。
 *   3. 运动：相邻帧径向位移中位数 < 1px/3 帧 → 没有整体缩放也没有整体旋转；
 *      同心环半径驻定，内部纹理缓慢形变。整体亮度每 1/3 个循环呼吸一次
 *      （周期 ≈ 100 帧）。
 *   4. 拓扑：连续帧中，等值线先在小闭环（极值点附近）出现 → 随等值面扫过而
 *      长大 → 在鞍点处两条边界重联（合并 / 分裂）→ 收缩消失；45° 折叠缝是
 *      弧线互相反射、闭合的接缝。
 *   5. 主体严格对称，另有少量非对称的闪烁亮点（火花粒子）叠加。
 *
 *  于是本脚本的生成模型是：
 *
 *      p  ──D4 折叠──▶ 楔形基本域 (r, m)     m ∈ [0, π/4]
 *      u(p,t) = Σᵢ aᵢ cos(kᵢ·(p + W(p,t)) + νᵢt + βᵢsin(ξᵢt+ψᵢ))    ← 谱合成随机场
 *             + Σₘ wₘ(t) · cos(4m·θ) · cos(kₘ ln(r+r₀) + φₘ(t))   ← 花瓣 / 同心环
 *             + Σⱼ bⱼ cos(k'ⱼ·p + ν'ⱼt)                            ← 低频明暗云团
 *             + A_o(t) · cos(κ_o · r · S_o(m) + φ_o(t))             ← 几何势：正八边形
 *             + A_p(t) · e^(−(r/ρ)²) · cos(κ_p · r · S_p(m) + φ_p(t)) ← 几何势：8 瓣玫瑰
 *             (m=1,2,3 时角向谐波 cos(4mθ) 与径向波数 mκ 成比例 → 径向对齐的花轮)
 *      W(p,t) = κ(t)·∇⊥T(p,t)                ← 无散度卷曲扭曲（漩涡 / 丝缕）
 *      I(p,t) = ⌊255 · (1 − exp(−k · glow(u; c(t), Δ(t)) · mask(r) · gain(t)))⌋
 *
 *  几何势（方案 B）：八边形 / 花瓣不再单独描线框，而是 u 里的两项等值线族 ——
 *      S_o(m) = cos d, d = π/8 − √((m−π/8)² + δ²)     八边形的角向形状
 *      S_p(m) = 1 / (0.42 + 0.58·|cos 4m|^p)          8 瓣玫瑰的角向形状
 *      V = r·S(m) 的等值线就是正八边形 / 8 瓣玫瑰 → 等值面 c(t) 扫过时它们
 *      和随机等值线一样在极值点冒出、被挤歪、在鞍点重联、收缩消失。
 *
 *  时间演化是非周期的：各相位由随机实数倍频 ν 推进（不再是 ω₀ 的整数倍），
 *  叠加慢相位调制 β sin(ξt+ψ)；全局量由 f₂/f₁ 近黄金分割的双频叠加驱动
 *  → 动画永不精确重复，图形生 / 合 / 灭的时机不可预测。
 *  等值面偏移 c(t) 不规则来回扫动 → 闭合等值线在极值点诞生、在鞍点重联、再消失。
 *
 *  光场之上再叠矢量层（同样只用灰度 + 'lighter' 叠加）：
 *      · 等值线闭合环：marching squares 追踪 u = c(t) 的等值线，串成闭合
 *        折线逐环描边 —— 可以亲眼看到环的诞生、重联、消失；
 *      · 折叠缝交点光点：等值线穿过 8 条镜像缝时亮一颗（位置由场决定）；
 *      · 火花与微尘：不受折叠约束的随机粒子。
 *
 *  用法：
 *      const app = new WanHuaJing(canvas, { seed: 20250607, loopSeconds: 24 });
 *      app.start();
 *  API：start() / stop() / pause() / seek(t) / reseed(seed) / savePNG()
 * ============================================================================
 */
(function (global) {
  'use strict';

  /* ==========================================================================
   * 0. 基础常量、工具、查表三角函数
   * ========================================================================== */

  var TAU = Math.PI * 2;
  var HALF_PI = Math.PI / 2;
  var WEDGE = Math.PI / 4;          // D4 基本域张角：45°
  var R0 = 0.035;                   // 对数径向正则化半径

  /* 几何形状常数（固定，不随种子变）：定义八边形 / 花瓣的角向径向函数 S(m) */
  var GEO = {
    octDelta: 0.025,    // 八边形顶点圆角：δ 越小越尖
    petPow: 1.5,        // 花瓣尖锐度 |cos 4m|^p
    petEps: 0.08,       // 瓣间平滑小量
    petRho: 0.30        // 花瓣径向窗 exp(-(r/ρ)²)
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

  /* 查表三角函数：热点循环里省掉 Math.cos / Math.sin */
  var TB = 8192, TBM = TB - 1, TBK = TB / TAU;
  var COS = new Float32Array(TB), SIN = new Float32Array(TB);
  for (var ti = 0; ti < TB; ti++) {
    var ta = ti * TAU / TB;
    COS[ti] = Math.cos(ta);
    SIN[ti] = Math.sin(ta);
  }

  /* ==========================================================================
   * 1. 随机参数：由 seed 决定一整套"场 + 几何骨架"
   * ========================================================================== */

  function buildParams(seed) {
    var rng = mulberry32(seed);
    var R = function (a, b) { return a + (b - a) * rng(); };
    var RI = function (a, b) { return Math.floor(R(a, b + 1)); };
    var SGN = function () { return rng() < 0.5 ? -1 : 1; };

    var P = { seed: seed >>> 0 };

    /* ---- (a) 花瓣 / 同心环模式 ----
     * cos(4n·m)·cos(n·κ·ln r + φ)：
     *   n=0 → 同心环；n=1,2,3 → 8 / 16 / 32 瓣的花轮。
     * 径向波数取 n·κ（与角向谐波 4n 成比例）→ 在 (m, ln r) 平面上构成相干格点，
     * 花瓣会沿径向对齐成"辐条 / 花轮"，这是万华镜几何味的来源。
     * 在楔形边界 m=0、m=π/4 处 cos(4n·m) 导数为 0 → 与镜像缝完美相切。 */
    /* 每个相位 = φ + f·t + a·sin(g·t + p)：f 是随机实数倍频（不再取整数倍），
     * g 是更慢的调制频率 → 相位推进速度时快时慢，永不精确回到原处。 */
    var kap = R(4.5, 5.2);            // 径向基本波数 κ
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

    /* ---- (b) 谱合成随机场：随机方向 / 频率 / 相位的余弦叠加 ---- */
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
        W.f[i] = SGN() * R(fLo, fHi);        // 主频率：随机实数倍频
        W.ma[i] = R(0.5, 1.5);               // 相位调制幅度
        W.mf[i] = R(0.05, 0.22);             // 调制频率（更慢）
        W.mp[i] = R(0, TAU);
      }
      return W;
    }
    // 纹理：|k| ∈ [3.6, 10]，振幅 ~ 1/k（粉红噪声：高频弱、形态平滑）
    P.tex = makeWaves(5, 4.2, 14.0, function (k) { return 1.25 / k; }, 0.38, 1.85);
    // 扭曲势：|k| ∈ [1.7, 4.2]，取旋度 → 无散度的卷曲位移（漩涡 / 丝缕）
    P.warp = makeWaves(3, 1.7, 4.2, function (k) { return 0.9 / k; }, 0.30, 1.10);
    // 低频包络：大尺度明暗云团、暗洞
    P.blob = makeWaves(2, 0.9, 1.7, function () { return 0.55; }, 0.16, 0.62);

    /* ---- (c) 全局时间参数 ----
     * 全部改成「两个频率比近黄金分割的随机频率叠加」：
     *   q(t) = 0.64·sin(f1·t + p1) + 0.36·sin(f2·t + p2),  f2/f1 ∈ [1.58, 1.76]
     * 比值不是有理数 → 合成波形不会精确重复，等值面何时越过极值点、鞍点
     * 全由这组频率决定 → 图形的生 / 灭 / 合并 / 分裂在时间轴上无周期。 */
    P.sweepA = R(0.40, 0.54);         // 等值面上下扫过的幅度 → 图形生灭
    P.sweepF1 = R(0.40, 0.62); P.sweepF2 = P.sweepF1 * R(1.58, 1.76);
    P.sweepP1 = R(0, TAU); P.sweepP2 = R(0, TAU);
    P.spacing = R(0.38, 0.44);        // 等值线间距 Δ
    P.spF1 = R(0.26, 0.44); P.spF2 = P.spF1 * R(1.60, 1.85);
    P.spP1 = R(0, TAU); P.spP2 = R(0, TAU);
    P.warpGain = R(0.12, 0.155);      // 扭曲强度
    P.warpF1 = R(0.34, 0.56); P.warpF2 = P.warpF1 * R(1.55, 1.80);
    P.warpP1 = R(0, TAU); P.warpP2 = R(0, TAU);
    P.envBase = R(0.86, 0.96);        // 亮度包络（呼吸）
    P.envAmp = R(0.34, 0.44);
    P.envF1 = R(0.55, 0.85); P.envF2 = P.envF1 * R(1.58, 1.75);
    P.envP1 = R(0, TAU); P.envP2 = R(0, TAU);

    /* ---- (d) 几何势（方案 B）：八边形 + 花瓣，写进同一个标量场 u ----
     * 不再是单独描边的线框，而是与随机场共用同一个 u、同一个等值面 c(t)：
     *     u_geo = A(t)·cos(κ·V(r,m) + φ(t)),   V = r·S(m)
     * S(m) 是角向形状函数 → V = const 的等值线 r = const/S(m) 就是
     *   · 八边形：S = cos d,  d = π/8 − √((m−π/8)²+δ²)   （δ 控制顶点圆角）
     *   · 花瓣  ：S = 1 / (0.42 + 0.58·|cos 4m|^p)        （8 瓣，瓣尖指向 0°/45°）
     * 等值面扫过时，八边形环与花瓣环会和随机纹理一样在极值点冒出来、被随机场
     * 挤歪、在鞍点处重联、再收缩消失 —— 全部是同一套规则。
     * 角向相位只做缓慢的随机推进（不再是 spin·t 匀速转），所以没有"固定形状旋转"。 */
    P.geo = {
      oct: {
        w: R(0.46, 0.68),                       // 幅度（几何势强度）
        ph: R(0, TAU),
        f: SGN() * R(0.12, 0.26), a: R(0.35, 0.95), g: R(0.05, 0.15), p: R(0, TAU),
        af1: R(0.18, 0.36), af2: R(0.32, 0.62), ap1: R(0, TAU), ap2: R(0, TAU),
        w0: R(0.55, 0.72),                      // 幅度呼吸下界
        k: R(10, 13)                            // 径向波数 κ → 环间距 2π/κ ≈ 0.48~0.63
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

    /* ---- (e) 尺度权衡：随机场相对几何势的权重 ----
     * 方案 B 让几何势（八边形 / 花瓣）接替原来的规则花纹，成为等值线的骨架。
     * 只把 4 个模式（同心环 / 花瓣）的振幅乘以 nScale（0.52~0.74）：
     * 太小会失去花纹层次，太大几何轮廓又会被规则花纹淹没。
     * 随机纹理 tex 与云雾 blob 不缩放 → 随机感与整体亮度保持不变。 */
    P.nScale = R(0.52, 0.74);
    var ns = P.nScale, kk;
    // 只削弱规则花纹模式（同心环 / 花瓣）——它们的"几何角色"已由几何势接手；
    // 随机纹理（tex）与云雾（blob）保持原幅度 → 随机感与亮度不变。
    for (kk = 0; kk < P.modes.length; kk++) P.modes[kk].w *= ns;

    /* ---- (f) 火花粒子（不受折叠约束 → 打破严格对称，和参考帧一致） ---- */
    P.sparks = [];
    for (var s = 0; s < 26; s++) {
      P.sparks.push({
        th0: R(0, TAU), thA: R(0.03, 0.16), th: R(0.35, 1.15), tp: R(0, TAU),
        r0: R(0.12, 1.25), rA: R(0.02, 0.09), rh: R(0.30, 1.05), rp: R(0, TAU),
        size: R(0.006, 0.018), h: R(0.9, 3.2), ph: R(0, TAU), bright: R(0.45, 1.0)
      });
    }
    /* ---- (g) 微尘 ---- */
    P.dust = [];
    for (var d = 0; d < 90; d++) {
      P.dust.push({
        th: R(0, TAU), thA: R(0.02, 0.10), thH: R(0.30, 1.05), thP: R(0, TAU),
        r: Math.pow(rng(), 0.75) * 1.3,
        s: R(0.0035, 0.008), h: R(0.7, 2.8), ph: R(0, TAU), br: R(0.2, 0.6)
      });
    }

    P.seedStr = P.seed.toString(16).toUpperCase().padStart(8, '0').slice(-6);
    return P;
  }

  /* ==========================================================================
   * 2. Marching squares：追踪等值线并串成闭合折线
   * ========================================================================== */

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

    function hEdge(ix, iy) {                 // 水平边：(ix,iy) — (ix+1,iy)
      var id = hPt[iy * gw + ix];
      if (id >= 0) return id;
      var a = val[iy * gw + ix], b = val[iy * gw + ix + 1];
      var t = (level - a) / (b - a);
      px.push(x0 + (ix + t) * dx); py.push(y0 + iy * dy);
      id = px.length - 1; hPt[iy * gw + ix] = id;
      return id;
    }
    function vEdge(ix, iy) {                 // 竖直边：(ix,iy) — (ix,iy+1)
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

    // 沿邻接表串成折线（典型情况下每个点度为 2 → 天然成环）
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

  /* ==========================================================================
   * 3. 引擎
   * ========================================================================== */

  /* 视觉权重集中在这里，方便调节（也可在控制台里实时改） */
  var TUNE = {
    wCore: 0.95, wHalo: 2.6, wBloom: 8.0,      // 芯线 / 光晕 / 晕染 的像素半宽
    gRidge: 1.30, gHalo: 0.26, gBloom: 0.06,   // 三者亮度权重
    gBand: 0.12, gVeil: 0.55, gCore: 0.30,     // 宽亮带 / 云雾 / 内核辉光
    beltMin: 0.25, beltSpan: 0.75, beltOff: 0.35, beltK: 0.95,
    veilCap: 0.40,
    filmK: 1.90, preGain: 1.25, amb: 0.008,
    geoGain: 1.2,                      // 几何势强度倍率（0 = 关闭八边形 / 花瓣）
    dotR: 0.006, dotA: 0.55            // 折叠缝交点光点的半径 / 亮度
  };

  function Engine(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });

    this.opts = Object.assign({
      seed: 20250607,
      loopSeconds: 24,
      autoQuality: true,
      grain: true,
      vector: true,
      interactive: true
    }, opts || {});

    this.fieldCanvas = document.createElement('canvas');
    this.fctx = this.fieldCanvas.getContext('2d');

    this.P = null;
    this.K = {};
    this.maps = null;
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

  /* ---------------------------------------------------------------- 种子 */

  Engine.prototype.setSeed = function (seed) {
    this.opts.seed = (seed >>> 0) || 1;
    this.P = buildParams(this.opts.seed);
    this.update(this.time);
  };

  Engine.prototype.reseed = function () {
    var s = ((Math.random() * 0xFFFFFF) | 0) || 7;
    this.setSeed(s);
    return s;
  };

  /* ------------------------------------------------------------ 尺寸 / 映射 */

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
    this.unit = Math.min(W, H) / 2;   // 归一化：短边一半 = 1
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

  /* 预计算每个内部像素的静态几何量（折叠 → 楔形坐标、半径、角度、径向谐波） */
  Engine.prototype._buildMaps = function () {
    var rw = this.rw, rh = this.rh, N = rw * rh, aspect = this.aspect;
    var pfx = new Float32Array(N), pfy = new Float32Array(N);
    var pr = new Float32Array(N), plnr = new Float32Array(N), pinvr = new Float32Array(N);
    var pcs = new Float32Array(N * 8);     // cos/sin(4n·m)，n=1..3（n=0 留空位）
    var psm = new Float32Array(N), pcm = new Float32Array(N);
    var pmask = new Float32Array(N), pcore = new Float32Array(N);
    var pgrain = new Int8Array(N);
    // 几何势预计算：八边形 S、S'；花瓣 S、S'；花瓣径向窗 E、E'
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
        // D4 折叠：θ mod 90°，再关于 45° 反射 → m ∈ [0, 45°]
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

        // ---- 八边形形状 S(m) = cos d, d = π/8 − √((m−π/8)² + δ²) ----
        var uu = m - p8;
        var sq = Math.sqrt(uu * uu + dlt * dlt);
        var dd = p8 - sq;
        gOctS[i] = Math.cos(dd);
        gOctDs[i] = Math.sin(dd) * uu / sq;        // ∂S/∂m

        // ---- 花瓣形状 S(m) = 1 / (0.42 + 0.58·g_norm), g = cos²4m + ε² ----
        var c4 = Math.cos(4 * m);
        var gg = c4 * c4 + pe * pe;
        var gp = Math.pow(gg, pp * 0.5);
        var rr0 = 0.42 + 0.58 * gp / GEO_PET_GN;
        var drr = 0.58 * (pp * 0.5) * (gp / gg) * (-4 * Math.sin(8 * m)) / GEO_PET_GN;
        gPetS[i] = 1 / rr0;
        gPetDs[i] = -drr / (rr0 * rr0);            // ∂S/∂m
        var ee = Math.exp(-r * r * invRho2);
        gPetE[i] = ee;
        gPetEr[i] = -2 * r * invRho2 * ee;         // dE/dr
      }
    }
    this.maps = { pfx: pfx, pfy: pfy, pr: pr, plnr: plnr, pinvr: pinvr, pcs: pcs, pcm: pcm, psm: psm,
                  pmask: pmask, pcore: pcore, pgrain: pgrain,
                  gOctS: gOctS, gOctDs: gOctDs, gPetS: gPetS, gPetDs: gPetDs, gPetE: gPetE, gPetEr: gPetEr };
  };

  /* -------------------------------------------------------------- 每帧参数 */

  /* 双频准周期振荡：f2/f1 取近黄金分割的无理比 → 合成波形永不精确重复 */
  function dsin(f1, p1, f2, p2, t) {
    return 0.64 * Math.sin(f1 * t + p1) + 0.36 * Math.sin(f2 * t + p2);
  }

  Engine.prototype.update = function (t) {
    var P = this.P, K = this.K;
    // T 只作为"特征时间尺度"：所有频率都是它的倒数乘以随机实数倍频，
    // 不再是整数倍 → 不再有周期，动画不会回到原来那一帧。
    var T = this.opts.loopSeconds, base = TAU / T;

    // 指针：停手 1.4s 后缓慢回中
    var pt = this.pointer;
    if ((global.performance || Date).now() - pt.last > 1400) { pt.tx = 0; pt.ty = 0; }
    pt.x += (pt.tx - pt.x) * 0.06;
    pt.y += (pt.ty - pt.y) * 0.06;

    var i, n;
    // 花瓣 / 同心环模式：相位随速度缓慢起伏的随机频率推进，权重同样非周期呼吸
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
    // 谱合成波的时间相位（主频 + 慢调制）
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

    // 几何势（八边形 / 花瓣）：相位慢速随机推进（等值线整体径向流动，不再匀速旋转），
    // 幅度按双频呼吸 → 有时八边形清晰、有时被随机场淹没
    var go = P.geo.oct, gq = P.geo.pet, gg = TUNE.geoGain;
    K.geoOctK = go.k; K.geoPetK = gq.k;
    K.geoOctPh = go.ph + go.f * base * t + go.a * Math.sin(go.g * base * t + go.p);
    K.geoPetPh = gq.ph + gq.f * base * t + gq.a * Math.sin(gq.g * base * t + gq.p);
    K.geoOctA = gg * go.w * (go.w0 + (1 - go.w0) * (0.5 + 0.5 * dsin(go.af1, go.ap1, go.af2, go.ap2, base * t)));
    K.geoPetA = gg * gq.w * (gq.w0 + (1 - gq.w0) * (0.5 + 0.5 * dsin(gq.af1, gq.ap1, gq.af2, gq.ap2, base * t)));

    // 等值面偏移 c(t)：双频叠加，越过极值点 / 鞍点的时刻不规则
    K.sweep = P.sweepA * dsin(P.sweepF1, P.sweepP1, P.sweepF2, P.sweepP2, base * t) + pt.x * 0.26;
    // 等值线间距 Δ(t)：慢速不规则伸缩
    K.invSp = 1 / (P.spacing * (1 + 0.055 * dsin(P.spF1, P.spP1, P.spF2, P.spP2, base * t)));
    // 卷度扭曲强度：慢速不规则起伏
    K.warp = P.warpGain * (0.86 + 0.22 * dsin(P.warpF1, P.warpP1, P.warpF2, P.warpP2, base * t)) + pt.y * 0.035;
    // 亮度包络（呼吸）：双频叠加，0..1 不规则起伏
    var gn = 0.5 + 0.5 * dsin(P.envF1, P.envP1, P.envF2, P.envP2, base * t);
    K.gain = P.envBase + P.envAmp * gn;
    K.w0 = base;      // 保留字段名给矢量层当"特征角频率"用
    K.base = base;
  };

  /* --------------------------------------------------------------- 光场渲染 */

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

    // 等值线距离 → 像素：dpx = |δg| · (H/2) / (invSp · |∇u|)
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

      // ---- 卷度扭曲：dx = κ·∂T/∂y, dy = −κ·∂T/∂x ----
      var dx = 0, dy = 0, k, s, arg, c;
      for (k = 0; k < nW; k++) {
        arg = wKx[k] * fx + wKy[k] * fy + wPh[k];
        s = SIN[((arg * TBK) | 0) & TBM];
        dx -= wA[k] * wKy[k] * s;
        dy += wA[k] * wKx[k] * s;
      }
      var qx = fx + dx * warpG, qy = fy + dy * warpG;

      // ---- 谱合成纹理 + 梯度 ----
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

      // ---- 花瓣 / 同心环（cos(4n·m)·cos(k·ln r + φ)），解析梯度 ----
      var lnr = PLNR[i], invR = PINVR[i];
      for (k = 0; k < nm; k++) {
        arg = mk[k] * lnr + mph[k];
        var ii2 = ((arg * TBK) | 0) & TBM;
        var cr = COS[ii2], sr = SIN[ii2];
        var ddr = -mw[k] * mk[k] * sr * invR;        // ∂/∂r
        if (k === 0) {
          u += mw[k] * cr;
          gx += ddr * cm; gy += ddr * sm;
        } else {
          var cn = PCS[(i << 3) + (k << 1)], sn = PCS[(i << 3) + (k << 1) + 1];
          var ddt = -4 * k * mw[k] * sn * cr * invR;  // (1/r)·∂/∂m
          u += mw[k] * cn * cr;
          var dr = ddr * cn;
          gx += dr * cm - ddt * sm;
          gy += dr * sm + ddt * cm;
        }
      }

      // ---- 几何势 A：八边形  A·cos(κ·r·S(m) + φ)，V = r·S 的等值线是正八边形 ----
      var rr = PR[i];
      var Sc = GOS[i], dSc = GODS[i];
      arg = kOct * rr * Sc + phOct;
      var ig = ((arg * TBK) | 0) & TBM;
      var cg = COS[ig], sg = SIN[ig];
      u += aOct * cg;
      var gkO = -aOct * kOct * sg;                       // ∂/∂V
      gx += gkO * (Sc * cm - dSc * sm);
      gy += gkO * (Sc * sm + dSc * cm);

      // ---- 几何势 B：花瓣  E(r)·cos(κ·r·S(m) + φ)，V = r·S 的等值线是 8 瓣玫瑰线 ----
      var Sp = GPS[i], dSp = GPDS[i], Ew = GPE[i];
      arg = kPet * rr * Sp + phPet;
      var ip = ((arg * TBK) | 0) & TBM;
      var cp = COS[ip], sp = SIN[ip];
      u += aPet * Ew * cp;
      var grr = aPet * (GPER[i] * cp - Ew * sp * kPet * Sp);   // ∂/∂r
      var gmm = -aPet * Ew * sp * kPet * dSp;                   // (1/r)·∂/∂m
      gx += grr * cm - gmm * sm;
      gy += grr * sm + gmm * cm;

      // ---- 低频包络（明暗云团、暗洞）----
      var bl = 0;
      for (k = 0; k < nB; k++) {
        arg = bKx[k] * qx + bKy[k] * qy + bPh[k];
        var ii3 = ((arg * TBK) | 0) & TBM;
        bl += bA[k] * COS[ii3];
        var sb = SIN[ii3];
        gx -= bA[k] * bKx[k] * sb; gy -= bA[k] * bKy[k] * sb;
      }

      // ---- 等值线族：g = (u − c)/Δ ----
      var g = (u - sweep) * invSp;
      var gi = g > 0 ? (g + 0.5) | 0 : (g - 0.5) | 0;
      var dg = g - gi; if (dg < 0) dg = -dg;

      var gu = Math.sqrt(gx * gx + gy * gy);
      if (gu < 0.35) gu = 0.35;
      var gmax = pxK * 0.30;                  // 相邻等值线至少隔 ~3.3px，抑制混叠
      if (gu > gmax) gu = gmax;
      var t = dg * pxK / gu;

      var s1 = 1 - t * invCore; if (s1 < 0) s1 = 0;
      var ridge = s1 * s1 * s1;                // 芯线
      var s2 = 1 - t * invHalo; if (s2 < 0) s2 = 0;
      var halo = s2 * s2;                      // 光晕
      var s3 = 1 - t * invBloom; if (s3 < 0) s3 = 0;
      var bloom = s3 * s3 * s3;                // 大范围晕染

      // 宽亮带：周期 2Δ 的带通，在偶数层等值线附近形成发光宽带
      var band = 0.5 + 0.5 * COS[((g * Math.PI * TBK) | 0) & TBM];
      band = band * band * band;

      var mask = PMASK[i];
      var belt = beltMin + beltSpan * ((bl + beltOff) * beltK > 1 ? 1 : ((bl + beltOff) * beltK < 0 ? 0 : (bl + beltOff) * beltK));

      var v = (ridge * gRidge + halo * gHalo + bloom * gBloom + band * gBand) * belt * mask;
      if (bl > 0) { var bg = bl * bl; if (bg > veilCap) bg = veilCap; v += bg * gVeil * belt * mask; }
      v += PCORE[i] * gCore;
      v *= preGain;
      // 胶片式肩部：1 − exp(−k·v)，高光柔和收拢不炸白
      v = 1 - Math.exp(-filmK * v);
      v += T.amb;

      var q = (v * 255) | 0;
      if (q > 255) q = 255; else if (q < 0) q = 0;
      if (grainOn) { q += PG[i]; if (q > 255) q = 255; else if (q < 0) q = 0; }

      var o = i << 2;
      d[o] = q; d[o + 1] = q; d[o + 2] = q; d[o + 3] = 255;
    }

    this.fctx.putImageData(this.fieldImg, 0, 0);
  };

  /* ------------------------------------------------------------ 标量场（矢量层用） */

  Engine.prototype.heroValue = function (X, Y, t) {
    var P = this.P, K = this.K;
    var th = Math.atan2(Y, X);
    var m = th % HALF_PI; if (m < 0) m += HALF_PI;
    if (m > WEDGE) m = HALF_PI - m;
    var r = Math.sqrt(X * X + Y * Y);
    if (r < 1e-6) r = 1e-6;
    var fx = r * Math.cos(m), fy = r * Math.sin(m);

    var dx = 0, dy = 0, k, arg;
    for (k = 0; k < P.warp.n; k++) {
      arg = P.warp.kx[k] * fx + P.warp.ky[k] * fy + K.wph[k];
      var s = Math.sin(arg);
      dx -= P.warp.a[k] * P.warp.ky[k] * s;
      dy += P.warp.a[k] * P.warp.kx[k] * s;
    }
    var qx = fx + dx * K.warp, qy = fy + dy * K.warp;

    var u = 0;
    for (k = 0; k < P.tex.n; k++) {
      arg = P.tex.kx[k] * qx + P.tex.ky[k] * qy + K.tph[k];
      u += P.tex.a[k] * Math.cos(arg);
    }
    var lnr = Math.log(r + R0);
    for (k = 0; k < P.modes.length; k++) {
      var md = P.modes[k];
      var cr = Math.cos(md.k * lnr + K.mph[k]);
      if (md.n === 0) u += K.mw[k] * cr;
      else u += K.mw[k] * Math.cos(4 * md.n * m) * cr;
    }
    // 几何势：与 renderField 完全一致的两项（八边形 / 花瓣）
    var gu = m - Math.PI / 8;
    var gS = Math.cos(Math.PI / 8 - Math.sqrt(gu * gu + GEO.octDelta * GEO.octDelta));
    u += K.geoOctA * Math.cos(K.geoOctK * r * gS + K.geoOctPh);
    var gc4 = Math.cos(4 * m);
    var gR = 0.42 + 0.58 * Math.pow(gc4 * gc4 + GEO.petEps * GEO.petEps, GEO.petPow * 0.5) / GEO_PET_GN;
    var gE = Math.exp(-r * r / (GEO.petRho * GEO.petRho));
    u += K.geoPetA * gE * Math.cos(K.geoPetK * r / gR + K.geoPetPh);
    for (k = 0; k < P.blob.n; k++) {
      arg = P.blob.kx[k] * qx + P.blob.ky[k] * qy + K.bph[k];
      u += P.blob.a[k] * Math.cos(arg);
    }
    return u;
  };

  /* --------------------------------------------------------------- 矢量层 */

  /* 到 8 条 D4 镜像缝（x=0, y=0, y=±x）的距离 */
  function seamDist(x, y) {
    var a = x < 0 ? -x : x, b = y < 0 ? -y : y;
    var d1 = a < b ? a : b;
    var d2 = (a - b) * 0.70710678; if (d2 < 0) d2 = -d2;
    return d1 < d2 ? d1 : d2;
  }

  Engine.prototype.drawLoops = function (t) {
    var ctx = this.ctx, K = this.K;
    var n1 = this.dpr / this.unit;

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

    var levels = [K.sweep];
    var total = 0;
    for (var li = 0; li < levels.length; li++) {
      var loops = traceIsolines(gw, gh, val, levels[li], x0, y0, dx, dy, cache);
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
        // 亮度：环越大越亮，并带一个随位置/时间游走的谐波（保持可循环）
        var alpha = clamp(0.16 + len * 0.10, 0.14, 0.85);
        alpha *= 0.68 + 0.32 * Math.sin(K.w0 * (0.37 + 0.29 * (l % 4)) * t + cx * 3.1 + cy * 5.3);

        ctx.beginPath();
        for (q = 0; q < pts.length; q++) {
          var X = cache.px[pts[q]], Yp = cache.py[pts[q]];
          if (q === 0) ctx.moveTo(X, Yp); else ctx.lineTo(X, Yp);
        }
        if (loops[l].closed) ctx.closePath();

        ctx.lineWidth = 8.0 * n1;
        ctx.strokeStyle = 'rgba(255,255,255,' + (alpha * 0.07).toFixed(3) + ')';
        ctx.stroke();
        ctx.lineWidth = 1.15 * n1;
        ctx.strokeStyle = 'rgba(255,255,255,' + alpha.toFixed(3) + ')';
        ctx.stroke();

        // 折叠缝交点光点：等值线穿过 8 条镜像缝时亮一颗（位置由场决定，
        // 随轮廓一起出现、移动、消失；取代原来钉在多边形顶点上的光点）
        var dDot = TUNE.dotR, aDot = TUNE.dotA;
        if (dDot > 0 && aDot > 0) {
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
        }
        total++;
      }
    }
    return total;
  };

  /* 火花与微尘 */
  Engine.prototype.drawSparks = function (t) {
    var ctx = this.ctx, P = this.P, K = this.K, w0 = K.w0, T = this.opts.loopSeconds;
    var i, s;

    for (i = 0; i < P.sparks.length; i++) {
      s = P.sparks[i];
      var th = s.th0 + s.thA * Math.sin(w0 * s.th * t + s.tp);
      var rr = s.r0 + s.rA * Math.sin(w0 * s.rh * t + s.rp);
      var x = Math.cos(th) * rr, y = Math.sin(th) * rr;
      var tw = Math.pow(0.5 + 0.5 * Math.sin(w0 * s.h * t + s.ph), 6);
      var a = s.bright * (0.10 + 0.90 * tw);
      if (a < 0.02) continue;
      var rad = s.size * (0.8 + 0.6 * tw);

      var grd = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.4);
      grd.addColorStop(0, 'rgba(255,255,255,' + (a * 0.95).toFixed(3) + ')');
      grd.addColorStop(0.3, 'rgba(255,255,255,' + (a * 0.4).toFixed(3) + ')');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(x, y, rad * 2.4, 0, TAU);
      ctx.fill();
    }

    for (i = 0; i < P.dust.length; i++) {
      s = P.dust[i];
      var th2 = s.th + s.thA * Math.sin(w0 * s.thH * t + s.thP);
      var x2 = Math.cos(th2) * s.r, y2 = Math.sin(th2) * s.r;
      var a2 = s.br * Math.pow(0.5 + 0.5 * Math.sin(w0 * s.h * t + s.ph), 3);
      if (a2 < 0.02) continue;
      ctx.fillStyle = 'rgba(255,255,255,' + (a2 * 0.8).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(x2, y2, s.s, 0, TAU);
      ctx.fill();
    }
  };

  /* ------------------------------------------------------------- 合成一帧 */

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
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = 'lighter';

      loops = this.drawLoops(t);
      this.drawSparks(t);

      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      this.stats.loops = loops;
    }
  };

  /* ------------------------------------------------------------- 主循环 */

  Engine.prototype._frame = function (now) {
    if (!this.playing) return;

    if (!this.lastNow) this.lastNow = now;
    var dt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (dt > 0.25) dt = 0.25;

    this.time += dt;                  // 时间单调前进：永不回绕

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
    this.time = t;                    // 非周期：t 是单调演化的"演化时间"，不再取模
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

  /* ==========================================================================
   * 4. 导出
   * ========================================================================== */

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
  WanHuaJing.traceIsolines = traceIsolines;
  WanHuaJing.buildParams = buildParams;
  WanHuaJing.attach = WanHuaJing;

  global.WanHuaJing = WanHuaJing;

})(typeof window !== 'undefined' ? window : this);

/* ==========================================================================
 *  博客背景启动：只画 canvas，不显示任何数据/HUD
 *  复用主题里已有的 #canvas 样式（fixed 全屏、z-index:-1 垫在内容后面）
 * ========================================================================== */
window.addEventListener('load', function () {
  var canvas = document.createElement('canvas');
  canvas.id = 'canvas';
  document.body.appendChild(canvas);

  var app = new WanHuaJing(canvas, {
    seed: 20250607,
    loopSeconds: 24,
    autoQuality: true,
    interactive: false
  });
  app.start();
});
