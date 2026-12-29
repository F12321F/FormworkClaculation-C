/* 介面：輸入條件分頁（按鍵切換）、計算依據視窗 */
(function () {
  'use strict';
  const KEY = 'fw-inTab';
  const init = () => {
    const bar = document.getElementById('inTabs');
    if (!bar) return;
    const sets = [...document.querySelectorAll('#inputs fieldset[data-tab]')];
    const btns = [...bar.querySelectorAll('button[data-tab]')];
    let cur = (() => { try { return localStorage.getItem(KEY) || 't1'; } catch (e) { return 't1'; } })();
    const visible = (t) => sets.some((f) => f.dataset.tab === t && !f.hidden);
    const apply = () => {
      btns.forEach((b) => { if (b.dataset.tab !== 'all') b.hidden = !visible(b.dataset.tab); });
      if (cur !== 'all' && !visible(cur)) cur = 't1';
      btns.forEach((b) => b.classList.toggle('on', b.dataset.tab === cur));
      sets.forEach((f) => f.classList.toggle('tab-off', cur !== 'all' && f.dataset.tab !== cur));
    };
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      cur = b.dataset.tab;
      try { localStorage.setItem(KEY, cur); } catch (err) { /* ignore */ }
      apply();
    });
    // 柱／牆切換時，fieldset 的 hidden 會被程式改變：同步分頁按鍵
    const mo = new MutationObserver(apply);
    sets.forEach((f) => mo.observe(f, { attributes: true, attributeFilter: ['hidden'] }));
    apply();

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
