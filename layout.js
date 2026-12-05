/**
 * 模板配置計算（純函式）
 * 依合板尺寸、墊條最大間距配置次墊條、主墊條位置，並選定構件長度與數量。
 * 單位：mm
 */
(function (root) {
  'use strict';

  /**
   * 在必要位置之間等分補點，使相鄰間距不超過 maxSpacing
   * @param {number[]} required 必要位置（會排序、合併過近者）
   * @param {number} maxSpacing
   * @param {number} [mergeTol=60] 相距小於此值之必要位置合併為一點
   */
  function distribute(required, maxSpacing, mergeTol = 60) {
    const req = [...required].sort((a, b) => a - b);
    const merged = [];
    req.forEach((x) => {
      const last = merged[merged.length - 1];
      if (last !== undefined && x - last < mergeTol) merged[merged.length - 1] = (last + x) / 2;
      else merged.push(x);
    });
    const pos = [merged[0]];
    let maxGap = 0;
    for (let i = 1; i < merged.length; i++) {
      const a = merged[i - 1], b = merged[i], len = b - a;
      const n = Math.max(1, Math.ceil(len / maxSpacing - 1e-9));
      for (let k = 1; k <= n; k++) pos.push(a + (len * k) / n);
      maxGap = Math.max(maxGap, len / n);
    }
    return { positions: pos, maxGap };
  }

  /**
   * 主墊條高度位置（距模板底 z）
   * - 次墊條接頭處必設；接頭之間以不超過 s 等分
   * - 最下（上）接頭往下（上）以固定間距 s 逐層配置，使間距為整數值
   * - 端部懸臂大於 edgeMax 時，於距端 edge 處加設一層
   * - 無接頭時自距底 edge 起往上配置
   */
  function priLevels(H, joints, s, edge, edgeMax) {
    const lo = edge, hi = H - edge;
    const js = joints.filter((z) => z >= lo && z <= hi).sort((a, b) => a - b);
    let pos;
    if (js.length) {
      pos = js.length > 1 ? distribute(js, s, 1).positions : [js[0]];
      for (let z = js[0] - s; z >= Math.min(lo, edgeMax) - 1e-6 && z >= 0.5 * edge; z -= s) pos.unshift(z);
      for (let z = js[js.length - 1] + s; z <= H - 0.5 * edge + 1e-6; z += s) pos.push(z);
    } else {
      pos = [];
      for (let z = lo; z <= H - 0.5 * edge + 1e-6; z += s) pos.push(z);
    }
    if (pos[0] > edgeMax) pos.unshift(lo);
    if (H - pos[pos.length - 1] > edgeMax) pos.push(hi);
    let maxGap = 0;
    for (let i = 1; i < pos.length; i++) maxGap = Math.max(maxGap, pos[i] - pos[i - 1]);
    return { positions: pos, maxGap, bottomGap: pos[0], topGap: H - pos[pos.length - 1] };
  }

  /** 以標準長度組合達到所需長度：先取最長者，餘數取不小於餘數之最短標準長度 */
  function combineLengths(need, std) {
    const max = std[std.length - 1];
    const pieces = [];
    let rest = need;
    while (rest > max) { pieces.push(max); rest -= max; }
    if (rest > 0) pieces.push(std.find((l) => l >= rest - 1e-9));
    return { pieces, total: pieces.reduce((a, b) => a + b, 0) };
  }

  /**
   * 搭接組合（構件不能對接續接時，如上頂樑）：上下兩支重疊 lap 以上，
   * 搭接段由主墊條壓住。下段取最長標準長度，最上一支取足夠之最短長度，
   * 多出之長度併入第一個搭接段，使構件上下端與模板齊平。
   * @returns {{pieces:number[], total:number, laps:{z0:number,z1:number,len:number}[]}}
   */
  function lapLengths(need, std, lap) {
    const max = std[std.length - 1];
    if (need <= max) { const l = std.find((x) => x >= need - 1e-9); return { pieces: [l], total: l, laps: [] }; }
    for (let n = 2; n < 50; n++) {
      const rest = need + (n - 1) * lap - (n - 1) * max;
      const last = std.find((l) => l >= rest - 1e-9);
      if (last === undefined || rest > max) continue;
      const pieces = [...Array(n - 1).fill(max), last];
      const extra = pieces.reduce((a, b) => a + b, 0) - need - (n - 1) * lap;
      const laps = [];
      let top = 0; // 目前已覆蓋之高度
      pieces.forEach((l, i) => {
        const start = i === 0 ? 0 : top - (lap + (i === 1 ? extra : 0));
        if (i > 0) laps.push({ z0: start, z1: top, len: top - start });
        top = start + l;
      });
      return { pieces, total: need, laps };
    }
    return { pieces: [need], total: need, laps: [] };
  }

  /**
   * 合板分割：沿寬度、高度先排整片，餘數為裁切片
   * @param {number} W 面寬
   * @param {number} H 高度
   * @param {number} pw 合板沿面寬方向尺寸
   * @param {number} ph 合板沿高度方向尺寸
   */
  function plywoodGrid(W, H, pw, ph) {
    const split = (L, s) => {
      const n = Math.floor(L / s + 1e-9);
      const parts = Array(n).fill(s);
      const r = L - n * s;
      if (r > 0.5) parts.push(r);
      return parts;
    };
    const cols = split(W, pw); // 由左至右
    const rows = split(H, ph); // 由下至上（裁切片在頂部）
    const cum = (a) => a.slice(0, -1).reduce((acc, v) => [...acc, (acc[acc.length - 1] || 0) + v], []);
    return { cols, rows, jointX: cum(cols), jointZ: cum(rows) };
  }

  /** 由整片合板裁切所需片數（估算，同尺寸片可共用一張） */
  function sheetsForPieces(pieces, sheet) {
    const groups = {};
    pieces.forEach(([w, h]) => {
      const k = `${Math.round(w)}×${Math.round(h)}`;
      groups[k] = groups[k] || { w, h, n: 0 };
      groups[k].n++;
    });
    let sheets = 0;
    const list = Object.values(groups).map((g) => {
      const fit = (a, b) => Math.floor(sheet.w / a + 1e-9) * Math.floor(sheet.l / b + 1e-9);
      const pps = Math.max(fit(g.w, g.h), fit(g.h, g.w), 1);
      const need = Math.ceil(g.n / pps);
      sheets += need;
      return { ...g, perSheet: pps, sheets: need };
    });
    return { sheets, list };
  }

  /**
   * 計算整體配置
   * @param {object} p
   * @param {'column'|'wall'} p.element
   * @param {number} p.B 柱寬 / 牆長 (mm)
   * @param {number} p.D 柱深 / 牆厚 (mm)
   * @param {number} p.H 模板高度（淨澆置高度）(mm)
   * @param {object} p.sheet 合板 { w, l }
   * @param {'vertical'|'horizontal'} p.orient 合板直放 / 橫放
   * @param {number} p.tPly 合板厚
   * @param {number} p.dSec 次墊條深度
   * @param {number} p.dPri 主墊條深度
   * @param {number} p.wPri 主墊條寬度（立面高度）
   * @param {number} p.s1max 次墊條最大間距
   * @param {number} p.s2max 主墊條最大間距
   * @param {number} [p.s3max] 牆：繫桿最大水平間距
   * @param {number[]} p.secLengths 次墊條標準長度（null = 不分段）
   * @param {number[]} p.priLengths 主墊條標準長度（null = 不分段）
   * @param {number} [p.edge=200] 主墊條距模板上下緣
   * @param {number} [p.tieClear=50] 柱：繫桿與鄰面次墊條之淨距
   * @param {number} [p.tieOverhang=100] 主墊條伸出繫桿外之長度
   */
  function computeLayout(p) {
    const edge = p.edge ?? 200;
    const tieClear = p.tieClear ?? 50;
    const over = p.tieOverhang ?? 100;
    const isCol = p.element === 'column';
    const pw = p.orient === 'horizontal' ? p.sheet.l : p.sheet.w;
    const ph = p.orient === 'horizontal' ? p.sheet.w : p.sheet.l;

    // 各模板面寬：柱 X 面包覆 Y 面合板端部
    const faces = isCol
      ? [
        { key: 'X', label: 'X 向面', width: p.B + 2 * p.tPly, count: 2 },
        { key: 'Y', label: 'Y 向面', width: p.D, count: 2 },
      ]
      : [{ key: 'W', label: '牆面', width: p.B, count: 2 }];

    let s1act = 0;
    const plyPieces = [];
    faces.forEach((f) => {
      f.grid = plywoodGrid(f.width, p.H, pw, ph);
      // 次墊條：面板兩側邊緣（中心距邊 25 mm）、所有垂直接縫處必設
      const half = 25;
      const req = [half, f.width - half, ...f.grid.jointX];
      const d = distribute(req, p.s1max);
      f.secX = d.positions;
      f.s1 = d.maxGap;
      s1act = Math.max(s1act, d.maxGap);
      for (let c = 0; c < f.count; c++) {
        f.grid.cols.forEach((w) => f.grid.rows.forEach((h) => plyPieces.push([w, h])));
      }
    });

    // 次墊條長度分段（自底部起）：以搭接方式接長，搭接段中心配置主墊條
    const lapMin = p.secLapMin ?? ((p.wPri || 160) + 100);
    const sec = p.secLengths ? lapLengths(p.H, p.secLengths, lapMin) : { pieces: [p.H], total: p.H, laps: [] };
    sec.lapMin = lapMin;
    // 主墊條高度位置：搭接段內之主墊條可在「整寬落在搭接段內」範圍內移動，取層數最少者
    const halfW = (p.wPri || 160) / 2;
    const centers = sec.laps.map((l) => (l.z0 + l.z1) / 2);
    let dLo = 0, dHi = 0;
    sec.laps.forEach((l, i) => { dLo = Math.max(dLo === 0 && i === 0 ? -Infinity : dLo, l.z0 + halfW - centers[i]); dHi = Math.min(i === 0 ? Infinity : dHi, l.z1 - halfW - centers[i]); });
    let best = null;
    const cands = [0];
    if (sec.laps.length && dHi > dLo) for (let d = Math.ceil(dLo / 10) * 10; d <= dHi + 1e-9; d += 10) cands.push(d);
    cands.forEach((d) => {
      const js = centers.map((c) => Math.round(c + d));
      const r = priLevels(p.H, js, p.s2max, edge, p.edgeMax ?? 500);
      const key = [r.positions.length, Math.round(r.maxGap), Math.abs(d)];
      if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) best = { key, r, js };
    });
    const secJointZ = best.js;
    const pz = best.r;
    const priZ = pz.positions;
    const s2act = pz.maxGap;

    // 主墊條跨距 / 長度
    let tieSpan, priNeed, tiesPerLevel, tieX = null, s3act;
    const assembly = p.tPly + p.dSec; // 合板 + 次墊條
    if (isCol) {
      tieSpan = Math.max(p.B, p.D) + 2 * (assembly + tieClear);
      priNeed = tieSpan + 2 * over;
      tiesPerLevel = 4; // X、Y 各 2 支
      s3act = tieSpan;
    } else {
      const d3 = distribute([edge, p.B - edge], p.s3max, 1);
      tieX = d3.positions;
      s3act = d3.maxGap;
      tieSpan = s3act;
      priNeed = p.B + 2 * over;
      tiesPerLevel = tieX.length;
    }
    const pri = p.priLengths ? combineLengths(priNeed, p.priLengths) : { pieces: [priNeed], total: priNeed };
    const splicesPerBeam = pri.pieces.length - 1;
    const beamsPerLevel = isCol ? 4 : 2;

    // 繫桿長度估算
    const tieLen = isCol
      ? Math.max(p.B, p.D) + 2 * (assembly + p.dPri) + 2 * 150
      : p.D + 2 * (assembly + p.dPri) + 2 * 150;

    const ply = sheetsForPieces(plyPieces, p.sheet);
    const secLines = faces.reduce((n, f) => n + f.secX.length * f.count, 0);
    const levels = priZ.length;

    // 材料數量
    const secCount = {};
    sec.pieces.forEach((l) => { secCount[l] = (secCount[l] || 0) + secLines; });
    const priCount = {};
    pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + levels * beamsPerLevel; });

    return {
      faces, pw, ph, H: p.H, edge,
      s1act, s2act, s3act, bottomGap: pz.bottomGap, topGap: pz.topGap, tieSpan, tieX, tiesPerLevel, tieLen,
      sec, secJointZ, secLines, priZ, levels,
      pri, priNeed, splicesPerBeam, beamsPerLevel,
      splices: splicesPerBeam * beamsPerLevel * levels,
      quantities: {
        plywood: ply,
        secondary: secCount,
        primary: priCount,
        ties: tiesPerLevel * levels,
      },
    };
  }

  const api = { distribute, priLevels, combineLengths, lapLengths, plywoodGrid, sheetsForPieces, computeLayout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkLayout = api;
})(typeof self !== 'undefined' ? self : this);
