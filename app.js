(function () {
  'use strict';
  const C = window.FormworkCalc;
  const M = window.FormworkMaterials;
  const D = window.FormworkDesign;
  const LY = window.FormworkLayout;
  const DR = window.FormworkDraw;
  const WM = window.FormworkWatermark;
  WM.overlay();
  /**
   * 報告編號：SC-日期-雜湊（由全部輸入值與日期計算）。同仁可用相同輸入重算比對，
   * 確認客戶手上的圖面數字未被改動。
   */
  /** 穿柱／穿牆螺桿做法說明（依「穿柱／穿牆螺桿做法」選項） */
  const sleeveTx = () => ({ pvc: 'PVC 套管 by site，拆模後螺桿抽出回收', none: '不用套管，螺桿埋入不回收（拆模後切除外露段並防鏽）', coupler: '埋入段＋兩端內牙接頭接可回收外段' })[(document.getElementById('tieSleeve') || {}).value || 'pvc'];
  const crossTx = () => ((document.getElementById('tieSleeve') || {}).value === 'pvc'
    ? '於蜂巢鋼中央縫（50 mm）內上下錯開（X 向偏下、Y 向偏上），PVC 套管外徑須能錯開'
    : '於蜂巢鋼中央縫（50 mm）內上下錯開（X 向偏下、Y 向偏上），螺桿中心可錯開約 33 mm');
  const reportId = () => {
    const d = new Date();
    const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const vals = [...document.querySelectorAll('#inputs input, #inputs select')]
      .map((el) => `${el.id || el.name}=${el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value}`).join('|');
    let h = 0x811c9dc5;
    for (const ch of vals + ds) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    return `SC-${ds}-${h.toString(36).toUpperCase().padStart(7, '0')}`;
  };
  const wmText = () => {
    const n = (document.getElementById('projName') || {}).value || '';
    return `${n ? n + ' · ' : ''}${reportId()}`; // 浮水印文字不含公司名稱（另加註非正式圖面字樣）
  };
  const Z = window.FormworkZoom;

  const $ = (id) => document.getElementById(id);
  const num = (id) => parseFloat($(id).value);
  const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
  const floor10 = (v) => Math.floor(v / 10) * 10;
  const KPA_TO_TF = 1 / 9.80665;

  const GOVERNS = {
    formula: 'ACI 347 公式控制', minimum: '下限 30·Cw 控制', hydrostatic: '液壓控制',
    'hydrostatic-forced': '全液壓（使用者指定）', 'hydrostatic-rate': '液壓（牆 R > 4.5 m/h）',
  };

  // 使用率狀態
  const statusOf = (ratio, warn) => (ratio > 1 ? 'ng' : ratio > warn ? 'warn' : 'ok');
  const RANK = { ok: 0, warn: 1, ng: 2 };
  const worst = (list) => list.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');
  const TAG = { ok: '<span class="st ok">OK</span>', warn: '<span class="st warn">⚠ 警示</span>', ng: '<span class="st ng">NG</span>' };
  const OVERALL = { ok: '全部 OK', warn: '⚠ 有項目接近上限', ng: '有項目 NG' };
  const deflTxt = (m) => [m.defl.abs > 0 ? `≤ ${m.defl.abs} mm` : '', m.defl.ratio > 0 ? (m.defl.cant ? `2a/${m.defl.base}` : `L/${m.defl.ratio}`) : ''].filter(Boolean).join('、');

  // ------------------------------------------------------------ 初始化
  const fill = (sel, items) => {
    sel.innerHTML = '';
    items.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); });
  };
  fill($('chemistry'), Object.entries(C.CHEMISTRY).map(([k, v]) => [k, `${v.label}（Cc = ${v.cc}）`]));
  fill($('plySize'), M.PLYWOOD_SIZES.map((s) => [s.key, s.label]));
  fill($('plyThk'), M.PLYWOOD_THICKNESS.map((t) => [t, `${t} mm${t === 18 ? '（六分）' : t === 15 ? '（五分）' : ''}`]));
  fill($('secType'), M.SECONDARY_OPTIONS.map((o) => [o.key, o.label]));
  fill($('priType'), M.PRIMARY_OPTIONS.map((o) => [o.key, o.label]));
  fill($('tieType'), [...M.TIE_RODS.map((t) => [t.key, `${t.label}　${t.safeKgf.toLocaleString()} kgf`]), ['custom', '自訂容許拉力']]);
  $('tieType').value = 'TR17';
  $('secType').value = 'TopBeam';
  $('priType').value = 'BaseBeam';

  // label 內文字包成 span，避免 flex 斷開
  document.querySelectorAll('label').forEach((lb) => {
    if (lb.classList.contains('inline') || lb.closest('.segmented')) return;
    const span = document.createElement('span');
    [...lb.childNodes].forEach((n) => { if (!(n.nodeType === 1 && /^(INPUT|SELECT)$/.test(n.tagName))) span.appendChild(n); });
    lb.insertBefore(span, lb.firstChild);
  });

  function syncTube() {
    const opt = M.SECONDARY_OPTIONS.find((o) => o.key === $('secType').value);
    $('secThkRow').hidden = !opt.tube;
    if (opt.tube) {
      const prev = parseFloat($('secThk').value);
      const list = M.TUBE_THICKNESS[opt.tube];
      fill($('secThk'), list.map((t) => [t, `${t.toFixed(1)} mm`]));
      $('secThk').value = list.includes(prev) ? prev : (opt.tube === 50 ? 2.3 : 3.2);
    }
  }
  syncTube();
  $('secType').addEventListener('change', syncTube);

  const elementType = () => document.querySelector('input[name=element]:checked').value;
  const dims = { column: { width: '1.3', depth: '1.3', orient: 'vertical' }, wall: { width: '10.0', depth: '0.3', orient: 'horizontal' } }; // 合板預設：柱直放、牆橫放
  let lastElement = elementType();
  document.querySelectorAll('input[name=element]').forEach((el) => el.addEventListener('change', () => {
    dims[lastElement] = { width: $('width').value, depth: $('depth').value, orient: $('plyOrient').value };
    lastElement = elementType();
    $('width').value = dims[lastElement].width;
    $('depth').value = dims[lastElement].depth;
    $('plyOrient').value = dims[lastElement].orient;
  }));

  // 縮放
  const zChart = Z.attachZoom($('chart'), $('chartTools'));
  const zElev = Z.attachZoom($('elev'), $('elevTools'));
  const zPlan = Z.attachZoom($('plan'), $('planTools'));
  const zSect = Z.attachZoom($('sect'), $('sectTools'));

  // PDF
  // PDF 預覽：複製目前頁面（套用列印樣式）至可縮放視窗，確認後再列印輸出
  const printCss = () => {
    const out = [];
    const walk = (rules, inPrint) => Array.from(rules).forEach((r) => {
      if (r.type === CSSRule.MEDIA_RULE) walk(r.cssRules, inPrint || /print/.test(r.media.mediaText));
      else if (inPrint && r.type !== CSSRule.PAGE_RULE) out.push(r.cssText);
    });
    Array.from(document.styleSheets).forEach((sh) => { try { walk(sh.cssRules, false); } catch (e) { /* 無法讀取之樣式表略過 */ } });
    return out.join('\n');
  };
  let pvZoom = 1;
  const pvDoc = () => $('pvFrame').contentDocument;
  const pvSet = (z) => {
    pvZoom = Math.min(4, Math.max(0.25, z));
    const d = pvDoc(); if (d && d.body) d.body.style.zoom = pvZoom;
    $('pvPct').textContent = `${Math.round(pvZoom * 100)}%`;
  };
  const pvFit = () => { const d = pvDoc(); if (!d || !d.body) return; d.body.style.zoom = 1; const w = d.body.offsetWidth + 24; pvSet(Math.min(1.5, $('pvFrame').clientWidth / w)); };
  let printVb = null;
  function openPreview() {
    if (dirty) update(true);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // 觸發 change，先完成延遲中的重算
    window.dispatchEvent(new Event('beforeprint'));
    const clone = document.documentElement.cloneNode(true);
    [zElev, zSect].forEach((z) => z.reset()); // 畫面上恢復原視框
    clone.querySelectorAll('script, #pvModal').forEach((e) => e.remove());
    const head = clone.querySelector('head');
    const base = document.createElement('base'); base.href = location.href; head.prepend(base);
    const st = document.createElement('style');
    st.textContent = `${printCss()}
      html { background: #9ca3af; }
      body { width: 190mm; margin: 4mm auto 12mm; padding: 10mm; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.35); box-sizing: content-box; position: relative; }
      .wm-page { position: absolute; }
      #planBox, #elevBox, #sectBox { position: relative; margin-top: 9mm; }
      #planBox::before, #elevBox::before, #sectBox::before { position: absolute; top: -7mm; left: 0; right: 0; border-top: 2px dashed #888; text-align: center; font-size: 9pt; color: #666; padding-top: 1mm; }
      #planBox::before { content: '— 第 2 頁（平面圖）—'; } #elevBox::before { content: '— 第 3 頁（立面圖）—'; } #sectBox::before { content: '— 第 4 頁（斷面圖）—'; }
      #planBox.land::before { content: '— 第 2 頁（平面圖，A4 橫向，預覽縮小顯示）—'; } #elevBox.land::before { content: '— 第 3 頁（立面圖，A4 橫向，預覽縮小顯示）—'; } #sectBox.land::before { content: '— 第 4 頁（斷面圖，A4 橫向，預覽縮小顯示）—'; }
      #planBox.land, #elevBox.land, #sectBox.land { width: auto; }
      #design { position: relative; margin-top: 14mm; }
      #design::before { content: '— 第 5 頁起（設計檢核，另起新頁）—'; position: absolute; top: -10mm; left: 0; right: 0; border-top: 2px dashed #888; text-align: center; font-size: 9pt; color: #666; padding-top: 1mm; }
      #planBox.land .zoombox.tall, #elevBox.land .zoombox.tall, #sectBox.land .zoombox.tall { height: 118mm; }`;
    head.appendChild(st);
    const f = $('pvFrame');
    f.onload = () => {
      pvFit();
      // 雙指縮放
      const d = pvDoc(); let d0 = 0, z0 = 1;
      const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      d.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = pvZoom; } }, { passive: true });
      d.addEventListener('touchmove', (e) => { if (e.touches.length === 2 && d0) { e.preventDefault(); pvSet(z0 * dist(e.touches) / d0); } }, { passive: false });
      d.addEventListener('touchend', () => { d0 = 0; });
    };
    f.srcdoc = `<!DOCTYPE html>${clone.outerHTML}`;
    $('pvModal').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  const closePreview = () => { $('pvModal').hidden = true; document.body.style.overflow = ''; };
  $('btnPdf').addEventListener('click', openPreview);
  $('pvIn').addEventListener('click', () => pvSet(pvZoom * 1.25));
  $('pvOut').addEventListener('click', () => pvSet(pvZoom / 1.25));
  $('pvFit').addEventListener('click', pvFit);
  $('pvClose').addEventListener('click', closePreview);
  $('pvPrint').addEventListener('click', () => { closePreview(); setTimeout(() => window.print(), 50); });
  window.addEventListener('beforeprint', () => {
    $('printDate').textContent = `列印日期：${new Date().toLocaleDateString('zh-TW')}　報告編號：${reportId()}`;
    const info = [['工程', 'projName'], ['客戶', 'projClient'], ['構件', 'projItem'], ['', 'projCompany']]
      .map(([k, id]) => ($(id).value.trim() ? (k ? `${k}：${$(id).value.trim()}` : $(id).value.trim()) : '')).filter(Boolean);
    $('printInfo').textContent = info.join('　');
    [zChart, zElev, zPlan, zSect].forEach((z) => z.reset());
    if (printVb) Object.entries(printVb).forEach(([id, v]) => $(id).setAttribute('viewBox', v));
  });
  window.addEventListener('afterprint', () => [zElev, zSect].forEach((z) => z.reset()));

  // ------------------------------------------------------------ 主流程
  function clearAll(msg) {
    const e = $('errors'); e.hidden = false; e.innerHTML = msg;
    ['pmax', 'pmaxTf', 'governs', 'formulaUsed'].forEach((id) => { $(id).textContent = id.startsWith('pmax') ? '—' : ''; });
    ['summary', 'detail', 'notes', 'chart', 'elev', 'plan', 'sect', 'bom', 'layoutNotes', 'designRows', 'designNotes', 'sectionRows'].forEach((id) => { $(id).innerHTML = ''; });
    $('designBadge').textContent = ''; $('designBadge').className = 'badge';
  }

  // 計算模式：自動計算（改輸入即重算）或手動（按「輸入確定」才計算、產生圖面）
  let dirty = false;
  const autoCalc = () => $('autoCalc').checked;
  const setDirty = (v) => { dirty = v; document.body.classList.toggle('calc-dirty', v); $('calcState').textContent = v ? '輸入已變更，按「輸入確定」重新計算' : ''; };
  function update(full = true) {
    const element = elementType();
    const isWall = element === 'wall';
    document.body.classList.toggle('is-wall', isWall); // 列印版面依柱／牆調整
    $('widthLabel').textContent = isWall ? '牆長 L (m)' : '柱寬 B (m)';
    $('depthLabel').textContent = isWall ? '牆厚 t (m)' : '柱深 D (m)';
    $('tieModeRow').hidden = isWall;
    // L 型柱模只支援蜂巢鋼（斜拉桿座插蜂巢鋼中央縫、插銷鎖出廠小孔）：選 L 型時主墊條固定為蜂巢鋼，其他選項停用
    const lType = !isWall && $('tieMode').value === 'corner';
    [...$('priType').options].forEach((op) => { op.disabled = lType && op.value !== 'BaseBeam'; });
    if (lType && $('priType').value !== 'BaseBeam') $('priType').value = 'BaseBeam';
    $('braceLegend').textContent = isWall ? '牆模斜撐' : '柱角斜撐';
    $('planHead').textContent = isWall ? '平面圖（剖於螺桿高度）' : '平面圖（主墊條處）';
    $('botLabel').textContent = isWall ? '最下一支螺桿距模板底 (mm)' : '最下一支水平蜂巢鋼距模板底 (mm)';
    $('botFigTxt').textContent = isWall ? '最下一支螺桿' : '最下一支水平蜂巢鋼';
    $('s3Label').textContent = isWall ? '螺桿最大上下間距（沿直立蜂巢鋼，底部）' : '繫桿最大水平間距';
    $('unitSet').hidden = !isWall; $('s1gradeRow').hidden = !isWall; $('s1capRow').hidden = !isWall || !$('s1grade').checked; $('s2Rows').hidden = isWall; $('s2capRow').hidden = isWall;
    $('braceFaceRow').hidden = isWall; $('bracePerRow').hidden = isWall; const one = isWall && $('wallType').value === '1';
    $('tieLenRow').hidden = !one; $('wallTypeHint').hidden = !one;
    $('braceSideRow').hidden = !isWall || one; $('braceSpRow').hidden = !isWall; $('platSideRow').hidden = !isWall || one; $('platSet').hidden = !isWall;
    $('s3Row').hidden = !(isWall || $('tieMode').value !== 'outside');
    $('cornerPlanRow').hidden = isWall || $('tieMode').value !== 'corner';
    $('sleeveRow').hidden = one || (!isWall && $('tieMode').value === 'outside');
    $('sleeveHint').hidden = $('sleeveRow').hidden;
    $('sleeveHint').textContent = { pvc: '螺桿穿 PVC 套管，拆模後抽出重複使用；貫穿孔以無收縮水泥砂漿填補，兩端錐形止水塞。',
      none: '螺桿直接埋入混凝土（一次性耗材）；拆模後切除外露段、磨平並做防鏽處理，無貫穿孔。',
      coupler: '混凝土內埋入段（一次性）＋兩端內牙接頭接可回收外段螺桿，兩端蓮霧頭成凹孔；拆模只拆外段並取出蓮霧頭，柱／牆面留小凹孔補平。' }[$('tieSleeve').value];
    const mode = document.querySelector('input[name=rateMode]:checked').value;
    $('rateDirect').hidden = mode !== 'direct';
    $('rateTime').hidden = mode !== 'time';
    $('s1').disabled = $('s1auto').checked;
    // 欄位顏色：選單選「自動／預設」時標示為自動值
    document.querySelectorAll('#inputs select').forEach((el) => { const o = el.options[el.selectedIndex]; el.classList.toggle('is-auto', !!o && (el.value === 'auto' || /自動|預設/.test(o.textContent))); });
    $('s2').disabled = $('s2auto').checked;
    $('s2round').disabled = !$('s2auto').checked;

    const B = num('width'), Dd = num('depth');
    const Htot = num('htotal'), pre = num('prepour') || 0;
    const free = Math.max(0, num('freeboard') || 0);
    const lap = Math.min(pre, Math.max(0, num('prelap') || 0)); // 模板往下搭接預澆置段（不超過預澆置高度）
    const h = Htot - pre - free;
    $('hnet').textContent = fmt(h, 2);
    $('hform').textContent = fmt(h + free + lap, 2);
    if (!full && !autoCalc()) { setDirty(true); return; }
    setDirty(false);
    const errs = [];
    if (!(B > 0) || !(Dd > 0)) errs.push('結構尺寸須大於 0');
    if (!(h > 0)) errs.push('淨澆置高度須大於 0（全高度須大於預澆置高度＋模板頂高出）');
    if ((num('prelap') || 0) > pre + 1e-9) errs.push('模板下搭不可大於預澆置高度');
    if (errs.length) return clearAll(errs.map((e) => `• ${e}`).join('<br>'));

    const rate = mode === 'direct' ? num('rate') : C.rateFromTime(h, num('minutes'));
    const factor = num('factor') > 0 ? num('factor') : 1;
    const r = C.lateralPressure({
      element, height: h, rate, temp: num('temp'), density: num('density'),
      chemistry: $('chemistry').value, forceHydrostatic: $('hydro').checked,
    });
    if (!r.ok) return clearAll(r.errors.map((e) => `• ${e}`).join('<br>'));
    $('errors').hidden = true;

    renderPressure(r, { rate, factor, B, D: Dd, h, isWall });
    renderDesign(r, { factor, B, D: Dd, h, Htot, pre, free, lap, isWall, element });
  }

  // ------------------------------------------------------------ 側壓力
  function renderPressure(r, c) {
    const pd = r.pmax * c.factor;
    $('pmax').textContent = fmt(pd);
    $('pmaxTf').textContent = fmt(pd * KPA_TO_TF);
    $('governs').textContent = GOVERNS[r.governs];
    $('formulaUsed').textContent = `採用公式：${r.formulaLabel}`;
    document.querySelectorAll('.ftable tr[data-f]').forEach((tr) => tr.classList.toggle('active', tr.dataset.f === r.formulaKey));

    const notes = [...r.notes];
    if (!c.isWall && Math.max(c.B, c.D) > 2) notes.push('柱平面尺寸大於 2 m，依 ACI 347 應視為牆，請切換為「牆模」。');
    if (c.isWall && Math.max(c.B, c.D) <= 2) notes.push('牆之平面尺寸皆不大於 2 m，依 ACI 347 應視為柱，請切換為「柱模」。');
    if (c.factor !== 1) notes.push(`設計值已乘以載重係數 ${c.factor}。`);
    const rows = [
      ['淨澆置高度 h', `${fmt(c.h)} m`], ['澆置速率 R', `${fmt(c.rate)} m/h`],
      ['Cw / Cc', `${fmt(r.Cw, 3)} / ${fmt(r.Cc, 1)}`], ['單位重 γ', `${fmt(r.gamma)} kN/m³`],
      ['ACI 公式值', r.formula === null ? '—（採液壓）' : `${fmt(r.formula)} kPa`],
      ['下限 30·Cw', `${fmt(r.minP)} kPa`], ['液壓 γ·h', `${fmt(r.hydro)} kPa`],
      ['液壓區深度 hc', `${fmt(r.hc)} m`], ['單位寬度合力 F', `${fmt(r.force * c.factor)} kN/m`],
      ['合力作用點（距底）', `${fmt(r.yBar)} m`],
    ];
    $('detail').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
    $('notes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');

    const ch = DR.pressureChart(r, c.h, c.factor);
    $('chart').innerHTML = WM.wrap(ch.svg, ch.vb);
    zChart.setBase(...ch.vb);
  }

  // ------------------------------------------------------------ 配置與檢核
  function renderDesign(r, c) {
    const q = (r.pmax * c.factor) / 1000; // N/mm²
    const coef = D.SUPPORT[$('support').value];
    const corner = !c.isWall && $('tieMode').value === 'corner';
    let inside = !c.isWall && $('tieMode').value === 'inside';
    let coefPri = c.isWall ? coef : D.SUPPORT.simple;
    const deflPly = { ratio: num('plyDeflRatio') || 0, abs: num('plyDeflAbs') || 0 };
    const deflSteel = { ratio: num('stDeflRatio') || 0, abs: num('stDeflAbs') || 0 };
    const target = Math.min(1, Math.max(0.5, (num('warnPct') || 90) / 100)); // 自動間距目標使用率 = 警示門檻
    document.querySelectorAll('.warnPctTxt').forEach((e) => { e.textContent = Math.round(target * 100); });
    const steel = { Fy: num('steelFy'), E: num('steelE') };
    const tieBase = M.TIE_RODS.find((x) => x.key === $('tieType').value);
    const tieOpt = tieBase ? M.tieWith(tieBase, $('nutType').value) : null;
    $('tieCapRow').hidden = !!tieOpt;
    const tieCap = tieOpt ? tieOpt.safeKN : num('tieCap');
    $('tieInfo').innerHTML = tieOpt
      ? `安全荷重 ${tieOpt.safeKgf.toLocaleString()} kgf = ${fmt(tieOpt.safeKN, 1)} kN（螺桿 ${tieOpt.rod.toLocaleString()} kgf${tieOpt.test ? `，依試驗報告：破壞荷重 ${tieOpt.test.breaking.toLocaleString()} kgf ÷ 安全係數 ${tieOpt.test.sf}` : ''}${tieOpt.plate ? `；盤帽 ${tieOpt.plate.code} ${tieOpt.thread} Ø${tieOpt.dia} ${tieOpt.plate.safe.toLocaleString()} kgf，取小值${tieOpt.byNut ? '，受盤帽控制' : ''}` : `；${tieOpt.nutAlt || '無對應盤帽'}`}）。${tieOpt.swapped ? `⚠ ${$('nutType').value} 無 ${tieOpt.thread} Ø${tieOpt.dia} 規格，改用 ${tieOpt.plate.code}。` : ''}盤帽與螺桿須同為珠牙或同為鋼筋牙。`
      : '';
    // 柱外對拉：每支螺桿負擔柱箍一端反力（½·w·L）；L 型角隅斜拉：相鄰兩面反力合成 √2·½·w·L
    let tieShare = c.isWall || inside ? 1 : corner ? Math.SQRT1_2 : 0.5;

    // 合板
    const t = parseFloat($('plyThk').value);
    const orient = $('plyOrient').value;
    // 跨距方向：柱（次墊條直立）合板水平跨；牆（上頂樑橫放）合板垂直跨。跨距與面板長邊（纖維）垂直時為弱向
    const dir = (orient === 'vertical') !== c.isWall ? '90' : '0';
    const plyBasis = $('plyBasis').value, PD = M.PLYWOOD_DEFAULT;
    $('plyCustomRow').hidden = plyBasis !== 'custom';
    $('plyGradeRow').hidden = $('plyTermRow').hidden = plyBasis !== 'code';
    const allow = plyBasis === 'code' ? M.plywoodAllowable(t, $('plyGrade').value, dir, $('plyTerm').value)
      : plyBasis === 'custom' ? M.plywoodAllowableKgf(num('plyFb') || PD.Fb, num('plyFv') || PD.Fv, num('plyE') || PD.E)
        : M.plywoodAllowableKgf(PD.Fb, PD.Fv, PD.E);
    const plywood = M.plywoodSection(t, allow);
    const plyBasisTx = plyBasis === 'code' ? `木構造規範 ${$('plyTerm').value === 'long' ? '長期' : '短期'}` : plyBasis === 'custom' ? '自訂' : '預設';
    $('plyAllow').innerHTML = `跨距與面板纖維${dir === '90' ? '垂直（弱向）' : '平行（強向）'}；
      ${plyBasisTx} F<sub>b</sub> = ${allow.FbKgf} kgf/cm² = ${fmt(allow.Fb)} MPa，
      F<sub>v</sub> = ${allow.FvKgf} kgf/cm² = ${fmt(allow.Fv, 3)} MPa，E = ${fmt(allow.EKgf / 1000, 0)}×10³ kgf/cm² = ${fmt(allow.E, 0)} MPa；剪應力 1.5V/A`;

    const secOpt = M.SECONDARY_OPTIONS.find((o) => o.key === $('secType').value);
    const priOpt = M.PRIMARY_OPTIONS.find((o) => o.key === $('priType').value);
    const secondary = M.steelSection(secOpt, { steel, thickness: parseFloat($('secThk').value) });
    let primary = M.steelSection(priOpt, { steel });
    const size = M.PLYWOOD_SIZES.find((s) => s.key === $('plySize').value);

    // 次墊條最大間距
    let s1max = $('s1auto').checked ? floor10(D.maxSpan(plywood, (q * plywood.b) / target, coef, deflPly)) : num('s1');
    s1max = Math.max(50, s1max || 0);
    if ($('s1auto').checked) $('s1').value = s1max;

    // 實際側壓分佈 p(z)（kPa，z 距模板底 mm）：自頂部依液壓增加至 Pmax
    // 模板高 = 淨澆置高度 + 頂高出 + 下搭；z 自模板底起算，混凝土頂在 z = 下搭 + h
    const Hmm = Math.round((c.h + c.free + c.lap) * 1000);
    const zTop = Math.round((c.lap + c.h) * 1000);
    const pDist = $('pDist').checked;
    const pz = (z) => (pDist ? Math.min(r.gamma * Math.max(0, zTop - z) / 1000, r.pmax) : r.pmax) * c.factor;
    const s2cap = num('s2cap') || 2000;
    const aCant = (pk, s1) => D.maxSpan(secondary, (pk / 1000 * s1) / target, D.SUPPORT.cantilever, D.cantDefl(deflSteel));

    const base = {
      element: c.element, B: c.B * 1000, D: c.D * 1000, H: Hmm,
      sheet: size, orient, tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width,
      s1max, s3max: num('s3') || 1200, botMin: num('botMin') || 0, botMax: num('botMax') || Infinity,
      secLengths: secondary.lengths || null, priLengths: primary.lengths || null, tieMode: inside ? 'inside' : 'outside', corner,
      stiffeners: primary.lengths ? M.BASEBEAM_STIFFENERS : null, stiffT: M.BASEBEAM_SLOT.stiffT, slotMargin: M.BASEBEAM_SLOT.margin, tieDia: tieOpt ? tieOpt.dia : 17,
    };
    // 牆模：上頂樑橫放、蜂巢鋼直立、螺桿沿蜂巢鋼上下排列
    const s3in = num('s3') || 1200;
    if (c.isWall) {
      // 系統模單元：直立蜂巢鋼間距由單元決定（RC 1.7 m／SCC 0.85 m），上頂樑列距另受上頂樑跨距及單元端懸臂控制
      const uType = $('unitType').value, uMain = parseInt($('unitW').value, 10) || 2440;
      // 預設全用同一單元寬；手動輸入單元組合（m 或 mm，以 + 、, 或空白分隔）時依輸入
      const WU = M.WALL_UNITS.map((u) => u.w);
      const uTxt = ($('unitList').value || '').trim();
      let manual = null, badU = [];
      if (uTxt) {
        manual = uTxt.split(/[+,，、\s]+/).filter(Boolean).map((t) => { const v = parseFloat(t); const mm = v < 10 ? Math.round(v * 1000) : Math.round(v); const w = WU.find((x) => Math.abs(x - mm) <= 20); if (!w) badU.push(t); return w; }).filter(Boolean);
        if (!manual.length) manual = null;
      }
      const Bmm = c.B * 1000;
      const arr = manual ? { list: manual, total: manual.reduce((a, b) => a + b, 0), gap: Bmm - manual.reduce((a, b) => a + b, 0) } : LY.uniformWallUnits(Bmm, uMain);
      const sug = LY.arrangeWallUnits(Bmm, uMain, WU, 600, true); // 建議組合：足長、超出量最小
      const used = [...new Set(arr.list)].map((w) => M.WALL_UNITS.find((u) => u.w === w));
      const span = Math.max(...used.map((u) => (u.cfg[uType].n > 1 ? u.cfg[uType].s : 0)));
      const cant = Math.max(...used.map((u) => (u.tb - (u.cfg[uType].n - 1) * u.cfg[uType].s) / 2));
      const p0 = (r.pmax * c.factor) / 1000;
      const sSpan = span > 0 ? (D.maxLoad(secondary, span, coef, deflSteel) * target) / p0 : Infinity;
      const sCant = cant > 0 ? (D.maxLoad(secondary, cant, D.SUPPORT.cantilever, D.cantDefl(deflSteel)) * target) / p0 : Infinity;
      const s1ply = s1max;
      if ($('s1auto').checked) { s1max = Math.max(50, floor10(Math.min(s1max, sSpan, sCant))); $('s1').value = s1max; }
      // 依側壓分段：列距（下緣 z）≤ 該高度側壓下之合板、上頂樑跨距、單元端懸臂容許值，且 ≤ 分段列距上限
      if ($('s1auto').checked && pDist && $('s1grade').checked) {
        const cap = Math.max(s1max, num('s1cap') || 350); // 分段列距上限（預設 350）
        base.s1fn = (z) => {
          const pk = Math.max(pz(z), 0.5) / 1000;
          const ply = D.maxSpan(plywood, (pk * plywood.b) / target, coef, deflPly);
          const sp = span > 0 ? (D.maxLoad(secondary, span, coef, deflSteel) * target) / pk : Infinity;
          const ct = cant > 0 ? (D.maxLoad(secondary, cant, D.SUPPORT.cantilever, D.cantDefl(deflSteel)) * target) / pk : Infinity;
          return Math.max(50, Math.floor(Math.min(cap, ply, sp, ct) / 10) * 10);
        };
      } else delete base.s1fn;
      const unitOverride = {};
      M.WALL_UNITS.forEach((u) => {
        unitOverride[u.w] = { chan: num(`chan${u.w}`) || 0, pipe: num(`pipe${u.w}`) || 0, diag: num(`diag${u.w}`) || 0 };
        $(`uo${u.w}`).hidden = !arr.list.includes(u.w); // 僅列出使用中之單元
      });
      Object.assign(base, { oneSide: $('wallType').value === '1', tieLenIn: num('tieLenIn') > 0 ? num('tieLenIn') : (() => { const st = 120 + primary.depth + secondary.depth + t, Dm = c.D * 1000; return Math.max(Math.ceil((st + 150) / 50) * 50, Math.floor((st + Dm - 50) / 50) * 50); })(), tieLenManual: num('tieLenIn') > 0, s1max, wallUnits: M.WALL_UNITS, mainUnit: uMain, unitList: arr.list, unitType: uType, pipeMax: num('pipeMax') || M.WALL_UNIT_PARTS.pipeMax,
        chanBoltsPer: M.WALL_UNIT_PARTS.channel.boltsPer, clampPins: M.WALL_UNIT_PARTS.clamp.pins, chanBottom: $('chanBottom').value === '1', unitOverride, bbFoot: $('bbFoot').value, footGap: Math.max(0, Math.round((c.pre - c.lap) * 1000)),
        unitParts: { lens: M.WALL_UNIT_PARTS.lens, diagDef: M.WALL_UNIT_PARTS.diag.def, couplerMargin: M.WALL_UNIT_PARTS.couplerMargin, chanStd: M.WALL_UNIT_PARTS.channel.std, chanPitch: M.WALL_UNIT_PARTS.channel.pitch, chanShift: M.WALL_UNIT_PARTS.channel.shift, pipeStd: M.WALL_UNIT_PARTS.pipe.std } });
      const gapTxt = arr.gap > 0 ? `，牆長不足 ${Math.round(arr.gap)} mm 以補板（by site）補足` : arr.gap < 0 ? `，單元總長超出牆長 ${Math.round(-arr.gap)} mm（牆端封頭板置於模板內）` : '';
      $('unitInfo').innerHTML = `單元排列${base.oneSide ? '（單面）' : '（每面）'}：${arr.list.map((w) => (w / 1000).toFixed(2)).join(' + ')} = ${(arr.total / 1000).toFixed(2)} m${gapTxt}。`
        + `直立蜂巢鋼間距 ${uType === 'scc' ? '0.85' : '1.7'} m；上頂樑列距 ≤ ${s1max}（合板 ${floor10(s1ply)}、上頂樑跨距 ${Math.round(span)} 時 ${floor10(sSpan)}、單元端懸臂 ${Math.round(cant)} 時 ${floor10(sCant)}，取小）。`
        + used.filter((u) => u.note).map((u) => `<br>⚠ ${u.note}`).join('')
        + (badU.length ? `<br>⚠ 單元組合「${badU.join('、')}」非制式單元寬（1.22／2.44／3.05／3.66 m），已略過。` : '')
        + (arr.gap > 0 ? `<br>⚠ 單元總長不足牆長 ${Math.round(arr.gap)} mm，請增加單元。` : '')
        + (!manual && sug && sug.gap > arr.gap + 1 && sug.list.join() !== arr.list.join()
          ? `<br>建議：如需減少超出量，可於「單元組合」手動輸入 ${sug.list.map((w) => (w / 1000).toFixed(2)).join('+')} = ${(sug.total / 1000).toFixed(2)} m${sug.gap < 0 ? `（超出 ${Math.round(-sug.gap)}）` : ''}。` : '');
      const aPriC = (pk, tw) => D.maxSpan(primary, (pk / 1000 * tw) / target, D.SUPPORT.cantilever, D.cantDefl(deflSteel));
      const tieLim = (pk, tw) => (tieCap > 0 ? (target * tieCap * 1000) / (pk / 1000 * tw) : Infinity);
      const priLim = (pk, tw) => Math.min(D.maxSpan(primary, (pk / 1000 * tw) / target, D.SUPPORT[$('support').value], deflSteel), tieLim(pk, tw));
      base.limAt = (pk, tw) => ({ pri: D.maxSpan(primary, (pk / 1000 * tw) / target, D.SUPPORT[$('support').value], deflSteel), tie: tieLim(pk, tw) });
      // 螺桿間距：底部 ≤ s3，上段依實際側壓放大（≤ 1.5 s3）
      base.s3fnFor = (tw) => (z) => Math.min(pDist ? 1.5 * s3in : s3in, priLim(Math.max(pz(z), 0.5), tw));
      base.aPriFor = (tw) => {
        const lim = (pk, s) => Math.max(100, Math.min(1000, aPriC(pk, tw), tieLim(pk, tw) - s / 2));
        const bot = lim(pz(0), s3in);
        let a = bot;
        for (let k = 0; k < 6; k++) a = lim(Math.max(pz(Hmm - a), 0.5), base.s3fnFor(tw)(Hmm - a));
        return { bot: floor10(bot), top: floor10(a) };
      };
    }
    // 第一次配置：取得實際次墊條間距、主墊條跨距（繫桿間距）與續接
    let L1, s3, tieW, s1a, limAt, lim, s2max, L, cases, aBot, aTop, rsMax = 0, cornerTxt = '';
    const unit = parseFloat($('s2round').value) || 100;
    const variable = $('s2auto').checked && pDist && !c.isWall;
    // L 型：同時計算「只用角隅」與「角隅＋只在需要的方向（長邊面）補穿柱螺桿」兩種，皆依面板、次墊條、主墊條、螺桿等檢核設計主墊條層距，取層數少者（同層數取只用角隅）；兩者皆排不下才改雙向穿柱
    const gapMin = primary.width || 160;
    let hyb = false, both = false;
    const runPass = () => {
      const cc = corner && (!inside || hyb || both); // 角隅斜拉／連接器參與檢核
      L1 = LY.computeLayout({ ...base, s2max: num('s2') || 600, aMax: 500 });
      if (L1.splicesPerBeam > 0 && primary.maker) primary = M.steelSection(priOpt, { steel, joint: true });
      if (hyb) coefPri = coef;
      else if (inside) coefPri = L1.priCoef || ((L1.tieX.length > 2 || L1.tieY.length > 2) ? coef : D.SUPPORT.simple); // 穿柱螺桿：依實際螺桿位置分析
      else coefPri = c.isWall ? coef : D.SUPPORT.simple;
      s3 = c.isWall ? s3in : L1.s3act; tieW = c.isWall ? s3in : inside ? L1.tieWidth : L1.s3act;
      s1a = L1.s1act;

      // 各準則之容許間距（mm），pk = 局部側壓 kPa
      limAt = (pk) => {
        const w = pk / 1000;
        const l = [['次墊條', D.maxSpan(secondary, (w * s1a) / target, coef, deflSteel)],
          ['主墊條', (D.maxLoad(primary, s3, coefPri, deflSteel) * target) / w]];
        if (hyb) l.push(['短邊主墊條', (D.maxLoad(primary, L1.shortSpan, D.SUPPORT.simple, deflSteel) * target) / w]);
        if (tieCap > 0) l.push(['繫桿', (target * tieCap * 1000) / (tieShare * w * tieW)]);
        if (both && tieCap > 0) l.push(['角隅斜拉螺桿', (target * tieCap * 1000) / (w * L1.cornerRw.T)]);
        if (hyb && tieCap > 0) l.push(['角隅斜拉螺桿', (target * tieCap * 1000) / (w * 0.5 * Math.hypot(L1.s3act, L1.shortSpan))]);
        return l;
      };
      lim = limAt(r.pmax * c.factor);
      if ($('s2auto').checked) {
        s2max = Math.floor(Math.min(...lim.map((x) => x[1])) / unit) * unit;
        $('s2').value = s2max;
      } else s2max = num('s2');
      s2max = Math.max(100, Math.min(s2max || 0, s2cap));

      // 間距函數：下緣在 z 之容許間距（自動 + 實際分佈時隨高度放大，否則定值）
      let shrink = 1;
      const iterMax = cc ? 60 : 10; // L 型：層距依檢核縮小至通過為止
      for (let iter = 0; iter < iterMax; iter++) {
        const sFn = variable ? (z) => shrink * Math.min(s2cap, ...limAt(Math.max(pz(z), 0.5)).map((x) => x[1])) : () => shrink * s2max;
        // 端部懸臂：底部（Pmax）＝ 懸臂檢核、端層負擔寬度（懸臂 + 半跨）取小；頂部依頂部實際壓力反算
        const triCap = (pk) => Math.min(...limAt(pk).slice(1).map((x) => x[1]));
        aBot = Math.max(100, floor10(shrink * Math.min(aCant(pz(0), s1a), triCap(pz(0)) - sFn(0) / 2)));
        aTop = aBot;
        if (variable) {
          let a = aBot;
          for (let k = 0; k < 6; k++) {
            const pk = Math.max(pz(Hmm - a), 0.5);
            a = Math.min(s2cap / 2, aCant(pk, s1a), Math.max(100, triCap(pk) - sFn(Hmm - a) / 2));
          }
          aTop = Math.max(100, floor10(shrink * a));
        }
        L = LY.computeLayout({ ...base, s2max, s2fn: sFn, aMax: aBot, aTop });
        cases = c.isWall ? governingWall(L, pz) : governing(L, pz, s1a);
        const tieWd = c.isWall ? L.tribMax : tieW;
        const rs = [
          D.checkBeam(cases.secondary.q / 1000 * (cases.secondary.s1 || L.s1act), cases.secondary.L, secondary, coef, deflSteel).ratio,
          D.checkBeam(cases.cantilever.q / 1000 * (cases.cantilever.s1 || L.s1act), cases.cantilever.L, secondary, D.SUPPORT.cantilever, D.cantDefl(deflSteel)).ratio,
          D.checkBeam(cases.primary.q / 1000 * cases.primary.trib, cases.primary.L || L.s3act, primary, coefPri, deflSteel).ratio,
          tieCap > 0 ? (tieShare * cases.tie.q / 1000 * cases.tie.trib * tieWd / 1000) / tieCap : 0,
          cases.priCantilever ? D.checkBeam(cases.priCantilever.q / 1000 * cases.primary.trib, cases.priCantilever.L, primary, D.SUPPORT.cantilever, D.cantDefl(deflSteel)).ratio : 0,
        ];
        if (cc && primary.A > 0) { // L 型：角隅斜拉螺桿、矩形連接器螺栓、蜂巢鋼軸拉＋彎矩
          const qh = cases.tie.q / 1000 * cases.tie.trib; // N/mm
          const Ta = 0.6 * (primary.Fy || 245) * primary.A / 1000, Rc = 4 * 303 * 198 / 1000;
          if (both) {
            const RT = qh * L.cornerRw.T / 1000, RE = qh * L.cornerRw.R / 1000;
            rs.push(tieCap > 0 ? RT / tieCap : 0, RE / Rc, rs[2] + RE / Ta);
          } else if (hyb) {
            const RL = 0.5 * qh * L.s3act / 1000, RS = 0.5 * qh * L.shortSpan / 1000;
            const rShort = D.checkBeam(cases.primary.q / 1000 * cases.primary.trib, L.shortSpan, primary, D.SUPPORT.simple, deflSteel).ratio;
            rs.push(rShort, tieCap > 0 ? Math.hypot(RL, RS) / tieCap : 0, Math.max(RL, RS) / Rc, Math.max(rs[2] + RS / Ta, rShort + RL / Ta));
          } else {
            const R = 0.5 * qh * tieW / 1000;
            rs.push(rs[2] + R / Ta, R / Rc);
          }
        }
        rsMax = Math.max(...rs);
        if (c.isWall || !$('s2auto').checked || rsMax <= target + 0.005) break;
        if (cc && L.priZ.length > 1 && Math.min(...L.priZ.slice(1).map((z, i) => z - L.priZ[i])) < gapMin) break; // 層距已小於蜂巢鋼寬，排不下
        shrink *= 0.96;
      }
      const zs = L.priZ || [];
      const gmin = zs.length > 1 ? Math.min(...zs.slice(1).map((z, i) => z - zs[i])) : Infinity;
      return { ok: rsMax <= 1.0005 && gmin >= gapMin, n: zs.length, rsMax, gmin, ties: L.quantities.ties };
    };
    const setMode = (m) => {
      hyb = m === 'hyb'; both = /^both/.test(m); inside = m !== 'corner';
      base.tieN = m === 'both1' ? 1 : null;
      tieShare = m === 'corner' ? Math.SQRT1_2 : 1;
      base.tieMode = inside ? 'inside' : 'outside'; base.tieDir = hyb ? 'long' : both ? 'both' : null;
    };
    if (corner && !inside) {
      // 候選：只用角隅、角隅＋單向（長邊）補穿柱、角隅＋雙向補穿柱（每面 1 支／依 s₃ 支數）；取層數最少，同層數取每層螺桿少者，再依此順序
      const dirTxOf = () => `${L.tieDir} 向${Math.abs(c.B - c.D) > 1e-9 ? '（長邊）' : ''}面`;
      const C = [];
      [['corner', '只用角隅'], ['hyb', null], ['both1', '角隅＋雙向補穿柱螺桿（每面 1 支）'], ['both', null]].forEach(([m, nm]) => {
        setMode(m); const R = runPass();
        const n = L.tiesPerLevel || 0;
        const name = m === 'hyb' ? `角隅＋${dirTxOf()}補穿柱螺桿每層 ${n} 支` : m === 'both' ? `角隅＋雙向補穿柱螺桿每層 ${n} 支` : m === 'both1' ? `${nm}，每層 ${n} 支` : nm;
        if (m === 'both' && C.some((x) => x.m === 'both1' && x.ties === n)) return; // 與每面 1 支相同
        C.push({ m, name, R, ties: n, dir: m === 'hyb' ? dirTxOf() : '' });
      });
      const cmp = C.map((x) => `${x.name} ${x.R.ok ? `${x.R.n} 層` : `不可行（${Math.round(x.R.rsMax * 100)}%）`}`).join('；');
      const ok = C.filter((x) => x.R.ok).sort((a, b) => a.R.n - b.R.n || a.ties - b.ties);
      const want = $('cornerPlan').value;
      const man = want !== 'auto' ? (C.find((x) => x.m === want) || C.find((x) => x.m === 'both1')) : null;
      if (man) {
        const P = man;
        setMode(P.m); runPass();
        cornerTxt = `L 型配置比較：${cmp} → <b>手動指定：${P.name.replace(/，?每層 \d+ 支$/, '')}</b>（每層 ${P.ties} 支；${P.R.ok ? `最大使用率 ${Math.round(P.R.rsMax * 100)}%，最小層距 ${Math.round(P.R.gmin)} mm` : `⚠ 層距縮至蜂巢鋼寬仍不足（${Math.round(P.R.rsMax * 100)}%），請改其他配置`}）${ok.length && ok[0].m !== P.m ? `；自動會選「${ok[0].name}」${ok[0].R.n} 層` : ''}。`;
      } else if (ok.length) {
        const P = ok[0];
        setMode(P.m); runPass();
        const why = P.m === 'corner' ? '螺桿不穿柱'
          : P.m === 'hyb' ? `螺桿平行短邊穿柱，${sleeveTx()}`
            : `兩向螺桿同層交叉，${crossTx()}；${sleeveTx()}`;
        cornerTxt = `L 型配置比較：${cmp} → 採<b>${P.name.replace(/，?每層 \d+ 支$/, '')}</b>（${why}；最大使用率 ${Math.round(P.R.rsMax * 100)}%，最小層距 ${Math.round(P.R.gmin)} mm）。`;
      } else {
        setMode('inside'); runPass();
        cornerTxt = `L 型配置比較：${cmp}，皆排不下（層距 < 蜂巢鋼寬 ${gapMin}）→ 改<b>雙向穿柱螺桿</b>（間距 ≤ s₃），角隅斜拉與矩形連接器照常配置。`;
      }
    } else runPass();
    $('cornerHint').hidden = !corner; $('cornerHint').innerHTML = cornerTxt;
    $('priHint').innerHTML = `底部（P<sub>max</sub>）容許間距由${lim.reduce((m, x) => (x[1] < m[1] ? x : m))[0]}控制（${lim.map((x) => `${x[0]} ${Math.floor(x[1])}`).join('、')} mm）。`
      + (variable ? `上段依實際側壓放大間距（上限 ${s2cap} mm）。` : `間距上限 ${s2max} mm，實際依配置等分。`)
      + `端部容許懸臂：底部 ${aBot} mm、頂部 ${aTop} mm（懸臂檢核反算）。`;
    if (L.oneSide) {
      const stack = 120 + primary.depth + secondary.depth + t; // 外端盤帽外露＋蜂巢鋼＋上頂樑＋夾板
      const emb = L.tieLen - stack, Dm = c.D * 1000;
      $('unitInfo').innerHTML += emb < 150 ? `<br>⚠ 螺桿長度 ${L.tieLen} 太短：模板外側至混凝土面約 ${Math.round(stack)}，伸入牆內僅 ${Math.round(emb)} mm，無法焊牆內鋼筋。`
        : emb > Dm - 50 ? `<br>⚠ 螺桿長度 ${L.tieLen} 太長：伸入牆內 ${Math.round(emb)} mm，超過牆厚 ${Math.round(Dm)} − 保護層 50，建議 ≤ ${Math.floor((stack + Dm - 50) / 50) * 50} mm。`
        : `<br>單面牆模：螺桿 L${L.tieLen}${num('tieLenIn') > 0 ? '' : '（自動）'}，伸入牆內約 ${Math.round(emb)} mm，內端焊牆內鋼筋（焊接 by site）。`;
    }
    if (c.isWall && L.unitWarn && L.unitWarn.length) $('unitInfo').innerHTML += L.unitWarn.map((w) => `<br>⚠ ${w}`).join('');
    $('s3Hint').hidden = !c.isWall;
    if (c.isWall) {
      $('priHint').innerHTML = `牆模（系統模單元）：直立蜂巢鋼間距依單元制式（見「牆模單元」），上頂樑跨距 ${Math.round(L.secSpan)}、單元端懸臂 ${Math.round(L.secCant)} mm 以檢核表確認。`
        + `螺桿沿蜂巢鋼上下排列，底部間距 ≤ ${s3in}${pDist ? '，上段依實際側壓放大（≤ 1.5 s₃）' : ''}，最下支距底 ${num('botMin') || 0}～${num('botMax') || '—'} mm（實際 ${Math.round(L.tieZ[0])}）。`;
      const lw = base.limAt(pz(0), L.tribMax), gov = Math.min(lw.pri, lw.tie);
      $('s3Hint').innerHTML = `s₃ 是螺桿上下間距的<b>上限</b>，實際間距取「s₃、蜂巢鋼容許跨距、螺桿容許荷重」三者最小值。底部側壓下：蜂巢鋼容許 ${Math.floor(lw.pri)}、螺桿容許 ${Math.floor(lw.tie)} mm（每支蜂巢鋼負擔寬度 ${Math.round(L.tribMax)}）。`
        + (gov < s3in ? `目前由<b>${lw.pri <= lw.tie ? '蜂巢鋼' : '螺桿'}</b>控制（${Math.floor(gov)} mm），s₃ 再加大不會改變配置；要減少螺桿須改用較強螺桿或縮小直立蜂巢鋼間距。` : '目前由 s₃ 控制，調小可加密螺桿。');
    }

    const res = D.designFormwork({
      pressure: r.pmax * c.factor, plywood, secondary, primary,
      s1: L.s1act, s2: L.s2act, s3: c.isWall ? cases.primary.L : L.s3act, cantilever: Math.max(L.bottomGap, L.topGap), trib2: L.tribMax,
      cases, tieWidth: c.isWall ? L.tribMax : tieW,
      support: $('support').value, deflPly, deflSteel,
      tieCapacity: tieCap > 0 ? tieCap : 0,
      primarySupport: c.isWall ? undefined : coefPri.beam ? coefPri : coefPri === coef ? $('support').value : 'simple', tieShare,
    });
    if (!res.ok) {
      $('designErrors').hidden = false; $('designErrors').innerHTML = res.errors.map((e) => `• ${e}`).join('<br>');
      return;
    }
    $('designErrors').hidden = true;
    const chk = renderChecks(res, { plywood, secondary, primary, L, c, size, pd: r.pmax * c.factor, q, tieOpt, warn: target, deflSteelRatio: deflSteel.ratio, deflSteel, cases });
    const bom = renderLayout(L, { plywood, secondary, primary, c, size, t, orient, tieOpt, tieT: res.tie ? res.tie.force : 0 });
    if (bom.brace && bom.brace.check) {
      braceCheckRow(bom.brace, chk, target, bom.brace.lower ? '（上支）' : '', bom.brace.lower);
      if (bom.brace.lower) braceCheckRow(bom.brace.lower, chk, target, '（下支）', bom.brace);
    }
    if (bom.plat && bom.plat.n) platCheckRow(bom.plat, chk, target);
    renderSummary(chk, bom, L);
  }

  /** 上頂樑列距文字：分段配置時列出下段～上段範圍 */
  function s1Tx(L, u = '') {
    const Z = L.secZ || [];
    if (!L.s1graded || Z.length < 3) return `列距 ≤ ${Math.round(L.s1act)}${u}`;
    const g = Z.slice(1).map((z, i) => z - Z[i]).filter((x) => x > 60);
    return `列距依側壓分段 ${Math.round(Math.min(...g))}～${Math.round(L.s1act)}${u}，下密上疏`;
  }

  /** 依實際側壓分佈找出各構件控制位置 */
  function governing(L, pz, s1) {
    const Z = L.priZ, H = L.H;
    const tag = (a, b, pk) => `距底 ${Math.round(a)}～${Math.round(b)}，p = ${fmt(pk, 1)} kPa`;
    // 次墊條跨距：取 p·L² 最大之跨（下緣壓力）
    let sec = null;
    for (let i = 1; i < Z.length; i++) {
      const g = Z[i] - Z[i - 1], pk = pz(Z[i - 1]);
      if (!sec || pk * g * g > sec.q * sec.L * sec.L) sec = { q: pk, L: g, label: tag(Z[i - 1], Z[i], pk) };
    }
    if (!sec) sec = { q: pz(0), L: Math.max(Z[0], 100), label: '' };
    // 端部懸臂：底部（壓力 p(0)）、頂部（壓力 p(z_top)）取 p·a² 大者
    const cb = { q: pz(0), L: Z[0], label: `底部懸臂 ${Math.round(Z[0])} mm，p = ${fmt(pz(0), 1)} kPa` };
    const zt = Z[Z.length - 1];
    const ct = { q: pz(zt), L: H - zt, label: `頂部懸臂 ${Math.round(H - zt)} mm，p = ${fmt(pz(zt), 1)} kPa` };
    const cant = cb.q * cb.L * cb.L >= ct.q * ct.L * ct.L ? cb : ct;
    // 主墊條／繫桿：各層負擔寬度 × 負擔範圍下緣壓力，取最大
    let pri = null;
    Z.forEach((z, i) => {
      const lo = i === 0 ? 0 : (z + Z[i - 1]) / 2, hi = i === Z.length - 1 ? H : (z + Z[i + 1]) / 2;
      const pk = pz(lo), trib = hi - lo;
      if (!pri || pk * trib > pri.q * pri.trib) pri = { q: pk, trib, label: `第 ${i + 1} 層（距底 ${Math.round(z)}），p = ${fmt(pk, 1)} kPa` };
    });
    return { secondary: sec, cantilever: cant, primary: pri, tie: pri };
  }

  /** 牆斜撐位置：從直立蜂巢鋼位置挑選，兩端必取、間距 ≤ sp；先求支數最少，再使最大間距最小（較平均）。相鄰蜂巢鋼已超過 sp 時照取 */
  function pickBraceX(px, sp) {
    const n = px.length;
    if (n <= 2) return px.slice();
    const ok = (i, j) => j === i + 1 || px[j] - px[i] <= sp + 1e-6;
    // best[j] = [支數, 最大間距, 前一支]
    const best = Array(n).fill(null); best[0] = [1, 0, -1];
    for (let j = 1; j < n; j++) for (let i = 0; i < j; i++) {
      if (!best[i] || !ok(i, j)) continue;
      const cand = [best[i][0] + 1, Math.max(best[i][1], px[j] - px[i]), i];
      if (!best[j] || cand[0] < best[j][0] || (cand[0] === best[j][0] && cand[1] < best[j][1] - 1e-6)) best[j] = cand;
    }
    const out = [];
    for (let k = n - 1; k >= 0; k = best[k][2]) out.unshift(px[k]);
    return out;
  }

  /** 斜撐軸壓檢核（AISC-ASD89），附加於檢核表 */
  function braceCheckRow(b, chk, warn, tag = '', pair = null) {
    const k = b.check, st = statusOf(k.ratio, warn);
    const parts = k.cap.parts.map((p) => `${p.name}：KL/r = ${fmt(p.KLr, 0)}，F<sub>a</sub> = ${fmt(p.Fa, 1)} MPa，P<sub>a</sub> = ${fmt(p.Pa, 1)} kN`).join('<br>');
    $('designRows').insertAdjacentHTML('beforeend', `<tr><td>斜撐軸壓${tag}<br><span class="sub-cell">${b.label}，L = ${fmt(b.len, 0)}、θ = ${b.ang}°</span></td>
      <td>${k.P0 ? 'P = P<sub>0</sub>（指定）' : 'P = H / cosθ'}<br><span class="sub-cell"><b>側向力</b> q = ${fmt(k.qH, 2)} kN/m 作用於模板頂（風力、施工側推力；混凝土側壓由螺桿承受），每支負擔寬度 b = ${fmt(k.bTrib, 0)} mm；對底座取力矩 H = q·b·${fmt(k.hTop, 0)} / ${fmt(k.hB, 0)} = ${fmt(k.H, 2)} kN，P = ${fmt(k.PL, 2)} kN${k.P0 ? `；指定設計軸力 P<sub>0</sub> = ${fmt(k.P0, 1)} kN 取代` : ''}</span></td>
      <td colspan="5">P = ${fmt(k.P, 2)} kN（${fmt(k.P / 9.80665, 2)} t）/ 容許 P<sub>a</sub> = ${fmt(k.Pa, 1)} kN　<span class="pct ${st}">${fmt(k.ratio * 100, 0)}%</span> ${TAG[st]}<br><span class="sub-cell"><b>容許軸力依 AISC 計算</b>（ASD-89 E2，P<sub>a</sub> = F<sub>a</sub>·A）：${parts}（鋼管／調整器 F<sub>y</sub> = ${k.Fy} MPa ≈ ${fmt(Math.round(k.Fy / M.KGF / 10) * 10, 0)} kgf/cm²、E = ${fmt(k.E / M.KGF / 1e6, 2)}×10⁶ kgf/cm²，取小者）</span></td>
      <td>—</td><td>${TAG[st]}</td></tr>`);
    chk.items.push({ label: `斜撐${tag}`, ratio: k.ratio, status: st, ctrl: '軸壓' });
    { // 斜撐插銷：各接點 1 支、雙剪（底座二片耳板夾住；90° 斜撐座二片鐵夾住斜撐、扁方管插入蜂巢鋼縫由兩片 C 夾住；牆：斜撐端插入直立蜂巢鋼縫），承受斜撐軸力
      const HP = M.HEX_PIN, Va = HP.Va, Vd = 2 * Va, Rb = HP.Rb, r1 = k.P / Vd, r2 = k.P / Rb, rp = Math.max(r1, r2), sp = statusOf(rp, warn);
      const jt = b.wall ? '上端（插入直立蜂巢鋼縫）、下端（底座耳板）' : '斜撐座–蜂巢鋼、斜撐–斜撐座、斜撐–底座耳板';
      $('designRows').insertAdjacentHTML('beforeend', `<tr><td>斜撐插銷${tag}<br><span class="sub-cell">六角頭插銷 Ø${HP.dia} ${HP.mat}，各接點 1 支雙剪</span></td>
        <td>P / (2·V<sub>a</sub>)；P / R<sub>b</sub><br><span class="sub-cell">V<sub>a</sub> = 0.4F<sub>y</sub>·A = ${fmt(Va, 1)} kN（單剪，F<sub>y</sub> = ${HP.Fy} MPa），雙剪 ${fmt(Vd, 1)} kN；蜂巢鋼腹板承壓 R<sub>b</sub> = 2×1.2F<sub>u</sub>·d·t = ${fmt(Rb, 1)} kN</span></td>
        <td colspan="5">P = ${fmt(k.P, 2)} kN：插銷雙剪 ${pct2(r1, warn)}；蜂巢鋼腹板承壓 ${pct2(r2, warn)}<br><span class="sub-cell">接點：${jt}，各接點受力相同（串聯）；腹板 ${HP.bb.tw}t、F<sub>u</sub> = ${HP.bb.Fu} MPa，取大者</span></td><td>—</td><td>${TAG[sp]}</td></tr>`);
      chk.items.push({ label: `斜撐插銷${tag}`, ratio: rp, status: sp, ctrl: r1 >= r2 ? '雙剪' : '承壓' });
    }
    chk.overall = worst(chk.items.map((x) => x.status));
    $('designBadge').textContent = OVERALL[chk.overall];
    $('designBadge').className = `badge ${chk.overall}`;
  }

  /** 施工平台檢核（托架依公司圖塊 □80×40×4t 懸臂）：托架彎矩／剪力／撓度、插銷雙剪＋蜂巢鋼腹板承壓，附加於檢核表 */
  function platCheckRow(pl, chk, warn) {
    const PF = M.PLATFORM, K = PF.bracket, Va = M.HEX_PIN.Va, q = Math.max(0, num('platLive') || 0);
    const s = pl.trib, w = q * s / 1e3; // N/mm（= kN/m）
    const Lc = K.Lc, V = w * Lc / 1e3, Mq = w * Lc * Lc / 2 / 1e6; // kN、kN·m
    // 護欄立桿：營造安全衛生設施標準第 20 條，任何方向 75 kgf 作用於立桿頂（距座板約 90 cm），保守全數疊加為托架彎矩
    const Pr = 75 * 9.80665 / 1000, hr = 900, Mr = Pr * hr / 1000, Mo = Mq + Mr;
    const { H, B, t } = K, I = (B * H ** 3 - (B - 2 * t) * (H - 2 * t) ** 3) / 12, Sx = I / (H / 2), Aw = 2 * t * (H - 2 * t);
    const fb = Mo * 1e6 / Sx, Fb = 0.6 * K.Fy, fv = V * 1e3 / Aw, Fv = 0.4 * K.Fy;
    const dl = w * Lc ** 4 / (8 * K.E * I), da = Lc / K.deflRatio;
    const rb = fb / Fb, rv = fv / Fv, rd = dl / da, rA = Math.max(rb, rv, rd), sA = statusOf(rA, warn);
    $('designRows').insertAdjacentHTML('beforeend', `<tr><td>施工平台托架<br><span class="sub-cell">□${H}×${B}×${t}t 懸臂（公司圖塊），F<sub>y</sub> = ${K.Fy} MPa</span></td>
      <td>M = w·L²/2 + P<sub>r</sub>·h、V = w·L<br><span class="sub-cell">護欄 P<sub>r</sub> = 75 kgf 作用於立桿 h = ${hr}（營造安全衛生設施標準第 20 條）：P<sub>r</sub>·h = ${fmt(Mr, 3)} kN·m；w = q·s = ${fmt(q, 2)} kPa × ${fmt(s, 0)} = ${fmt(w, 2)} kN/m（q 含踏板、人員、機具；預設 2.45 kPa = 0.25 t/m²）；L = ${Lc}（擋塊面至托架端，保守全長均布）</span></td>
      <td colspan="5">M = ${fmt(Mq, 3)} + ${fmt(Mr, 3)} = ${fmt(Mo, 3)} kN·m：f<sub>b</sub> = M/S = ${fmt(fb, 1)} / 0.6F<sub>y</sub> ${fmt(Fb, 0)} MPa ${pct2(rb, warn)}；V = ${fmt(V, 2)} kN：f<sub>v</sub> = V/A<sub>w</sub> = ${fmt(fv, 1)} / 0.4F<sub>y</sub> ${fmt(Fv, 0)} MPa ${pct2(rv, warn)}<br>
        δ = wL⁴/8EI = ${fmt(dl, 2)} / L/${K.deflRatio} = ${fmt(da, 2)} mm ${pct2(rd, warn)}<span class="sub-cell">（S = ${fmt(Sx / 1e3, 1)}×10³ mm³、I = ${fmt(I / 1e4, 1)}×10⁴ mm⁴、A<sub>w</sub> = ${fmt(Aw, 0)} mm²）</span></td>
      <td>—</td><td>${TAG[sA]}</td></tr>`);
    chk.items.push({ label: '施工平台托架', ratio: rA, status: sA, ctrl: rA === rb ? '彎矩' : rA === rv ? '剪力' : '撓度' });
    // 插銷：舌板插入蜂巢鋼縫（柱：90° 斜撐座二片鐵）由兩側夾住 → 雙剪；力偶由插銷與擋塊下緣承壓構成，力臂 = 托架高/2
    const arm = H / 2, Hp = Mo * 1e3 / arm, F = Math.hypot(V, Hp), Vd = 2 * Va;
    const { Fu, tw } = M.HEX_PIN.bb, Rb = M.HEX_PIN.Rb; // 蜂巢鋼 C 腹板 3.2t（SM490A）孔承壓 1.2Fu·d·t × 2 片
    const r1 = F / Vd, r2 = F / Rb, r = Math.max(r1, r2), st = statusOf(r, warn);
    $('designRows').insertAdjacentHTML('beforeend', `<tr><td>施工平台托架插銷<br><span class="sub-cell">六角頭插銷 Ø${M.HEX_PIN.dia} ${M.HEX_PIN.mat} ×${PF.pins}／托架，雙剪</span></td>
      <td>F = √(V² + (M/a)²)<br><span class="sub-cell">力偶由插銷與擋塊下緣（貼蜂巢鋼翼面）承壓構成，a = 托架高/2 = ${arm} mm</span></td>
      <td colspan="5">F = √(${fmt(V, 2)}² + ${fmt(Hp, 2)}²) = ${fmt(F, 2)} kN：插銷雙剪 2V<sub>a</sub> = ${fmt(Vd, 1)} kN ${pct2(r1, warn)}；蜂巢鋼腹板承壓 2×1.2F<sub>u</sub>·d·t = ${fmt(Rb, 1)} kN ${pct2(r2, warn)}<br><span class="sub-cell">V<sub>a</sub> = 0.4F<sub>y</sub>·A（F<sub>y</sub> = ${M.HEX_PIN.Fy} MPa）；腹板 ${tw}t、F<sub>u</sub> = ${Fu} MPa，取大者</span></td>
      <td>—</td><td>${TAG[st]}</td></tr>`);
    chk.items.push({ label: '施工平台插銷', ratio: r, status: st, ctrl: r1 >= r2 ? '雙剪' : '承壓' });
    { // 護欄桿柱：營標第 20 條 75 kgf 作用於桿柱頂 90 cm，懸臂
      const P = PF.post, Do = P.D, Di = Do - 2 * P.t, A = Math.PI / 4 * (Do ** 2 - Di ** 2), I = Math.PI / 64 * (Do ** 4 - Di ** 4), Z = I / (Do / 2);
      const Mp = Pr * 1e3 * hr, fb = Mp / Z, Fb = 0.6 * P.Fy, fv = 2 * Pr * 1e3 / A, Fv = 0.4 * P.Fy, dl = Pr * 1e3 * hr ** 3 / (3 * P.E * I);
      const rp = Math.max(fb / Fb, fv / Fv), sp = statusOf(rp, warn);
      $('designRows').insertAdjacentHTML('beforeend', `<tr><td>護欄桿柱<br><span class="sub-cell">鋼管 ${P.spec}，F<sub>y</sub> = ${P.Fy} MPa</span></td>
        <td>M = P·h、τ = 2V/A<br><span class="sub-cell">P = 75 kgf = ${fmt(Pr, 3)} kN 作用於 h = ${hr} mm（營造安全衛生設施標準第 20 條）</span></td>
        <td colspan="5">M = ${fmt(Mp / 1e6, 3)} kN·m：f<sub>b</sub> = M/Z = ${fmt(fb, 1)} / 0.6F<sub>y</sub> ${fmt(Fb, 1)} MPa ${pct2(fb / Fb, warn)}；τ = ${fmt(fv, 2)} / ${fmt(Fv, 1)} MPa ${pct2(fv / Fv, warn)}<br><span class="sub-cell">Z = ${fmt(Z / 1e3, 2)} cm³、A = ${fmt(A / 100, 2)} cm²；頂端撓度 PL³/3EI = ${fmt(dl, 1)} mm（參考）</span></td>
        <td>—</td><td>${TAG[sp]}</td></tr>`);
      chk.items.push({ label: '護欄桿柱', ratio: rp, status: sp, ctrl: '彎矩' });
    }
    { // 踏板：簡支於相鄰托架間，每片寬 215 負擔 q × 0.215
      const PK = PF.plank, Lp = s, wp = q * PK.w / 1e3; // N/mm
      const Mk = wp * Lp ** 2 / 8, fb = Mk / PK.Z, Fb = 0.6 * PK.Fy, dl = 5 * wp * Lp ** 4 / (384 * PK.E * PK.I);
      const r1 = fb / Fb, r2 = dl / PK.deflAbs, rk = Math.max(r1, r2), sk = statusOf(rk, warn);
      $('designRows').insertAdjacentHTML('beforeend', `<tr><td>踏板<br><span class="sub-cell">${PK.w}×${PK.t}t，簡支於托架間</span></td>
        <td>M = wL²/8、δ = 5wL⁴/384EI<br><span class="sub-cell">w = q × ${PK.w} = ${fmt(wp, 3)} kN/m，L = 托架間距 ${fmt(Lp, 0)}；Z<sub>b</sub> = ${fmt(PK.Z / 1e3, 2)} cm³、I = ${fmt(PK.I / 1e4, 2)} cm⁴（公司計算書）</span></td>
        <td colspan="5">f<sub>b</sub> = ${fmt(fb, 1)} / 0.6F<sub>y</sub> ${fmt(Fb, 1)} MPa ${pct2(r1, warn)}；δ = ${fmt(dl, 2)} / ${PK.deflAbs} mm ${pct2(r2, warn)}</td>
        <td>—</td><td>${TAG[sk]}</td></tr>`);
      chk.items.push({ label: '踏板', ratio: rk, status: sk, ctrl: r1 >= r2 ? '彎矩' : '撓度' });
    }
    chk.overall = worst(chk.items.map((x) => x.status));
    $('designBadge').textContent = OVERALL[chk.overall];
    $('designBadge').className = `badge ${chk.overall}`;
  }
  const pct2 = (r, warn) => { const st = statusOf(r, warn); return `<span class="pct ${st}">${fmt(r * 100, 0)}%</span> ${TAG[st]}`; };

  /** 牆模（上頂樑橫放、蜂巢鋼直立）控制位置 */
  function governingWall(L, pz) {
    const X = L.priX, Z = L.tieZ, H = L.H, p0 = pz(0);
    let gx = 0;
    if (L.units) gx = L.secSpan;
    else for (let i = 1; i < X.length; i++) gx = Math.max(gx, X[i] - X[i - 1]);
    // 上頂樑負擔寬度：各列（上下半距）× 負擔範圍下緣壓力，取 p·b 最大者；合板跨距：取 p·s² 最大之列距
    const SZ = L.secZ || [];
    let tb = { q: p0, b: L.s1act, label: '' }, ply = null;
    if (L.s1graded && SZ.length > 1) {
      tb = null;
      SZ.forEach((z, i) => {
        const lo = i === 0 ? 0 : (z + SZ[i - 1]) / 2, hi = i === SZ.length - 1 ? H : (z + SZ[i + 1]) / 2, pk = pz(lo), b = hi - lo;
        if (!tb || pk * b > tb.q * tb.b) tb = { q: pk, b, label: `距底 ${Math.round(z)} 之上頂樑，負擔 ${Math.round(b)} mm` };
      });
      for (let i = 1; i < SZ.length; i++) {
        const g = SZ[i] - SZ[i - 1], pk = pz(SZ[i - 1]);
        if (!ply || pk * g * g > ply.q * ply.L * ply.L) ply = { q: pk, L: g, label: `上頂樑列距 ${Math.round(SZ[i - 1])}～${Math.round(SZ[i])}，p = ${fmt(pk, 1)} kPa` };
      }
    }
    const sec = { q: tb.q, s1: tb.b, L: gx || L.s2act, label: `${L.units ? '單元內' : ''}直立蜂巢鋼最大間距 ${Math.round(gx)} mm，${tb.label ? `${tb.label}，` : '底部 '}p = ${fmt(tb.q, 1)} kPa` };
    const aC = Math.max(L.bottomGap, L.topGap);
    const cant = { q: tb.q, s1: tb.b, L: aC, label: `上頂樑${L.units ? '單元端' : '牆端'}懸臂 ${Math.round(aC)} mm，p = ${fmt(tb.q, 1)} kPa` };
    let pri = null;
    for (let i = 1; i < Z.length; i++) {
      const g = Z[i] - Z[i - 1], pk = pz(Z[i - 1]);
      if (!pri || pk * g * g > pri.q * pri.L * pri.L) pri = { q: pk, L: g, trib: L.tribMax, label: `螺桿距底 ${Math.round(Z[i - 1])}～${Math.round(Z[i])}，p = ${fmt(pk, 1)} kPa` };
    }
    if (!pri) pri = { q: p0, L: Math.max(Z[0], H - Z[0]), trib: L.tribMax, label: '' };
    const cb = { q: p0, L: Z[0], label: `蜂巢鋼底部懸臂 ${Math.round(Z[0])} mm，p = ${fmt(p0, 1)} kPa` };
    const zt = Z[Z.length - 1];
    const ct = { q: pz(zt), L: H - zt, label: `蜂巢鋼頂部懸臂 ${Math.round(H - zt)} mm，p = ${fmt(pz(zt), 1)} kPa` };
    const pc = cb.q * cb.L * cb.L >= ct.q * ct.L * ct.L ? cb : ct;
    let tie = null;
    Z.forEach((z, i) => {
      const lo = i === 0 ? 0 : (z + Z[i - 1]) / 2, hi = i === Z.length - 1 ? H : (z + Z[i + 1]) / 2;
      const pk = pz(lo), trib = hi - lo;
      if (!tie || pk * trib > tie.q * tie.trib) tie = { q: pk, trib, label: `第 ${i + 1} 支（距底 ${Math.round(z)}），p = ${fmt(pk, 1)} kPa` };
    });
    // 螺桿拉力＝直立蜂巢鋼連續梁之支點反力（依實際螺桿位置、隨高度變化之側壓分析，含上下端外伸），不以負擔高度平均分配
    if (Z.length >= 2) {
      const an = D.beamAnalyze(Z, (z) => pz(z) / 1000, 0, H);
      const R = an.R.map(Math.abs), k = R.indexOf(Math.max(...R)), zk = an.sup[k], pk = Math.max(pz(zk), 0.5);
      const h = R[k] / (pk / 1000); // 等效負擔高度：T = p·h·b
      if (!tie || pk * h > tie.q * tie.trib) tie = { q: pk, trib: h, beam: true, label: `第 ${k + 1} 支（距底 ${Math.round(zk)}），p = ${fmt(pk, 1)} kPa；直立蜂巢鋼依實際螺桿位置之連續梁支點反力` };
    }
    return { secondary: sec, cantilever: cant, primary: pri, priCantilever: pc, tie, plywood: ply };
  }

  function renderChecks(res, o) {
    const st = (ratio) => statusOf(ratio, o.warn);
    const dp = (x) => (x.unit === 'MPa' && x.allow < 5 ? 3 : 2);
    const pct = (ratio) => `<span class="pct ${st(ratio)}">${fmt(ratio * 100, 0)}%</span> ${TAG[st(ratio)]}`;
    const cell = (x, ratio) => `${fmt(x.act, dp(x))} / ${fmt(x.allow, dp(x))} ${x.unit}<br>${pct(ratio)}`;
    const items = [];
    // 蜂巢鋼有續接：主墊條本體以全斷面容許值（26.8 kN·m／Aw·Fv 200.5 kN）列一行，另列「續接點」一行以繫接點容許值（13.0 kN·m／90 kN）檢核（保守取最大彎矩、最大剪力）
    const BBd = M.SUCOOT.BaseBeam, mem = [];
    res.members.forEach((m) => {
      if (!(m.sec && m.sec.joint)) { mem.push(m); return; }
      const bend = { ...m.bend, allow: BBd.Mallow / 1e6 }, shear = { ...m.shear, allow: BBd.Vallow / 1e3 };
      const rb = bend.act / bend.allow, rv = shear.act / shear.allow;
      mem.push({ ...m, sec: { ...m.sec, name: m.sec.name.replace('（含續接點）', '') }, bend, shear, rb, rv, ratio: Math.max(rb, rv, m.rd), noLmax: true });
      mem.push({ ...m, label: `${m.label}續接點`, tribLabel: '繫接點 4 組 5/8" A325，保守取最大 M、V', sec: { ...m.sec, name: `${BBd.name.split(' ')[0]} 續接點` }, ratio: Math.max(m.rb, m.rv), splice: true });
    });
    // 剪力、彎矩、變形圖：放在各構件（含續接點列）之最後一列下方
    const DG = window.FormworkDiagrams;
    const bmRow = (m, i) => {
      if (!DG || (mem[i + 1] && mem[i + 1].key === m.key)) return '';
      const src = res.members.find((x) => x.key === m.key) || m;
      const fig = DG.figure(src);
      return fig ? `<tr class="bm-row"><td colspan="2"></td><td colspan="7">${fig}</td></tr>` : '';
    };
    let html = mem.map((m, i) => `<tr>
        <td>${m.label}<br><span class="sub-cell">${m.tribLabel}，${m.supportLabel}</span></td>
        <td>${m.sec.name}</td><td>${fmt(m.L, 0)}</td><td>${fmt(m.w, 2)}</td>
        <td>${cell(m.bend, m.rb)}</td><td>${cell(m.shear, m.rv)}</td>
        <td>${m.splice ? '<span class="sub-cell">同上</span>' : `${fmt(m.delta, 2)} / ${fmt(m.deltaAllow, 2)} mm <span class="sub-cell">（${deflTxt(m)}）</span><br>${pct(m.rd)}`}</td>
        <td>${m.noLmax ? '<span class="sub-cell">見續接點</span>' : `${fmt(m.Lmax, 0)}<br><span class="sub-cell">${m.Lctrl}控制</span>`}</td>
        <td>${TAG[worst([st(m.rb), st(m.rv), m.splice ? 'ok' : st(m.rd)])]}</td></tr>${bmRow(m, i)}`).join('');
    mem.forEach((m) => items.push({ label: m.label, ratio: m.ratio, status: st(m.ratio),
      ctrl: [['彎矩', m.rb], ['剪力', m.rv], ...(m.splice ? [] : [['撓度', m.rd]])].reduce((a, b) => (b[1] > a[1] ? b : a))[0] }));
    const t = res.tie;
    const cornerOnly = !!(o.L.corner && o.L.tieMode !== 'inside');
    const tieName = cornerOnly ? '角隅斜拉螺桿' : '繫桿';
    html += `<tr><td>${tieName}${t.label ? `<br><span class="sub-cell">${t.label}</span>` : ''}</td><td>拉力 T = ${t.share === 1 ? '' : t.share < 0.6 ? '½·' : '(√2/2)·'}p·h·b<br><span class="sub-cell">h = ${fmt(t.trib, 0)}、b = ${fmt(t.width, 0)} mm${o.L && o.L.priCoef && !o.c.isWall ? '（b＝蜂巢鋼連續梁最大支點反力 ÷ w，依實際螺桿位置分析，非平均分配）' : ''}</span></td>
      <td colspan="5">T = ${fmt(t.force, 2)} kN${t.capacity ? ` / 容許 ${fmt(t.capacity, 1)} kN　${pct(t.ratio)}` : '（未輸入容許拉力）'}</td>
      <td>—</td><td>${t.capacity ? TAG[st(t.ratio)] : '<span class="sub-cell">未檢核</span>'}</td></tr>`;
    if (t.capacity) items.push({ label: tieName, ratio: t.ratio, status: st(t.ratio), ctrl: '拉力' });
    if (cornerOnly) {
      // L 型：柱箍端部反力 R = ½·p·h·b，由矩形連接器螺栓（每面 4 組 5/8" A325）受拉；蜂巢鋼另承受相鄰面反力之軸拉＋彎矩
      const R = (0.5 * t.force) / t.share;
      const Ft = 303, Ab = 198, Rcap = (4 * Ft * Ab) / 1000; // A325 容許拉應力 303 MPa（44 ksi）× 5/8" 標稱面積 198 mm²
      const rC = R / Rcap;
      html += `<tr><td>矩形連接器<br><span class="sub-cell">L 型直角接頭</span></td><td>螺栓拉力 R = ½·p·h·b<br><span class="sub-cell">每面 4 組 5/8" A325，F<sub>t</sub> = ${Ft} MPa</span></td>
        <td colspan="5">R = ${fmt(R, 2)} kN / 容許 ${fmt(Rcap, 1)} kN　${pct(rC)}</td><td>—</td><td>${TAG[st(rC)]}</td></tr>`;
      items.push({ label: '矩形連接器', ratio: rC, status: st(rC), ctrl: '螺栓拉力' });
      const pm = res.members.find((m) => m.key === 'primary') || res.members.find((m) => m.label === '主墊條');
      const Fy = o.primary.Fy || 245, A = o.primary.A || 0;
      if (pm && A > 0) {
        const Ta = (0.6 * Fy * A) / 1000, rN = R / Ta, rT = rN + pm.rb;
        html += `<tr><td>主墊條 軸拉＋彎矩<br><span class="sub-cell">相鄰面反力 R 為軸拉</span></td><td>N/T<sub>a</sub> + M/M<sub>a</sub><br><span class="sub-cell">T<sub>a</sub> = 0.6F<sub>y</sub>·A = ${fmt(Ta, 1)} kN</span></td>
          <td colspan="5">${fmt(rN, 3)} + ${fmt(pm.rb, 3)} = ${pct(rT)}</td><td>—</td><td>${TAG[st(rT)]}</td></tr>`;
        items.push({ label: '主墊條軸拉＋彎矩', ratio: rT, status: st(rT), ctrl: '組合' });
      }
    }
    if (o.L.corner && o.L.tieDir === 'XY') {
      // L 型＋雙向補穿柱螺桿：蜂巢鋼為角隅＋螺桿支承之連續梁（已列於主墊條）；角隅斜拉螺桿＝兩向端部反力合力，矩形連接器＝單向端部反力
      const qh = t.force / t.width, RT = qh * o.L.cornerRw.T, RE = qh * o.L.cornerRw.R;
      if (t.capacity) {
        const rT = RT / t.capacity;
        html += `<tr><td>角隅斜拉螺桿<br><span class="sub-cell">${t.label}</span></td><td>T = √(R<sub>X</sub>² + R<sub>Y</sub>²)<br><span class="sub-cell">兩向蜂巢鋼端部（角隅）支點反力，依連續梁分析</span></td>
          <td colspan="5">T = ${fmt(RT, 2)} kN / 容許 ${fmt(t.capacity, 1)} kN　${pct(rT)}</td><td>—</td><td>${TAG[st(rT)]}</td></tr>`;
        items.push({ label: '角隅斜拉螺桿', ratio: rT, status: st(rT), ctrl: '拉力' });
      }
      const Rcap = (4 * 303 * 198) / 1000, rC = RE / Rcap;
      html += `<tr><td>矩形連接器<br><span class="sub-cell">L 型直角接頭</span></td><td>螺栓拉力 R = 端部支點反力<br><span class="sub-cell">每面 4 組 5/8" A325，F<sub>t</sub> = 303 MPa</span></td>
        <td colspan="5">R = ${fmt(RE, 2)} kN / 容許 ${fmt(Rcap, 1)} kN　${pct(rC)}</td><td>—</td><td>${TAG[st(rC)]}</td></tr>`;
      items.push({ label: '矩形連接器', ratio: rC, status: st(rC), ctrl: '螺栓拉力' });
      const pm = res.members.find((m) => m.key === 'primary') || res.members.find((m) => m.label === '主墊條');
      const A = o.primary.A || 0;
      if (pm && A > 0) {
        const Ta = (0.6 * (o.primary.Fy || 245) * A) / 1000, rT = pm.rb + RE / Ta;
        html += `<tr><td>主墊條 軸拉＋彎矩<br><span class="sub-cell">相鄰面端部反力為軸拉</span></td><td>N/T<sub>a</sub> + M/M<sub>a</sub><br><span class="sub-cell">T<sub>a</sub> = 0.6F<sub>y</sub>·A = ${fmt(Ta, 1)} kN</span></td>
          <td colspan="5">${fmt(RE / Ta, 3)} + ${fmt(pm.rb, 3)} = ${pct(rT)}</td><td>—</td><td>${TAG[st(rT)]}</td></tr>`;
        items.push({ label: '主墊條軸拉＋彎矩', ratio: rT, status: st(rT), ctrl: '組合' });
      }
    } else if (o.L.corner && o.L.tieDir) {
      // L 型＋單向補穿柱螺桿：短邊蜂巢鋼（角隅支點單跨）、角隅斜拉螺桿（兩面端部反力合力）、矩形連接器、蜂巢鋼軸拉＋彎矩
      const Lc = o.L.s3act, Ls = o.L.shortSpan, cp = o.cases.primary;
      const wS = cp.q / 1000 * cp.trib, sb = D.checkBeam(wS, Ls, o.primary, D.SUPPORT.simple, o.deflSteel);
      const rS = Math.max(sb.rb, sb.rv, sb.rd);
      html += `<tr><td>短邊主墊條<br><span class="sub-cell">${cp.label}，角隅支點單跨簡支</span></td><td>${o.primary.name}</td><td>${fmt(Ls, 0)}</td><td>${fmt(wS, 2)}</td>
        <td>${fmt(sb.bend.act, 2)} / ${fmt(sb.bend.allow, 2)} ${sb.bend.unit}<br>${pct(sb.rb)}</td><td>${fmt(sb.shear.act, 2)} / ${fmt(sb.shear.allow, 2)} ${sb.shear.unit}<br>${pct(sb.rv)}</td>
        <td>${fmt(sb.delta, 2)} / ${fmt(sb.deltaAllow, 2)} mm<br>${pct(sb.rd)}</td><td>${fmt(sb.Lmax, 0)}</td><td>${TAG[st(rS)]}</td></tr>`;
      items.push({ label: '短邊主墊條', ratio: rS, status: st(rS), ctrl: [['彎矩', sb.rb], ['剪力', sb.rv], ['撓度', sb.rd]].reduce((a, b) => (b[1] > a[1] ? b : a))[0] });
      const qh = t.force / t.width; // kN/mm（p·h）
      const RL = 0.5 * qh * Lc, RS = 0.5 * qh * Ls, T = Math.hypot(RL, RS);
      if (t.capacity) {
        const rT = T / t.capacity;
        html += `<tr><td>角隅斜拉螺桿<br><span class="sub-cell">${t.label}</span></td><td>T = √(R<sub>L</sub>² + R<sub>S</sub>²)<br><span class="sub-cell">R<sub>L</sub> = ½·p·h·${fmt(Lc, 0)}、R<sub>S</sub> = ½·p·h·${fmt(Ls, 0)}</span></td>
          <td colspan="5">R<sub>L</sub> = ${fmt(RL, 2)}、R<sub>S</sub> = ${fmt(RS, 2)} → T = ${fmt(T, 2)} kN / 容許 ${fmt(t.capacity, 1)} kN　${pct(rT)}</td><td>—</td><td>${TAG[st(rT)]}</td></tr>`;
        items.push({ label: '角隅斜拉螺桿', ratio: rT, status: st(rT), ctrl: '拉力' });
      }
      const Rcap = (4 * 303 * 198) / 1000, R = Math.max(RL, RS), rC = R / Rcap;
      html += `<tr><td>矩形連接器<br><span class="sub-cell">L 型直角接頭</span></td><td>螺栓拉力 R = max(R<sub>L</sub>, R<sub>S</sub>)<br><span class="sub-cell">每面 4 組 5/8" A325，F<sub>t</sub> = 303 MPa</span></td>
        <td colspan="5">R = ${fmt(R, 2)} kN / 容許 ${fmt(Rcap, 1)} kN　${pct(rC)}</td><td>—</td><td>${TAG[st(rC)]}</td></tr>`;
      items.push({ label: '矩形連接器', ratio: rC, status: st(rC), ctrl: '螺栓拉力' });
      const pm = res.members.find((m) => m.key === 'primary') || res.members.find((m) => m.label === '主墊條');
      const A = o.primary.A || 0;
      if (pm && A > 0) {
        const Ta = (0.6 * (o.primary.Fy || 245) * A) / 1000, c1 = pm.rb + RS / Ta, c2 = sb.rb + RL / Ta, rT = Math.max(c1, c2);
        html += `<tr><td>主墊條 軸拉＋彎矩<br><span class="sub-cell">相鄰面端部反力為軸拉</span></td><td>N/T<sub>a</sub> + M/M<sub>a</sub><br><span class="sub-cell">T<sub>a</sub> = 0.6F<sub>y</sub>·A = ${fmt(Ta, 1)} kN（A = ${A} mm²，型錄淨斷面）</span></td>
          <td colspan="5">長邊 ${fmt(RS / Ta, 3)} + ${fmt(pm.rb, 3)}；短邊 ${fmt(RL / Ta, 3)} + ${fmt(sb.rb, 3)} → ${pct(rT)}</td><td>—</td><td>${TAG[st(rT)]}</td></tr>`;
        items.push({ label: '主墊條軸拉＋彎矩', ratio: rT, status: st(rT), ctrl: '組合' });
      }
    }
    $('designRows').innerHTML = html;

    const overall = worst(items.map((x) => x.status));
    const badge = $('designBadge');
    badge.textContent = OVERALL[overall];
    badge.className = `badge ${overall}`;

    const notes = [`設計側壓力 P = ${fmt(o.pd, 2)} kPa；間距採配置圖之實際最大值：s₁ = ${fmt(o.L.s1act, 0)}、s₂ = ${fmt(o.L.s2act, 0)}、s₃ = ${fmt(o.L.s3act, 0)} mm${o.L.s1graded ? '；上頂樑依側壓分段配置，合板、上頂樑各取 p·s² 及 p·負擔寬度最大之列檢核' : ''}。`];
    res.members.filter((m) => !m.ok).forEach((m) => notes.push(`${m.label}不足：跨距須 ≤ ${fmt(floor10(m.Lmax), 0)} mm，或改用較大斷面。`));
    res.members.filter((m) => m.ok && m.ratio > o.warn).forEach((m) => notes.push(`⚠ ${m.label}使用率 ${fmt(m.ratio * 100, 0)}% 接近上限，建議縮小間距預留餘裕。`));
    if (t.capacity && t.ok && t.ratio > o.warn) notes.push(`⚠ 繫桿使用率 ${fmt(t.ratio * 100, 0)}% 接近上限。`);
    if (t.capacity && !t.ok) notes.push('繫桿拉力超過容許值，請縮小主墊條間距或繫桿間距，或改用較高容量之繫桿。');
    if (cornerOnly) notes.push(`L 型柱模：每層 4 支蜂巢鋼風車式排列，兩角以矩形連接器直角相接（組成 2 組 L），另兩角以斜拉桿座＋五分螺桿斜向對鎖，螺桿不穿柱。蜂巢鋼以相鄰面蜂巢鋼中心為支點之單跨簡支梁檢核（跨距 ${Math.round(o.L.s3act)} mm）；角隅斜拉螺桿拉力 = 相鄰兩面端部反力之合力 = √2 × ½·p·h·b；矩形連接器螺栓受拉 R = ½·p·h·b；蜂巢鋼另以相鄰面反力為軸拉，與彎矩組合檢核。`);
    else if (o.L.corner && o.L.tieDir === 'XY') notes.push(`L 型柱模（角隅＋雙向補穿柱螺桿，每層 X 向 ${o.L.tieX.length} 支、Y 向 ${o.L.tieY.length} 支）：各面蜂巢鋼以兩端角隅（相鄰面蜂巢鋼中心）及穿柱螺桿為支點之連續梁，依實際位置分析（載重作用於柱面寬，最大跨距 ${Math.round(o.L.s3act)} mm）；穿柱螺桿拉力取內支點最大反力，角隅斜拉螺桿取兩向端部反力之合力，矩形連接器取端部反力。L 型 4 支蜂巢鋼同一高度，兩向螺桿於柱內交叉，須${crossTx()}；${sleeveTx()}。`);
    else if (o.L.corner && o.L.tieDir) notes.push(`L 型柱模（角隅＋${o.L.tieDir} 向長邊面補穿柱螺桿）：長邊蜂巢鋼以角隅及穿柱螺桿為支點之連續梁（最大跨距 ${Math.round(o.L.s3act)} mm），穿柱螺桿拉力取中間支點反力 1.25·p·h·L（保守）；短邊蜂巢鋼以角隅為支點之單跨簡支梁（跨距 ${Math.round(o.L.shortSpan)} mm）；角隅斜拉螺桿拉力 = 長、短邊端部反力（各取 ½·p·h·L，保守）之合力；矩形連接器螺栓受拉取兩者大值；蜂巢鋼另以相鄰面反力為軸拉，與彎矩組合檢核。`);
    else if (o.L.corner) notes.push('L 型柱模（已補穿柱螺桿）：蜂巢鋼以穿柱螺桿為支點檢核；角隅斜拉螺桿與矩形連接器僅承受邊跨反力，照常配置。');
    else if (!o.c.isWall) notes.push('柱模：主墊條（柱箍）為兩端繫桿支承之單跨，以簡支梁檢核，每支繫桿承受柱箍載重之一半。');
    if (o.primary.joint) notes.push('蜂巢鋼有續接：主墊條本體以全斷面容許彎矩 26.8 kN·m、容許剪力 Aw·Fv = 14.2 cm² × 1440 kgf/cm² = 200.5 kN 檢核；另列「續接點」一行，以繫接點容許彎矩 13.0 kN·m、容許剪力 90 kN 檢核（4 組 5/8" A325 螺栓，保守取最大彎矩、剪力；配置間距以續接點控制）。');
    if (o.c.isWall) notes.push(`牆模：上頂樑橫放、蜂巢鋼直立、螺桿沿蜂巢鋼上下排列。合板跨距 = 上頂樑列距 s₁；上頂樑跨距 = 直立蜂巢鋼間距 s₂；蜂巢鋼跨距 = 螺桿上下間距（連續梁）；牆端上頂樑懸臂 ${Math.round(o.L.bottomGap)}／${Math.round(o.L.topGap)} mm、蜂巢鋼上下端懸臂 ${Math.round(o.L.tieGapBot)}／${Math.round(o.L.tieGapTop)} mm 以懸臂檢核；螺桿拉力 = p × 上下負擔高度 × 蜂巢鋼負擔寬度。`);
    else notes.push(`次墊條端部懸臂：底部 ${Math.round(o.L.bottomGap)} mm、頂部 ${Math.round(o.L.topGap)} mm${o.L.sec.total > o.L.H ? `（上頂樑另伸出模板頂 ${o.L.sec.total - o.L.H} mm，不受力）` : ''}，取大者以懸臂檢核（M = w·a²/2、V = w·a、δ = w·a⁴/8EI ≤ 2a/${o.deflSteelRatio || 360}）；主墊條層數依「間距 ≤ 容許跨距、懸臂 ≤ 容許懸臂」取最少層數。`);
    notes.push('主墊條之次墊條集中反力以均布載重近似；繫桿拉力以負擔面積計算。');
    $('designNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');

    const prow = (label, s) => `<tr><td>${label}</td><td>${s.name}</td>
      <td>${fmt(s.I / 1e4, 1)}</td><td>${fmt(s.Z / 1e3, 2)}</td>
      <td>${s.Mallow ? `M<sub>a</sub> = ${fmt(s.Mallow / 1e6, 1)} kN·m，V<sub>a</sub> = ${s.AwS && !s.joint ? `A<sub>w</sub>·F<sub>v</sub> = ${fmt(s.AwS / 100, 2)} cm² × 1440 kgf/cm² = ` : ''}${fmt(s.Vallow / 1e3, 1)} kN`
        : `F<sub>b</sub> = ${fmt(s.Fb, 2)}，F<sub>v</sub> = ${fmt(s.Fv, s.Fv < 5 ? 3 : 1)} MPa`}</td>
      <td>${fmt(s.E, 0)}</td><td>${s.kg ? fmt(s.kg, 2) : '—'}</td></tr>`;
    $('sectionRows').innerHTML = prow('合板（每 m 寬）', o.plywood) + prow('次墊條', o.secondary) + prow('主墊條', o.primary);
    return { overall, items, res };
  }

  function renderLayout(L, o) {
    const plate = o.tieOpt && o.tieOpt.plate;
    const nutName = plate ? `盤帽 ${plate.code}` : '盤帽';
    const { c, secondary, primary, size, t } = o;
    const thkName = t === 18 ? '六分夾板' : t === 15 ? '五分夾板' : '夾板';
    const orientName = o.orient === 'vertical' ? '直放' : '橫放';
    const secPieces = L.sec.pieces.map((l) => (secondary.lengths ? `TB${l}` : l)).join('+');
    const pj = (pcs) => pcs.map((l) => (primary.lengths ? `BB${l}` : l)).join('+');
    const priPieces = L.corner ? `${pj(L.corner.beams[0].pieces)}（X）、${pj(L.corner.beams[2].pieces)}（Y）` : pj(L.pri.pieces);
    const shortName = (s) => s.name.replace(/（.*）/, '');
    const names = {
      ply: [`${thkName} t=${t}`, `${size.w}×${size.l}（${orientName}）`],
      sec: [`次墊條 ${shortName(secondary)}`, L.s1graded ? `間距 ${s1Tx(L).replace(/^列距依側壓分段 |，下密上疏$/g, '')}` : `間距 ≤ ${Math.round(L.s1act)}`, `長 ${secPieces}`],
      pri: [`主墊條 ${shortName(primary)}`, `間距 ≤ ${Math.round(L.s2act)}`, `長 ${priPieces}`],
      nut: o.tieOpt && o.tieOpt.plate ? [`盤帽 ${o.tieOpt.plate.code}`, `${o.tieOpt.thread} Ø${o.tieOpt.dia}`] : ['盤帽／螺帽'],
      base: ['斜撐底座 200×161×10t'],
      seat: ['90° 蜂巢鋼斜撐座'],
      cornerRod: L.corner ? [`角隅斜拉螺桿${o.tieOpt ? ` ${o.tieOpt.code} Ø${o.tieOpt.dia}` : '（五分）'}`, `長約 ${L.corner.rodLen} 以上`] : null,
      joint: L.joints && L.joints.length ? [`單元續接螺桿${o.tieOpt ? ` ${o.tieOpt.code}` : ''}`, `長約 ${Math.max(...Object.keys(L.quantities.jointRods || { 0: 0 }).map(Number))} 以上`] : null,
      tie: [o.tieOpt ? `螺桿${o.tieOpt.code} Ø${o.tieOpt.dia}` : '繫桿', `長${L.oneSide ? '' : '約'} ${Math.ceil(L.tieLen / 50) * 50}`],
    };
    const dc = {
      isWall: c.isWall, B: c.B * 1000, D: c.D * 1000, prePour: Math.round((c.pre - c.lap) * 1000), Htotal: c.Htot * 1000,
      tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width, names, sleeve: $('tieSleeve').value,
    };
    // 斜撐：上端接「距底 ≥ 模板高 × 比例」之最低一層主墊條；撐不到則取可達之最高層並提示
    // 柱：接各層水平主墊條（經 90° 斜撐座）；牆：主墊條為直立蜂巢鋼，斜撐（調整器）以插銷直接接蜂巢鋼，上端高度取蜂巢鋼 Ø21 插銷孔（每 150 mm，避開加勁板／封板）
    let brace = null;
    // 施工平台高度搜尋（可傳入暫定斜撐，用來判斷斜撐是否擋到平台）
    const PFm = M.PLATFORM, platSel = $('platLv').value;
    const nLv = !c.isWall ? 0 : platSel === 'auto' ? 1 : parseInt(platSel, 10) || 0; // 柱模不提供施工平台
    const gMin = Math.max(1000, num('platGapMin') || 1800), gMax = Math.max(gMin, num('platGapMax') || 2400);
    const platLevels = (brace) => {
      const PF = PFm, platWarn = [];
          const busy = [...(L.pipeZ || []), ...(L.pipeAlt || []), ...(brace ? [brace.z, brace.lower ? brace.lower.z : -1e9] : [])];
          const cand = c.isWall
            ? L.pinZ.filter((z) => z >= 600 && L.tieZ.every((t) => Math.abs(t - z) >= 150) && busy.every((b) => Math.abs(b - z) >= 100))
            : (() => { const a = L.priZ.filter((z) => z >= 600); const b = a.filter((z) => !brace || (z !== brace.z && (!brace.lower || z !== brace.lower.z))); return b.length ? b : a; })(); // 柱：避開斜撐座所在層
          // 平台與斜撐同一排蜂巢鋼：斜撐在托架範圍（距模板 0～臂長＋50）內的高度，不可落在平台占用高度（托架下 300～立桿頂 1500）
          const deck = (z) => (c.isWall ? z : z + primary.width / 2);
          const braces = brace ? [brace, ...(brace.lower ? [brace.lower] : [])] : [];
          const clash = (z) => braces.some((b) => {
            const hi = b.z, lo = b.z - (PF.arm + 50) * (b.h / b.d), zd = deck(z);
            return hi >= zd - 300 && lo <= zd + PF.post.len;
          });
          const okZ = cand.filter((z) => !clash(z)).sort((a, b) => b - a);
          const top = cand.length ? Math.max(...cand) : 0;
          // 最上層：直立蜂巢鋼（柱：主墊條）頂部可行位置，最多下移 900；層距 1.8～2.1 m（可站立、舉手可施工），找不到時放寬至 2.4 m
          const next = (last, lo, hi) => okZ.filter((z) => z >= 600 && last - z >= lo && last - z <= hi);
          let zs = [];
          let relax = false;
          const dfs = (list) => {
            if (list.length > zs.length) zs = list.slice();
            if (list.length >= nLv) return true;
            const last = list[list.length - 1];
            const opts = relax ? next(last, gMin, gMax) : next(last, gMin, Math.min(gMax, Math.max(gMin, 2100)));
            return opts.some((z) => dfs([...list, z]));
          };
          const tops = okZ.filter((z) => z >= top - 900);
          // 先以層距 1.8～2.1 m 試所有頂層位置；都不成才放寬
          let done = tops.some((z) => dfs([z]));
          if (!done && nLv > 1) { const strict = zs; zs = []; relax = true; done = tops.some((z) => dfs([z])); if (!done && strict.length >= zs.length) zs = strict; }
          if (!done && !zs.length && okZ.length) { dfs([okZ[0]]); platWarn.push(`頂部 0.9 m 內無可設平台之高度（避開螺桿、緊結、斜撐），改設於距底 ${Math.round(zs[0])}。`); }
          if (!okZ.length) platWarn.push('找不到可設置施工平台之高度（與斜撐、螺桿或緊結衝突）。');
          else if (zs.length < nLv) platWarn.push(`只能設 ${zs.length} 層：層距須 ${fmt(gMin / 1000, 1)}～${fmt(gMax / 1000, 1)} m，最上層距頂 ≤ 0.9 m，且平台不可與斜撐、螺桿、緊結衝突；可放寬層距上限，或降低斜撐高度。`);
      return { zs, platWarn, okZ };
    };
    let bType = $('braceType').value;
    if (bType !== 'none') {
      const ang0 = Math.min(70, Math.max(40, num('braceAng') || 60)) * Math.PI / 180;
      // 水平距：空白＝依夾角；有輸入＝固定水平距，斜撐長度、夾角隨上端高度自動配合（夾角限 30°～80°）
      const dFix = num('braceD') > 0 ? num('braceD') : 0;
      const geo = (h) => (dFix ? { d: dFix, len: Math.hypot(h, dFix), ang: Math.atan2(h, dFix) } : { d: h / Math.tan(ang0), len: h / Math.sin(ang0), ang: ang0 });
      const angOk = (a) => a >= 30 * Math.PI / 180 - 1e-9 && a <= 80 * Math.PI / 180 + 1e-9;
      // 柱：撐 4 面或相鄰 2 面，每面 1 支（面中央）或 2 支（靠兩側，可抗扭轉）；牆：每單元 2 排（單元兩端蜂巢鋼），每排 1～2 支，單側或雙側
      let nB, braceX = null, faces = 0, per = 0, sides = 0, nSide = 0;
      if (c.isWall) {
        braceX = L.units ? L.units.flatMap((u) => (u.bbX.length > 1 ? [u.bbX[0], u.bbX[u.bbX.length - 1]] : [u.bbX[0]])) : pickBraceX(L.priX, 2400);
        sides = $('braceSides').value === '2' && !L.oneSide ? 2 : 1;
        nSide = braceX.length; nB = nSide * sides;
      } else {
        faces = $('braceFaces').value === '2' ? 2 : 4;
        const pv = $('bracePer').value;
        per = pv === 'auto' ? (Math.max(c.B, c.D) >= 1 - 1e-9 || L.H >= 6000 ? 2 : 1) : (pv === '2' ? 2 : 1);
        nB = faces * per;
      }
      const ratio = 0.5; // 斜撐上端高度 ≥ 模板高 50%（固定）
      const AD = M.BB_ADJUSTER, BBL = M.SUCOOT.BaseBeam.lengths;
      const range = (ty) => (ty === 'bb' ? [BBL[0] + 2 * AD.min, 3 * BBL[BBL.length - 1] + 2 * AD.max] : [M.BRACES[0].min, M.BRACES[M.BRACES.length - 1].max]);
      const base = 100; // 斜撐底座插銷高
      const zTarget = ratio * L.H;
      const zsAll = c.isWall ? (L.pinZ.length ? L.pinZ.filter((z) => z >= 300 && z <= L.H - 150) : Array.from({ length: Math.floor((L.H - 150) / 100) - 2 }, (_, i) => (i + 3) * 100)) : L.priZ;
      const candOf = (ty, zs) => { const [lo, hi] = range(ty); return zs.map((z) => ({ z, h: dc.prePour + z - base })).map((x) => ({ ...x, ...geo(x.h) })).filter((x) => x.len <= hi && x.len >= lo && angOk(x.ang)); };
      const pick = (ty) => {
        const cand = candOf(ty, zsAll);
        if (!cand.length) return null;
        const ok = cand.find((x) => x.z >= zTarget - 1);
        const top = ok || cand[cand.length - 1];
        return { top, reach: !!ok };
      };
      const Fy = 247, Es = 2.1e6 * M.KGF; // 鋼管／調整器材料固定：Fy 2520 kgf/cm²（247 MPa）、E 2.1×10⁶ kgf/cm²
      // 依上端位置與型式組成斜撐（蜂巢鋼 1～3 支＋調整器，或可調斜撐桿），回傳容量
      const build = (top, ty) => {
        const b = { type: ty, z: top.z, h: top.h, len: top.len, d: top.d, ang: Math.round(top.ang * 180 / Math.PI), angR: top.ang };
        if (ty === 'bb') {
          const mid = AD.min + AD.max;
          const combos = BBL.map((l) => [l]).concat(BBL.flatMap((x, i) => BBL.slice(i).map((y) => [y, x])),
            BBL.flatMap((x, i) => BBL.slice(i).flatMap((y, j) => BBL.slice(i + j).map((w) => [w, y, x]))));
          const sum = (q) => q.reduce((x, y) => x + y, 0);
          const fit = combos.filter((q) => { const r = top.len - sum(q); return r >= 2 * AD.min && r <= 2 * AD.max; });
          const best = fit.reduce((a, q) => { const sa = sum(a), sq = sum(q);
            return (q.length < a.length || (q.length === a.length && Math.abs(top.len - sq - mid) < Math.abs(top.len - sa - mid))) ? q : a; });
          b.bbPieces = best; b.bbLen = sum(best); b.adjLen = (top.len - b.bbLen) / 2;
          b.cap = D.braceCapacity({ type: 'bb', L: top.len, bb: M.SUCOOT.BaseBeam, adj: AD, adjLen: b.adjLen, Fy, E: Es });
          const bbTxt = best.map((l) => `BB${l}`).join('+');
          b.label = `蜂巢鋼斜撐 ${bbTxt}＋調整器×2`;
          b.partTxt = `蜂巢鋼 ${bbTxt}${best.length > 1 ? `（續接 ${best.length - 1} 處，每處 4 組 ${M.BASEBEAM_SPLICE.spec}）` : ''} 兩端各接蜂巢鋼調整器（各伸長約 ${Math.round(b.adjLen)} mm，可調 ${AD.min}～${AD.max}），每端 ${AD.bolts} 組 ${AD.boltSpec}`;
        } else {
          b.model = M.BRACES.find((m) => top.len >= m.min && top.len <= m.max);
          b.cap = D.braceCapacity({ type: 'adj', L: top.len, model: b.model, Fy, E: Es });
          b.label = `可調斜撐桿 ${b.model.tube}`;
          b.partTxt = `可調斜撐桿 ${b.model.tube}（${b.model.min / 1000}～${b.model.max / 1000} m）`;
        }
        return b;
      };
      let sel;
      const autoType = bType === 'auto';
      if (bType === 'auto') { sel = pick('adj'); bType = sel && sel.reach ? 'adj' : 'bb'; if (bType === 'bb') sel = pick('bb'); } else sel = pick(bType);
      const [minL, maxL] = range(bType);
      const lvl = (z) => L.priZ.indexOf(z) + 1;
      const where0 = (z) => (c.isWall ? `上端以插銷接直立蜂巢鋼 Ø21 孔，距底 ${Math.round(z)}` : `上端接第 ${lvl(z)} 層主墊條（距底 ${Math.round(z)}`);
      let typeName = bType === 'bb' ? '蜂巢鋼斜撐' : '可調斜撐桿';
      if (sel) {
        let top = sel.top;
        brace = { ...build(top, bType), n: nB, wall: c.isWall, x: braceX, faces, per, sides, nSide, perRow: 1 };
        // 設計荷重：斜撐僅調整垂直度、抵抗風力與施工側推力（混凝土側壓由螺桿承受）→ 側向力 q（kN/m，作用於模板頂）× 每支負擔寬度，
        // 對底座插銷取力矩：H = q·b·h頂 / h撐，軸力 P = H / cosθ；另可輸入指定設計軸力 P0（取代）。容許軸力依 AISC-ASD89 計算
        const P0 = Math.max(0, num('braceP0') || 0), qv = num('braceQ'), qH = Number.isFinite(qv) ? Math.max(0, qv) : 1.5;
        const bTrib = c.isWall ? (c.B * 1000) / Math.max(1, nSide) : (Math.max(c.B, c.D) * 1000) / Math.max(1, per);
        const hTop = dc.prePour + L.H - base;
        const chk1 = (b) => {
          const H = qH * bTrib / 1000 * hTop / Math.max(1, b.h), PL = H / Math.cos(b.angR);
          const P = P0 > 0 ? P0 : PL;
          return { P, P0, PL, H, qH, bTrib, hTop, hB: b.h, E: Es, Pa: b.cap.Pa, ratio: b.cap.Pa > 0 ? P / b.cap.Pa : 0, cap: b.cap, Fy };
        };
        brace.check = chk1(brace);
        // 自動型式：可調斜撐桿檢核不過（> 100%）改用蜂巢鋼斜撐
        let swTxt = '';
        if (autoType && bType === 'adj' && brace.check.ratio > 1) {
          const sb = pick('bb');
          if (sb && sb.reach) {
            const r0 = brace.check.ratio;
            sel = sb; top = sb.top; bType = 'bb'; typeName = '蜂巢鋼斜撐';
            brace = { ...build(top, 'bb'), n: nB, wall: c.isWall, x: braceX, faces, per, sides, nSide, perRow: 1 };
            brace.check = chk1(brace);
            swTxt = `（可調斜撐桿檢核 ${fmt(r0 * 100, 0)}% 不過，改用蜂巢鋼斜撐）`;
          }
        }
        // 牆：每排可選 2 支（下支約於上支高度一半），兩支各以全部側向力檢核（保守）
        const rowSel = $('braceRowN').value;
        const want2 = c.isWall && rowSel === '2';
        let lowTxt = '';
        if (want2) {
          const zs2 = zsAll.filter((z) => z <= top.z - 1500);
          const tgt = top.z / 2;
          const near = (ty) => candOf(ty, zs2).sort((a, b) => Math.abs(a.z - tgt) - Math.abs(b.z - tgt))[0];
          // 下支型式：可調斜撐桿檢核 OK 則用，否則改蜂巢鋼斜撐
          const opts = ['adj', 'bb'].filter((ty) => near(ty)).map((ty) => { const b = build(near(ty), ty); b.check = chk1(b); return b; });
          const lo = opts.find((b) => b.check.ratio <= 1) || opts[opts.length - 1];
          if (lo) {
            brace.lower = lo; brace.perRow = 2;
            lowTxt = `<br>下支：上端距底 ${Math.round(lo.z)}，斜撐長 ${fmt(lo.len / 1000, 2)} m、水平距 ${fmt(lo.d / 1000, 2)} m、夾角 ${lo.ang}° → ${lo.partTxt}。`;
          } else lowTxt = '<br>⚠ 找不到適用之下支斜撐高度。';
        }
        const nRow = brace.perRow;
        const head = `${c.isWall ? `${sides === 2 ? '雙側' : '單側'}，每單元 2 排（單元兩端蜂巢鋼，距左端 ${braceX.map((x) => Math.round(x)).join('、')}），每排 ${nRow} 支，共 ${nB * nRow} 支；${nRow === 2 ? '上支：' : ''}` : `${faces === 4 ? '四面' : '相鄰兩面'}，每面 ${per} 支共 ${nB} 支；`}${where0(top.z)}${c.isWall ? '（' : '，'}模板高 ${fmt(top.z / L.H * 100, 0)}%），斜撐長 ${fmt(brace.len / 1000, 2)} m、水平距 ${fmt(brace.d / 1000, 2)} m${dFix ? '（指定）' : ''}、夾角 ${brace.ang}° → `;
        let info = `${head}${brace.partTxt}${swTxt}。${lowTxt}`;
        if (!sel.reach) info += `<br>⚠ ${typeName}最長 ${fmt(maxL / 1000, 1)} m，撐不到模板高 ${fmt(ratio * 100, 0)}%（距底 ${Math.round(zTarget)}）${bType === 'adj' ? '，建議改用蜂巢鋼斜撐' : '，請調整夾角／水平距或降低高度比例'}。`;
        if (brace.angR > 75 * Math.PI / 180) info += `<br>⚠ 夾角 ${brace.ang}° 偏陡，斜撐水平分力小、軸力放大，且底座承受較大上拔／下壓，建議水平距 ≥ 上端高度 × 0.27。`;
        if (!c.isWall && faces === 2) info += '<br>⚠ 只撐相鄰兩面時，每方向僅一支斜撐，風向相反時斜撐受拉：須用可受拉之斜撐（插銷／螺栓接合），底座膨脹螺絲須檢核拉拔。';
        if (!c.isWall && per === 1 && (Math.max(c.B, c.D) >= 1 || L.H >= 6000)) info += '<br>⚠ 每面 1 支（面中央）時斜撐通過柱心，無法抵抗扭轉；面寬 ≥ 1.0 m 或模板高 ≥ 6 m 建議每面 2 支。';
        if (c.isWall && sides === 1 && L.H >= 6000) info += L.oneSide ? '<br>⚠ 單面牆模只能撐模板側，牆高 ≥ 6 m 時斜撐須可受拉且底座須檢核拉拔。' : '<br>⚠ 牆高 ≥ 6 m 只撐單側，斜撐須可受拉且底座須檢核拉拔；建議改雙側。';
        $('braceInfo').innerHTML = info;
      } else $('braceInfo').innerHTML = `無適用長度之主墊條層（${typeName}適用 ${fmt(minL / 1000, 2)}～${fmt(maxL / 1000, 2)} m），請調整夾角或水平距${dFix ? '（指定水平距時夾角限 30°～80°）' : ''}。`;
    } else $('braceInfo').innerHTML = '';
    dc.brace = brace;
    // 施工平台：牆預設直立蜂巢鋼上端 1 層（托架以六角插銷 ×1 鎖蜂巢鋼小孔，每支蜂巢鋼 1 支）；柱預設不設（托架接水平蜂巢鋼，90° 斜撐座＋插銷 ×2）
    let plat = null;
    {
      const PF = M.PLATFORM;
      if (nLv > 0) {
        const { zs, platWarn } = platLevels(brace);
        const sides = c.isWall && !L.oneSide ? ($('platSides').value === '2' ? 2 : 1) : 1;
        const faces = 0;
        const perLv = L.priX.length * sides;
        // 每段（牆：每單元每側；柱：每面）：立桿 = 托架數（每支托架 1 支，至少 2 支）、扶手 ×2、萬向活扣 = 立桿 × 扶手數、踏板 ×3；扶手、踏板長 = 單元寬（柱手動）
        const uList = c.isWall ? (L.units || [{ w: Math.round(L.Bf || c.B * 1000), n: L.priX.length }]) : [];
        // 系統模：扶手、踏板以單元配置（每單元每側；柱每面），依單元寬選制式長度
        const segLens = uList.flatMap((u) => Array(sides).fill(u.w));
        const segPosts = uList.flatMap((u) => Array(sides).fill(Math.max(PF.post.n, u.n || 0)));
        const postsLv = segPosts.reduce((a, b) => a + b, 0);
        const pMin = Math.min(...segPosts), pMax = Math.max(...segPosts), postTx = pMin === pMax ? `${pMin}` : `${pMin}～${pMax}`;
        const trib = Math.max(...segLens.map((l, i) => l / Math.max(1, (uList[Math.floor(i / sides)] || {}).n || 1)));
        plat = { bk: PF.bracket, trib, z: zs, sides, faces, perLv, n: perLv * zs.length, wall: c.isWall, arm: PF.arm, x: L.priX, segLens, segs: segLens.length * zs.length, posts: postsLv * zs.length, postTx };
        $('platInfo').innerHTML = platWarn.map((w) => `⚠ ${w}`).join('<br>'); // 行動版只顯示警示
      } else $('platInfo').innerHTML = '';
    }
    dc.plat = plat;
    const ev = DR.elevation(L, { ...dc, title: c.isWall ? '牆模立面配置圖' : `柱模立面配置圖（X 向面，面寬 ${Math.round(L.faces[0].width)}）` });
    $('elev').innerHTML = WM.wrap(ev.svg, ev.vb, wmText()); zElev.setBase(...ev.vb);
    const pv = DR.plan(L, { ...dc, title: c.isWall ? '牆模平面配置圖' : '柱模平面配置圖' });
    $('plan').innerHTML = WM.wrap(pv.svg, pv.vb, wmText()); zPlan.setBase(...pv.vb);
    const sv = DR.section(L, { ...dc, title: c.isWall ? '牆模斷面圖（切於直立蜂巢鋼）' : '柱模斷面圖（切於 X 向面中央）' });
    $('sect').innerHTML = WM.wrap(sv.svg, sv.vb, wmText()); zSect.setBase(...sv.vb);
    // PDF：立面、斷面各一頁 A4，原則同框同比例（同一 y 範圍，地面線對齊）
    {
      // 圖面頁依各案例自動取 A4 直向或橫向（可放較大者）：直向圖框 190×248、橫向 277×172 mm
      const canLand = !!(window.CSS && CSS.supports && CSS.supports('page', 'land')); // 不支援具名頁面（橫向）之瀏覽器一律直向
      const land = (w, h) => canLand && Math.min(277 / w, 172 / h) > Math.min(190 / w, 248 / h) * 1.02;
      $('planBox').classList.toggle('land', land(pv.vb[2], pv.vb[3]));
      const y0 = Math.min(ev.vb[1], sv.vb[1]), y1 = Math.max(ev.vb[1] + ev.vb[3], sv.vb[1] + sv.vb[3]);
      const half = (r) => r.vb[2] / 2; // 圖面內容置中於頁面
      // 牆很長時立面遠寬於斷面，強制同比例會讓斷面縮得很小：寬度差超過 1.6 倍時兩頁各自依圖面放大（仍同 y 中線）
      const wE = 2 * half(ev), wS = 2 * half(sv), same = Math.max(wE, wS) <= 1.6 * Math.max(Math.min(wE, wS), y1 - y0);
      const fitOf = (wList) => {
        const ld = land(Math.max(...wList), y1 - y0), A = ld ? 277 / 172 : 190 / 248;
        const Hc = Math.max(y1 - y0, ...wList.map((w) => w / A));
        return { ld, Hc, Wc: Hc * A };
      };
      const fE = fitOf(same ? [wE, wS] : [wE]), fS = same ? fE : fitOf([wS]), yc = (y0 + y1) / 2;
      $('elevBox').classList.toggle('land', fE.ld); $('sectBox').classList.toggle('land', fS.ld);
      const fit = (r, f) => [r.vb[0] + r.vb[2] / 2 - f.Wc / 2, yc - f.Hc / 2, f.Wc, f.Hc].map((v) => Math.round(v)).join(' ');
      printVb = { elev: fit(ev, fE), sect: fit(sv, fS) };
    }

    // 材料數量表
    const nQty = Math.max(1, Math.round(num('projQty') || 1));
    const items = [];
    const ply = L.quantities.plywood;
    const pieceTxt = ply.list.map((g) => `${Math.round(g.w)}×${Math.round(g.h)} × ${g.n}`).join('、');
    const cutTxt = ply.layouts.map((parts, i) => {
      const cnt = {}; parts.forEach((k) => { cnt[k] = (cnt[k] || 0) + 1; });
      return `第 ${i + 1} 張裁 ${Object.entries(cnt).map(([k, n]) => `${k}×${n}`).join('＋')}`;
    }).join('；');
    items.push({ key: `ply-${size.key}-${t}`, name: `${thkName} t=${t} mm`, spec: `${size.w}×${size.l}`, qty: ply.sheets, unit: '片',
      note: `整片 ${ply.full} 片＋裁切用 ${ply.cut} 片。所需板片：${pieceTxt}${ply.cut ? `。裁切：${cutTxt}` : ''}` });
    Object.entries(L.quantities.secondary).forEach(([l, n]) => {
      const kg = secondary.kg ? `約 ${fmt(secondary.kg * l / 1000 * n, 0)} kg` : '';
      items.push({ key: `sec-${$('secType').value}-${l}`, name: `次墊條 ${shortName(secondary)}`, spec: secondary.lengths ? `TB${l}` : `L = ${l} mm`, qty: n, unit: '支', note: kg });
    });
    Object.entries(L.quantities.primary).forEach(([l, n]) => {
      const w = primary.unitWeights ? primary.unitWeights[l] * n : (primary.kg ? primary.kg * l / 1000 * n : null);
      items.push({ key: `pri-${$('priType').value}-${Math.round(l)}`, name: `主墊條 ${shortName(primary)}`, spec: primary.lengths ? `BB${l}` : `L = ${Math.round(l)} mm`, qty: n, unit: '支', note: w ? `約 ${fmt(w, 0)} kg` : '' });
    });
    // 牆模直立蜂巢鋼懸空搭設：底端與地面間以楔木（預設）或蜂巢鋼下調整座墊高
    if (L.wall && L.bbFoot && L.bbFoot !== 'ground' && L.footGap > 0) {
      const nBB = L.priX.length * (L.oneSide ? 1 : 2);
      if (L.bbFoot === 'jack') items.push({ key: 'bbJack', name: '蜂巢鋼下調整座', spec: `墊高約 ${L.footGap} mm（規格依公司型錄）`, qty: nBB, unit: '個', note: `每支直立蜂巢鋼底端 1 個（${L.priX.length} 支 × ${L.oneSide ? 1 : 2} 面），調整模板高程` });
      else items.push({ key: 'bbWedge', name: '楔木', spec: `墊高約 ${L.footGap} mm`, qty: 'by site', unit: '', note: `現場自備；每支直立蜂巢鋼底端 1 處（${nBB} 處），對楔調整模板高程` });
    }
    if (L.splices > 0) {
      items.push({ key: 'bolt-a325-58', name: '蜂巢鋼螺栓組（主墊條續接）', spec: M.BASEBEAM_SPLICE.spec, qty: L.splices * M.BASEBEAM_SPLICE.bolts, unit: '組', note: `續接處 ${L.splices} 處 × 4 組` });
    }
    if (L.units) {
      const WP = M.WALL_UNIT_PARTS, Q = L.quantities;
      const lvTxt = `鋼管 ${L.pipeZ.length} 層，距底 ${L.pipeZ.map(Math.round).join('、')}`;
      Object.entries(Q.channel).forEach(([l, n]) => items.push({ key: `chan-${l}`, name: WP.channel.name, spec: `${WP.channel.spec} L${l}`, qty: n, unit: '支', note: `鎖於直立蜂巢鋼${L.chanBottom ? '頂端及底端' : '頂端'}封板，固定蜂巢鋼間距（吊模、移模時防位移）${+l === WP.channel.std / 2 ? `；由 L${WP.channel.std} 裁半` : ''}${L.units.some((u) => u.chans.length > 1) ? '；多支時串接，共用之蜂巢鋼封板上下兩列錯開鎖固' : ''}` }));
      items.push({ key: 'chanBolt', name: '蜂巢鋼螺栓組（槽鋼固定）', spec: WP.channel.bolt, qty: Q.chanBolts, unit: '組', note: `每支槽鋼每處（每支蜂巢鋼）${WP.channel.boltsPer} 組；串接共用之蜂巢鋼、或槽鋼內移避免伸出單元邊時，每處 1 組（封板 4 孔錯開）` });
      items.push({ key: 'clamp', name: WP.clamp.name, spec: WP.clamp.spec, qty: Q.clamps, unit: '個', note: `每層每支蜂巢鋼 1 個（鋼管串接共用之蜂巢鋼 2 個，錯開相鄰小孔），${lvTxt}（配合蜂巢鋼小孔，避開螺桿）` });
      items.push({ key: 'clampPin', name: WP.pin.name, spec: WP.pin.spec, qty: Q.pins, unit: '組', note: `每個緊結 ${WP.clamp.pins} 組` });
      Object.entries(Q.pipe).forEach(([l, n]) => items.push({ key: `pipe-${l}`, name: `${WP.pipe.name}（水平）`, spec: `${WP.pipe.spec} L${l}`, qty: n, unit: '支', note: `鎖於蜂巢鋼緊結，固定蜂巢鋼間距；每層依單元串接${+l === M.WALL_UNIT_PARTS.pipe.std / 2 ? `；由 L${M.WALL_UNIT_PARTS.pipe.std} 裁半` : ''}` }));
      if (Q.diagTotal) {
        Object.entries(Q.diag).forEach(([l, n]) => items.push({ key: `pipeDiag-${l}`, name: WP.diag.name, spec: `${WP.diag.spec} L${l}`, qty: n, unit: '支', note: '相鄰兩層水平鋼管間各 1 支，以萬向活扣鎖於水平鋼管' }));
        items.push({ key: 'swivel', name: WP.swivel.name, spec: WP.swivel.spec, qty: Q.swivel, unit: '個', note: '每支斜拉鋼管 2 個' });
      }
      if (L.unitGap > 0) items.push({ key: 'filler', name: '補板（牆長差額）', spec: `寬約 ${Math.round(L.unitGap)} mm`, qty: 'by site', unit: '', note: '夾板＋角木，現場自備' });
    }
    if (L.sec.laps.length && L.faces.some((f) => (L.wall ? f.grid.jointZ : f.grid.jointX).length)) {
      items.push({ key: 'timber', name: '角木補強', spec: '夾板接縫處', qty: 'by site', unit: '', note: '上頂樑錯開段之夾板接縫補強，現場自備' });
    }
    const tieLenR = Math.ceil(L.tieLen / 50) * 50;
    if (brace) {
      const P = M.BRACE_PARTS, n = brace.n;
      const topPins = brace.wall ? 1 : P.topPins;
      const list = brace.lower ? [[brace, '上支'], [brace.lower, '下支']] : [[brace, '']];
      // 同型號合併數量
      const add = (key, row) => { const ex = items.find((x) => x.key === key); if (ex) { ex.qty += row.qty; ex.note += `；${row.note}`; } else items.push({ key, ...row }); };
      list.forEach(([b, tg]) => {
        const where = brace.wall ? `上端距底 ${Math.round(b.z)} 直接接直立蜂巢鋼` : `上端接第 ${L.priZ.indexOf(b.z) + 1} 層主墊條`;
        const pre = tg ? `${tg}：` : '';
        if (b.type === 'bb') {
          const AD = M.BB_ADJUSTER;
          const cnt = {}; b.bbPieces.forEach((l) => { cnt[l] = (cnt[l] || 0) + 1; });
          Object.entries(cnt).forEach(([l, k]) => add(`braceBB-${l}`, { name: '蜂巢鋼斜撐（蜂巢鋼）', spec: `BB${l}`, qty: n * k, unit: '支',
            note: `${pre}每支斜撐 ${b.bbPieces.map((x) => `BB${x}`).join('+')}，長約 ${fmt(b.len / 1000, 2)} m、夾角 ${b.ang}°，${where}` }));
          add('braceAdj', { name: AD.name, spec: `Ø${AD.dia}，可調 ${AD.min}～${AD.max} mm`, qty: n * 2, unit: '支', note: `${pre}每支斜撐兩端各 1` });
          const sp = b.bbPieces.length - 1;
          add('braceBolt', { name: '蜂巢鋼螺栓組（斜撐調整器／續接）', spec: AD.boltSpec, qty: n * (2 + sp) * AD.bolts, unit: '組', note: `${pre}每端 ${AD.bolts} 組${sp ? `＋續接 ${sp} 處 × 4 組` : ''}` });
        } else {
          add(`brace-${b.model.tube}`, { name: '可調斜撐桿', spec: `${b.model.tube}，適用 ${b.model.min / 1000}～${b.model.max / 1000} m`, qty: n, unit: '支', note: `${pre}長約 ${fmt(b.len / 1000, 2)} m、夾角 ${b.ang}°，${where}` });
        }
      });
      const nAll = n * list.length;
      if (!brace.wall) items.push({ key: 'braceSeat', name: P.topSeat, spec: '扁方管 80×40×Ø21 + 二片鐵中間距 50 mm×Ø21 孔', qty: nAll, unit: '組', note: '斜撐上端' });
      items.push({ key: 'braceBase', name: '斜撐底座', spec: '200×161×10t 熱浸鍍鋅', qty: nAll, unit: '組', note: '斜撐下端，膨脹螺絲（Ø18 孔）by site' });
      items.push({ key: 'bracePin', name: P.pin, spec: '六角插銷', qty: nAll * (topPins + P.basePins), unit: '組', note: `上端 ${topPins}＋下端 ${P.basePins}／支${brace.wall ? '（牆模免 90° 斜撐座，上端直接插銷接蜂巢鋼）' : ''}` });
    }
    if (plat && plat.n) {
      const PF = M.PLATFORM, nz = plat.z.length, lvTx = `${nz} 層（距底 ${plat.z.map(Math.round).join('、')}）`;
      items.push({ key: 'plat', name: PF.name, spec: PF.spec, qty: plat.n, unit: '支', note: `${lvTx} × 每層 ${plat.perLv} 支${plat.wall ? '，鎖直立蜂巢鋼小孔' : '，接水平蜂巢鋼'}` });
      items.push({ key: 'platPin', name: `${M.BRACE_PARTS.pin}（施工平台）`, spec: '六角插銷', qty: plat.n * PF.pins, unit: '組', note: `每支平台 ${PF.pins} 組（托架–蜂巢鋼）` });
      const segTx = plat.wall ? '每單元每側每層' : '每面每層';
      items.push({ key: 'platPost', name: '鋼管（施工平台立桿）', spec: `${PF.post.spec} L${PF.post.len}`, qty: plat.posts, unit: '支', note: `${segTx} ${plat.postTx} 支（每支托架 1 支）` });
      const railC = {}, plankC = {}, sideTx = plat.wall ? '每單元每側每層' : '每面每層';
      plat.segLens.forEach((len) => {
        Object.entries(M.stdCombo(len, PF.rail.lens)).forEach(([l, k]) => { if (k) railC[l] = (railC[l] || 0) + k * nz; });
        Object.entries(M.stdCombo(len, PF.plank.lens)).forEach(([l, k]) => { if (k) plankC[l] = (plankC[l] || 0) + k * nz; });
      });
      const ws = [...new Set(plat.segLens.map(Math.round))];
      const lenTx = plat.wall ? `依單元寬 ${ws.join('／')} 配制式長度` : `長 ${ws[0]}（手動）以制式長度配置`;
      Object.entries(railC).forEach(([l, k]) => items.push({ key: `platRail-${l}`, name: '鋼管（施工平台扶手）', spec: `${PF.rail.spec} L${l}`, qty: k * PF.rail.n, unit: '支', note: `${sideTx} ${PF.rail.n} 排，${lenTx}` }));
      Object.entries(plankC).forEach(([l, k]) => items.push({ key: `platPlank-${l}`, name: '踏板（施工平台）', spec: `${PF.plank.w}×${l}×${PF.plank.t}t`, qty: k * PF.plank.n, unit: '片', note: `${sideTx} ${PF.plank.n} 排，${lenTx}` }));
      items.push({ key: 'platSwivel', name: `${M.WALL_UNIT_PARTS.swivel.name}（施工平台）`, spec: M.WALL_UNIT_PARTS.swivel.spec, qty: plat.posts * PF.rail.n, unit: '個', note: `每支立桿 ${PF.rail.n} 個，固定立桿與扶手` });
    }
    // 穿柱／穿牆螺桿做法：PVC 套管（回收）／不用套管（埋入不回收）／埋入段＋兩端可回收（內牙接頭）
    const sleeveMode = L.oneSide || (!L.wall && L.tieMode !== 'inside') ? null : $('tieSleeve').value;
    const thkGroups = L.wall ? [{ n: L.quantities.ties, T: c.D * 1000 }]
      : [{ n: (L.tieX || []).length * L.levels, T: c.D * 1000 }, { n: (L.tieY || []).length * L.levels, T: c.B * 1000 }].filter((g) => g.n > 0);
    const REC = 40; // 埋入段兩端各凹入混凝土面 40 mm（錐形塞成孔）
    if (L.oneSide) {
      items.push({ key: 'weld', name: '螺桿焊牆內鋼筋', spec: '焊接', qty: 'by site', unit: '', note: `每支螺桿內端 1 處（${L.quantities.ties} 處），焊接強度及鋼筋錨定由現場確認；螺桿埋入不回收` });
    } else if (L.wall && sleeveMode === 'pvc') {
      items.push({ key: 'pvc', name: 'PVC 套管（螺桿穿牆）', spec: `長 ${Math.round(c.D * 1000)} mm（＝牆厚）`, qty: 'by site', unit: '', note: `現場自備；參考每支螺桿 1 支（${L.quantities.ties} 支），兩端錐形止水塞，拆模後螺桿抽出回收` });
    } else if (L.tieMode === 'inside' && sleeveMode === 'pvc') {
      items.push({ key: 'pvc', name: 'PVC 套管（螺桿穿柱）', spec: L.tieDir && L.tieDir !== 'XY' ? `長 ${Math.round((L.tieDir === 'X' ? c.D : c.B) * 1000)} mm` : `長 ${Math.round(c.B * 1000)}／${Math.round(c.D * 1000)} mm`, qty: 'by site', unit: '', note: `現場自備；參考每支螺桿 1 支（${L.quantities.ties} 支），含錐形止水塞` });
    }
    if (L.quantities.ties > 0) {
      const rodNm = o.tieOpt ? `螺桿${o.tieOpt.code} ${o.tieOpt.thread} Ø${o.tieOpt.dia}` : '繫桿（含螺帽、墊板）';
      if (sleeveMode === 'coupler') {
        // 埋入段（一次性）＋兩端可回收外段，以內牙接頭連接
        const embs = {};
        thkGroups.forEach((g) => { const E = Math.floor((g.T - 2 * REC) / 50) * 50; embs[E] = embs[E] || { n: 0, T: g.T }; embs[E].n += g.n; });
        Object.entries(embs).forEach(([E, g]) => items.push({ key: `tieEmb-${E}`, name: `埋入段${rodNm}`, spec: `長 ${E} mm`, qty: g.n, unit: '支', note: `混凝土厚 ${Math.round(g.T)}，兩端各凹入 ${REC} mm；埋入不回收（一次性）` }));
        const outs = {};
        thkGroups.forEach((g) => { const E = Math.floor((g.T - 2 * REC) / 50) * 50, Lo = Math.ceil(((tieLenR - E) / 2 + 30) / 50) * 50; outs[Lo] = (outs[Lo] || 0) + 2 * g.n; });
        Object.entries(outs).forEach(([Lo, n]) => items.push({ key: `tieOut-${Lo}`, name: `可回收外段${rodNm}`, spec: `長 ${Lo} mm`, qty: n, unit: '支', note: '每支螺桿兩端各 1（旋入內牙接頭約 30 mm），拆模後拆下回收' }));
        items.push({ key: 'tieCoupler', name: '內牙接頭（連接器）', spec: o.tieOpt ? `${o.tieOpt.thread} Ø${o.tieOpt.dia}（與螺桿同牙型）` : '配繫桿', qty: 2 * L.quantities.ties, unit: '個', note: '每支螺桿兩端各 1，置於蓮霧頭內' });
        items.push({ key: 'tieCone', name: '蓮霧頭（錐形塞）', spec: o.tieOpt ? `配 ${o.tieOpt.thread} Ø${o.tieOpt.dia}` : '配繫桿', qty: 2 * L.quantities.ties, unit: '個', note: `每支螺桿兩端各 1，貼模板內側成凹孔（深約 ${REC} mm）；拆模後取出` });
        items.push({ key: 'tieRecess', name: '凹孔補平（無收縮水泥砂漿）', spec: '拆模後', qty: 'by site', unit: '', note: `每支螺桿兩端各 1 處（${2 * L.quantities.ties} 處）` });
      } else {
      items.push({ key: `tie-${$('tieType').value}`, name: o.tieOpt ? `螺桿${o.tieOpt.code} ${o.tieOpt.thread} Ø${o.tieOpt.dia}` : '繫桿（含螺帽、墊板）', spec: `長${L.oneSide ? '' : '約'} ${tieLenR} mm`, qty: L.quantities.ties, unit: '支', note: L.wall ? `直立蜂巢鋼 ${L.tiesPerLevel} 支 × 每支 ${L.levels} 支${L.oneSide ? '；外端盤帽、內端焊牆內鋼筋' : ''}` : `${L.levels} 層 × ${L.tiesPerLevel} 支` });
        if (sleeveMode) items[items.length - 1].note += sleeveMode === 'pvc' ? '；拆模後抽出回收' : '；埋入不回收（一次性耗材）';
        if (sleeveMode === 'none') items.push({ key: 'tieCut', name: '外露螺桿切除＋防鏽處理', spec: '拆模後', qty: 'by site', unit: '', note: `螺桿埋入不回收；每支兩端切除磨平（${2 * L.quantities.ties} 處），凹切後補砂漿防鏽` });
      }
      if (o.tieOpt && !plate && o.tieOpt.nutAlt) items.push({ key: `nut-${o.tieOpt.key}`, name: '螺母＋墊板', spec: o.tieOpt.nutAlt, qty: L.quantities.ties * (L.oneSide ? 1 : 2), unit: '組', note: `${L.oneSide ? '每支螺桿外端 1' : '每支螺桿兩端各 1'}，墊板 by site` });
      else items.push({ key: `platenut-${plate ? plate.code : ''}-${o.tieOpt ? o.tieOpt.thread : ''}`, name: `${nutName}（墊板＋螺帽）`, spec: o.tieOpt ? `${o.tieOpt.thread} Ø${o.tieOpt.dia}（與螺桿${o.tieOpt.code}同牙型）${plate ? `，底板 ${plate.base}` : ''}` : '配繫桿', qty: L.quantities.ties * (L.oneSide ? 1 : 2), unit: '個', note: `${L.oneSide ? '每支螺桿外端 1' : '每支螺桿兩端各 1'}${plate ? `，安全荷重 ${plate.safe.toLocaleString()} kgf` : '，規格另洽'}${L.wall ? '，壓於蜂巢鋼 50 mm 縫外側' : ''}` });
    }
    // 牆模系統單元：相鄰單元接縫以跨片續接螺桿（橫穿兩單元端部直立蜂巢鋼）＋兩端盤帽拉緊，每縫預設 3 層，每面皆計
    if (L.wall && L.units && L.units.length > 1) {
      const seams = (L.units.length - 1) * (L.oneSide ? 1 : 2), lv = Math.max(1, Math.round(num('seamLv') || 3)), len = num('seamLen') || 1200;
      items.push({ key: 'seamRod', name: '跨片續接螺桿', spec: `鋼筋牙 Ø17 長 ${len} mm`, qty: seams * lv, unit: '支', note: `單元接縫 ${L.units.length - 1} 處 × ${L.oneSide ? 1 : 2} 面 = ${seams} 縫，每縫 ${lv} 層` });
      items.push({ key: 'seamNut', name: '跨片續接盤帽 WN-92P（墊板＋螺帽）', spec: '鋼筋牙 Ø17（與續接螺桿同牙型），底板 118×118', qty: seams * lv * 2, unit: '個', note: '每支續接螺桿兩端各 1' });
    }
    // L 型柱模：矩形連接器、斜拉桿座、角隅斜拉螺桿＋盤帽
    if (L.corner) {
      const K = L.corner, nl = L.levels;
      items.push({ key: 'rectConn', name: '矩形連接器', spec: '200×200（蜂巢鋼直角轉向）', qty: K.connectors * nl, unit: '個', note: `每層 ${K.connectors} 個（2 組 L 之直角）` });
      items.push({ key: 'rectConnBolt', name: '蜂巢鋼螺栓組（矩形連接器）', spec: M.BASEBEAM_SPLICE.spec, qty: K.bolts * nl, unit: '組', note: '每個連接器每面 4 組' });
      items.push({ key: 'diagSeat', name: '斜拉桿座', spec: 'Angle Bracket：方管 60×40 L80＋底板 140.5×125×6t／直立板／三角肋板 ×2／45° 斜板 6t（全高 125）', qty: K.seats * nl, unit: '個', note: `每層 ${K.seats} 個（斜拉角每角 2 個）；插入蜂巢鋼中央縫，插銷鎖小孔（X 向距自由端 ${K.geo.dX}、Y 向 ${K.geo.dY}，避開加勁板所在小孔），螺桿穿底板長槽、直立板開口與斜板長孔，角度可微調（本配置與蜂巢鋼夾 ${K.geo.deg}°），閃封板與加勁板${K.tbShift ? `；角隅上頂樑（X 向面第 1 支）內移 ${K.tbShift} mm 讓螺桿通過` : ''}${K.rodOk ? '' : '；<span class="bom-red">螺桿淨距不足，請調整蜂巢鋼長度或角隅上頂樑位置</span>'}` });
      items.push({ key: 'diagSeatPin', name: '六角頭插銷組（斜拉桿座）', spec: '六角插銷＋髮夾', qty: K.pins * nl, unit: '組', note: '每個斜拉桿座 1 組' });
      items.push({ key: 'cornerRod', name: `角隅斜拉螺桿${o.tieOpt ? ` ${o.tieOpt.code} ${o.tieOpt.thread} Ø${o.tieOpt.dia}` : '（五分）'}`, spec: `長度不拘，夠長可鎖即可（約 ${K.rodLen} mm 以上）`, qty: K.rods * nl, unit: '支', note: `每層 ${K.rods} 支，對穿兩個斜拉桿座；連接器與斜拉角方向不拘` });
      if (K.chans) {
        items.push({ key: 'cornerChan', name: '槽鋼', spec: `75×40×5×7 L${K.chanLen}`, qty: K.chans, unit: '支', note: `直立，開口朝外：兩自由角各 2 支（鎖 X、Y 向蜂巢鋼自由端端板）＋兩矩形連接器角各 1 支，鎖每層主墊條，防移模／吊模時主墊條間距跑掉；長度涵蓋第 1～${nl} 層（距底 ${Math.round(L.priZ[0])}～${Math.round(L.priZ[nl - 1])}），依層距鑽孔` });
        items.push({ key: 'cornerChanBolt', name: '蜂巢鋼螺栓組（槽鋼固定）', spec: M.BB_BOLT, qty: K.chans * nl * K.chanBoltsPer, unit: '組', note: `每支槽鋼每層 ${K.chanBoltsPer} 組（${K.chans} 支 × ${nl} 層 × ${K.chanBoltsPer}）` });
      }
      items.push({ key: 'cornerNut', name: `${nutName}（角隅斜拉）`, spec: o.tieOpt ? `${o.tieOpt.thread} Ø${o.tieOpt.dia}（與螺桿同牙型）` : '配螺桿', qty: K.nuts * nl, unit: '個', note: '每支斜拉螺桿兩端各 1' });
    }

    // Top Beam Clip：每支上頂樑與蜂巢鋼交點 2 組；搭接段兩支上頂樑並排，各自 2 組（L 型柱模維持每交點 2 組）
    const clipN = L.quantities.beamClips || (L.secLines || 0) * (L.levels || 0) * 2;
    if (clipN) items.push({ key: 'beamClip', name: 'Top Beam Clip（上頂樑夾具）', spec: '上頂樑固定於蜂巢鋼（蜂巢鋼用）', qty: clipN, unit: '組',
      note: L.wall ? `直立蜂巢鋼與上頂樑每交點 2 組（上頂樑 ${L.secZ.length} 列 × 蜂巢鋼 ${L.priX.length} 支${L.sides === 1 || L.oneSide ? '' : ' × 兩面'} × 2）` : (() => { const per = L.secLines ? clipN / L.secLines / 2 : 0, lapX = per - (L.levels || 0); return `每支上頂樑與蜂巢鋼交點 2 組（上頂樑 ${L.secLines} 列 ×（${L.levels} 層${lapX > 0 ? `＋搭接段並排 ${lapX} 層` : ''}）× 2）`; })() });

    // 單元續接螺桿＋盤帽（系統模相鄰單元交界）
    if (L.quantities.jointRods) {
      const jr = L.quantities.jointRods, nJ = Object.values(jr).reduce((a, b) => a + b, 0);
      if (nJ) items.push({ key: 'jointRod', name: `單元續接螺桿${o.tieOpt ? ` ${o.tieOpt.code} ${o.tieOpt.thread} Ø${o.tieOpt.dia}` : ''}`, spec: `長度不拘，夠長可鎖即可（約 ${Math.max(...Object.keys(jr).map(Number))} mm 以上）`, qty: nJ, unit: '支',
        note: `相鄰單元交界 ${L.joints.length} 處${L.sides === 2 ? ' × 兩面' : ''} × 每處 ${L.linkZ.length} 支（距底 ${L.linkZ.map(Math.round).join('、')}），穿交界兩支直立蜂巢鋼大孔` });
      if (nJ) items.push({ key: 'jointNut', name: `${nutName}（單元續接）`, spec: o.tieOpt ? `${o.tieOpt.thread} Ø${o.tieOpt.dia}（與螺桿同牙型）` : '配螺桿', qty: nJ * 2, unit: '個', note: '每支續接螺桿兩端各 1' });
    }

    $('bom').innerHTML = `<thead><tr><th>材料</th><th>規格</th><th>每座數量</th><th>總數量<br>（× ${nQty} 座）</th>
      <th class="bom-note">備註</th></tr></thead><tbody>${
      items.map((it) => `<tr>
        <td>${it.name}</td><td>${it.spec}</td><td>${it.qty} ${it.unit}</td><td>${typeof it.qty === 'number' ? `<b>${it.qty * nQty}</b> ${it.unit}` : it.qty}</td>
        <td class="bom-note">${it.note}</td></tr>`).join('')}</tbody>`;

    const f0 = L.faces[0];
    const notes = L.units ? [
      `牆模系統單元：每面 ${L.unitList.map((w) => (w / 1000).toFixed(2)).join(' + ')} = ${(L.Bf / 1000).toFixed(2)} m${L.unitGap > 0 ? `，差額 ${Math.round(L.unitGap)} mm 以補板（by site）補足` : L.unitGap < 0 ? `，超出牆長 ${Math.round(-L.unitGap)} mm（牆端封頭板置於模板內）` : ''}；兩面相同。`,
      ...L.units.filter((u, i, a) => a.findIndex((v) => v.w === u.w) === i).map((u) => `${(u.w / 1000).toFixed(2)} m 單元：上頂樑 TB${u.tb} 橫放，直立蜂巢鋼 ${u.n} 支（間距 ${u.s}，上頂樑端懸臂 ${Math.round(u.cant)}），${L.chanBottom ? '頂、底端' : '頂端'}槽鋼 ${u.chans.map((c) => `L${c.len}`).join('＋') || '—'}，水平鋼管 ${u.pipes.map((c) => `L${c.len}`).join('＋') || '—'}，斜拉鋼管 ${[...new Set(u.segs[0].diags.map((d) => `L${d.len}`))].join('／') || '—'}。${u.note ? `（${u.note}）` : ''}`),
      `合板${orientName}，各單元分別配置；水平接縫（${f0.grid.jointZ.map(Math.round).join('、') || '無'} mm）處皆配置上頂樑，上頂樑共 ${L.secZ.length} 列／面（${s1Tx(L)}）。`,
      `直立蜂巢鋼每面 ${L.priX.length} 支（距左端 ${L.priX.map(Math.round).join('、')} mm），長 ${priPieces}${L.splices > 0 ? `，每支續接 ${L.splicesPerBeam} 處（${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec}）` : ''}。`,
      `螺桿沿每支蜂巢鋼 ${L.levels} 支（距底 ${L.tieZ.map(Math.round).join('、')} mm，最大間距 ${Math.round(L.s3act)}），避開上頂樑列，穿過蜂巢鋼中央 50 mm 縫，並閃過縫內焊接加勁板（${M.BASEBEAM_SLOT.stiffNote}）及續接封板（10 mm）；${L.oneSide ? `外端以${nutName}鎖固，內端焊於牆內鋼筋（焊接 by site）` : `兩端以${nutName}鎖固`}。`,
      `蜂巢鋼${L.chanBottom ? '頂端及底端' : '頂端'}封板鎖槽鋼（每處 ${M.WALL_UNIT_PARTS.channel.boltsPer} 組螺絲），並於蜂巢鋼小孔以六角插銷固定蜂巢鋼緊結、鎖水平鋼管 ${L.pipeZ.length} 層（距底 ${L.pipeZ.map(Math.round).join('、')} mm，層距 ${L.pipeGaps.slice(0, -1).map(Math.round).join('、') || '—'}，避開螺桿），相鄰兩層間各以萬向活扣鎖斜拉鋼管 1 支（預設 3.0 m，不夠長加長、水平投影超過模板寬則縮短，可手動指定），防止吊模、移模時蜂巢鋼間距位移。`,
      ...(L.unitWarn || []).map((w) => `⚠ ${w}`),
      '數量為估算值，未計損耗、轉用及牆端模。',
    ] : L.wall ? [
      `牆模配置：上頂樑（次墊條）橫放、蜂巢鋼（主墊條）直立、螺桿沿蜂巢鋼上下排列；兩面相同。`,
      `合板${orientName}，每面 ${f0.grid.cols.length} 欄 × ${f0.grid.rows.length} 列；水平接縫（${f0.grid.jointZ.map(Math.round).join('、') || '無'} mm）處皆配置上頂樑，上頂樑共 ${L.secZ.length} 列／面（${s1Tx(L)}）。`,
      f0.grid.jointX.length ? `垂直接縫位於距牆端 ${f0.grid.jointX.map(Math.round).join('、')} mm，與上頂樑正交，由各列上頂樑支承。` : '',
      L.sec.laps.length ? `上頂樑長 ${secPieces}（由左至右）。上頂樑不可對接，採並排搭接（錯開 50 mm，不在同一水平線）：搭接段距牆端 ${L.sec.laps.map((l) => `${Math.round(l.z0)}～${Math.round(l.z1)}（${Math.round(l.len)} mm）`).join('、')}，每段內有 2 支直立蜂巢鋼整寬壓住（${L.secJointX.map(Math.round).join('、')} mm）。` : '',
      L.sec.laps.length && f0.grid.jointZ.length ? '夾板水平接縫處之上頂樑錯開段，接縫未落在上頂樑上，以角木補強（by site，不計入數量）。' : '',
      `直立蜂巢鋼每面 ${L.priX.length} 支（距牆端 ${L.priX.map(Math.round).join('、')} mm，間距 ≤ ${Math.round(L.s2act)}），長 ${priPieces}${L.splices > 0 ? `，每支續接 ${L.splicesPerBeam} 處（${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec}）` : ''}。`,
      `螺桿沿每支蜂巢鋼 ${L.levels} 支（距底 ${L.tieZ.map(Math.round).join('、')} mm，最大間距 ${Math.round(L.s3act)}），避開上頂樑列，穿過蜂巢鋼中央 50 mm 縫，並閃過縫內焊接加勁板（${M.BASEBEAM_SLOT.stiffNote}）及續接封板（10 mm）：螺桿中心距板中心 ≥ 板厚/2 + 螺桿半徑 + ${M.BASEBEAM_SLOT.margin} mm；${L.oneSide ? `外端以${nutName}鎖固，內端焊於牆內鋼筋（焊接 by site）` : `兩端以${nutName}鎖固`}。`,
      '數量為估算值，未計損耗、轉用及牆端模。',
    ] : [
      `合板${orientName}，每面 ${f0.grid.cols.length} 欄 × ${f0.grid.rows.length} 列；垂直接縫（${f0.grid.jointX.map(Math.round).join('、') || '無'} mm）處皆配置次墊條。`,
      f0.grid.jointZ.length ? `水平接縫位於距底 ${f0.grid.jointZ.map(Math.round).join('、')} mm，與次墊條正交，由各支次墊條支承。` : '',
      L.sec.laps.length ? `次墊條長 ${secPieces}（由下而上）。上頂樑不可對接，採並排搭接（上段往面板中央側錯開 50 mm，不在同一垂直線）：搭接段 ${L.sec.laps.map((l) => `${Math.round(l.z0)}～${Math.round(l.z1)}（${Math.round(l.len)} mm）`).join('、')}，每段內有 2 排蜂巢鋼整寬壓住（距底 ${L.secJointZ.map(Math.round).join('、')} mm）。` : '',
      L.sec.laps.length ? '夾板垂直接縫處之上頂樑錯開段，接縫未落在上頂樑上，以角木補強（by site，不計入數量）。' : '',
      c.isWall ? '' : '柱模合板採風車式包角：每面合板包覆相鄰面一端（面寬 = 柱邊 + 板厚），四面合板、上頂樑配置相同。',
      L.corner ? `L 型柱模：每層蜂巢鋼 4 支風車式排列（長 ${L.corner.beams.map((b) => b.pieces.map((l) => 'BB' + l).join('+')).join('、')}），兩角矩形連接器、兩角斜拉桿座＋斜拉螺桿${L.tieMode === 'inside' ? '；另補穿柱螺桿' : '，螺桿不穿柱'}。` : '',
      L.tieMode === 'inside' ? `柱內繫：螺桿穿柱（${sleeveTx()}），每層 X 向 ${L.tieX.length} 支、Y 向 ${L.tieY.length} 支，蜂巢鋼以螺桿為支點（跨距 ${Math.round(L.s3act)} mm）。` : '',
      c.isWall || L.corner ? '' : (() => {
        const gap = Math.max(c.B, c.D) * 500 + t + secondary.depth - L.pri.total / 2;
        const g = gap > 0 ? `蜂巢鋼端部距相鄰面蜂巢鋼僅 ${Math.round(gap)} mm，施工誤差即可能碰觸` : '蜂巢鋼於柱角交錯重疊';
        return L.tieMode === 'inside'
          ? `柱箍：X、Y 向主墊條上下錯開 ${primary.width} mm 配置。原因：兩向穿柱螺桿若同一高度會於柱內交叉（蜂巢鋼中央縫僅 50 mm，無法於縫內錯開套管）；且${g}。`
          : `柱箍：X、Y 向主墊條上下錯開 ${primary.width} mm 配置（${g}），繫桿於鄰面次墊條外側通過。`;
      })(),
      L.splices > 0 ? `主墊條長 ${priPieces}，每支續接 ${L.splicesPerBeam} 處，以 ${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec} 螺栓鎖固端板。` : '',
      `主墊條共 ${L.levels} 層（距底 ${L.priZ.map(Math.round).join('、')} mm）。`,
      '數量為估算值，未計損耗、轉用及牆端模。',
    ].filter(Boolean);
    $('layoutNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');
    return { items, nQty, brace, plat };
  }
  // 清除舊版存於瀏覽器之單價資料
  try { localStorage.removeItem('fw-prices'); } catch (e) { /* 忽略 */ }

  // ------------------------------------------------------------ 摘要
  function renderSummary(chk, bom, L) {
    const q = (k) => bom.items.filter((x) => x.key.startsWith(k)).reduce((a, x) => a + x.qty * bom.nQty, 0);
    $('summary').innerHTML = `
      <div class="sum-status ${chk.overall}">模板檢核：${OVERALL[chk.overall]}</div>
      <div class="sum-items">${chk.items.map((x) => `<span class="chip ${x.status}">${x.label} ${fmt(x.ratio * 100, 0)}%<small>${x.ctrl}</small></span>`).join('')}</div>
      <div class="sum-qty">
        <div><b>${q('ply')}</b> 片<small>夾板</small></div>
        <div><b>${q('sec')}</b> 支<small>次墊條</small></div>
        <div><b>${q('pri')}</b> 支<small>主墊條</small></div>
        <div><b>${q('tie')}</b> 支<small>繫桿</small></div>
      </div>
      <div class="sum-spacing">${L.wall ? `上頂樑${s1Tx(L, ' mm')}・直立蜂巢鋼間距 ≤ ${Math.round(L.s2act)} mm・螺桿上下間距 ≤ ${Math.round(L.s3act)} mm（每支 ${L.levels} 支）` : `次墊條 ≤ ${Math.round(L.s1act)} mm・主墊條 ≤ ${Math.round(L.s2act)} mm（${L.levels} 層）・繫桿間距 ${Math.round(L.s3act)} mm`}${bom.nQty > 1 ? `・共 ${bom.nQty} 座` : ''}</div>
      <div class="sum-spacing">報告編號 ${reportId()}</div>`;
  }


  // 列印用輸入摘要
  function buildInputSummary() {
    const groups = [...document.querySelectorAll('#inputs fieldset')].map((fs) => {
      const rows = [];
      const seg = fs.querySelector('.segmented input:checked');
      if (seg) rows.push(['構件類型', seg.nextElementSibling.textContent]);
      const rm = fs.querySelector('input[name=rateMode]:checked');
      if (rm) rows.push(['速率輸入方式', rm.value === 'direct' ? '直接輸入' : '由時間推算']);
      fs.querySelectorAll('label').forEach((lb) => {
        if (lb.hidden || lb.closest('[hidden]') || lb.closest('.segmented') || lb.querySelector('input[type=radio]')) return;
        const el = lb.querySelector('input, select');
        if (!el) return;
        const text = (lb.querySelector('span') || lb).textContent.trim();
        let v;
        if (el.type === 'checkbox') v = el.checked ? '是' : '否';
        else if (el.tagName === 'SELECT') v = el.options[el.selectedIndex].textContent;
        else v = el.value === '' ? '—' : el.value;
        rows.push([el.type === 'checkbox' ? lb.textContent.trim() : text, v]);
      });
      const der = fs.querySelector('.derived');
      if (der) rows.push(['淨澆置高度 h (m)', $('hnet').textContent], ['模板高 (m)', $('hform').textContent]);
      return `<div class="sum-group"><div class="sum-title">${fs.querySelector('legend').textContent}</div>
        <table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table></div>`;
    });
    $('inputSummary').innerHTML = groups.join('');
  }
  window.addEventListener('beforeprint', buildInputSummary);

  // 自動計算：打字停止 400 ms 後重算；選單、勾選、離開欄位立即計算
  // 手動計算：輸入只更新表單（欄位顯示、淨澆置高度），按「輸入確定」或在欄位按 Enter 才計算、產生圖面
  let tUpd = 0;
  const updNow = () => { clearTimeout(tUpd); update(autoCalc()); };
  document.querySelectorAll('#inputs input, #inputs select').forEach((el) => {
    if (el.id === 'autoCalc') return;
    const typing = el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'radio';
    el.addEventListener('input', typing ? () => { clearTimeout(tUpd); if (autoCalc()) tUpd = setTimeout(update, 400); else update(false); } : updNow);
    el.addEventListener('change', updNow);
    if (typing) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tUpd); update(true); } });
  });
  try { const v = localStorage.getItem('fw-autoCalc'); if (v !== null) $('autoCalc').checked = v === '1'; } catch (e) { /* ignore */ }
  $('autoCalc').addEventListener('change', () => { try { localStorage.setItem('fw-autoCalc', autoCalc() ? '1' : '0'); } catch (e) { /* ignore */ } if (autoCalc() && dirty) update(true); });
  $('btnCalc').addEventListener('click', () => { clearTimeout(tUpd); update(true); });
  window.addEventListener('beforeprint', () => { if (dirty) update(true); });
  update();
})();
