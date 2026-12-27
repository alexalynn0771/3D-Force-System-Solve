/* crosscheck_2d3d.js — 二维/三维求解器交叉验证
 * 运行： node tests/crosscheck_2d3d.js
 * 用 vm 把两套求解器加载到隔离上下文，算同一平面算例（z=0）。
 * 三维通过锁 z 自由度退化为二维；外力作用点复用二维轮廓解算点，确保力矩一致。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', '二维方案'); // 二维方案已删除时自动跳过本交叉验证
const DIR3 = path.join(__dirname, '..', 'js', 'core');
if (!fs.existsSync(path.join(ROOT, 'js', 'core', 'solver.js'))) {
  console.log('跳过：二维方案目录不存在，交叉验证不适用。');
  process.exit(0);
}

function loadApp(mods) {
  const ctx = vm.createContext({ console, Math, JSON, Float64Array, Array, Object, Date, isFinite, Number });
  ctx.globalThis = ctx;
  mods.forEach((p) => vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p }));
  return ctx.App;
}

// 二维：三角板 + 两待求油缸，竖向载荷作用在轮廓边中点
const A2 = loadApp(['linalg', 'units', 'geometry', 'model', 'solver'].map((m) => path.join(ROOT, 'js', 'core', m + '.js')));
const w2 = A2.model.makeWorkspace('x', 't_m_kN');
w2.gravity.dir = { x: 0, y: 0 };
const c2 = A2.model.makeComponent(w2, 'n3');
c2.hinges[0].dof = { x: false, y: true, rz: true };
const a21 = A2.model.makeJoint(w2, 0.8, 2.25); a21.fixedX = true; a21.fixedY = true;
const a22 = A2.model.makeJoint(w2, 2.6, 0.6); a22.fixedX = true; a22.fixedY = true;
const y21 = A2.model.makeCylinder(w2, c2.hinges[2].jointId, a21.id);
const y22 = A2.model.makeCylinder(w2, c2.hinges[2].jointId, a22.id);
const out2 = A2.geometry.buildOutline({ templateId: c2.templateId, hinges: c2.hinges },
  Object.fromEntries(w2.joints.map((j) => [j.id, { x: j.x, y: j.y }])));
const ldLine = out2.primitives.findIndex((p) => p.type === 'line');
const ld2 = A2.model.makeLoad(w2, c2.id, ldLine, 0.5, 0, -6);
const loadPt2 = A2.model.loadPoint(w2, ld2, { [c2.id]: out2 });
const r2 = A2.solver.analyze(w2);

// 三维：同一几何，所有构件铰点 z 接地（退化平面），锚点全锁；外力点复用二维解算点
const A3 = loadApp(['linalg', 'units', 'vec3', 'model', 'solver'].map((m) => path.join(DIR3, m + '.js')));
const w3 = A3.model.makeWorkspace('x', 't_m_kN');
w3.gravity.dir = { x: 0, y: 0, z: 0 };
const c3 = A3.model.makeComponent(w3, 'n3');
c3.hinges[0].dof = { x: false, y: true, z: false, rx: true, ry: true, rz: true };
c3.hinges.forEach((h) => { A3.model.jointById(w3, h.jointId).fixedZ = true; }); // 3 个铰点 z 接地 → 锁住刚体 uz/rx/ry
const a31 = A3.model.makeJoint(w3, 0.8, 2.25, 0); a31.fixedX = true; a31.fixedY = true; a31.fixedZ = true;
const a32 = A3.model.makeJoint(w3, 2.6, 0.6, 0); a32.fixedX = true; a32.fixedY = true; a32.fixedZ = true;
const y31 = A3.model.makeCylinder(w3, c3.hinges[2].jointId, a31.id);
const y32 = A3.model.makeCylinder(w3, c3.hinges[2].jointId, a32.id);
A3.model.makeLoad(w3, c3.id, { point: { x: loadPt2.x, y: loadPt2.y, z: 0 }, fy: -6 });
const r3 = A3.solver.analyze(w3);

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}
console.log('\n二维/三维交叉验证（同一平面算例）');
console.log('  载荷作用点: (' + loadPt2.x.toFixed(4) + ', ' + loadPt2.y.toFixed(4) + ')');
console.log('  2D: ' + r2.status + '  N1=' + r2.cylinders[y21.id].N + '  N2=' + r2.cylinders[y22.id].N);
console.log('  3D: ' + r3.status + '  N1=' + r3.cylinders[y31.id].N + '  N2=' + r3.cylinders[y32.id].N);
check('二维静定', r2.status === 'determinate', r2.status);
check('三维静定', r3.status === 'determinate', r3.status + ' E=' + r3.equations + ' m=' + r3.unknowns);
const n1_2 = r2.cylinders[y21.id].N, n2_2 = r2.cylinders[y22.id].N;
const n1_3 = r3.cylinders[y31.id].N, n2_3 = r3.cylinders[y32.id].N;
check('油缸1轴力一致（相对误差<1e-6）', Math.abs(n1_2 - n1_3) <= 1e-6 * Math.max(1, Math.abs(n1_2)),
  'Δ=' + Math.abs(n1_2 - n1_3).toExponential(2));
check('油缸2轴力一致（相对误差<1e-6）', Math.abs(n2_2 - n2_3) <= 1e-6 * Math.max(1, Math.abs(n2_2)),
  'Δ=' + Math.abs(n2_2 - n2_3).toExponential(2));
console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
