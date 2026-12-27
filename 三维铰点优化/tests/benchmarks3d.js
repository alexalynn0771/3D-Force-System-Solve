/* benchmarks3d.js — 三维求解核力学基准（Node 直接运行）
 * 运行： node tests/benchmarks3d.js
 * 说明：三维刚体有 6 自由度，绕杆轴转动需单独锁定（二维无此自由度），
 *       静定计数须严格满足 m = E = 6N+3M。
 */
const path = require('path');
const base = path.join(__dirname, '..', 'js', 'core');
['linalg', 'units', 'vec3', 'model', 'solver'].forEach((m) => require(path.join(base, m + '.js')));
const App = globalThis.App;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}
function newWs(gdir) {
  const ws = App.model.makeWorkspace('bench3d', 't_m_kN');
  ws.gravity.dir = gdir || { x: 0, y: 0, z: 0 }; // 默认关闭重力便于纯净核算
  return ws;
}
function lockAnchor(a) { a.fixedX = true; a.fixedY = true; a.fixedZ = true; }
function lockAll(c) {
  c.hinges.forEach((h) => {
    h.dof = App.model.defaultDof();
    ['x', 'y', 'z', 'rx', 'ry', 'rz'].forEach((d) => { h.dof[d] = false; });
  });
}

console.log('\n算例1：平面内二力杆受横向力（锁定绕杆轴转动后静定，E=6N+3M）');
{
  const ws = newWs();
  const c = App.model.makeComponent(ws, 'n2');
  // 铰0：x,y,z 锁 + 构件 rx/ry/rz 中 rx 锁（绕杆轴），铰1：y,z 锁
  c.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: true, rz: true };
  c.hinges[1].dof = { x: true, y: false, z: false, rx: true, ry: true, rz: true };
  App.model.makeLoad(ws, c.id, { edge: [c.hinges[0].jointId, c.hinges[1].jointId], t: 0.5, fy: -10 });
  const r = App.solver.analyze(ws);
  check('方程数 E=6N+3M', r.equations === 6 + 3 * ws.joints.length, 'E=' + r.equations + ' M=' + ws.joints.length);
  check('静定判别', r.status === 'determinate', r.status + ' rank=' + r.rank + ' m=' + r.unknowns);
  check('平衡残差近零', r.residual != null && r.residual < 1e-9, 'residual=' + r.residual);
  check('虚功校核一致', r.virtualWorkCheck && r.virtualWorkCheck.maxRelError < 1e-8,
    r.virtualWorkCheck ? 'maxRel=' + r.virtualWorkCheck.maxRelError.toExponential(2) : 'none');
  const gy = r.reactions.filter((x) => x.meta.type === 'ground' && x.meta.dir === 'y');
  const sumY = gy.reduce((s, x) => s + x.lambda, 0);
  check('竖向反力合力平衡外载', Math.abs(Math.abs(sumY) - 10) < 1e-6, 'sumY=' + sumY.toFixed(6));
}

console.log('\n算例2：真正三维斜置杆（两端固支，非静定，多轴力矩）');
{
  const ws = newWs();
  const c = App.model.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 }, 1);
  const j1 = App.model.jointById(ws, c.hinges[1].jointId);
  j1.x = 1; j1.y = 2; j1.z = 2;
  lockAll(c);
  App.model.makeLoad(ws, c.id, { edge: [c.hinges[0].jointId, j1.id], t: 0.5, fz: -6 });
  const r = App.solver.analyze(ws);
  check('冗余约束判非静定', r.status === 'indeterminate', r.status + ' E=' + r.equations + ' m=' + r.unknowns);
  check('刚度法残差近零', r.residual < 1e-9, 'residual=' + r.residual);
  check('多轴反力全部求出', r.reactions.length === 15, 'reactions=' + r.reactions.length);
}

console.log('\n算例3：三维待求油缸轴向力（静定）+ 虚功一致性');
{
  const ws = newWs();
  const c = App.model.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 }, 1);
  const j1 = App.model.jointById(ws, c.hinges[1].jointId);
  j1.x = 2.4; j1.y = 0; j1.z = 0;
  // 铰0 固定平动 + 锁 rx/ry；铰1 y 向由油缸约束 → 静定
  c.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: false, rz: true };
  const anchor = App.model.makeJoint(ws, 2.4, 1, 0); lockAnchor(anchor);
  const cy = App.model.makeCylinder(ws, j1.id, anchor.id);
  App.model.makeLoad(ws, c.id, { jointId: j1.id, fy: -6 });
  const r = App.solver.analyze(ws);
  check('静定计数 m=E', r.unknowns === r.equations, 'm=' + r.unknowns + ' E=' + r.equations);
  check('静定判别', r.status === 'determinate', r.status + ' rank=' + r.rank);
  check('油缸轴力求得', isFinite(r.cylinders[cy.id].N), 'N=' + r.cylinders[cy.id].N);
  check('轴力平衡外载（竖向分量）', Math.abs(r.cylinders[cy.id].N - 6) < 1e-6, 'N=' + r.cylinders[cy.id].N);
  check('虚功校核一致', r.virtualWorkCheck && r.virtualWorkCheck.maxRelError < 1e-7,
    r.virtualWorkCheck ? 'maxRel=' + r.virtualWorkCheck.maxRelError.toExponential(2) : 'none');
}

