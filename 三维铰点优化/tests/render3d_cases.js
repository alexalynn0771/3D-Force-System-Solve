/* render3d_cases.js — 三维渲染 DOM 桩测试
 * 运行： node tests/render3d_cases.js
 */
const path = require('path');
const base = path.join(__dirname, '..', 'js', 'core');
['linalg', 'units', 'vec3', 'model', 'solver', 'render3d'].forEach((m) => require(path.join(base, m + '.js')));
const App = globalThis.App;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}
function count(svg, re) { const m = svg.match(re); return m ? m.length : 0; }
function ws3() {
  const ws = App.model.makeWorkspace('r', 't_m_kN');
  ws.gravity.dir = { x: 0, y: 0, z: 0 };
  return ws;
}
const cam = { yaw: -35, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };

console.log('\n渲染1：骨架连线数量与构件着色');
{
  const ws = ws3();
  const c1 = App.model.makeComponent(ws, 'n3');
  const c2 = App.model.makeComponent(ws, 'n4');
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'none' });
  check('骨架连线数 = 3+4', count(svg, /<line[^>]*data-comp=/g) === 7, 'lines=' + count(svg, /<line[^>]*data-comp=/g));
  check('两构件颜色均出现', svg.includes(c1.color) && svg.includes(c2.color));
  check('球形铰点渐变已定义', svg.includes('id="sph"') && svg.includes('<radialGradient'));
}

console.log('\n渲染2：共铰点多色环');
{
  const ws = ws3();
  const c1 = App.model.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 }, 1);
  const c2 = App.model.makeComponent(ws, 'n2', { x: 2.4, y: 0, z: 0 }, 1);
  const jA = App.model.jointById(ws, c1.hinges[1].jointId);
  const jB = App.model.jointById(ws, c2.hinges[0].jointId);
  jA.x = 1.2; jB.x = 1.2; jA.y = jB.y = 0; jA.z = jB.z = 0;
  App.model.mergeJoints(ws, jB.id, jA.id);
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'none' });
  check('两构件共铰 → 两段彩色弧', count(svg, /<path[^>]*d="M [^"]* A /g) >= 2, 'arcs=' + count(svg, /<path[^>]*d="M [^"]* A /g));
  check('共铰点命中区标注两构件', /<title>铰点[^<]*\/[^<]*<\/title>/.test(svg));
}

console.log('\n渲染3：自由度图标只显自由项（约束项消失）');
{
  const ws = ws3();
  const c = App.model.makeComponent(ws, 'n2');
  const j = App.model.jointById(ws, c.hinges[0].jointId);
  j.fixedX = true; j.fixedY = true; j.fixedZ = true;
  c.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: true, rz: true };
  function dofGroup(svg, jid) {
    const m = svg.match(new RegExp(`<g data-dof-joint="${jid}">([\\s\\S]*?)</g>`));
    return m ? m[1] : '';
  }
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'always' });
  const g = dofGroup(svg, j.id);
  // 平动箭头现为彩色 <line stroke=颜色 stroke-width=1.8>；回转箭头为 <g data-rot=轴>
  const transLine = (col) => new RegExp('<line[^>]*stroke="' + col + '"[^>]*stroke-width="1\\.8"');
  check('X 平动箭头消失（已约束）', !transLine('#dc2626').test(g), 'group len=' + g.length);
  check('Y 平动箭头消失', !transLine('#059669').test(g));
  check('Z 平动箭头消失', !transLine('#2563eb').test(g));
  check('RX 回转箭头消失（已约束）', !g.includes('data-rot="rx"'));
  check('RY/RZ 三维回转箭头仍显示', g.includes('data-rot="ry"') && g.includes('data-rot="rz"'));
  // 对照：全自由时应出现全部三种平动箭头与三个回转轴
  c.hinges[0].dof = App.model.defaultDof();
  j.fixedX = j.fixedY = j.fixedZ = false;
  const svg2 = App.render3d.renderScene(ws, cam, { showDof: 'always' });
  const g2 = dofGroup(svg2, j.id);
  check('全自由时三种平动箭头齐全', transLine('#dc2626').test(g2) && transLine('#059669').test(g2) && transLine('#2563eb').test(g2));
  check('全自由时三种回转轴齐全', ['rx', 'ry', 'rz'].every((a) => g2.includes('data-rot="' + a + '"')));
}

console.log('\n渲染4：悬停高亮（非焦点构件淡出）');
{
  const ws = ws3();
  const c1 = App.model.makeComponent(ws, 'n3');
  App.model.makeComponent(ws, 'n3');
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'none', hoverComp: c1.id });
  const focusLines = svg.match(new RegExp(`<line[^>]*data-comp="${c1.id}"[^>]*>`, 'g')) || [];
  check('焦点构件连线不透明', focusLines.length === 3 && focusLines.every((l) => l.includes('stroke-opacity="1"')),
    'focusLines=' + focusLines.length);
  check('非焦点构件淡出到 0.15', count(svg, /stroke-opacity="0\.15"/g) >= 3, 'faded=' + count(svg, /stroke-opacity="0\.15"/g));
}

