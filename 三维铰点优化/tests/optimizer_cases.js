/* optimizer_cases.js — 铰点位置优化核心回归（Node 直接运行）
 * 运行： node tests/optimizer_cases.js
 * 同时输出 matlab参考/case.json 供 MATLAB 独立核验。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
globalThis.window = globalThis;
for (const f of ['js/core/linalg.js', 'js/core/units.js', 'js/core/vec3.js', 'js/core/model.js',
  'js/core/solver.js', 'js/core/optimizer.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
}
const M = App.model, S = App.solver, O = App.optimizer;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}

/* 三维双油缸静定算例：2 刚体 + 6 铰点（3 接地锚点），E=30、m=30 */
function makeDualCylinderWs() {
  const ws = M.makeWorkspace('双缸测试', 'kg_m_s_N');
  ws.gravity.enabled = false;
  function g(x, y, z, fix) {
    const j = M.makeJoint(ws, x, y, z);
    if (fix) j.fixedX = j.fixedY = j.fixedZ = true;
    return j;
  }
  const j1 = g(0, 0, 0, true), j2 = g(2.0, 0.6, 0), j3 = g(0.9, 1.4, 0),
        j4 = g(3.6, 1.0, 0), jA1 = g(-0.5, 2.2, 0.8, true), jA2 = g(2.8, 2.4, 0.9, true);
  const c1 = M.makeComponent(ws, 'n3'), old1 = c1.hinges.map((h) => h.jointId);
  c1.hinges[0].jointId = j1.id; c1.hinges[1].jointId = j2.id; c1.hinges[2].jointId = j3.id;
  c1.hinges[0].dof = { x: true, y: true, z: true, rx: true, ry: false, rz: false };
  const c2 = M.makeComponent(ws, 'n2'), old2 = c2.hinges.map((h) => h.jointId);
  c2.hinges[0].jointId = j2.id; c2.hinges[1].jointId = j4.id;
  c2.hinges[0].dof = { x: true, y: true, z: true, rx: true, ry: false, rz: false };
  ws.joints = ws.joints.filter((j) => !old1.includes(j.id) && !old2.includes(j.id));
  const cy1 = M.makeCylinder(ws, jA1.id, j3.id, { name: '油缸1', tensionLimit: 4000, compressionLimit: 4000 });
  const cy2 = M.makeCylinder(ws, jA2.id, j4.id, { name: '油缸2', tensionLimit: 4000, compressionLimit: 4000 });
  M.makeLoad(ws, c1.id, { jointId: j3.id, fz: -900 });
  M.makeLoad(ws, c2.id, { jointId: j4.id, fy: -500, fz: -2000 });
  return { ws, cy1, cy2, j1, j2, j3, j4, jA1, jA2, c1, c2 };
}

console.log('\n算例装配与优化配置');
const { ws, cy1, cy2, j1, j2, j3, j4, jA1, jA2, c1, c2 } = makeDualCylinderWs();
const r0 = S.analyze(ws);
check('三维双缸模型静定（E=30、约束=30、秩=30）',
  r0.status === 'determinate' && r0.equations === 30 && r0.unknowns === 30 && r0.rank === 30,
  r0.status + ' ' + r0.equations + '/' + r0.unknowns + '/' + r0.rank);
const cfg = O.buildConfig(ws, { maxEvals: 1200, starts: 3 });
check('默认仅选待求油缸两端非锁定铰点（2 活动端 × 3 轴 = 6 变量，接地端排除）', cfg.vars.length === 6, cfg.vars.length + ' 变量');
check('默认生成油缸长度上下界与构件骨架边长保持约束',
  Object.keys(cfg.cylinderBounds).length === 2 && cfg.edges.length === 4);
check('基准最大缸力归一化基准 refMax 与初始最大 |N| 一致',
  Math.abs(cfg.refMax - Math.max(Math.abs(r0.cylinders[cy1.id].N), Math.abs(r0.cylinders[cy2.id].N))) < 1e-6);

console.log('\n优化收敛与约束满足');
const t0 = Date.now();
const res = O.optimize(ws, cfg);
const ms = Date.now() - t0;
const bF = Math.max(Math.abs(res.before.forces[cy1.id].N), Math.abs(res.before.forces[cy2.id].N));
const aF = Math.max(Math.abs(res.after.forces[cy1.id].N), Math.abs(res.after.forces[cy2.id].N));
check('优化降低最大油缸力且全部约束满足',
  res.feasible && aF < bF * 0.8 && res.after.status === 'determinate',
  'J ' + res.before.perf.toFixed(4) + ' → ' + res.after.perf.toFixed(4) + '，最大缸力 ' + bF.toFixed(1) + ' → ' + aF.toFixed(1) + ' N（' + ms + ' ms，' + res.evalCount + ' 次）');
