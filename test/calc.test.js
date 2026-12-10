const assert = require('assert');
const C = require('../calc.js');

const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

// Cw
near(C.unitWeightCoef(2400), 1.0);
near(C.unitWeightCoef(2500), 2500 / 2320, 1e-9);
near(C.unitWeightCoef(1800), 0.5 * (1 + 1800 / 2320), 1e-9);
near(C.unitWeightCoef(1500), 0.8233, 1e-3);
near(C.unitWeightCoef(1100), 0.8, 1e-9); // 0.737 → 下限 0.80
near(C.unitWeightCoef(1000), 0.8, 1e-9);

// 公式控制：h=6, R=1.5, T=20, w=2400, Cc=1
let r = C.columnPressure({ height: 6, rate: 1.5, temp: 20, density: 2400, chemistry: 'plain' });
near(r.pmax, 7.2 + 785 * 1.5 / 37.8);
assert.strictEqual(r.governs, 'formula');
near(r.hc, r.pmax / r.gamma);
// 合力 = 三角形 + 矩形
near(r.force, 0.5 * r.pmax * r.hc + r.pmax * (6 - r.hc));

// 液壓控制：快速澆置
r = C.columnPressure({ height: 3, rate: 10, temp: 10, density: 2400, chemistry: 'plain' });
assert.strictEqual(r.governs, 'hydrostatic');
near(r.pmax, 2400 * 9.81 / 1000 * 3);
near(r.hc, 3);
near(r.yBar, 1.0); // 三角形合力作用於 h/3

// 下限控制
r = C.columnPressure({ height: 6, rate: 0.1, temp: 30, density: 2400, chemistry: 'plain' });
assert.strictEqual(r.governs, 'minimum');
near(r.pmax, 30);

// 強制液壓
r = C.columnPressure({ height: 4, rate: 1, temp: 20, density: 2400, chemistry: 'plain', forceHydrostatic: true });
near(r.pmax, 94.176);

// 錯誤輸入
assert.strictEqual(C.columnPressure({ height: 0, rate: 1, temp: 20, density: 2400, chemistry: 'plain' }).ok, false);

near(C.rateFromTime(4, 60), 4);
// ---- 牆模 ----
const base = { temp: 25, density: 2400, chemistry: 'plain' };
// R < 2.1 且 h ≤ 4.2：與柱相同公式
r = C.wallPressure({ ...base, height: 4, rate: 2 });
assert.strictEqual(r.formulaKey, 'wallA');
near(r.formula, 7.2 + 785 * 2 / 42.8);
near(r.pmax, C.columnPressure({ ...base, height: 4, rate: 2 }).pmax);
// R < 2.1 且 h > 4.2：1156 + 244R 式
r = C.wallPressure({ ...base, height: 6, rate: 1 });
assert.strictEqual(r.formulaKey, 'wallB');
near(r.pmax, 7.2 + 1156 / 42.8 + 244 / 42.8); // 39.91
near(r.pmax, 39.91);
// 2.1 ≤ R ≤ 4.5：1156 + 244R 式（h 再低也一樣）
r = C.wallPressure({ ...base, height: 3, rate: 3 });
assert.strictEqual(r.formulaKey, 'wallB');
near(r.pmax, 51.31);
// 邊界 R = 2.1、R = 4.5 屬 wallB
assert.strictEqual(C.wallPressure({ ...base, height: 3, rate: 2.1 }).formulaKey, 'wallB');
assert.strictEqual(C.wallPressure({ ...base, height: 8, rate: 4.5 }).formulaKey, 'wallB');
// R > 4.5：液壓
r = C.wallPressure({ ...base, height: 5, rate: 5 });
assert.strictEqual(r.formulaKey, 'wallHydro');
assert.strictEqual(r.governs, 'hydrostatic-rate');
assert.strictEqual(r.formula, null);
near(r.pmax, 23.544 * 5);
// 牆亦受下限 30·Cw 與液壓上限限制
r = C.wallPressure({ ...base, height: 1, rate: 3 });
near(r.pmax, 23.544); // 公式 51.31 > 液壓 23.54
assert.strictEqual(r.governs, 'hydrostatic');
// 柱在任何速率皆用柱公式
assert.strictEqual(C.columnPressure({ ...base, height: 8, rate: 6 }).formulaKey, 'column');
// 構件類型無效
assert.strictEqual(C.lateralPressure({ ...base, height: 3, rate: 1, element: 'slab' }).ok, false);

