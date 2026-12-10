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
  const KGF = 0.0980665; // 1 kgf/cm² = 0.0980665 MPa

  /**
   * 結構用合板 1 級容許應力及彈性模數（全斷面，含水率 15%）
   * 出處：木構造建築物設計及施工技術規範 第四章 §4.6
   *   表 4.6-1 面板纖維平行方向之長期容許彎應力 Lfb（A / B / C）
   *   表 4.6-2 面板纖維垂直方向之長期容許撓曲應力 Lfb
   *   表 4.6-3 層內剪斷（rolling shear）長期容許應力 Lfr（0°、90°）
   *   表 4.6-6 受彎彈性模數 E（0°、90°）
   * 單位：kgf/cm²；短期容許應力為長期之 2 倍
   */
  const PLYWOOD_CODE = {
    15: { plies: 7, fb0: { A: 60, B: 55, C: 50 }, fb90: { A: 50, B: 50, C: 50 }, fr: { A: 4, B: 4, C: 4 }, E0: 50e3, E90: 40e3 },
    18: { plies: 7, fb0: { A: 60, B: 55, C: 50 }, fb90: { A: 50, B: 50, C: 50 }, fr: { A: 4, B: 4, C: 4 }, E0: 50e3, E90: 40e3 },
  };

  /**
   * 合板容許應力 (MPa)
   * @param {number} t 厚度 mm
   * @param {'A'|'B'|'C'} grade CNS 11671 等級
   * @param {'0'|'90'} dir 面板纖維方向與跨距：'0' 平行（強向）、'90' 垂直（弱向）
   * @param {'short'|'long'} term 短期 / 長期
   */
  function plywoodAllowable(t, grade, dir, term) {
    const c = PLYWOOD_CODE[t];
    const k = term === 'long' ? 1 : 2;
    const fbL = dir === '90' ? c.fb90[grade] : c.fb0[grade];
    const frL = c.fr[grade];
    const E = dir === '90' ? c.E90 : c.E0;
    return {
      FbKgf: fbL * k, FvKgf: frL * k, EKgf: E,
      Fb: fbL * k * KGF, Fv: frL * k * KGF, E: E * KGF,
    };
  }

  /** 合板預設容許值（kgf/cm²）：F<sub>b</sub> 140、F<sub>v</sub> 12、E 70,000（同公司計算書；可改依規範或自訂） */
  const PLYWOOD_DEFAULT = { Fb: 140, Fv: 12, E: 70000 };
  /** 由 kgf/cm² 值建立合板容許應力物件 */
  function plywoodAllowableKgf(Fb, Fv, E) {
    return { FbKgf: Fb, FvKgf: Fv, EKgf: E, Fb: Fb * KGF, Fv: Fv * KGF, E: E * KGF };
  }

  /** 合板單位寬度 (b = 1000 mm) 斷面性質（全斷面） */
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

  // ---------- 實固股份有限公司（SUCOOT）產品 ----------
  // 出處：實固官網產品頁及「系統模板」型錄（2022）
  //   上頂樑 Top Beam：型錄 p.11；蜂巢鋼 Base Beam：型錄 p.3
  // 容許彎矩為廠商公布值；剪力依公司 Excel 計算書：fv = V / Aw ≦ Fv = 1440 kgf/cm²（Aw 同計算書），型錄容許剪力 Vcat 僅供參考
  const FV_SUCOOT = 1440 * 0.0980665; // MPa
  const SUCOOT = {
    TopBeam: {
      name: '上頂樑 TopBeam 135×50×2.3', depth: 135, material: 'SGH490',
      Fy: 365, E: 200000, A: 560, I: 175.4e4, Z: 26.0e3, kg: 5.5,
      Mallow: 5.5e6, Aw: 563, Fv: FV_SUCOOT, Vallow: 563 * FV_SUCOOT, Vcat: 17e3, // N·mm、mm²、MPa、N
      width: 50,
    },
    BaseBeam: {
      name: '蜂巢鋼 BaseBeam 200×161×3.2t', depth: 200, material: 'SM490A',
      Fy: 355, E: 200000, A: 1655, Ag: 2300, I: 1260e4, Z: 126e3,
      Mallow: 26.8e6, Aw: 1420, Fv: FV_SUCOOT, Vallow: 1420 * FV_SUCOOT, Vcat: 90.9e3,
      MallowJoint: 13.0e6, VallowJoint: 90e3, // 繫接點（4 顆 A325 5/8" 螺栓）
      width: 160,
    },
  };
  // 標準長度 (mm)：上頂樑 型錄 p.11（1.2～4.8 m，每 0.3 m）；蜂巢鋼 型錄 p.5
  const TOPBEAM_LENGTHS = [1200, 1500, 1800, 2100, 2400, 2700, 3000, 3300, 3600, 3900, 4200, 4500, 4800];
  const BASEBEAM_LENGTHS = [150, 300, 450, 600, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000];
  // 蜂巢鋼續接：端板以 4 組 5/8" A325 螺栓（5/8" × 1-3/4"）鎖固
  // 單重 (kg)：蜂巢鋼 型錄 p.5
  const BASEBEAM_WEIGHTS = { 150: 6.7, 300: 8.59, 450: 10.78, 600: 12.97, 900: 17.83, 1200: 22.49, 1500: 27.21,
    1800: 31.85, 2100: 36.59, 2400: 40.94, 2700: 45.91, 3000: 50.31 };
  SUCOOT.TopBeam.lengths = TOPBEAM_LENGTHS;
  SUCOOT.TopBeam.unitWeights = null; // 以 5.5 kg/m 估算（型錄均重）
  SUCOOT.BaseBeam.lengths = BASEBEAM_LENGTHS;
  SUCOOT.BaseBeam.unitWeights = BASEBEAM_WEIGHTS;
  // 實固螺桿（牙條）：官網產品頁「螺桿(牙條)」BS-84 珠牙、TR-81 鋼筋牙之安全荷重 (kgf)
  // 盤帽（螺母）安全荷重 kgf：官網產品頁「盤帽(螺母)」；D Thread P:10mm = 鋼筋牙、Ball Screw 4 TPI = 珠牙
  // 僅採 WN-92P（預設，底板 118×118，可擺角）及 WN-94（底板 100）
  const PLATE_NUTS = [
    { code: 'WN-92P', dia: 17, thread: '鋼筋牙', base: '118×118', safe: 9950 },
    { code: 'WN-92P', dia: 17, thread: '珠牙', base: '118×118', safe: 9300 },
    { code: 'WN-92P', dia: 21, thread: '珠牙', base: '118×118', safe: 12350 },
    { code: 'WN-94', dia: 17, thread: '鋼筋牙', base: '100', safe: 10100 },
    { code: 'WN-94', dia: 17, thread: '珠牙', base: '100', safe: 9600 },
  ];
  const PLATE_NUT_MODELS = ['WN-92P', 'WN-94'];
  // 實固螺桿（牙條）安全荷重 (kgf)：官網「螺桿(牙條)」BS-84 珠牙、TR-81 鋼筋牙；
  // Ø10、Ø12 無 WN-92P／WN-94 對應規格，不列入
  // Ø26（SCM440）僅用於單面牆模（三角背架，配六角螺母＋方形華司；試驗報告破壞荷重 43,368 kgf ÷ 2.0 = 21,684 kgf），本 App 柱模／雙面牆模不列入
  const TIE_RODS = [
    { key: 'BS17', code: 'BS-84', label: '珠牙 Ø17（BS-84，AISI 1045）', dia: 17, rod: 7200 },
    { key: 'BS21', code: 'BS-84', label: '珠牙 Ø21（BS-84，AISI 1045）', dia: 21, rod: 11600 },
    { key: 'TR17', code: 'TR-81', label: '鋼筋牙 Ø17（TR-81，AISI 1045）', dia: 17, rod: 7200 },
  ].map((t) => ({ ...t, thread: t.code === 'TR-81' ? '鋼筋牙' : '珠牙' }));
  /** 螺桿配盤帽：容許拉力 = min(螺桿, 盤帽)；指定型號無此規格時改用另一型號 */
  function tieWith(t, model = 'WN-92P') {
    const fits = PLATE_NUTS.filter((n) => n.dia === t.dia && n.thread === t.thread);
    const plate = fits.find((n) => n.code === model) || fits[0] || null;
    const nut = plate ? plate.safe : null;
    const kgf = nut ? Math.min(t.rod, nut) : t.rod;
    return { ...t, plate, nut, swapped: !!(plate && plate.code !== model), safeKgf: kgf, safeKN: kgf * 0.00980665, byNut: !!(nut && nut < t.rod) };
  }
  TIE_RODS.forEach((t, i) => { TIE_RODS[i] = tieWith(t); });

  // 實固可調斜撐桿（Push Pull）：Ø60×4.0t 1.0～1.7、1.7～2.5 m；Ø76×4.5t 2.5～3.2、3.2～3.9、3.9～4.5 m；超過或檢核不過改用蜂巢鋼斜撐
  const BRACES = [
    // 外管 D×t、牙管 Ø1.9"（48.3）×5.0t
    { key: 'AB1', tube: 'Ø60×4.0t', screw: 'Ø1.9"×5.0t', min: 1000, max: 1700 },
    { key: 'AB2', tube: 'Ø60×4.0t', screw: 'Ø1.9"×5.0t', min: 1700, max: 2500 },
    { key: 'AB3', tube: 'Ø76×4.5t', screw: 'Ø1.9"×5.0t', min: 2500, max: 3200 },
    { key: 'AB4', tube: 'Ø76×4.5t', screw: 'Ø1.9"×5.0t', min: 3200, max: 3900 },
    { key: 'AB5', tube: 'Ø76×4.5t', screw: 'Ø1.9"×5.0t', min: 3900, max: 4500 },
  ];
  // 斜撐上端：90° 蜂巢鋼斜撐座＋六角插銷 ×2；下端：斜撐底座（200×161×10t 熱浸鍍鋅，膨脹螺絲孔 Ø18）＋六角插銷 ×1
  BRACES.forEach((b) => { const m = b.tube.match(/Ø(\d+)×([\d.]+)t/); b.D = +m[1]; b.t = +m[2]; b.screwD = 48.3; b.screwT = 5.0; });
  // 蜂巢鋼調整器（型錄 p.7）：Ø45×300 實心牙條，可調長度 285～450 mm；與蜂巢鋼封板以 4 組 5/8" A325 螺栓鎖固
  // 蜂巢鋼螺栓（續接、連接器、調整器、槽鋼）統一寫法
  const BB_BOLT = '5/8" × 1-3/4" A325 螺栓螺帽組（五分）';
  const BB_ADJUSTER = { name: '蜂巢鋼調整器', dia: 45, rootDia: 40, min: 285, max: 450, bolts: 4, boltSpec: BB_BOLT };
  // 蜂巢鋼弱軸（型錄 p.3）：Iyy = 440×10⁴ mm⁴、ryy = 51.6 mm
  SUCOOT.BaseBeam.Iy = 440e4;
  SUCOOT.BaseBeam.ry = 51.6;
  // 蜂巢鋼內部焊接加勁板位置（距端 mm，型錄 p.4）；兩端另有 10 mm 封板（續接鎖螺栓處）。Ø21 插銷孔距端 150 起每 150
  const BASEBEAM_STIFFENERS = {
    150: [], 300: [], 450: [], 600: [], 900: [450], 1200: [600], 1500: [450, 1050], 1800: [600, 1200],
    2100: [600, 1050, 1500], 2400: [600, 1200, 1800], 2700: [600, 1050, 1650, 2100], 3000: [600, 1200, 1800, 2400],
  };
  // 螺桿淨距：螺桿中心距加勁板／封板中心 ≥ 板厚/2 + 螺桿半徑 + 10 mm 施工餘裕
  // 加勁板厚 6 mm；封板 10 mm
  /**
   * 牆模系統單元（主打系統模）：單元寬配合 TopBeam 制式長度
   * cfg：直立蜂巢鋼支數 n、間距 s（RC 1.7 m、SCC 0.85 m）
   * 槽鋼、水平鋼管預設取不超過單元寬之最長制式長度（每 0.5 m）；斜拉鋼管預設 3.0 m，不夠長加長、超出水平鋼管則縮短
   */
  const WALL_UNITS = [
    { w: 1220, tb: 1200, cfg: { rc: { s: 850, n: 2 }, scc: { s: 850, n: 2 } } },
    { w: 2440, tb: 2400, cfg: { rc: { s: 1700, n: 2 }, scc: { s: 850, n: 3 } } },
    { w: 3050, tb: 3000, cfg: { rc: { s: 1700, n: 2 }, scc: { s: 850, n: 4 } } },
    { w: 3660, tb: 3600, cfg: { rc: { s: 1700, n: 3 }, scc: { s: 850, n: 5 } } },
  ];
  /** 牆模單元固定件（型錄 p.5）：槽鋼鎖蜂巢鋼封板；蜂巢鋼緊結以六角插銷固定於蜂巢鋼小孔，鎖水平鋼管；相鄰兩層鋼管間以萬向活扣鎖斜拉鋼管 */
  const WALL_UNIT_PARTS = {
    channel: { name: '槽鋼', spec: '75×40×5×7', bolt: BB_BOLT, boltsPer: 2, std: 2000, pitch: 850, shift: 100 },
    clamp: { name: '蜂巢鋼緊結', spec: '方管插入蜂巢鋼，鎖 Ø1-1/4"～1-1/2" 鋼管', pins: 1 },
    pin: { name: '六角頭插銷組', spec: '蜂巢鋼緊結固定' },
    pipe: { name: '鋼管', spec: 'Ø48.6（1-1/2"）', std: 2000 },
    diag: { name: '斜拉鋼管', spec: 'Ø48.6（1-1/2"）', def: 3000 },
    swivel: { name: '萬向活扣', spec: 'Ø48.6 鋼管用' },
    lens: [1000, 1500, 2000, 2500, 3000, 3500, 4000], // 制式長度（取整數 0.5 m）
    pipeMax: 2400, pipeMin: 1500, couplerMargin: 100,
  };
  const BASEBEAM_SLOT = { width: 50, endPlate: 10, stiffT: 6, stiffNote: '加勁板厚 6 mm', margin: 10, pinPitch: 150, bigDia: 90, bigFirst: 75, bigPitch: 150 }; // 大孔 Ø90：距端 75 起每 150（介於 Ø21 小孔之間，型錄 p.4）
  /** 施工平台（只提供牆模）：踏板放置寬度約 750，護欄鋼管 Ø48.6，以六角頭插銷固定於蜂巢鋼小孔。
   *  柱模接水平蜂巢鋼時另配 90° 蜂巢鋼斜撐座（同斜撐上端）。每單元（柱每面）每層：立桿 1.5 m 鋼管 ×2、扶手鋼管 ×2（長同單元寬，柱手動）、
   *  萬向活扣 ×4（立桿與扶手）、踏板 215 寬 ×3 片（長同單元寬，柱同扶手長） */
  /*  托架依公司圖塊（新式施工平台，搭配蜂巢鋼）：托架矩形管 □80（高）×40（寬）×4t，全長 748；內端 70 舌板插入蜂巢鋼 50 縫，距端 30 一支 Ø19.5 插銷（Ø23 孔）
   *  穿蜂巢鋼小孔（雙剪）；舌板後擋塊 50×150（貼蜂巢鋼兩側 C 翼面承壓）；上方踏板座板 660×100×4.5t；外端護欄立桿套管 Ø60.2。
   *  托架以懸臂檢核：自擋塊面起 Lc = 673，w = 活載重 × 托架負擔長；插銷承受 V 及力偶 H = M /（托架高/2） */
  const PLATFORM = { name: '蜂巢鋼新式施工平台', spec: '托架 □80×40×4t L748＋踏板座板 660×100×4.5t，立桿套管 Ø60.2', pins: 1, colSeat: '90°蜂巢鋼斜撐座', colPerFace: 2, arm: 750,
    bracket: { H: 80, B: 40, t: 4, L: 748, Lc: 673, deck: 660, tongue: 70, pinAt: 30, stopW: 150, stopL: 50, Fy: 245, E: 200000, deflRatio: 180 },
    post: { len: 1500, n: 2, spec: 'Ø48.6×3.2t', D: 48.6, t: 3.2, Fy: 247, E: 200000 }, rail: { n: 2, spec: 'Ø48.6×3.2t', lens: [2400, 3000] }, swivel: 4,
    plank: { w: 215, t: 1.2, n: 3, lens: [2420, 3000], Z: 2.5e3, I: 8.69e4, E: 200000, Fy: 247, deflAbs: 6 } }; // 踏板斷面（公司計算書）：Zb 2.5 cm³、I 8.69 cm⁴；撓度限 6 mm
  /** 以制式長度組合覆蓋長度 L（支數最少，其次總長最短；容許短少 tol） */
  function stdCombo(L, lens, tol = 100) {
    for (let n = 1; n <= 40; n++) {
      let best = null;
      for (let b = 0; b <= n; b++) {
        const tot = (n - b) * lens[0] + b * lens[1];
        if (tot >= L - tol && (!best || tot < best.tot)) best = { tot, cnt: { [lens[0]]: n - b, [lens[1]]: b } };
      }
      if (best) return best.cnt;
    }
    return { [lens[1]]: Math.ceil(L / lens[1]) };
  }
  const BRACE_PARTS = { topSeat: '90°蜂巢鋼斜撐座', topPins: 2, base: '斜撐底座 200×161×10t（熱浸鍍鋅）', basePins: 1, pin: '六角頭插銷組' };

  // 六角頭插銷：Ø19.5 10B33（ISO 898-1 10.9 級），Fy = 900 MPa（≈ 9180 kgf/cm²），單剪容許 0.4Fy·A ≈ 107.5 kN／支（公司計算書）
  // 插銷強度提高後，通常改由蜂巢鋼 C 腹板（3.2t，SM490A）孔承壓 1.2Fu·d·t 控制
  const HEX_PIN = { dia: 19.5, Fy: 900, mat: '10B33（10.9 級）', bb: { Fu: 490, tw: 3.2 }, get Rb() { return (2 * 1.2 * this.bb.Fu * this.dia * this.bb.tw) / 1000; }, get Va() { return (0.4 * this.Fy * Math.PI / 4 * this.dia ** 2) / 1000; } };
  const BASEBEAM_SPLICE = { bolts: 4, spec: BB_BOLT };

  // ---------- 構件選項 ----------
  const SECONDARY_OPTIONS = [
    { key: 'SHS50', label: '方管 □50×50', tube: 50 },
    { key: 'SHS100', label: '方管 □100×100', tube: 100 },
    { key: 'C75', label: '槽鋼 C75×40', channel: 'C75' },
    { key: 'TopBeam', label: '上頂樑 TopBeam 135×50', sucoot: 'TopBeam' },
  ];
  const PRIMARY_OPTIONS = [
    { key: '2C75', label: '雙 C 槽鋼 2C75×40', channel: 'C75', count: 2 },
    { key: '2C100', label: '雙 C 槽鋼 2C100×50', channel: 'C100', count: 2 },
    { key: '2C125', label: '雙 C 槽鋼 2C125×65', channel: 'C125', count: 2 },
    { key: '2C150', label: '雙 C 槽鋼 2C150×75', channel: 'C150', count: 2 },
    { key: 'BaseBeam', label: '蜂巢鋼 BaseBeam 200×161', sucoot: 'BaseBeam' },
  ];

  /**
   * 取得鋼構件斷面
   * @param {object} opt   SECONDARY_OPTIONS / PRIMARY_OPTIONS 之項目
   * @param {object} o
   * @param {number} [o.thickness] 方管管厚 (mm)
   * @param {object} o.steel  { Fy, E }（一般型鋼用）
   * @param {boolean} [o.joint] 實固構件跨內有續接點時，改用繫接點容許值
   */
  function steelSection(opt, o) {
    const { steel } = o;
    const Fb = 0.6 * steel.Fy, Fv = 0.4 * steel.Fy, E = steel.E;
    if (opt.tube) {
      const B = opt.tube, t = o.thickness;
      const p = squareTubeProps(B, t);
      return {
        name: `□${B}×${B}×${t}`, depth: B, width: B,
        I: p.I, Z: p.Z, A: p.A, Aw: 2 * t * (B - 2 * t), shearFactor: 1,
        kg: p.A * 0.00785, E, Fb, Fv,
      };
    }
    if (opt.channel) {
      const c = CHANNELS[opt.channel], n = opt.count || 1;
      return {
        name: (n > 1 ? `2 × ` : '') + c.name, depth: c.h, width: n * c.b,
        I: n * c.I, Z: n * c.Z, A: n * c.A, Aw: n * c.tw * (c.h - 2 * c.tf), shearFactor: 1,
        kg: n * c.kg, E, Fb, Fv,
      };
    }
    // 實固產品：以廠商容許彎矩、計算書 Aw·Fv 容許剪力檢核（續接點仍 90 kN）
    const d = SUCOOT[opt.sucoot];
    const joint = !!(o.joint && d.MallowJoint);
    return {
      name: d.name + (joint ? '（含續接點）' : ''), depth: d.depth, width: d.width, maker: true, joint,
      lengths: d.lengths, unitWeights: d.unitWeights,
      I: d.I, Z: d.Z, A: d.A, kg: d.kg, E: d.E, Fy: d.Fy,
      Mallow: joint ? d.MallowJoint : d.Mallow,
      Vallow: joint ? d.VallowJoint : d.Vallow, AwS: d.Aw, FvS: d.Fv,
    };
  }

  const api = {
    PLYWOOD_SIZES, PLYWOOD_THICKNESS, PLYWOOD_CODE, PLYWOOD_DEFAULT, KGF, plywoodAllowable, plywoodAllowableKgf, plywoodSection,
    SUCOOT, TIE_RODS, BRACES, BRACE_PARTS, PLATFORM, stdCombo, BB_ADJUSTER, WALL_UNITS, WALL_UNIT_PARTS, BASEBEAM_STIFFENERS, BASEBEAM_SLOT, PLATE_NUTS, PLATE_NUT_MODELS, tieWith, TOPBEAM_LENGTHS, BASEBEAM_LENGTHS, BASEBEAM_SPLICE, BB_BOLT, HEX_PIN,
    TUBE_THICKNESS, squareTubeProps, CHANNELS,
    SECONDARY_OPTIONS, PRIMARY_OPTIONS, steelSection,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkMaterials = api;
})(typeof self !== 'undefined' ? self : this);
