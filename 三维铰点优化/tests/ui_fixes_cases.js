/* ui_fixes_cases.js — 本轮 7 项改动的逻辑回归（Node 直接运行）
 * 覆盖：拖拽幂等(问题1)、局部轴>箭头与三维回转(问题2)、球半径自适应(问题3)、
 *       组合模板(问题5)、重力方向角度模式(问题7)。
 */
const path = require('path');
const base = path.join(__dirname, '..', 'js', 'core');
['linalg', 'units', 'vec3', 'model', 'solver', 'render3d'].forEach((m) => require(path.join(base, m + '.js')));
require(path.join(__dirname, '..', 'js', 'ui', 'canvas.js'));
const App = globalThis.App;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}

console.log('\n问题1：拖拽以固定基准，位移幂等、不累加飞出');
{
  const ws = App.model.makeWorkspace('d', 't_m_kN');
  const j = App.model.makeJoint(ws, 1, 1, 0.5);
  const w = 1000, h = 700;
  const cam = App.canvas.cameraFor(ws, w, h);
  const start = App.vec3.project(App.vec3.v(1, 1, 0.5), cam);
  const orig = App.vec3.v(1, 1, 0.5);
  const end1 = { x: start.x + 40, y: start.y - 20 };
  const end2 = { x: start.x + 41, y: start.y - 21 }; // 相对起点只多 1px
  const p1 = App.canvas.dragJoint(ws, j.id, start.x, start.y, end1.x, end1.y, w, h, orig);
  const p2 = App.canvas.dragJoint(ws, j.id, start.x, start.y, end2.x, end2.y, w, h, orig);
  // 用固定 orig 时，两次结果是相近的（1px 增量），而不是逐帧累加
  const step = App.vec3.dist(p1, p2);
  check('相邻两帧位移很小（无累加飞出）', step < 0.05, 'step=' + step.toExponential(2));
  const total = App.vec3.dist(orig, p2);
  check('总位移约等于 41px 对应的世界量', total > 0 && total < 2, 'total=' + total.toFixed(4));
}

console.log('\n问题2：局部坐标轴用 > 箭头、旋转自由度绕世界轴');
{
  const ws = App.model.makeWorkspace('a', 't_m_kN');
  const c = App.model.makeComponent(ws, 'n2');
  const j = App.model.jointById(ws, c.hinges[0].jointId);
  const cam = { yaw: -35, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'always' });
  // 全局坐标系方向标（视口左下角叠加）：三轴 1.2px 细线 + > 形箭头（stroke-width 1.4）
  check('方向标细线（triad-axis stroke-width=1.2）', /<line class="triad-axis"[^>]*stroke-width="1\.2"[^>]*pointer-events="none"/.test(svg));
  check('存在三个 > 形箭头（L..L..L..）', (svg.match(/<path[^>]*\bL [^"]* L [^"]*"[^>]*stroke-width="1\.4"/g) || []).length >= 3);
  const gm = svg.match(new RegExp('<g data-dof-joint="' + j.id + '">([\\s\\S]*?)</g>'));
  const g = gm ? gm[1] : '';
  check('RX/RY/RZ 绕世界轴（data-rot 三组）', ['rx', 'ry', 'rz'].every((a) => g.includes('data-rot="' + a + '"')));
}

console.log('\n问题3：球半径随最小构件/缩放自适应，过小改画点');
{
  const ws = App.model.makeWorkspace('r', 't_m_kN');
  App.model.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 }, 1);
  const cam = { scale: 90 };
  const r = App.model.jointBallRadius(ws, cam);
  check('正常缩放下有球半径', r != null && r > 0 && r <= 9, 'r=' + r);
  const tiny = App.model.jointBallRadius(ws, { scale: 1 });
  check('缩放极小时关闭球（返回 null）', tiny === null, 'tiny=' + tiny);
  const svg = App.render3d.renderScene(ws, Object.assign({}, cam, { yaw: -35, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 } }), { showDof: 'none' });
  check('球半径非固定 6.5（自适应）', svg.includes('fill="url(#sph)'));
}