console.log('All tests passed');

// ---- 材料 ----
const M = require('../materials.js');
const D = require('../design.js');
// 方管斷面性質與 JIS G3466 表列值比對
[[50, 1.6, 303.2, 11.7e4, 4.68e3], [50, 2.3, 425.2, 15.9e4, 6.34e3], [100, 3.2, 1213, 187e4, 37.5e3],
 [100, 6.0, 2163, 311e4, 62.3e3]].forEach(([B, t, A, I, Z]) => {
  const p = M.squareTubeProps(B, t);
  near(p.A / A, 1, 0.005); near(p.I / I, 1, 0.005); near(p.Z / Z, 1, 0.005);
});
const steel = { Fy: 245, E: 200000 };
const sec2C = M.steelSection(M.PRIMARY_OPTIONS[1], { steel });
near(sec2C.I, 2 * 188e4, 1); near(sec2C.Fb, 147);
// 合板：規範表 4.6-1/4.6-3/4.6-6，短期 = 長期 × 2
let pa = M.plywoodAllowable(18, 'A', '0', 'short');
assert.strictEqual(pa.FbKgf, 120); assert.strictEqual(pa.FvKgf, 8); assert.strictEqual(pa.EKgf, 50e3);
near(pa.Fb, 120 * 0.0980665, 1e-9); near(pa.E, 4903.3, 0.1);
pa = M.plywoodAllowable(15, 'C', '0', 'long');
assert.strictEqual(pa.FbKgf, 50); assert.strictEqual(pa.FvKgf, 4);
pa = M.plywoodAllowable(18, 'B', '90', 'short');
assert.strictEqual(pa.FbKgf, 100); assert.strictEqual(pa.EKgf, 40e3);

// 實固產品（型錄值）
const tb = M.steelSection(M.SECONDARY_OPTIONS[3], { steel });
near(tb.I, 175.4e4); near(tb.Z, 26.0e3); near(tb.Mallow, 5.5e6); near(tb.Vallow / 1e3, 79.5, 0.1);
const bb = M.steelSection(M.PRIMARY_OPTIONS[4], { steel });
near(bb.I, 1260e4); near(bb.Mallow, 26.8e6); near(bb.Vallow / 1e3, 200.5, 0.1);
const bbj = M.steelSection(M.PRIMARY_OPTIONS[4], { steel, joint: true });
near(bbj.Mallow, 13.0e6); near(bbj.Vallow, 90e3);
// 以容許彎矩檢核：TopBeam 簡支 w = 10 N/mm、L = 2000 → M = 5 kN·m (91%)
const tbc = D.checkBeam(10, 2000, tb, D.SUPPORT.simple, { ratio: 360, abs: 0 });
near(tbc.bend.act, 5.0); near(tbc.rb, 5 / 5.5, 1e-9); near(tbc.shear.act, 10);
near(D.checkBeam(10, tbc.Lmax, tb, D.SUPPORT.simple, { ratio: 360, abs: 0 }).ratio, 1, 1e-6);

// ---- 梁檢核 ----
// 簡支：w = 10 N/mm, L = 1000 mm → M = 1.25e6 N·mm, V = 5000 N, δ = 5wL⁴/384EI
const sec = { I: 1e6, Z: 1e4, Aw: 500, shearFactor: 1, E: 200000, Fb: 150, Fv: 100 };
let b = D.checkBeam(10, 1000, sec, D.SUPPORT.simple, { ratio: 360, abs: 0 });
near(b.M, 1.25e6); near(b.V, 5000); near(b.fb, 125); near(b.fv, 10);
near(b.delta, 5 * 10 * 1e12 / (384 * 2e11), 1e-6);
// 最大跨距：彎矩控制 sqrt(150*1e4/(0.125*10)) = 1095.4
near(b.Lmax, Math.min(Math.sqrt(150e4 / 1.25), Math.cbrt(2e11 / ((5 / 384) * 10 * 360))), 0.01);
// 在 Lmax 時檢核比恰為 1
const bm = D.checkBeam(10, b.Lmax, sec, D.SUPPORT.simple, { ratio: 360, abs: 0 });
near(bm.ratio, 1, 1e-6);
// 連續梁含撓度絕對值限制
const bc = D.checkBeam(10, 800, sec, D.SUPPORT.continuous, { ratio: 270, abs: 2 });
near(D.checkBeam(10, bc.Lmax, sec, D.SUPPORT.continuous, { ratio: 270, abs: 2 }).ratio, 1, 1e-6);

