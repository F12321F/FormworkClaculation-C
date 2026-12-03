/**
 * 柱模／牆模側壓力計算核心（依 ACI 347R-14，SI 單位）
 * 可同時於瀏覽器與 Node.js 使用。
 */
(function (root) {
  'use strict';

  const G = 9.81; // m/s²

  /** 單位重係數 Cw，w：混凝土密度 kg/m³ */
  function unitWeightCoef(w) {
    if (w < 2240) return Math.max(0.8, 0.5 * (1 + w / 2320));
    if (w <= 2400) return 1.0;
    return w / 2320;
  }

  /** 化學係數 Cc */
  const CHEMISTRY = {
    plain: { cc: 1.0, label: 'I/II/III 型水泥，無緩凝劑' },
    plainRetarder: { cc: 1.2, label: 'I/II/III 型水泥，含緩凝劑' },
    blend: { cc: 1.2, label: '其他水泥或摻料（爐石 < 70% 或飛灰 < 40%），無緩凝劑' },
    blendRetarder: { cc: 1.4, label: '其他水泥或摻料（爐石 < 70% 或飛灰 < 40%），含緩凝劑' },
    highBlend: { cc: 1.4, label: '爐石 > 70% 或飛灰 > 40% 之摻料' },
  };

  /**
   * 依構件類型選用 ACI 347R-14 公式
   * 柱：一律採 785R 式
   * 牆：R < 2.1 且 h ≤ 4.2 → 785R 式；R > 4.5 → 液壓；其餘 → 1156 + 244R 式
   * @returns {{key:string, value:number|null, label:string}}
   */
  function selectFormula(element, h, R, T, Cw, Cc) {
    const fA = Cw * Cc * (7.2 + (785 * R) / (T + 17.8));
    if (element === 'column') {
      return { key: 'column', value: fA, label: '柱：Cw·Cc·[7.2 + 785R/(T+17.8)]' };
    }
    if (R > 4.5) {
      return { key: 'wallHydro', value: null, label: '牆，R > 4.5 m/h：採液壓 ρgh' };
    }
    if (R < 2.1 && h <= 4.2) {
      return { key: 'wallA', value: fA, label: '牆，R < 2.1 m/h 且 h ≤ 4.2 m：Cw·Cc·[7.2 + 785R/(T+17.8)]' };
    }
    const fB = Cw * Cc * (7.2 + 1156 / (T + 17.8) + (244 * R) / (T + 17.8));
    const cond = R < 2.1 ? 'R < 2.1 m/h 且 h > 4.2 m' : '2.1 ≤ R ≤ 4.5 m/h';
    return { key: 'wallB', value: fB, label: `牆，${cond}：Cw·Cc·[7.2 + 1156/(T+17.8) + 244R/(T+17.8)]` };
  }

  /**
   * 計算模板側壓力（柱或牆）
   * @param {object} p
   * @param {number} p.height    澆置高度 h (m)
   * @param {number} p.rate      澆置速率 R (m/h)
   * @param {number} p.temp      混凝土溫度 T (°C)
   * @param {number} p.density   混凝土密度 w (kg/m³)
   * @param {string} p.chemistry 化學係數鍵值（見 CHEMISTRY）
   * @param {boolean} p.forceHydrostatic 強制採液壓（自充填、坍度 > 175 mm、振動深度 > 1.2 m 等）
   * @param {'column'|'wall'} [p.element='column'] 構件類型
   */
  function lateralPressure(p) {
    const element = p.element || 'column';
    const { height: h, rate: R, temp: T, density: w } = p;
    const errors = [];
    if (!(h > 0)) errors.push('澆置高度須大於 0');
    if (!(R > 0)) errors.push('澆置速率須大於 0');
    if (!(T > -17.8)) errors.push('混凝土溫度須大於 -17.8 °C');
    if (!(w > 0)) errors.push('混凝土密度須大於 0');
    const chem = CHEMISTRY[p.chemistry];
    if (!chem) errors.push('化學係數選項無效');
    if (element !== 'column' && element !== 'wall') errors.push('構件類型無效');
    if (errors.length) return { ok: false, errors };

    const Cw = unitWeightCoef(w);
    const Cc = chem.cc;
    const gamma = (w * G) / 1000; // kN/m³
    const hydro = gamma * h; // kPa
    const minP = 30 * Cw; // kPa

    const sel = selectFormula(element, h, R, T, Cw, Cc);
    const formula = sel.value;
    const notes = [];
    let pmax;
    let governs;

    if (p.forceHydrostatic) {
      pmax = hydro;
      governs = 'hydrostatic-forced';
      notes.push('依使用者設定採全液壓（ρgh）。');
    } else if (formula === null) {
      pmax = hydro;
      governs = 'hydrostatic-rate';
      notes.push('牆模澆置速率 R > 4.5 m/h，依 ACI 347R-14 採液壓 ρgh。');
    } else if (formula >= hydro) {
      pmax = hydro;
      governs = 'hydrostatic';
      notes.push('公式值大於液壓，側壓力上限取液壓 ρgh。');
    } else if (formula < minP) {
      pmax = Math.min(minP, hydro);
      governs = minP <= hydro ? 'minimum' : 'hydrostatic';
      notes.push('公式值小於下限 30·Cw kPa，取下限值（但不超過液壓）。');
    } else {
      pmax = formula;
      governs = 'formula';
    }

    // 側壓分佈：自頂部依液壓線性增加至 hc，之後維持定值
    const hc = Math.min(h, pmax / gamma);
    // 單位寬度合力 (kN/m) 與其距底部之作用點
    const fTri = 0.5 * pmax * hc; // 三角形部分
    const fRect = pmax * (h - hc); // 矩形部分
    const force = fTri + fRect;
    // 自底部量測之作用點高度
    const yTri = h - hc + hc / 3; // 三角形形心距底部（三角形頂點在上方）
    const yRect = (h - hc) / 2;
    const yBar = force > 0 ? (fTri * yTri + fRect * yRect) / force : 0;

    return {
      ok: true,
      element, formulaKey: sel.key, formulaLabel: sel.label,
      Cw, Cc, gamma, hydro, minP, formula,
      pmax, governs, hc, force, yBar, notes,
    };
  }

  /** 柱模側壓力（相容舊介面） */
  function columnPressure(p) {
    return lateralPressure({ ...p, element: 'column' });
  }

  /** 牆模側壓力 */
  function wallPressure(p) {
    return lateralPressure({ ...p, element: 'wall' });
  }

  /** 深度 z (m，自頂部量起) 之側壓力 */
  function pressureAt(result, z) {
    return Math.min(result.gamma * z, result.pmax);
  }

  /** 由柱高與澆置時間推算澆置速率 */
  function rateFromTime(height, minutes) {
    return height / (minutes / 60);
  }

  const api = { G, unitWeightCoef, CHEMISTRY, selectFormula, lateralPressure, columnPressure, wallPressure, pressureAt, rateFromTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkCalc = api;
})(typeof self !== 'undefined' ? self : this);
