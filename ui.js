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