// ---- 系統設計 ----
const ply = M.plywoodSection(18, M.plywoodAllowable(18, 'A', '0', 'short'));
const res = D.designFormwork({
  pressure: 60, plywood: ply,
  secondary: M.steelSection(M.SECONDARY_OPTIONS[0], { steel, thickness: 2.3 }),
  primary: sec2C, s1: 250, s2: 600, s3: 900,
  support: 'continuous', defl: { ratio: 360, abs: 3 }, tieCapacity: 50,
});
assert.ok(res.ok);
near(res.members[0].w, 60); // 0.06 N/mm² × 1000 mm
near(res.members[1].w, 15); // 0.06 × 250
near(res.members[2].w, 36); // 0.06 × 600
near(res.tie.force, 0.06 * 600 * 900 / 1000); // 32.4 kN
near(res.tie.ratio, 32.4 / 50);

// 合板片數
const sh = D.plywoodSheets([800, 800, 800, 800], 4000, M.PLYWOOD_SIZES[0]);
assert.strictEqual(sh.total, 8); // 每面 1 × 2 片

// 柱箍：主墊條簡支、繫桿負擔一半
const resCol = D.designFormwork({
  pressure: 60, plywood: ply,
  secondary: M.steelSection(M.SECONDARY_OPTIONS[0], { steel, thickness: 2.3 }),
  primary: sec2C, s1: 250, s2: 600, s3: 900,
  support: 'continuous', defl: { ratio: 360, abs: 3 },
  primarySupport: 'simple', tieShare: 0.5,
});
near(resCol.members[2].M, 0.125 * 36 * 900 * 900);
near(resCol.members[1].M, 0.1 * 15 * 600 * 600); // 次墊條仍為連續
near(resCol.tie.force, 16.2);

console.log('Design tests passed');

