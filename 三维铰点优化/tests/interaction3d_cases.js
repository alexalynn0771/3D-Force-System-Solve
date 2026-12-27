/* interaction3d_cases.js — 三维相机/拾取/拖拽交互测试
 * 运行： node tests/interaction3d_cases.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const base = path.join(__dirname, '..', 'js', 'core');
['linalg', 'units', 'vec3', 'model', 'solver', 'render3d'].forEach((m) => require(path.join(base, m + '.js')));
require(path.join(__dirname, '..', 'js', 'ui', 'canvas.js'));
const App = globalThis.App;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}
function near(a, b, tol) { return Math.abs(a - b) <= (tol || 1e-6); }

console.log('\n交互1：投影与逆投影自洽（屏幕点 → 平面交点 → 再投影回同一屏幕点）');
{
  const cam = { yaw: -35, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90, screenCx: 500, screenCy: 350 };
  const p = App.vec3.v(1.5, -2, 0.8);
  const s = App.vec3.project(p, cam);
  const basis = App.vec3.cameraBasis(cam);
  const planePt = App.vec3.v(0, 0, 0);
  const onPlane = App.vec3.unprojectToPlane(s.x, s.y, cam, planePt, basis.eyeDir);
  const s2 = App.vec3.project(onPlane, cam);
  check('逆投影到平面后屏幕坐标不变', near(s.x, s2.x, 1e-6) && near(s.y, s2.y, 1e-6),
    `Δ=(${Math.abs(s.x - s2.x).toExponential(1)},${Math.abs(s.y - s2.y).toExponential(1)})`);
  check('逆投影点确实落在指定平面上', near(App.vec3.dot(App.vec3.sub(onPlane, planePt), basis.eyeDir), 0, 1e-9));
}

console.log('\n交互2：相机基向量与投影方向（yaw=0/pitch=0 沿 +X 看）');
{
  const cam = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 100, screenCx: 500, screenCy: 350 };
  const b = App.vec3.cameraBasis(cam);
  check('基向量正交归一', near(App.vec3.norm(b.right), 1) && near(App.vec3.norm(b.up), 1) &&
    Math.abs(App.vec3.dot(b.right, b.up)) < 1e-9, 'right=' + JSON.stringify(b.right) + ' up=' + JSON.stringify(b.up));
  const px = App.vec3.project(App.vec3.v(1, 0, 0), cam);  // 沿视线方向：屏幕不动，depth>0
  const py = App.vec3.project(App.vec3.v(0, 1, 0), cam);
  const pz = App.vec3.project(App.vec3.v(0, 0, 1), cam);
  check('沿视线方向移动只改深度', near(px.x, 500) && near(px.y, 350) && px.depth > 0, `px=(${px.x},${px.y}) d=${px.depth}`);
  check('+Y 映射到屏幕右', py.x > 500 && near(py.y, 350), `py=(${py.x},${py.y})`);
  check('+Z 映射到屏幕上', pz.y < 350 && near(pz.x, 500), `pz=(${pz.x},${pz.y})`);
}

console.log('\n交互3：拾取最近铰点');
{
  const ws = App.model.makeWorkspace('p', 't_m_kN');
  const j1 = App.model.makeJoint(ws, 1, 0, 0);
  App.model.makeJoint(ws, 3, 0, 0);
  const w = 1000, h = 700;
  const cam = App.canvas.cameraFor(ws, w, h);
  const s = App.vec3.project(App.vec3.v(j1.x, j1.y, j1.z), cam);
  const picked = App.canvas.pickJoint(ws, s.x, s.y, w, h, 12);
  check('点中铰点1', picked === j1.id, 'picked=' + picked);
  const far = App.canvas.pickJoint(ws, 5, 5, w, h, 12);
  check('空白处不误拾取', far === null, 'far=' + far);
}

console.log('\n交互4：拖拽铰点（屏幕平行平面）');
{
  const ws = App.model.makeWorkspace('d', 't_m_kN');
  const j = App.model.makeJoint(ws, 1, 1, 0.5);
  const w = 1000, h = 700;
  const start = App.vec3.project(App.vec3.v(1, 1, 0.5), App.canvas.cameraFor(ws, w, h));
  const end = { x: start.x + 50, y: start.y - 30 };
  const p = App.canvas.dragJoint(ws, j.id, start.x, start.y, end.x, end.y, w, h);
  check('拖拽返回三维坐标', p && App.vec3.isFinite3(p), p ? 'p=' + JSON.stringify(p) : 'null');
  // 拖到同一点应回到原位置
  const same = App.canvas.dragJoint(ws, j.id, start.x, start.y, start.x, start.y, w, h);
  check('零位移回到原位', App.vec3.dist(same, App.vec3.v(1, 1, 0.5)) < 1e-6, 'd=' + App.vec3.dist(same, App.vec3.v(1, 1, 0.5)).toExponential(2));
}

console.log('\n交互5：相机 orbit / pan / zoom');
{
  const cam = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  App.canvas.orbit(cam, 100, 50);
  check('orbit 改变 yaw 和 pitch', cam.yaw === 40 && cam.pitch === -20, `yaw=${cam.yaw} pitch=${cam.pitch}`);
  App.canvas.orbit(cam, 0, -1000);
  check('pitch 被限制在 89°', cam.pitch <= 89, 'pitch=' + cam.pitch);
  App.canvas.zoom(cam, -100);
  check('zoom 放大 scale', cam.scale > 90, 'scale=' + cam.scale.toFixed(1));
  const t0 = JSON.stringify(cam.target);
  App.canvas.pan(cam, 30, 20);
  check('pan 改变 target', JSON.stringify(cam.target) !== t0, 'target=' + JSON.stringify(cam.target));
}

console.log('\n交互6：fitView 覆盖所有铰点');
{
  const ws = App.model.makeWorkspace('f', 't_m_kN');
  App.model.makeJoint(ws, -5, -3, 0);
  App.model.makeJoint(ws, 8, 4, 2);
  App.canvas.fitView(ws, 1000, 700);
  check('target 接近几何中心', near(ws.camera.target.x, 1.5, 0.01) && near(ws.camera.target.y, 0.5, 0.01),
    'target=' + JSON.stringify(ws.camera.target));
  const cam = App.canvas.cameraFor(ws, 1000, 700);
  const ps = ws.joints.map((j) => App.vec3.project(App.vec3.v(j.x, j.y, j.z), cam));
  check('所有铰点投影在视口内', ps.every((p) => p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 700),
    ps.map((p) => `(${p.x.toFixed(0)},${p.y.toFixed(0)})`).join(' '));
}

console.log('\n交互7：沿坐标轴法向视角（axisView + cameraBasis ±90°）');
{
  check('axisView: +X / -X', JSON.stringify(App.vec3.axisView('x', 1)) === JSON.stringify({ yaw: 0, pitch: 0 })
    && App.vec3.axisView('x', -1).yaw === 180 && App.vec3.axisView('x', -1).pitch === 0);
  check('axisView: +Y / -Y', App.vec3.axisView('y', 1).yaw === 90 && App.vec3.axisView('y', -1).yaw === -90 && App.vec3.axisView('y', 1).pitch === 0);
  check('axisView: +Z / -Z', App.vec3.axisView('z', 1).pitch === 90 && App.vec3.axisView('z', -1).pitch === -90);
  // 沿 +Z 法向：X 向右、Y 向上、Z 仅改深度（±90° 不退化）
  const camZ = { yaw: 0, pitch: 90, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 100, screenCx: 500, screenCy: 350 };
  const px = App.vec3.project({ x: 1, y: 0, z: 0 }, camZ), py = App.vec3.project({ x: 0, y: 1, z: 0 }, camZ), pz = App.vec3.project({ x: 0, y: 0, z: 1 }, camZ);
  check('+Z 法向视图：X→屏幕右、Y→屏幕上、Z 只改深度', px.x > 500 && near(px.y, 350) && py.y < 350 && near(py.x, 500) && near(pz.x, 500) && near(pz.y, 350) && pz.depth > 0,
    `px=(${px.x.toFixed(0)},${px.y.toFixed(0)}) py=(${py.x.toFixed(0)},${py.y.toFixed(0)})`);
  // 沿 +X 法向：仅 X 坐标不同的两点屏幕完全重合（法向投影）
  const camX = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 100, screenCx: 500, screenCy: 350 };
  const qa = App.vec3.project({ x: 1, y: 2, z: 3 }, camX), qb = App.vec3.project({ x: 8, y: 2, z: 3 }, camX);
  check('+X 法向视图：仅 X 不同的两点屏幕重合、深度不同', near(qa.x, qb.x) && near(qa.y, qb.y) && qb.depth > qa.depth);
  // 沿 -Z 法向：从下方看，Y 映射到屏幕下方
  const camZm = { yaw: 0, pitch: -90, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 100, screenCx: 500, screenCy: 350 };
  const mz = App.vec3.project({ x: 0, y: 1, z: -1 }, camZm);
  check('-Z 法向视图：Y 映射到屏幕下方且 -Z 朝观察者（depth>0）', mz.y > 350 && mz.depth > 0, `y=${mz.y.toFixed(0)} d=${mz.depth}`);
}

console.log('\n交互8：适合视图保留视角 / 主视图恢复默认 / 占用面积提高');
{
  const ws = App.model.makeWorkspace('fit', 't_m_kN');
  App.model.makeJoint(ws, -5, -3, 0);
  App.model.makeJoint(ws, 8, 4, 2);
  ws.camera = { yaw: 20, pitch: -15, distance: 20, target: { x: 99, y: 99, z: 9 }, scale: 5 };
  App.canvas.fitView(ws, 1000, 700);
  check('适合视图保留当前视角方向（yaw/pitch 不变）', near(ws.camera.yaw, 20) && near(ws.camera.pitch, -15), `yaw=${ws.camera.yaw} pitch=${ws.camera.pitch}`);
  const camF = App.canvas.cameraFor(ws, 1000, 700);
  const ps = ws.joints.map((j) => App.vec3.project({ x: j.x, y: j.y, z: j.z || 0 }, camF));
  const minX = Math.min(...ps.map((p) => p.x)), maxX = Math.max(...ps.map((p) => p.x));
  const minY = Math.min(...ps.map((p) => p.y)), maxY = Math.max(...ps.map((p) => p.y));
  check('适合视图后所有铰点在视口内且居中', minX > 0 && maxX < 1000 && minY > 0 && maxY < 700
    && Math.abs((minX + maxX) / 2 - 500) < 1 && Math.abs((minY + maxY) / 2 - 350) < 1, `bbox=(${minX.toFixed(0)},${minY.toFixed(0)})-(${maxX.toFixed(0)},${maxY.toFixed(0)})`);
  check('适合视图占用面积显著提高（至少一维 ≥ 视口 80%）', (maxX - minX) >= 800 || (maxY - minY) >= 560, `w=${(maxX - minX).toFixed(0)} h=${(maxY - minY).toFixed(0)}`);
  App.canvas.resetView(ws, 1000, 700);
  check('主视图恢复默认等轴测视角（yaw=55, pitch=28：相对旧默认绕 Z 负向再转 90°）', ws.camera.yaw === 55 && ws.camera.pitch === 28);
  const camD = App.canvas.cameraFor(ws, 1000, 700);
  const pd = ws.joints.map((j) => App.vec3.project({ x: j.x, y: j.y, z: j.z || 0 }, camD));
  check('主视图同样高占比适配（投影宽度 ≥ 视口 85%）', pd.every((p) => p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 700)
    && (Math.max(...pd.map((p) => p.x)) - Math.min(...pd.map((p) => p.x))) >= 850, `w=${(Math.max(...pd.map((p) => p.x)) - Math.min(...pd.map((p) => p.x))).toFixed(0)}`);
  // 主视角：+X 左下、+Y 右下、+Z 向上，三轴正向夹角（第一卦限角点）正对用户
  const o0 = App.vec3.project({ x: 0, y: 0, z: 0 }, camD);
  const axd = (x, y, z) => { const p = App.vec3.project({ x, y, z }, camD); return { dx: p.x - o0.x, dy: p.y - o0.y, depth: p.depth }; };
  const dxp = axd(1, 0, 0), dyp = axd(0, 1, 0), dzp = axd(0, 0, 1);
  const bsD = App.vec3.cameraBasis(camD);
  const eyeToward = (x, y, z) => App.vec3.dot({ x, y, z }, bsD.eyeDir); // >0 表示该轴正向朝观察者
  check('主视图 XYZ 轴正向夹角正对用户（X 左下 / Y 右下 / Z 向上，三轴正向均朝向观察者）',
    dxp.dx < 0 && dxp.dy > 0 && dyp.dx > 0 && dyp.dy > 0 && Math.abs(dzp.dx) < 1e-9 && dzp.dy < 0
    && eyeToward(1, 0, 0) > 0.3 && eyeToward(0, 1, 0) > 0.3 && eyeToward(0, 0, 1) > 0.3,
    `X=(${dxp.dx.toFixed(2)},${dxp.dy.toFixed(2)}) Y=(${dyp.dx.toFixed(2)},${dyp.dy.toFixed(2)}) Z=(${dzp.dx.toFixed(2)},${dzp.dy.toFixed(2)}) eyeDot=${[eyeToward(1,0,0), eyeToward(0,1,0), eyeToward(0,0,1)].map((v) => v.toFixed(2)).join('/')}`);
  // 默认工作区相机与主视图一致（yaw=55）
  const wsDef = App.model.makeWorkspace('def', 't_m_kN');
  check('新建工作区默认相机 yaw=55, pitch=28', wsDef.camera.yaw === 55 && wsDef.camera.pitch === 28);
}

console.log('\n交互9：左下角方向标拾取 / 原点铰点不可拖动');
{
  const cam = { yaw: -35, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  const lay = App.render3d.triadLayout(1000, 700, cam);
  let pickOk = true;
  ['x', 'y', 'z'].forEach((a) => {
    const o = lay.axes.find((q) => q.axis === a);
    const hit = App.canvas.pickTriadAxis((lay.ox + o.ex) / 2, (lay.oy + o.ey) / 2, 1000, 700, cam);
    if (hit !== a) pickOk = false;
  });
  check('方向标三轴均可按线段拾取', pickOk);
  check('远离方向标的空白处不误判为轴', App.canvas.pickTriadAxis(500, 300, 1000, 700, cam) === null);
  const camAxis = Object.assign({}, cam, App.vec3.axisView('x', 1));
  const layX = App.render3d.triadLayout(1000, 700, camAxis);
  const collapsed = layX.axes.find((o) => o.axis === 'x');
  check('沿 +X 视角时 X 轴退化为圆心点/环但仍可拾取', collapsed.collapsed === true
    && App.canvas.pickTriadAxis(layX.ox, layX.oy, 1000, 700, camAxis) === 'x');
  // 原点铰点不可拖动
  const ws = App.model.makeWorkspace('o', 't_m_kN');
  const c = App.model.makeComponent(ws, 'n2');
  const originId = c.hinges[0].jointId;
  App.model.setGlobalOrigin(ws, originId);
  check('全局原点铰点不可拖动，其余铰点仍可拖动', App.canvas.isOriginJoint(ws, originId) === true
    && App.canvas.canDragJoint(ws, originId) === false && App.canvas.canDragJoint(ws, c.hinges[1].jointId) === true);
  const c2 = App.model.makeComponent(ws, 'n2', { x: 4, y: 0, z: 0 });
  const g = App.model.groupComponents(ws, c.id, c2.id);
  check('包含全局原点铰点的组合体整体禁止拖动', !!g && App.canvas.groupBlockedByOrigin(ws, g) === true
    && App.canvas.groupBlockedByOrigin(ws, { componentIds: [c2.id] }) === false);
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
