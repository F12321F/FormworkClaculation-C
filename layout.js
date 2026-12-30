/**
 * 模板配置計算（純函式）
 * 依合板尺寸、墊條最大間距配置次墊條、主墊條位置，並選定構件長度與數量。
 * 單位：mm
 */
(function (root) {
  'use strict';

  /**
   * 在必要位置之間等分補點，使相鄰間距不超過 maxSpacing
   * @param {number[]} required 必要位置（會排序、合併過近者）
   * @param {number} maxSpacing
   * @param {number} [mergeTol=60] 相距小於此值之必要位置合併為一點
   */
  function distribute(required, maxSpacing, mergeTol = 60, keep = []) {
    const req = [...required].sort((a, b) => a - b);
    const isKeep = (x) => keep.some((k) => Math.abs(k - x) < 1e-6);
    const merged = [];
    req.forEach((x) => {
      const last = merged[merged.length - 1];
      if (last !== undefined && x - last < mergeTol) {
        // 合併過近之點：優先保留必要點（如合板接縫），否則取中點
        merged[merged.length - 1] = isKeep(last) ? last : isKeep(x) ? x : (last + x) / 2;
      } else merged.push(x);
    });
    const pos = [merged[0]];
    let maxGap = 0;
    for (let i = 1; i < merged.length; i++) {
      const a = merged[i - 1], b = merged[i], len = b - a;
      const n = Math.max(1, Math.ceil(len / maxSpacing - 1e-9));
      for (let k = 1; k <= n; k++) pos.push(a + (len * k) / n);
      maxGap = Math.max(maxGap, len / n);
    }
    return { positions: pos, maxGap };
  }

  /**
   * 依側壓分段配置（下密上疏）：相鄰必要點間，各間距 ≤ sFn(下緣 z)（下緣壓力較大）；
   * 以最少支數排列，並以同一比例 λ 縮小各間距使末點恰落在必要點上
   */
  /** 牆模最上列上頂樑距模板頂（依公司圖 140） */
  const WALL_TOP_TB = 140;

  function distributeFn(required, sFn, mergeTol = 60, keep = []) {
    const base = distribute(required, Infinity, mergeTol, keep).positions;
    const pos = [base[0]];
    let maxGap = 0;
    const step = (x) => Math.max(50, sFn(x));
    const walk = (a, lam, n) => { let x = a; for (let k = 0; k < n; k++) x += lam * step(x); return x; };
    const valid = (a, g) => { let x = a; for (const d of g) { if (d > step(x) + 1e-6) return false; x += d; } return true; };
    for (let i = 1; i < base.length; i++) {
      const a = base[i - 1], b = base[i], len = b - a;
      let n = 1;
      while (walk(a, 1, n) < b - 1e-6) n++;
      let g = null;
      for (; !g; n++) {
        let lo = 0, hi = 1; // 求 λ：n 步恰到 b
        for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (walk(a, m, n) < b) lo = m; else hi = m; }
        const raw = []; let x = a;
        for (let k = 0; k < n; k++) { const d = hi * step(x); raw.push(d); x += d; }
        // 列距取 5 mm 整數：先各取下整，差額以 5 mm 由上而下補回（各格仍 ≤ 該高度容許列距）
        const r5 = Math.abs(len / 5 - Math.round(len / 5)) < 1e-6;
        if (!r5) { g = raw; break; }
        const t = raw.map((d) => Math.floor(d / 5 + 1e-9) * 5);
        let def = Math.round((len - t.reduce((u, v) => u + v, 0)) / 5);
        let moved = true;
        while (def > 0 && moved) {
          moved = false;
          for (let k = n - 1; k >= 0 && def > 0; k--) { t[k] += 5; if (valid(a, t)) { def--; moved = true; } else t[k] -= 5; }
        }
        if (def === 0) g = t;
      }
      let x = a;
      g.forEach((d, k) => { x += d; if (k < g.length - 1) pos.push(Math.round(x)); maxGap = Math.max(maxGap, d); });
      pos.push(b);
    }
    return { positions: pos, maxGap: Math.round(maxGap) };
  }


  /**
   * 主墊條高度位置（距模板底 z）
   * - 必要位置（上頂樑搭接段內之主墊條）必設
   * - 容許間距可隨高度變化：sFn(z) = 下緣在 z 之間距上限（依實際側壓分佈，上段壓力小、間距可放大）
   * - 端段取最少層數，並以同一比例 λ 縮小間距及端部懸臂（使用率一致）；位置取 10 mm 整數
   * @param {number} H 模板高度
   * @param {number[]} joints 必要位置
   * @param {number|function} s 間距上限（定值或 z => 值）
   * @param {number} aMax 端部容許懸臂（底、頂共用；可另以 o.aTop 指定頂部）
   * @param {number} [minBot=130] 最下層距底最小值
   * @param {number} [minTop=130] 最上層距頂最小值
   * @param {number} [botMax=∞] 最下層距底上限（防漏漿）
   * @param {object} [o] { aTop }
   */
  function priLevels(H, joints, s, aMax, minBot = 130, minTop = 130, botMax = Infinity, o = {}) {
    const r10 = (x) => Math.round(x / 10) * 10;
    const sFn = typeof s === 'function' ? (z) => Math.max(s(z) - 10, 50) : () => Math.max(s - 10, 50);
    const Ab = Math.max(Math.min(aMax - 10, botMax - 5), minBot);
    const At = Math.max((o.aTop ?? aMax) - 10, 0);
    const js = joints.filter((z) => z >= minBot && z <= H - minTop).sort((a, b) => a - b);
    const upSteps = (from, k, lam) => { const r = []; let z = from; for (let i = 0; i < k; i++) { z += lam * sFn(z); r.push(z); } return r; };
    const downStep = (z, lam) => { let g = lam * sFn(z); for (let i = 0; i < 6; i++) g = lam * sFn(z - g); return z - g; };
    const downSteps = (from, k, lam) => { const r = []; let z = from; for (let i = 0; i < k; i++) { z = downStep(z, lam); r.push(z); } return r; };
    const bisect = (f) => { let lo = 0.05, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; } return hi; };
    // 往上至模板頂：剩餘懸臂 ≤ λ·At
    const topSeg = (from) => {
      if (H - from <= At) return [];
      let k = 1;
      while (k < 60 && H - upSteps(from, k, 1)[k - 1] > At) k++;
      const lam = bisect((l) => (H - upSteps(from, k, l)[k - 1]) - l * At);
      return upSteps(from, k, lam).map((z) => Math.min(z, H - minTop));
    };
    // 往下至模板底：最下層距底 ≤ λ·Ab
    const botSeg = (from) => {
      if (from <= Ab) return [];
      let k = 1;
      while (k < 60 && downSteps(from, k, 1)[k - 1] > Ab) k++;
      const lam = bisect((l) => downSteps(from, k, l)[k - 1] - l * Ab);
      return downSteps(from, k, lam).map((z) => Math.max(z, minBot));
    };
    // 兩必要點之間：等比例步距剛好到達上點
    const midSeg = (a, b) => {
      if (b - a <= sFn(a)) return [];
      let k = 1;
      while (k < 60 && upSteps(a, k, 1)[k - 1] < b) k++;
      // k 步可到達 b；取 k-1 個中間點，λ 使第 k 步恰落在 b
      const lam = bisect((l) => b - upSteps(a, k, l)[k - 1]);
      return upSteps(a, k - 1, lam);
    };
    let pos;
    if (js.length) {
      pos = [js[0]];
      for (let i = 1; i < js.length; i++) { pos.push(...midSeg(js[i - 1], js[i]), js[i]); }
      botSeg(js[0]).forEach((z) => pos.unshift(z));
      pos.push(...topSeg(js[js.length - 1]));
    } else {
      // 無必要點：最下層 λ·Ab，往上 k 步，頂部懸臂 ≤ λ·At
      const run = (k, l) => { const z0 = Math.max(minBot, l * Ab); return [z0, ...upSteps(z0, k, l)]; };
      let k = 0;
      while (k < 60 && H - run(k, 1)[k] > At) k++;
      const lam = bisect((l) => (H - run(k, l)[k]) - l * At);
      pos = run(k, lam).map((z) => Math.min(z, H - minTop));
    }
    pos = pos.map(r10);
    // 可統一間距時採等間距（較易施工）：以最下段間距（最大側壓處，最小者）往上等距排列，
    // 層數不變；僅在頂部懸臂仍 ≤ 容許、且各間距 ≤ 該處容許間距時採用
    if (!js.length && pos.length >= 3) {
      const n = pos.length, z0 = pos[0];
      const need = Math.ceil((H - At - z0) / (n - 1) / 10) * 10;
      const g = Math.max(pos[1] - pos[0], need);
      const uni = Array.from({ length: n }, (_, i) => z0 + i * g);
      const ok = H - uni[n - 1] >= minTop && H - uni[n - 1] <= At && uni.every((z, i) => i === 0 || z - uni[i - 1] <= sFn(uni[i - 1]));
      if (ok) pos = uni;
    }
    let maxGap = 0;
    for (let i = 1; i < pos.length; i++) maxGap = Math.max(maxGap, pos[i] - pos[i - 1]);
    return { positions: pos, maxGap, bottomGap: pos[0], topGap: H - pos[pos.length - 1] };
  }

  /**
   * 螺桿高度等間距化（牆）：層數不變，搜尋最下層 z0 與間距 g，使 z0 + k·g 全部避開上頂樑列／加勁板／封板，
   * 且各間距 ≤ 該處容許間距、底部 ≤ 容許懸臂、頂部懸臂 ≤ 容許；取 g 最小者（同 g 取最接近原配置）。找不到則維持原配置
   */
  function uniformLevels(pos, H, s, aBot, aTop, minBot, minTop, botMax, clash) {
    const n = pos.length;
    if (n < 2) return pos;
    const sF = (z) => (typeof s === 'function' ? s(z) : s) - 10;
    const Ab = Math.min(aBot - 10, botMax - 5), At = aTop - 10;
    let best = null;
    for (let z0 = Math.ceil(minBot / 5) * 5; z0 <= Ab; z0 += 5) {
      if (clash(z0)) continue;
      for (let g = Math.max(50, Math.ceil((H - At - z0) / (n - 1) / 5) * 5); g <= sF(z0); g += 5) {
        const zs = Array.from({ length: n }, (_, i) => z0 + i * g);
        if (H - zs[n - 1] < minTop) break;
        if (zs.some(clash) || !zs.every((z, i) => i === 0 || g <= sF(zs[i - 1]))) continue;
        if (!best || g < best.g || (g === best.g && Math.abs(z0 - pos[0]) < Math.abs(best.z0 - pos[0]))) best = { g, z0, zs };
        break;
      }
    }
    return best ? best.zs : pos;
  }

  /** 以標準長度組合達到所需長度：先取最長者，餘數取不小於餘數之最短標準長度 */
  function combineLengths(need, std) {
    const max = std[std.length - 1];
    const pieces = [];
    let rest = need;
    while (rest > max) { pieces.push(max); rest -= max; }
    if (rest > 0) pieces.push(std.find((l) => l >= rest - 1e-9));
    return { pieces, total: pieces.reduce((a, b) => a + b, 0) };
  }

  /** 斜拉桿座 Angle Bracket（俯視，u 沿蜂巢鋼軸、正向遠離自由端，v 自插銷向外，插銷為原點）：
   *  依公司 3D 圖塊 Angle_Bracket（全高 125、板厚 6）：
   *  方管 60×40 長 80，插入蜂巢鋼中央縫（插銷孔 Ø21 距外緣 40，六角插銷＋髮夾）：u∈[−30,30]、v∈[−40,40]；
   *  底板 140.5×125×6t：u∈[−110.5,30]、v∈[40,46]，中央長槽寬 25 自 u = −110.5（開口）至 u = 6；
   *  直立板 6t：u∈[−65.5,−59.5]、v∈[46,135.5]，中央開口寬 25 自底板至 v = 116；
   *  45° 斜板 6t：內面 u + v = 76（u −65.5～30），中央長孔寬 25、沿斜面長 55（s∈[−106.3,−51.3]，s = (u − v)/√2）；
   *  三角肋板 2 片（上下各一，距中心 ±40.5，不擋螺桿）：(−59.5,46)–(30,46)–(−59.5,135.5)。
   *  螺桿（於全高中央）穿底板長槽、直立板開口與斜板長孔，角度可微調（取 45° ± tilt）；盤帽 WN-92P 底板 118×118 壓斜板外面、頭部活動式可隨螺桿角度轉動 */
  const DIAG_SEAT = (() => {
    const R2 = Math.SQRT2, ni = 76 / R2, no = ni + 6, sn = (q, n) => [(n + q) / R2, (n - q) / R2];
    const plateS = [(-65.5 - 141.5) / R2, (30 - 46) / R2]; // 斜板內面 s 範圍（u −65.5、v 141.5 至 u 30、v 46）
    const slot = [-106.3, -51.3];
    const solids = [
      [[-30, -40], [30, -40], [30, 40], [-30, 40]], // 方管
      [[6, 40], [30, 40], [30, 46], [6, 46]], // 底板長槽外段
      [[-65.5, 116], [-59.5, 116], [-59.5, 135.5], [-65.5, 135.5]], // 直立板開口上方
      [sn(plateS[0], ni), sn(slot[0], ni), sn(slot[0], no), sn(plateS[0], no)], // 斜板長孔兩側
      [sn(slot[1], ni), sn(plateS[1], ni), sn(plateS[1], no), sn(slot[1], no)],
    ];
    return { pinIn: 40, ni, no, slot, solids, tilt: 15, r: 8.5 + 1, nutB: 118, plateS, overhang: 15, baseSlot: [-110.5, 6], vertOpen: [46, 116] };
  })();
  const d2seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1); t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  const segX = (a, b, c, d) => { const o = (p, q, w) => Math.sign((q[0] - p[0]) * (w[1] - p[1]) - (q[1] - p[1]) * (w[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
  const inPoly = (p, P) => P.every((a, i) => { const b = P[(i + 1) % P.length]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0; });
  function segPoly(a, b, P) {
    if (inPoly(a, P)) return -1;
    let m = Infinity;
    for (let i = 0; i < P.length; i++) { const c = P[i], d = P[(i + 1) % P.length]; if (segX(a, b, c, d)) return -1; m = Math.min(m, d2seg(c, a, b), d2seg(a, c, d), d2seg(b, c, d)); }
    return m;
  }
  /** 螺桿於外緣 v = 40 之穿出點 ue、與蜂巢鋼軸夾角 th（rad）時，螺桿與斜拉桿座本體之淨距；不穿斜板長孔者為 −1。另回傳盤帽點距穿出點 tc */
  function seatClear(ue, th) {
    const S = DIAG_SEAT, c = Math.cos(th), sn = Math.sin(th), R2 = Math.SQRT2;
    const n0 = (ue + 40) / R2, dn = (c + sn) / R2, tc = (S.no - n0) / dn;
    const q = ((ue + c * tc) - (40 + sn * tc)) / R2;
    if (q < S.slot[0] || q > S.slot[1]) return { c: -1, tc };
    if (q - S.nutB / 2 < S.plateS[0] - S.overhang || q + S.nutB / 2 > S.plateS[1] + S.overhang) return { c: -1, tc }; // 盤帽底板 118 須壓於斜板上（兩端外伸 ≤ 15）
    const t0 = -80 / sn, t1 = tc + 3 / dn, a = [ue + c * t0, 40 + sn * t0], b = [ue + c * t1, 40 + sn * t1];
    return { c: Math.min(...S.solids.map((P) => segPoly(a, b, P))), tc };
  }
  /** 可行表：角度（度，45 ± tilt）→ 穿出點 ue 可行區間 */
  DIAG_SEAT.table = (() => {
    const t = {};
    for (let deg = 45 - DIAG_SEAT.tilt; deg <= 45 + DIAG_SEAT.tilt; deg++) {
      const th = deg * Math.PI / 180, ok = [];
      for (let ue = -450; ue <= 50; ue++) { const r = seatClear(ue, th); if (r.c >= DIAG_SEAT.r) ok.push(ue); }
      if (ok.length) t[deg] = { lo: ok[0], hi: ok[ok.length - 1], tc: seatClear((ok[0] + ok[ok.length - 1]) / 2, th).tc };
    }
    return t;
  })();
  /** 蜂巢鋼可插六角插銷之小孔位置（型錄 p.4）：各段距端 150 起每 150（兩大孔之間），扣除與加勁板同位置者；
   *  pieces 依序自量測起點排列，回傳距起點之距離 */
  function bbPinHoles(pieces, stiff) {
    const out = []; let a = 0;
    pieces.forEach((l) => { const st = (stiff && stiff[l]) || []; for (let d = 150; d <= l - 150 + 1e-6; d += 150) if (!st.some((q) => Math.abs(q - d) < 1)) out.push(a + d); a += l; });
    return out;
  }
  /** L 型柱模自由角之斜拉螺桿（穿蜂巢鋼中央 50 縫）：以角隅內角為原點，X 向蜂巢鋼沿 +x（佔 y∈[-dp,0]、自由端 x = xs），
   *  Y 向蜂巢鋼沿 +y（佔 x∈[-dp,0]、自由端 y = ys）；兩者內側為上頂樑帶（深 ds），第一支上頂樑邊緣距內角 tb1。
   *  螺桿須避開：兩支蜂巢鋼之封板（各段兩端 10t）、內部加勁板、自由端槽鋼（40 × 75），及角隅內上頂樑；
   *  兩端斜拉桿座以插銷鎖蜂巢鋼小孔（X 向第 k 孔、Y 向第 j 孔），螺桿角度於座之長孔內微調；取淨距足夠、最接近 45° 者。
   *  o = { dp, ds, tb1, xs, ys, xPieces, yPieces, stiff, r }；回傳 { ok, A, B, pinX, pinY, deg, ueX, ueY, gap, holeDist } */
  function cornerRodSolve(o) {
    const dp = o.dp, r = o.r ?? 8.5 + 2; // 螺桿半徑＋最小淨距 2 mm
    const obst = (start, pieces) => {
      const list = []; let a = start;
      pieces.forEach((l) => { list.push({ c: a + 5, t: 10 }, { c: a + l - 5, t: 10 }); ((o.stiff && o.stiff[l]) || []).forEach((d) => list.push({ c: a + d, t: o.stiffT ?? 6 })); a += l; });
      return list;
    };
    const ox = obst(o.xs, o.xPieces), oy = obst(o.ys, o.yPieces);
    const gap = (v, list) => Math.min(...list.map((q) => Math.abs(v - q.c) - q.t / 2));
    const clearAt = (x, y, sn, cs) => { // 該點螺桿中心至障礙之垂直淨距（負值＝干涉）；障礙邊與軸平行：x 向距 × sinθ、y 向距 × cosθ
      let m = Infinity;
      if (y >= -dp && y <= 0 && x >= o.xs - 40) { // X 向蜂巢鋼（含自由端槽鋼）
        if (x < o.xs) m = Math.min(m, Math.abs(y + dp / 2) < 37.5 ? -1 : (Math.abs(y + dp / 2) - 37.5) * cs);
        else m = Math.min(m, gap(x, ox) * sn);
      }
      if (x >= -dp && x <= 0 && y >= o.ys - 40) {
        if (y < o.ys) m = Math.min(m, Math.abs(x + dp / 2) < 37.5 ? -1 : (Math.abs(x + dp / 2) - 37.5) * sn);
        else m = Math.min(m, gap(y, oy) * cs);
      }
      if (x > 0 && y > 0) { // 角隅內：上頂樑帶與合板
        if (y < o.ds) m = Math.min(m, (o.tb1 - x) * sn);
        if (x < o.ds) m = Math.min(m, (o.tb1 - y) * cs);
        if (x >= o.ds && y >= o.ds) m = -1;
      }
      return m;
    };
    // 斜拉桿座插銷須對準小孔（距自由端 150k）；螺桿角度 θ（與 X 向蜂巢鋼夾角）可於 45° ± tilt 微調，Y 向座夾角 = 90° − θ
    const S = DIAG_SEAT, T = S.table, pitch = 150;
    const lineClear = (A, B, sn, cs) => {
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      let c = Infinity;
      for (let d = 0; d <= L && c > 0; d += 3) { const t = d / L; c = Math.min(c, clearAt(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, sn, cs)); }
      return c;
    };
    let best = null;
    const hX = bbPinHoles(o.xPieces, o.stiff).slice(0, 10), hY = bbPinHoles(o.yPieces, o.stiff).slice(0, 12); // 可用小孔（扣加勁板位置）
    for (let k = 1; k <= hX.length; k++) {
      const px = o.xs + hX[k - 1];
      for (const dg in T) {
        const deg = +dg, Ty = T[90 - deg]; if (!Ty) continue;
        const th = deg * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th), Tx = T[deg];
        for (let ue = Tx.lo; ue <= Tx.hi; ue += 3) {
          const B = [px + ue, -dp], ay = -dp + (B[0] + dp) * sn / cs, A = [-dp, ay];
          if (B[0] + dp <= 0) continue;
          let c = null;
          for (let j = 1; j <= hY.length; j++) {
            const py = o.ys + hY[j - 1], uy = ay - py;
            if (uy < Ty.lo || uy > Ty.hi) continue;
            if (c === null) c = lineClear(A, B, sn, cs); // 與 j 無關，只算一次
            const ok = c >= r;
            const mx = Math.min(ue - Tx.lo, Tx.hi - ue), my = Math.min(uy - Ty.lo, Ty.hi - uy); // 座內餘裕
            const score = (ok ? 0 : 1e4 + (r - c) * 100) - Math.min(c, r + 5) * 5 + Math.abs(deg - 45) * 4 - Math.min(mx, my, 10) * 2 + (k + j) * 3;
            if (!best || score < best.score) {
              const nX = [B[0] + cs * Tx.tc, B[1] - sn * Tx.tc], nY = [A[0] - cs * Ty.tc, A[1] + sn * Ty.tc]; // 盤帽點
              best = { score, ok, k, j, dX: hX[k - 1], dY: hY[j - 1], deg, ueX: ue, ueY: uy, A, B, pinX: [px, -dp + S.pinIn], pinY: [-dp + S.pinIn, py], gap: c - 8.5, ang: deg, holeDist: Math.hypot(nX[0] - nY[0], nX[1] - nY[1]) };
            }
          }
        }
      }
    }
    if (!best) { // 無任何組合可讓兩座同時對準小孔（例如主墊條斷面非蜂巢鋼）→ 以 45° 示意，標記不可行
      const Tm = T[45], ue = Math.round((Tm.lo + Tm.hi) / 2), px = o.xs + (hX[1] ?? pitch * 2), B = [px + ue, -dp], ay = B[0], A = [-dp, ay];
      const j = Math.max(1, Math.round((ay - ue - o.ys) / pitch)), py = o.ys + pitch * j, c = Math.max(-50, lineClear(A, B, Math.SQRT1_2, Math.SQRT1_2));
      const nX = [B[0] + Tm.tc * Math.SQRT1_2, B[1] - Tm.tc * Math.SQRT1_2], nY = [A[0] - Tm.tc * Math.SQRT1_2, A[1] + Tm.tc * Math.SQRT1_2];
      best = { score: 1e9, ok: false, k: 2, j, dX: px - o.xs, dY: py - o.ys, deg: 45, ueX: ue, ueY: ay - py, A, B, pinX: [px, -dp + S.pinIn], pinY: [-dp + S.pinIn, py], gap: c - 8.5, ang: 45, holeDist: Math.hypot(nX[0] - nY[0], nX[1] - nY[1]) };
    }
    return best;
  }
  /** Top Beam Clip：每支上頂樑與每支蜂巢鋼交點 2 組；搭接段內兩支上頂樑並排，各自與蜂巢鋼交點皆 2 組
   *  @param sec {pieces, starts}  @param pos 蜂巢鋼位置（同軸向）  @returns 每條上頂樑線之組數 */
  function clipsPerLine(sec, pos) {
    const starts = sec.starts || [0];
    return 2 * sec.pieces.reduce((n, l, i) => { const a = starts[i] ?? 0; return n + pos.filter((z) => z >= a - 1 && z <= a + l + 1).length; }, 0);
  }
  /**
   * 搭接組合（構件不能對接續接時，如上頂樑）：上下兩支重疊 lap 以上，
   * 搭接段由主墊條壓住。下段取最長標準長度，最上一支取足夠之最短長度，
   * 多出之長度併入第一個搭接段，使構件上下端與模板齊平。
   * @returns {{pieces:number[], total:number, laps:{z0:number,z1:number,len:number}[]}}
   */
  function lapLengths(need, std, lap) {
    const max = std[std.length - 1];
    if (need <= max) { const l = std.find((x) => x >= need - 1e-9); return { pieces: [l], total: l, laps: [] }; }
    for (let n = 2; n < 50; n++) {
      const rest = need + (n - 1) * lap - (n - 1) * max;
      const last = std.find((l) => l >= rest - 1e-9);
      if (last === undefined || rest > max) continue;
      const pieces = [...Array(n - 1).fill(max), last];
      const extra = pieces.reduce((a, b) => a + b, 0) - need - (n - 1) * lap;
      const laps = [];
      let top = 0; // 目前已覆蓋之高度
      pieces.forEach((l, i) => {
        const start = i === 0 ? 0 : top - (lap + (i === 1 ? extra : 0));
        if (i > 0) laps.push({ z0: start, z1: top, len: top - start });
        top = start + l;
      });
      return { pieces, total: need, laps };
    }
    return { pieces: [need], total: need, laps: [] };
  }

  /**
   * 次墊條分段與主墊條位置之最佳化
   * - 上頂樑並排搭接：第 i 支（由下往上）起點 start[i]，搭接段 = 上下兩支重疊範圍
   * - 每個搭接段內須有 2 排主墊條，主墊條斷面帶（柱：X、Y 向上下錯開，帶寬 2w；牆：w）
   *   完全落在搭接段內並留 margin，兩排間淨距 ≥ clear
   * - 以主墊條層數最少為優先，其次上頂樑總長最短、最大間距最小
   * - 最上一支可伸出模板頂 ≤ topMax
   */
  function planSecondary(H, std, o) {
    const s = o.s, w = o.wPri, margin = 50, clear = 50, topMax = 300;
    const bandLo = w / 2, bandHi = o.isCol ? 1.5 * w : w / 2, band = bandLo + bandHi;
    const lapMin = 2 * band + clear + 2 * margin;
    const memo = new Map();
    const lv = (js) => { const k = js.join(','); if (!memo.has(k)) memo.set(k, lv0(js)); return memo.get(k); };
    const lv0 = (js) => priLevels(H, js, o.sFn || s, o.aMax, Math.max(w / 2 + 50, o.botMin || 0), bandHi + 50, o.botMax ?? Infinity, { aTop: o.aTop });
    if (!std) {
      return { sec: { pieces: [H], starts: [0], total: H, laps: [], lapMin }, joints: [], levels: lv([]) };
    }
    const max = std[std.length - 1];
    let best = null;
    const consider = (pieces, starts) => {
      const n = pieces.length;
      const top = starts[n - 1] + pieces[n - 1];
      const laps = [];
      for (let i = 1; i < n; i++) laps.push({ z0: starts[i], z1: starts[i - 1] + pieces[i - 1] });
      if (laps.some((l) => l.z1 - l.z0 < lapMin - 1e-6)) return;
      // 每個搭接段 2 排主墊條：下排 a、上排 b，於可行範圍內以 50 mm 步距嘗試
      const opts = laps.map((l) => {
        const aMin = l.z0 + margin + bandLo, bMax = l.z1 - margin - bandHi;
        const list = [];
        const lim = bMax - band - clear;
        for (let a = aMin; a <= lim + 1e-6 && list.length < 16; a += 50) list.push([Math.round(a), Math.round(bMax)]);
        for (let b = bMax - 50; b >= aMin + band + clear - 1e-6 && list.length < 32; b -= 50) list.push([Math.round(aMin), Math.round(b)]);
        return list;
      });
      // 組合數上限（長牆多段搭接時避免爆量）：每段平均抽樣
      const cap = Math.max(2, Math.floor(Math.pow(3000, 1 / Math.max(1, opts.length))));
      opts.forEach((l, i) => { if (l.length > cap) opts[i] = Array.from({ length: cap }, (_, k) => l[Math.round((k * (l.length - 1)) / (cap - 1))]); });
      const tbLen = pieces.reduce((x, y) => x + y, 0);
      const walk = (i, js) => {
        if (i === opts.length) {
          const r = lv(js);
          const key = [r.positions.length, tbLen, Math.round(r.maxGap), top - H];
          const better = !best || key.some((v, k) => key.slice(0, k).every((u, j) => u === best.key[j]) && v < best.key[k]);
          if (better) best = { key, r, js: [...js], sec: { pieces, starts, total: top, laps: laps.map((l) => ({ ...l, len: l.z1 - l.z0 })), lapMin } };
          return;
        }
        opts[i].forEach((ab) => walk(i + 1, [...js, ...ab]));
      };
      walk(0, []);
    };
    // 單支
    const one = std.find((l) => l >= H - 1e-9);
    if (one !== undefined) consider([one], [0]);
    // 兩支
    if (!best) {
      std.forEach((p1) => std.forEach((p2) => {
        for (let t = 0; t <= topMax; t += 100) {
          const st = H + t - p2;
          if (st > 0 && p1 - st >= lapMin) consider([p1, p2], [0, st]);
        }
      }));
    }
    // 三支以上：前段取最長，最後一支變化
    for (let n = 3; !best && n <= 6; n++) {
      std.forEach((pl) => {
        for (let t = 0; t <= topMax; t += 100) {
          const pieces = [...Array(n - 1).fill(max), pl];
          const total = pieces.reduce((x, y) => x + y, 0);
          const extra = total - (H + t) - (n - 1) * lapMin;
          if (extra < 0) continue;
          // 多出長度依 100 mm 分配給第一個搭接段，其餘均分
          for (let e = 0; e <= extra + 1e-6; e += 200) {
            const laps = Array(n - 1).fill(lapMin);
            laps[0] += e;
            const restE = extra - e;
            for (let i = 1; i < n - 1; i++) laps[i] += restE / (n - 2);
            if (n === 2) laps[0] = lapMin + extra;
            const starts = [0];
            for (let i = 1; i < n; i++) starts.push(starts[i - 1] + pieces[i - 1] - laps[i - 1]);
            if (n - 2 === 0 || Math.abs(starts[n - 1] + pl - (H + t)) < 1e-6) consider(pieces, starts.map(Math.round));
          }
        }
      });
    }
    if (!best) return { sec: { pieces: [H], starts: [0], total: H, laps: [], lapMin }, joints: [], levels: lv([]) };
    return { sec: best.sec, joints: best.js, levels: best.r };
  }

  /**
   * 合板分割：沿寬度、高度先排整片，餘數為裁切片
   * @param {number} W 面寬
   * @param {number} H 高度
   * @param {number} pw 合板沿面寬方向尺寸
   * @param {number} ph 合板沿高度方向尺寸
   */
  function plywoodGrid(W, H, pw, ph) {
    const split = (L, s) => {
      const n = Math.floor(L / s + 1e-9);
      const parts = Array(n).fill(s);
      const r = L - n * s;
      if (r > 0.5) parts.push(r);
      return parts;
    };
    const cols = split(W, pw); // 由左至右
    const rows = split(H, ph); // 由下至上（裁切片在頂部）
    const cum = (a) => a.slice(0, -1).reduce((acc, v) => [...acc, (acc[acc.length - 1] || 0) + v], []);
    return { cols, rows, jointX: cum(cols), jointZ: cum(rows) };
  }

  /**
   * 合板裁切排版（Guillotine 最佳短邊法，可旋轉，不同尺寸可共用同一張）
   * @param {number[][]} pieces [[w, h], ...]
   * @param {{w:number, l:number}} sheet
   * @returns {{sheets:number, full:number, cut:number, list:object[], layouts:object[]}}
   */
  function packPlywood(pieces, sheet) {
    const SW = sheet.w, SL = sheet.l, eps = 0.5;
    const groups = {};
    pieces.forEach(([w, h]) => {
      const k = `${Math.round(w)}×${Math.round(h)}`;
      (groups[k] = groups[k] || { w, h, n: 0 }).n++;
    });
    let full = 0;
    const rest = [];
    pieces.forEach(([w, h]) => {
      if ((Math.abs(w - SW) < eps && Math.abs(h - SL) < eps) || (Math.abs(w - SL) < eps && Math.abs(h - SW) < eps)) full++;
      else rest.push([w, h]);
    });
    rest.sort((a, b) => Math.max(b[0], b[1]) - Math.max(a[0], a[1]) || b[0] * b[1] - a[0] * a[1]);
    const bins = [];
    rest.forEach(([w, h]) => {
      let best = null;
      bins.forEach((bin, bi) => bin.free.forEach((fr, fi) => {
        [[w, h], [h, w]].forEach(([pw, ph]) => {
          if (pw <= fr.w + eps && ph <= fr.h + eps) {
            const score = Math.min(fr.w - pw, fr.h - ph);
            if (!best || score < best.score) best = { bi, fi, pw, ph, score };
          }
        });
      }));
      if (!best) {
        bins.push({ free: [{ x: 0, y: 0, w: SW, h: SL }], parts: [] });
        const bi = bins.length - 1;
        const o = w <= SW + eps && h <= SL + eps ? [w, h] : [h, w];
        best = { bi, fi: 0, pw: o[0], ph: o[1] };
      }
      const bin = bins[best.bi];
      const fr = bin.free.splice(best.fi, 1)[0];
      bin.parts.push({ x: fr.x, y: fr.y, w: best.pw, h: best.ph });
      const rw = fr.w - best.pw, rh = fr.h - best.ph;
      // 依較短剩餘邊切割
      if (rw < rh) {
        if (rw > eps) bin.free.push({ x: fr.x + best.pw, y: fr.y, w: rw, h: best.ph });
        if (rh > eps) bin.free.push({ x: fr.x, y: fr.y + best.ph, w: fr.w, h: rh });
      } else {
        if (rw > eps) bin.free.push({ x: fr.x + best.pw, y: fr.y, w: rw, h: fr.h });
        if (rh > eps) bin.free.push({ x: fr.x, y: fr.y + best.ph, w: best.pw, h: rh });
      }
    });
    return {
      sheets: full + bins.length, full, cut: bins.length,
      list: Object.values(groups),
      layouts: bins.map((b) => b.parts.map((q) => `${Math.round(Math.max(q.w, q.h))}×${Math.round(Math.min(q.w, q.h))}`)),
    };
  }

  /** 由整片合板裁切所需片數（估算，同尺寸片可共用一張） */
  function sheetsForPieces(pieces, sheet) {
    const groups = {};
    pieces.forEach(([w, h]) => {
      const k = `${Math.round(w)}×${Math.round(h)}`;
      groups[k] = groups[k] || { w, h, n: 0 };
      groups[k].n++;
    });
    let sheets = 0;
    const list = Object.values(groups).map((g) => {
      const fit = (a, b) => Math.floor(sheet.w / a + 1e-9) * Math.floor(sheet.l / b + 1e-9);
      const pps = Math.max(fit(g.w, g.h), fit(g.h, g.w), 1);
      const need = Math.ceil(g.n / pps);
      sheets += need;
      return { ...g, perSheet: pps, sheets: need };
    });
    return { sheets, list };
  }

  /**
   * 計算整體配置
   * @param {object} p
   * @param {'column'|'wall'} p.element
   * @param {number} p.B 柱寬 / 牆長 (mm)
   * @param {number} p.D 柱深 / 牆厚 (mm)
   * @param {number} p.H 模板高度（淨澆置高度）(mm)
   * @param {object} p.sheet 合板 { w, l }
   * @param {'vertical'|'horizontal'} p.orient 合板直放 / 橫放
   * @param {number} p.tPly 合板厚
   * @param {number} p.dSec 次墊條深度
   * @param {number} p.dPri 主墊條深度
   * @param {number} p.wPri 主墊條寬度（立面高度）
   * @param {number} p.s1max 次墊條最大間距
   * @param {number} p.s2max 主墊條最大間距
   * @param {number} [p.s3max] 牆：繫桿最大水平間距
   * @param {number[]} p.secLengths 次墊條標準長度（null = 不分段）
   * @param {number[]} p.priLengths 主墊條標準長度（null = 不分段）
   * @param {number} [p.edge=200] 牆：繫桿距牆端
   * @param {number} [p.aMax=500] 次墊條端部容許懸臂長（由檢核求得）
   * @param {number} [p.tieClear=50] 柱：繫桿與鄰面次墊條之淨距
   * @param {number} [p.tieOverhang=100] 主墊條伸出繫桿外之長度
   */
  /**
   * 牆模配置：上頂樑（次墊條）橫放、蜂巢鋼（主墊條）直立、螺桿沿蜂巢鋼上下排列
   * - 上頂樑列高 secZ：模板上下緣（距邊 25）及夾板水平接縫必設，間距 ≤ s1max
   * - 上頂樑沿牆長以並排搭接接長，搭接段內 2 支直立蜂巢鋼壓住；蜂巢鋼水平位置 priX 由 planSecondary 決定
   * - 螺桿高度 tieZ：沿直立蜂巢鋼，間距函數 s3fn(z)（依實際側壓上段放大），兩端懸臂 ≤ aPri，最下支距底 botMin～botMax
   */
  /**
   * 牆模上頂樑沿牆長搭接：3 段搭接以內以 planSecondary 最佳化；更長之牆以標準長度直接排列，
   * 多出長度均分至各搭接段，每段內 2 支直立蜂巢鋼為必要位置
   */
  function wallSecondary(B, std, o) {
    if (!std) return planSecondary(B, std, o);
    const w = o.wPri, margin = 50, clear = 50, band = w;
    const lapMin = 2 * band + clear + 2 * margin;
    const max = std[std.length - 1];
    let n0 = 1;
    while (n0 * max - (n0 - 1) * lapMin < B) n0++;
    if (n0 <= 3) return planSecondary(B, std, o);
    const s0 = typeof o.sFn === 'function' ? o.sFn(0) : o.s;
    let best = null;
    // 搭接長度候選：最短搭接、或使段內 2 支蜂巢鋼約為正常間距（避免多出蜂巢鋼）
    [lapMin, Math.max(lapMin, s0 - 20 + 2 * margin + w)].forEach((lapT) => {
      let n = 1;
      while (n * max - (n - 1) * lapT < B) n++;
      const rest = B - (n - 1) * (max - lapT);
      const last = std.find((l) => l >= rest - 1e-9) || max;
      const pieces = [...Array(n - 1).fill(max), last];
      const extra = pieces.reduce((x, y) => x + y, 0) - (n - 1) * lapT - B;
      const lap = lapT + extra / (n - 1);
      const starts = [0];
      for (let i = 1; i < n; i++) starts.push(Math.round(starts[i - 1] + pieces[i - 1] - lap));
      const laps = [];
      for (let i = 1; i < n; i++) laps.push({ z0: starts[i], z1: starts[i - 1] + pieces[i - 1] });
      const joints = laps.flatMap((l) => [Math.round(l.z0 + margin + w / 2), Math.round(l.z1 - margin - w / 2)]);
      const levels = priLevels(B, joints, o.sFn || o.s, o.aMax, w / 2 + 50, w / 2 + 50, Infinity, { aTop: o.aTop });
      const tb = pieces.reduce((x, y) => x + y, 0);
      const key = [levels.positions.length, tb];
      if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) {
        best = { key, r: { sec: { pieces, starts, total: starts[n - 1] + last, laps: laps.map((l) => ({ ...l, len: l.z1 - l.z0 })), lapMin }, joints, levels } };
      }
    });
    return best.r;
  }

  function computeWallLayout(p) {
    const over = p.tieOverhang ?? 100;
    const pw = p.orient === 'horizontal' ? p.sheet.l : p.sheet.w;
    const ph = p.orient === 'horizontal' ? p.sheet.w : p.sheet.l;
    const B = p.B, H = p.H;
    const face = { key: 'W', label: '牆面', width: B, count: 2 };
    face.grid = plywoodGrid(B, H, pw, ph);
    const half = 25, topTB = WALL_TOP_TB; // 最下列距模板底 25、最上列距模板頂 140（依公司圖）
    const dz = p.s1fn ? distributeFn([half, H - topTB, ...face.grid.jointZ], p.s1fn, 60, face.grid.jointZ) : distribute([half, H - topTB, ...face.grid.jointZ], p.s1max, 60, face.grid.jointZ);
    const secZ = dz.positions, s1act = dz.maxGap;
    face.secZ = secZ; face.secX = [];
    const plyPieces = [];
    for (let c = 0; c < 2; c++) face.grid.cols.forEach((w) => face.grid.rows.forEach((h) => plyPieces.push([w, h])));

    // 上頂樑沿牆長搭接 + 直立蜂巢鋼位置
    const po = { s: p.s2max, sFn: p.s2fn, aMax: p.aMax ?? 500, aTop: p.aTop, botMin: 0, botMax: Infinity, wPri: p.wPri || 160, isCol: false };
    const plan = wallSecondary(B, p.secLengths, po);
    const sec = plan.sec, pzl = plan.levels;
    const priX = pzl.positions, s2act = pzl.maxGap;
    const trib = priX.map((x, i) => (i === 0 ? x : (x - priX[i - 1]) / 2) + (i === priX.length - 1 ? B - x : (priX[i + 1] - x) / 2));
    const tribMax = Math.max(...trib);

    // 螺桿高度：避開上頂樑列（中心距 ≥ 25 + 35）
    const s3fn = p.s3fnFor ? p.s3fnFor(tribMax) : () => p.s3max || 1200;
    const aPri = p.aPriFor ? p.aPriFor(tribMax) : { bot: 400, top: 400 };
    const lv = priLevels(H, [], s3fn, aPri.bot, Math.max(150, p.botMin || 0), 150, p.botMax ?? Infinity, { aTop: aPri.top });
    // 直立蜂巢鋼（底端齊模板底，長度涵蓋最上、最下一列上頂樑）：螺桿穿中央 50 mm 縫，須避開內部加勁板及兩端 10 mm 封板
    const gnd = p.bbFoot === 'ground' ? (p.footGap || 0) : 0; // 落地搭設：蜂巢鋼自地面起（模板底以下 footGap）
    const priZ0 = -gnd, priNeed0 = H + gnd;
    const pri0 = p.priLengths ? combineLengths(priNeed0, p.priLengths) : { pieces: [priNeed0], total: priNeed0 };
    const obst = [];
    const pinZ = [];
    let zb = priZ0;
    pri0.pieces.forEach((l) => {
      obst.push({ z: zb + 5, t: 10 }, { z: zb + l - 5, t: 10 });
      ((p.stiffeners && p.stiffeners[l]) || []).forEach((d) => obst.push({ z: zb + d, t: p.stiffT ?? 8 }));
      for (let d = 150; d < l; d += 150) pinZ.push(zb + d);
      zb += l;
    });
    // 淨距 = 板厚/2 + 螺桿半徑 + 餘裕
    const rr = (p.tieDia ?? 17) / 2 + (p.slotMargin ?? 10);
    const clash = (z) => secZ.some((sz) => Math.abs(sz - z) < 60) || obst.some((o) => Math.abs(o.z - z) < o.t / 2 + rr);
    const tieZ = uniformLevels(lv.positions.map((z) => { for (let d = 0; d < 300; d += 5) { if (!clash(z + d) && z + d < H - 60) return z + d; if (!clash(z - d) && z - d > 60) return z - d; } return z; }), H, s3fn, aPri.bot, aPri.top, Math.max(150, p.botMin || 0), 150, p.botMax ?? Infinity, clash); // 可統一間距時採等間距
    const gaps = tieZ.slice(1).map((z, i) => z - tieZ[i]);
    const s3act = gaps.length ? Math.max(...gaps) : H;
    const tieTrib = tieZ.map((z, i) => (i === 0 ? z : (z - tieZ[i - 1]) / 2) + (i === tieZ.length - 1 ? H - z : (tieZ[i + 1] - z) / 2));

    const priNeed = priNeed0, pri = pri0;
    const splicesPerBeam = pri.pieces.length - 1;
    const assembly = p.tPly + p.dSec;
    const tieLen = p.D + 2 * (assembly + p.dPri) + 2 * 150;
    const ply = packPlywood(plyPieces, p.sheet);
    const rows = secZ.length * 2;
    const secCount = {};
    sec.pieces.forEach((l) => { secCount[l] = (secCount[l] || 0) + rows; });
    const priCount = {};
    pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + priX.length * 2; });
    return {
      wall: true, faces: [face], pw, ph, H, B, edge: 0, tieMode: 'wall', priZ0, bbFoot: p.bbFoot || 'wedge', footGap: p.footGap || 0,  bbStiff: p.stiffeners || null,
      secZ, s1act, s1graded: !!p.s1fn, sec, secJointX: plan.joints, priX, s2act, trib, tribMax,
      bottomGap: pzl.bottomGap, topGap: pzl.topGap, // 上頂樑左、右端懸臂
      tieZ, tieTrib, s3act, priObst: obst, tieClear: rr, pinZ: pinZ.filter((z) => obst.every((o) => Math.abs(o.z - z) >= o.t / 2 + 10.5 + 10)), tieSpan: s3act, tieGapBot: tieZ[0], tieGapTop: H - tieZ[tieZ.length - 1],
      tieX: priX, tieY: null, tieWidth: tribMax, tiesPerLevel: priX.length, tieLen,
      priZ: [], levels: tieZ.length, secLines: rows,
      pri, priNeed, splicesPerBeam, beamsPerLevel: 2, splices: splicesPerBeam * priX.length * 2,
      quantities: { plywood: ply, secondary: secCount, primary: priCount, ties: priX.length * tieZ.length, beamClips: rows * clipsPerLine(sec, priX) },
    };
  }


  /**
   * 牆模單元排列：主要單元寬優先，其餘以其他單元補足；單元總長可超出牆長 ≤ over（牆端封頭板置於模板內），
   * 不足時差額以補板（by site）補足。評分：差額（不足 ×1.5）→ 主要單元數多 → 單元數少
   */
  /** 牆模單元預設：全用同一單元寬，總長須足長（≥ 牆長），不補板 */
  function uniformWallUnits(B, w) {
    const n = Math.max(1, Math.ceil(B / w - 1e-9));
    return { list: Array(n).fill(w), total: n * w, gap: B - n * w };
  }

  function arrangeWallUnits(B, mainW, widths, over = 300, cover = false) {
    const others = widths.filter((w) => w !== mainW).sort((a, b) => b - a);
    const combos = [[]];
    for (let k = 1; k <= 3; k++) {
      const rec = (start, acc) => { if (acc.length === k) { combos.push(acc.slice()); return; } for (let i = start; i < others.length; i++) { acc.push(others[i]); rec(i, acc); acc.pop(); } };
      rec(0, []);
    }
    let best = null;
    const nMax = Math.floor((B + over) / mainW);
    for (let n = nMax; n >= Math.max(0, nMax - 3); n--) {
      combos.forEach((cb) => {
        const tot = n * mainW + cb.reduce((a, b) => a + b, 0);
        const gap = B - tot;
        if (gap < -over || tot <= 0 || (cover && gap > 0)) return;
        const cost = gap >= 0 ? gap * 1.5 : -gap;
        const key = [Math.round(cost), -n, n + cb.length];
        if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) {
          best = { key, list: Array(n).fill(mainW).concat(cb), total: tot, gap };
        }
      });
    }
    return best || { list: [mainW], total: mainW, gap: B - mainW };
  }

  /** 牆模（系統模單元）：單元內上頂樑橫放、直立蜂巢鋼依制式間距、頂端槽鋼、蜂巢鋼緊結＋鋼管＋斜拉鋼管 */
  function computeWallUnitLayout(p) {
    const NS = p.oneSide ? 1 : 2; // 單面牆模（螺桿焊結構鋼筋）只有一側模板
    const pw = p.orient === 'horizontal' ? p.sheet.l : p.sheet.w;
    const ph = p.orient === 'horizontal' ? p.sheet.w : p.sheet.l;
    const B = p.B, H = p.H, type = p.unitType === 'scc' ? 'scc' : 'rc';
    const U = p.wallUnits;
    const arr = p.unitList && p.unitList.length ? { list: p.unitList, total: p.unitList.reduce((a, b) => a + b, 0), gap: B - p.unitList.reduce((a, b) => a + b, 0) } : uniformWallUnits(B, p.mainUnit || 2440);
    const Bf = arr.total;
    // 夾板：各單元分別配置（單元內直放），列共用
    let x = 0;
    const cols = [], units = [], priX = [], trib = [];
    let rows = null, jointZ = [];
    const plyPieces = [];
    const lens = (p.unitParts && p.unitParts.lens) || [1000, 1500, 2000, 2500, 3000, 3500, 4000];
    const warn = [];
    const chanStd = (p.unitParts && p.unitParts.chanStd) || 2000, chanPitch = (p.unitParts && p.unitParts.chanPitch) || 850, chanShift = (p.unitParts && p.unitParts.chanShift) || 100, pipeStd = (p.unitParts && p.unitParts.pipeStd) || 2000, cmg = (p.unitParts && p.unitParts.couplerMargin) || 100; // 封板孔距 100 mm（已確認）
    arr.list.forEach((w, ui) => {
      const u = U.find((v) => v.w === w);
      const cfg = u.cfg[type];
      const g = plywoodGrid(w, H, pw, ph);
      rows = g.rows; jointZ = g.jointZ;
      cols.push(...g.cols);
      for (let k = 0; k < NS; k++) g.cols.forEach((cw) => g.rows.forEach((rh) => plyPieces.push([cw, rh])));
      const span = (cfg.n - 1) * cfg.s, e = (w - span) / 2;
      const bbX = Array.from({ length: cfg.n }, (_, i) => x + e + i * cfg.s);
      // 水平鋼管：統一制式 L2.0 m 串接（同槽鋼分段：可連接範圍 = L − 2 × 100 活扣邊距），末段跨 ≤ 0.85 m 用 L1.0 m；
      // 共用之蜂巢鋼處兩支鋼管各以蜂巢鋼緊結鎖住，錯開於相鄰小孔（偶數段在主層、奇數段在錯開層）。可手動指定長度（0 = 自動）
      const ov = (p.unitOverride && p.unitOverride[w]) || {};
      const pStd = ov.pipe || pipeStd, pReach = pStd - 150; // 緊結距管端 ≥ 75
      const pipes = [];
      if (cfg.n > 1) {
        if (pReach < cfg.s) warn.push(`${w / 1000} m 單元水平鋼管 ${pStd / 1000} m 不足以連接蜂巢鋼（間距 ${cfg.s}）`);
        let i0 = 0;
        while (i0 < cfg.n - 1) {
          let i1 = i0 + 1;
          while (i1 + 1 < cfg.n && (i1 + 1 - i0) * cfg.s <= pReach + 1e-6) i1++;
          const sp = (i1 - i0) * cfg.s;
          const len = !ov.pipe && sp <= pStd / 2 - 150 + 1e-6 ? pStd / 2 : pStd;
          // 鋼管以緊結夾持，可沿管身滑移：伸出單元邊時往單元中心移（緊結距管端仍 ≥ 75）
          const m0 = (bbX[i0] + bbX[i1]) / 2;
          const outL = x - (m0 - len / 2), outR = (m0 + len / 2) - (x + w);
          const room = (len - sp) / 2 - 75;
          const off = outL > 0 ? Math.min(outL, room) : outR > 0 ? -Math.min(outR, room) : 0;
          const out = Math.max(outL - Math.max(0, off), outR + Math.min(0, off), 0);
          if (out > 1) warn.push(`${w / 1000} m 單元水平鋼管 L${len} 伸出單元邊 ${Math.round(out)} mm`);
          pipes.push({ i0, i1, span: sp, len, cut: len < pStd, off });
          i0 = i1;
        }
      }
      const pipe = pipes.length ? Math.max(...pipes.map((c) => c.len)) : 0;
      // 槽鋼：制式 L2.0 m（螺絲孔距 0.85 m）共用；可連接範圍 = floor((L − 150) / 850) × 850。
      // 各單元依序串接（相鄰槽鋼共用一支蜂巢鋼，於封板並排鎖固），末段跨 ≤ 0.85 m 時用 L1.0 m（L2.0 m 裁半）
      const cStd = ov.chan || chanStd, reach = Math.floor((cStd - 150 + 1e-6) / chanPitch) * chanPitch;
      const chans = [];
      if (cfg.n > 1) {
        if (reach < cfg.s) warn.push(`${w / 1000} m 單元槽鋼 ${cStd / 1000} m 不足以連接蜂巢鋼（間距 ${cfg.s}）`);
        let i0 = 0;
        while (i0 < cfg.n - 1) {
          let i1 = i0 + 1;
          while (i1 + 1 < cfg.n && (i1 + 1 - i0) * cfg.s <= reach + 1e-6) i1++;
          const sp = (i1 - i0) * cfg.s;
          const len = !ov.chan && sp <= chanPitch + 1e-6 ? cStd / 2 : cStd;
          // 伸出單元邊時，槽鋼往單元中心移一個封板孔距（100），各處改鎖 1 顆（封板 4 孔，上下兩列錯開）
          const mid0 = (bbX[i0] + bbX[i1]) / 2, ctr = x + w / 2;
          let off = 0;
          const outOf = (m) => Math.max(x - (m - len / 2), (m + len / 2) - (x + w));
          if (outOf(mid0) > 1) off = (ctr >= mid0 ? 1 : -1) * chanShift;
          const out = outOf(mid0 + off);
          if (out > 1) warn.push(`${w / 1000} m 單元槽鋼 L${len} 伸出單元邊 ${Math.round(out)} mm（相鄰單元槽鋼可能相碰）`);
          chans.push({ i0, i1, span: sp, len, cut: len < cStd, off, shifted: off !== 0 });
          i0 = i1;
        }
      }
      const chan = chans.length ? Math.max(...chans.map((c) => c.len)) : 0;
      const segs = [{ i0: 0, i1: cfg.n - 1, chan, pipe, span, nBB: cfg.n, diagFix: ov.diag || 0 }];
      bbX.forEach((bx, i) => {
        const lo = i === 0 ? x : (bx + bbX[i - 1]) / 2, hi = i === cfg.n - 1 ? x + w : (bx + bbX[i + 1]) / 2;
        trib.push(hi - lo);
      });
      priX.push(...bbX);
      units.push({ x0: x, w, tb: u.tb, n: cfg.n, s: cfg.s, bbX, segs, chans, pipes, cant: (u.tb - span) / 2, tbX: x + (w - u.tb) / 2, note: u.note || '' });
      x += w;
    });
    const tribMax = Math.max(...trib);
    const secSpan = Math.max(...units.map((u) => (u.n > 1 ? u.s : 0)));
    const secCant = Math.max(...units.map((u) => u.cant));
    const face = { key: 'W', label: '牆面', width: Bf, count: 2, grid: { cols, rows, jointX: [], jointZ } };
    const dz = p.s1fn ? distributeFn([25, H - WALL_TOP_TB, ...jointZ], p.s1fn, 60, jointZ) : distribute([25, H - WALL_TOP_TB, ...jointZ], p.s1max, 60, jointZ); // 最上列距模板頂 140
    const secZ = dz.positions, s1act = dz.maxGap;
    face.secZ = secZ; face.secX = [];

    // 螺桿高度（同一般牆模）：避開上頂樑列、加勁板、封板
    const s3fn = p.s3fnFor ? p.s3fnFor(tribMax) : () => p.s3max || 1200;
    const aPri = p.aPriFor ? p.aPriFor(tribMax) : { bot: 400, top: 400 };
    const lv = priLevels(H, [], s3fn, aPri.bot, Math.max(150, p.botMin || 0), 150, p.botMax ?? Infinity, { aTop: aPri.top });
    // 直立蜂巢鋼底端齊模板底（懸空，下方楔木／調整座墊高）或自地面起搭（落地），長度涵蓋最上、最下一列上頂樑
    const gnd = p.bbFoot === 'ground' ? (p.footGap || 0) : 0;
    const priZ0 = -gnd, priNeed = H + gnd;
    const pri = p.priLengths ? combineLengths(priNeed, p.priLengths) : { pieces: [priNeed], total: priNeed };
    const obst = [], pinAll = [], bigAll = [];
    let zb = priZ0;
    pri.pieces.forEach((l) => {
      obst.push({ z: zb + 5, t: 10 }, { z: zb + l - 5, t: 10 });
      ((p.stiffeners && p.stiffeners[l]) || []).forEach((d) => obst.push({ z: zb + d, t: p.stiffT ?? 8 }));
      for (let d = 150; d < l; d += 150) pinAll.push(zb + d);
      for (let d = p.bigFirst ?? 75; d < l; d += p.bigPitch ?? 150) bigAll.push(zb + d);
      zb += l;
    });
    const rr = (p.tieDia ?? 17) / 2 + (p.slotMargin ?? 10);
    const clash = (z) => secZ.some((sz) => Math.abs(sz - z) < 60) || obst.some((o) => Math.abs(o.z - z) < o.t / 2 + rr);
    const tieZ = uniformLevels(lv.positions.map((z) => { for (let d = 0; d < 300; d += 5) { if (!clash(z + d) && z + d < H - 60) return z + d; if (!clash(z - d) && z - d > 60) return z - d; } return z; }), H, s3fn, aPri.bot, aPri.top, Math.max(150, p.botMin || 0), 150, p.botMax ?? Infinity, clash); // 可統一間距時採等間距
    const gaps = tieZ.slice(1).map((z, i) => z - tieZ[i]);
    const s3act = gaps.length ? Math.max(...gaps) : H;
    const tieTrib = tieZ.map((z, i) => (i === 0 ? z : (z - tieZ[i - 1]) / 2) + (i === tieZ.length - 1 ? H - z : (tieZ[i + 1] - z) / 2));
    const pinZ = pinAll.filter((z) => obst.every((o) => Math.abs(o.z - z) >= o.t / 2 + 10.5 + 10));

    // 蜂巢鋼緊結層（鋼管）：取蜂巢鋼小孔，避開螺桿盤帽（±150），自 pipeBot 起至頂端槽鋼，層距 ≤ pipeMax 平均分配
    const pMax = p.pipeMax || 2400, pBot = p.pipeBot ?? 400;
    const cand = pinZ.filter((z) => z >= 300 && z <= H - 300 && tieZ.every((t) => Math.abs(t - z) >= 150));
    const pipeZ = [];
    if (cand.length) {
      const z0 = cand.find((z) => z >= pBot) ?? cand[0];
      const k = Math.max(1, Math.ceil((H - z0) / pMax - 1e-9));
      const step = (H - z0) / k;
      for (let i = 0; i < k; i++) {
        const tgt = z0 + i * step;
        const prev = pipeZ.length ? pipeZ[pipeZ.length - 1] : -Infinity;
        // 取不高於目標之最近小孔（間距不超過上限），找不到再往上取
        const below = cand.filter((z) => z <= tgt + 1e-6 && z > prev + 300);
        const pick = below.length ? below[below.length - 1] : cand.find((z) => z > prev + 300);
        if (pick != null && !pipeZ.includes(pick)) pipeZ.push(pick);
      }
    }
    // 錯開層：串接之奇數段鋼管鎖於主層旁最近之小孔（避開螺桿 ±150）
    const pipeAlt = pipeZ.map((z) => {
      const c2 = cand.filter((v) => v !== z && !pipeZ.includes(v)).sort((a, b) => Math.abs(a - z) - Math.abs(b - z) || b - a);
      return c2.length ? c2[0] : z + 150;
    });
    // 單元續接螺桿：相鄰兩單元交界之兩支直立蜂巢鋼，以螺桿穿兩排蜂巢鋼小孔、兩端鎖盤帽（約每 2 m 一處，至少 2 處）
    const jn = Math.max(2, Math.round(H / 2000));
    // 螺桿穿蜂巢鋼大孔（Ø90，距端 75 起每 150），避開螺桿（穿中央縫）、緊結、加勁板、封板
    const jCand = bigAll.filter((z) => z >= 300 && z <= H - 300 && tieZ.every((t) => Math.abs(t - z) >= 100)
      && pipeZ.concat(pipeAlt).every((q) => Math.abs(q - z) >= 100) && obst.every((o) => Math.abs(o.z - z) >= 45 + o.t / 2 + 5));
    const linkZ = [];
    for (let k = 1; k <= jn; k++) {
      const tgt = (H * k) / (jn + 1);
      const c = jCand.filter((z) => !linkZ.includes(z)).sort((a, b) => Math.abs(a - tgt) - Math.abs(b - tgt))[0];
      if (c != null) linkZ.push(c);
    }
    linkZ.sort((a, b) => a - b);
    const joints = units.slice(1).map((u, i) => {
      const xa = units[i].bbX[units[i].bbX.length - 1], xb = u.bbX[0];
      return { xa, xb, len: Math.ceil((xb - xa + (p.wPri || 160) + 200) / 100) * 100 };
    });
    const pipeGaps = pipeZ.slice(1).map((z, i) => z - pipeZ[i]).concat(pipeZ.length ? [H - pipeZ[pipeZ.length - 1]] : []);
    const diagPairs = Math.max(0, pipeZ.length - 1); // 相鄰兩層鋼管間各 1 支斜拉
    // 斜拉鋼管長度：預設 diagDef，須夠長（水平投影 ≥ 蜂巢鋼間距/2）且不超過模板寬（水平投影 ≤ 單元寬）；不符則依 0.5 m 加長／縮短
    const dDef = (p.unitParts && p.unitParts.diagDef) || 3000, cm = (p.unitParts && p.unitParts.couplerMargin) || 100;
    units.forEach((u) => u.segs.forEach((sg) => {
      sg.diags = pipeZ.slice(1).map((z, i) => {
        const h = z - pipeZ[i];
        const lo = Math.hypot(sg.span / 2, h), hi = Math.hypot(u.w, h);
        let L = sg.diagFix || dDef;
        if (!sg.diagFix) {
          if (L < lo) L = lens.find((l) => l >= lo) || lens[lens.length - 1];
          else if (L > hi) L = [...lens].reverse().find((l) => l <= hi && l >= lo) || lens.find((l) => l >= lo) || lens[lens.length - 1];
        }
        if (L > hi + 1e-6) warn.push(`${u.w / 1000} m 單元斜拉鋼管 ${L / 1000} m 水平投影 ${Math.round(Math.sqrt(Math.max(0, L * L - h * h)))} 超過模板寬（層距 ${Math.round(h)}）`);
        else if (L < lo - 1e-6) warn.push(`${u.w / 1000} m 單元斜拉鋼管 ${L / 1000} m 偏短（層距 ${Math.round(h)}）`);
        return { z0: pipeZ[i], z1: z, h, len: L, run: Math.sqrt(Math.max(0, L * L - h * h)) };
      });
    }));
    const chanSets = p.chanBottom ? 2 : 1; // 頂端必鎖，底端可選

    // 數量（雙面）
    const ply = packPlywood(plyPieces, p.sheet);
    const secCount = {}, priCount = {}, chanCount = {}, pipeCount = {};
    let chanBolts = 0, clamps = 0, diags = 0;
    const diagCount = {};
    units.forEach((u) => {
      secCount[u.tb] = (secCount[u.tb] || 0) + secZ.length * NS;
      u.chans.forEach((c) => {
        chanCount[c.len] = (chanCount[c.len] || 0) + NS * chanSets;
        // 每處 2 顆；與相鄰槽鋼共用之蜂巢鋼（上下列錯開）或槽鋼內移時改鎖 1 顆
        let nb = 0;
        for (let i = c.i0; i <= c.i1; i++) {
          const shared = u.chans.some((d) => d !== c && (d.i0 === i || d.i1 === i));
          nb += c.shifted || shared ? 1 : (p.chanBoltsPer ?? 2);
        }
        c.bolts = nb;
        chanBolts += nb * NS * chanSets;
      });
      u.segs.forEach((sg) => {
        u.pipes.forEach((c) => { pipeCount[c.len] = (pipeCount[c.len] || 0) + pipeZ.length * NS; });
        u.pipes.forEach((c) => { clamps += (c.i1 - c.i0 + 1) * pipeZ.length * NS; }); // 共用蜂巢鋼處兩支各 1 個緊結
        sg.diags.forEach((d) => { diagCount[d.len] = (diagCount[d.len] || 0) + NS; diags += NS; });
      });
    });
    pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + priX.length * NS; });
    const tieLen = p.oneSide ? (p.tieLenIn || 2000) : p.D + 2 * (p.tPly + p.dSec + p.dPri) + 2 * 150;
    const sec = { pieces: units.map((u) => u.tb), starts: units.map((u) => u.tbX), total: Bf, laps: [] };
    return {
      wall: true, oneSide: !!p.oneSide, sides: NS, units, unitList: arr.list, unitGap: arr.gap, unitType: type, faces: [face], pw, ph, H, B, Bf, edge: 0, tieMode: 'wall', bbStiff: p.stiffeners || null,
      secZ, s1act, s1graded: !!p.s1fn, sec, secJointX: [], priX, s2act: secSpan, secSpan, secCant, trib, tribMax,
      bottomGap: secCant, topGap: secCant,
      tieZ, tieTrib, s3act, priObst: obst, tieClear: rr, pinZ, tieSpan: s3act, tieGapBot: tieZ[0], tieGapTop: H - tieZ[tieZ.length - 1],
      tieX: priX, tieY: null, tieWidth: tribMax, tiesPerLevel: priX.length, tieLen,
      priZ: [], levels: tieZ.length, secLines: secZ.length * NS,
      pri, priNeed, splicesPerBeam: pri.pieces.length - 1, beamsPerLevel: NS, splices: (pri.pieces.length - 1) * priX.length * NS,
      linkZ, joints, pipeZ, pipeAlt, pipeGaps, diagPairs, chanTop: priZ0 + pri.total, priZ0, bbFoot: p.bbFoot || 'wedge', footGap: p.footGap || 0, chanBottom: !!p.chanBottom, unitWarn: [...new Set(warn)],
      quantities: { plywood: ply, secondary: secCount, primary: priCount, ties: priX.length * tieZ.length, beamClips: secZ.length * priX.length * NS * 2,
        jointRods: joints.reduce((a, j) => { a[j.len] = (a[j.len] || 0) + linkZ.length * NS; return a; }, {}),
        channel: chanCount, chanBolts, clamps, pins: clamps * (p.clampPins ?? 1), pipe: pipeCount, diag: diagCount, diagTotal: diags, swivel: diags * 2 },
    };
  }

  function computeLayout(p) {
    if (p.element === 'wall') return p.wallUnits ? computeWallUnitLayout(p) : computeWallLayout(p);
    const edge = p.edge ?? 200;
    const tieClear = p.tieClear ?? 50;
    const over = p.tieOverhang ?? 100;
    const isCol = p.element === 'column';
    const pw = p.orient === 'horizontal' ? p.sheet.l : p.sheet.w;
    const ph = p.orient === 'horizontal' ? p.sheet.w : p.sheet.l;

    // 各模板面寬：柱採風車式包角，每面合板包覆相鄰面合板之一端（每面寬 = 柱邊 + 板厚），四面配置相同
    const faces = isCol
      ? [
        { key: 'X', label: 'X 向面', width: p.B + p.tPly, count: 2 },
        { key: 'Y', label: 'Y 向面', width: p.D + p.tPly, count: 2 },
      ]
      : [{ key: 'W', label: '牆面', width: p.B, count: 2 }];

    let s1act = 0;
    const plyPieces = [];
    faces.forEach((f) => {
      f.grid = plywoodGrid(f.width, p.H, pw, ph);
      // 次墊條：面板兩側邊緣（中心距邊 25 mm）、所有垂直接縫處必設
      const half = 25;
      const req = [half, f.width - half, ...f.grid.jointX];
      const d = distribute(req, p.s1max, 60, f.grid.jointX);
      f.secX = d.positions;
      f.s1 = d.maxGap;
      s1act = Math.max(s1act, d.maxGap);
      for (let c = 0; c < f.count; c++) {
        f.grid.cols.forEach((w) => f.grid.rows.forEach((h) => plyPieces.push([w, h])));
      }
    });

    // 次墊條（上頂樑）分段與主墊條高度：上頂樑不可對接，以並排搭接接長，搭接段內須有 2 排主墊條整寬壓住
    const plan = planSecondary(p.H, p.secLengths, {
      s: p.s2max, sFn: p.s2fn, aMax: p.aMax ?? 500, aTop: p.aTop, botMin: p.botMin, botMax: p.botMax, wPri: p.wPri || 160, isCol,
    });
    const sec = plan.sec;
    const secJointZ = plan.joints;
    const pz = plan.levels;
    const priZ = pz.positions;
    const s2act = pz.maxGap;
    // 各層主墊條負擔寬度（上下半跨；端層含懸臂）
    const trib = priZ.map((z, i) => (i === 0 ? z : (z - priZ[i - 1]) / 2) + (i === priZ.length - 1 ? p.H - z : (priZ[i + 1] - z) / 2));
    const tribMax = Math.max(...trib);

    // 主墊條跨距 / 長度
    let tieSpan, priNeed, tiesPerLevel, tieX = null, s3act;
    const assembly = p.tPly + p.dSec; // 合板 + 次墊條
    let tieY = null, tieWidth = null, priCoef = null;
    const inside = isCol && p.tieMode === 'inside';
    let shortSpan = null, tieDir = null;
    let cornerRw = null;
    if (inside && p.corner && p.tieDir === 'both') {
      // L 型＋雙向補穿柱螺桿：X、Y 向面皆補穿柱螺桿；各面蜂巢鋼以兩端角隅（相鄰面蜂巢鋼中心）＋螺桿為支點之連續梁，
      // 依實際位置分析（載重作用於柱面寬）。兩向螺桿同層交叉，於蜂巢鋼中央縫內上下錯開
      const FD = (typeof FormworkDesign !== 'undefined' && FormworkDesign) || (typeof require === 'function' ? require('./design.js') : null);
      const one = (Lg, face) => {
        const c0 = -(assembly + p.dPri / 2), c1 = Lg + assembly + p.dPri / 2, span = c1 - c0;
        const n = p.tieN || Math.max(1, Math.ceil(span / p.s3max) - 1);
        const raw = Array.from({ length: n }, (_, k) => c0 + (span * (k + 1)) / (n + 1));
        const clash = (v) => face.secX.some((sx) => Math.abs(sx - (v + p.tPly)) < 60);
        const pos = raw.map((x) => { for (let d = 0; d < 300; d += 5) { if (!clash(x + d)) return x + d; if (!clash(x - d)) return x - d; } return x; });
        const sup = [c0, ...pos, c1];
        const an = FD.beamAnalyze(sup, () => 1, 0, Lg);
        const R = an.R.map(Math.abs);
        return { pos, sup, an, span, mid: Math.max(...R.slice(1, -1)), end: Math.max(R[0], R[R.length - 1]), smax: sup.slice(1).reduce((m, v, i) => Math.max(m, v - sup[i]), 0) };
      };
      const ax = one(p.B, faces[0]), ay = one(p.D, faces[1]);
      tieX = ax.pos; tieY = ay.pos;
      s3act = Math.max(ax.smax, ay.smax);
      tieSpan = s3act;
      tiesPerLevel = tieX.length + tieY.length;
      tieWidth = Math.max(ax.mid, ay.mid); // 中間螺桿拉力＝最大內支點反力 ÷ w
      cornerRw = { T: Math.hypot(ax.end, ay.end), R: Math.max(ax.end, ay.end) }; // 角隅：兩向端部反力合力（斜拉螺桿）、單向最大（連接器螺栓）÷ w
      const gov = ax.an.M >= ay.an.M ? ax.an : ay.an, L = s3act;
      priCoef = { m: Math.max(ax.an.M, ay.an.M) / L ** 2, v: Math.max(ax.an.V, ay.an.V) / L, d: Math.max(ax.an.dEI, ay.an.dEI) / L ** 4, label: '連續梁（角隅＋穿柱螺桿，依實際位置分析）', beam: gov };
      tieDir = 'XY';
      priNeed = Math.max(p.B, p.D) + 2 * assembly + p.dPri;
    } else if (inside && p.corner && p.tieDir === 'long') {
      // L 型＋單向補穿柱螺桿：只在長邊面（蜂巢鋼跨距大者）補穿柱螺桿，螺桿平行短邊穿柱；長邊蜂巢鋼以角隅＋螺桿為支點（連續梁），短邊蜂巢鋼仍以角隅為支點之單跨
      const longX = p.B >= p.D, Lg = longX ? p.B : p.D, Sh = longX ? p.D : p.B, face = faces[longX ? 0 : 1];
      const c0 = -(assembly + p.dPri / 2), c1 = Lg + assembly + p.dPri / 2, span = c1 - c0;
      const n = Math.max(1, Math.ceil(span / p.s3max) - 1);
      const raw = Array.from({ length: n }, (_, k) => c0 + (span * (k + 1)) / (n + 1));
      const clash = (v) => face.secX.some((sx) => Math.abs(sx - (v + p.tPly)) < 60);
      const pos = raw.map((x) => { for (let d = 0; d < 300; d += 5) { if (!clash(x + d)) return x + d; if (!clash(x - d)) return x - d; } return x; });
      const sup = [c0, ...pos, c1];
      s3act = sup.slice(1).reduce((m, v, i) => Math.max(m, v - sup[i]), 0);
      tieX = longX ? pos : []; tieY = longX ? [] : pos;
      tieSpan = s3act;
      tiesPerLevel = n;
      // 中間支點反力：兩跨連續梁中支點 1.25·w·L（保守取用）
      tieWidth = 1.25 * s3act;
      shortSpan = Sh + 2 * assembly + p.dPri;
      tieDir = longX ? 'X' : 'Y';
      priNeed = Lg + 2 * assembly + p.dPri;
    } else if (inside) {
      // 柱內繫：螺桿穿過柱身（PVC 套管），距柱角 tieEdge 起，間距 ≤ s3max
      const e = Math.min(p.tieEdge ?? 150, p.B / 2, p.D / 2);
      const dB = distribute([e, p.B - e], p.s3max, 1), dD = distribute([e, p.D - e], p.s3max, 1);
      // 螺桿需避開上頂樑（面座標 = 柱座標 + 板厚），距上頂樑中心 ≥ 25 + 35 mm
      const avoid = (xs, face) => xs.map((x) => {
        const clash = (v) => face.secX.some((sx) => Math.abs(sx - (v + p.tPly)) < 60);
        for (let d = 0; d < 300; d += 5) { if (!clash(x + d)) return x + d; if (!clash(x - d)) return x - d; }
        return x;
      });
      tieX = avoid(dB.positions, faces[0]); tieY = avoid(dD.positions, faces[1]);
      const mg = (a) => a.slice(1).reduce((m, v, i) => Math.max(m, v - a[i]), 0);
      s3act = Math.max(mg(tieX), mg(tieY)) || Math.max(p.B, p.D);
      tieSpan = s3act;
      priNeed = Math.max(p.B, p.D) + p.tPly + 2 * over;
      tiesPerLevel = tieX.length + tieY.length;
      // 螺桿拉力＝蜂巢鋼連續梁之支點反力（依實際螺桿位置分析，載重作用於柱面寬 0～B／0～D，含端部外伸）：
      // 中間支點反力大於平均分配（兩跨約 1.25wL），不可以「面寬 ÷ 支數」平均計算
      const FD = (typeof FormworkDesign !== 'undefined' && FormworkDesign) || (typeof require === 'function' ? require('./design.js') : null);
      const anaX = tieX.length >= 2 ? FD.beamAnalyze(tieX, () => 1, 0, p.B) : null, anaY = tieY.length >= 2 ? FD.beamAnalyze(tieY, () => 1, 0, p.D) : null;
      const Rm = (a) => (a ? Math.max(...a.R.map(Math.abs)) : 0);
      tieWidth = Math.max(Rm(anaX), Rm(anaY)) || Math.max((p.B + p.tPly) / tieX.length, (p.D + p.tPly) / tieY.length);
      if (anaX || anaY) {
        const L = s3act, pick = [anaX, anaY].filter(Boolean);
        const gov = pick.reduce((g, a) => (a.M > g.M ? a : g));
        priCoef = { m: Math.max(...pick.map((a) => a.M)) / L ** 2, v: Math.max(...pick.map((a) => a.V)) / L, d: Math.max(...pick.map((a) => a.dEI)) / L ** 4, label: '連續梁（依實際螺桿位置分析）', beam: gov };
      }
    } else if (isCol && p.corner) {
      // L 型柱模：兩組 L（2 支蜂巢鋼以矩形連接器直角相接），另兩角以斜拉桿座＋五分螺桿斜向對鎖；蜂巢鋼支承於相鄰面蜂巢鋼中心
      tieSpan = Math.max(p.B, p.D) + 2 * assembly + p.dPri;
      priNeed = tieSpan;
      tiesPerLevel = 0; // 不穿柱；角隅斜拉螺桿另計
      s3act = tieSpan;
    } else if (isCol) {
      tieSpan = Math.max(p.B, p.D) + 2 * (assembly + tieClear);
      priNeed = tieSpan + 2 * over;
      tiesPerLevel = 4; // X、Y 各 2 支
      s3act = tieSpan;
    } else {
      const d3 = distribute([edge, p.B - edge], p.s3max, 1);
      tieX = d3.positions;
      s3act = d3.maxGap;
      tieSpan = s3act;
      priNeed = p.B + 2 * over;
      tiesPerLevel = tieX.length;
    }
    // L 型（含不足時加穿柱螺桿）：每層 4 支蜂巢鋼同一高度（不上下錯開），風車式排列：
    // 每支一端鎖矩形連接器（右上、左下兩角，連接器佔角隅 dPri×dPri），另一端為自由端（左上、右下兩角，以斜拉桿座＋螺桿斜向對鎖）
    // 需求長度 = 面寬＋2×(合板＋次墊條)；X 向取不超過需求（自由端退離角隅），Y 向取不小於需求（自由端可伸入角隅，最多 dPri）
    let corner = null;
    if (isCol && p.corner) {
      const comb = (n) => (p.priLengths ? combineLengths(n, p.priLengths) : { pieces: [n], total: n });
      const needs = [p.B + 2 * assembly, p.B + 2 * assembly, p.D + 2 * assembly, p.D + 2 * assembly];
      const fit = (n) => {
        if (!p.priLengths) return { pieces: [n], total: n };
        const Ls = [...p.priLengths].sort((x, y) => y - x);
        let best = null;
        const tryC = (arr) => { const t = arr.reduce((a, v) => a + v, 0); if (t <= n && (!best || t > best.total || (t === best.total && arr.length < best.pieces.length))) best = { pieces: arr, total: t }; };
        Ls.forEach((a1) => { tryC([a1]); Ls.forEach((a2) => { if (a2 <= a1) { tryC([a1, a2]); Ls.forEach((a3) => { if (a3 <= a2) tryC([a1, a2, a3]); }); } }); });
        return best || comb(n);
      };
      // 依柱斷面選蜂巢鋼組合：X、Y 向皆可退離或伸入角隅（長度不拘），兩自由端（含槽鋼）不相碰、
      // 斜拉桿座插銷對準小孔且螺桿可穿過（閃封板、加勁板、槽鋼、角隅上頂樑）者優先；段數少、伸出少者次之
      const cands = (n) => {
        if (!p.priLengths) { const out = []; for (let d = -300; d <= p.dPri; d += 50) out.push({ pieces: [n + d], total: n + d }); return out; } // 非制式長度：自由端退離／伸入角隅每 50 試算
        const Ls = [...p.priLengths].sort((x, y) => y - x), out = [], seen = new Set();
        const add = (arr) => { const t = arr.reduce((q, v) => q + v, 0); if (t >= n - 450 && t <= n + p.dPri && !seen.has(t)) { seen.add(t); out.push({ pieces: arr, total: t }); } };
        Ls.forEach((a1) => add([a1])); Ls.forEach((a1) => Ls.forEach((a2) => { if (a2 <= a1) add([a1, a2]); }));
        if (out.length < 3) Ls.forEach((a1) => Ls.forEach((a2) => Ls.forEach((a3) => { if (a2 <= a1 && a3 <= a2) add([a1, a2, a3]); })));
        if (!out.length) out.push(fit(n), comb(n));
        return out;
      };
      const cx = cands(needs[0]), cy = cands(needs[2]), dpP = p.dPri, half = dpP / 2;
      const collide = (xs, ys) => (xs < 0 && ys < 0) // 兩支蜂巢鋼本體重疊
        || (xs - 40 < 0 && xs > -dpP - 40 && ys - 40 < -half + 37.5) // X 向槽鋼打到 Y 向蜂巢鋼
        || (ys - 40 < 0 && ys > -dpP - 40 && xs - 40 < -half + 37.5);
      let pick = null;
      const pairs = [];
      cx.forEach((bx) => cy.forEach((by) => { const xs = needs[0] - bx.total, ys = needs[2] - by.total; if (!collide(xs, ys)) pairs.push({ bx, by, xs, ys }); })); // 自由端距內角（負＝伸入角隅）
      const tryAll = (tb1, list) => {
        const okList = [];
        list.forEach(({ bx, by, xs, ys }) => {
          const sol = cornerRodSolve({ dp: dpP, ds: p.dSec, tb1, xs, ys, xPieces: bx.pieces, yPieces: by.pieces, stiff: p.stiffeners, stiffT: p.stiffT });
          if (!sol) return;
          if (sol.ok) okList.push({ bx, by, xs, ys });
          const rank = (sol.ok ? 0 : 1e6) + (bx.pieces.length + by.pieces.length) * 1000 + (Math.max(0, -xs) + Math.max(0, -ys)) + Math.max(0, xs) + Math.max(0, ys) + sol.score * 0.01;
          if (!pick || rank < pick.rank) pick = { bx, by, xs, ys, sol, rank, tbShift: tb1 - p.dSec };
        });
        return okList;
      };
      // 角隅第一支上頂樑邊緣距內角 ≈ 次墊條深（上頂樑中心距面板邊 25、半寬 25）；仍穿不過時將該支上頂樑內移（每 5 mm，至多 50），
      // 先以內移 50 篩出可行組合，再由小到大找最小內移量
      if (!pairs.length) pairs.push({ bx: fit(needs[0]), by: comb(needs[2] + p.dPri), xs: needs[0] - fit(needs[0]).total, ys: -p.dPri }); // 防呆：至少一組
      tryAll(p.dSec, pairs);
      if (!pick) { const q = pairs[0]; pick = { ...q, sol: cornerRodSolve({ dp: dpP, ds: p.dSec, tb1: p.dSec, xs: q.xs, ys: q.ys, xPieces: q.bx.pieces, yPieces: q.by.pieces, stiff: p.stiffeners, stiffT: p.stiffT }), rank: 1e9, tbShift: 0 }; }
      if (!pick.sol.ok) {
        const first = pick; pick = null;
        const feas = tryAll(p.dSec + 50, pairs);
        if (feas.length) for (let sh = 5; sh <= 50; sh += 5) { pick = null; tryAll(p.dSec + sh, feas); if (pick && pick.sol.ok) break; }
        else pick = first;
      }
      const beams = [pick.bx, pick.bx, pick.by, pick.by];
      const shortX = pick.xs, extY = -pick.ys, geo = pick.sol;
      const rodMin = Math.ceil((geo.holeDist + 2 * 100) / 100) * 100; // 兩斜拉桿座盤帽點距＋兩端盤帽鎖固各約 100，取 100 進位；長度不拘
      // 槽鋼 75×40×5×7（直立，鎖各層蜂巢鋼端板）：兩自由角各 2 支（X、Y 向自由端各 1）＋兩連接器角各 1 支，共 6 支，開口朝外；每處 2 組螺栓
      const chanLen = Math.ceil(((priZ[priZ.length - 1] - priZ[0]) + 200) / 500) * 500;
      corner = { needs, beams, shortX, extY, geo, tbShift: pick.sol.ok ? pick.tbShift : 0, rodOk: pick.sol.ok, rods: 2, seats: 4, connectors: 2, bolts: 16, pins: 4, nuts: 4, rodLen: rodMin, chans: 6, chanLen, chanBoltsPer: 2 };
      priNeed = Math.max(...needs);
      // 角隅上頂樑內移：X 向面第 1 支（位於兩自由角）
      if (corner.tbShift) { const f = faces[0]; f.secX[0] += corner.tbShift; f.s1 = Math.max(...f.secX.slice(1).map((x, i) => x - f.secX[i])); s1act = Math.max(...faces.map((g) => g.s1)); }
    }
    const pri = p.priLengths ? combineLengths(priNeed, p.priLengths) : { pieces: [priNeed], total: priNeed };
    const splicesPerBeam = pri.pieces.length - 1;
    const beamsPerLevel = isCol ? 4 : 2;

    // 繫桿長度估算
    const tieLen = isCol
      ? (tieDir === 'X' ? p.D : tieDir === 'Y' ? p.B : Math.max(p.B, p.D)) + 2 * (assembly + p.dPri) + 2 * 150
      : p.D + 2 * (assembly + p.dPri) + 2 * 150;

    const ply = packPlywood(plyPieces, p.sheet);
    const secLines = faces.reduce((n, f) => n + f.secX.length * f.count, 0);
    const levels = priZ.length;

    // 材料數量
    const secCount = {};
    sec.pieces.forEach((l) => { secCount[l] = (secCount[l] || 0) + secLines; });
    const priCount = {};
    if (corner) corner.beams.forEach((b) => b.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + levels; }));
    else pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + levels * beamsPerLevel; });
    const splicesAll = corner ? corner.beams.reduce((a, b) => a + b.pieces.length - 1, 0) * levels : splicesPerBeam * beamsPerLevel * levels;

    return {
      faces, pw, ph, H: p.H, edge,
      tieMode: inside ? 'inside' : isCol ? 'outside' : 'wall', tieY, tieWidth, priCoef,
      s1act, s2act, s3act, trib, tribMax, bottomGap: pz.bottomGap, topGap: pz.topGap, tieSpan, tieX, tiesPerLevel, tieLen, shortSpan, tieDir, cornerRw,
      sec, secJointZ, secLines, priZ, levels,
      pri, priNeed, splicesPerBeam, beamsPerLevel,
      splices: splicesAll, corner, bbStiff: p.stiffeners || null,
      quantities: {
        plywood: ply, beamClips: secLines * clipsPerLine(sec, priZ), // L 型同樣每支上頂樑與蜂巢鋼交點 2 組
        secondary: secCount,
        primary: priCount,
        ties: tiesPerLevel * levels,
      },
    };
  }

  const api = { arrangeWallUnits, uniformWallUnits, packPlywood, distribute, priLevels, combineLengths, lapLengths, planSecondary, plywoodGrid, sheetsForPieces, computeLayout };
  api.distributeFn = distributeFn; api.cornerRodSolve = cornerRodSolve; api.DIAG_SEAT = DIAG_SEAT; api.bbPinHoles = bbPinHoles;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkLayout = api;
})(typeof self !== 'undefined' ? self : this);