console.log('\n渲染5：深度排序（画家算法）');
{
  const ws = ws3();
  App.model.makeComponent(ws, 'n3');
  const j0 = ws.joints[0];
  j0.z = 5; // 把第一个铰点推到远处
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'none' });
  check('场景非空且包含铰点命中区', count(svg, /data-joint=/g) === ws.joints.length, 'joints=' + count(svg, /data-joint=/g));
  const depths = ws.joints.map((j) => App.vec3.project(App.vec3.v(j.x, j.y, j.z || 0), Object.assign({}, cam, { screenCx: 500, screenCy: 350 })).depth);
  check('深度值可计算且有限', depths.every((d) => isFinite(d)), 'depths=' + depths.map((d) => d.toFixed(2)).join(','));
}

console.log('\n渲染6：枚举健壮性（空工作区 / 锚点 / 油缸 / 外力）');
{
  const ws = ws3();
  const svg0 = App.render3d.renderScene(ws, cam, {});
  check('空工作区不报错', svg0.length > 0 && svg0.includes('<rect'));
  const c = App.model.makeComponent(ws, 'n2');
  const anchor = App.model.makeJoint(ws, 2, 1, 0.5);
  App.model.makeCylinder(ws, c.hinges[1].jointId, anchor.id, { color: '#444' });
  App.model.makeLoad(ws, c.id, { jointId: c.hinges[0].jointId, fy: -5 });
  const svg = App.render3d.renderScene(ws, cam, { showDof: 'none' });
  check('锚点方块标记', svg.includes('stroke-dasharray="3 2"'));
  check('油缸轴线与标签', svg.includes('data-cyl='));
  check('外力箭头与数值', svg.includes('marker-end="url(#ar_z)"') && svg.includes('5.0'));
}

console.log('\n渲染7：全局坐标系方向标（左下角固定叠加层 + 阴影）与油缸 [ ] 括号标签');
{
  const ws = ws3();
  const c1 = App.model.makeComponent(ws, 'n2');
  const anchor = App.model.makeJoint(ws, 2, 1, 0.5);
  App.model.makeCylinder(ws, c1.hinges[1].jointId, anchor.id);
  const svgA = App.render3d.renderScene(ws, cam, { showDof: 'none', width: 1000, height: 700 });
  check('方向标带投影阴影滤镜（triadShadow + feDropShadow）', svgA.includes('id="triadShadow"') && svgA.includes('<feDropShadow')
    && /<g filter="url\(#triadShadow\)" data-triad="1">/.test(svgA));
  check('方向标含三个可点击轴组（data-gaxis=x/y/z）', ['x', 'y', 'z'].every((a) => svgA.includes('data-gaxis="' + a + '"'))
    && (svgA.match(/<g data-gaxis="/g) || []).length === 3);
  const lay = App.render3d.triadLayout(1000, 700, { yaw: -35, pitch: 28 });
  check('方向标原点固定在视口右下角 (w-56, h-112)', lay.ox === 944 && lay.oy === 588 && lay.len === 30);
  check('三轴按正交投影方向绘制（长度 10–30px，只表示方向）', lay.axes.every((a) => { const l = Math.hypot(a.dx, a.dy); return l > 10 && l <= 30 + 1e-6; }));
  const layPan = App.render3d.triadLayout(1000, 700, { yaw: -35, pitch: 28, target: { x: 99, y: -42, z: 7 }, scale: 12 });
  check('相机平移（target/scale 改变）不影响方向标位置与方向', layPan.ox === lay.ox && layPan.oy === lay.oy
    && layPan.axes.every((a, i) => Math.abs(a.dx - lay.axes[i].dx) < 1e-9 && Math.abs(a.dy - lay.axes[i].dy) < 1e-9));
  const layRot = App.render3d.triadLayout(1000, 700, { yaw: 30, pitch: 28 });
  check('相机转动时方向标轴方向随之转动', layRot.axes.some((a, i) => Math.abs(a.dx - lay.axes[i].dx) > 1 || Math.abs(a.dy - lay.axes[i].dy) > 1));
  const cyLabel = svgA.match(/<text[^>]*data-cylabel="[^"]*"[^>]*>([^<]*)<\/text>/);
  check('二力杆标签为 [ ] 括号包裹文字（如 [二力杆 1]）', !!cyLabel && /^\[二力杆 \d+\]$/.test((cyLabel[1] || '').trim()), cyLabel && cyLabel[1]);
  check('二力杆标签不再使用圆角矩形外框（无 68×16 rx=4 rect）', !/<rect[^>]*width="68"[^>]*height="16"[^>]*rx="4"/.test(svgA));
  check('旧的世界原点坐标轴不再绘制（场景内仅方向标一组三轴）', (svgA.match(/data-rot=/g) || []).length === 0);
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