// ---- 配置 ----
const LY = require('../layout.js');
let dd = LY.distribute([25, 1311, 1220], 250);
assert.deepStrictEqual(dd.positions.map(Math.round), [25, 264, 503, 742, 981, 1220, 1311]);
near(dd.maxGap, 239);
assert.deepStrictEqual(LY.combineLengths(8300, M.TOPBEAM_LENGTHS).pieces, [4800, 3600]);
assert.deepStrictEqual(LY.combineLengths(1906, M.BASEBEAM_LENGTHS).pieces, [2100]);
assert.deepStrictEqual(LY.combineLengths(6200, M.BASEBEAM_LENGTHS).pieces, [3000, 3000, 300]);
const g = LY.plywoodGrid(1336, 8300, 1220, 2440);
assert.deepStrictEqual(g.cols, [1220, 116]); assert.deepStrictEqual(g.rows.map(Math.round), [2440, 2440, 2440, 980]);
assert.deepStrictEqual(g.jointX, [1220]); assert.deepStrictEqual(g.jointZ, [2440, 4880, 7320]);
// 預設柱：1.3 × 1.3 m，淨高 8.3 m
const lay = LY.computeLayout({
  element: 'column', B: 1300, D: 1300, H: 8300, sheet: M.PLYWOOD_SIZES[0], orient: 'vertical',
  tPly: 18, dSec: 135, dPri: 200, wPri: 160, s1max: 250, s2max: 600,
  secLengths: M.TOPBEAM_LENGTHS, priLengths: M.BASEBEAM_LENGTHS,
});
near(lay.tieSpan, 1300 + 2 * (18 + 135 + 50));
assert.deepStrictEqual(lay.pri.pieces, [2100]);
assert.strictEqual(lay.splices, 0);
assert.ok(lay.sec.laps.length >= 1);
// 上頂樑並排搭接：每個搭接段內須有 2 排主墊條整寬壓住（柱：X、Y 向斷面帶 z-80 ～ z+240）
lay.sec.laps.forEach((lp) => {
  const inLap = lay.priZ.filter((z) => z - 80 >= lp.z0 && z + 240 <= lp.z1);
  assert.ok(inLap.length >= 2, `搭接段 ${lp.z0}～${lp.z1} 內主墊條不足 2 排`);
});
assert.ok(lay.sec.starts[0] === 0 && lay.sec.total >= 8300);
{
  // 預設主墊條 1500：搭接段 2 排壓住
  const l8 = LY.computeLayout({ element: 'column', B: 1300, D: 1300, H: 8300, sheet: M.PLYWOOD_SIZES[0], orient: 'vertical',
    tPly: 18, dSec: 135, dPri: 200, wPri: 160, s1max: 306, s2max: 1500, secLengths: M.TOPBEAM_LENGTHS, priLengths: M.BASEBEAM_LENGTHS });
  assert.strictEqual(l8.sec.laps.length, 1);
  assert.ok(l8.priZ.filter((z) => z - 80 >= l8.sec.laps[0].z0 && z + 240 <= l8.sec.laps[0].z1).length >= 2);
  assert.ok(l8.s2act <= 1500 + 1e-6 && l8.bottomGap <= 500 && l8.topGap <= 500);
  const lw2 = LY.computeLayout({ element: 'wall', B: 6000, D: 300, H: 12000, sheet: M.PLYWOOD_SIZES[0], orient: 'vertical',
    tPly: 18, dSec: 135, dPri: 200, wPri: 160, s1max: 306, s2max: 1500, s3max: 1200, secLengths: M.TOPBEAM_LENGTHS, priLengths: M.BASEBEAM_LENGTHS });
  // 牆：上頂樑沿牆長搭接，搭接段內 2 支直立蜂巢鋼整寬壓住
  assert.ok(lw2.wall && lw2.sec.laps.length >= 1);
  lw2.sec.laps.forEach((lp) => assert.ok(lw2.priX.filter((x) => x - 80 >= lp.z0 && x + 80 <= lp.z1).length >= 2));
}
assert.ok(lay.s2act <= 600 && lay.s1act <= 250);
// 接縫處必有次墊條
lay.faces.forEach((f) => f.grid.jointX.forEach((x) => assert.ok(f.secX.some((s) => Math.abs(s - x) < 30))));
// 牆：直立蜂巢鋼（長 H − 100）、螺桿沿蜂巢鋼上下、夾板水平接縫有上頂樑
const lw = LY.computeLayout({
  element: 'wall', B: 6000, D: 300, H: 3000, sheet: M.PLYWOOD_SIZES[0], orient: 'vertical',
  tPly: 18, dSec: 135, dPri: 200, wPri: 160, s1max: 250, s2max: 600, s3max: 1200,
  secLengths: M.TOPBEAM_LENGTHS, priLengths: M.BASEBEAM_LENGTHS,
});
assert.deepStrictEqual(lw.pri.pieces, [3000]);
assert.strictEqual(lw.splicesPerBeam, 0);
assert.ok(lw.s3act <= 1200 && lw.s2act <= 600 && lw.s1act <= 250);
lw.faces[0].grid.jointZ.forEach((z) => assert.ok(lw.secZ.some((s) => Math.abs(s - z) < 30)));
lw.tieZ.forEach((z) => assert.ok(lw.secZ.every((s) => Math.abs(s - z) >= 60)));
assert.strictEqual(lw.quantities.ties, lw.priX.length * lw.tieZ.length);
// maxLoad 與 checkBeam 一致
const wm = D.maxLoad(bb, 1706, D.SUPPORT.simple, { ratio: 360, abs: 3 });
near(D.checkBeam(wm, 1706, bb, D.SUPPORT.simple, { ratio: 360, abs: 3 }).ratio, 1, 1e-9);
// 主墊條配置：間距 ≤ s、端部懸臂 ≤ aMax，層數最少
{
  const p1 = LY.priLevels(8300, [4800], 1500, 500);
  assert.ok(p1.positions.includes(4800));
  assert.ok(p1.maxGap <= 1500 && p1.bottomGap <= 500 && p1.topGap <= 500);
  assert.strictEqual(p1.positions.length, 7); // 下 4 層、上 3 層之最少層數
  const p2 = LY.priLevels(8300, [], 1500, 800);
  assert.ok(p2.maxGap <= 1500 && p2.bottomGap <= 800 && p2.topGap <= 800);
  assert.strictEqual(p2.positions.length, 6); // ceil((8300 − 1600)/1500) + 1
  p2.positions.forEach((z) => assert.strictEqual(z % 10, 0));
}
const pl = LY.priLevels(12000, [4800, 9600], 1500, 500);
assert.ok(pl.maxGap <= 1500 && pl.bottomGap <= 500 && pl.topGap <= 500);
// 懸臂檢核
{
  const c = D.checkBeam(13.41, 600, tb, D.SUPPORT.cantilever, D.cantDefl({ ratio: 360, abs: 0 }));
  near(c.M, 13.41 * 600 * 600 / 2, 1e-6);
  near(c.deltaAllow, 600 / 180, 1e-9);
  near(c.delta, 13.41 * 600 ** 4 / (8 * tb.E * tb.I), 1e-9);
}
// 繫桿安全荷重
const tr = M.TIE_RODS;
near(tr.find((x) => x.key === 'BS17').safeKN, 7200 * 0.00980665, 1e-9);
assert.ok(!tr.find((x) => x.key === 'BS10')); // 無 WN-92P／WN-94 規格，不列入
assert.ok(!tr.find((x) => x.key === 'BS26')); // Ø26 僅用於單面牆模
assert.strictEqual(M.tieWith(tr.find((x) => x.key === 'TR17'), 'WN-94').plate.safe, 10100);
assert.strictEqual(M.tieWith(tr.find((x) => x.key === 'BS21'), 'WN-94').plate.code, 'WN-92P'); // WN-94 無 Ø21 → WN-92P
// 撓度只設絕對值或只設 L/n
const bAbs = D.checkBeam(10, 800, sec, D.SUPPORT.continuous, { ratio: 0, abs: 3 });
near(bAbs.deltaAllow, 3);
near(D.checkBeam(10, bAbs.Lmax, sec, D.SUPPORT.continuous, { ratio: 0, abs: 3 }).ratio, 1, 1e-6);
const bRat = D.checkBeam(10, 900, sec, D.SUPPORT.simple, { ratio: 360, abs: 0 });
near(bRat.deltaAllow, 2.5);
const wmR = D.maxLoad(tb, 1500, D.SUPPORT.continuous, { ratio: 360, abs: 0 });
near(D.checkBeam(wmR, 1500, tb, D.SUPPORT.continuous, { ratio: 360, abs: 0 }).ratio, 1, 1e-9);
// 合板與鋼材分別採用撓度限制
const r2 = D.designFormwork({
  pressure: 60, plywood: ply, secondary: tb, primary: bb, s1: 250, s2: 900, s3: 1200,
  support: 'continuous', deflPly: { ratio: 0, abs: 3 }, deflSteel: { ratio: 360, abs: 0 },
});
near(r2.members[0].deltaAllow, 3); near(r2.members[1].deltaAllow, 2.5); near(r2.members[2].deltaAllow, 1200 / 360);
console.log('Layout tests passed');