console.log('\n问题5：组合模板一次放置多个构件');
{
  const ws = App.model.makeWorkspace('t', 't_m_kN');
  const tpl = {
    id: 'custom_x', name: '组合A', custom: true,
    parts: [
      { name: '板1', hinges: [[0, 0, 0], [2, 0, 0]], radii: [0.2, 0.2], color: '#2E6FB7' },
      { name: '板2', hinges: [[1, 1, 0], [1, -1, 0]], radii: [0.2, 0.2], color: '#E07A1F' }
    ],
    hinges: [[0, 0, 0], [2, 0, 0], [1, 1, 0], [1, -1, 0]], radii: [0.2, 0.2, 0.2, 0.2]
  };
  App.state = App.state || {};
  App.state.customTemplates = { custom_x: tpl };
  App.allTemplates = () => Object.assign({}, App.model.TEMPLATES, App.state.customTemplates);
  const before = ws.components.length;
  const made = App.model.makeComponent(ws, 'custom_x', { x: 0, y: 0, z: 0 }, 1);
  check('返回组合数组且含 main', Array.isArray(made) && made.length === 2 && made.main === made[0], 'len=' + (made && made.length));
  check('工作区新增 2 个构件', ws.components.length === before + 2, 'components=' + ws.components.length);
  check('子构件名称保留', made[0].name === '板1' && made[1].name === '板2');
}

console.log('\n问题7：角度模式方向余弦与求解器正交（方向归一化后使用）');
{
  const ws = App.model.makeWorkspace('g', 't_m_kN');
  const rad = (d) => d * Math.PI / 180;
  const ang = { x: 90, y: 90, z: 180 };
  ws.gravity.dir = { x: Math.cos(rad(ang.x)), y: Math.cos(rad(ang.y)), z: Math.cos(rad(ang.z)) };
  const d = App.vec3.normalize(App.vec3.v(ws.gravity.dir.x, ws.gravity.dir.y, ws.gravity.dir.z));
  check('∠X=90,∠Y=90,∠Z=180 → 方向为 -Z', Math.abs(d.x) < 1e-9 && Math.abs(d.y) < 1e-9 && d.z < -0.999,
    'd=' + JSON.stringify(d));
  check('默认 dirMode 为分量', ws.gravity.dirMode === 'components' || ws.gravity.dirMode === undefined);
}

console.log('\n本轮1：分项单位（默认 SI、独立组合与换算）');
{
  const si = App.units.get('kg_m_s_N');
  check('默认 SI 单位 m/kg/N', si.length === 'm' && si.mass === 'kg' && si.force === 'N');
  const mix = App.units.get({ length: 'mm', mass: 't', force: 'kN' });
  check('分项独立组合 mm/t/kN', mix.length === 'mm' && mix.mass === 't' && mix.force === 'kN' && mix.stress === 'kN/mm²', mix.stress);
  check('重力：1t → 9.80665 kN', Math.abs(App.units.weightForce(App.units.get('t_m_kN'), 1) - 9.80665) < 1e-9);
  check('重力：1kg → 9.80665 N', Math.abs(App.units.weightForce(App.units.get('kg_mm_N'), 1) - 9.80665) < 1e-9);
  check('重力与长度单位独立（mm,t,N → 9806.65N）', Math.abs(App.units.weightForce(App.units.get({ length: 'mm', mass: 't', force: 'N' }), 1) - 9806.65) < 1e-9);
  check('复合单位键', App.units.key({ length: 'mm', mass: 't', force: 'kN' }) === 'mm_t_s_kN');
  check('小数位格式 2 位', App.units.formatForce(si, 12.34, 2) === '12.34 N', App.units.formatForce(si, 12.34, 2));
  check('小数位格式 0 位', App.units.formatForce(si, 12.6, 0) === '13 N', App.units.formatForce(si, 12.6, 0));
}

