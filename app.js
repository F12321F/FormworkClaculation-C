(function () {
  'use strict';
  const C = window.FormworkCalc;
  const M = window.FormworkMaterials;
  const D = window.FormworkDesign;
  const LY = window.FormworkLayout;
  const DR = window.FormworkDraw;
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
  $('tieType').value = 'BS17';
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
    [zChart, zElev, zPlan].forEach((z) => z.reset());
  });

  // ------------------------------------------------------------ 主流程
  function clearAll(msg) {
    const e = $('errors'); e.hidden = false; e.innerHTML = msg;
    ['pmax', 'pmaxTf', 'governs', 'formulaUsed'].forEach((id) => { $(id).textContent = id.startsWith('pmax') ? '—' : ''; });
    ['detail', 'notes', 'chart', 'elev', 'plan', 'bom', 'layoutNotes', 'designRows', 'designNotes', 'sectionRows'].forEach((id) => { $(id).innerHTML = ''; });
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
    $('chart').innerHTML = ch.svg;
    zChart.setBase(...ch.vb);
  }

  // ------------------------------------------------------------ 配置與檢核
  function renderDesign(r, c) {
    const q = (r.pmax * c.factor) / 1000; // N/mm²
    const coef = D.SUPPORT[$('support').value];
    const coefPri = c.isWall ? coef : D.SUPPORT.simple;
    const defl = { ratio: num('deflRatio') || 360, abs: num('deflAbs') || 0 };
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
    let s1max = $('s1auto').checked ? floor10(D.maxSpan(plywood, q * plywood.b, coef, defl)) : num('s1');
    s1max = Math.max(50, s1max || 0);
    if ($('s1auto').checked) $('s1').value = s1max;

    const base = {
      element: c.element, B: c.B * 1000, D: c.D * 1000, H: Math.round(c.h * 1000),
      sheet: size, orient, tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width,
      s1max, s3max: num('s3') || 1200,
      secLengths: secondary.lengths || null, priLengths: primary.lengths || null,
    };
    // 第一次配置：取得實際次墊條間距、主墊條跨距與續接
    const L1 = LY.computeLayout({ ...base, s2max: num('s2') || 600 });
    if (L1.splicesPerBeam > 0 && primary.maker) primary = M.steelSection(priOpt, { steel, joint: true });

    // 主墊條最大間距
    let s2max;
    const lim = [];
    if ($('s2auto').checked) {
      const a = D.maxSpan(secondary, q * L1.s1act, coef, defl);
      const b = D.maxLoad(primary, L1.s3act, coefPri, defl) / q;
      lim.push(['次墊條', a], ['主墊條', b]);
      if (tieCap > 0) lim.push(['繫桿', (tieCap * 1000) / (tieShare * q * L1.s3act)]);
      const unit = parseFloat($('s2round').value) || 100;
      s2max = Math.floor(Math.min(...lim.map((x) => x[1])) / unit) * unit;
      $('s2').value = s2max;
    } else s2max = num('s2');
    s2max = Math.max(100, s2max || 0);
    $('priHint').innerHTML = lim.length
      ? `自動間距由${lim.reduce((m, x) => (x[1] < m[1] ? x : m))[0]}控制（${lim.map((x) => `${x[0]} ${Math.floor(x[1])}`).join('、')} mm）。`
      : '';

    const L = LY.computeLayout({ ...base, s2max });

    const res = D.designFormwork({
      pressure: r.pmax * c.factor, plywood, secondary, primary,
      s1: L.s1act, s2: L.s2act, s3: L.s3act,
      support: $('support').value, defl,
      tieCapacity: tieCap > 0 ? tieCap : 0,
      primarySupport: c.isWall ? undefined : 'simple', tieShare,
    });
    if (!res.ok) {
      $('designErrors').hidden = false; $('designErrors').innerHTML = res.errors.map((e) => `• ${e}`).join('<br>');
      return;
    }
    $('designErrors').hidden = true;
    renderChecks(res, { plywood, secondary, primary, L, c, size, pd: r.pmax * c.factor, q, tieOpt });
    renderLayout(L, { plywood, secondary, primary, c, size, t, orient, tieOpt });
  }

  function renderChecks(res, o) {
    const verdict = (ok) => (ok ? '<span class="ok">OK</span>' : '<span class="ng">NG</span>');
    const dp = (x) => (x.unit === 'MPa' && x.allow < 5 ? 3 : 2);
    const cell = (x, ratio) => `${fmt(x.act, dp(x))} / ${fmt(x.allow, dp(x))} ${x.unit}<br><span class="sub-cell ${ratio > 1 ? 'ng' : ''}">${fmt(ratio * 100, 0)}%</span>`;
    let html = res.members.map((m) => `<tr>
        <td>${m.label}<br><span class="sub-cell">${m.tribLabel}，${m.supportLabel}</span></td>
        <td>${m.sec.name}</td><td>${fmt(m.L, 0)}</td><td>${fmt(m.w, 2)}</td>
        <td>${cell(m.bend, m.rb)}</td><td>${cell(m.shear, m.rv)}</td>
        <td>${fmt(m.delta, 2)} / ${fmt(m.deltaAllow, 2)}<br><span class="sub-cell ${m.rd > 1 ? 'ng' : ''}">${fmt(m.rd * 100, 0)}%</span></td>
        <td>${fmt(m.Lmax, 0)}<br><span class="sub-cell">${m.Lctrl}控制</span></td>
        <td>${verdict(m.ok)}</td></tr>`).join('');
    const t = res.tie;
    html += `<tr><td>繫桿</td><td>拉力 T = ${t.share === 1 ? '' : '½·'}P·s<sub>2</sub>·s<sub>3</sub></td>
      <td colspan="5">T = ${fmt(t.force, 2)} kN${t.capacity ? ` / 容許 ${fmt(t.capacity, 1)} kN
        <span class="sub-cell ${t.ratio > 1 ? 'ng' : ''}">（${fmt(t.ratio * 100, 0)}%）</span>` : '（未輸入容許拉力）'}</td>
      <td>—</td><td>${t.capacity ? verdict(t.ok) : '<span class="sub-cell">未檢核</span>'}</td></tr>`;
    $('designRows').innerHTML = html;

    const badge = $('designBadge');
    badge.textContent = res.allOk ? '全部 OK' : '有構件 NG';
    badge.className = `badge ${res.allOk ? 'ok' : 'ng'}`;

    const notes = [`設計側壓力 P = ${fmt(o.pd, 2)} kPa；間距採配置圖之實際最大值：s₁ = ${fmt(o.L.s1act, 0)}、s₂ = ${fmt(o.L.s2act, 0)}、s₃ = ${fmt(o.L.s3act, 0)} mm。`];
    res.members.filter((m) => !m.ok).forEach((m) => notes.push(`${m.label}不足：跨距須 ≤ ${fmt(floor10(m.Lmax), 0)} mm，或改用較大斷面。`));
    if (t.capacity && !t.ok) notes.push('繫桿拉力超過容許值，請縮小主墊條間距或繫桿間距，或改用較高容量之繫桿。');
    if (!o.c.isWall) notes.push('柱模：主墊條（柱箍）為兩端繫桿支承之單跨，以簡支梁檢核，每支繫桿承受柱箍載重之一半。');
    if (o.primary.joint) notes.push('蜂巢鋼有續接，採繫接點容許彎矩 13.0 kN·m、容許剪力 90 kN 檢核（4 組 5/8" A325 螺栓）。');
    // 次墊條端部懸臂
    const wSec = o.q * o.L.s1act;
    const aMax = Math.max(o.L.bottomGap, o.L.topGap + (o.L.sec.total - o.L.H));
    const Mc = (wSec * aMax * aMax) / 2;
    const McA = o.secondary.Mallow || o.secondary.Fb * o.secondary.Z;
    notes.push(`次墊條端部懸臂：底部 ${Math.round(o.L.bottomGap)} mm、頂部 ${Math.round(o.L.topGap)} mm（另伸出 ${o.L.sec.total - o.L.H} mm）；
      最大 M = w·a²/2 = ${fmt(Mc / 1e6, 2)} kN·m（${fmt((Mc / McA) * 100, 0)}% 容許彎矩）${Mc <= McA ? '' : '，<span class="ng">不足</span>'}。`);
    notes.push('主墊條之次墊條集中反力以均布載重近似；繫桿拉力以負擔面積計算。');
    $('designNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');

    const prow = (label, s) => `<tr><td>${label}</td><td>${s.name}</td>
      <td>${fmt(s.I / 1e4, 1)}</td><td>${fmt(s.Z / 1e3, 2)}</td>
      <td>${s.Mallow ? `M<sub>a</sub> = ${fmt(s.Mallow / 1e6, 1)} kN·m，V<sub>a</sub> = ${fmt(s.Vallow / 1e3, 1)} kN`
        : `F<sub>b</sub> = ${fmt(s.Fb, 2)}，F<sub>v</sub> = ${fmt(s.Fv, s.Fv < 5 ? 3 : 1)} MPa`}</td>
      <td>${fmt(s.E, 0)}</td><td>${s.kg ? fmt(s.kg, 2) : '—'}</td></tr>`;
    $('sectionRows').innerHTML = prow('合板（每 m 寬）', o.plywood) + prow('次墊條', o.secondary) + prow('主墊條', o.primary);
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
      tie: [o.tieOpt ? `繫桿 實固${o.tieOpt.label.replace(/（.*）/, '')}` : '繫桿', `每層 ${L.tiesPerLevel} 支，長約 ${Math.ceil(L.tieLen / 50) * 50}`],
    };
    const dc = {
      isWall: c.isWall, B: c.B * 1000, D: c.D * 1000, prePour: Math.round(c.pre * 1000), Htotal: c.Htot * 1000,
      tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width, names,
    };
    const ev = DR.elevation(L, { ...dc, title: c.isWall ? '牆模立面配置圖' : `柱模立面配置圖（X 向面，面寬 ${Math.round(L.faces[0].width)}）` });
    $('elev').innerHTML = ev.svg; zElev.setBase(...ev.vb);
    const pv = DR.plan(L, { ...dc, title: c.isWall ? '牆模平面配置圖' : '柱模平面配置圖' });
    $('plan').innerHTML = pv.svg; zPlan.setBase(...pv.vb);

    // 材料數量表
    const rows = [];
    const ply = L.quantities.plywood;
    const pieceTxt = ply.list.map((g) => `${Math.round(g.w)}×${Math.round(g.h)} × ${g.n}`).join('、');
    rows.push([`${thkName} t=${t} mm`, `${size.w}×${size.l}`, `${ply.sheets} 片`, `裁切片：${pieceTxt}`]);
    Object.entries(L.quantities.secondary).forEach(([l, n]) => {
      const kg = secondary.kg ? `約 ${fmt(secondary.kg * l / 1000 * n, 0)} kg` : '';
      rows.push([`次墊條 ${shortName(secondary)}`, secondary.lengths ? `TB${l}` : `L = ${l} mm`, `${n} 支`, kg]);
    });
    Object.entries(L.quantities.primary).forEach(([l, n]) => {
      const w = primary.unitWeights ? primary.unitWeights[l] * n : (primary.kg ? primary.kg * l / 1000 * n : null);
      rows.push([`主墊條 ${shortName(primary)}`, primary.lengths ? `BB${l}` : `L = ${Math.round(l)} mm`, `${n} 支`, w ? `約 ${fmt(w, 0)} kg` : '']);
    });
    if (L.splices > 0) {
      rows.push(['蜂巢鋼續接螺栓', M.BASEBEAM_SPLICE.spec, `${L.splices * M.BASEBEAM_SPLICE.bolts} 組`, `續接處 ${L.splices} 處 × 4 組`]);
    }
    rows.push([o.tieOpt ? `繫桿 實固${o.tieOpt.label}` : '繫桿（含螺帽、墊板）', `長約 ${Math.ceil(L.tieLen / 50) * 50} mm`, `${L.quantities.ties} 支`, `${L.levels} 層 × ${L.tiesPerLevel} 支`]);
    $('bom').innerHTML = `<thead><tr><th>材料</th><th>規格</th><th>數量</th><th>備註</th></tr></thead><tbody>${
      rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody>`;

    const f0 = L.faces[0];
    const notes = [
      `合板${orientName}，每面 ${f0.grid.cols.length} 欄 × ${f0.grid.rows.length} 列；垂直接縫（${f0.grid.jointX.map(Math.round).join('、') || '無'} mm）處皆配置次墊條。`,
      f0.grid.jointZ.length ? `水平接縫位於距底 ${f0.grid.jointZ.map(Math.round).join('、')} mm，與次墊條正交，由各支次墊條支承。` : '',
      L.secJointZ.length ? `次墊條長 ${secPieces}，接頭位於距底 ${L.secJointZ.join('、')} mm，該處配置主墊條支承。` : '',
      c.isWall ? '' : `柱箍：X、Y 向主墊條上下錯開 ${primary.width} mm 配置，繫桿於鄰面次墊條外側通過。`,
      L.splices > 0 ? `主墊條長 ${priPieces}，每支續接 ${L.splicesPerBeam} 處，以 ${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec} 螺栓鎖固端板。` : '',
      `主墊條共 ${L.levels} 層（距底 ${L.priZ.map(Math.round).join('、')} mm）。`,
      '數量為估算值，未計損耗、轉用及牆端模。',
    ].filter(Boolean);
    $('layoutNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');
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