// 柱風車式包角：四面配置相同，接縫處必有次墊條
{
  const lc = LY.computeLayout({ element: 'column', B: 1300, D: 1300, H: 8300, sheet: M.PLYWOOD_SIZES[0], orient: 'vertical',
    tPly: 18, dSec: 135, dPri: 200, wPri: 160, s1max: 320, s2max: 1500, aMax: 760, secLengths: M.TOPBEAM_LENGTHS, priLengths: M.BASEBEAM_LENGTHS });
  assert.deepStrictEqual(lc.faces[0].secX, lc.faces[1].secX);
  lc.faces.forEach((f) => f.grid.jointX.forEach((x) => assert.ok(f.secX.some((s) => Math.abs(s - x) < 1e-6))));
  // 合板：整片 12 + 裁切 3（1220×980 每張 2 片；98 寬條共用）
  assert.strictEqual(lc.quantities.plywood.full, 12);
  assert.strictEqual(lc.quantities.plywood.sheets, 15);
  const pk = LY.packPlywood([[1220, 980], [1220, 980]], { w: 1220, l: 2440 });
  assert.strictEqual(pk.sheets, 1);
  console.log('Packing tests passed');
}

// 依實際側壓分佈：上段間距可放大
{
  const H = 8300, pmax = 43.88, g = 23.54;
  const sFn = (z) => Math.min(2000, 1500 * pmax / Math.max(Math.min(g * (H - z) / 1000, pmax), 0.5));
  const pv = LY.priLevels(H, [], sFn, 600, 130, 130, 400, { aTop: 900 });
  const pu = LY.priLevels(H, [], 1500, 600, 130, 130, 400);
  assert.ok(pv.positions.length <= pu.positions.length);
  assert.ok(pv.bottomGap <= 400);
  for (let i = 1; i < pv.positions.length; i++) assert.ok(pv.positions[i] - pv.positions[i - 1] <= sFn(pv.positions[i - 1]) + 10);
}
// 柱內繫：螺桿穿柱，避開上頂樑
{
  const li = LY.computeLayout({ element: 'column', tieMode: 'inside', B: 1300, D: 1300, H: 8300, sheet: M.PLYWOOD_SIZES[0], orient: 'vertical',
    tPly: 18, dSec: 135, dPri: 200, wPri: 160, s1max: 306, s2max: 1500, s3max: 1200, aMax: 600, secLengths: M.TOPBEAM_LENGTHS, priLengths: M.BASEBEAM_LENGTHS });
  assert.strictEqual(li.tieMode, 'inside');
  assert.ok(li.tieX.length >= 2 && li.s3act <= 1200);
  li.tieX.forEach((x) => assert.ok(li.faces[0].secX.every((sx) => Math.abs(sx - (x + 18)) >= 60)));
  assert.ok(li.pri.total < 2100);
  assert.strictEqual(M.BRACES.find((b) => 3270 >= b.min && 3270 <= b.max).tube, 'Ø76×4.5t');
  console.log('Inside-tie & pressure-profile tests passed');
}