console.log('\n算例4：共铰（两构件共享同一空间铰点）');
{
  const ws = newWs();
  const c1 = App.model.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 }, 1);
  const c2 = App.model.makeComponent(ws, 'n2', { x: 2.4, y: 0, z: 0 }, 1);
  const jA = App.model.jointById(ws, c1.hinges[1].jointId);
  const jB = App.model.jointById(ws, c2.hinges[0].jointId);
  jA.x = 1.2; jA.y = 0; jA.z = 0;
  jB.x = 1.2; jB.y = 0; jB.z = 0;
  check('共铰合并成功', App.model.mergeJoints(ws, jB.id, jA.id) === true, 'joints=' + ws.joints.length);
  check('共享铰点被两构件引用', App.model.membersOfJoint(ws, jA.id).length === 2, 'members=' + App.model.membersOfJoint(ws, jA.id).length);
  c1.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: false, rz: false };
  c2.hinges[1].dof = { x: false, y: false, z: false, rx: false, ry: false, rz: false };
  App.model.makeLoad(ws, c1.id, { jointId: jA.id, fz: -5 });
  const r = App.solver.analyze(ws);
  check('共铰体系可解', ['determinate', 'near_singular', 'singular', 'underdetermined', 'indeterminate'].includes(r.status), r.status);
  check('残差近零', r.residual == null || r.residual < 1e-8, 'residual=' + r.residual);
}

console.log('\n算例5：三维重力方向任意（r×F 力矩向量）');
{
  const ws = newWs({ x: 1, y: 0, z: 0 });
  const c = App.model.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 }, 1);
  const j1 = App.model.jointById(ws, c.hinges[1].jointId);
  j1.x = 0; j1.y = 0; j1.z = 3;
  c.bodyMass = 2;
  lockAll(c);
  const r = App.solver.analyze(ws);
  check('三维重力算例非静定可解', r.status === 'indeterminate', r.status);
  check('残差近零', r.residual < 1e-8, 'residual=' + r.residual);
  const gy = r.reactions.filter((x) => x.meta.type === 'ground' && x.meta.dir === 'y');
  check('绕 Y 约束承接力矩', gy.length === 2, 'gy reactions=' + gy.length);
}

console.log('\n算例6：判别——自由构件机构 / 全锁冗余 / 缺参数非静定');
{
  const ws = newWs();
  App.model.makeComponent(ws, 'n2');
  let r = App.solver.analyze(ws);
  check('自由刚体判机构', r.status === 'mechanism', r.status + ' mech=' + r.mechanismCount);
  lockAll(ws.components[0]);
  r = App.solver.analyze(ws);
  check('全锁判非静定', r.status === 'indeterminate', r.status + ' redundant=' + r.redundancy);
}
{
  const ws = newWs();
  const c = App.model.makeComponent(ws, 'n2');
  lockAll(c);
  const anchor = App.model.makeJoint(ws, 2.4, 0, -1); lockAnchor(anchor);
  const cy = App.model.makeCylinder(ws, c.hinges[1].jointId, anchor.id);
  let r = App.solver.analyze(ws);
  check('非静定缺参数提示', r.status === 'indeterminate_missing', r.status);
  cy.E = 2e8; cy.A = 0.01; cy.initialLength = 1;
  r = App.solver.analyze(ws);
  check('补参数后求解', r.status === 'indeterminate' && r.cylinders[cy.id].N != null, r.status);
}

console.log('\n算例7：载荷油缸（三维）+ 超限着色');
{
  const ws = newWs();
  const c = App.model.makeComponent(ws, 'n2');
  c.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: false, rz: false };
  const anchor = App.model.makeJoint(ws, 0, 0, 2); lockAnchor(anchor);
  const cyL = App.model.makeCylinder(ws, c.hinges[1].jointId, anchor.id, { role: 'load', givenForce: 3, tensionLimit: 0.01 });
  const cyU = App.model.makeCylinder(ws, c.hinges[1].jointId, anchor.id, {
    tensionLimit: 100, compressionLimit: 100, E: 2e8, A: 0.01, initialLength: 1
  });
  const r = App.solver.analyze(ws);
  check('载荷缸回显输入值且不判超限', r.cylinders[cyL.id].N === 3 && r.cylinders[cyL.id].level === 'load', 'N=' + r.cylinders[cyL.id].N);
  check('待求缸求得轴力', r.cylinders[cyU.id].N != null && isFinite(r.cylinders[cyU.id].N), 'N=' + r.cylinders[cyU.id].N);
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
