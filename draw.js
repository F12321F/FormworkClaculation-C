/**
 * 繪圖：側壓力分佈圖、模板立面配置圖、平面配置圖（SVG 字串，單位 mm）
 */
(function (root) {
  'use strict';

  const r1 = (v) => Math.round(v * 10) / 10;
  const FL = root.FormworkLayout || (typeof require === 'function' ? require('./layout.js') : null);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  function T(x, y, s, o = {}) {
    const a = o.anchor || 'middle';
    const tr = o.rot ? ` transform="rotate(${o.rot} ${r1(x)} ${r1(y)})"` : '';
    return `<text x="${r1(x)}" y="${r1(y)}" font-size="${r1(o.size)}" text-anchor="${a}" dominant-baseline="${o.base || 'middle'}" class="${o.cls || ''}"${tr}>${esc(s)}</text>`;
  }
  const R = (x, y, w, h, cls, extra = '') => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" class="${cls}" ${extra}/>`;
  const Ln = (x1, y1, x2, y2, cls, extra = '') => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" class="${cls}" ${extra}/>`;

  /** 水平尺寸線 */
  function dimH(x1, x2, y, label, fs, o = {}) {
    const t = fs * 0.4;
    let s = Ln(x1, y, x2, y, 'dim') + Ln(x1, y - t, x1, y + t, 'dim') + Ln(x2, y - t, x2, y + t, 'dim');
    if (o.ext !== undefined) s += Ln(x1, o.ext, x1, y, 'ext') + Ln(x2, o.ext, x2, y, 'ext');
    const fits = Math.abs(x2 - x1) > String(label).length * fs * 0.55;
    s += T((x1 + x2) / 2, y - fs * 0.55, label, { size: fs * (fits ? 1 : 0.75), cls: 'dimt' });
    return s;
  }
  /** 垂直尺寸線（y 為 SVG 座標） */
  function dimV(x, y1, y2, label, fs, o = {}) {
    const t = fs * 0.4;
    let s = Ln(x, y1, x, y2, 'dim') + Ln(x - t, y1, x + t, y1, 'dim') + Ln(x - t, y2, x + t, y2, 'dim');
    if (o.ext !== undefined) s += Ln(o.ext, y1, x, y1, 'ext') + Ln(o.ext, y2, x, y2, 'ext');
    const len = Math.abs(y2 - y1);
    const fits = len > String(label).length * fs * 0.55;
    s += T(x - fs * 0.55, (y1 + y2) / 2, label, { size: fs * (fits ? 1 : 0.7), rot: -90, cls: 'dimt' });
    return s;
  }
  /** 引出線標註 */
  function leader(x1, y1, x2, y2, lines, fs, anchor = 'end') {
    let s = Ln(x1, y1, x2, y2, 'leader') + `<circle cx="${r1(x1)}" cy="${r1(y1)}" r="${r1(fs * 0.18)}" class="leaderdot"/>`;
    const dx = anchor === 'end' ? -fs * 0.3 : fs * 0.3;
    lines.forEach((l, i) => {
      s += T(x2 + dx, y2 + (i - (lines.length - 1) / 2) * fs * 1.2, l, { size: fs, anchor, cls: i < (lines.nb || 1) ? 'lbl' : 'lbl2' });
    });
    return s;
  }

  /**
   * 標註欄：依目標點高度排序（引出線不交叉），相鄰標註間距 ≥ gap，整欄再上下置中於目標點（縮短引出線）
   * items: [{ x, y, lines, size, side? }]；opt.rx 有值時分左右兩欄，各標註放在離目標較近的一側（side: 'L'／'R' 可指定）
   */
  let lastSpan = 0, lastSpanR = 0, lastYmin = 0, lastYmax = 0; // 最近一次左、右標註欄寬度及上下範圍
  function stack(list, fs, slant = 0) {
    list.sort((a, b) => a.ty - b.ty);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const gap = (prev.lines.length + list[i].lines.length) * 0.6 * (Math.max(prev.size || fs, list[i].size || fs)) + fs * 0.9;
      if (list[i].ty - prev.ty < gap) list[i].ty = prev.ty + gap;
    }
    if (list.length) { const d = list.reduce((a, it) => a + (it.ty - it.y), 0) / list.length + slant; list.forEach((it) => { it.ty -= d; }); }
    return list;
  }
  /** 線段 (x0,y0)–(x1,y1) 於高度 y 之 x；不在範圍內回傳 -Infinity */
  function lineXAt(x0, y0, x1, y1, y) {
    if (y < Math.min(y0, y1) || y > Math.max(y0, y1) || y0 === y1) return -Infinity;
    return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
  }
  function labelSpan(items, fs) {
    const tw = (t) => [...String(t)].reduce((a, ch) => a + (/[\u2e80-\uffef]/.test(ch) ? 1 : 0.58), 0);
    return items.reduce((m, it) => Math.max(m, ...it.lines.map((l) => tw(l) * (it.size || fs))), 0) + fs * 0.8;
  }
  /** 標註過長自動分行：超過 LBL_MAX 字寬時，於「，、＋+ ／」或空白處（取最接近中間者）斷開 */
  const LBL_MAX = 13;
  const twid = (t) => [...String(t)].reduce((a, ch) => a + (/[\u2e80-\uffef]/.test(ch) ? 1 : 0.58), 0);
  function wrapLine(l) {
    if (twid(l) <= LBL_MAX) return [l];
    const ch = [...l], mid = twid(l) / 2, tot = twid(l), cand = [];
    let w = 0;
    ch.forEach((c, i) => {
      w += twid(c);
      if (i === 0 || i === ch.length - 1) return;
      if ('，、 '.includes(c)) cand.push({ cut: i + 1, w, pri: c === ' ' ? 0 : 1 }); // 斷在符號／空白之後
      else if ('＋+／（'.includes(c)) cand.push({ cut: i, w: w - twid(c), pri: 2 }); // 斷在符號之前
    });
    // 優先：兩段都不超過上限者，依空白 > 標點 > 加號，再取最接近中間
    const fit = cand.filter((k) => k.w <= LBL_MAX && tot - k.w <= LBL_MAX);
    const pick = (fit.length ? fit : cand).sort((a, b) => (fit.length ? a.pri - b.pri : 0) || Math.abs(a.w - mid) - Math.abs(b.w - mid))[0];
    const best = pick ? pick.cut : -1;
    if (best < 0) return [l];
    const a = ch.slice(0, best).join('').replace(/[，、 ]+$/, ''), b = ch.slice(best).join('').trim();
    return [...wrapLine(a), ...wrapLine(b)];
  }
  function wrapLines(lines) {
    const head = wrapLine(lines[0] ?? ''), out = [...head, ...lines.slice(1).flatMap(wrapLine)];
    out.nb = head.length;
    return out;
  }
  function labelColumn(items, lx, fs, opt = {}) {
    const sl = opt.slant ?? fs * 0.9; // 引線斜拉（標註略高於目標點），不與水平構件／尺寸延伸線重疊
    const all = items.map((it) => ({ ...it, size: fs * 0.85, lines: wrapLines(it.lines), ty: it.ty ?? it.y - sl })); // 同一圖標註字高一致
    const R = opt.rx != null ? all.filter((it) => it.side === 'R' || (it.side !== 'L' && opt.rx - it.x < it.x - lx)) : [];
    const Lft = all.filter((it) => !R.includes(it));
    lastSpan = labelSpan(Lft, fs); lastSpanR = R.length ? labelSpan(R, fs) : 0;
    stack(Lft, fs, sl); stack(R, fs, sl);
    // opt.clearAt(y)：該高度右側須避開的最右 x（斜撐、平台等）；有值時右欄各標註緊貼其目標，不排成同一欄（引線較短）
    const sp = (it) => labelSpan([it], fs);
    R.forEach((it) => {
      if (typeof opt.clearAt !== 'function') { it.ax = opt.rx; return; }
      let c = it.x;
      for (let k = 0; k <= 4; k++) c = Math.max(c, opt.clearAt(it.y + (it.ty - it.y) * k / 4));
      it.ax = c + fs * 1.5;
    });
    if (R.length && typeof opt.clearAt === 'function') lastSpanR = Math.max(0, ...R.map((it) => it.ax + sp(it))) - opt.rx;
    const ext = (all.length ? all : [{ ty: 0, lines: [] }]).map((it) => [it.ty - it.lines.length * 0.6 * (it.size || fs), it.ty + it.lines.length * 0.6 * (it.size || fs)]);
    lastYmin = Math.min(...ext.map((e) => e[0])); lastYmax = Math.max(...ext.map((e) => e[1]));
    return Lft.map((it) => leader(it.x, it.y, lx, it.ty, it.lines, it.size || fs, 'end')).join('')
      + R.map((it) => leader(it.x, it.y, it.ax, it.ty, it.lines, it.size || fs, 'start')).join('');
  }


  // ---------------------------------------------------------------- 構件外形（依實測尺寸；只畫外形與看得清楚的大孔，不畫螺紋）
  const Ci = (x, y, r, cls) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" class="${cls}"/>`;
  const poly = (pts, cls) => `<polygon points="${pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ')}" class="${cls}"/>`;
  /** 沿 (x1,y1)→(x2,y2) 之帶狀矩形（寬 w） */
  function bar(x1, y1, x2, y2, w, cls) {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / l * w / 2, ny = (x2 - x1) / l * w / 2;
    return poly([[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]], cls);
  }
  /** 蜂巢鋼孔面（200 面）大孔 Ø90（外環 Ø108）：各段距端 75 起每 150；at(p) = 沿長度 p 之座標 */
  function bbHoles(pieces, at, lim = Infinity, nrm = null, stiff = null) {
    let s = '', a = 0;
    pieces.forEach((l) => {
      for (let d = 75; d <= l - 75 + 1e-6; d += 150) { if (a + d > lim - 54) break; const [x, y] = at(a + d); s += Ci(x, y, 54, 'bbring') + Ci(x, y, 45, 'bbhole'); }
      if (nrm) { // 俯視：Ø21 小孔（距端 150 起每 150，兩大孔之間，距中心 ±60）＋加勁板（虛線，位於小孔上，該孔不可插插銷）
        const st = (stiff && stiff[l]) || [];
        for (let d = 150; d <= l - 150 + 1e-6; d += 150) {
          const [x, y] = at(a + d), onSt = st.some((q) => Math.abs(q - d) < 1);
          [-60, 60].forEach((v) => { s += Ci(x + nrm[0] * v, y + nrm[1] * v, 10.5, onSt ? 'bbpin st' : 'bbpin'); });
        }
        st.forEach((d) => { const [x, y] = at(a + d); s += Ln(x - nrm[0] * 100, y - nrm[1] * 100, x + nrm[0] * 100, y + nrm[1] * 100, 'bbstiff'); });
      }
      a += l;
    });
    return s;
  }
  /** 蜂巢鋼端板（180×220×10t）側視：piece 端點；horiz = 蜂巢鋼水平 */
  function bbPlates(pieces, at, horiz) {
    let s = '', a = 0;
    const one = (p, k) => { const [x, y] = at(p); return horiz ? R(x - (k > 0 ? 10 : 0), y - 90, 10, 180, 'bbplate') : R(x - 90, y - (k > 0 ? 0 : 10), 180, 10, 'bbplate'); };
    pieces.forEach((l) => { s += one(a, horiz ? 1 : 1) + one(a + l, horiz ? -1 : -1); a += l; });
    return s;
  }
  /** 蜂巢鋼斷面：雙 C 200×161，中央 50 縫（gapH = 縫為水平帶） */
  function bbSec(x, y, w, h, gapH) {
    if (gapH) { const hc = (h - 50) / 2; return R(x, y, w, hc, 'pri') + R(x, y + hc + 50, w, hc, 'pri') + R(x, y + hc, w, 50, 'bbgap'); }
    const wc = (w - 50) / 2; return R(x, y, wc, h, 'pri') + R(x + wc + 50, y, wc, h, 'pri') + R(x + wc, y, 50, h, 'bbgap');
  }
  /** 90° 蜂巢鋼斜撐座側視（依公司圖塊尺寸）：端板 100×100×15t 貼蜂巢鋼外緣；扁方管 50×40 自端板伸出 80 插入水平蜂巢鋼縫，
   *  距端板 40 之 Ø21 孔以六角插銷（直立）穿蜂巢鋼小孔；端板另一側二片鐵 80×50×9t（內淨距 50）直線伸出，
   *  距端板 55 之 Ø21 孔以六角插銷（軸線與前者垂直）夾接斜撐。
   *  xo = 蜂巢鋼外緣，yc = 蜂巢鋼中心（SVG 座標），g = 朝外方向（±1）；回傳 { svg, pin: [x, y] = 斜撐插銷孔 } */
  const SEAT90 = { endB: 100, endT: 15, tubeL: 80, tubeH: 40, tubeW: 50, tubePin: 40, plL: 80, plH: 50, plT: 9, gap: 50, hole: 55 };
  function seat90(xo, yc, g, hb = 160) {
    const K = SEAT90, X = (a, w) => (g > 0 ? xo + a : xo - a - w);
    let svg = R(X(-K.tubeL, K.tubeL), yc - K.tubeH / 2, K.tubeL, K.tubeH, 'seat90'); // 扁方管（插入蜂巢鋼縫）
    svg += R(X(K.endT, K.plL), yc - K.plH / 2, K.plL, K.plH, 'seat90 plate'); // 二片鐵（側視見一片）
    svg += R(X(0, K.endT), yc - K.endB / 2, K.endT, K.endB, 'seat90'); // 端板
    const xi = xo - g * K.tubePin, xp = xo + g * (K.endT + K.hole);
    svg += R(xi - 10, yc - hb / 2 - 12, 20, hb + 24, 'seat90pin'); // 插銷（直立穿蜂巢鋼小孔）
    svg += Ci(xp, yc, 10.5, 'seat90hole'); // Ø21 孔（斜撐插銷）
    return { svg, pin: [xp, yc] };
  }
  /** 斜拉桿座 Angle Bracket（俯視；依公司 3D 圖塊，板厚 6、全高 125）：u 沿蜂巢鋼軸、v 自插銷向外，插銷為原點；T(u, v) → 圖面座標
   *  方管 60×40 長 80（v −40～40，插入蜂巢鋼縫，插銷孔 Ø21 距外緣 40）、底板 140.5×6（u −110.5～30）、直立板 6t（u −65.5～−59.5，v 46～135.5）、
   *  三角肋板 2 片（上下兩側）、45° 斜板 6t（內面 u + v = 76）；螺桿過外緣點 (ue, 40)、與蜂巢鋼軸夾 th；盤帽 WN-92P 底板貼斜板、頭部活動式隨螺桿轉向 */
  function diagSeat(T, ue, th) {
    const q = (pts, cls) => poly(pts.map(([u, v]) => T(u, v)), cls), rc = (u0, u1, v0, v1, cls) => q([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], cls);
    const DS = FL.DIAG_SEAT, S2 = (qq, n) => [(n + qq) / Math.SQRT2, (n - qq) / Math.SQRT2], k6 = 6 / Math.SQRT2;
    let s = rc(-30, 30, -40, 40, 'diagseat tube'); // 方管（插入縫）
    s += q([[-59.5, 46], [30, 46], [-59.5, 135.5]], 'diagseat rib'); // 三角肋板（上下兩片，俯視重疊）
    s += rc(-110.5, 30, 40, 46, 'diagseat'); // 底板
    s += rc(-65.5, -59.5, 46, 135.5, 'diagseat'); // 直立板
    s += q([[-65.5, 141.5], [30, 46], [30 + k6, 46 + k6], [-65.5 + k6, 141.5 + k6]], 'diagseat'); // 45° 斜板（板厚 6 向外）
    s += q([S2(DS.slot[0], DS.ni), S2(DS.slot[1], DS.ni), S2(DS.slot[1], DS.no), S2(DS.slot[0], DS.no)], 'diagseat slot'); // 斜板長孔（寬 25）
    { const pp = T(0, 0); s += Ci(pp[0], pp[1], 10.5, 'seat90hole'); } // 插銷孔 Ø21
    const c = Math.cos(th), sn = Math.sin(th), no = DS.no, tc = (no - (ue + 40) / Math.SQRT2) / ((c + sn) / Math.SQRT2);
    const h = [ue + c * tc, 40 + sn * tc], P = (a, w) => [h[0] + c * a - sn * w, h[1] + sn * a + c * w];
    const R2 = Math.SQRT2, F = (a, w) => [h[0] + (a + w) / R2, h[1] + (a - w) / R2]; // 沿斜板外面法向 a、斜向 w
    s += q([F(3, -59), F(13, -59), F(13, 59), F(3, 59)], 'nut'); // 盤帽 WN-92P 底板 118×10（自貼合面 3～13）
    s += q([F(13, -40), P(57, -20), P(57, 20), F(13, 40)], 'nut cone'); // 錐座（頭部活動式，隨螺桿轉向）
    s += q([P(57, -56), P(87, -56), P(87, 56), P(57, 56)], 'nut'); // 翼形頭 57～87、寬 112
    return { svg: s, end: T(...P(90, 0)), mid: T(-30, 110) };
  }
  /** 上頂樑斷面 C 135×50（腹板沿深度方向，翼板貼合板與蜂巢鋼；板厚放大示意） */
  function tbSec(x, y, w, h, cls = 'sec') {
    const k = 9;
    if (w >= h) return poly([[x, y], [x + w, y], [x + w, y + h], [x + w - k, y + h], [x + w - k, y + k], [x + k, y + k], [x + k, y + h], [x, y + h]], cls);
    return poly([[x, y], [x + w, y], [x + w, y + k], [x + k, y + k], [x + k, y + h - k], [x + w, y + h - k], [x + w, y + h], [x, y + h]], cls);
  }
  /** 上頂樑斷面（公司圖塊 TBsect）：寬 50 × 深 135 × 2.3t，兩側腹板、貼合板面封閉；貼蜂巢鋼面中央留 20 縫，縫兩側翼板 15 寬並向內捲唇 12（Top Beam Clip 扣於此）
   *  (x, y, w, h)：外框；slot = 縫所在側 'top' | 'bottom' | 'left' | 'right'；板厚放大示意 */
  function tbLip(x, y, w, h, slot, cls = 'sec tbs') {
    const k = 7, lip = 14, fl = 15; // 板厚（放大示意）、唇高、翼板寬
    const pts = [[0, 0], [fl, 0], [fl, lip], [fl - k, lip], [fl - k, k], [k, k], [k, 135 - k], [50 - k, 135 - k], [50 - k, k], [50 - fl + k, k], [50 - fl + k, lip], [50 - fl, lip], [50 - fl, 0], [50, 0], [50, 135], [0, 135]];
    const vert = slot === 'top' || slot === 'bottom';
    const sw = vert ? w / 50 : w / 135, sh = vert ? h / 135 : h / 50;
    const map = ([u, v]) => {
      if (slot === 'top') return [x + u * sw, y + v * sh];
      if (slot === 'bottom') return [x + u * sw, y + h - v * sh];
      if (slot === 'left') return [x + v * sw, y + u * sh];
      return [x + w - v * sw, y + u * sh];
    };
    const box = [[0, 0], [50, 0], [50, 135], [0, 135]].map(map);
    const xs = box.map((q) => q[0]), ys = box.map((q) => q[1]);
    return R(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 'tbin') + poly(pts.map(map), cls);
  }
  /** 上頂樑貼蜂巢鋼面（立面所見）中央 20 縫：沿長度兩條線（距邊 15、35） */
  function tbSlot(x1, y1, x2, y2, vert) {
    if (vert) return Ln(x1 + 15, y1, x1 + 15, y2, 'tbslot') + Ln(x1 + 35, y1, x1 + 35, y2, 'tbslot');
    return Ln(x1, y1 + 15, x2, y1 + 15, 'tbslot') + Ln(x1, y1 + 35, x2, y1 + 35, 'tbslot');
  }
  /** 上頂樑腹板面減重孔 Ø58.3（翻邊外環 Ø70）：距端 200 起每 100 至 L−200；at(p) = 沿長度 p 之座標 */
  function tbHoles(pieces, at, starts) {
    let s = '';
    pieces.forEach((l, i) => {
      const a = starts ? starts[i] : 0;
      for (let d = 200; d <= l - 200 + 1e-6; d += 100) { const [x, y] = at(a + d); s += Ci(x, y, 35, 'tbring') + Ci(x, y, 29.15, 'tbhole'); }
    });
    return s;
  }
  /** 槽鋼 75×40 腹板 Ø21 孔：距兩端 100、200；長 2 m 者中央另一對（距端 950、1050） */
  const chanHoleAt = (len) => [100, 200, len - 200, len - 100, ...(Math.abs(len - 2000) < 1 ? [950, 1050] : [])];
  /** 盤帽 WN-92P 側視（公司圖塊）：底板 10t × 118（自貼合面 3～13）、錐座（13→57，寬 80→40）、翼形頭（57～87，寬 112）、螺桿伸出至 90
   *  axis 'x' = 螺桿水平；dir = 朝外方向 */
  function nutSide(x, y, axis, dir) {
    const P = (a, w) => (axis === 'x' ? [x + dir * a, y + w] : [x + w, y + dir * a]);
    const q = (pts, cls) => poly(pts.map(([a, w]) => P(a, w)), cls);
    return q([[0, -8.5], [90, -8.5], [90, 8.5], [0, 8.5]], 'tie') + q([[3, -59], [13, -59], [13, 59], [3, 59]], 'nut') + q([[13, -40], [57, -20], [57, 20], [13, 40]], 'nut cone') + q([[57, -56], [87, -56], [87, 56], [57, 56]], 'nut');
  }
  /** 盤帽 WN-92P 正視（立面）：底板 118 方、四角倒角、對角小孔 Ø8（±47, ±47）、翼形頭 Ø84、中心螺孔 Ø23（螺桿 Ø17） */
  function nutFace(x, y) {
    const a = 59, k = 10;
    let s = poly([[-a + k, -a], [a - k, -a], [a, -a + k], [a, a - k], [a - k, a], [-a + k, a], [-a, a - k], [-a, -a + k]].map(([u, v]) => [x + u, y + v]), 'nut');
    [[-47, -47], [47, -47], [-47, 47], [47, 47]].forEach(([u, v]) => { s += Ci(x + u, y + v, 4, 'bbhole'); });
    return s + Ci(x, y, 42, 'nut cone') + Ci(x, y, 11.5, 'nut') + Ci(x, y, 8.5, 'tie');
  }

  /** Top Beam Clip（公司組裝圖「蜂巢鋼與 topbeam_clip 固定」）；(cx, cy) = 上頂樑與蜂巢鋼接觸面上之基準點，(nx, ny) = 指向上頂樑之單位法向；
   *  局部座標 a 沿寬度、b 沿法向（+ 朝上頂樑、− 朝蜂巢鋼） */
  function clipMap(cx, cy, nx, ny) {
    const W = (a, b) => [cx - a * ny + b * nx, cy + a * nx + b * ny];
    return (a0, a1, b0, b1, cls) => poly([W(a0, b0), W(a1, b0), W(a1, b1), W(a0, b1)], cls);
  }
  /** A：上頂樑斷面＋蜂巢鋼側視（柱模平面、牆模斷面），置中於上頂樑寬度中心，每斷面 1 組 */
  function tbClipA(cx, cy, nx, ny) {
    const r = clipMap(cx, cy, nx, ny), W = (a, b) => [cx - a * ny + b * nx, cy + a * nx + b * ny];
    let s = r(-4.8, 4.8, -46.5, 17, 'tbclip tbbolt'); // 螺栓 Ø9.6 穿上頂樑 20 縫
    s += poly([[-20, 0], [-15, 0], [-15, 12], [15, 12], [15, 0], [20, 0], [20, 17], [-20, 17]].map(([a, b]) => W(a, b)), 'tbclip'); // U 形扣板（扣兩側捲唇）
    s += r(-6.1, 6.1, 12, 22, 'tbclip tbnut'); // 上螺帽
    s += r(-20, 20, -16.3, -2.3, 'tbclip') + r(-21, 21, -15.3, -3.3, 'tbclip'); // 蜂巢鋼側夾板
    s += r(-6.1, 6.1, -23.3, -16.3, 'tbclip tbnut'); // 下螺帽
    return s;
  }
  /** B：蜂巢鋼端視＋上頂樑側視（柱模斷面、牆模平面），基準點為蜂巢鋼寬度中心，每交點 2 組左右對稱（螺栓中心 ±101.8） */
  function tbClipB(cx, cy, nx, ny) {
    const r = clipMap(cx, cy, nx, ny);
    let s = '';
    [1, -1].forEach((g) => {
      const q = (a0, a1, b0, b1, cls) => r(Math.min(g * a0, g * a1), Math.max(g * a0, g * a1), b0, b1, cls);
      s += q(97.0, 106.6, -45.2, 18.3, 'tbclip tbbolt'); // 螺栓
      s += q(80.8, 116.8, -4.5, -0.5, 'tbclip'); // 鉤板水平段
      s += q(80.8, 84.8, -26.5, -0.5, 'tbclip') + q(72.8, 84.8, -26.5, -16.5, 'tbclip'); // 鉤板下彎扣蜂巢鋼翼板
      s += q(92.8, 110.8, 2.3, 18.3, 'tbclip tbnut'); // 上螺帽／墊板
      s += q(95.7, 107.9, -23.0, -16.0, 'tbclip tbnut'); // 下螺帽
    });
    return s;
  }
  /** 矩形連接器 Right Angle Connector 正視（貼蜂巢鋼端板之面）：深 200 × 寬 161、四角倒角 15，螺栓孔 6×Ø18（深向 ±60 × 寬向 ±50、深向 ±77 × 寬向 0），中心孔 Ø51；
   *  (cx, cy) = 面中心，horiz = 深向沿圖面水平 */
  function connFace(cx, cy, cls = 'conn') {
    const a = 100, b = 80.5, k = 15;
    let s = poly([[-a + k, -b], [a - k, -b], [a, -b + k], [a, b - k], [a - k, b], [-a + k, b], [-a, b - k], [-a, -b + k]].map(([u, v]) => [cx + u, cy + v]), cls);
    [[-60, -50], [60, -50], [-60, 50], [60, 50], [-77, 0], [77, 0]].forEach(([u, v]) => { s += Ci(cx + u, cy + v, 9, 'bbhole'); });
    return s + Ci(cx, cy, 25.5, 'bbhole');
  }
  /** 直立蜂巢鋼懸空搭設之墊高（x 中心、yTop 蜂巢鋼底、yG 地面、w 寬）：楔木＝對楔兩塊；蜂巢鋼下調整座＝底板＋螺桿＋頂板 */
  function bbFootSvg(x, yTop, yG, w, kind) {
    const h = yG - yTop;
    if (h <= 1) return '';
    if (kind === 'jack') {
      const t = Math.min(10, h / 4);
      return R(x - w / 2, yTop, w, t, 'bbfoot') + R(x - 19, yTop + t, 38, Math.max(0, h - 2 * t), 'bbfoot screw') + R(x - w / 2, yG - t, w, t, 'bbfoot');
    }
    const a = w / 2 + 20; // 對楔：兩塊斜楔對頂成矩形
    return poly([[x - a, yTop], [x + a, yTop], [x - a, yG]], 'bbfoot wedge') + poly([[x + a, yTop], [x + a, yG], [x - a, yG]], 'bbfoot wedge');
  }
  /** 斜撐底座 Spindle Foot 側視（公司圖塊）：底板 200×10t、耳板寬 50 自板面伸出 80、插銷孔 Ø21 距底面 70 */
  function baseSide(xc, yg) {
    return R(xc - 100, yg - 10, 200, 10, 'bracebase') + R(xc - 25, yg - 90, 50, 80, 'bracebase') + Ci(xc, yg - 70, 10.5, 'bbhole');
  }
  /** 斜撐底座俯視：底板 220×181 四角倒角（長邊直段 ±85、短邊直段 ±66）、螺栓孔 6×Ø18（±60, ±50）（±77, 0）、中心孔 Ø50、
   *  耳板 50×9t 兩片相距 50（側向 ±25～±34），耳板沿斜撐方向；(x, y) = 底板中心，(ux, uy) = 斜撐方向單位向量 */
  function basePlan(x, y, ux = 1, uy = 0) {
    const P = (a, b) => [x + ux * a - uy * b, y + uy * a + ux * b];
    let s = poly([[-85, -90.5], [85, -90.5], [110, -66], [110, 66], [85, 90.5], [-85, 90.5], [-110, 66], [-110, -66]].map(([a, b]) => P(a, b)), 'bracebase');
    [[-60, -50], [60, -50], [-60, 50], [60, 50], [-77, 0], [77, 0]].forEach(([a, b]) => { const q = P(a, b); s += Ci(q[0], q[1], 9, 'bbhole'); });
    s += Ci(x, y, 25, 'bbhole');
    [-1, 1].forEach((g) => { s += poly([[-25, g * 25], [25, g * 25], [25, g * 34], [-25, g * 34]].map(([a, b]) => P(a, b)), 'bracebase ear'); });
    return s;
  }
  /** 斜撐（上端 → 底座）：
   *  蜂巢鋼斜撐＝調整器 Base Beam Jack ＋ 蜂巢鋼（寬 160，續接處端板）＋ 調整器；
   *  調整器（公司圖塊，自端板外面沿斜撐量 x）：端板 10t × 161、本體管 Ø60.2（x 10～180）、三角肋板 (10, ±70)→(130, ±30)、
   *  螺帽套環 Ø65（x 180～230）、螺桿 Ø48.2、眼孔 Ø21 距端板外面＝調整長（≥ 285），眼孔端塊沿軸 −15～+25；
   *  可調斜撐桿 Push-Pull＝兩端眼孔（Ø20.5，端塊沿軸 −30～20、寬 48.2）各接螺桿 Ø48.2 長 470 ＋ 中管 Ø60（兩端 Ø65 套環各 50），
   *  中管置中，長 900（1.0～1.7 m 型）或 l − 840 */
  function braceShape(x1, y1, x2, y2, b) {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / l, uy = (y2 - y1) / l;
    const k = l / ((b && b.len) || l); // 圖面長度可能示意縮短，各段等比例
    const P = (d) => [x1 + ux * d, y1 + uy * d];
    const Q = (d, w) => [x1 + ux * d - uy * w, y1 + uy * d + ux * w];
    if (b && b.type === 'bb' && b.bbPieces) {
      const a = (b.adjLen || 360) * k;
      // 調整器：e = 眼孔端（沿軸距離）、f = 端板外面；dir = 自端板指向眼孔
      const jack = (e, f) => {
        const dir = Math.sign(e - f) || 1, X = (x) => f + dir * x * k;
        let t = bar(...P(e), ...P(X(230)), 48.2, 'braceadj screw');
        [-1, 1].forEach((g) => { t += poly([Q(X(10), g * 70), Q(X(130), g * 30), Q(X(10), g * 30)], 'braceadj rib'); });
        t += bar(...P(X(10)), ...P(X(180)), 60.2, 'braceadj') + bar(...P(X(180)), ...P(X(230)), 65, 'braceadj collar');
        t += bar(...P(f), ...P(X(10)), 161, 'braceadj plate');
        t += bar(...P(e - dir * 15 * k), ...P(e + dir * 25 * k), 48.2, 'braceadj eye');
        const h = P(e); return t + Ci(h[0], h[1], 10.5, 'bbhole');
      };
      let s = jack(0, a) + jack(l, l - a);
      let d = a;
      b.bbPieces.forEach((pl) => { const e = d + pl * k; s += bar(...P(d), ...P(e), 161, 'bracebb') + bar(...P(d), ...P(d + 10), 220, 'bbplate') + bar(...P(e - 10), ...P(e), 220, 'bbplate'); d = e; });
      return s + Ln(...P(0), ...P(l), 'braceaxis');
    }
    const L0 = (b && b.len) || l, tube = Math.max(300, (b && b.model && b.model.max <= 1700) || L0 <= 1700 ? 900 : L0 - 840) * k;
    const sc = Math.min(470 * k, (l - tube) / 2 + 50 * k); // 螺桿伸入中管
    let s = bar(...P(0), ...P(sc), 48.2, 'bracethread') + bar(...P(l - sc), ...P(l), 48.2, 'bracethread');
    const t0 = (l - tube) / 2, t1 = (l + tube) / 2;
    s += bar(...P(t0), ...P(t1), 60, 'bracetube') + bar(...P(t0), ...P(t0 + 50 * k), 65, 'bracetube collar') + bar(...P(t1 - 50 * k), ...P(t1), 65, 'bracetube collar');
    [[0, 1], [l, -1]].forEach(([e, g]) => { s += bar(...P(e - g * 30 * k), ...P(e + g * 20 * k), 48.2, 'bracethread eye'); const h = P(e); s += Ci(h[0], h[1], 10.25, 'bbhole'); });
    return s;
  }

  const hatchDefs = `<defs>
    <pattern id="hatch" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="60" class="hatchline"/></pattern>
  </defs>`;

  // ---------------------------------------------------------------- 側壓力圖
  function pressureChart(r, h, factor) {
    const W = 380, H = 440, L = 54, Rm = 24, Tm = 34, Bm = 46;
    const pw = W - L - Rm, ph = H - Tm - Bm;
    const TF = 1 / 9.80665; // kPa（kN/m²）→ ton/m²（tf/m²）
    const hydroMax = r.hydro * factor * TF;
    const raw = Math.max(hydroMax, r.pmax * factor * TF) || 1;
    const mag = Math.pow(10, Math.floor(Math.log10(raw / 4)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v * 4 >= raw);
    const pScale = step * 4;
    const x = (p) => L + (p / pScale) * pw;
    const y = (z) => Tm + (z / h) * ph;
    const pd = r.pmax * factor * TF;
    let s = '';
    for (let i = 0; i <= 4; i++) {
      const p = step * i;
      s += `<line class="grid" x1="${x(p)}" y1="${Tm}" x2="${x(p)}" y2="${Tm + ph}"/>`;
      s += `<text x="${x(p)}" y="${Tm - 9}" text-anchor="middle" font-size="12">${+p.toFixed(1)}</text>`;
    }
    for (let i = 0; i <= 4; i++) {
      const z = (h / 4) * i;
      s += `<line class="grid" x1="${L}" y1="${y(z)}" x2="${L + pw}" y2="${y(z)}"/>`;
      s += `<text x="${L - 6}" y="${y(z) + 4}" text-anchor="end" font-size="12">${z.toFixed(2)}</text>`;
    }
    s += `<line class="hydro" x1="${x(0)}" y1="${y(0)}" x2="${x(hydroMax)}" y2="${y(h)}"/>`;
    s += `<polygon class="area" points="${x(0)},${y(0)} ${x(pd)},${y(r.hc)} ${x(pd)},${y(h)} ${x(0)},${y(h)}"/>`;
    s += `<line class="axis" x1="${L}" y1="${Tm}" x2="${L}" y2="${Tm + ph}"/>`;
    s += `<line class="axis" x1="${L}" y1="${Tm}" x2="${L + pw}" y2="${Tm}"/>`;
    s += `<text x="${L + pw / 2}" y="${H - 14}" text-anchor="middle" font-size="12">側壓力 (ton/m²)　虛線：全液壓</text>`;
    s += `<text x="14" y="${Tm + ph / 2}" text-anchor="middle" font-size="12" transform="rotate(-90 14 ${Tm + ph / 2})">自澆置頂面深度 (m)</text>`;
    const right = x(pd) <= W - 190;
    const lx = right ? x(pd) + 6 : x(pd) - 6;
    const an = right ? 'start' : 'end';
    s += `<text x="${lx}" y="${y(r.hc) - 4}" text-anchor="${an}" font-size="12" font-weight="700">Pmax = ${pd.toFixed(2)} ton/m²（${(r.pmax * factor).toFixed(1)} kN/m²）</text>`;
    if (r.hc < h) s += `<text x="${lx}" y="${y(r.hc) + 14}" text-anchor="${an}" font-size="12">hc = ${r.hc.toFixed(2)} m</text>`;
    return { svg: s, vb: [0, 0, W, H] };
  }

  // ---------------------------------------------------------------- 立面圖
  /**
   * @param {object} L  computeLayout 結果
   * @param {object} c  { isWall, B, D, prePour, Htotal, tPly, dSec, dPri, wPri, names:{ply, sec, pri, tie}, faceIndex }
   */
  /** 牆模立面：上頂樑橫放、蜂巢鋼直立、螺桿沿蜂巢鋼上下 */
  function elevationWall(L, c) {
    const f = L.faces[0];
    const W = f.width, H = L.H;
    const fs = Math.max(Math.min(W, 1.3 * c.Htotal) + 2000, c.Htotal) / 38; // 標註文字、尺寸放大
    const Y = (z) => -z;
    let s = hatchDefs;
    const secR = Math.max(W, L.sec.total, L.units && L.unitGap > 0 ? W + L.unitGap : 0);
    s += R(0, Y(0), W, c.prePour, 'concrete') + R(0, Y(0), W, c.prePour, 'hatch');
    s += Ln(-fs * 2, Y(-c.prePour), secR + fs * 2, Y(-c.prePour), 'ground');
    // 合板
    let z0 = 0;
    f.grid.rows.forEach((h) => {
      let x0 = 0;
      f.grid.cols.forEach((w) => {
        s += R(x0, Y(z0 + h), w, h, 'ply');
        if (w > fs * 4 && h > fs * 3) s += T(x0 + w / 2, Y(z0 + h / 2) - fs * 0.7, `${Math.round(w)}×${Math.round(h)}`, { size: fs * 0.8, cls: 'plyt' });
        x0 += w;
      });
      z0 += h;
    });
    // 上頂樑（橫放；並排搭接之次段往面板中央側錯開 50）
    const starts = L.sec.starts || [0];
    const timber = [];
    L.secZ.forEach((z) => {
      const dir = z < H / 2 ? 1 : -1;
      L.sec.pieces.forEach((len, i) => {
        const off = L.units ? 0 : (i % 2) * 50 * dir;
        s += R(starts[i], Y(z + off + 25), len, 50, !L.units && i % 2 ? 'sec alt' : 'sec');
        s += tbSlot(starts[i], Y(z + off + 25), starts[i] + len, 0, false);
      });
      if (!L.units && f.grid.jointZ.some((j) => Math.abs(j - z) < 30)) {
        L.sec.pieces.forEach((len, i) => {
          if (i % 2 === 0) return;
          const x0 = starts[i - 1] + L.sec.pieces[i - 1];
          const x1 = i + 1 < L.sec.pieces.length ? starts[i + 1] : Math.min(starts[i] + len, W);
          if (x1 > x0) { timber.push([z, x0, x1]); s += R(x0, Y(z + 20), x1 - x0, 40, 'timber'); }
        });
      }
    });
    (L.sec.laps || []).forEach((lp) => { s += Ln(lp.z0, Y(0), lp.z0, Y(H), 'secjoint') + Ln(lp.z1, Y(0), lp.z1, Y(H), 'secjoint'); });
    // 直立蜂巢鋼與螺桿
    const pz0 = L.priZ0 ?? 50;
    L.priX.forEach((x) => {
      s += R(x - c.wPri / 2, Y(pz0 + L.pri.total), c.wPri, L.pri.total, 'pri');
      if (L.bbFoot && L.bbFoot !== 'ground' && pz0 > -c.prePour + 1) s += bbFootSvg(x, Y(pz0), Y(-c.prePour), c.wPri, L.bbFoot);
      s += Ln(x - 25, Y(pz0 + 10), x - 25, Y(pz0 + L.pri.total - 10), 'bbslot') + Ln(x + 25, Y(pz0 + 10), x + 25, Y(pz0 + L.pri.total - 10), 'bbslot'); // 中央 50 縫
      s += bbPlates(L.pri.pieces, (p) => [x, Y(pz0 + p)], false);
      let zz = pz0;
      L.pri.pieces.slice(0, -1).forEach((l) => { zz += l; s += Ln(x - c.wPri / 2, Y(zz), x + c.wPri / 2, Y(zz), 'splice'); });
      (L.priObst || []).forEach((o) => { s += Ln(x - c.wPri / 2, Y(o.z), x + c.wPri / 2, Y(o.z), 'splice', `stroke-width="${o.t}"`); });
      L.tieZ.forEach((z) => { s += nutFace(x, Y(z)); });
    });
    // 系統模單元：單元分界、頂端槽鋼、蜂巢鋼緊結＋水平鋼管、斜拉鋼管、補板
    if (L.units) {
      L.units.slice(1).forEach((u) => { s += Ln(u.x0, Y(-60), u.x0, Y(H + 160), 'unitline'); });
      const zc = L.chanTop;
      L.units.forEach((u) => u.segs.forEach((sg, k) => {
        const xa = u.bbX[sg.i0], xb = u.bbX[sg.i1], mid = (xa + xb) / 2;
        (u.chans || []).forEach((c, ci) => { // 槽鋼串接：相鄰槽鋼共用一支蜂巢鋼（封板上並排），圖上錯開 20 示意
          const cm = (u.bbX[c.i0] + u.bbX[c.i1]) / 2 + (c.off || 0), dy = ci % 2 ? 20 : 0;
          s += R(cm - c.len / 2, Y(zc + 75 + dy), c.len, 75, 'chan');
          chanHoleAt(c.len).forEach((d) => { s += Ci(cm - c.len / 2 + d, Y(zc + 37.5 + dy), 10.5, 'bbhole'); });
          if (L.chanBottom) s += R(cm - c.len / 2, Y(pz0 + dy), c.len, 75, 'chan');
        });
        L.pipeZ.forEach((z, k) => {
          (u.pipes || []).forEach((c, ci) => { // 串接：奇數段鎖於錯開層（相鄰小孔），各自以緊結鎖蜂巢鋼
            const zz = ci % 2 ? L.pipeAlt[k] : z, cm = (u.bbX[c.i0] + u.bbX[c.i1]) / 2 + (c.off || 0);
            s += Ln(cm - c.len / 2, Y(zz), cm + c.len / 2, Y(zz), 'pipe');
            for (let i = c.i0; i <= c.i1; i++) { // 緊結正視：扣件 65 寬置中、插銷橫穿蜂巢鋼（髮夾端外露）
              const bx = u.bbX[i];
              s += Ln(bx - 98, Y(zz), bx + 42, Y(zz), 'clamp pinln') + R(bx + 32, Y(zz) - 9, 10, 18, 'clamp pin');
              s += R(bx - 32, Y(zz) - 46, 65, 95, 'clamp');
            }
          });
        });
        (sg.diags || []).forEach((dg, j) => { // 相鄰兩層間各 1 支，方向交替；水平投影依實際長度
          const pa = Math.min(...u.pipes.map((c) => (u.bbX[c.i0] + u.bbX[c.i1] - c.len) / 2 + (c.off || 0))), pb = Math.max(...u.pipes.map((c) => (u.bbX[c.i0] + u.bbX[c.i1] + c.len) / 2 + (c.off || 0)));
          const run = Math.min(dg.run, pb - pa - 100), x1 = mid - run / 2, x2 = mid + run / 2;
          s += j % 2 ? Ln(x2, Y(dg.z0), x1, Y(dg.z1), 'pipe diag') : Ln(x1, Y(dg.z0), x2, Y(dg.z1), 'pipe diag');
        });
      }));
      if (L.unitGap > 0) s += R(L.Bf, Y(H), L.unitGap, H, 'filler');
    }
    if (c.brace && c.brace.wall) { // 斜撐垂直牆面：立面投影為垂直線，底座於地面
      c.brace.x.forEach((x) => {
        s += Ln(x + 60, Y(c.brace.z), x + 60, Y(-c.prePour + 30), 'brace', 'stroke-dasharray="14 8" opacity=".75"');
        s += `<circle cx="${x}" cy="${Y(c.brace.z)}" r="70" class="braceseat"/>`;
        if (c.brace.lower) s += `<circle cx="${x}" cy="${Y(c.brace.lower.z)}" r="70" class="braceseat"/>`;
        s += baseSide(x + 60, Y(-c.prePour));
      });
    }
    // 單元續接螺桿：穿交界兩支直立蜂巢鋼小孔，兩端盤帽
    (L.joints || []).forEach((j) => (L.linkZ || []).forEach((z) => {
      const xa = j.xa - c.wPri / 2, xb = j.xb + c.wPri / 2;
      s += Ln(xa - 110, Y(z), xb + 110, Y(z), 'rod');
      s += nutSide(xa, Y(z), 'x', -1) + nutSide(xb, Y(z), 'x', 1);
    }));
    // 施工平台：托架以插銷鎖直立蜂巢鋼小孔，平台板 by site
    if (c.plat && c.plat.wall) c.plat.z.forEach((z) => {
      s += Ln(-100, Y(z + 60), W + 100, Y(z + 60), 'platboard');
      L.priX.forEach((x) => { s += R(x - 80, Y(z + 50), 160, 100, 'platb'); });
      (L.units || [{ x0: 0, w: W, bbX: L.priX }]).forEach((u) => { // 立桿（每支托架 1 支）＋扶手 ×2
        (u.bbX && u.bbX.length >= 2 ? u.bbX.map((x) => x + 110) : [u.x0 + 100, u.x0 + u.w - 100]).forEach((xp) => { s += Ln(xp, Y(z), xp, Y(z + 1500), 'pipe'); });
        [1100, 550].forEach((h) => { s += Ln(u.x0 + 50, Y(z + h), u.x0 + u.w - 50, Y(z + h), 'pipe'); });
      });
    });
    // 尺寸：右側螺桿高度、上頂樑列距；上方模板寬；下方蜂巢鋼間距
    const right = secR;
    const zTopP = Math.max(H, ...(c.plat && c.plat.wall ? c.plat.z.map((z) => z + 1550) : []));
    const yt = Y(zTopP) - fs * 1.5;
    s += dimH(0, W, yt - fs * 2, `模板面寬 ${Math.round(W)}`, fs, { ext: Y(H) });
    const xs = [0, ...L.priX, W];
    for (let i = 1; i < xs.length; i++) s += dimH(xs[i - 1], xs[i], yt, Math.round(xs[i] - xs[i - 1]), fs * 0.8);
    const yb = Y(-c.prePour) + fs * 2.2;
    if (L.units) L.units.forEach((u) => { s += dimH(u.x0, u.x0 + u.w, yb, `單元 ${u.w}（TB${u.tb}）`, fs * 0.8); });
    else s += dimH(0, L.sec.total, yb, `上頂樑長 ${L.sec.pieces.map((l) => 'TB' + l).join('+')}`, fs * 0.9);
    (L.sec.laps || []).forEach((lp) => { s += dimH(lp.z0, lp.z1, yb + fs * 2.2, `搭接 ${Math.round(lp.len)}`, fs * 0.8); });
    // 標註
    const lx = -fs * 1.5;
    const zMid = L.secZ[Math.floor(L.secZ.length / 2)];
    const items = [
      { x: L.priX[0], y: Y(L.tieZ[L.tieZ.length - 1]), lines: c.names.tie, size: fs * 0.9 },
      { x: L.priX[0], y: Y(H * 0.62), lines: c.names.pri },
      { x: Math.min(300, W / 4), y: Y(zMid), lines: c.names.sec },
      { x: Math.max(60, (L.priX[0] - c.wPri / 2) / 2), y: Y((L.secZ[2] + L.secZ[3]) / 2), lines: c.names.ply },
      { x: Math.min(300, W / 4), y: Y(-c.prePour / 2), lines: ['預澆置混凝土'], size: fs * 0.85 },
    ];
    const xR = L.priX[L.priX.length - 1]; // 右欄標註目標：最右支直立蜂巢鋼
    items[0] = { ...items[0], x: xR, side: 'R' };
    if (L.units) {
      const u0 = L.units[0], sg = u0.segs[0];
      const zc = L.chanTop;
      items.push({ x: (u0.bbX[sg.i0] + u0.bbX[sg.i1]) / 2 - sg.chan / 4, y: Y(zc + 37), lines: [`槽鋼 75×40 ${[...new Set(L.units.flatMap((u) => u.chans.map((c) => `L${c.len}`)))].join('／')}`, `鎖${L.chanBottom ? '頂、底' : '頂'}端封板`], size: fs * 0.85 });
      if (L.pipeZ.length) {
        const zp = L.pipeZ[L.pipeZ.length - 1];
        items.push({ x: (u0.bbX[sg.i0] + u0.bbX[sg.i1]) / 2, y: Y(zp), lines: ['蜂巢鋼緊結＋鋼管', `${[...new Set(L.units.flatMap((u) => u.pipes.map((c) => `L${c.len}`)))].join('／')}，${L.pipeZ.length} 層`], size: fs * 0.85 });
        if (L.pipeZ.length > 1) {
          const za = L.pipeZ[0], zb2 = L.pipeZ[1];
          items.push({ x: (u0.bbX[sg.i0] + u0.bbX[sg.i1]) / 2, y: Y((za + zb2) / 2), lines: ['斜拉鋼管', `L${sg.diags[0].len}`], size: fs * 0.85 });
        }
      }
    }
    if (c.names.joint && L.joints.length && L.linkZ.length) {
      const j = L.joints[0];
      items.push({ x: (j.xa + j.xb) / 2, y: Y(L.linkZ[0]), lines: c.names.joint, size: fs * 0.85 });
    }
    if (c.brace && c.brace.wall) {
      const bx = c.brace.x[0];
      items.push({ x: bx, y: Y(c.brace.z), lines: [`${c.brace.label}${c.brace.lower ? `＋下支 ${c.brace.lower.label.replace('蜂巢鋼斜撐 ', '').replace('可調斜撐桿 ', '可調 ')}` : ''}`, `上端距底 ${Math.round(c.brace.z)}${c.brace.lower ? `／${Math.round(c.brace.lower.z)}` : ''}`], size: fs * 0.85 });
      items.push({ x: bx + 60, y: Y(-c.prePour) - 15, lines: c.names.base, size: fs * 0.85 });
    }
    items.push({ x: xR, y: Y(L.tieZ[0]), lines: c.names.nut, size: fs * 0.85, side: 'R' });
    if (c.plat && c.plat.wall && c.plat.z.length) items.push({ side: 'R', x: xR, y: Y(c.plat.z[0] + 50), lines: [`施工平台 ${c.plat.z.length} 層`, `距底 ${c.plat.z.map(Math.round).join('／')}`], size: fs * 0.85 });
    if (L.sec.laps && L.sec.laps.length) {
      const lp = L.sec.laps[0];
      items.push({ x: (lp.z0 + lp.z1) / 2, y: Y(L.secZ[1]), lines: ['上頂樑並排搭接', `搭接長 ${Math.round(lp.len)}`], size: fs * 0.85 });
    }
    if (timber.length) {
      const [tz, t0, t1] = timber[0];
      items.push({ x: (t0 + t1) / 2, y: Y(tz), lines: ['角木補強（by site）', '夾板接縫處'], size: fs * 0.85 });
    }
    const rxW = right + fs * 2.5; // 右欄標註緊靠構件，尺寸線移到標註外側（引線不穿越尺寸）
    s += labelColumn(items, lx, fs, { rx: rxW });
    const xd1 = lastSpanR ? rxW + lastSpanR + fs * 1.2 : right + fs * 2.2;
    const zs = [0, ...L.tieZ, H];
    for (let i = 1; i < zs.length; i++) s += dimV(xd1, Y(zs[i - 1]), Y(zs[i]), Math.round(zs[i] - zs[i - 1]), fs * 0.85);
    const xd2 = xd1 + fs * 2.4;
    s += dimV(xd2, Y(0), Y(H), `模板高 ${Math.round(H)}`, fs);
    const xd3 = xd2 + fs * 2.4;
    s += dimV(xd3, Y(-c.prePour), Y(H), `全高 ${Math.round(c.Htotal)}`, fs);
    s += T(W / 2, Y(-c.prePour) + fs * 6.5, c.title, { size: fs * 1.3, cls: 'title' });
    const minX = Math.min(lx - fs * 14, lx - lastSpan - fs), maxX = xd3 + fs * 1.5;
    const minY = Math.min(yt - fs * 4.5, lastYmin - fs), maxY = Math.max(Y(-c.prePour) + fs * 8, lastYmax + fs);
    return { svg: s, vb: [minX, minY, maxX - minX, maxY - minY], cx: W / 2 };
  }

  function elevation(L, c) {
    if (L.wall) return elevationWall(L, c);
    const f = L.faces[0];
    const W = f.width, H = L.H;
    const KC = !c.isWall && L.corner; // L 型：X、Y 向蜂巢鋼同一高度；本面蜂巢鋼右端接矩形連接器、左端為自由端
    const priLen = KC ? KC.beams[0].total : L.pri.total;
    // 一般柱模 X、Y 向蜂巢鋼上下錯開一個斷面寬之原因（圖面註明）
    const stagWhy = (() => {
      if (c.isWall || KC) return null;
      const gap = Math.max(c.B / 2, c.D / 2) + c.tPly + c.dSec - L.pri.total / 2; // 蜂巢鋼端部至相鄰面蜂巢鋼內緣
      const g = gap > 0 ? `端部距鄰面蜂巢鋼 ${Math.round(gap)} mm` : '柱角蜂巢鋼交錯重疊';
      return L.tieMode === 'inside' ? ['避開兩向穿柱螺桿交叉', g] : [g];
    })();
    const fs = Math.max(W + 2000, c.Htotal) / 38;
    // 主墊條水平範圍
    const oxE = c.B / 2 + c.tPly + c.dSec;
    const bx0 = c.isWall ? -(priLen - W) / 2 : KC ? W / 2 + oxE - priLen : W / 2 - priLen / 2;
    const Y = (z) => -z; // SVG y
    let s = hatchDefs;

    // 預澆置混凝土
    const kickL = Math.min(bx0, 0) - fs * 2, kickR = Math.max(bx0 + priLen, W) + fs * 2;
    s += R(0, Y(0), W, c.prePour, 'concrete');
    s += R(0, Y(0), W, c.prePour, 'hatch');
    s += Ln(kickL, Y(-c.prePour), kickR, Y(-c.prePour), 'ground');

    // 合板
    let z0 = 0;
    f.grid.rows.forEach((h) => {
      let x0 = 0;
      f.grid.cols.forEach((w) => {
        s += R(x0, Y(z0 + h), w, h, 'ply');
        if (w > fs * 4 && h > fs * 3) {
          s += T(x0 + w / 2, Y(z0 + h / 2) - fs * 0.7, `${Math.round(w)}×${Math.round(h)}`, { size: fs * 0.8, cls: 'plyt' });
        } else if (w > fs * 0.9) {
          s += T(x0 + w / 2, Y(z0 + h / 2), `${Math.round(w)}×${Math.round(h)}`, { size: Math.min(fs * 0.8, w * 0.8), rot: -90, cls: 'plyt' });
        }
        x0 += w;
      });
      z0 += h;
    });

    // 次墊條（上頂樑）
    const secTop = L.sec.total;
    const starts = L.sec.starts || [0];
    const jointX = f.grid.jointX;
    const timber = []; // 角木補強 [x, z0, z1]
    f.secX.forEach((x) => {
      const dir = x < W / 2 ? 1 : -1; // 並排搭接之上段往面板中央側錯開 50
      L.sec.pieces.forEach((len, i) => {
        const off = (i % 2) * 50 * dir;
        s += R(x + off - 25, Y(starts[i] + len), 50, len, i % 2 ? 'sec alt' : 'sec');
        s += tbSlot(x + off - 25, Y(starts[i] + len), 0, Y(starts[i]), true);
      });
      // 夾板垂直接縫上之錯開段：接縫未落在上頂樑上，以角木補強（by site）
      if (jointX.some((j) => Math.abs(j - x) < 30)) {
        L.sec.pieces.forEach((len, i) => {
          if (i % 2 === 0) return;
          const z0 = i > 0 ? starts[i - 1] + L.sec.pieces[i - 1] : starts[i];
          const z1 = i + 1 < L.sec.pieces.length ? starts[i + 1] : Math.min(starts[i] + len, H);
          if (z1 > z0) { timber.push([x, z0, z1]); s += R(x - 20, Y(z1), 40, z1 - z0, 'timber'); }
        });
      }
    });
    (L.sec.laps || []).forEach((lp) => { s += Ln(0, Y(lp.z0), W, Y(lp.z0), 'secjoint') + Ln(0, Y(lp.z1), W, Y(lp.z1), 'secjoint'); });

    // 主墊條（蜂巢鋼）
    const inside = L.tieMode === 'inside';
    const tiesX = c.isWall ? L.tieX : inside ? L.tieX.map((x) => x + c.tPly) : [W / 2 - L.tieSpan / 2, W / 2 + L.tieSpan / 2];
    L.priZ.forEach((z) => {
      s += R(bx0, Y(z + c.wPri / 2), priLen, c.wPri, 'pri');
      s += Ln(bx0 + 10, Y(z + 25), bx0 + priLen - 10, Y(z + 25), 'bbslot') + Ln(bx0 + 10, Y(z - 25), bx0 + priLen - 10, Y(z - 25), 'bbslot'); // 中央 50 縫
      const pcs = KC ? KC.beams[0].pieces : L.pri.pieces;
      s += bbPlates(pcs, (p) => [bx0 + p, Y(z)], true);
      let xx = bx0;
      pcs.slice(0, -1).forEach((l) => { xx += l; s += Ln(xx, Y(z + c.wPri / 2), xx, Y(z - c.wPri / 2), 'splice'); });
      if (!(KC && !inside)) tiesX.forEach((tx) => { s += nutFace(tx, Y(z)); }); // L 型不穿柱：無繫桿
      if (!c.isWall) {
        // Y 向蜂巢鋼端面（一般柱模上下錯開一個斷面寬度；L 型同一高度：左為 Y 向蜂巢鋼自由端、右為矩形連接器）
        [-1, 1].forEach((sgn) => {
          const xs = W / 2 + sgn * oxE + (sgn < 0 ? -c.dPri : 0);
          if (KC) s += sgn > 0 ? connFace(xs + c.dPri / 2, Y(z)) : R(xs, Y(z + c.wPri / 2), c.dPri, c.wPri, 'priend');
          else s += R(xs, Y(z + c.wPri * 1.5), c.dPri, c.wPri, 'priend');
        });
      }
    });

    // L 型：四角直立槽鋼 75×40（立面見兩角），鎖各層主墊條
    if (!c.isWall && L.corner && L.corner.chans) {
      const z0 = L.priZ[0] - 100, cl = L.corner.chanLen;
      [-1, 1].forEach((sgn) => {
        const oc = c.B / 2 + c.tPly + c.dSec + c.dPri;
        if (sgn < 0) { // 自由角：Y 向蜂巢鋼自由端封板外側那排孔（距外緣 40），正視槽鋼腹板
          const xc = W / 2 - (oc - 40);
          s += R(xc - 37.5, Y(z0 + cl), 75, cl, 'chan chanv');
          chanHoleAt(cl).forEach((d) => { s += Ci(xc, Y(z0 + d), 10.5, 'bbhole'); });
          L.priZ.forEach((z) => { [-50, 50].forEach((d) => { s += `<circle cx="${r1(xc)}" cy="${r1(Y(z + d))}" r="9" class="nut"/>`; }); });
        } else s += R(W / 2 + oc, Y(z0 + cl), 40, cl, 'chan chanv'); // 連接器角：槽鋼貼連接器外側（側視 40）
      });
    }

    // 柱角斜撐（Y 向面之斜撐，於 X 向立面呈斜線；繪於右側）
    let braceR = 0, braceL = 0, seatPt = null, basePt = null;
    if (c.brace && c.brace.wall) {
      // 牆：斜撐垂直牆面，立面僅示上端接點（直立蜂巢鋼）
      c.brace.x.forEach((x) => { s += `<circle cx="${x}" cy="${Y(c.brace.z)}" r="70" class="braceseat"/>`; });
    } else if (c.brace) {
      const bxO = W + c.dSec + c.dPri; // Y 向主墊條外緣
      const zA = c.brace.z + (KC ? 0 : c.wPri); // 斜撐座接 Y 向蜂巢鋼（一般柱模錯開一層斷面寬；L 型同高）
      const sR = seat90(bxO, Y(zA), 1, c.wPri), bxA = sR.pin[0]; // 上端：90° 斜撐座外側插銷孔
      const xB = bxO + c.brace.d, yB = Y(-c.prePour + 100);
      s += braceShape(bxA, sR.pin[1], xB, Y(-c.prePour) - 70, c.brace);
      s += sR.svg;
      s += baseSide(xB, Y(-c.prePour));
      seatPt = [bxA + 10, sR.pin[1]]; basePt = [xB, Y(-c.prePour) - 15];
      s += dimH(bxA, xB, Y(-c.prePour) + fs * 1.2, `水平距 ${Math.round(c.brace.d)}`, fs * 0.75);
      braceR = xB + 150;
      if ((c.brace.faces || 4) === 4) { // 撐四面：左側 Y 向面斜撐對稱
        const aO = -(c.dSec + c.dPri), bL = aO - c.brace.d;
        const sL = seat90(aO, Y(zA), -1, c.wPri), aL = sL.pin[0];
        s += braceShape(aL, sL.pin[1], bL, Y(-c.prePour) - 70, c.brace);
        s += sL.svg;
        s += baseSide(bL, Y(-c.prePour));
        s += dimH(bL, aL, Y(-c.prePour) + fs * 1.2, `水平距 ${Math.round(c.brace.d)}`, fs * 0.75);
        braceL = bL - 150;
        seatPt = [aL + (bL - aL) * 0.12, Y(zA) + (yB - Y(zA)) * 0.12]; basePt = [bL, Y(-c.prePour) - 15]; // 標註同斷面圖：取左側斜撐
      }
    }

    // ---- 尺寸 ----
    const right = Math.max(bx0 + priLen, W, braceR);
    const left = Math.min(bx0, 0, braceL);

    // 次墊條間距（頂部）
    const yt = Y(Math.max(H, secTop)) - fs * 1.8;
    const xs = [0, ...f.secX, W];
    for (let i = 1; i < xs.length; i++) {
      const d = xs[i] - xs[i - 1];
      if (d > 1) s += dimH(xs[i - 1], xs[i], yt, Math.round(d), fs * 0.75);
    }
    s += dimH(0, W, yt - fs * 2, `模板面寬 ${Math.round(W)}`, fs, { ext: Y(H) });

    // 主墊條長度、繫桿間距（底部）
    const yb = Y(-c.prePour) + fs * 2.2;
    s += dimH(bx0, bx0 + priLen, yb, `蜂巢鋼長 ${(KC ? KC.beams[0].pieces : L.pri.pieces).map((l) => 'BB' + l).join('+')} = ${priLen}`, fs * 0.9);
    if (c.isWall || inside) {
      const tx = [bx0, ...tiesX, bx0 + priLen];
      for (let i = 1; i < tx.length; i++) s += dimH(tx[i - 1], tx[i], yb + fs * 2.2, Math.round(tx[i] - tx[i - 1]), fs * 0.8);
    } else {
      s += dimH(tiesX[0], tiesX[1], yb + fs * 2.2, `${L.corner ? '柱箍跨距（角隅支點）' : '繫桿間距'} ${Math.round(L.tieSpan)}`, fs * 0.9);
    }

    // ---- 標註 ----
    const lx = left - fs * 1.5;
    const zMid = L.priZ[Math.floor(L.priZ.length / 2)];
    const secZ = (L.priZ[0] + L.priZ[1]) / 2;
    const zt = L.priZ[L.priZ.length - 1];
    const tL = tiesX[0]; // 標註全部在左側（同斷面圖）
    const items = [
      { x: tL, y: Y(zt), lines: L.corner && !inside ? c.names.cornerRod : c.names.tie, size: fs * 0.9 },
      { x: bx0 + fs, y: Y(zMid), lines: c.names.pri },
      { x: f.secX[0], y: Y(secZ + fs * 3), lines: c.names.sec },
      { x: f.grid.cols[0] / 2, y: Y(f.grid.rows[0] / 3), lines: c.names.ply },
      { x: Math.min(300, W / 4), y: Y(-c.prePour / 2), lines: ['預澆置混凝土'], size: fs * 0.85 },
    ];
    if (L.priZ.length > 1 && !(L.corner && !inside)) items.push({ x: tL, y: Y(L.priZ[0]), lines: c.names.nut, size: fs * 0.85 });
    if (seatPt) {
      items.push({ x: seatPt[0], y: seatPt[1], lines: [c.brace.label, `L≈${(c.brace.len / 1000).toFixed(2)} m，夾角 ${c.brace.ang}°`], size: fs * 0.85 });
      items.push({ x: basePt[0], y: basePt[1], lines: c.names.base, size: fs * 0.85 });
    }
    if (stagWhy && L.priZ.length) {
      const zT = L.priZ[L.priZ.length - 1];
      items.push({ x: W / 2 - oxE - c.dPri / 2, y: Y(zT + c.wPri), lines: ['Y 向蜂巢鋼端面', `上下錯開 ${c.wPri}`, ...stagWhy], size: fs * 0.8 });
    }
    if (L.sec.laps && L.sec.laps.length) {
      const lp = L.sec.laps[0];
      items.push({ x: f.secX[0] + 25, y: Y(lp.z0 + lp.len * 0.5), lines: ['上頂樑並排搭接', `搭接長 ${Math.round(lp.len)}`], size: fs * 0.85 });
    }
    if (timber.length) {
      const [tx, t0, t1] = timber[0];
      items.push({ x: tx, y: Y((t0 + t1) / 2), lines: ['角木補強（by site）', '夾板接縫處'], size: fs * 0.85 });
    }
    s += labelColumn(items, lx, fs);
    // 尺寸同斷面圖：右側主墊條（螺桿）高度鏈、模板高、全高
    const xd1 = right + fs * 2;
    const zs = [0, ...L.priZ, H];
    for (let i = 1; i < zs.length; i++) s += dimV(xd1, Y(zs[i - 1]), Y(zs[i]), Math.round(zs[i] - zs[i - 1]), fs * 0.8);
    const xd2 = xd1 + fs * 2.4;
    s += dimV(xd2, Y(0), Y(H), `模板高 ${Math.round(H)}`, fs);
    const xd3 = xd2 + fs * 2.4;
    s += dimV(xd3, Y(-c.prePour), Y(H), `全高 ${Math.round(c.Htotal)}`, fs);

    s += T((left + right) / 2, Y(-c.prePour) + fs * 7.5, c.title, { size: fs * 1.3, cls: 'title' });

    const minX = Math.min(lx - fs * 14, lx - lastSpan - fs);
    const maxX = xd3 + fs * 1.5;
    const minY = Math.min(yt - fs * 4, lastYmin - fs);
    const maxY = Math.max(Y(-c.prePour) + fs * 9, lastYmax + fs);
    return { svg: s, vb: [minX, minY, maxX - minX, maxY - minY], cx: W / 2 };
  }

  // ---------------------------------------------------------------- 平面圖
  function plan(L, c) {
    let s = hatchDefs;
    const inside = L.tieMode === 'inside';
    const t = c.tPly, ds = c.dSec, dp = c.dPri;
    const fs = (c.isWall ? Math.min(c.B, 4000) + 2000 : Math.max(c.B, c.D) + 2 * (t + ds + dp) + 1500) / 33;
    const priLen = L.pri.total;

    if (!c.isWall) {
      const B = c.B, D = c.D;
      const fX = L.faces[0], fY = L.faces[1];
      // 柱
      s += R(-B / 2, -D / 2, B, D, 'concrete') + R(-B / 2, -D / 2, B, D, 'hatch');
      // 合板：風車式包角（每面包覆一個角，順時針）
      s += R(-B / 2 - t, -D / 2 - t, B + t, t, 'ply'); // 上（X 向面）由左上角起
      s += R(B / 2, -D / 2 - t, t, D + t, 'ply'); // 右（Y 向面）由右上角起
      s += R(-B / 2, D / 2, B + t, t, 'ply'); // 下由右下角起
      s += R(-B / 2 - t, -D / 2, t, D + t, 'ply'); // 左由左下角起
      // 上頂樑斷面（圖塊 TBsect：封閉面貼合板、20 縫朝蜂巢鋼）＋ Top Beam Clip（每交點 2 組，扣上頂樑縫唇、夾於蜂巢鋼側）
      const tbSecV = (x, y, w, h, g) => tbLip(x, y, w, h, g < 0 ? 'top' : 'bottom') + tbClipA(x + w / 2, g < 0 ? y : y + h, 0, -g);
      const tbSecH = (x, y, w, h, g) => tbLip(x, y, w, h, g > 0 ? 'right' : 'left') + tbClipA(g > 0 ? x + w : x, y + h / 2, -g, 0);
      // 上頂樑：各面自起始角沿順時針方向量測
      fX.secX.forEach((x) => {
        s += tbSecV(-B / 2 - t + x - 25, -D / 2 - t - ds, 50, ds, -1); // 上
        s += tbSecV(B / 2 + t - x - 25, D / 2 + t, 50, ds, 1); // 下
      });
      fY.secX.forEach((y) => {
        s += tbSecH(B / 2 + t, -D / 2 - t + y - 25, ds, 50, 1); // 右
        s += tbSecH(-B / 2 - t - ds, D / 2 + t - y - 25, ds, 50, -1); // 左
      });
      // 合板接縫位置（細線）
      fX.grid.jointX.forEach((x) => {
        s += Ln(-B / 2 - t + x, -D / 2 - t, -B / 2 - t + x, -D / 2, 'pjoint') + Ln(B / 2 + t - x, D / 2, B / 2 + t - x, D / 2 + t, 'pjoint');
      });
      fY.grid.jointX.forEach((y) => {
        s += Ln(B / 2, -D / 2 - t + y, B / 2 + t, -D / 2 - t + y, 'pjoint') + Ln(-B / 2 - t, D / 2 + t - y, -B / 2, D / 2 + t - y, 'pjoint');
      });
      // 蜂巢鋼：X 向（實線，本層），Y 向（虛線，錯開一個斷面寬度）
      const oy = D / 2 + t + ds, ox = B / 2 + t + ds;
      const K = L.corner, cornerOnly = !!K && !inside;
      let cornerPts = null;
      if (K) {
        // L 型：同一高度 4 支蜂巢鋼風車式排列；右上、左下為矩形連接器（2 組 L），左上、右下以斜拉桿座＋五分螺桿斜向對鎖
        // 各支：一端接矩形連接器、另一端自由（左上、右下為自由角）
        const tX = K.beams[0].total, tY = K.beams[2].total;
        s += R(ox - tX, -oy - dp, tX, dp, 'pri') + R(-ox, oy, tX, dp, 'pri'); // X 向：上（右端接連接器）、下（左端接連接器）
        s += R(-ox - dp, oy - tY, dp, tY, 'pri') + R(ox, -oy, dp, tY, 'pri'); // Y 向：左（下端接連接器）、右（上端接連接器）
        // 各支自自由端起算（與角隅求解一致）
        const sf = L.bbStiff;
        s += bbHoles(K.beams[0].pieces, (p) => [ox - tX + p, -oy - dp / 2], Infinity, [0, 1], sf) + bbHoles(K.beams[1].pieces, (p) => [-ox + tX - p, oy + dp / 2], Infinity, [0, 1], sf);
        s += bbHoles(K.beams[2].pieces, (p) => [-ox - dp / 2, oy - tY + p], Infinity, [1, 0], sf) + bbHoles(K.beams[3].pieces, (p) => [ox + dp / 2, -oy + tY - p], Infinity, [1, 0], sf);
        [[ox, -oy - dp], [-ox - dp, oy]].forEach(([x, y]) => { s += R(x, y, dp, dp, 'conn') + R(x + 10, y + 10, dp - 20, dp - 20, 'conn in'); }); // 矩形連接器 200×200、板厚 10
        // 槽鋼 75×40（直立）開口朝外：dir = 朝外方向，(x, y) = 貼合面中點
        const chanC = (x, y, dx, dy) => {
          const k = 8, P = (u, v) => [x + dx * u - dy * v, y + dy * u + dx * v];
          return poly([P(0, -37.5), P(40, -37.5), P(40, -37.5 + k), P(k, -37.5 + k), P(k, 37.5 - k), P(40, 37.5 - k), P(40, 37.5), P(0, 37.5)], 'chan');
        };
        const G = K.geo;
        const rodAt = (sg) => { // sg = -1：左上角；+1：右下角（180° 對稱）；螺桿穿兩支蜂巢鋼中央 50 縫
          const P = ([u, v]) => (sg < 0 ? [-ox + u, -oy + v] : [ox - u, oy - v]);
          const A = P(G.A), B = P(G.B); // 兩蜂巢鋼外緣穿出點（A：Y 向；B：X 向）
          const px = G.pinX, py = G.pinY;
          const th = (G.deg ?? 45) * Math.PI / 180;
          const sX = diagSeat((u, v) => P([px[0] + u, px[1] - v]), G.ueX, th); // X 向座：插銷鎖第 k 個小孔
          const sY = diagSeat((u, v) => P([py[0] - v, py[1] + u]), G.ueY, Math.PI / 2 - th); // Y 向座：插銷鎖第 j 個小孔
          s += Ln(sX.end[0], sX.end[1], sY.end[0], sY.end[1], 'rod') + sX.svg + sY.svg;
          return { rod: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], seat: sX.mid, a: sY.mid };
        };
        cornerPts = { tl: rodAt(-1), br: rodAt(1), conn: [ox + dp / 2, -oy - dp / 2] };
        if (K.chans) {
          const sx = K.shortX || 0, ey = K.extY || 0, hc = 40;
          // 封板（公司 B0900）：Ø18 小孔 6 個（寬向 ±50 × 深 40／160、中央 × 深 23／177）＋中央 Ø50 大孔
          // 槽鋼一律鎖外側（距外緣 40）那排 ±50 兩孔，讓出中央大孔——斜拉螺桿調不過時，可由封板大孔穿至對向斜拉桿座鎖盤帽
          s += chanC(-ox + sx, -oy - dp + hc, -1, 0) + chanC(-ox - dp + hc, -oy - ey, 0, -1); // 左上自由角：X、Y 向自由端各 1
          s += chanC(ox - sx, oy + dp - hc, 1, 0) + chanC(ox + dp - hc, oy + ey, 0, 1); // 右下自由角
          s += chanC(ox + dp, -oy - dp + hc, 1, 0) + chanC(-ox - dp, oy + dp - hc, -1, 0); // 兩連接器角：連接器外側各 1
          cornerPts.chan = [ox + dp + 20, -oy - dp + 40];
        }
      } else [-1, 1].forEach((g) => {
        s += R(-priLen / 2, g < 0 ? -oy - dp : oy, priLen, dp, 'pri');
        s += bbHoles(L.pri.pieces, (p) => [-priLen / 2 + p, g * (oy + dp / 2)], Infinity, [0, 1], L.bbStiff);
        s += R(g < 0 ? -ox - dp : ox, -priLen / 2, dp, priLen, 'pri other');
      });
      // 繫桿
      const ts = L.tieSpan / 2;
      const rodY = oy + dp + 120, rodX = ox + dp + 120;
      const xs = inside ? L.tieX.map((x) => -B / 2 + x) : [-ts, ts];
      const ys = inside ? L.tieY.map((y) => -D / 2 + y) : [-ts, ts];
      if (!cornerOnly) xs.forEach((x) => {
        s += Ln(x, -rodY, x, rodY, 'rod');
        [-1, 1].forEach((k) => { s += nutSide(x, k * (oy + dp), 'y', k); });
      });
      if (!cornerOnly) ys.forEach((y) => { s += Ln(-rodX, y, rodX, y, inside && K ? 'rod' : 'rod other'); });
      if (inside && c.sleeve !== 'none' && c.sleeve !== 'coupler') {
        // PVC 套管（穿柱段）
        xs.forEach((x) => { s += R(x - 20, -D / 2, 40, D, 'sleeve'); });
        ys.forEach((y) => { s += R(-B / 2, y - 20, B, 40, 'sleeve'); });
      }

      // 柱角斜撐（四面或相鄰兩面；每面 1 支偏中央、2 支靠兩側；示意：實際水平距見標註）
      let bLine = null, bBase = null, bSeat = null, rightOffs = [];
      if (c.brace) {
        const ext = 650, faces = c.brace.faces || 4, per = c.brace.per || 1;
        const dirs = faces === 2 ? [[0, -1], [1, 0]] : [[0, -1], [1, 0], [0, 1], [-1, 0]];
        dirs.forEach(([dx, dy]) => {
          const half = dy ? B / 2 : D / 2;
          const eo = 150; // 兩支斜撐儘量拉開（L 型由下方小孔篩選避開斜拉桿座）
          const offs0 = per === 2 ? [-Math.max(200, half - eo), Math.max(200, half - eo)] : [260];
          // 90° 斜撐座插銷須鎖蜂巢鋼小孔（扣加勁板位置）：吸附至最近可用小孔；L 型另避開斜拉桿座
          const H = (pieces) => (FL ? FL.bbPinHoles(pieces, L.bbStiff) : []);
          let holes, avoid = [], fd = 1;
          if (K) {
            const G = K.geo, tX = K.beams[0].total, tY = K.beams[2].total;
            if (dy < 0) { holes = H(K.beams[0].pieces).map((h) => ox - tX + h); avoid = [ox - tX + G.dX]; fd = -1; }
            else if (dy > 0) { holes = H(K.beams[1].pieces).map((h) => -ox + tX - h); avoid = [-ox + tX - G.dX]; fd = 1; }
            else if (dx > 0) { holes = H(K.beams[3].pieces).map((h) => -oy + tY - h); avoid = [-oy + tY - G.dY]; fd = 1; }
            else { holes = H(K.beams[2].pieces).map((h) => oy - tY + h); avoid = [oy - tY + G.dY]; fd = -1; }
          } else holes = H(L.pri.pieces).map((h) => -priLen / 2 + h);
          holes = holes.filter((h) => avoid.every((q) => { const d = (h - q) * fd; return d <= -150 || d >= 300; })); // 斜拉桿座底板自插銷往自由端伸 110.5：該側留 2 孔、另一側留 1 孔
          const tieAt = cornerOnly ? [] : (dy ? xs : ys); // 繫桿穿同一支蜂巢鋼中央縫處（含盤帽）不可再插斜撐座
          holes = holes.filter((h) => tieAt.every((q) => Math.abs(h - q) >= 130));
          const used = [];
          const offs = holes.length ? offs0.map((o) => { const c = holes.filter((h) => !used.includes(h)).sort((a, b) => Math.abs(a - o) - Math.abs(b - o))[0] ?? o; used.push(c); return c; }) : offs0;
          if (dx > 0) rightOffs = offs;
          offs.forEach((o) => {
            const xe = dx * (ox + dp) + (dy ? o : 0), ye = dy * (oy + dp) + (dx ? o : 0);
            // 90° 斜撐座（俯視）：端板 100×15、二片鐵 80 長（內淨距 50、厚 9）自端板外伸，斜撐自插銷孔接出
            const K9 = SEAT90, px = (a, b) => [xe + dx * a + dy * b, ye + dy * a + dx * b];
            const rect = (a1, b1, a2, b2, cls) => { const q1 = px(a1, b1), q2 = px(a2, b2); return R(Math.min(q1[0], q2[0]), Math.min(q1[1], q2[1]), Math.abs(q2[0] - q1[0]), Math.abs(q2[1] - q1[1]), cls); };
            s += rect(0, -K9.endB / 2, K9.endT, K9.endB / 2, 'seat90');
            [-1, 1].forEach((sd) => { s += rect(K9.endT, sd * K9.gap / 2, K9.endT + K9.plL, sd * (K9.gap / 2 + K9.plT), 'seat90 plate'); });
            const pp = px(K9.endT + K9.hole, 0); s += Ci(pp[0], pp[1], 10.5, 'seat90hole');
            const x0 = pp[0], y0 = pp[1];
            const x1 = xe + dx * ext, y1 = ye + dy * ext;
            s += Ln(x0, y0, x1, y1, 'brace', 'stroke-dasharray="12 6"');
            s += basePlan(x1, y1, dx, dy); // 斜撐底座（俯視，耳板沿斜撐方向）
            if (!bLine && dy < 0) { bLine = [(x0 + x1) / 2, (y0 + y1) / 2]; bBase = [x1, y1]; bSeat = [xe + dx * (SEAT90.endT / 2), ye + dy * (SEAT90.endT / 2)]; }
          });
        });
        const yBt = (rightOffs.length ? Math.max(...rightOffs) : 260) - fs * 0.6; // 標於右面最下一支斜撐下方
        s += T(ox + dp + 60 + (faces === 2 ? 0 : 0), yBt + fs * 1.6, `斜撐（${faces === 4 ? '四面' : '相鄰兩面'}）`, { size: fs * 0.75, cls: 'bracet', anchor: 'start' });
        s += T(ox + dp + 60, yBt + fs * 2.6, `水平距 ${Math.round(c.brace.d)}（示意）`, { size: fs * 0.7, cls: 'bracet', anchor: 'start' });
      }

      // 尺寸（有斜撐時，尺寸、標註、圖名移到斜撐外側）
      const bE = c.brace ? 800 : 0;
      const top = -(oy + dp + 120) - bE;
      s += dimH(-B / 2, B / 2, top - fs * 1.5, `柱寬 ${B}`, fs, { ext: -D / 2 });
      if (inside) {
        const tx = [-B / 2, ...xs, B / 2];
        for (let i = 1; i < tx.length; i++) s += dimH(tx[i - 1], tx[i], top - fs * 3.5, Math.round(tx[i] - tx[i - 1]), fs * 0.85);
      } else if (L.corner) s += dimH(-L.tieSpan / 2, L.tieSpan / 2, top - fs * 3.5, `柱箍跨距（角隅支點） ${Math.round(L.tieSpan)}`, fs);
      else s += dimH(-ts, ts, top - fs * 3.5, `繫桿間距 ${Math.round(L.tieSpan)}`, fs);
      if (L.corner) {
        const bx = L.corner.beams[0];
        s += dimH(ox - bx.total, ox, top - fs * 5.5, `X 向蜂巢鋼 ${bx.pieces.map((l) => 'BB' + l).join('+')} = ${bx.total}`, fs);
      } else s += dimH(-priLen / 2, priLen / 2, top - fs * 5.5, `蜂巢鋼 ${L.pri.pieces.map((l) => 'BB' + l).join('+')} = ${priLen}`, fs);
      const rgt = ox + dp + 120;
      s += dimV(rgt + bE + fs * 1.8, -D / 2, D / 2, `柱深 ${D}`, fs, { ext: B / 2 });
      // 構件厚度
      const yb = oy + dp + 120 + fs * 1.8;
      s += dimH(B / 2, B / 2 + t + ds + dp, yb, `${t}+${ds}+${dp}`, fs * 0.75);

      // 標註
      const lx = -(rodX) - bE - fs * 1.5, rxP = rgt + bE + fs * 4;
      const cornerItems = K ? [
        { x: cornerPts.tl.rod[0], y: cornerPts.tl.rod[1], lines: c.names.cornerRod, size: fs * 0.85 },
        { x: cornerPts.tl.seat[0], y: cornerPts.tl.seat[1], lines: ['斜拉桿座'], size: fs * 0.85 },
        { x: cornerPts.conn[0], y: cornerPts.conn[1], lines: ['矩形連接器', '200×200'], size: fs * 0.85, side: 'R' },
        ...(K.chans ? [{ x: cornerPts.chan[0], y: cornerPts.chan[1], lines: ['槽鋼 75×40×5×7', `L${K.chanLen}`], size: fs * 0.85 }] : []),
      ] : [];
      s += labelColumn([
        ...cornerItems,
        ...(cornerOnly ? [] : [{ x: xs[xs.length - 1], y: -oy - dp - 60, lines: c.names.tie, size: fs * 0.9, side: 'R' }]),
        { x: -priLen / 2 + fs, y: -oy - dp / 2, lines: c.names.pri },
        { x: -B / 2 - t + fX.secX[1], y: -D / 2 - t - ds / 2, lines: c.names.sec },
        { x: -B / 2 + 60, y: -D / 2 - t / 2, lines: c.names.ply },
        ...(K && L.tieDir === 'XY' && xs.length && ys.length ? [{ x: xs[0], y: ys[0], lines: ['兩向穿柱螺桿交叉', '於蜂巢鋼中央縫內上下錯開', '（X 向偏下、Y 向偏上）'], size: fs * 0.8 }] : []),
        ...(K ? [] : [{ x: -ox - dp / 2, y: D / 4, lines: ['Y 向蜂巢鋼（虛線）', `上下錯開 ${c.wPri}`, ...(inside ? ['避開兩向穿柱螺桿交叉'] : [])], size: fs * 0.85 }]),
        ...(cornerOnly ? [] : [{ x: xs[xs.length - 1], y: oy + dp + 15, lines: c.names.nut, size: fs * 0.85, side: 'R' }]),
        ...(bLine ? [{ x: bLine[0], y: bLine[1], lines: [c.brace.label], size: fs * 0.85 },
          ...(bSeat ? [{ x: bSeat[0], y: bSeat[1], lines: c.names.seat, size: fs * 0.85 }] : []),
          { x: bBase[0], y: bBase[1], lines: c.names.base, size: fs * 0.85 }] : []),
      ], lx, fs, { rx: rxP, clearAt: (y) => (Math.abs(y) <= priLen / 2 + 60 ? rgt : (Math.abs(y) <= rodY + 60 ? rgt - 120 : -Infinity)) });
      s += T(0, 0, `柱 ${B}×${D}`, { size: fs * 1.2, cls: 'title' });
      const yTitle = Math.max(yb + fs * 2.8, oy + dp + bE) + fs * 3.5;
      s += T(0, yTitle, c.title, { size: fs * 1.3, cls: 'title' });

      // 水平置中：視框左右對稱於柱中心（x = 0）
      const half = Math.max(-(lx - lastSpan - fs), rgt + bE + fs * 3, ox + dp + 60 + fs * 9, rxP + lastSpanR + fs);
      const minX = -half, maxX = half;
      const minY = Math.min(top - fs * 7.5, lastYmin - fs), maxY = Math.max(yTitle + fs * 2, lastYmax + fs);
      return { svg: s, vb: [minX, minY, maxX - minX, maxY - minY], cx: 0 };
    }

    // ---- 牆（剖於螺桿高度）：合板、橫放上頂樑（連續）、直立蜂巢鋼斷面、螺桿穿蜂巢鋼中央 50 mm 縫、外側盤帽 ----
    const Lw = c.B, tw = c.D;
    // 繪整單元（≤ 約 5 m，至少 1 單元），使每單元 2 排斜撐完整呈現
    let show = Math.min(Lw, 4000);
    if (L.units) { let acc = 0; for (const u of L.units) { if (acc > 0 && acc + u.w > 5000) break; acc += u.w; } show = acc; }
    const x0 = -show / 2;
    s += R(x0, -tw / 2, show, tw, 'concrete') + R(x0, -tw / 2, show, tw, 'hatch');
    const px = L.priX.filter((x) => x <= show);
    const one = !!L.oneSide, sgP = one ? 1 : -1; // 單面：只畫模板側（+y），另一側為既有結構
    const yy = tw / 2 + t + ds + dp + 120;
    const yIn = one ? yy - (L.tieLen || 2000) : -yy; // 螺桿內端
    const exD = one ? 400 : 0; // 牆背側：既有結構／土壁（不設模板）
    if (one) s += R(x0, -tw / 2 - exD, show, exD, 'concrete exist') + R(x0, -tw / 2 - exD, show, exD, 'hatch');
    (one ? [1] : [-1, 1]).forEach((g) => {
      const y = g < 0 ? -tw / 2 - t : tw / 2;
      s += R(x0, y, show, t, 'ply');
      const ys = g < 0 ? y - ds : y + t;
      s += R(x0, ys, show, ds, 'sec') + tbHoles([show], (p) => [x0 + p, ys + ds / 2]);
      const yp = g < 0 ? -tw / 2 - t - ds - dp : tw / 2 + t + ds;
      // 蜂巢鋼中央 50 mm 縫，螺桿穿縫；外側盤帽（墊板＋螺帽）
      const half = (c.wPri - 50) / 2;
      px.forEach((x) => {
        s += R(x0 + x - c.wPri / 2, yp, half, dp, 'pri') + R(x0 + x + 25, yp, half, dp, 'pri');
        s += tbClipB(x0 + x, g < 0 ? yp + dp : yp, 0, -g); // Top Beam Clip 每交點 2 組
        s += nutSide(x0 + x, g < 0 ? yp : yp + dp, 'y', g); // 盤帽 WN-92P
      });
    });
    if (!one && (c.sleeve || 'pvc') === 'pvc') px.forEach((x) => { s += R(x0 + x - 20, -tw / 2, 40, tw, 'sleeve'); }); // PVC 套管（穿牆段）
    px.forEach((x) => { s += Ln(x0 + x, yIn, x0 + x, yy, 'rod'); });
    if (one) px.forEach((x) => { s += `<circle cx="${r1(x0 + x)}" cy="${r1(yIn)}" r="16" class="weld"/>`; });
    if (px.length && !one) s += T(x0 + px[0] + 90, -yy + fs * 0.2, '螺桿穿 50 縫', { size: fs * 0.7, cls: 'bracet', anchor: 'start' });
    let bExt = 0, tExt = 0, bpt = null;
    if (c.brace) {
      const yA = tw / 2 + t + ds + dp, ext = Math.min(c.brace.d, 2500);
      const sg = c.brace.sides === 2 ? [1, -1] : [1];
      c.brace.x.filter((x) => x <= show).forEach((x) => sg.forEach((g) => {
        s += Ln(x0 + x, g * yA, x0 + x, g * (yA + ext), 'brace', 'stroke-dasharray="12 6"');
        s += basePlan(x0 + x, g * (yA + ext), 0, g); // 斜撐底座（俯視）
        if (!bpt && g > 0) bpt = [x0 + x, yA + ext / 2, x0 + x - 100, yA + ext];
      }));
      s += T(x0 + show / 2, yA + ext + 81 + fs * 1.4, `斜撐水平距 ${Math.round(c.brace.d)}${c.brace.d > 2500 ? '（示意縮短）' : ''}`, { size: fs * 0.75, cls: 'bracet' });
      bExt = ext + 200 + fs * 2;
      if (c.brace.sides === 2) tExt = ext + 200;
    }
    if (L.units) L.units.filter((u) => u.x0 > 0 && u.x0 < show).forEach((u) => { s += Ln(x0 + u.x0, -yy, x0 + u.x0, yy, 'unitline'); });
    if (show < (L.Bf || Lw)) s += T(x0 + show + fs, 0, '≈', { size: fs * 2 });
    const top = one ? Math.min(-yy, -tw / 2 - exD) : -yy;
    const tx = [0, ...px];
    for (let i = 1; i < tx.length; i++) s += dimH(x0 + tx[i - 1], x0 + tx[i], top - tExt - fs * 1.5, Math.round(tx[i] - tx[i - 1]), fs * 0.8);
    s += dimV(x0 + show + fs * 4.2, -tw / 2, tw / 2, `牆厚 ${tw}`, fs * 0.8, { ext: x0 + show });
    const lx = x0 - fs * 1.5, rxPW = x0 + show + fs * 7, pR = px[px.length - 1];
    s += labelColumn([
      { x: x0 + px[0] - c.wPri / 2 + 15, y: sgP * (tw / 2 + t + ds + dp / 2), lines: c.names.pri },
      { x: x0 + Math.min(px[0] / 2, 400), y: sgP * (tw / 2 + t + ds / 2), lines: c.names.sec },
      { x: x0 + Math.min(px[0] + 300, show * 0.4), y: sgP * (tw / 2 + t / 2), lines: c.names.ply },
      { x: x0 + pR, y: one ? (yIn + tw / 2) / 2 : tw / 2 + t + ds + dp + 60, lines: c.names.tie, size: fs * 0.9, side: 'R' },
      { x: x0 + pR + 50, y: sgP * (tw / 2 + t + ds + dp + 7), lines: c.names.nut, size: fs * 0.85, side: 'R' },
      ...(one ? [{ x: x0 + (px[1] ?? px[0]), y: yIn, lines: ['螺桿內端焊牆內鋼筋', '（by site）'], size: fs * 0.85 }, { x: x0 + 150, y: -tw / 2 - exD / 2, lines: ['既有結構／土壁（背側不設模板）'], size: fs * 0.85 }] : []),
      ...(bpt ? [{ x: bpt[0], y: bpt[1], lines: [c.brace.label], size: fs * 0.85 },
        { x: bpt[2], y: bpt[3], lines: c.names.base, size: fs * 0.85 }] : []),
    ], lx, fs, { rx: rxPW });
    s += T(0, -top + fs * 4 + bExt, c.title + `（剖於螺桿高度，顯示 ${show} mm 段）`, { size: fs * 1.2, cls: 'title' });
    const minX = Math.min(lx - fs * 14, lx - lastSpan - fs), maxX = Math.max(x0 + show + fs * 5.5, rxPW + lastSpanR);
    const y0v = Math.min(top - tExt - fs * 4, lastYmin - fs), y1v = Math.max(-top + fs * 6 + bExt, lastYmax + fs);
    return { svg: s, vb: [minX, y0v, maxX - minX, y1v - y0v] };
  }


  // ---------------------------------------------------------------- 斷面圖
  /**
   * 垂直斷面（垂直模板面）：
   * - 柱：切於 X 向面中央，次墊條（上頂樑直立）縱切、主墊條（水平蜂巢鋼）橫切，繫桿於柱外側通過（柱內繫則穿柱）
   * - 牆：切於直立蜂巢鋼中心線，上頂樑（橫放）橫切、蜂巢鋼縱切，螺桿穿牆並以盤帽鎖固
   */
  function section(L, c) {
    const H = L.H, t = c.tPly, ds = c.dSec, dp = c.dPri, wP = c.wPri;
    const T0 = c.isWall ? c.D : c.D; // 斷面厚度（牆厚／柱深）
    const fs = Math.max(T0 + 2 * (t + ds + dp) + 3500, c.Htotal) / 38;
    const Y = (z) => -z;
    let s = hatchDefs;
    const xc = T0 / 2, xp = xc + t, xs = xp + ds, xo = xs + dp; // 各層外緣（右側；左側取負）
    const inside = L.tieMode === 'inside';
    // 混凝土、地面
    s += R(-xc, Y(H), T0, H, 'concrete') + R(-xc, Y(H), T0, H, 'hatch');
    s += R(-xc, Y(0), T0, c.prePour, 'concrete') + R(-xc, Y(0), T0, c.prePour, 'hatch');
    // 單面牆模：模板只在右側（斜撐側），左側為既有結構／土壁，螺桿內端焊於牆內鋼筋
    const one = !!L.oneSide, sgS = one ? 1 : -1;
    const rxO = xo + 120, xIn = one ? rxO - (L.tieLen || 2000) : -rxO;
    const exW = one ? Math.max(400, -xIn - xc + 150) : 0; // 牆背側：既有結構／土壁（不設模板）
    if (one) s += R(-xc - exW, Y(H + 300), exW, H + 300 + c.prePour, 'concrete exist') + R(-xc - exW, Y(H + 300), exW, H + 300 + c.prePour, 'hatch');
    // 斜撐兩側對稱：柱撐四面、牆撐雙側時左側也畫
    const symB = !!c.brace && (c.isWall ? c.brace.sides === 2 : (c.brace.faces || 4) === 4);
    const gL = -xo - (symB ? c.brace.d + 300 : 0) - fs * 2, gR = xo + (c.brace ? c.brace.d + 300 : 0) + fs * 2;
    s += Ln(one ? -xc - exW : gL, Y(-c.prePour), gR, Y(-c.prePour), 'ground');
    (one ? [1] : [-1, 1]).forEach((g) => {
      const X = (a, b) => (g > 0 ? [a, b - a] : [-b, b - a]); // 回傳 [x, w]
      // 合板
      let [x, w] = X(xc, xp); s += R(x, Y(H), w, H, 'ply');
      if (c.isWall) {
        // 上頂樑橫切（50 高 × ds 深）
        [x, w] = X(xp, xs);
        L.secZ.forEach((z) => {
          s += tbLip(x, Y(z + 25), w, 50, g > 0 ? 'right' : 'left');
          s += tbClipA(g > 0 ? x + w : x, Y(z), -g, 0); // Top Beam Clip（每交點 2 組，沿蜂巢鋼寬度兩側，斷面見 1 組）
        });
        // 直立蜂巢鋼縱切
        [x, w] = X(xs, xo);
        const z0 = L.priZ0 ?? 50;
        s += R(x, Y(z0 + L.pri.total), w, L.pri.total, 'pri');
        if (L.bbFoot && L.bbFoot !== 'ground' && z0 > -c.prePour + 1) s += bbFootSvg(x + w / 2, Y(z0), Y(-c.prePour), w, L.bbFoot);
        s += bbHoles(L.pri.pieces, (p) => [x + w / 2, Y(z0 + p)], Infinity, [1, 0], L.bbStiff) + bbPlates(L.pri.pieces, (p) => [x + w / 2, Y(z0 + p)], false);
        (L.priObst || []).forEach((o) => { s += R(x, Y(o.z + o.t / 2), w, o.t, 'priend'); });
      } else {
        // 上頂樑縱切（直立）
        [x, w] = X(xp, xs);
        const st = L.sec.starts || [0];
        L.sec.pieces.forEach((len, i) => { s += R(x, Y(st[i] + len), w, len, i % 2 ? 'sec alt' : 'sec'); });
        s += tbHoles(L.sec.pieces, (p) => [x + w / 2, Y(p)], st); // 腹板面減重孔
        // 主墊條橫切（wP 高 × dp 深）
        [x, w] = X(xs, xo);
        L.priZ.forEach((z) => { s += bbSec(x, Y(z + wP / 2), w, wP, true) + tbClipB(g > 0 ? x : x + w, Y(z), -g, 0); }); // Top Beam Clip 每交點 2 組
      }
    });
    // 繫桿
    const tz = c.isWall ? L.tieZ : L.priZ;
    const rx = xo + 120;
    const cornerOnly = !!L.corner && !inside; // L 型：螺桿不穿柱，斷面不畫繫桿
    if (!cornerOnly) tz.forEach((z) => {
      if (((c.isWall && !one) || inside) && (c.sleeve || 'pvc') === 'pvc') s += R(-xc, Y(z) - 20, 2 * xc, 40, 'sleeve'); // PVC 套管（穿牆／穿柱段）
      s += Ln(one ? xIn : -rx, Y(z), rx, Y(z), c.isWall || inside ? 'rod' : 'rod other', c.isWall || inside ? '' : 'stroke-dasharray="14 8"');
      if (one) s += `<circle cx="${r1(xIn)}" cy="${r1(Y(z))}" r="16" class="weld"/>`;
      (one ? [1] : [-1, 1]).forEach((g) => { s += nutSide(g * xo, Y(z), 'x', g); });
    });
    // 牆系統單元：蜂巢鋼緊結（插入蜂巢鋼外側）＋水平鋼管斷面、頂（底）端槽鋼；施工平台托架
    const symP = !!c.plat && c.plat.wall && c.plat.sides === 2;
    // 蜂巢鋼緊結（依公司圖塊）：插板 75×100（板厚 4）插入中央縫、六角插銷穿 Ø21 孔（距外緣 40）＋髮夾、扣件鉸接孔 Ø10 (14, 33)（43, −32）；
    // 外側扣件靠蜂巢鋼外緣，鋼管 Ø48.6 中心距外緣約 38，楔形鎖桿斜上
    const clampSec = (g, z) => {
      const ux = (d) => r1(g * (xo + d)), y = Y(z);
      let t = '';
      t += R(g > 0 ? xo - 75 : -xo, y - 50, 75, 100, 'clamp hid'); // 插板（縫內）x −75～0、高 100，板厚 4
      [[-75, -71], [-4, 0]].forEach(([a, b]) => { t += R(g > 0 ? xo + a : -xo - b, y - 50, 4, 100, 'clamp hid'); });
      [[14, 33], [43, -32]].forEach(([a, b]) => { t += Ci(g * (xo + a), y - b, 5, 'bbhole'); }); // 扣件鉸接孔 Ø10
      t += `<path d="M${ux(-40)} ${r1(y - 12)} C${ux(-40)} ${r1(y - 62)} ${ux(-8)} ${r1(y - 62)} ${ux(-8)} ${r1(y - 30)}" class="clamp pin"/>`; // 髮夾
      t += `<polygon points="${[0, 60, 120, 180, 240, 300].map((a) => `${r1(g * (xo - 40) + 12 * Math.cos(a * Math.PI / 180))},${r1(y + 12 * Math.sin(a * Math.PI / 180))}`).join(' ')}" class="clamp pin"/>`; // 六角插銷
      t += `<path d="M${ux(0)} ${r1(y - 42)} L${ux(14)} ${r1(y - 42)} L${ux(14)} ${r1(y + 42)} L${ux(0)} ${r1(y + 42)} Z" class="clamp"/>`; // 靠板
      t += `<circle cx="${ux(38)}" cy="${r1(y)}" r="36" class="clamp"/>`; // 扣環
      t += `<polygon points="${ux(40)},${r1(y - 30)} ${ux(92)},${r1(y - 64)} ${ux(86)},${r1(y - 74)} ${ux(32)},${r1(y - 40)}" class="clamp"/>`; // 楔形鎖桿
      t += `<circle cx="${ux(38)}" cy="${r1(y)}" r="24.3" class="pipesec"/>`;
      return t;
    };
    if (L.units) (one ? [1] : [-1, 1]).forEach((g) => {
      [...L.pipeZ, ...(L.units.some((u) => u.pipes.length > 1) ? L.pipeAlt : [])].forEach((z) => {
        s += clampSec(g, z);
      });
      const cx0 = g > 0 ? xs + 40 - 37.5 : -xs - 40 - 37.5; // 槽鋼中心對準封板螺栓孔（距內緣 40，靠模板側）
      s += R(cx0, Y(L.chanTop + 40), 75, 40, 'chan');
      if (L.chanBottom) s += R(cx0, Y(L.priZ0 ?? 50), 75, 40, 'chan');
    });
    if (c.plat && c.plat.wall) (symP ? [1, -1] : [1]).forEach((g) => c.plat.z.forEach((z) => {
      const a = c.plat.arm, zz = c.plat.wall ? z + (c.plat.bk ? c.plat.bk.H : 80) / 2 : z + wP / 2; // 牆：托架插銷對準小孔 z（托架高 80 置中）
      // 托架依公司圖塊：□80×40×4t，內端舌板 70（插銷距端 30）、擋塊 50、座板 660×4.5t、外端立桿套管 Ø60.2
      const K = c.plat.bk || { H: 80, L: 748, tongue: 70, pinAt: 30, stopL: 50 };
      // 托架側視（公司圖塊，x 自舌板端、y 自托架管中心）：管 □80（x 0～748）、插銷孔 Ø23（x 30、688）、擋塊 x 70～120、
      // 座板 x 78～738（板面 y +44.5）、立桿套管 x 740～800（y −40～+110），頂部螺栓 Ø23 於 (770, 90)
      const bracket = (xe) => {
        const XX = (x) => xe + g * x, YY = (y) => Y(zz - K.H / 2 + y);
        const rr = (x0, x1, y0, y1, cls) => R(Math.min(XX(x0), XX(x1)), YY(y1), Math.abs(x1 - x0), y1 - y0, cls);
        let o = rr(0, K.L, -40, 40, 'plat platbk');
        o += rr(70, 120, -40, 40, 'plat platstop');
        o += rr(78, 738, 40, 44.5, 'plat platdeck');
        o += rr(740, 800, -40, 110, 'platseat');
        [30, 688].forEach((x) => { o += Ci(XX(x), YY(0), 11.5, 'plat platpin'); });
        o += Ci(XX(770), YY(90), 11.5, 'plat platpin');
        return { svg: o, xEnd: XX(K.L), xPost: XX(770) };
      };
      const bk = bracket(g * (xo - K.tongue)); // 舌板插入直立蜂巢鋼 50 縫，擋塊貼蜂巢鋼外緣
      s += bk.svg;
      const xpst = bk.xPost; // 立桿 1.5 m 插入套管，扶手 ×2（萬向活扣）
      s += Ln(xpst, Y(zz + 70), xpst, Y(zz + 1500), 'pipe');
      [1100, 550].forEach((h) => { s += Ci(xpst + g * 30, Y(zz + h), 34, 'coupler') + `<circle cx="${r1(xpst + g * 30)}" cy="${r1(Y(zz + h))}" r="24.3" class="pipesec"/>`; });
    }));
    // 斜撐（右側；四面／雙側時左側對稱）
    let bR = xo;
    const bPts = {};
    if (c.brace) {
      const zA = c.brace.z, yB = Y(-c.prePour + 100);
      (symB ? [1, -1] : [1]).forEach((g) => {
        const st = c.isWall ? null : seat90(g * xo, Y(zA), g, wP);
        const xA = st ? st.pin[0] : g * xo, yA = st ? st.pin[1] : Y(zA), xB = g * (xo + c.brace.d);
        s += braceShape(xA, yA, xB, Y(-c.prePour) - 70, c.brace);
        if (c.brace.lower) {
          const lw = c.brace.lower, xL = g * (xo + lw.d);
          s += braceShape(xA, Y(lw.z), xL, Y(-c.prePour) - 70, lw);
          s += baseSide(xL, Y(-c.prePour));
          if (g < 0 || !symB) bPts.low = [(xA + xL) / 2, (Y(lw.z) + yB) / 2];
        }
        if (st) s += st.svg;
        s += baseSide(xB, Y(-c.prePour));
        if (g < 0 || !symB) { bPts.up = [xA + (xB - xA) * 0.12, yA + (yB - yA) * 0.12]; bPts.base = [xB, Y(-c.prePour) - 15]; bPts.seat = [xA, yA]; }
        s += g > 0 ? dimH(xA, xB, Y(-c.prePour) + fs * 1.4, `水平距 ${Math.round(c.brace.d)}`, fs * 0.75) : dimH(xB, xA, Y(-c.prePour) + fs * 1.4, `水平距 ${Math.round(c.brace.d)}`, fs * 0.75);
      });
      bR = xo + c.brace.d + 150;
    }
    // 尺寸：右側繫桿高度鏈、模板高、全高；上方各層厚度
    const zTopP = Math.max(H, ...(c.plat ? c.plat.z.map((z) => z + 1550 + (c.plat.wall ? 0 : wP / 2)) : []));
    const yt = Y(zTopP) - fs * 1.5;
    s += dimH(-xc, xc, yt - fs * 1.8, `${c.isWall ? '牆厚' : '柱深'} ${Math.round(T0)}`, fs * 0.9, { ext: Y(H) });
    s += dimH(xc, xo, yt, `${t}+${ds}+${dp}`, fs * 0.7);
    // 標註（左側）
    const lx = (one ? -xc - exW : -(symB ? Math.max(rx, xo + c.brace.d + 150) : rx)) - fs * 1.5;
    const k = Math.max(0, Math.floor((tz.length - 1) / 2));
    const zMid = tz[k];
    const between = (i) => (tz.length > i + 1 ? (tz[i] + tz[i + 1]) / 2 : H / 2); // 兩支繫桿／兩層之間（避開構件）
    const items = [
      ...(cornerOnly ? [] : [{ x: one ? (xIn + xc) / 2 : -rx + 40, y: Y(zMid), lines: c.names.tie, size: fs * 0.9 }]),
      { x: sgS * (xs + dp / 2), y: Y(c.isWall ? between(Math.max(0, tz.length - 3)) : tz[tz.length - 1]), lines: c.names.pri },
      { x: sgS * (xp + ds / 2), y: Y(c.isWall ? L.secZ[Math.floor(L.secZ.length * 0.4)] : between(Math.max(0, k - 1))), lines: c.names.sec },
      { x: sgS * (xc + t / 2), y: Y(c.isWall ? L.secZ[1] + (L.secZ[2] - L.secZ[1]) / 2 : between(0)), lines: c.names.ply },
      ...(c.isWall ? [{ x: -xc / 2, y: Y(H * 0.15), lines: ['混凝土牆'], size: fs * 0.85 }] : []), // 柱不另標註混凝土
      ...(cornerOnly ? [] : [{ x: sgS * (xo + 7), y: Y(tz[Math.max(0, k - 1)]), lines: c.names.nut, size: fs * 0.85, side: sgS > 0 ? 'R' : undefined }]),
      ...(one ? [{ x: xIn, y: Y(tz[Math.min(tz.length - 1, k + 1)]), lines: ['螺桿內端焊牆內鋼筋', '（by site）'], size: fs * 0.85 },
        { x: -xc - exW / 2, y: Y(H * 0.6), lines: ['既有結構／土壁', '背側不設模板'], size: fs * 0.85 }] : []),
    ];
    if (L.units) {
      const zp = L.pipeZ[Math.min(1, L.pipeZ.length - 1)];
      if (zp != null) items.push({ x: sgS * (xo + 85), y: Y(zp), lines: ['蜂巢鋼緊結＋鋼管 Ø48.6', `${L.pipeZ.length} 層`], size: fs * 0.85, side: sgS > 0 ? 'R' : undefined });
      items.push({ x: sgS * (xo - dp / 2), y: Y(L.chanTop + 20), lines: ['槽鋼 75×40', `鎖${L.chanBottom ? '頂、底' : '頂'}端封板`], size: fs * 0.85 });
    }
    if (c.plat && c.plat.z.length) {
      const gP = c.plat.wall && !symP ? 1 : -1, zz = c.plat.wall ? c.plat.z[0] : c.plat.z[0] + wP / 2;
      items.push({ x: gP * (xo + c.plat.arm + 25), y: Y(zz), lines: [`施工平台 ${c.plat.z.length} 層`, '托架 □80×40×4t', '立桿 L1500'], size: fs * 0.85, side: gP > 0 ? 'R' : 'L' });
    }
    if (bPts.up) {
      const bs = bPts.up[0] > 0 ? 'R' : 'L', lw = c.brace.lower;
      items.push({ x: bPts.up[0], y: bPts.up[1], side: bs, size: fs * 0.85, lines: [
        `${c.brace.label}${lw ? `＋${lw.label}（下支）` : ''}`,
        `L≈${(c.brace.len / 1000).toFixed(2)} m${lw ? `／${(lw.len / 1000).toFixed(2)} m` : ''}，夾角 ${c.brace.ang}°${lw ? `／${lw.ang}°` : ''}`] });
      items.push({ x: bPts.base[0], y: bPts.base[1], lines: c.names.base, size: fs * 0.85, side: bs });
      if (!c.isWall) items.push({ x: bPts.seat[0], y: bPts.seat[1] - 45, side: bs, size: fs * 0.8, lines: ['90° 蜂巢鋼斜撐座'] });
    }
    const rxS = Math.max(bR, xo + (c.plat ? c.plat.arm + 100 : 0)) + fs * 2; // 右欄標註在斜撐／平台外側，尺寸線再往外
    const clearS = (y) => {
      let m = y >= Y(H) - 60 && y <= Y(0) ? xo + 120 : -Infinity; // 蜂巢鋼、緊結鋼管
      if (c.brace) {
        const yB = Y(-c.prePour + 100);
        m = Math.max(m, lineXAt(xo, Y(c.brace.z), xo + c.brace.d, yB, y) + 60);
        if (c.brace.lower) m = Math.max(m, lineXAt(xo, Y(c.brace.lower.z), xo + c.brace.lower.d, yB, y) + 60);
        if (y > yB - 80) m = Math.max(m, xo + c.brace.d + 110);
      }
      if (c.plat) c.plat.z.forEach((z) => {
        const zz = c.plat.wall ? z : z + wP / 2;
        if (y >= Y(zz + 1500) - 40 && y <= Y(zz - 300) + 20) m = Math.max(m, xo + c.plat.arm + 90);
      });
      return m;
    };
    s += labelColumn(items, lx, fs, { rx: rxS, clearAt: clearS });
    const xd1 = Math.max(bR + fs * 2, lastSpanR ? rxS + lastSpanR + fs * 1.2 : 0);
    const zs = [0, ...tz, H];
    for (let i = 1; i < zs.length; i++) s += dimV(xd1, Y(zs[i - 1]), Y(zs[i]), Math.round(zs[i] - zs[i - 1]), fs * 0.8);
    const xd2 = xd1 + fs * 2.4;
    s += dimV(xd2, Y(0), Y(H), `模板高 ${Math.round(H)}`, fs);
    const xd3 = xd2 + fs * 2.4;
    s += dimV(xd3, Y(-c.prePour), Y(H), `全高 ${Math.round(c.Htotal)}`, fs);
    s += T((lx + xd3) / 2, Y(-c.prePour) + fs * 5, c.title, { size: fs * 1.3, cls: 'title' });
    const minX = Math.min(lx - fs * 14, lx - lastSpan - fs), maxX = xd3 + fs * 1.5;
    const minY = Math.min(yt - fs * 4, lastYmin - fs), maxY = Math.max(Y(-c.prePour) + fs * 7, lastYmax + fs);
    return { svg: s, vb: [minX, minY, maxX - minX, maxY - minY], cx: 0 };
  }

  root.FormworkDraw = { pressureChart, elevation, plan, section };
})(typeof self !== 'undefined' ? self : this);
