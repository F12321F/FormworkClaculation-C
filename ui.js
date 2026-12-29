/* 介面：輸入條件分頁（按鍵切換）、計算依據視窗 */
(function () {
  'use strict';
  const KEY = 'fw-inTab';
  const init = () => {
    const bar = document.getElementById('inTabs');
    if (!bar) return;
    const sets = [...document.querySelectorAll('#inputs fieldset[data-tab]')];
    const btns = [...bar.querySelectorAll('button[data-tab]')];
    let cur = (() => { try { return localStorage.getItem(KEY + '2') || 'struct'; } catch (e) { return 'struct'; } })();
    const wide = window.matchMedia('(min-width: 1200px)');
    const visible = (t) => (t === 'res' || t === 'chart') ? true : sets.some((f) => f.dataset.tab === t && !f.hidden);
    const apply = () => {
      btns.forEach((b) => { if (b.dataset.tab !== 'all') b.hidden = !visible(b.dataset.tab); });
      if (cur !== 'all' && !visible(cur)) cur = 'struct';
      btns.forEach((b) => b.classList.toggle('on', b.dataset.tab === cur));
      sets.forEach((f) => f.classList.toggle('tab-off', cur !== 'all' && f.dataset.tab !== cur));
      document.getElementById('inputs').classList.toggle('in-all', cur === 'all');
      document.body.classList.toggle('in-res', cur === 'res');
      document.body.classList.toggle('in-chart', cur === 'chart');
    };
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      cur = b.dataset.tab;
      try { localStorage.setItem(KEY + '2', cur); } catch (err) { /* ignore */ }
      apply();
    });
    // 柱／牆切換時，fieldset 的 hidden 會被程式改變：同步分頁按鍵
    wide.addEventListener('change', apply);
    const mo = new MutationObserver(apply);
    sets.forEach((f) => mo.observe(f, { attributes: true, attributeFilter: ['hidden'] }));
    apply();

    // 結果分頁：以 body class 切換（列印／PDF 預覽前暫時移除，輸出內容不變）
    const rbar = document.getElementById('resTabs');
    const RK = 'fw-resTab';
    let rc = (() => { try { return localStorage.getItem(RK) || 'plan'; } catch (e) { return 'plan'; } })();
    const rbtns = [...rbar.querySelectorAll('button[data-rt]')];
    const rapply = () => {
      if (rc === 'lay') rc = 'plan';
      if (rc === 'p') rc = 'plan';
      ['plan', 'elev', 'sect', 'bom', 'chk', 'all'].forEach((k) => document.body.classList.toggle('rt-' + k, rc === k));
      document.body.classList.add('rt-tabs');
      rbtns.forEach((b) => b.classList.toggle('on', b.dataset.rt === rc));
    };
    rbar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-rt]');
      if (!b) return;
      rc = b.dataset.rt;
      try { localStorage.setItem(RK, rc); } catch (err) { /* ignore */ }
      rapply();
    });
    window.addEventListener('beforeprint', () => { document.body.classList.remove('rt-tabs'); setTimeout(() => document.body.classList.add('rt-tabs'), 0); });
    wide.addEventListener('change', rapply);
    rapply();
    // 設計檢核分頁按鍵：同步檢核結果標記（OK／警示／NG）
    const badge = document.getElementById('designBadge'), rb = document.getElementById('rtBadge');
    const sync = () => { const k = (badge.className.match(/\b(ok|warn|ng)\b/) || [])[1]; rb.textContent = k ? { ok: 'OK', warn: '⚠', ng: 'NG' }[k] : ''; rb.className = 'rt-badge ' + badge.className.replace(/\bbadge\b/, ''); };
    new MutationObserver(sync).observe(badge, { childList: true, characterData: true, subtree: true, attributes: true });
    sync();

    // 摘要條（配置圖分頁上方）：Pmax、控制公式、檢核結果、淨澆置高度；點擊開啟左欄「側壓力結果」
    const strip = document.getElementById('sumStrip');
    const tx = (id) => { const e = document.getElementById(id); return e ? e.textContent.trim() : ''; };
    const draw = () => {
      const gv = document.getElementById('governs');
      strip.innerHTML = `<span class="ss-k">P<sub>max</sub></span><span class="ss-p">${tx('pmaxTf')} <small>ton/m²</small></span>`
        + `<span class="ss-k">${tx('pmax')} kPa</span>`
        + (gv && gv.textContent.trim() ? `<span class="${gv.className}">${gv.textContent.trim()}</span>` : '')
        + (badge.textContent.trim() ? `<span class="${badge.className}">模板檢核：${badge.textContent.trim()}</span>` : '')
        + `<span class="ss-k">淨澆置高度 ${tx('hnet')} m・模板高 ${tx('hform')} m</span>`
        + '<span class="ss-more">側壓力結果 ›</span>';
    };
    let tm = 0;
    const later = () => { clearTimeout(tm); tm = setTimeout(draw, 30); };
    ['pmaxTf', 'governs', 'designBadge', 'hnet'].forEach((id) => { const e = document.getElementById(id); if (e) new MutationObserver(later).observe(e, { childList: true, characterData: true, subtree: true, attributes: true }); });
    strip.addEventListener('click', () => { const b = bar.querySelector('button[data-tab=res]'); if (b) b.click(); if (!wide.matches) document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    draw();

    // 出圖圖框：平面／立面／斷面圖每頁套 A4 圖框，右下角標題欄（依公司 A3 圖框之欄位配置等比縮小，205×25 → 145 mm 寬）
    const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const val = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const titleBlock = (f, Wu = 205) => {
      // 單列標題欄（高 13.5，寬拉滿圖框）：Preliminary Design｜繪圖／校核／圖號等｜工程名稱｜客戶｜圖名，五欄等寬
      const H = 13.5, R = H / 3;
      const T = (x, y, t, sz, o = '') => `<text x="${x}" y="${y}" font-size="${sz}" ${o}>${esc(t)}</text>`;
      const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      const W5 = Wu / 5, g0 = W5, k = W5 / 59.8; // 五大欄均分圖框寬：Preliminary Design｜網格｜工程名稱｜客戶｜圖名
      const c = [0, 7, 20.3, 27.3, 40.3, 47.3, 59.8].map((x) => g0 + x * k); // 網格欄界（依欄寬等比例）
      const pN = 2 * W5, pC = 3 * W5, pT = 4 * W5, mid = W5 / 2;
      const lab = (x, row, zh, en) => T(x + .5, row * R + 1.9, zh, 1.35, 'font-weight="700"') + T(x + .5, row * R + 3.6, en, .9, 'fill="#555"');
      const v = (x, row, t, sz = 1.9) => T(x + .8, row * R + 3.2, t, sz, 'font-weight="700"');
      const big = (x0, zh, en, t) => T(x0 + .6, 2.1, zh, 1.4, 'font-weight="700"') + T(x0 + .6, 3.7, en, .95, 'fill="#555"') + T(x0 + 1.2, 10, t, 2.6, 'font-weight="700"');
      return `<svg class="tb" viewBox="0 0 ${Wu.toFixed(1)} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif"><g stroke="#000" stroke-width=".25" fill="none">`
        + `<rect x="0" y="0" width="${Wu.toFixed(1)}" height="${H}"/>`
        + [c[0], c[1], c[4], c[5], c[6], pC, pT].map((x) => L(x, 0, x, H)).join('')
        + L(c[2], 0, c[2], R) + L(c[3], 0, c[3], R)
        + L(c[0], R, c[6], R) + L(c[0], 2 * R, c[6], 2 * R) + L(mid - 18.5, 11.2, mid + 18.5, 11.2)
        + '</g><g fill="#000">'
        + T(1, 2.2, 'Approved by', 1.5, 'fill="#555"') + T(mid, 7.6, 'Preliminary Design', 3.8, 'font-weight="700" text-anchor="middle"') + T(mid, 10.8, 'NOT FOR CONSTRUCTION', 2.1, 'font-weight="700" text-anchor="middle"')
        + lab(c[0], 0, '繪 圖', 'Drawn') + v(c[1], 0, f.drawn) + lab(c[2], 0, '日 期', 'Date') + v(c[3], 0, f.date, 1.7) + lab(c[4], 0, '比 例', 'Scale') + v(c[5], 0, f.scale)
        + lab(c[0], 1, '校 核', 'Checked') + v(c[1], 1, f.checked) + lab(c[4], 1, '單 位', 'Unit') + v(c[5], 1, f.unit)
        + lab(c[0], 2, '圖 號', 'Drawing No.') + v(c[1], 2, f.no, 1.6) + lab(c[4], 2, '版 次', 'Rev.') + v(c[5], 2, f.rev)
        + big(pN, '工程名稱', 'Project Name', f.project) + big(pC, '客 戶', 'Client', f.client) + big(pT, '圖 名', 'Title', f.title)
        + '</g></svg>';
    };
    const frames = () => {
      const isWall = document.body.classList.contains('is-wall');
      const kind = isWall ? '牆模' : '柱模';
      const m = (document.getElementById('printDate').textContent.match(/報告編號：(\S+)/) || [])[1] || '';
      const d = new Date(), date = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
      const item = val('projItem');
      [['planBox', '平面配置圖', '01'], ['elevBox', '立面配置圖', '02'], ['sectBox', '斷面配置圖', '03']].forEach(([id, nm, k]) => {
        const box = document.getElementById(id); if (!box) return;
        let fr = box.querySelector('.tframe');
        if (!fr) { fr = document.createElement('div'); fr.className = 'tframe print-only'; box.appendChild(fr); }
        const Wu = (box.classList.contains('land') ? 276 : 189) / (145 / 205); // 標題欄拉滿圖框內寬（字高比例不變）
        fr.innerHTML = titleBlock({ project: val('projName'), client: val('projClient'), title: `${item ? item + ' ' : ''}${kind}${nm}`,
          drawn: '', checked: '', date, scale: 'N/A', unit: 'mm', no: m ? `${m}-${k}` : '', rev: '' }, Wu);
      });
    };
    window.addEventListener('beforeprint', frames);

    // 計算依據視窗
    const fm = document.getElementById('formula');
    const open = (v) => { fm.classList.toggle('open', v); document.body.classList.toggle('fm-open', v); };
    document.getElementById('btnFormula').addEventListener('click', () => open(true));
    document.getElementById('fmClose').addEventListener('click', () => open(false));
    fm.addEventListener('click', (e) => { if (e.target === fm) open(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
