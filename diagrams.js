/* 合板、次墊條、主墊條：剪力圖（SFD）、彎矩圖（BMD）、變形圖
 * 與檢核相同之梁模型：連續梁（三跨以上）以等跨三跨連續梁繪製（V = 0.6wL、M = 0.1wL²、δ ≈ wL⁴/145EI），簡支梁、懸臂梁依閉合解 */
(function (root) {
  'use strict';
  const N = 60;
  /** 回傳 { xs（mm）, V（N）, M（N·mm，正＝正彎矩）, y（mm，正＝向外撓曲）, spans, fixed } */
  function curves(model, w, L, EI, beam) {
    const xs = [], V = [], M = [], y = [];
    if (model === 'beam' && beam && beam.curve) { // 依實際支點位置分析之連續梁（含端部外伸）
      const c = beam.curve;
      return { xs: c.xs, V: c.V.map((v) => v * w), M: c.M.map((v) => v * w), y: c.d.map((v) => (v * w) / EI), spans: beam.sup.length - 1, len: beam.len, supX: beam.sup.map((x) => x - beam.x0) };
    }
    if (model === 'cantilever') {
      for (let i = 0; i <= N; i++) { const x = (L * i) / N; xs.push(x); V.push(w * (L - x)); M.push(-w * (L - x) ** 2 / 2); y.push((w * x * x * (6 * L * L - 4 * L * x + x * x)) / (24 * EI)); }
      return { xs, V, M, y, spans: 1, len: L };
    }
    if (model === 'simple') {
      for (let i = 0; i <= N; i++) { const x = (L * i) / N; xs.push(x); V.push(w * (L / 2 - x)); M.push((w * x * (L - x)) / 2); y.push((w * x * (L ** 3 - 2 * L * x * x + x ** 3)) / (24 * EI)); }
      return { xs, V, M, y, spans: 1, len: L };
    }
    // 等跨三跨連續梁：支點彎矩 MB = MC = −0.1wL²
    const MB = 0.1 * w * L * L;
    const ss = (t) => (w * t * (L ** 3 - 2 * L * t * t + t ** 3)) / (24 * EI);
    for (let s = 0; s < 3; s++) {
      for (let i = 0; i <= N; i++) {
        const t = (L * i) / N, x = s * L + t;
        let v, m, d;
        if (s === 0) { v = 0.4 * w * L - w * t; m = 0.4 * w * L * t - (w * t * t) / 2; d = ss(t) - (MB * t * (L * L - t * t)) / (6 * EI * L); }
        else if (s === 1) { v = 0.5 * w * L - w * t; m = -MB + 0.5 * w * L * t - (w * t * t) / 2; d = ss(t) - (MB * t * (L - t)) / (2 * EI); }
        else { const u = L - t; v = -(0.4 * w * L - w * u); m = 0.4 * w * L * u - (w * u * u) / 2; d = ss(u) - (MB * u * (L * L - u * u)) / (6 * EI * L); }
        xs.push(x); V.push(v); M.push(m); y.push(d);
      }
    }
    return { xs, V, M, y, spans: 3, len: 3 * L };
  }

  const f = (v, d) => Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
  /** 一個構件的圖（SVG） */
  function svg(m) {
    const EI = m.sec.E * m.sec.I;
    const c = curves(m.model, m.w, m.L, EI, m.beam);
    const W = 560, padL = 64, padR = 18, plotW = W - padL - padR;
    const X = (x) => padL + (x / c.len) * plotW;
    let out = '', y0 = 8;
    // 梁示意：載重箭頭＋支點
    const beamY = y0 + 30;
    out += `<line x1="${X(0)}" y1="${beamY}" x2="${X(c.len)}" y2="${beamY}" class="bm-beam"/>`;
    for (let i = 0; i <= 24; i++) { const x = X((c.len * i) / 24); out += `<line x1="${x}" y1="${beamY - 20}" x2="${x}" y2="${beamY - 4}" class="bm-load" marker-end="url(#bmArr)"/>`; }
    out += `<line x1="${X(0)}" y1="${beamY - 20}" x2="${X(c.len)}" y2="${beamY - 20}" class="bm-load"/>`;
    out += `<text x="${X(c.len) - 2}" y="${beamY - 24}" text-anchor="end" class="bm-t">w = ${f(m.w, 2)} kN/m</text>`;
    const sup = (x) => `<path d="M${x} ${beamY} l-6 10 h12 z" class="bm-sup"/>`;
    if (m.model === 'cantilever') out += `<rect x="${X(0) - 8}" y="${beamY - 14}" width="8" height="28" class="bm-fix"/>`;
    else if (c.supX) { // 實際支點：各跨及端部外伸標長度
      c.supX.forEach((x) => { out += sup(X(x)); });
      const pts = [0, ...c.supX, c.len].filter((x, i, a) => i === 0 || x - a[i - 1] > 1);
      pts.slice(1).forEach((x, i) => { const a = pts[i]; if (x - a > c.len * 0.04) out += `<text x="${(X(a) + X(x)) / 2}" y="${beamY + 22}" text-anchor="middle" class="bm-t">${f(x - a, 0)}</text>`; });
    } else for (let s = 0; s <= c.spans; s++) out += sup(X(s * m.L));
    if (!c.supX) for (let s = 0; s < c.spans; s++) out += `<text x="${(X(s * m.L) + X((s + 1) * m.L)) / 2}" y="${beamY + 22}" text-anchor="middle" class="bm-t">L = ${f(m.L, 0)}</text>`;
    y0 = beamY + 34;
    const plot = (arr, scale, unit, name, cls, maxTxt, invert) => {
      const H = 64, mid = y0 + H / 2;
      const amax = Math.max(...arr.map(Math.abs)) || 1;
      const Y = (v) => mid - ((invert ? -v : v) / amax) * (H / 2 - 4);
      let s = `<text x="4" y="${mid - 4}" class="bm-n">${name}</text><text x="4" y="${mid + 10}" class="bm-u">${unit}</text>`;
      s += `<line x1="${X(0)}" y1="${mid}" x2="${X(c.len)}" y2="${mid}" class="bm-axis"/>`;
      const pts = c.xs.map((x, i) => `${X(x).toFixed(1)},${Y(arr[i]).toFixed(1)}`);
      s += `<path d="M${X(0)},${mid} L${pts.join(' L')} L${X(c.len)},${mid} Z" class="bm-area ${cls}"/>`;
      // 標註極值（正、負各一）
      const iMax = arr.indexOf(Math.max(...arr)), iMin = arr.indexOf(Math.min(...arr));
      [iMax, iMin].filter((i, k, a) => a.indexOf(i) === k && Math.abs(arr[i]) > amax * 0.05).forEach((i) => {
        const yy = Y(arr[i]), up = yy < mid;
        const xx = Math.min(Math.max(X(c.xs[i]), padL + 30), W - padR - 30);
        s += `<text x="${xx + (up ? 0 : 0)}" y="${up ? Math.max(yy - 3, y0 + 9) : Math.min(yy + 11, y0 + H + 14)}" text-anchor="middle" class="bm-v">${f(arr[i] * scale, unit === 'mm' ? 2 : 2)}</text>`;
      });
      s += `<text x="${W - padR}" y="${y0 + 9}" text-anchor="end" class="bm-max">${maxTxt}</text>`;
      y0 += H + 18;
      return s;
    };
    out += plot(c.V, 1e-3, 'kN', '剪力 V', 'v', `檢核 V<sub>max</sub> = ${f(m.V / 1e3, 2)} kN`.replace(/<\/?sub>/g, ''), false);
    out += plot(c.M, 1e-6, 'kN·m', '彎矩 M', 'm', `檢核 Mmax = ${f(m.M / 1e6, 3)} kN·m`, true);
    out += plot(c.y, 1, 'mm', '變形 δ', 'd', `檢核 δmax = ${f(m.delta, 2)} mm（容許 ${f(m.deltaAllow, 2)}）`, true);
    return `<svg viewBox="0 0 ${W} ${y0 + 2}" class="bmsvg" xmlns="http://www.w3.org/2000/svg"><defs><marker id="bmArr" viewBox="0 0 6 6" refX="3" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L3 6 L6 0 z" fill="#2563eb"/></marker></defs>${out}</svg>`;
  }

  const NOTE = { continuous: '以等跨三跨連續梁繪製', simple: '簡支梁', cantilever: '懸臂梁（左端固定）', beam: '依實際螺桿位置之連續梁（含端部外伸），載重作用於柱面寬' };
  const OK = /^(plywood|secondary|cantilever|primary|priCantilever)$/;
  /** 單一構件之圖（不符合條件回傳空字串） */
  function figure(m) {
    if (!(m && m.sec && m.sec.E && m.sec.I && m.w > 0 && m.L > 0 && OK.test(m.key))) return '';
    return `<figure class="bmfig"><figcaption>剪力、彎矩、變形圖：<b>${m.label}</b>（${NOTE[m.model] || ''}；彎矩畫於受拉側）</figcaption>${svg(m)}</figure>`;
  }
  /** members：design 結果之構件（合板、次墊條、主墊條及端部懸臂） */
  function render(members) {
    const keep = members.filter((m) => m && m.sec && m.sec.E && m.sec.I && m.w > 0 && m.L > 0 && /^(plywood|secondary|cantilever|primary|priCantilever)$/.test(m.key));
    const note = NOTE;
    return keep.map((m) => `<figure class="bmfig"><figcaption><b>${m.label}</b>　${m.sec.name}<br><span class="sub-cell">${m.tribLabel}；${note[m.model] || ''}</span></figcaption>${svg(m)}</figure>`).join('');
  }
  const api = { render, curves, figure };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkDiagrams = api;
})(typeof window !== 'undefined' ? window : globalThis);