// 斜撐軸壓（AISC-ASD89）
{
  const D2 = require('../design.js'), M2 = require('../materials.js');
  const a = D2.braceCapacity({ type: 'adj', L: 3270, model: M2.BRACES.find((b) => b.key === 'AB4'), Fy: 235 });
  assert.ok(a.Pa > 50 && a.Pa < 75, 'adj brace Pa');
  const b = D2.braceCapacity({ type: 'bb', L: 3270, bb: M2.SUCOOT.BaseBeam, adj: M2.BB_ADJUSTER, adjLen: 400, Fy: 235 });
  assert.ok(b.Pa > a.Pa, 'bb brace stronger');
  assert.ok(Math.abs(D2.FaASD(250, 200000, 0) - 150) < 0.1, 'Fa at KL/r=0 = 0.6Fy');
  console.log('Brace axial tests passed');
}

// 牆：螺桿閃過蜂巢鋼加勁板／封板，斜撐插銷孔不落在加勁板
{
  const LY2 = require('../layout.js'), M2 = require('../materials.js');
  const L = LY2.computeLayout({ element: 'wall', B: 6000, D: 250, H: 8300, sheet: { w: 1220, l: 2440 }, orient: 'vertical', tPly: 18, dSec: 135, dPri: 200, wPri: 160,
    s1max: 271, s2max: 1050, aMax: 580, botMin: 300, botMax: 400, secLengths: M2.TOPBEAM_LENGTHS, priLengths: M2.BASEBEAM_LENGTHS, stiffeners: M2.BASEBEAM_STIFFENERS });
  assert.ok(L.priObst.length > 6);
  L.tieZ.forEach((z) => L.priObst.forEach((o) => assert.ok(Math.abs(o.z - z) >= o.t / 2 + L.tieClear - 1e-6)));
  L.pinZ.forEach((z) => L.priObst.forEach((o) => assert.ok(Math.abs(o.z - z) >= 20)));
  console.log('BaseBeam stiffener tests passed');
}

