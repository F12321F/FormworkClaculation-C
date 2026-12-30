/**
 * 模板構件設計檢核（容許應力法）
 * 傳力路徑：合板 → 次墊條 → 主墊條 → 繫桿
 * 單位：N、mm、MPa
 */
(function (root) {
  'use strict';

  /** 等跨均布載重之係數：M = m·wL²、V = v·wL、δ = d·wL⁴/EI */
  const SUPPORT = {
    continuous: { m: 0.1, v: 0.6, d: 1 / 145, label: '連續梁（三跨以上）' },
    simple: { m: 0.125, v: 0.5, d: 5 / 384, label: '簡支梁' },
    cantilever: { m: 0.5, v: 1, d: 1 / 8, label: '懸臂' },
  };
  /** 懸臂撓度限制：以 2a/n 計（相當於跨距 2a 之梁），絕對值不變 */
  const cantDefl = (d) => ({ ratio: d.ratio > 0 ? d.ratio / 2 : 0, abs: d.abs, cant: true, base: d.ratio });

  /**
   * 單一構件檢核
   * @param {number} w   均布載重 (N/mm)
   * @param {number} L   跨距 (mm)
   * @param {object} sec 斷面 { I, Z, Aw, shearFactor, E, Fb, Fv }
   * @param {object} coef SUPPORT 係數
   * @param {object} defl { ratio, abs }  撓度限制 L/ratio 及絕對值 (mm，0 = 不限)
   */
  function checkBeam(w, L, sec, coef, defl) {
    const M = coef.m * w * L * L;
    const V = coef.v * w * L;
    const delta = (coef.d * w * L ** 4) / (sec.E * sec.I);
    const deltaAllow = Math.min(defl.ratio > 0 ? L / defl.ratio : Infinity, defl.abs > 0 ? defl.abs : Infinity);

    let bend, shear, Lb, Lv;
    if (sec.Mallow) {
      // 廠商公布之容許彎矩、容許剪力
      bend = { act: M / 1e6, allow: sec.Mallow / 1e6, unit: 'kN·m', sym: 'M' };
      shear = { act: V / 1e3, allow: sec.Vallow / 1e3, unit: 'kN', sym: 'V' };
      Lb = Math.sqrt(sec.Mallow / (coef.m * w));
      Lv = sec.Vallow / (coef.v * w);
    } else {
      const fb = M / sec.Z;
      const fv = (sec.shearFactor * V) / sec.Aw;
      bend = { act: fb, allow: sec.Fb, unit: 'MPa', sym: 'f<sub>b</sub>' };
      shear = { act: fv, allow: sec.Fv, unit: 'MPa', sym: 'f<sub>v</sub>' };
      Lb = Math.sqrt((sec.Fb * sec.Z) / (coef.m * w));
      Lv = (sec.Fv * sec.Aw) / (sec.shearFactor * coef.v * w);
    }
    const rb = bend.act / bend.allow, rv = shear.act / shear.allow, rd = delta / deltaAllow;

    // 容許最大跨距
    const Ld1 = defl.ratio > 0 ? Math.cbrt((sec.E * sec.I) / (coef.d * w * defl.ratio)) : Infinity;
    const Ld2 = defl.abs > 0 ? Math.pow((defl.abs * sec.E * sec.I) / (coef.d * w), 0.25) : Infinity;
    const Lmax = Math.min(Lb, Lv, Ld1, Ld2);
    const ctrl = Lmax === Lb ? '彎矩' : Lmax === Lv ? '剪力' : '撓度';

    return {
      w, L, M, V, bend, shear, fb: bend.act, fv: shear.act, delta, deltaAllow, rb, rv, rd,
      ratio: Math.max(rb, rv, rd), ok: rb <= 1 && rv <= 1 && rd <= 1,
      Lmax, Lctrl: ctrl,
    };
  }

  /**
   * 模板系統設計
   * @param {object} p
   * @param {number} p.pressure 設計側壓力 (kPa)
   * @param {object} p.plywood  合板斷面
   * @param {object} p.secondary 次墊條斷面
   * @param {object} p.primary   主墊條斷面
   * @param {number} p.s1 次墊條間距（合板跨距）mm
   * @param {number} p.s2 主墊條間距（次墊條跨距）mm
   * @param {number} p.s3 繫桿間距（主墊條跨距）mm
   * @param {string} p.support 'continuous' | 'simple'
   * @param {object} p.defl { ratio, abs }
   * @param {number} [p.tieCapacity] 繫桿容許拉力 (kN)，0 或未填 = 不檢核
   * @param {string} [p.primarySupport] 主墊條支承條件（柱箍為單跨，應取 'simple'），預設同 support
   * @param {number} [p.tieShare=1] 繫桿負擔比例：牆（格狀對拉）= 1；柱箍兩端各一支 = 0.5
   */
  function designFormwork(p) {
    const errors = [];
    if (!(p.pressure > 0)) errors.push('設計側壓力須大於 0');
    ['s1', 's2', 's3'].forEach((k) => { if (!(p[k] > 0)) errors.push(`間距 ${k} 須大於 0`); });
    const deflPly = p.deflPly || p.defl;
    const deflSteel = p.deflSteel || p.defl;
    const hasLimit = (d) => d && (d.ratio > 0 || d.abs > 0);
    if (!hasLimit(deflPly) || !hasLimit(deflSteel)) errors.push('合板及鋼材須各設定至少一項撓度限制（L/n 或上限 mm）');
    const coef = SUPPORT[p.support];
    if (!coef) errors.push('支承條件無效');
    if (errors.length) return { ok: false, errors };

    const q = p.pressure / 1000; // kPa → N/mm²
    const members = [];

    const coefPrimary = (p.primarySupport && typeof p.primarySupport === 'object') ? p.primarySupport : SUPPORT[p.primarySupport] || coef; // 物件＝依實際支點分析之等效係數
    const add = (key, label, sec, w, L, tribLabel, c = coef, dOverride) => {
      const defl = dOverride || (key === 'plywood' ? deflPly : deflSteel);
      members.push({ key, label, sec, tribLabel, supportLabel: c.label, model: c.beam ? 'beam' : Object.keys(SUPPORT).find((k) => SUPPORT[k] === c) || 'continuous', beam: c.beam || null, defl, ...checkBeam(w, L, sec, c, defl) });
    };

    // 合板：取 1 m 寬板帶，跨距 = 次墊條間距
    // 依實際側壓分佈檢核時，各構件取控制位置之局部壓力（p.cases）；牆模上頂樑分段配置時合板取 p·s² 最大之列距
    const cs = p.cases || {};
    if (cs.plywood) add('plywood', '合板', p.plywood, cs.plywood.q / 1000 * p.plywood.b, cs.plywood.L, `1 m 寬板帶，${cs.plywood.label}`);
    else add('plywood', '合板', p.plywood, q * p.plywood.b, p.s1, '1 m 寬板帶');
    const qq = (cse) => (cse && cse.q > 0 ? cse.q / 1000 : q);
    const at = (cse) => (cse && cse.label ? `，${cse.label}` : '');
    // 次墊條：負擔寬度 s1，跨距 = 主墊條間距
    const b1 = (cse) => (cse && cse.s1 > 0 ? cse.s1 : p.s1);
    add('secondary', '次墊條', p.secondary, qq(cs.secondary) * b1(cs.secondary), cs.secondary ? cs.secondary.L : p.s2, `負擔寬度 ${Math.round(b1(cs.secondary))} mm${at(cs.secondary)}`);
    // 次墊條端部懸臂（模板上下端最外一層主墊條以外）
    const aC = cs.cantilever ? cs.cantilever.L : p.cantilever;
    if (aC > 0) add('cantilever', '次墊條端部懸臂', p.secondary, qq(cs.cantilever) * b1(cs.cantilever), aC, `負擔寬度 ${Math.round(b1(cs.cantilever))} mm${at(cs.cantilever)}`, SUPPORT.cantilever, cantDefl(deflSteel));
    // 主墊條：負擔寬度（次墊條反力以均布載重近似），跨距 = 繫桿間距
    const t2 = cs.primary ? cs.primary.trib : p.trib2 > 0 ? p.trib2 : p.s2;
    add('primary', '主墊條', p.primary, qq(cs.primary) * t2, p.s3, `負擔寬度 ${Math.round(t2)} mm${at(cs.primary)}`, coefPrimary);
    // 主墊條端部懸臂（牆模直立蜂巢鋼於最上、最下支螺桿以外）
    if (cs.priCantilever && cs.priCantilever.L > 0) add('priCantilever', '主墊條端部懸臂', p.primary, qq(cs.priCantilever) * t2, cs.priCantilever.L, `負擔寬度 ${Math.round(t2)} mm${at(cs.priCantilever)}`, SUPPORT.cantilever, cantDefl(deflSteel));

    // 繫桿拉力（負擔面積法）：T = share·p·負擔高度·負擔寬度
    const share = p.tieShare > 0 ? p.tieShare : 1;
    const tt = cs.tie ? cs.tie.trib : t2;
    const tieW = p.tieWidth > 0 ? p.tieWidth : p.s3;
    const tieForce = (share * qq(cs.tie) * tt * tieW) / 1000; // kN
    const tie = {
      force: tieForce, share, width: tieW, trib: tt, q: qq(cs.tie) * 1000, label: cs.tie ? cs.tie.label : '',
      capacity: p.tieCapacity > 0 ? p.tieCapacity : null,
    };
    tie.ratio = tie.capacity ? tieForce / tie.capacity : null;
    tie.ok = tie.capacity ? tie.ratio <= 1 : null;

    const allOk = members.every((m) => m.ok) && tie.ok !== false;
    return { ok: true, coef, members, tie, allOk };
  }

  /** AISC-ASD89 容許壓應力 Fa (MPa) */
  function FaASD(Fy, E, KLr) {
    const Cc = Math.sqrt((2 * Math.PI ** 2 * E) / Fy);
    if (KLr <= Cc) {
      const rr = KLr / Cc, FS = 5 / 3 + (3 * rr) / 8 - rr ** 3 / 8;
      return ((1 - (rr * rr) / 2) * Fy) / FS;
    }
    return (12 * Math.PI ** 2 * E) / (23 * KLr * KLr);
  }
  const pipe = (D, t) => { const d = D - 2 * t; const A = (Math.PI / 4) * (D * D - d * d); const I = (Math.PI / 64) * (D ** 4 - d ** 4); return { A, I, r: Math.sqrt(I / A) }; };

  /**
   * 斜撐軸壓容許值 (kN)
   * - 可調斜撐桿：外管全長 K=1 挫屈；牙管外露段 e = L − Lmin + 300 mm，以懸臂 K=2 檢核
   * - 蜂巢鋼斜撐：蜂巢鋼淨斷面、弱軸 r，全長 K=1；調整器 Ø45 牙條（根徑 40）外露段 K=2
   */
  function braceCapacity(o) {
    const E = o.E || 205940; // 鋼管／調整器 E（預設 2.1×10⁶ kgf/cm²）；蜂巢鋼依型錄 E
    const Ebb = (o.bb && o.bb.E) || 200000;
    const parts = [];
    if (o.type === 'adj') {
      const m = o.model, tb = pipe(m.D, m.t), sc = pipe(m.screwD, m.screwT);
      const k1 = o.L / tb.r, e = Math.max(300, o.L - m.min + 300), k2 = (2 * e) / sc.r;
      parts.push({ name: `外管 ${m.tube}（KL = ${Math.round(o.L)}）`, KLr: k1, Fa: FaASD(o.Fy, E, k1), A: tb.A });
      parts.push({ name: `牙管 Ø48.3×5.0t（外露 ${Math.round(e)}，K = 2）`, KLr: k2, Fa: FaASD(o.Fy, E, k2), A: sc.A });
    } else {
      const bb = o.bb, r = bb.ry || Math.sqrt(bb.Iy / bb.A), k1 = o.L / r;
      parts.push({ name: `蜂巢鋼（淨斷面 ${bb.A} mm²，弱軸 r<sub>yy</sub> = ${r.toFixed(1)}）`, KLr: k1, Fa: FaASD(bb.Fy, Ebb, k1), A: bb.A });
      const ad = o.adj, A = (Math.PI / 4) * ad.rootDia ** 2, r2 = ad.rootDia / 4, k2 = (2 * o.adjLen) / r2;
      parts.push({ name: `調整器 Ø${ad.dia}（根徑 ${ad.rootDia}，外露 ${Math.round(o.adjLen)}，K = 2）`, KLr: k2, Fa: FaASD(o.Fy, E, k2), A });
    }
    parts.forEach((p) => { p.Pa = (p.Fa * p.A) / 1000; });
    const gov = parts.reduce((a, b) => (b.Pa < a.Pa ? b : a));
    return { parts, Pa: gov.Pa, gov };
  }

  /** 合板片數估算：每一面取較省之擺放方向 */
  function plywoodSheets(faces, height, size) {
    let total = 0;
    const detail = faces.map((fw) => {
      const a = Math.ceil(fw / size.w) * Math.ceil(height / size.l);
      const b = Math.ceil(fw / size.l) * Math.ceil(height / size.w);
      const n = Math.min(a, b);
      total += n;
      return { width: fw, sheets: n, vertical: a <= b };
    });
    const area = faces.reduce((s, fw) => s + fw * height, 0) / 1e6;
    const sheetArea = (size.w * size.l) / 1e6;
    return { detail, total, area, usage: area / (total * sheetArea) };
  }

  /**
   * 給定跨距時，構件可承受之最大均布載重 w (N/mm)（彎曲、剪力、撓度取小）
   */
  function maxLoad(sec, L, coef, defl) {
    const wb = sec.Mallow ? sec.Mallow / (coef.m * L * L) : (sec.Fb * sec.Z) / (coef.m * L * L);
    const wv = sec.Mallow ? sec.Vallow / (coef.v * L) : (sec.Fv * sec.Aw) / (sec.shearFactor * coef.v * L);
    const wd1 = defl.ratio > 0 ? (sec.E * sec.I) / (coef.d * L ** 3 * defl.ratio) : Infinity;
    const wd2 = defl.abs > 0 ? (defl.abs * sec.E * sec.I) / (coef.d * L ** 4) : Infinity;
    return Math.min(wb, wv, wd1, wd2);
  }

  /** 給定均布載重時之容許最大跨距 (mm) */
  function maxSpan(sec, w, coef, defl) {
    return checkBeam(w, 1000, sec, coef, defl).Lmax;
  }

  /**
   * 連續梁分析（有限元素，Euler–Bernoulli）：鉸支點位於 sup[]，兩端自由；載重 q(x)（N/mm，可隨位置變化）作用於 [a, b]。
   * 回傳各支點反力 R[]（N）、最大彎矩 M（N·mm）、最大剪力 V（N）、最大撓度 dEI（撓度 × EI，N·mm³）。
   * 用於螺桿（支點）反力：中間支點反力大於平均分配（兩跨約 1.25wL、多跨約 1.1wL），端部外伸亦會增加端支點反力。
   */
  function beamAnalyze(sup, q, a, b, ne = 80) {
    const S = [...new Set(sup.map((x) => Math.round(x * 10) / 10))].sort((x, y) => x - y);
    const x0 = Math.min(a, S[0]), x1 = Math.max(b, S[S.length - 1]);
    const key = new Set([x0, x1, a, b, ...S].map((x) => Math.round(x * 10) / 10));
    const ks = [...key].sort((x, y) => x - y), xs = [];
    for (let i = 0; i < ks.length - 1; i++) { const n = Math.max(1, Math.round(((ks[i + 1] - ks[i]) / (x1 - x0)) * ne)); for (let k = 0; k < n; k++) xs.push(ks[i] + ((ks[i + 1] - ks[i]) * k) / n); }
    xs.push(ks[ks.length - 1]);
    const N = xs.length, nd = 2 * N, K = Array.from({ length: nd }, () => new Float64Array(nd)), F = new Float64Array(nd), qe = [];
    for (let e = 0; e < N - 1; e++) {
      const L = xs[e + 1] - xs[e], xm = (xs[e] + xs[e + 1]) / 2, w = xm >= a && xm <= b ? q(xm) : 0; qe.push(w);
      const k = [[12, 6 * L, -12, 6 * L], [6 * L, 4 * L * L, -6 * L, 2 * L * L], [-12, -6 * L, 12, -6 * L], [6 * L, 2 * L * L, -6 * L, 4 * L * L]].map((r) => r.map((v) => v / L ** 3));
      const f = [w * L / 2, w * L * L / 12, w * L / 2, -w * L * L / 12], d = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
      for (let i = 0; i < 4; i++) { F[d[i]] += f[i]; for (let j = 0; j < 4; j++) K[d[i]][d[j]] += k[i][j]; }
    }
    const fixed = S.map((x) => 2 * xs.findIndex((v) => Math.abs(v - x) < 0.06));
    const free = [...Array(nd).keys()].filter((i) => !fixed.includes(i));
    // 解 K_ff u_f = F_f（高斯消去）
    const n = free.length, A = free.map((i) => free.map((j) => K[i][j])), B = free.map((i) => F[i]);
    for (let c = 0; c < n; c++) {
      let pv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[pv][c])) pv = r;
      [A[c], A[pv]] = [A[pv], A[c]]; [B[c], B[pv]] = [B[pv], B[c]];
      for (let r = c + 1; r < n; r++) { const m = A[r][c] / A[c][c]; if (!m) continue; for (let k2 = c; k2 < n; k2++) A[r][k2] -= m * A[c][k2]; B[r] -= m * B[c]; }
    }
    const uf = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) { let t = B[r]; for (let k2 = r + 1; k2 < n; k2++) t -= A[r][k2] * uf[k2]; uf[r] = t / A[r][r]; }
    const u = new Float64Array(nd); free.forEach((i, k2) => { u[i] = uf[k2]; });
    const R = fixed.map((i) => K[i].reduce((t, v, j) => t + v * u[j], 0) - F[i]);
    // 各元素端點內力（單位 EI = 1，彎矩、剪力與 EI 無關）
    let M = 0, V = 0, D = 0;
    const cv = { xs: [], V: [], M: [], d: [] };
    for (let e = 0; e < N - 1; e++) {
      const L = xs[e + 1] - xs[e], w = qe[e], d = [u[2 * e], u[2 * e + 1], u[2 * e + 2], u[2 * e + 3]];
      const V1 = (12 * d[0] + 6 * L * d[1] - 12 * d[2] + 6 * L * d[3]) / L ** 3 - w * L / 2;
      const M1 = (6 * L * d[0] + 4 * L * L * d[1] - 6 * L * d[2] + 2 * L * L * d[3]) / L ** 3 - w * L * L / 12;
      const Mm = -M1 + V1 * L / 2 + w * L * L / 8, M2 = -M1 + V1 * L + w * L * L / 2; // 元素中點、右端彎矩（V1、M1 為節點作用於元素之端力）
      M = Math.max(M, Math.abs(M1), Math.abs(Mm), Math.abs(M2)); V = Math.max(V, Math.abs(V1), Math.abs(V1 + w * L));
      D = Math.max(D, Math.abs(d[0]), Math.abs(d[2]));
      // 曲線（x 自梁左端起算；V 左端為正、M 正彎矩為正、d 向載重方向為正，d 為撓度 × EI）
      const xa = xs[e] - x0;
      cv.xs.push(xa, xa + L / 2, xa + L); cv.V.push(-V1, -(V1 + w * L / 2), -(V1 + w * L)); cv.M.push(M1, -Mm, -M2); cv.d.push(d[0], (d[0] + d[2]) / 2 + L * (d[1] - d[3]) / 8, d[2]);
    }
    return { R, sup: S, M, V, dEI: D, x0, len: x1 - x0, curve: cv };
  }

  const api = { SUPPORT, cantDefl, beamAnalyze, FaASD, braceCapacity, checkBeam, maxLoad, maxSpan, designFormwork, plywoodSheets };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkDesign = api;
})(typeof self !== 'undefined' ? self : this);
