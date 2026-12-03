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
console.log('All tests passed');
