(function () {
  'use strict';
  const C = window.FormworkCalc;
  const M = window.FormworkMaterials;
  const D = window.FormworkDesign;
  const LY = window.FormworkLayout;
  const DR = window.FormworkDraw;
  const WM = window.FormworkWatermark;
  WM.overlay();
  const wmText = () => {
    const n = (document.getElementById('projName') || {}).value || '';
    return `SUCOOT 實固股份有限公司${n ? ' · ' + n : ''} · ${new Date().toLocaleDateString('zh-TW')}`;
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
  const dims = { column: { width: '1.3', depth: '1.3' }, wall: { width: '6.0', depth: '0.3' } };
  let lastElement = elementType();
  document.querySelectorAll('input[name=element]').forEach((el) => el.addEventListener('change', () => {
    dims[lastElement] = { width: $('width').value, depth: $('depth').value };
    lastElement = elementType();
    $('width').value = dims[lastElement].width;
    $('depth').value = dims[lastElement].depth;
  }));

  // 縮放
  const zChart = Z.attachZoom($('chart'), $('chartTools'));
  const zElev = Z.attachZoom($('elev'), $('elevTools'));
  const zPlan = Z.attachZoom($('plan'), $('planTools'));

  // PDF
  $('btnPdf').addEventListener('click', () => window.print());
  window.addEventListener('beforeprint', () => {
    $('printDate').textContent = `列印日期：${new Date().toLocaleDateString('zh-TW')}`;
    const info = [['工程', 'projName'], ['客戶', 'projClient'], ['構件', 'projItem'], ['', 'projCompany']]
      .map(([k, id]) => ($(id).value.trim() ? (k ? `${k}：${$(id).value.trim()}` : $(id).value.trim()) : '')).filter(Boolean);
    $('printInfo').textContent = info.join('　');
    [zChart, zElev, zPlan].forEach((z) => z.reset());
  });

  // ------------------------------------------------------------ 主流程
  function clearAll(msg) {
    const e = $('errors'); e.hidden = false; e.innerHTML = msg;
    ['pmax', 'pmaxTf', 'governs', 'formulaUsed'].forEach((id) => { $(id).textContent = id.startsWith('pmax') ? '—' : ''; });
    ['summary', 'detail', 'notes', 'chart', 'elev', 'plan', 'bom', 'layoutNotes', 'designRows', 'designNotes', 'sectionRows'].forEach((id) => { $(id).innerHTML = ''; });
    $('designBadge').textContent = ''; $('designBadge').className = 'badge';
  }

  function update() {
    const element = elementType();
    const isWall = element === 'wall';
    $('widthLabel').textContent = isWall ? '牆長 L (m)' : '柱寬 B (m)';
    $('depthLabel').textContent = isWall ? '牆厚 t (m)' : '柱深 D (m)';
    $('s3Row').hidden = !isWall;
    const mode = document.querySelector('input[name=rateMode]:checked').value;
    $('rateDirect').hidden = mode !== 'direct';
    $('rateTime').hidden = mode !== 'time';
    $('s1').disabled = $('s1auto').checked;
    $('s2').disabled = $('s2auto').checked;
    $('s2round').disabled = !$('s2auto').checked;

    const B = num('width'), Dd = num('depth');
    const Htot = num('htotal'), pre = num('prepour') || 0;
    const h = Htot - pre;
    $('hnet').textContent = fmt(h, 2);
    const errs = [];
    if (!(B > 0) || !(Dd > 0)) errs.push('結構尺寸須大於 0');
    if (!(h > 0)) errs.push('淨澆置高度須大於 0（全高度須大於預澆置高度）');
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
    renderDesign(r, { factor, B, D: Dd, h, Htot, pre, isWall, element });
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
    const coefPri = c.isWall ? coef : D.SUPPORT.simple;
    const deflPly = { ratio: num('plyDeflRatio') || 0, abs: num('plyDeflAbs') || 0 };
    const deflSteel = { ratio: num('stDeflRatio') || 0, abs: num('stDeflAbs') || 0 };
    const target = Math.min(1, Math.max(0.5, (num('warnPct') || 90) / 100)); // 自動間距目標使用率 = 警示門檻
    document.querySelectorAll('.warnPctTxt').forEach((e) => { e.textContent = Math.round(target * 100); });
    const steel = { Fy: num('steelFy'), E: num('steelE') };
    const tieOpt = M.TIE_RODS.find((x) => x.key === $('tieType').value);
    $('tieCapRow').hidden = !!tieOpt;
    const tieCap = tieOpt ? tieOpt.safeKN : num('tieCap');
    $('tieInfo').innerHTML = tieOpt
      ? `安全荷重 ${tieOpt.safeKgf.toLocaleString()} kgf = ${fmt(tieOpt.safeKN, 1)} kN${tieOpt.byNut ? `（受 WN-95 螺帽控制，螺桿 ${tieOpt.rod.toLocaleString()} kgf）` : ''}`
      : '';
    const tieShare = c.isWall ? 1 : 0.5;

    // 合板
    const t = parseFloat($('plyThk').value);
    const orient = $('plyOrient').value;
    const dir = orient === 'vertical' ? '90' : '0';
    const allow = M.plywoodAllowable(t, $('plyGrade').value, dir, $('plyTerm').value);
    const plywood = M.plywoodSection(t, allow);
    $('plyAllow').innerHTML = `跨距與面板纖維${dir === '90' ? '垂直（弱向）' : '平行（強向）'}；
      ${$('plyTerm').value === 'long' ? '長期' : '短期'} F<sub>b</sub> = ${allow.FbKgf} kgf/cm² = ${fmt(allow.Fb)} MPa，
      F<sub>v</sub> = ${allow.FvKgf} kgf/cm² = ${fmt(allow.Fv, 3)} MPa，E = ${fmt(allow.EKgf / 1000, 0)}×10³ kgf/cm² = ${fmt(allow.E, 0)} MPa`;

    const secOpt = M.SECONDARY_OPTIONS.find((o) => o.key === $('secType').value);
    const priOpt = M.PRIMARY_OPTIONS.find((o) => o.key === $('priType').value);
    const secondary = M.steelSection(secOpt, { steel, thickness: parseFloat($('secThk').value) });
    let primary = M.steelSection(priOpt, { steel });
    const size = M.PLYWOOD_SIZES.find((s) => s.key === $('plySize').value);

    // 次墊條最大間距
    let s1max = $('s1auto').checked ? floor10(D.maxSpan(plywood, (q * plywood.b) / target, coef, deflPly)) : num('s1');
    s1max = Math.max(50, s1max || 0);
    if ($('s1auto').checked) $('s1').value = s1max;

    // 次墊條端部容許懸臂（以警示門檻控制）
    const aMax = Math.max(100, floor10(D.maxSpan(secondary, (q * s1max) / target, D.SUPPORT.cantilever, D.cantDefl(deflSteel))));
    const base = {
      element: c.element, B: c.B * 1000, D: c.D * 1000, H: Math.round(c.h * 1000),
      sheet: size, orient, tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width,
      s1max, s3max: num('s3') || 1200, aMax, botMin: num('botMin') || 0, botMax: num('botMax') || Infinity,
      secLengths: secondary.lengths || null, priLengths: primary.lengths || null,
    };
    // 第一次配置：取得實際次墊條間距、主墊條跨距與續接
    const L1 = LY.computeLayout({ ...base, s2max: num('s2') || 600 });
    if (L1.splicesPerBeam > 0 && primary.maker) primary = M.steelSection(priOpt, { steel, joint: true });

    // 主墊條最大間距
    let s2max;
    const lim = [];
    if ($('s2auto').checked) {
      const a = D.maxSpan(secondary, (q * L1.s1act) / target, coef, deflSteel);
      const b = (D.maxLoad(primary, L1.s3act, coefPri, deflSteel) * target) / q;
      lim.push(['次墊條', a], ['主墊條', b]);
      if (tieCap > 0) lim.push(['繫桿', (target * tieCap * 1000) / (tieShare * q * L1.s3act)]);
      const unit = parseFloat($('s2round').value) || 100;
      s2max = Math.floor(Math.min(...lim.map((x) => x[1])) / unit) * unit;
      $('s2').value = s2max;
    } else s2max = num('s2');
    s2max = Math.max(100, s2max || 0);
    $('priHint').innerHTML = (lim.length
      ? `自動間距由${lim.reduce((m, x) => (x[1] < m[1] ? x : m))[0]}控制（${lim.map((x) => `${x[0]} ${Math.floor(x[1])}`).join('、')} mm）。`
      : '') + `間距上限 ${s2max} mm，實際依配置等分；次墊條端部容許懸臂 ${aMax} mm（檢核反算）。`;

    // 端層主墊條負擔寬度 = 懸臂 + 半跨，不得超過主墊條／繫桿可負擔寬度
    const triCap = Math.min((D.maxLoad(primary, L1.s3act, coefPri, deflSteel) * target) / q,
      tieCap > 0 ? (target * tieCap * 1000) / (tieShare * q * L1.s3act) : Infinity);
    base.aMax = Math.max(100, Math.min(aMax, floor10(triCap - s2max / 2)));
    const L = LY.computeLayout({ ...base, s2max });
    if (base.aMax < aMax) $('priHint').innerHTML += `端部懸臂另受端層主墊條負擔寬度限制，取 ${base.aMax} mm。`;

    const res = D.designFormwork({
      pressure: r.pmax * c.factor, plywood, secondary, primary,
      s1: L.s1act, s2: L.s2act, s3: L.s3act, cantilever: Math.max(L.bottomGap, L.topGap), trib2: L.tribMax,
      support: $('support').value, deflPly, deflSteel,
      tieCapacity: tieCap > 0 ? tieCap : 0,
      primarySupport: c.isWall ? undefined : 'simple', tieShare,
    });
    if (!res.ok) {
      $('designErrors').hidden = false; $('designErrors').innerHTML = res.errors.map((e) => `• ${e}`).join('<br>');
      return;
    }
    $('designErrors').hidden = true;
    const chk = renderChecks(res, { plywood, secondary, primary, L, c, size, pd: r.pmax * c.factor, q, tieOpt, warn: target, deflSteelRatio: deflSteel.ratio });
    const bom = renderLayout(L, { plywood, secondary, primary, c, size, t, orient, tieOpt });
    renderSummary(chk, bom, L);
  }

  function renderChecks(res, o) {
    const st = (ratio) => statusOf(ratio, o.warn);
    const dp = (x) => (x.unit === 'MPa' && x.allow < 5 ? 3 : 2);
    const pct = (ratio) => `<span class="pct ${st(ratio)}">${fmt(ratio * 100, 0)}%</span> ${TAG[st(ratio)]}`;
    const cell = (x, ratio) => `${fmt(x.act, dp(x))} / ${fmt(x.allow, dp(x))} ${x.unit}<br>${pct(ratio)}`;
    const items = [];
    let html = res.members.map((m) => `<tr>
        <td>${m.label}<br><span class="sub-cell">${m.tribLabel}，${m.supportLabel}</span></td>
        <td>${m.sec.name}</td><td>${fmt(m.L, 0)}</td><td>${fmt(m.w, 2)}</td>
        <td>${cell(m.bend, m.rb)}</td><td>${cell(m.shear, m.rv)}</td>
        <td>${fmt(m.delta, 2)} / ${fmt(m.deltaAllow, 2)} mm <span class="sub-cell">（${deflTxt(m)}）</span><br>${pct(m.rd)}</td>
        <td>${fmt(m.Lmax, 0)}<br><span class="sub-cell">${m.Lctrl}控制</span></td>
        <td>${TAG[worst([st(m.rb), st(m.rv), st(m.rd)])]}</td></tr>`).join('');
    res.members.forEach((m) => items.push({ label: m.label, ratio: m.ratio, status: st(m.ratio),
      ctrl: [['彎矩', m.rb], ['剪力', m.rv], ['撓度', m.rd]].reduce((a, b) => (b[1] > a[1] ? b : a))[0] }));
    const t = res.tie;
    html += `<tr><td>繫桿</td><td>拉力 T = ${t.share === 1 ? '' : '½·'}P·s<sub>2</sub>·s<sub>3</sub></td>
      <td colspan="5">T = ${fmt(t.force, 2)} kN${t.capacity ? ` / 容許 ${fmt(t.capacity, 1)} kN　${pct(t.ratio)}` : '（未輸入容許拉力）'}</td>
      <td>—</td><td>${t.capacity ? TAG[st(t.ratio)] : '<span class="sub-cell">未檢核</span>'}</td></tr>`;
    if (t.capacity) items.push({ label: '繫桿', ratio: t.ratio, status: st(t.ratio), ctrl: '拉力' });
    $('designRows').innerHTML = html;

    const overall = worst(items.map((x) => x.status));
    const badge = $('designBadge');
    badge.textContent = OVERALL[overall];
    badge.className = `badge ${overall}`;

    const notes = [`設計側壓力 P = ${fmt(o.pd, 2)} kPa；間距採配置圖之實際最大值：s₁ = ${fmt(o.L.s1act, 0)}、s₂ = ${fmt(o.L.s2act, 0)}、s₃ = ${fmt(o.L.s3act, 0)} mm。`];
    res.members.filter((m) => !m.ok).forEach((m) => notes.push(`${m.label}不足：跨距須 ≤ ${fmt(floor10(m.Lmax), 0)} mm，或改用較大斷面。`));
    res.members.filter((m) => m.ok && m.ratio > o.warn).forEach((m) => notes.push(`⚠ ${m.label}使用率 ${fmt(m.ratio * 100, 0)}% 接近上限，建議縮小間距預留餘裕。`));
    if (t.capacity && t.ok && t.ratio > o.warn) notes.push(`⚠ 繫桿使用率 ${fmt(t.ratio * 100, 0)}% 接近上限。`);
    if (t.capacity && !t.ok) notes.push('繫桿拉力超過容許值，請縮小主墊條間距或繫桿間距，或改用較高容量之繫桿。');
    if (!o.c.isWall) notes.push('柱模：主墊條（柱箍）為兩端繫桿支承之單跨，以簡支梁檢核，每支繫桿承受柱箍載重之一半。');
    if (o.primary.joint) notes.push('蜂巢鋼有續接，採繫接點容許彎矩 13.0 kN·m、容許剪力 90 kN 檢核（4 組 5/8" A325 螺栓）。');
    notes.push(`次墊條端部懸臂：底部 ${Math.round(o.L.bottomGap)} mm、頂部 ${Math.round(o.L.topGap)} mm${o.L.sec.total > o.L.H ? `（上頂樑另伸出模板頂 ${o.L.sec.total - o.L.H} mm，不受力）` : ''}，取大者以懸臂檢核（M = w·a²/2、V = w·a、δ = w·a⁴/8EI ≤ 2a/${o.deflSteelRatio || 360}）；主墊條層數依「間距 ≤ 容許跨距、懸臂 ≤ 容許懸臂」取最少層數。`);
    notes.push('主墊條之次墊條集中反力以均布載重近似；繫桿拉力以負擔面積計算。');
    $('designNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');

    const prow = (label, s) => `<tr><td>${label}</td><td>${s.name}</td>
      <td>${fmt(s.I / 1e4, 1)}</td><td>${fmt(s.Z / 1e3, 2)}</td>
      <td>${s.Mallow ? `M<sub>a</sub> = ${fmt(s.Mallow / 1e6, 1)} kN·m，V<sub>a</sub> = ${fmt(s.Vallow / 1e3, 1)} kN`
        : `F<sub>b</sub> = ${fmt(s.Fb, 2)}，F<sub>v</sub> = ${fmt(s.Fv, s.Fv < 5 ? 3 : 1)} MPa`}</td>
      <td>${fmt(s.E, 0)}</td><td>${s.kg ? fmt(s.kg, 2) : '—'}</td></tr>`;
    $('sectionRows').innerHTML = prow('合板（每 m 寬）', o.plywood) + prow('次墊條', o.secondary) + prow('主墊條', o.primary);
    return { overall, items, res };
  }

  function renderLayout(L, o) {
    const { c, secondary, primary, size, t } = o;
    const thkName = t === 18 ? '六分夾板' : t === 15 ? '五分夾板' : '夾板';
    const orientName = o.orient === 'vertical' ? '直放' : '橫放';
    const secPieces = L.sec.pieces.map((l) => (secondary.lengths ? `TB${l}` : l)).join('+');
    const priPieces = L.pri.pieces.map((l) => (primary.lengths ? `BB${l}` : l)).join('+');
    const shortName = (s) => s.name.replace(/（.*）/, '');
    const names = {
      ply: [`${thkName} t=${t}`, `${size.w}×${size.l}（${orientName}）`],
      sec: [`次墊條 ${shortName(secondary)}`, `間距 ≤ ${Math.round(L.s1act)}，長 ${secPieces}`],
      pri: [`主墊條 ${shortName(primary)}`, `間距 ≤ ${Math.round(L.s2act)}，長 ${priPieces}`],
      tie: [o.tieOpt ? `螺桿${o.tieOpt.code} Ø${o.tieOpt.dia}` : '繫桿', `每層 ${L.tiesPerLevel} 支，長約 ${Math.ceil(L.tieLen / 50) * 50}`],
    };
    const dc = {
      isWall: c.isWall, B: c.B * 1000, D: c.D * 1000, prePour: Math.round(c.pre * 1000), Htotal: c.Htot * 1000,
      tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width, names,
    };
    const ev = DR.elevation(L, { ...dc, title: c.isWall ? '牆模立面配置圖' : `柱模立面配置圖（X 向面，面寬 ${Math.round(L.faces[0].width)}）` });
    $('elev').innerHTML = WM.wrap(ev.svg, ev.vb, wmText()); zElev.setBase(...ev.vb);
    const pv = DR.plan(L, { ...dc, title: c.isWall ? '牆模平面配置圖' : '柱模平面配置圖' });
    $('plan').innerHTML = WM.wrap(pv.svg, pv.vb, wmText()); zPlan.setBase(...pv.vb);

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
    if (L.splices > 0) {
      items.push({ key: 'bolt-a325-58', name: '蜂巢鋼續接螺栓', spec: M.BASEBEAM_SPLICE.spec, qty: L.splices * M.BASEBEAM_SPLICE.bolts, unit: '組', note: `續接處 ${L.splices} 處 × 4 組` });
    }
    if (L.sec.laps.length && L.faces.some((f) => f.grid.jointX.length)) {
      items.push({ key: 'timber', name: '角木補強', spec: '夾板接縫處', qty: 'by site', unit: '', note: '上頂樑錯開段之夾板接縫補強，現場自備' });
    }
    const tieLenR = Math.ceil(L.tieLen / 50) * 50;
    items.push({ key: `tie-${$('tieType').value}`, name: o.tieOpt ? `螺桿${o.tieOpt.code} Ø${o.tieOpt.dia}` : '繫桿（含螺帽、墊板）', spec: `長約 ${tieLenR} mm`, qty: L.quantities.ties, unit: '支', note: `${L.levels} 層 × ${L.tiesPerLevel} 支` });

    $('bom').innerHTML = `<thead><tr><th>材料</th><th>規格</th><th>每座數量</th><th>總數量<br>（× ${nQty} 座）</th>
      <th>備註</th></tr></thead><tbody>${
      items.map((it) => `<tr>
        <td>${it.name}</td><td>${it.spec}</td><td>${it.qty} ${it.unit}</td><td>${typeof it.qty === 'number' ? `<b>${it.qty * nQty}</b> ${it.unit}` : it.qty}</td>
        <td>${it.note}</td></tr>`).join('')}</tbody>`;

    const f0 = L.faces[0];
    const notes = [
      `合板${orientName}，每面 ${f0.grid.cols.length} 欄 × ${f0.grid.rows.length} 列；垂直接縫（${f0.grid.jointX.map(Math.round).join('、') || '無'} mm）處皆配置次墊條。`,
      f0.grid.jointZ.length ? `水平接縫位於距底 ${f0.grid.jointZ.map(Math.round).join('、')} mm，與次墊條正交，由各支次墊條支承。` : '',
      L.sec.laps.length ? `次墊條長 ${secPieces}（由下而上）。上頂樑不可對接，採並排搭接（上段往面板中央側錯開 50 mm，不在同一垂直線）：搭接段 ${L.sec.laps.map((l) => `${Math.round(l.z0)}～${Math.round(l.z1)}（${Math.round(l.len)} mm）`).join('、')}，每段內有 2 排蜂巢鋼整寬壓住（距底 ${L.secJointZ.map(Math.round).join('、')} mm）。` : '',
      L.sec.laps.length ? '夾板垂直接縫處之上頂樑錯開段，接縫未落在上頂樑上，以角木補強（by site，不計入數量）。' : '',
      c.isWall ? '' : '柱模合板採風車式包角：每面合板包覆相鄰面一端（面寬 = 柱邊 + 板厚），四面合板、上頂樑配置相同。',
      c.isWall ? '' : `柱箍：X、Y 向主墊條上下錯開 ${primary.width} mm 配置，繫桿於鄰面次墊條外側通過。`,
      L.splices > 0 ? `主墊條長 ${priPieces}，每支續接 ${L.splicesPerBeam} 處，以 ${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec} 螺栓鎖固端板。` : '',
      `主墊條共 ${L.levels} 層（距底 ${L.priZ.map(Math.round).join('、')} mm）。`,
      '數量為估算值，未計損耗、轉用及牆端模。',
    ].filter(Boolean);
    $('layoutNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');
    return { items, nQty };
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
      <div class="sum-spacing">次墊條 ≤ ${Math.round(L.s1act)} mm・主墊條 ≤ ${Math.round(L.s2act)} mm（${L.levels} 層）・繫桿間距 ${Math.round(L.s3act)} mm${bom.nQty > 1 ? `・共 ${bom.nQty} 座` : ''}</div>`;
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
      if (der) rows.push(['淨澆置高度 h (m)', $('hnet').textContent]);
      return `<div class="sum-group"><div class="sum-title">${fs.querySelector('legend').textContent}</div>
        <table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table></div>`;
    });
    $('inputSummary').innerHTML = groups.join('');
  }
  window.addEventListener('beforeprint', buildInputSummary);

  document.querySelectorAll('#inputs input, #inputs select').forEach((el) => {
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  });
  update();
})();