check('优化后油缸长度均在设定范围内', (ws.cylinders || []).every((cy) => {
  const L = res.after.lengths[cy.id], b = cfg.cylinderBounds[cy.id];
  return L >= b.minLen - 1e-9 && L <= b.maxLen + 1e-9;
}));
check('优化后构件骨架边长均在保持范围内', cfg.edges.every((e) => {
  const L = M.distanceJoints(res.wsBest, e.a, e.b);
  return L >= e.minLen - 1e-9 && L <= e.maxLen + 1e-9;
}));
check('接地锚点与全局原点未被改动', ['x', 'y', 'z'].every((ax) =>
  Math.abs(res.wsBest.joints.find((j) => j.id === j1.id)[ax] - j1[ax]) < 1e-12 &&
  Math.abs(res.wsBest.joints.find((j) => j.id === jA1.id)[ax] - jA1[ax]) < 1e-12));
check('同一随机种子重复优化结果一致（确定性）', (() => {
  const r2 = O.optimize(ws, cfg);
  return r2.evalCount === res.evalCount && Math.abs(r2.after.J - res.after.J) < 1e-12;
})());
check('收敛历史单调不增（保留最优）', res.history.every((v, i) => i === 0 || v <= res.history[i - 1] + 1e-12));

console.log('\n约束与边界行为');
{
  const cfgTight = O.buildConfig(ws, { maxEvals: 300, starts: 1, rangeRatio: 0.05, cylLenRatio: 0.02 });
  const rT = O.optimize(ws, cfgTight);
  check('收紧边界后设计变量均落在 [lb, ub] 内',
    cfgTight.vars.every((v, i) => rT.xBest[i] >= v.lb - 1e-12 && rT.xBest[i] <= v.ub + 1e-12));
}
{
  const cfgLock = O.buildConfig(ws, { maxEvals: 200, starts: 1, lockRYRZ: true });
  const rLock = O.optimize(ws, cfgLock);
  check('锁定 RY/RZ 仅作用于优化副本，不修改原工作区',
    c1.hinges[0].dof.ry === false && c1.hinges[0].dof.rz === false &&
    res.wsBest.components[0].hinges[0].dof.rx === true &&
    rLock.wsBest.components.every((c) => c.hinges.every((h) => h.dof.ry === false && h.dof.rz === false)));
}
{
  const cfgNone = O.buildConfig(ws, { vars: [] });
  const rNone = O.optimize(ws, cfgNone);
  check('未选设计变量时安全返回初始评估', rNone.ok && rNone.evalCount <= 1 && Math.abs(rNone.after.J - rNone.before.J) < 1e-12);
}
{
  const wsBad = M.clone(ws);
  wsBad.cylinders[1].tensionLimit = 100; wsBad.cylinders[1].compressionLimit = 100;
  const cfgBad = O.buildConfig(wsBad, { vars: [] });
  const eBad = O.evaluate(wsBad, cfgBad);
  check('超过拉/压力上限时给出显著罚项且标记不可行', eBad.pen > 10 && !eBad.feasible,
    'pen=' + eBad.pen.toFixed(1));
}
{
  const cfgLimit = O.buildConfig(ws, { maxEvals: 400, starts: 2 });
  cfgLimit.vars = cfgLimit.vars.filter((v) => v.jointId === j3.id || v.jointId === j4.id);
  const rLim = O.optimize(ws, cfgLimit);
  check('仅优化油缸活动端铰点时仍收敛且保持静定', rLim.feasible && rLim.after.status === 'determinate',
    'J ' + rLim.before.perf.toFixed(4) + ' → ' + rLim.after.perf.toFixed(4));
}

console.log('\n输出 MATLAB 独立核验算例');
{
  const outDir = path.join(root, 'matlab参考');
  fs.mkdirSync(outDir, { recursive: true });
  const caseData = {
    base: ws,
    baseA: Array.from({ length: r0.unknowns }, (_, k) => Array.from(r0.matrix, (row) => row[k])),
    basef: Array.from(r0.forceVector),
    cfg: {
      vars: cfg.vars,
      cylinderBounds: Object.keys(cfg.cylinderBounds).map((id) =>
        Object.assign({ id }, cfg.cylinderBounds[id])),
      edges: cfg.edges,
      refMax: cfg.refMax,
      p: cfg.p
    },
    js: {
      xBest: res.xBest,
      before: { J: res.before.J, perf: res.before.perf,
        forces: ws.cylinders.map((cy) => res.before.forces[cy.id]) },
      after: { J: res.after.J, perf: res.after.perf,
        forces: ws.cylinders.map((cy) => res.after.forces[cy.id]) }
    }
  };
  fs.writeFileSync(path.join(outDir, 'case.json'), JSON.stringify(caseData, null, 2), 'utf8');
  check('已导出 matlab参考/case.json 供 MATLAB 独立复算', fs.existsSync(path.join(outDir, 'case.json')));
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
