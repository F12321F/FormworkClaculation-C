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