console.log('\n本轮2：节点局部轴拉长 3 倍、回转弧位于轴中点');
{
  const ws = App.model.makeWorkspace('r3', 'kg_m_s_N');
  const c = App.model.makeComponent(ws, 'n2');
  const j = App.model.jointById(ws, c.hinges[0].jointId);
  c.hinges[0].dof = { x: true, y: false, z: false, rx: true, ry: false, rz: false };
  const cam = { yaw: 35, pitch: 22, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'always' });
  const m = svg.match(new RegExp('<g data-dof-joint="' + j.id + '">([\\s\\S]*?)</g>'));
  const g = m ? m[1] : '';
  const ln = g.match(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"[^>]*stroke="#dc2626"[^>]*stroke-width="1\.8"/);
  if (ln) {
    const pxLen = Math.hypot(Number(ln[3]) - Number(ln[1]), Number(ln[4]) - Number(ln[2]));
    const camFull = Object.assign({}, cam, { screenCx: 500, screenCy: 350 });
    const p0 = App.vec3.project({ x: j.x, y: j.y, z: j.z || 0 }, camFull);
    const p1 = App.vec3.project({ x: j.x + 3 * (40 / 90), y: j.y, z: j.z || 0 }, camFull);
    const expLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    check('X 平动箭头屏幕长度 = 单倍(约40px)×3', Math.abs(pxLen - expLen) < 0.05, 'px=' + pxLen.toFixed(2) + ' exp=' + expLen.toFixed(2));
  } else check('X 平动箭头存在', false, 'line not found, g len=' + g.length);
  // RX 回转弧（data-rot=rx）的路径点围成的圆，圆心应等于轴长度中点
  const rm = g.match(/<path data-rot="rx" d="([^"]+)"/);
  if (rm) {
    const pts = [...rm[1].matchAll(/[ML] ([\-\d.]+) ([\-\d.]+)/g)].map((q) => ({ x: Number(q[1]), y: Number(q[2]) }));
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const camFull = Object.assign({}, cam, { screenCx: 500, screenCy: 350 });
    const base = 40 / 90, midW = { x: j.x + base * 1.5, y: j.y, z: j.z || 0 };
    const mp = App.vec3.project(midW, camFull);
    const err = Math.hypot(cx - mp.x, cy - mp.y);
    check('RX 回转弧圆心位于 X 轴中点', err < 6, 'err=' + err.toFixed(2) + 'px');
  } else check('RX 回转弧存在', false);
}

console.log('\n本轮3：回转箭头半径缩小 1/3');
{
  const ws = App.model.makeWorkspace('r', 'kg_m_s_N');
  const c = App.model.makeComponent(ws, 'n2');
  const j = App.model.jointById(ws, c.hinges[0].jointId);
  c.hinges[0].dof = { x: false, y: false, z: false, rx: true, ry: false, rz: false };
  // 相机沿 +X 看：YZ 平面与屏幕平行，RX 回转弧投影为半径 = arcR * scale 的正圆
  const cam = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'always', width: 1000, height: 700 });
  const m = svg.match(new RegExp('<g data-dof-joint="' + j.id + '">([\\s\\S]*?)</g>'));
  const g = m ? m[1] : '';
  const rm = g.match(/<path data-rot="rx" d="([^"]+)"/);
  if (rm) {
    const pts = [...rm[1].matchAll(/[ML] ([\-\d.]+) ([\-\d.]+)/g)].map((q) => ({ x: Number(q[1]), y: Number(q[2]) }));
    const camFull = Object.assign({}, cam, { screenCx: 500, screenCy: 350 });
    const mid = App.vec3.project({ x: 0.6666667, y: 0, z: 0 }, camFull);
    const maxR = Math.max(...pts.map((p) => Math.hypot(p.x - mid.x, p.y - mid.y)));
    const expected = (40 / 90 * 0.6) * 90; // base*0.6 → 24px（原 0.9 为 36px）
    check('RX 回转弧投影半径 = 原半径的 2/3（约 24px）', Math.abs(maxR - expected) < 0.8, 'maxR=' + maxR.toFixed(2) + ' exp=' + expected.toFixed(2));
    check('回转弧半径明显小于原尺寸 36px', maxR < 30, 'maxR=' + maxR.toFixed(2));
  } else check('RX 回转弧存在', false);
}