// 盤帽 WN-92P 對應螺桿牙型；容許 = min(螺桿, 盤帽)
{
  const M2 = require('../materials.js');
  const t17 = M2.TIE_RODS.find((x) => x.key === 'TR17');
  assert.strictEqual(t17.plate.code, 'WN-92P'); assert.strictEqual(t17.plate.thread, '鋼筋牙'); assert.strictEqual(t17.safeKgf, 7200);
  assert.strictEqual(M2.TIE_RODS.find((x) => x.key === 'BS21').plate.safe, 12350);
  console.log('Plate nut tests passed');
}

// 牆模系統單元：2.44 m 單元（TB2400、蜂巢鋼 2 支 @1.7 m）、槽鋼、緊結、鋼管
{
  const LY2 = require('../layout.js'), M2 = require('../materials.js');
  const arr = LY2.arrangeWallUnits(7320, 2440, M2.WALL_UNITS.map((u) => u.w));
  assert.deepStrictEqual(arr.list, [2440, 2440, 2440]);
  assert.deepStrictEqual(LY2.uniformWallUnits(6000, 2440).list, [2440, 2440, 2440]); // 預設全用 2.44 m，足長
  assert.deepStrictEqual(LY2.uniformWallUnits(4880, 2440).list, [2440, 2440]);
  assert.ok(LY2.arrangeWallUnits(6000, 2440, M2.WALL_UNITS.map((u) => u.w), 600, true).gap <= 0);
  assert.strictEqual(M2.PLATFORM.pins, 1); assert.strictEqual(M2.PLATFORM.bracket.H, 80); // 新式施工平台（公司圖塊）：托架 □80×40×4t，插銷 ×1
  const L = LY2.computeLayout({ element: 'wall', B: 7320, D: 300, H: 6000, sheet: { w: 1220, l: 2440 }, orient: 'vertical', tPly: 18, dSec: 135, dPri: 200, wPri: 160,
    s1max: 270, s3max: 1200, botMin: 300, botMax: 400, secLengths: M2.TOPBEAM_LENGTHS, priLengths: M2.BASEBEAM_LENGTHS, stiffeners: M2.BASEBEAM_STIFFENERS,
    wallUnits: M2.WALL_UNITS, mainUnit: 2440, unitType: 'rc', pipeMax: 2400 });
  assert.strictEqual(L.priX.length, 6);
  assert.ok(Math.abs(L.priX[1] - L.priX[0] - 1700) < 1e-6 && Math.abs(L.priX[0] - 370) < 1e-6);
  assert.deepStrictEqual(L.quantities.secondary, { 2400: L.secZ.length * 2 * 3 });
  assert.deepStrictEqual(L.quantities.channel, { 2000: 6 });
  assert.strictEqual(L.quantities.chanBolts, 6 * 2 * 2);
  assert.ok(L.pipeGaps.every((g) => g <= 2400 + 1e-6));
  L.pipeZ.forEach((z) => { assert.ok(L.pinZ.includes(z)); assert.ok(L.tieZ.every((t) => Math.abs(t - z) >= 150)); });
  assert.strictEqual(L.quantities.clamps, 2 * 3 * L.pipeZ.length * 2); // 每單元 2 支蜂巢鋼 × 3 單元 × 層數 × 雙面
  const S = LY2.computeLayout({ element: 'wall', B: 3050, D: 300, H: 3000, sheet: { w: 1220, l: 2440 }, orient: 'vertical', tPly: 18, dSec: 135, dPri: 200, wPri: 160,
    s1max: 270, s3max: 1200, secLengths: M2.TOPBEAM_LENGTHS, priLengths: M2.BASEBEAM_LENGTHS, wallUnits: M2.WALL_UNITS, mainUnit: 3050, unitType: 'scc' });
  assert.strictEqual(S.priX.length, 4); assert.strictEqual(S.secSpan, 850); assert.deepStrictEqual(S.quantities.channel, { 2000: 2, 1000: 2 }); // 4@850：L2.0 串接 L1.0（裁半）
  assert.strictEqual(S.quantities.chanBolts, ((2 + 2 + 1) + (1 + 2)) * 2); // 共用蜂巢鋼處錯開各 1 組
  // 1.22 → 槽鋼／鋼管 L1000、斜拉 L2000；3.66 → L3500；斜拉每相鄰兩層 1 支；底端槽鋼可選
  const base = { element: 'wall', D: 300, H: 6000, sheet: { w: 1220, l: 2440 }, orient: 'vertical', tPly: 18, dSec: 135, dPri: 200, wPri: 160,
    s1max: 270, s3max: 1200, secLengths: M2.TOPBEAM_LENGTHS, priLengths: M2.BASEBEAM_LENGTHS, wallUnits: M2.WALL_UNITS, unitType: 'rc', pipeMax: 2400 };
  const U1 = LY2.computeLayout({ ...base, B: 1220, mainUnit: 1220 });
  assert.deepStrictEqual(U1.quantities.channel, { 1000: 2 });
  assert.ok(Object.keys(U1.quantities.pipe).every((k) => +k === 1000));
  const sg = U1.units[0].segs[0];
  assert.strictEqual(sg.diags.length, U1.pipeZ.length - 1);
  sg.diags.forEach((d) => { assert.ok(d.len >= d.h); assert.ok(d.run <= 1220 + 1e-6); });
  const U3 = LY2.computeLayout({ ...base, B: 3660, mainUnit: 3660 });
  assert.deepStrictEqual(U3.quantities.channel, { 2000: 4 }); // 3@1700：2 支 L2.0 串接
  assert.ok(U3.units[0].chans.every((c) => c.shifted)); // 端距 130 < 150：內移 100，各處 1 組
  assert.strictEqual(U3.quantities.chanBolts, 4 * 2);
  assert.deepStrictEqual(U3.quantities.pipe, { 2000: U3.pipeZ.length * 2 * 2 }); // 鋼管同樣 L2.0 × 2 串接
  assert.strictEqual(U3.quantities.clamps, (2 + 2) * U3.pipeZ.length * 2); // 共用蜂巢鋼處兩支鋼管各 1 個緊結
  U3.pipeAlt.forEach((z, k) => { assert.ok(U3.pinZ.includes(z) && z !== U3.pipeZ[k]); assert.ok(U3.tieZ.every((t) => Math.abs(t - z) >= 150)); });
  assert.ok(!U3.unitWarn.length);
  assert.ok(!U3.unitWarn.some((t) => t.includes('伸出')));
  assert.deepStrictEqual(LY2.computeLayout({ ...base, B: 3050, mainUnit: 3050 }).quantities.channel, { 2000: 2 });
  const UB = LY2.computeLayout({ ...base, B: 7320, mainUnit: 2440, chanBottom: true });
  assert.deepStrictEqual(UB.quantities.channel, { 2000: 12 });
  assert.strictEqual(UB.quantities.diagTotal, 3 * (UB.pipeZ.length - 1) * 2);
  const UM = LY2.computeLayout({ ...base, B: 7320, mainUnit: 2440, unitOverride: { 2440: { chan: 0, pipe: 0, diag: 3500 } } });
  assert.ok(UM.quantities.diag[3500] > 0);
  // 單面牆模（螺桿焊牆內鋼筋）：模板構件數量減半，螺桿數不變，螺桿長度依輸入
  const D2 = LY2.computeLayout({ ...base, B: 4880, mainUnit: 2440 });
  const O1 = LY2.computeLayout({ ...base, B: 4880, mainUnit: 2440, oneSide: true, tieLenIn: 1800 });
  assert.strictEqual(O1.oneSide, true);
  assert.strictEqual(O1.tieLen, 1800);
  assert.strictEqual(O1.quantities.ties, D2.quantities.ties);
  assert.strictEqual(O1.quantities.clamps * 2, D2.quantities.clamps);
  assert.strictEqual(O1.quantities.chanBolts * 2, D2.quantities.chanBolts);
  Object.entries(D2.quantities.primary).forEach(([l, n]) => assert.strictEqual(O1.quantities.primary[l] * 2, n));
  Object.entries(D2.quantities.secondary).forEach(([l, n]) => assert.strictEqual(O1.quantities.secondary[l] * 2, n));
  console.log('Wall unit tests passed');
}
