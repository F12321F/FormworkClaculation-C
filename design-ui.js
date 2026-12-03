(function () {
  'use strict';
  const M = window.FormworkMaterials;
  const D = window.FormworkDesign;
  const $ = (id) => document.getElementById(id);
  const num = (id) => parseFloat($(id).value);
  const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

  const fill = (sel, items) => {
    sel.innerHTML = '';
    items.forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v; o.textContent = t; sel.appendChild(o);
    });
  };

  // 將 label 內之文字（含 <sub>）包成單一 span，避免 flex 排版斷開
  function wrapLabels(scope) {
    scope.querySelectorAll('label').forEach((lb) => {
      if (lb.classList.contains('inline') || lb.closest('.segmented') || lb.dataset.wrapped) return;
      const span = document.createElement('span');
      [...lb.childNodes].forEach((n) => {
        if (!(n.nodeType === 1 && /^(INPUT|SELECT)$/.test(n.tagName))) span.appendChild(n);
      });
      lb.insertBefore(span, lb.firstChild);
      lb.dataset.wrapped = '1';
    });
  }

  // ---- 初始化選單 ----
  fill($('plySize'), M.PLYWOOD_SIZES.map((s) => [s.key, s.label]));
  fill($('plyThk'), M.PLYWOOD_THICKNESS.map((t) => [t, `${t} mm`]));
  $('plyFb').value = M.PLYWOOD_DEFAULT.Fb;
  $('plyFv').value = M.PLYWOOD_DEFAULT.Fv;
  $('plyE').value = M.PLYWOOD_DEFAULT.E;
  fill($('secType'), M.SECONDARY_OPTIONS.map((o) => [o.key, o.label]));
  fill($('priType'), M.PRIMARY_OPTIONS.map((o) => [o.key, o.label]));
  $('priType').value = '2C100';

  // 自訂斷面欄位
  const CUSTOM_FIELDS = [
    ['I', 'I (cm⁴)', ''], ['Z', 'Z (cm³)', ''], ['Aw', '腹板剪力面積 A<sub>w</sub> (cm²)', ''],
    ['depth', '斷面深度 (mm)', ''], ['E', 'E (MPa)', 200000], ['Fb', 'F<sub>b</sub> (MPa)', 147], ['Fv', 'F<sub>v</sub> (MPa)', 98],
  ];
  function buildCustom(prefix, depth) {
    $(`${prefix}Custom`).innerHTML = CUSTOM_FIELDS.map(([k, label, def]) => {
      const v = k === 'depth' ? (depth || '') : def;
      return `<label>${label}<input type="number" id="${prefix}C_${k}" value="${v}" step="any" min="0" placeholder="廠商資料" /></label>`;
    }).join('');
  }
  buildCustom('sec', 135);
  buildCustom('pri', '');
  wrapLabels(document);

  function readCustom(prefix) {
    const o = {};
    CUSTOM_FIELDS.forEach(([k]) => { o[k] = parseFloat($(`${prefix}C_${k}`).value); });
    return o;
  }

  function syncTubeThickness() {
    const opt = M.SECONDARY_OPTIONS.find((o) => o.key === $('secType').value);
    $('secThkRow').hidden = !opt.tube;
    $('secCustom').hidden = !opt.custom;
    if (opt.tube) {
      const prev = parseFloat($('secThk').value);
      const list = M.TUBE_THICKNESS[opt.tube];
      fill($('secThk'), list.map((t) => [t, `${t.toFixed(1)} mm`]));
      $('secThk').value = list.includes(prev) ? prev : (opt.tube === 50 ? 2.3 : 3.2);
    }
  }
  syncTubeThickness();
  $('secType').addEventListener('change', syncTubeThickness);
  $('priType').addEventListener('change', () => {
    $('priCustom').hidden = !M.PRIMARY_OPTIONS.find((o) => o.key === $('priType').value).custom;
  });

  let ctx = null; // 上次側壓力計算結果

  function sections() {
    const steel = { Fy: num('steelFy'), E: num('steelE') };
    const plywood = M.plywoodSection(parseFloat($('plyThk').value), {
      Fb: num('plyFb'), Fv: num('plyFv'), E: num('plyE'),
    });
    const secOpt = M.SECONDARY_OPTIONS.find((o) => o.key === $('secType').value);
    const priOpt = M.PRIMARY_OPTIONS.find((o) => o.key === $('priType').value);
    const secondary = M.steelSection(secOpt, { steel, thickness: parseFloat($('secThk').value), custom: readCustom('sec') });
    const primary = M.steelSection(priOpt, { steel, custom: readCustom('pri') });
    return { plywood, secondary, primary };
  }

  /** 柱模：主墊條跨距建議值 = 柱寬 + 兩側（合板 + 次墊條深度 + 50 mm 間隙） */
  function suggestedColumnSpan(secs) {
    if (!ctx) return null;
    const side = secs.plywood.t + (secs.secondary.depth || 0) + 50;
    return Math.ceil((Math.max(ctx.B, ctx.D) * 1000 + 2 * side) / 10) * 10;
  }

  function render() {
    const errBox = $('designErrors');
    const rows = $('designRows');
    if (!ctx || !ctx.result.ok) {
      errBox.hidden = false; errBox.textContent = '請先完成側壓力計算之輸入。';
      rows.innerHTML = ''; $('sectionRows').innerHTML = ''; $('sheets').innerHTML = '';
      $('designNotes').innerHTML = ''; $('designBadge').textContent = ''; $('designBadge').className = 'badge';
      return;
    }
    const secs = sections();

    // 柱模提示
    const hint = $('s3Hint');
    if (!ctx.isWall) {
      const sug = suggestedColumnSpan(secs);
      hint.innerHTML = `柱模之主墊條（柱箍）跨距約為柱寬加兩側合板、次墊條及間隙，建議 ≈ ${sug} mm
        <button type="button" class="small-btn" id="applyS3">帶入</button>`;
      $('applyS3').onclick = () => { $('s3').value = sug; render(); };
    } else {
      hint.textContent = '牆模：主墊條跨距即對拉螺桿（繫桿）之水平或垂直間距。';
    }

    const pressure = ctx.result.pmax * ctx.factor;
    const tieCap = num('tieCap');
    const res = D.designFormwork({
      pressure, ...secs,
      s1: num('s1'), s2: num('s2'), s3: num('s3'),
      support: $('support').value,
      defl: { ratio: num('deflRatio'), abs: num('deflAbs') || 0 },
      tieCapacity: Number.isFinite(tieCap) ? tieCap : 0,
      // 柱箍：單跨、兩端各一支繫桿
      primarySupport: ctx.isWall ? undefined : 'simple',
      tieShare: ctx.isWall ? 1 : 0.5,
    });

    if (!res.ok) {
      errBox.hidden = false; errBox.innerHTML = res.errors.map((e) => `• ${e}`).join('<br>');
      rows.innerHTML = ''; return;
    }
    errBox.hidden = true;

    const verdict = (ok) => (ok ? '<span class="ok">OK</span>' : '<span class="ng">NG</span>');
    const cell = (a, b, r, d = 1) => `${fmt(a, d)} / ${fmt(b, d)}<br><span class="sub-cell ${r > 1 ? 'ng' : ''}">${fmt(r * 100, 0)}%</span>`;

    let html = res.members.map((m) => {
      if (m.missing) {
        return `<tr><td>${m.label}</td><td>${m.sec.name}</td><td colspan="7" class="warn">請輸入完整斷面性質（I、Z、A<sub>w</sub>、E、F<sub>b</sub>、F<sub>v</sub>）</td></tr>`;
      }
      return `<tr>
        <td>${m.label}<br><span class="sub-cell">${m.tribLabel}，${m.supportLabel}</span></td>
        <td>${m.sec.name}</td>
        <td>${fmt(m.L, 0)}</td>
        <td>${fmt(m.w, 2)}</td>
        <td>${cell(m.fb, m.sec.Fb, m.rb)}</td>
        <td>${cell(m.fv, m.sec.Fv, m.rv, 2)}</td>
        <td>${cell(m.delta, m.deltaAllow, m.rd, 2)}</td>
        <td>${fmt(m.Lmax, 0)}<br><span class="sub-cell">${m.Lctrl}控制</span></td>
        <td>${verdict(m.ok)}</td></tr>`;
    }).join('');
    const t = res.tie;
    html += `<tr><td>繫桿</td><td>拉力 T = ${t.share === 1 ? '' : '½·'}P·s<sub>2</sub>·s<sub>3</sub></td>
      <td colspan="5">T = ${fmt(t.force, 2)} kN${t.capacity ? ` / 容許 ${fmt(t.capacity, 1)} kN
        <span class="sub-cell ${t.ratio > 1 ? 'ng' : ''}">（${fmt(t.ratio * 100, 0)}%）</span>` : ''}</td>
      <td>—</td><td>${t.capacity ? verdict(t.ok) : '<span class="sub-cell">未檢核</span>'}</td></tr>`;
    rows.innerHTML = html;

    const badge = $('designBadge');
    if (res.incomplete) { badge.textContent = '資料不完整'; badge.className = 'badge warn'; }
    else if (res.allOk) { badge.textContent = '全部 OK'; badge.className = 'badge ok'; }
    else { badge.textContent = '有構件 NG'; badge.className = 'badge ng'; }

    // 備註
    const notes = [`設計側壓力 P = ${fmt(pressure, 2)} kPa，支承條件：${res.coef.label}。`];
    res.members.filter((m) => !m.missing && !m.ok).forEach((m) => {
      notes.push(`${m.label}不足：請將跨距縮小至 ${fmt(Math.floor(m.Lmax / 10) * 10, 0)} mm 以下，或改用較大斷面。`);
    });
    if (t.capacity && !t.ok) notes.push(`繫桿拉力超過容許值，請縮小 s₂ 或 s₃，或改用較高容量之繫桿。`);
    const size = M.PLYWOOD_SIZES.find((s) => s.key === $('plySize').value);
    if (size.w % num('s1') !== 0 && size.l % num('s1') !== 0) {
      notes.push(`次墊條間距 ${num('s1')} mm 無法整除合板邊長（${size.w} / ${size.l} mm），合板接縫處請另加墊條支承。`);
    }
    if (!ctx.isWall) notes.push('柱模：主墊條（柱箍）為兩端繫桿支承之單跨，以簡支梁檢核，每支繫桿承受柱箍載重之一半。');
    notes.push('主墊條之次墊條集中反力以均布載重近似；繫桿拉力以負擔面積計算。');
    $('designNotes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');

    // 斷面性質
    const prow = (label, s) => `<tr><td>${label}</td><td>${s.name}</td>
      <td>${fmt(s.I / 1e4, 2)}</td><td>${fmt(s.Z / 1e3, 2)}</td><td>${fmt(s.Aw / 100, 2)}</td>
      <td>${fmt(s.E, 0)}</td><td>${s.kg ? fmt(s.kg, 2) : '—'}</td></tr>`;
    $('sectionRows').innerHTML =
      prow('合板（每 m 寬）', secs.plywood) + prow('次墊條', secs.secondary) + prow('主墊條', secs.primary);

    // 合板數量
    const faces = ctx.isWall
      ? [ctx.B * 1000, ctx.B * 1000]
      : [ctx.B * 1000, ctx.B * 1000, ctx.D * 1000, ctx.D * 1000];
    if (faces.every((f) => f > 0) && ctx.h > 0) {
      const sh = D.plywoodSheets(faces, ctx.h * 1000, size);
      $('sheets').innerHTML = `<p>${ctx.isWall ? '牆兩面' : '柱四面'}模板面積 ${fmt(sh.area, 2)} m²，
        使用 ${size.label} 合板約 <b>${sh.total}</b> 片（材料利用率 ${fmt(sh.usage * 100, 0)}%）。
        <span class="sub-cell">未計入牆端模、損耗及轉用。</span></p>`;
    } else {
      $('sheets').innerHTML = '';
    }
  }

  document.querySelectorAll('#design input, #design select').forEach((el) => {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });

  window.FormworkDesignUI = {
    update(c) { ctx = c; render(); },
  };
})();
