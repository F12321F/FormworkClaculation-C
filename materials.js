/**
 * 模板材料資料庫
 * 單位：長度 mm、應力／彈性模數 MPa (N/mm²)；斷面性質以 mm 計
 */
(function (root) {
  'use strict';

  // ---------- 合板 ----------
  const PLYWOOD_SIZES = [
    { key: '1220x2440', w: 1220, l: 2440, label: '1220 × 2440（4′ × 8′）' },
    { key: '915x1830', w: 915, l: 1830, label: '915 × 1830（3′ × 6′）' },
    { key: '3050x1525', w: 1525, l: 3050, label: '3050 × 1525' },
  ];
  const PLYWOOD_THICKNESS = [18, 15];
  // 預設容許值（假設值，請依廠商資料或規範修正）
  const PLYWOOD_DEFAULT = { Fb: 12, Fv: 1.0, E: 6000 };

  /** 合板單位寬度 (b = 1000 mm) 斷面性質 */
  function plywoodSection(t, mat) {
    const b = 1000;
    return {
      name: `合板 t = ${t} mm`,
      b, t,
      I: (b * t ** 3) / 12,
      Z: (b * t ** 2) / 6,
      Aw: b * t,
      shearFactor: 1.5, // 矩形斷面最大剪應力 = 1.5V/A
      E: mat.E, Fb: mat.Fb, Fv: mat.Fv,
    };
  }

  // ---------- 方管（JIS G3466 / 型鋼手冊，外角半徑 2t） ----------
  const TUBE_THICKNESS = {
    50: [1.6, 2.3, 3.2],
    100: [2.3, 3.2, 4.0, 4.5, 6.0],
  };

  function roundedWidth(y, B, r) {
    const a = Math.abs(y);
    if (a > B / 2) return 0;
    if (a <= B / 2 - r) return B;
    const d = a - (B / 2 - r);
    return B - 2 * r + 2 * Math.sqrt(Math.max(0, r * r - d * d));
  }

  /** 正方形鋼管斷面性質（數值積分，外角半徑 2t、內角半徑 t） */
  function squareTubeProps(B, t) {
    const n = 20000, h = B / n, ro = 2 * t, ri = t, Bi = B - 2 * t;
    let A = 0, I = 0;
    for (let i = 0; i < n; i++) {
      const y = -B / 2 + (i + 0.5) * h;
      const w = roundedWidth(y, B, ro) - roundedWidth(y, Bi, ri);
      A += w * h;
      I += w * y * y * h;
    }
    return { A, I, Z: I / (B / 2) };
  }

  // ---------- 槽鋼（JIS G3192） ----------
  // A: mm², I: mm⁴（強軸）, Z: mm³, kg: kg/m
  const CHANNELS = {
    C75: { name: 'C 75×40×5×7', h: 75, b: 40, tw: 5, tf: 7, A: 881.8, I: 75.3e4, Z: 20.1e3, kg: 6.92 },
    C100: { name: 'C 100×50×5×7.5', h: 100, b: 50, tw: 5, tf: 7.5, A: 1192, I: 188e4, Z: 37.6e3, kg: 9.36 },
    C125: { name: 'C 125×65×6×8', h: 125, b: 65, tw: 6, tf: 8, A: 1711, I: 424e4, Z: 67.8e3, kg: 13.4 },
    C150: { name: 'C 150×75×6.5×10', h: 150, b: 75, tw: 6.5, tf: 10, A: 2371, I: 861e4, Z: 115e3, kg: 18.6 },
  };

  // ---------- 構件選項 ----------
  const SECONDARY_OPTIONS = [
    { key: 'SHS50', label: '方管 □50×50', tube: 50 },
    { key: 'SHS100', label: '方管 □100×100', tube: 100 },
    { key: 'C75', label: '槽鋼 C75×40', channel: 'C75' },
    { key: 'TopBeam', label: 'TopBeam 135×50（自訂斷面性質）', custom: true, depth: 135 },
  ];
  const PRIMARY_OPTIONS = [
    { key: '2C75', label: '雙 C 槽鋼 2C75×40', channel: 'C75', count: 2 },
    { key: '2C100', label: '雙 C 槽鋼 2C100×50', channel: 'C100', count: 2 },
    { key: '2C125', label: '雙 C 槽鋼 2C125×65', channel: 'C125', count: 2 },
    { key: '2C150', label: '雙 C 槽鋼 2C150×75', channel: 'C150', count: 2 },
    { key: 'BaseBeam', label: 'BaseBeam（自訂斷面性質）', custom: true },
  ];

  /**
   * 取得鋼構件斷面
   * @param {object} opt   SECONDARY_OPTIONS / PRIMARY_OPTIONS 之項目
   * @param {object} o
   * @param {number} [o.thickness] 方管管厚 (mm)
   * @param {object} o.steel  { Fy, E }
   * @param {object} [o.custom] 自訂：{ I(cm⁴), Z(cm³), Aw(cm²), E, Fb, Fv }
   */
  function steelSection(opt, o) {
    const { steel } = o;
    const Fb = 0.6 * steel.Fy, Fv = 0.4 * steel.Fy, E = steel.E;
    if (opt.tube) {
      const B = opt.tube, t = o.thickness;
      const p = squareTubeProps(B, t);
      return {
        name: `□${B}×${B}×${t}`, depth: B,
        I: p.I, Z: p.Z, A: p.A, Aw: 2 * t * (B - 2 * t), shearFactor: 1,
        kg: p.A * 0.00785, E, Fb, Fv,
      };
    }
    if (opt.channel) {
      const c = CHANNELS[opt.channel], n = opt.count || 1;
      return {
        name: (n > 1 ? `2 × ` : '') + c.name, depth: c.h,
        I: n * c.I, Z: n * c.Z, A: n * c.A, Aw: n * c.tw * (c.h - 2 * c.tf), shearFactor: 1,
        kg: n * c.kg, E, Fb, Fv,
      };
    }
    // 自訂斷面
    const c = o.custom || {};
    const vals = [c.I, c.Z, c.Aw, c.E, c.Fb, c.Fv];
    const missing = !vals.every((v) => Number.isFinite(v) && v > 0);
    return {
      name: opt.label.replace(/（.*）/, ''), depth: c.depth || opt.depth || 0, custom: true, missing,
      I: c.I * 1e4, Z: c.Z * 1e3, Aw: c.Aw * 100, shearFactor: 1,
      E: c.E, Fb: c.Fb, Fv: c.Fv,
    };
  }

  const api = {
    PLYWOOD_SIZES, PLYWOOD_THICKNESS, PLYWOOD_DEFAULT, plywoodSection,
    TUBE_THICKNESS, squareTubeProps, CHANNELS,
    SECONDARY_OPTIONS, PRIMARY_OPTIONS, steelSection,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkMaterials = api;
})(typeof self !== 'undefined' ? self : this);
