(function () {
  'use strict';
  const C = window.FormworkCalc;
  const $ = (id) => document.getElementById(id);
  const num = (id) => parseFloat($(id).value);
  const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
  const KPA_TO_TF = 1 / 9.80665; // kPa → tf/m²

  const GOVERNS = {
    formula: 'ACI 347 公式控制',
    minimum: '下限 30·Cw 控制',
    hydrostatic: '液壓控制',
    'hydrostatic-forced': '全液壓（使用者指定）',
    'hydrostatic-rate': '液壓（牆 R > 4.5 m/h）',
  };

  // 化學係數選單
  const sel = $('chemistry');
  Object.entries(C.CHEMISTRY).forEach(([k, v]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = `${v.label}（Cc = ${v.cc}）`;
    sel.appendChild(o);
  });

  function rateMode() {
    return document.querySelector('input[name=rateMode]:checked').value;
  }

  function elementType() {
    return document.querySelector('input[name=element]:checked').value;
  }

  function update() {
    const element = elementType();
    const isWall = element === 'wall';
    $('dimLegend').textContent = isWall ? '牆尺寸' : '柱尺寸';
    $('widthLabel').textContent = isWall ? '牆長 L (m)' : '柱寬 B (m)';
    $('depthLabel').textContent = isWall ? '牆厚 t (m)' : '柱深 D (m)';
    const mode = rateMode();
    $('rateDirect').hidden = mode !== 'direct';
    $('rateTime').hidden = mode !== 'time';

    const h = num('height');
    const rate = mode === 'direct' ? num('rate') : C.rateFromTime(h, num('minutes'));
    const factor = num('factor') > 0 ? num('factor') : 1;
    const B = num('width'), D = num('depth');

    const r = C.lateralPressure({
      element,
      height: h, rate, temp: num('temp'), density: num('density'),
      chemistry: sel.value, forceHydrostatic: $('hydro').checked,
    });

    const errBox = $('errors');
    if (!r.ok) {
      errBox.hidden = false;
      errBox.innerHTML = r.errors.map((e) => `• ${e}`).join('<br>');
      $('pmax').textContent = '—'; $('pmaxTf').textContent = '—';
      $('governs').textContent = ''; $('formulaUsed').textContent = ''; $('detail').innerHTML = ''; $('notes').innerHTML = '';
      $('chart').innerHTML = '';
      window.FormworkDesignUI.update({ result: r });
      return;
    }
    errBox.hidden = true;

    const pd = r.pmax * factor;
    $('pmax').textContent = fmt(pd);
    $('pmaxTf').textContent = fmt(pd * KPA_TO_TF);
    $('governs').textContent = GOVERNS[r.governs];
    $('formulaUsed').textContent = `採用公式：${r.formulaLabel}`;
    document.querySelectorAll('.ftable tr[data-f]').forEach((tr) => {
      tr.classList.toggle('active', tr.dataset.f === r.formulaKey);
    });

    const notes = [...r.notes];
    if (!isWall && Math.max(B, D) > 2) notes.push('柱平面尺寸大於 2 m，依 ACI 347 應視為牆，請切換為「牆模」。');
    if (isWall && B > 0 && D > 0 && Math.max(B, D) <= 2) notes.push('牆之平面尺寸皆不大於 2 m，依 ACI 347 應視為柱，請切換為「柱模」。');
    if (factor !== 1) notes.push(`下列設計值已乘以載重係數 ${factor}。`);

    const rows = [
      ['澆置速率 R', `${fmt(rate)} m/h`],
      ['單位重係數 Cw', fmt(r.Cw, 3)],
      ['化學係數 Cc', fmt(r.Cc, 1)],
      ['混凝土單位重 γ', `${fmt(r.gamma)} kN/m³`],
      ['ACI 公式值', r.formula === null ? '—（採液壓）' : `${fmt(r.formula)} kPa`],
      ['下限 30·Cw', `${fmt(r.minP)} kPa`],
      ['液壓 γ·h', `${fmt(r.hydro)} kPa`],
      ['液壓區深度 hc', `${fmt(r.hc)} m`],
      ['單位寬度合力 F', `${fmt(r.force * factor)} kN/m`],
      ['合力作用點（距底）', `${fmt(r.yBar)} m`],
    ];
    if (isWall) {
      if (B > 0) rows.push([`牆面總側推力（長 ${fmt(B)} m）`, `${fmt(r.force * factor * B)} kN`]);
      if (D > 0) rows.push([`牆端總側推力（厚 ${fmt(D)} m）`, `${fmt(r.force * factor * D)} kN`]);
    } else {
      if (B > 0) rows.push([`B 面總側推力（寬 ${fmt(B)} m）`, `${fmt(r.force * factor * B)} kN`]);
      if (D > 0) rows.push([`D 面總側推力（寬 ${fmt(D)} m）`, `${fmt(r.force * factor * D)} kN`]);
    }
    $('detail').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
    $('notes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');

    drawChart(r, h, factor);
    window.FormworkDesignUI.update({ result: r, factor, B, D, h, isWall });
  }

  function drawChart(r, h, factor) {
    const W = 360, H = 420, L = 50, R = 30, T = 30, Bm = 40;
    const pw = W - L - R, ph = H - T - Bm;
    const hydroMax = r.hydro * factor;
    const raw = Math.max(hydroMax, r.pmax * factor) || 1;
    const mag = Math.pow(10, Math.floor(Math.log10(raw / 4)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v * 4 >= raw);
    const pScale = step * 4;
    const x = (p) => L + (p / pScale) * pw;
    const y = (z) => T + (z / h) * ph;
    const pd = r.pmax * factor;
    let s = '';

    // 格線與刻度
    for (let i = 0; i <= 4; i++) {
      const p = step * i;
      s += `<line class="grid" x1="${x(p)}" y1="${T}" x2="${x(p)}" y2="${T + ph}"/>`;
      s += `<text x="${x(p)}" y="${T - 8}" text-anchor="middle">${+p.toFixed(1)}</text>`;
    }
    for (let i = 0; i <= 4; i++) {
      const z = (h / 4) * i;
      s += `<line class="grid" x1="${L}" y1="${y(z)}" x2="${L + pw}" y2="${y(z)}"/>`;
      s += `<text x="${L - 6}" y="${y(z) + 4}" text-anchor="end">${z.toFixed(1)}</text>`;
    }
    // 液壓參考線
    s += `<line class="hydro" x1="${x(0)}" y1="${y(0)}" x2="${x(hydroMax)}" y2="${y(h)}"/>`;
    // 設計側壓分佈
    s += `<polygon class="area" points="${x(0)},${y(0)} ${x(pd)},${y(r.hc)} ${x(pd)},${y(h)} ${x(0)},${y(h)}"/>`;
    // 軸
    s += `<line class="axis" x1="${L}" y1="${T}" x2="${L}" y2="${T + ph}"/>`;
    s += `<line class="axis" x1="${L}" y1="${T}" x2="${L + pw}" y2="${T}"/>`;
    s += `<text x="${L + pw / 2}" y="${H - 10}" text-anchor="middle">側壓力 (kPa)　虛線：全液壓</text>`;
    s += `<text x="14" y="${T + ph / 2}" text-anchor="middle" transform="rotate(-90 14 ${T + ph / 2})">深度 (m)</text>`;
    // 標註
    // 標籤放在分佈線右側；空間不足時改放左側（區域內）
    const right = x(pd) <= W - 110;
    const lx = right ? x(pd) + 6 : x(pd) - 6;
    const anchor = right ? 'start' : 'end';
    s += `<text x="${lx}" y="${y(r.hc) - 4}" text-anchor="${anchor}">Pmax = ${pd.toFixed(1)}</text>`;
    if (r.hc < h) s += `<text x="${lx}" y="${y(r.hc) + 14}" text-anchor="${anchor}">hc = ${r.hc.toFixed(2)} m</text>`;
    $('chart').innerHTML = s;
  }

  // 柱／牆各自記憶尺寸，切換時互換
  const dims = { column: { width: '0.8', depth: '0.8' }, wall: { width: '6.0', depth: '0.25' } };
  let lastElement = elementType();
  document.querySelectorAll('input[name=element]').forEach((el) => {
    el.addEventListener('change', () => {
      dims[lastElement] = { width: $('width').value, depth: $('depth').value };
      lastElement = elementType();
      $('width').value = dims[lastElement].width;
      $('depth').value = dims[lastElement].depth;
    });
  });

  document.querySelectorAll('#inputs input, #inputs select').forEach((el) => {
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  });
  update();
})();
