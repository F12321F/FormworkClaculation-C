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
    const visible = (t) => sets.some((f) => f.dataset.tab === t && !f.hidden);
    const apply = () => {
      btns.forEach((b) => { if (b.dataset.tab !== 'all') b.hidden = !visible(b.dataset.tab); });
      if (cur !== 'all' && !visible(cur)) cur = 'struct';
      btns.forEach((b) => b.classList.toggle('on', b.dataset.tab === cur));
      sets.forEach((f) => f.classList.toggle('tab-off', cur !== 'all' && f.dataset.tab !== cur));
      document.getElementById('inputs').classList.toggle('in-all', cur === 'all');
    };
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      cur = b.dataset.tab;
      try { localStorage.setItem(KEY + '2', cur); } catch (err) { /* ignore */ }
      apply();
    });
    // 柱／牆切換時，fieldset 的 hidden 會被程式改變：同步分頁按鍵
    const mo = new MutationObserver(apply);
    sets.forEach((f) => mo.observe(f, { attributes: true, attributeFilter: ['hidden'] }));
    apply();

    // 結果分頁：以 body class 切換（列印／PDF 預覽前暫時移除，輸出內容不變）
    const rbar = document.getElementById('resTabs');
    const RK = 'fw-resTab';
    let rc = (() => { try { return localStorage.getItem(RK) || 'p'; } catch (e) { return 'p'; } })();
    const rbtns = [...rbar.querySelectorAll('button[data-rt]')];
    const wide = window.matchMedia('(min-width: 1200px)');
    const rapply = () => {
      if (wide.matches && rc === 'p') rc = 'lay';
      ['p', 'lay', 'bom', 'chk', 'all'].forEach((k) => document.body.classList.toggle('rt-' + k, rc === k));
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
