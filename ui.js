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
    const visible = (t) => (t === 'res' || t === 'chart') ? wide.matches : sets.some((f) => f.dataset.tab === t && !f.hidden);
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
    let rc = (() => { try { return localStorage.getItem(RK) || 'p'; } catch (e) { return 'p'; } })();
    const rbtns = [...rbar.querySelectorAll('button[data-rt]')];
    const rapply = () => {
      if (rc === 'lay') rc = 'plan';
      if (wide.matches && rc === 'p') rc = 'plan';
      ['p', 'plan', 'elev', 'sect', 'bom', 'chk', 'all'].forEach((k) => document.body.classList.toggle('rt-' + k, rc === k));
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

    // 摘要條（寬螢幕右側上方）：Pmax、控制公式、檢核結果、淨澆置高度；點擊開啟左欄「側壓力結果」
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
    strip.addEventListener('click', () => { const b = bar.querySelector('button[data-tab=res]'); if (b) b.click(); });
    draw();

    // 出圖圖框：平面／立面／斷面圖每頁套 A4 圖框，右下角標題欄（依公司 A3 圖框之欄位配置等比縮小，205×25 → 145 mm 寬）
    const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const val = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const titleBlock = (f) => {
      const T = (x, y, t, sz, o = '') => `<text x="${x}" y="${y}" font-size="${sz}" ${o}>${esc(t)}</text>`;
      const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      // 座標：x 0～205、y 0（上）～25（下），對應原圖框 x 210～415、y 30～5
      const Y = (v) => +(30 - v).toFixed(2), X = (v) => +(v - 210).toFixed(2);
      const lab = (x, y, zh, en) => T(X(x) + .6, Y(y) + 1.9, zh, 1.4, 'font-weight="700"') + T(X(x) + .6, Y(y) + 3.4, en, .95, 'fill="#555"');
      const v = (x, y, t, sz = 2) => T(X(x), Y(y), t, sz, 'font-weight="700"');
      return `<svg class="tb" viewBox="0 0 205 25" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif"><g stroke="#000" stroke-width=".25" fill="none">`
        + '<rect x="0" y="0" width="205" height="25"/>'
        + L(0, Y(18.5), 205, Y(18.5)) + L(X(325), 0, X(325), 25) + L(X(355), Y(18.5), X(355), 25)
        + L(X(265.2), Y(18.5), X(265.2), 25) + L(X(272.2), Y(18.5), X(272.2), 25) + L(X(305.5), Y(18.5), X(305.5), 25) + L(X(312.5), Y(18.5), X(312.5), 25)
        + L(X(285.5), Y(18.5), X(285.5), Y(14)) + L(X(292.5), Y(18.5), X(292.5), Y(14))
        + L(X(265.2), Y(14), X(325), Y(14)) + L(X(265.2), Y(9.5), X(325), Y(9.5)) + L(X(224.5), Y(6.9), X(263.4), Y(6.9))
        + '</g><g fill="#000">'
        + (f.company ? T(3, 7.5, f.company, 3.2, 'font-weight="700"') : '')
        + T(X(214.3), Y(12.5), 'Preliminary Design', 4, 'font-weight="700"') + T(X(210.4), Y(14.4) - 3.2, 'Approved by', 1.6, 'fill="#555"')
        + T(X(217.9), Y(7.2), 'NOT FOR CONSTRUCTION', 2.2, 'font-weight="700"')
        + lab(325, 30, '工程名稱', 'Project Name') + v(331.7, 21.9, f.project, 3)
        + lab(265.2, 18.5, '繪 圖', 'Drawn') + v(273.7, 15.3, f.drawn)
        + lab(285.5, 18.5, '日 期', 'Date') + v(292.9, 15.1, f.date, 1.8)
        + lab(305.5, 18.5, '比 例', 'Scale') + v(314.7, 15.4, f.scale)
        + lab(265.2, 14, '校 核', 'Checked') + v(273.5, 11, f.checked)
        + lab(305.5, 14, '單 位', 'Unit') + v(314.6, 10.8, f.unit)
        + lab(265.2, 9.5, '圖 號', 'Drawing No.') + v(273.2, 6.4, f.no, 1.7)
        + lab(305.5, 9.5, '版 次', 'Rev.') + v(314.4, 6.4, f.rev)
        + lab(325, 18.5, '客 戶', 'Client') + v(327.8, 8.6, f.client, 3)
        + lab(355, 18.5, '圖 名', 'Title') + v(358.2, 8.9, f.title, 3)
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
        fr.innerHTML = titleBlock({ company: val('projCompany'), project: val('projName'), client: val('projClient'), title: `${item ? item + ' ' : ''}${kind}${nm}`,
          drawn: '', checked: '', date, scale: 'N/A', unit: 'mm', no: m ? `${m}-${k}` : '', rev: '' });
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