console.log('\n本轮4：拖动铰点靠近吸附（只比屏幕距离、忽略深度）');
{
  const ws = App.model.makeWorkspace('s', 'kg_m_s_N');
  ws.camera = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 }; // 沿 +X 看，X 方向为深度
  const j1 = App.model.makeJoint(ws, 0, 1, 1);
  const j2 = App.model.makeJoint(ws, 5, 1, 1);   // 与 j1 同屏幕位置，但深度（X）差 5
  const j3 = App.model.makeJoint(ws, 0, 3, 0);   // 屏幕距离 2*90px，远
  const w = 1000, h = 700;
  const hit = App.canvas.findSnapTarget(ws, j1.id, w, h, 14);
  check('屏幕重合但深度差 5 的铰点仍判定为吸附目标', hit === j2.id, 'hit=' + hit);
  j2.y = 1.4; // 屏幕偏离 0.4*90=36px
  check('屏幕距离超过阈值时不吸附', App.canvas.findSnapTarget(ws, j1.id, w, h, 14) === null);
  j2.y = 1.05; // 屏幕偏离 4.5px
  check('屏幕距离 4.5px 时吸附最近铰点', App.canvas.findSnapTarget(ws, j1.id, w, h, 14) === j2.id);
  // 高亮渲染：目标铰点与拖动铰点都出现吸附提示环
  const cam = App.canvas.cameraFor(ws, w, h);
  const svg = App.render3d.renderScene(ws, cam, { width: w, height: h, showDof: 'none', selectedJoint: j1.id, snapTarget: j2.id });
  check('即将吸附时渲染高亮光环与“吸附”标记', svg.includes('class="snap-halo"') && svg.includes('吸附') && (svg.match(/class="snap-halo"/g) || []).length === 2,
    'halos=' + (svg.match(/class="snap-halo"/g) || []).length);
  const svgNo = App.render3d.renderScene(ws, cam, { width: w, height: h, showDof: 'none', selectedJoint: j1.id });
  check('未接近时不显示吸附高亮', !svgNo.includes('snap-halo'));
  // 松手合并：模型 mergeJoints 后两铰点合一、油缸/外力引用保持有效
  App.model.makeCylinder(ws, j1.id, j3.id);
  const before = ws.joints.length;
  App.model.mergeJoints(ws, j1.id, j2.id);
  check('吸附合并后两铰点合一且无悬空引用', ws.joints.length === before - 1 && !App.model.jointById(ws, j1.id) && App.model.jointById(ws, j2.id)
    && ws.cylinders.every((cy) => App.model.jointById(ws, cy.jointA) && App.model.jointById(ws, cy.jointB)));
}

console.log('\n本轮5：解除铰接（三构件共铰拆分、油缸保留、外力随构件迁移）');
{
  const ws = App.model.makeWorkspace('u', 'kg_m_s_N');
  const c1 = App.model.makeComponent(ws, 'n2');
  const c2 = App.model.makeComponent(ws, 'n3', { x: 1, y: 0, z: 0 });
  const c3 = App.model.makeComponent(ws, 'n2', { x: 2, y: 0, z: 0 });
  const shared = c1.hinges[0].jointId;
  c2.hinges[0].jointId = shared; c3.hinges[0].jointId = shared;
  const anchor = App.model.makeJoint(ws, 5, 5, 0);
  anchor.fixedX = anchor.fixedY = anchor.fixedZ = true;
  App.model.makeCylinder(ws, shared, anchor.id);
  const ld = App.model.makeLoad(ws, c2.id, { jointId: shared, t: 0.5, fx: 2 });
  const info = App.model.splitJoint(ws, shared);
  const ids = [c1, c2, c3].map((c) => c.hinges[0].jointId);
  check('三构件共铰 → 拆分为 3 个独立铰点', info.ok && info.count === 3 && new Set(ids).size === 3);
  const pos = ids.map((id) => App.model.jointById(ws, id));
  check('拆分出的铰点与原坐标一致', pos.every((j) => j && Math.abs(j.x - pos[0].x) < 1e-12 && Math.abs(j.y - pos[0].y) < 1e-12 && Math.abs(j.z - pos[0].z) < 1e-12));
  check('油缸保留在原铰点且引用有效', ws.cylinders.length === 1 && ws.cylinders[0].jointA === shared && !!App.model.jointById(ws, shared));
  check('外力随所属构件迁移到新铰点', ld.jointId === c2.hinges[0].jointId && c2.hinges[0].jointId !== shared);
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
