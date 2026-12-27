/* smoke_dom.js — 三维应用启动冒烟（最小 DOM 桩，Node 直接运行）
 * 运行： node tests/smoke_dom.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');

function el(id) {
  const e = {
    id, value: '', checked: false, disabled: false, hidden: false,
    textContent: '', innerHTML: '', dataset: {}, children: [], style: {}, files: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] || null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 700 }; },
    closest() { return null; }, parentElement: null,
    appendChild(c) { this.children.push(c); }, removeChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    click() {}, focus() {}, select() {},
    onclick: null, onchange: null, onkeydown: null, ondragstart: null, ondrop: null, ondragover: null
  };
  return e;
}
const els = {};
const document = {
  readyState: 'complete',
  getElementById(id) { return els[id] || (els[id] = el(id)); },
  querySelector(sel) { return els[sel] || (els[sel] = el(sel)); },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement(tag) { return el(tag); },
  documentElement: el('html'),
  body: el('body')
};
const store = {};
globalThis.window = globalThis;
globalThis.document = document;
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};
const noNative = () => { throw new Error('禁止使用原生弹窗'); };
globalThis.prompt = noNative; globalThis.confirm = noNative; globalThis.alert = noNative;
globalThis.Blob = function () {};
globalThis.URL = { createObjectURL: () => '', revokeObjectURL() {} };
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = (fn) => fn();
globalThis.location = { href: '' };

const files = [
  'js/core/linalg.js', 'js/core/units.js', 'js/core/vec3.js', 'js/core/model.js',
  'js/core/solver.js', 'js/core/constraintCheck.js', 'js/core/render3d.js', 'js/core/persistence.js',
  'js/core/optimizer.js', 'js/core/diagLog.js', 'js/ui/state.js', 'js/ui/dialog.js', 'js/ui/canvas.js', 'js/ui/panels.js', 'js/ui/workbench.js', 'js/ui/constraintPanel.js', 'js/ui/optimizerPanel.js', 'js/ui/feedback.js', 'js/ui/app.js'
];
for (const f of files) {
  const code = fs.readFileSync(path.join(root, f), 'utf8');
  try { vm.runInThisContext(code, { filename: f }); }
  catch (e) { console.error('加载失败 ' + f + ': ' + e.stack); process.exit(1); }
}
const App = globalThis.App;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}

console.log('\n冒烟1：模块加载');
check('App 核心模块齐全', !!(App.linalg && App.units && App.vec3 && App.model && App.solver && App.render3d && App.persistence));
check('App UI 模块齐全', !!(App.dialog && App.state && App.canvas && App.ui && App.app && App.stateLoad));

console.log('\n冒烟2：状态与工作区');
App.stateLoad();
if (!App.state.workspaces.length) App.state.workspaces.push(App.app.defaultWorkspace());
App.state.activeId = App.state.workspaces[0].id;
const ws = App.state.current();
check('默认工作区为三维', !!ws && ws.dimension === 3);
check('相机默认存在', !!(ws.camera && ws.camera.target));
check('全局加速度开关默认开启', ws.gravity.enabled === true);

console.log('\n冒烟3：建模 + 求解 + 渲染');
const c = App.model.makeComponent(ws, 'n2');
c.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: false, rz: false };
const anchor = App.model.makeJoint(ws, 0, 0, 2);
anchor.fixedX = anchor.fixedY = anchor.fixedZ = true;
const cy = App.model.makeCylinder(ws, c.hinges[1].jointId, anchor.id, { E: 2e8, A: 0.01, initialLength: 1 });
App.model.makeLoad(ws, c.id, { jointId: c.hinges[1].jointId, fz: -5 });
const r = App.solver.analyze(ws);
check('求解返回结果', !!r && typeof r.status === 'string', 'status=' + r.status);
check('油缸结果存在', !!r.cylinders[cy.id], 'N=' + (r.cylinders[cy.id] && r.cylinders[cy.id].N));
App.state.result = r;
const svg = App.render3d.renderScene(ws, App.canvas.cameraFor(ws, 1000, 700), { width: 1000, height: 700 });
check('SVG 渲染非空', svg.length > 200 && svg.includes('<radialGradient') && svg.includes('data-joint='), 'len=' + svg.length);
check('球面与回转箭头存在', svg.includes('url(#sph)') && (svg.includes('#b45309') || svg.includes('#7c3aed') || svg.includes('#0891b2')));
const sphR = [...svg.matchAll(/<circle[^>]*fill="url\(#sph(?:Fix)?\)"[^>]*>/g)].map((m) => m[0].match(/r="([^"]+)"/)[1]);
check('所有铰点球半径一致（不再一大一小）', sphR.length >= 2 && sphR.every((v) => v === sphR[0]), 'radii=' + sphR.join(','));
check('默认球半径已减半（≤4.5px）', sphR.length > 0 && Number(sphR[0]) <= 4.5, 'r=' + sphR[0]);

console.log('\n冒烟4：面板生成（四标签页）');
check('面板模块已导出', !!(App.ui && App.ui.refreshPanels && App.panels));
App.state.tab = 'component';
App.panels.refreshPanels();
check('属性栏只显示当前构件详情（铰点坐标 / 自由度），不再重复构件管理列表',
  els['tabContent'].innerHTML.includes('data-act="jx"') && !els['tabContent'].innerHTML.includes('componentChipList')
  && !els['tabContent'].innerHTML.includes('data-act="cname"') && !els['tabContent'].innerHTML.includes('工作区构件'));
check('自由度表带圈数字', /铰点|①|②|\(</.test(els['tabContent'].innerHTML) || els['tabContent'].innerHTML.includes('data-act="dof"'));
App.ui.refresh();
App.state.selection.componentId = c.id; App.panels.refreshPanels();
const panelHtml = els['tabContent'].innerHTML;
App.workbench.refresh();
const treeHtml0 = els['outlineTree'].innerHTML;
check('构件管理（坐标锁 / 复制 / 删除）统一在模型树构件行，属性栏不再有构件条目',
  /data-tact="lock" data-kind="component"/.test(treeHtml0) && /data-tact="copy" data-kind="component"/.test(treeHtml0)
  && /data-tact="delete" data-kind="component"/.test(treeHtml0) && !panelHtml.includes('data-act="lockComp"'));
check('质量在前、质心 X/Y/Z 在后', /<label>质量<\/label>[\s\S]*<label>质心<\/label>[\s\S]*data-act="comx"[\s\S]*data-act="comy"[\s\S]*data-act="comz"/.test(panelHtml));
check('质量单独一行、质心 X/Y/Z 在下一行（mq-com）', /<div class="mq-row"><label>质量<\/label>[\s\S]*?<\/div><div class="mq-row mq-com"><label>质心<\/label>/.test(panelHtml)
    && panelHtml.indexOf('data-act="mass"') < panelHtml.indexOf('mq-row mq-com') && panelHtml.indexOf('mq-row mq-com') < panelHtml.indexOf('data-act="comx"'));
check('详情页不再有坐标锁定行与全局坐标系选择', !panelHtml.includes('data-act="origin"') && !panelHtml.includes('data-act="coordLocked"'));
check('左栏全局原点信息（构件名+铰点号）', /^原点：.+ 铰点/.test(els['globalOriginInfo'].textContent), els['globalOriginInfo'].textContent);
c.coordLocked = true; App.ui.refresh();
const lockedHtml = els['tabContent'].innerHTML;
check('锁定后铰点坐标栏禁用，且模型树该构件行锁图标带 locked 类',
  /data-act="jx"[^>]*disabled/.test(lockedHtml) && /tree-act lock locked/.test(els['outlineTree'].innerHTML)
  && els['outlineTree'].innerHTML.includes('坐标已锁定'));
check('锁定不影响自由度勾选', !/data-act="dof"[^>]*disabled/.test(lockedHtml));
check('属性栏无构件管理条目（无构件条目/删除图标），仅模型树提供', !panelHtml.includes('data-act="delCompChip"') && !panelHtml.includes('componentChipList') && !panelHtml.includes('工作区构件'));
check('面板不再出现“留空”占位提示', !panelHtml.includes('留空') && !els['tabContent'].innerHTML.includes('留空'));
c.coordLocked = false; App.panels.refreshPanels();

console.log('\n本轮：小数位与分项单位同步');
{
  App.state.settings.decimals = 3; App.panels.refreshPanels();
  check('小数位=3 时坐标显示 3 位', els['tabContent'].innerHTML.includes('value="-1.200"'));
  App.state.settings.decimals = 1;
  const old = App.state.current().unitSystemId;
  App.state.current().unitSystemId = 'mm_t_s_kN';
  App.ui.refresh();
  check('分项单位下拉回显（mm/t/kN）', els['unitLength'].value === 'mm' && els['unitMass'].value === 't' && els['unitForce'].value === 'kN',
    els['unitLength'].value + '/' + els['unitMass'].value + '/' + els['unitForce'].value);
  check('小数位下拉回显 1', String(els['decimalSelect'].value) === '1');
  App.state.current().unitSystemId = old; App.ui.refresh();
}

console.log('\n本轮：工作区管理（模型树行内切换 / 复制 / 删除 / 改名 + 状态栏单位）');
{
  const topHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  check('标题栏不再放工作区组合框，工作区增删复制改由模型树管理', !topHtml.includes('id="wsCombo"') && !topHtml.includes('id="wsName"')
    && !topHtml.includes('id="wsDrop"') && !topHtml.includes('id="wsMenu"') && topHtml.includes('id="outlineTree"') && topHtml.includes('id="treeMenu"')
    && !topHtml.includes('workspaceSelect') && !topHtml.includes('btnRenameWs'));
  App.ui.refresh();
  const cur = App.state.current();
  const treeWs = App.workbench.buildTree().children.find((n) => n.key === 'workspaces');
  check('模型树工作区组列出全部工作区（当前项高亮），每项带复制 / 删除按钮，组行带 ＋',
    treeWs.children.length === App.state.workspaces.length
    && treeWs.children.some((n) => n.id === cur.id && n.state === 'active')
    && treeWs.children.every((n) => n.actions.includes('copy') && n.actions.includes('delete'))
    && treeWs.actions.includes('ws-add'));
  const ulW = parseFloat(els['unitLength'].style.width) || 0;
  check('单位与小数位下拉宽度按文本测宽（紧凑不截字，状态栏唯一入口）', /^\d+px$/.test(els['unitLength'].style.width) && /^\d+px$/.test(els['decimalSelect'].style.width)
    && ulW >= 24 && (parseFloat(els['unitMass'].style.width) || 0) > ulW && (parseFloat(els['unitForce'].style.width) || 0) >= 24,
    [els['unitLength'].style.width, els['unitMass'].style.width, els['unitForce'].style.width, els['decimalSelect'].style.width].join('/'));
  const oldUnitSys = cur.unitSystemId;
  cur.unitSystemId = 'mm_t_s_kN'; App.ui.refresh();
  const mmW = parseFloat(els['unitLength'].style.width) || 0;
  check('切换到 mm 时单位框自动加宽（mm 宽于 m）', els['unitLength'].value === 'mm' && mmW > ulW, 'm=' + ulW + ' mm=' + mmW);
  cur.unitSystemId = oldUnitSys; App.ui.refresh();
  const oldName = cur.name;
  check('工作区可就地改名（renameWorkspace 去除首尾空格）', App.app.renameWorkspace(' 新名称 A ') === true && cur.name === '新名称 A');
  check('空名称/同名不生效', App.app.renameWorkspace('   ') === false && App.app.renameWorkspace('新名称 A') === false && cur.name === '新名称 A');
  const w2 = App.model.makeWorkspace('第二工作区', cur.unitSystemId);
  App.state.workspaces.push(w2);
  App.ui.refresh();
  check('新增工作区后模型树同步增加一项', App.workbench.buildTree().children.find((n) => n.key === 'workspaces').children.some((n) => n.id === w2.id && n.label === '第二工作区'));
  check('切换工作区（switchWorkspace 激活目标工作区）', App.app.switchWorkspace(w2.id) === true && App.state.activeId === w2.id);
  App.app.switchWorkspace(cur.id);
  const realConfirm = App.dialog.confirm;
  let asked = null;
  App.dialog.confirm = (title, msg, cb) => { asked = { title, msg }; cb(); };
  check('删除工作区走确认弹窗（删除非当前项后仍留在当前区）', App.app.deleteWorkspace(w2.id) === true && !!asked && /删除工作区/.test(asked.title)
    && !App.state.workspaces.some((w) => w.id === w2.id) && App.state.activeId === cur.id);
  App.dialog.confirm = realConfirm;
  App.app.renameWorkspace(oldName);
  App.ui.refresh();
  // 「添加工作区」：走创建弹窗（临时替换 prompt 立即回调）
  const realPrompt = App.dialog.prompt;
  let promptSeen = null;
  App.dialog.prompt = (title, msg, def, cb) => { promptSeen = { title, def }; cb('列表新增工作区'); };
  const cntBefore = App.state.workspaces.length;
  check('addWorkspace 新建并激活工作区', App.app.addWorkspace() === true && !!promptSeen && /新建工作区/.test(promptSeen.title)
    && App.state.workspaces.length === cntBefore + 1 && App.state.current().name === '列表新增工作区');
  App.dialog.prompt = realPrompt;
  const added = App.state.current();
  App.state.workspaces.splice(App.state.workspaces.indexOf(added), 1);
  App.state.activeId = cur.id; App.ui.refresh();
}

console.log('\n本轮：工作区复制（每项删除键左侧复制图标，整区深拷贝）');
{
  const M = App.model, S = App.state;
  const src = M.makeWorkspace('复制源', 'mm_t_s_kN');
  src.gravity.gMeters = 3.71; src.gravity.dir = { x: 0.1, y: 0.2, z: -0.97 };
  src.camera = { yaw: 35, pitch: 20, distance: 12, target: { x: 1, y: 2, z: 3 }, scale: 120 };
  const c1 = M.makeComponent(src, 'n3', { x: 0, y: 0, z: 0 }, 1);
  const c2 = M.makeComponent(src, 'n2', { x: 2.4, y: 0, z: 0 }, 1);
  M.mergeJoints(src, c2.hinges[0].jointId, c1.hinges[0].jointId);
  M.makeComponent(src, 'n2', { x: 5, y: 1, z: 0 }, 1);
  const anchor = M.makeJoint(src, 0, -1.5, 0);
  anchor.fixedX = anchor.fixedY = anchor.fixedZ = true;
  M.makeCylinder(src, c1.hinges[1].jointId, anchor.id, { role: 'tension', givenForce: 12.5 });
  M.makeLoad(src, c1.id, { jointId: c1.hinges[1].jointId, fx: 5, fy: 0, fz: -3 });
  M.makeLoad(src, c1.id, { edge: [c1.hinges[1].jointId, c1.hinges[2].jointId], t: 0.25, fx: 1 });
  c1.bodyMass = 4; c1.com = { x: 0.3, y: 0.1, z: 0.2 };
  c1.extraMasses = [{ jointId: c1.hinges[2].jointId, mass: 1.5 }];
  c1.coordLocked = true; c1.E = 210e9; c1.A = 0.001;
  M.setJointDof(src, c1.hinges[1].jointId, 'x', false);
  M.groupComponents(src, c1.id, c2.id);
  M.setGlobalOrigin(src, c1.hinges[0].jointId);
  S.workspaces.push(src); S.activeId = src.id; S.commit(); S.clearSelection();
  App.ui.refresh();

  const treeCopy = App.workbench.buildTree().children.find((n) => n.key === 'workspaces');
  const wsRow = treeCopy.children.find((n) => n.id === src.id);
  check('工作区行内带复制 / 删除动作，复制动作在删除动作前', !!wsRow && wsRow.actions.join(',') === 'copy,delete');
  const appSrc = fs.readFileSync(path.join(root, 'js', 'ui', 'app.js'), 'utf8');
  const wbSrc = fs.readFileSync(path.join(root, 'js', 'ui', 'workbench.js'), 'utf8');
  check('模型树工作区复制走 duplicateWorkspace（整区深拷贝）', /kind === 'workspace'\)\s*\{[^}]*duplicateWorkspace\(id\)/.test(wbSrc)
    || /'workspace'[\s\S]{0,80}duplicateWorkspace\(id\)/.test(wbSrc));

  const strip = (w) => {
    const jIdx = {}; w.joints.forEach((j, i) => { jIdx[j.id] = i; });
    const cIdx = {}; w.components.forEach((c, i) => { cIdx[c.id] = i; });
    return JSON.stringify({
      joints: w.joints.map((j) => [j.x, j.y, j.z, j.fixedX, j.fixedY, j.fixedZ]),
      comps: w.components.map((c) => ({ name: c.name, color: c.color, templateId: c.templateId, bodyMass: c.bodyMass, com: c.com,
        coordLocked: c.coordLocked, E: c.E, A: c.A,
        extra: (c.extraMasses || []).map((m) => [jIdx[m.jointId] == null ? m.jointId : jIdx[m.jointId], m.mass]),
        hinges: c.hinges.map((h) => [jIdx[h.jointId], h.radius, h.dof, h.manualEdited]) })),
      cylinders: w.cylinders.map((cy) => [jIdx[cy.jointA], jIdx[cy.jointB], cy.role, cy.givenForce, cy.name, cy.initialLength]),
      loads: w.loads.map((ld) => [cIdx[ld.componentId], ld.jointId ? jIdx[ld.jointId] : null, ld.edge ? ld.edge.map((x) => jIdx[x]) : null, ld.t, ld.fx, ld.fy, ld.fz, ld.name]),
      groups: w.componentGroups.map((g) => [g.name, g.componentIds.map((x) => cIdx[x])]),
      origin: w.globalOrigin ? jIdx[w.globalOrigin.jointId] : null,
      gravity: w.gravity, unit: w.unitSystemId, camera: { yaw: w.camera.yaw, pitch: w.camera.pitch }
    });
  };
  const srcSig = strip(src);
  const nBefore = S.workspaces.length;
  const srcIdx = S.workspaces.indexOf(src);
  const cp = App.app.duplicateWorkspace(src.id);
  check('复制生成新工作区：插在源工作区之后并自动激活为当前区', !!cp && S.workspaces.length === nBefore + 1
    && S.workspaces[srcIdx + 1] === cp && S.activeId === cp.id && cp.id !== src.id
    && cp.name === '复制源 副本' && S.current() === cp);
  check('源工作区保持不变（名称/内容/对象引用）', S.workspaces[srcIdx] === src && src.name === '复制源' && strip(src) === srcSig
    && src.components.length === 3 && cp.joints[0] !== src.joints[0] && cp.components[0] !== src.components[0]);
  const cpSig = strip(cp);
  const diffKeys = [];
  if (cpSig !== srcSig) {
    const a = JSON.parse(srcSig), b = JSON.parse(cpSig);
    Object.keys(a).forEach((k) => { if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) diffKeys.push(k + ':' + JSON.stringify(a[k]) + '≠' + JSON.stringify(b[k])); });
  }
  check('副本完整继承全部内容（构件/铰点/油缸/外力/组合体/质量/坐标锁/自由度/单位/重力/视角/全局原点）', cpSig === srcSig
    && cp.camera.yaw === 35 && cp.camera.pitch === 20, diffKeys.join(' ; ').slice(0, 600));
  const idsOf = (w) => {
    const a = [];
    w.joints.forEach((j) => a.push(j.id));
    w.components.forEach((c) => { a.push(c.id); c.hinges.forEach((h) => a.push(h.id)); });
    w.cylinders.forEach((cy) => a.push(cy.id));
    w.loads.forEach((ld) => a.push(ld.id));
    w.componentGroups.forEach((g) => a.push(g.id));
    return a;
  };
  const sIds = new Set(idsOf(src)), pIds = idsOf(cp);
  const overlap = pIds.filter((x) => sIds.has(x));
  check('副本全部对象 id 重新生成且与源工作区无重叠', overlap.length === 0 && new Set(pIds).size === pIds.length && pIds.length === sIds.size,
    'overlap=' + overlap.length + ' n=' + pIds.length + '/' + sIds.size);
  const jset = new Set(cp.joints.map((j) => j.id)), cset = new Set(cp.components.map((c) => c.id));
  const refsOk = cp.components.every((c) => c.hinges.every((h) => jset.has(h.jointId))
      && (c.extraMasses || []).every((m) => !m.jointId || jset.has(m.jointId)))
    && cp.cylinders.every((cy) => jset.has(cy.jointA) && jset.has(cy.jointB))
    && cp.loads.every((ld) => cset.has(ld.componentId) && (!ld.jointId || jset.has(ld.jointId)) && (!ld.edge || ld.edge.every((x) => jset.has(x))))
    && cp.componentGroups.every((g) => g.componentIds.every((x) => cset.has(x)))
    && !!cp.globalOrigin && jset.has(cp.globalOrigin.jointId);
  check('副本内部引用全部指向副本自身对象（含共铰关系与全局原点）', refsOk
    && cp.components[0].hinges[0].jointId === cp.components[1].hinges[0].jointId
    && cp.globalOrigin.jointId === cp.components[0].hinges[0].jointId);
  // 修改副本不影响源
  const srcX0 = src.joints[0].x, srcDofX = src.components[0].hinges[1].dof.x;
  cp.joints[0].x += 100; cp.components[0].hinges[1].dof.x = true; cp.components[0].name = '副本改名';
  cp.loads[0].fx = 999; cp.gravity.gMeters = 9.8;
  check('副本为深拷贝：改副本地坐标/自由度/名称/外力/重力不影响源工作区', src.joints[0].x === srcX0
    && src.components[0].hinges[1].dof.x === srcDofX && src.components[0].name !== '副本改名'
    && src.loads[0].fx === 5 && src.gravity.gMeters === 3.71);
  let cpStatus = null;
  try { cpStatus = App.solver.analyze(cp).status; } catch (e) { cpStatus = 'ERR:' + e.message; }
  check('副本结构自洽、可直接进入求解（不报错）', typeof cpStatus === 'string' && !/^ERR/.test(cpStatus), cpStatus);
  // 复制副本时自动编号命名
  const cp2 = App.app.duplicateWorkspace(src.id);
  check('再次复制同一工作区自动编号为「副本 2」，并紧随其后插入', !!cp2 && cp2.name === '复制源 副本 2'
    && S.workspaces.indexOf(cp2) === S.workspaces.indexOf(S.workspaces.find((w) => w.id === src.id)) + 1
    && S.workspaces.indexOf(cp2) < S.workspaces.indexOf(cp));
  check('副本复制副本：名称基于源工作区副本并继续编号', (() => { const cp3 = App.app.duplicateWorkspace(cp.id); return !!cp3 && cp3.name === '复制源 副本 3'; })(),
    S.workspaces.map((w) => w.name).slice(-4).join(' | '));
  // 撤销/重做
  const cnt = S.workspaces.length;
  const un = S.history.undo();
  const cntUndo = un ? (S.restore(un), S.workspaces.length) : -1;
  const re = S.history.redo();
  const cntRedo = re ? (S.restore(re), S.workspaces.length) : -1;
  check('撤销可撤回复制、重做可恢复（工作区数量随快照变化）', cntUndo === cnt - 1 && cntRedo === cnt, cnt + '→' + cntUndo + '→' + cntRedo);
  // 清理测试工作区
  App.state.workspaces = App.state.workspaces.filter((w) => w.name.indexOf('复制源') !== 0);
  App.state.activeId = App.state.workspaces[0].id;
  App.state.commit(); App.ui.refresh();
}

console.log('\n本轮：品牌、主题按钮与夜间模式渲染');
{
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  check('软件名称改为「空间杆系求解与铰点优化」', /<title>空间杆系求解与铰点优化/.test(html) && html.includes('>空间杆系求解与铰点优化</span>') && !html.includes('空间杆系静力求解器'));
  check('品牌图标为空间桁架/四面体线框 SVG（节点高亮）', /class="brand-mark"[^>]*>\s*<svg[\s\S]*?<path d="M12 3\.8 4 19h16L12 3\.8Z"[\s\S]*?<circle/.test(html));
  check('标题栏含白天/夜间切换按钮（日/月双图标）', html.includes('id="btnTheme"') && html.includes('ico-moon') && html.includes('ico-sun') && html.indexOf('id="btnTheme"') < html.indexOf('id="mechMain"'));
  const prevTheme = App.state.settings.theme;
  App.app.applyTheme('light');
  check('默认白天：html data-theme=light，标题提示切到夜间', document.documentElement.getAttribute('data-theme') === 'light' && /切换到夜间模式/.test(els['btnTheme'].title));
  const t1 = App.app.toggleTheme();
  check('点击切换为夜间：data-theme=dark、aria-pressed=true、set-setting 持久化', t1 === 'dark' && document.documentElement.getAttribute('data-theme') === 'dark'
    && els['btnTheme']['aria-pressed'] === 'true' && /切换到白天模式/.test(els['btnTheme'].title) && App.state.settings.theme === 'dark');
  const darkSvg = App.render3d.renderScene(ws, App.canvas.cameraFor(ws, 1000, 700), { width: 1000, height: 700, dark: true });
  const lightSvg = App.render3d.renderScene(ws, App.canvas.cameraFor(ws, 1000, 700), { width: 1000, height: 700 });
  check('夜间渲染：深色画布底 + 深色文字描边（与白天不同）', darkSvg.includes('fill="#151b24"') && darkSvg.includes('stroke="#0b1118"') && lightSvg.includes('fill="#eef1f6"') && !lightSvg.includes('#151b24'));
  const t2 = App.app.toggleTheme();
  check('再次点击切回白天', t2 === 'light' && document.documentElement.getAttribute('data-theme') === 'light' && App.state.settings.theme === 'light');
  // CSS 主题令牌：铰点号随主题变色（夜间浅色不瞎）、DOF 成对间距 8px、视图过渡样式
  const cssTxt = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const appTxt = fs.readFileSync(path.join(root, 'js/ui/app.js'), 'utf8');
  check('铰点号使用主题变量（白天黑 #111827 / 夜间浅 #e6edf3），乘数蓝色随主题', /--hinge-ink:#111827/.test(cssTxt) && /--hinge-ink:#e6edf3/.test(cssTxt)
    && /\.hinge-tag\{[^}]*color:var\(--hinge-ink\)/.test(cssTxt) && /\.hinge-mem\{[^}]*color:var\(--hinge-mem-ink\)/.test(cssTxt));
  check('旋转自由度贴近平移自由度（.dof-col gap 4px）', /\.dof-col\{[^}]*gap:4px/.test(cssTxt));
  check('圆形扩散过渡定义齐全（View Transitions + 350ms + 右上角圆心）', /::view-transition-new\(root\)\{z-index:2\}/.test(cssTxt)
    && /pseudoElement: '::view-transition-new\(root\)'/.test(appTxt) && /duration: 350/.test(appTxt) && /startViewTransition/.test(appTxt));
  // 同步 stub 驱动 startViewTransition，验证圆形 clip-path 动画参数
  const prevVT = document.startViewTransition, prevAnim = document.documentElement.animate;
  const prevIW = globalThis.innerWidth, prevIH = globalThis.innerHeight;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  let vtCalls = 0, animArgs = null;
  document.startViewTransition = (cb) => { vtCalls++; cb(); return { ready: { then(fn) { fn(); return { catch() {} }; } }, finished: { catch() {} } }; };
  document.documentElement.animate = (kf, opts) => { animArgs = { kf, opts }; return {}; };
  App.app.applyTheme('light');
  const tg = App.app.toggleTheme();
  check('主题切换走 View Transition：350ms 圆形 clip-path 从右上角 (W,0) 扩散至覆盖全屏', tg === 'dark' && vtCalls === 1 && !!animArgs
    && animArgs.opts.duration === 350 && animArgs.opts.pseudoElement === '::view-transition-new(root)'
    && animArgs.kf.clipPath[0] === 'circle(0px at 1280px 0px)'
    && animArgs.kf.clipPath[1] === 'circle(' + Math.ceil(Math.sqrt(1280 * 1280 + 800 * 800)) + 'px at 1280px 0px)',
    JSON.stringify(animArgs));
  document.startViewTransition = prevVT; document.documentElement.animate = prevAnim;
  if (prevIW === undefined) { try { delete globalThis.innerWidth; } catch (e) {} } else globalThis.innerWidth = prevIW;
  if (prevIH === undefined) { try { delete globalThis.innerHeight; } catch (e) {} } else globalThis.innerHeight = prevIH;
  App.app.toggleTheme();
  App.state.settings.theme = prevTheme === 'dark' ? 'dark' : 'light'; App.app.applyTheme(App.state.settings.theme);
}

console.log('\n本轮：自定义构件模式（进入 → 组合 → 再次点击弹确认退出）');
{
  const popHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const prevId = App.state.activeId;
  const beforeWs = App.state.workspaces.length;
  App.app.toggleCustomMode();
  check('进入自定义模式：新建并激活「构件建设」工作区', App.state.customMode === true && App.state.workspaces.length === beforeWs + 1 && App.state.current().name === '构件建设', App.state.current().name);
  App.ui.refresh();
  check('自定义模式中浮层入口切为「完成并保存」并显示「放弃」', els['tplCustomBtn'].textContent === '完成并保存' && els['tplCustomAbort'].hidden === false && /构件建设/.test(els['libHint'].textContent),
    els['tplCustomBtn'].textContent + ' | ' + els['libHint'].textContent);
  const bws = App.state.current();
  App.model.makeComponent(bws, 'n2', { x: 0, y: 0, z: 0 });
  App.model.makeComponent(bws, 'n3', { x: 3, y: 0, z: 0 });
  // 拦截确认弹窗，验证“再次点击只弹是否退出提示”，确认后才完成
  let asked = null;
  const origConfirm = App.dialog.confirm;
  App.dialog.confirm = function (title, message, onOk, extra) { asked = { title, message, onOk, extra }; };
  App.app.toggleCustomMode();
  check('再次点击只弹出「是否退出」确认框，不直接完成也不报错', !!asked && /退出/.test(asked.title) && /是否退出/.test(asked.message) && typeof asked.onOk === 'function',
    asked ? asked.title + ' | ' + asked.message.replace(/\n/g, ' ') : 'no dialog');
  check('确认框询问时仍留在自定义模式', App.state.customMode === true);
  asked.onOk();
  App.dialog.confirm = origConfirm;
  const ids = Object.keys(App.state.customTemplates);
  const nid = ids[ids.length - 1];
  const nt = nid ? App.state.customTemplates[nid] : null;
  check('确认退出时生成一个自定义构件模板（含 2 个子构件）', !!nt && nt.parts && nt.parts.length === 2 && nt.custom === true && nt.name === '自定义构件 1', nt ? nt.name + ' parts=' + nt.parts.length : 'none');
  check('完成后退回原工作区并退出模式', App.state.customMode === false && App.state.activeId === prevId);
  check('新模板列在自定义构件列表内，入口按钮位于列表下方', els['templateList'].innerHTML.indexOf('自定义构件 1') >= 0
    && popHtml.indexOf('id="templateList"') < popHtml.indexOf('data-tpl="__custom__"'));
  check('自定义模板名称可就地编辑（浮层内紧凑条目）', /data-act="tpname"[^>]*value="自定义构件 1"/.test(els['templateList'].innerHTML)
    && els['templateList'].innerHTML.includes('pop-tpl'));
  App.state.result = r; // 自定义模式完成时清空了结果，恢复供结果面板检查

  // 空「构件建设」工作区（未放置构件）：再次点击应可确认退出并删除该临时工作区
  const prev2 = App.state.activeId, wsCount = App.state.workspaces.length, tplCount = Object.keys(App.state.customTemplates).length;
  App.app.toggleCustomMode();
  const build2 = App.state.current();
  check('再次进入自定义模式新建第二个「构件建设」工作区', App.state.customMode === true && App.state.workspaces.length === wsCount + 1);
  let asked2 = null;
  App.dialog.confirm = function (title, message, onOk) { asked2 = { title, message, onOk }; };
  App.app.toggleCustomMode();
  check('空工作区再次点击也弹出是否退出确认（不再被“请先放置构件”拦截）', !!asked2 && /是否退出/.test(asked2.message));
  asked2.onOk();
  App.dialog.confirm = origConfirm;
  const good = App.state.customMode === false && App.state.activeId === prev2 && App.state.workspaces.length === wsCount && !App.state.workspaces.some((w) => w.id === build2.id);
  check('确认后退出并删除本次「构件建设」工作区，回到原工作区', good,
    'active=' + (App.state.current() && App.state.current().name) + ' ws=' + App.state.workspaces.map((w) => w.name).join(','));
  check('空工作区退出不生成多余自定义构件', Object.keys(App.state.customTemplates).length === tplCount);
  App.state.result = r;
}
console.log('\n本轮：界面 3 项（解除铰接入口 / 构件圆形选择区 / 工具切换）');
{
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  check('铰点右键菜单含「解除铰接」', html.includes('data-ctx="split"') && html.includes('解除铰接'));
  check('左栏并列标签：模型树 / 载荷与约束（二力杆、外力、固定端、全局加速度合并）', html.includes('id="leftTabs"')
    && html.includes('data-ltab="tree"') && html.includes('data-ltab="loads"') && !html.includes('>构件库</button>')
    && html.includes('>载荷与约束</button>') && html.includes('绘制二力杆') && html.includes('>添加外力</button>') && html.includes('>放置固定端</button>')
    && html.includes('id="accelDock"') && html.indexOf('id="accelDock"') > html.indexOf('id="loadsList"'));
  App.state.tab = 'component'; App.state.selection.componentId = c.id; App.panels.refreshPanels();
  const ph = els['tabContent'].innerHTML;
  check('属性栏不再重复构件列表（无 chip-dot / 名称输入），构件选择在模型树完成',
    !ph.includes('chip-dot') && !ph.includes('data-act="cname"') && ph.includes('data-act="jx"'));
  // 工具点击开启、再点退出（回到默认 select）
  App.state.setTool('select');
  check('绘制油缸：点击开启', App.app.toggleTool('cylinder') === 'cylinder' && App.state.tool === 'cylinder');
  check('绘制油缸：再点退出回默认选择/拖动', App.app.toggleTool('cylinder') === 'select' && App.state.tool === 'select');
  check('添加外力：点击开启、再点退出', App.app.toggleTool('load') === 'load' && App.app.toggleTool('load') === 'select');
  // 解除铰接逻辑：两构件共铰 → 拆分后各自独立
  const sw = App.model.makeWorkspace('sp', 'kg_m_s_N');
  const c1 = App.model.makeComponent(sw, 'n2');
  const c2 = App.model.makeComponent(sw, 'n2', { x: 3, y: 0, z: 0 });
  const shared = c1.hinges[0].jointId;
  c2.hinges[0].jointId = shared;
  const beforeJ = sw.joints.length;
  const sp = App.model.splitJoint(sw, shared);
  check('解除铰接：共铰点拆分为 2 个独立铰点', sp.ok && sp.count === 2 && sw.joints.length === beforeJ + 1 && c1.hinges[0].jointId !== c2.hinges[0].jointId,
    'old=' + beforeJ + ' new=' + sw.joints.length);
  const nj = App.model.jointById(sw, c2.hinges[0].jointId), oj = App.model.jointById(sw, shared);
  check('拆分后坐标一致、新铰点不继承固定约束', Math.abs(nj.x - oj.x) < 1e-12 && Math.abs(nj.y - oj.y) < 1e-12 && Math.abs(nj.z - oj.z) < 1e-12 && !nj.fixedX && !nj.fixedY && !nj.fixedZ);
  check('单构件铰点（无共铰）不可再解除', App.model.splitJoint(sw, shared).ok === false);
}
console.log('\n本轮：工作区构件栏扩展（排序 / 组合体 / 自由度锁按钮）');
{
  const prevActive = App.state.activeId;
  const gw = App.model.makeWorkspace('组合测试', 'kg_m_s_N');
  App.state.workspaces.push(gw);
  App.state.activeId = gw.id;
  gw.camera = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  const cA = App.model.makeComponent(gw, 'n2', { x: 0, y: 0, z: 0 });
  const cB = App.model.makeComponent(gw, 'n2', { x: 3, y: 0, z: 0 });
  const cC = App.model.makeComponent(gw, 'n3', { x: 6, y: 0, z: 0 });
  cA.name = '甲'; cB.name = '乙'; cC.name = '丙';

  // 1) 排序
  check('拖动排序：把丙移到甲之前', App.model.reorderComponent(gw, cC.id, cA.id, false) && gw.components.map((c) => c.name).join('') === '丙甲乙', gw.components.map((c) => c.name).join(''));
  check('拖动排序：把丙移回乙之后', App.model.reorderComponent(gw, cC.id, cB.id, true) && gw.components.map((c) => c.name).join('') === '甲乙丙', gw.components.map((c) => c.name).join(''));

  // 2) 组成组合体 + 折叠
  const g = App.model.groupComponents(gw, cA.id, cB.id);
  check('拖动构件到另一构件上组成组合体', !!g && gw.componentGroups.length === 1 && g.componentIds.length === 2 && g.collapsed === true && g.name === '组合体 1', g && g.name);
  App.workbench.refresh();
  let treeG = els['outlineTree'].innerHTML;
  check('组合体以组件行显示（带成员计数与复制/删除按钮），构件管理只在模型树',
    /data-key="group:/.test(treeG) && treeG.includes('tree-count">2<') && /data-tact="copy" data-kind="group-item"/.test(treeG)
    && els['tabContent'].innerHTML.includes('data-act="jx"'));
  check('隐藏组合体时组内构件不在树中展开', !treeG.includes('>甲<') && !treeG.includes('>乙<') && !treeG.includes('>丙<') === false);
  // 展开组合体（切换模型折叠状态 + 展开树节点）
  App.model.toggleGroupCollapsed(gw, g.id);
  App.workbench.ui.expanded.add('group:' + g.id);
  App.workbench.refresh();
  const expandedTree = els['outlineTree'].innerHTML;
  check('展开组合体后树中显示成员构件行（甲 / 乙）', expandedTree.includes('>甲<') && expandedTree.includes('>乙<') && expandedTree.includes('>丙<'));
  // 选中组合体 → 属性栏显示组合体面板（不含重复构件列表）
  App.state.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: g.id };
  App.ui.refreshPanels();
  const grpHtml = els['tabContent'].innerHTML;
  check('单击组合体可选中并显示组合体面板（无重复构件列表）',
    grpHtml.includes('组合体 · 组合体 1') && grpHtml.includes('解散该组合体') && !grpHtml.includes('chip-group'));

  // 3) 选中组合体后画布整体拖动：组内全部铰点按同一世界位移平移，其它构件不动
  const snap = App.canvas.groupSnapshot(gw, g);
  const idsAB = new Set([cA, cB].flatMap((c) => c.hinges.map((h) => h.jointId)));
  const idsC = cC.hinges.map((h) => h.jointId);
  const beforePos = {};
  gw.joints.forEach((j) => { beforePos[j.id] = { x: j.x, y: j.y, z: j.z || 0 }; });
  App.canvas.moveGroupSnapshot(gw, snap, 1, 2, 3);
  const movedOk = [...idsAB].every((id) => {
    const j = App.model.jointById(gw, id);
    return j && Math.abs(j.x - beforePos[id].x - 1) < 1e-9 && Math.abs(j.y - beforePos[id].y - 2) < 1e-9 && Math.abs(j.z - beforePos[id].z - 3) < 1e-9;
  });
  check('整体拖动：组合体内全部铰点位移一致 (dx=1,dy=2,dz=3)', movedOk && snap.joints.length === idsAB.size, 'snapshot joints=' + snap.joints.length);
  check('整体拖动：组合体外构件不受影响', idsC.every((id) => { const j = App.model.jointById(gw, id); return j && j.x === beforePos[id].x && j.y === beforePos[id].y && j.z === beforePos[id].z; }));
  App.canvas.moveGroupSnapshot(gw, snap, 1, 2, 3); // 同一偏移再写一次应幂等（不重复累加）
  check('整体拖动幂等（基于初始快照，不逐帧累加）', [...idsAB].every((id) => { const j = App.model.jointById(gw, id); return Math.abs(j.x - beforePos[id].x - 1) < 1e-9; }));
  check('jointInGroup 判定正确', App.canvas.jointInGroup(gw, g, cA.hinges[0].jointId) && !App.canvas.jointInGroup(gw, g, cC.hinges[0].jointId));

  // 4) 组合体整块排序
  App.model.reorderGroup(gw, g.id, 'component', cC.id, false);
  check('组合体整块移到丙之前', gw.components[0].id === cA.id && gw.components[1].id === cB.id && gw.components[2].id === cC.id,
    gw.components.map((c) => c.name).join(''));
  check('解散组合体', App.model.ungroupComponents(gw, g.id) && gw.componentGroups.length === 0);

  // 5) 自由度改为锁按钮 + 行高压缩 + 去掉“自由度”三字
  App.state.selection = { componentId: cA.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
  cA.hinges[0].dof = { x: false, y: true, z: true, rx: false, ry: false, rz: false };
  App.ui.refreshPanels();
  const dofHtml = els['tabContent'].innerHTML;
  check('铰点自由度行不再出现“自由度”标签', !/<div class="hinge-line dof-line">[\s\S]*?<span class="hinge-tag">自由度<\/span>/.test(dofHtml) && !dofHtml.includes('>自由度</span>'));
  check('自由度改为锁按钮（6 个 data-act=dof 按钮，锁定态带 locked 类）', (dofHtml.match(/<button class="chip-lock dof-lock/g) || []).length >= 6
    && /class="chip-lock dof-lock locked" data-act="dof" data-i="0" data-ax="x"/.test(dofHtml)
    && /class="chip-lock dof-lock" data-act="dof" data-i="0" data-ax="y"/.test(dofHtml), 'locks=' + (dofHtml.match(/dof-lock/g) || []).length);
  check('自由度锁按钮含闭锁/开锁图标（svg）', (dofHtml.match(/dof-lock[^>]*><svg/g) || []).length >= 6);
  // 6) 右侧栏统一版式：铰点号独立于两行之外（纵向居中占满整块），坐标行与自由度行同处 hinge-body 左对齐
  check('铰点卡片：hinge-tag 为块内直接子级，后接 hinge-body 两行', /<div class="hinge-block"><span class="hinge-tag"[^>]*>[^<]*(?:<sup class="hinge-mem">[^<]*<\/sup>)?<\/span><div class="hinge-body"><div class="hinge-line axis-line">/.test(dofHtml)
    && /<\/div><div class="hinge-line dof-line">/.test(dofHtml));
  // 8) 自由度三列成对：X RX / Y RY / Z RZ，列内左(X)/右(RX)对齐坐标列
  const dofBody = (dofHtml.split('<div class="hinge-line dof-line">')[1] || '').split('</div></div></div>')[0];
  const dofOrder = (dofBody.match(/data-ax="([a-z]+)"/g) || []).map((m) => m.slice(9, -1));
  const dofCols = dofBody.split('class="dof-col"').slice(1).map((c) => (c.match(/data-ax="([a-z]+)"/g) || []).map((m) => m.slice(9, -1)).join(''));
  check('自由度顺序改为 X RX / Y RY / Z RZ 三列成对', dofOrder.join(',') === 'x,rx,y,ry,z,rz' && dofCols.join('|') === 'xrx|yry|zrz', dofOrder.join(',') + ' / ' + dofCols.join('|'));
  const axisCols = (dofHtml.split('<div class="hinge-line axis-line">')[1] || '').split('</div>')[0].split('class="axis-col"').length - 1;
  check('坐标行与自由度行均为 3 列（axis-col / dof-col）', axisCols >= 3 && (dofBody.match(/class="dof-col"/g) || []).length >= 3);
  // 共铰乘数改为上标 sup（对齐用定宽靠左铰点号，且上标不撑开列宽）
  const oldShared = cB.hinges[0].jointId;
  cB.hinges[0].jointId = cA.hinges[0].jointId;
  App.ui.refreshPanels();
  const shareHtml = els['tabContent'].innerHTML;
  check('共铰乘数为上标 sup.hinge-mem（×2）', /<sup class="hinge-mem">×2<\/sup><\/span>/.test(shareHtml));
  cB.hinges[0].jointId = oldShared;
  check('右侧栏各栏目统一使用 panel-card 卡片（质量与质心 / 超静定参数）', dofHtml.includes('质量与质心') && dofHtml.includes('超静定参数')
    && (dofHtml.match(/<div class="panel-card/g) || []).length >= 2);
  // 固定锚点：与铰点卡片同构（锚点号居中 + 坐标行 + 约束行）
  const anc = App.model.makeJoint(gw, 1, 2, 3);
  anc.fixedX = true;
  App.ui.refreshPanels();
  const ancHtml = els['tabContent'].innerHTML;
  check('固定锚点卡片：anchor-card + anchor-tag + fixed-line 与铰点卡片同构', /<div class="panel-card anchor-card"><div class="hinge-line anchor-line"><span class="hinge-tag anchor-tag">/.test(ancHtml)
    && ancHtml.includes('class="hinge-line fixed-line"') && ancHtml.includes('data-act="delAnchor"'));
  gw.joints.splice(gw.joints.indexOf(anc), 1);
  // 切换：x 锁→解，再点 y 解→锁
  check('点击锁按钮切换自由度（锁定→解锁）', App.panels.toggleHingeDof(gw, cA.id, 0, 'x') === true && cA.hinges[0].dof.x === true);
  check('点击锁按钮切换自由度（自由→锁定）', App.panels.toggleHingeDof(gw, cA.id, 0, 'y') === false && cA.hinges[0].dof.y === false);

  // 恢复
  App.state.activeId = prevActive;
  App.state.clearSelection();
  App.ui.refreshPanels();
}
App.workbench.setRightTab('result');
App.panels.refreshPanels();
check('结果面板含状态', els['rightContent'].innerHTML.includes('判别结果'));

console.log('\n本轮：撤销/重做绘制图标与窄栏自由度间距');
{
  const htmlU = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const cssU = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  check('撤销/重做为全中文文字按钮（不再用 ↶/↷ 原生符号）', !htmlU.includes('↶') && !htmlU.includes('↷')
    && /id="btnUndo"[^>]*>撤销<\/button>/.test(htmlU) && /id="btnRedo"[^>]*>重做<\/button>/.test(htmlU));
  check('图标按钮 .icon-btn 为 32px 方形居中、SVG 块级显示', /\.icon-btn\{width:32px;padding:0;flex:none;justify-content:center\}/.test(cssU)
    && /\.icon-btn svg\{display:block/.test(cssU));
  check('旋转自由度再左移：.dof-col gap 缩至 4px（配合最窄宽 290px 不再与下一列重叠）', /\.dof-col\{[^}]*gap:4px/.test(cssU));
  const prevW = App.state.settings.rightWidth;
  const wMin = App.app.applyRightWidth(100), wMax = App.app.applyRightWidth(9999), wDef = App.app.applyRightWidth(360);
  check('右侧栏最窄宽度限值提高到 290px（260→290），最大 860 不变', wMin === 290 && wMax === 860 && wDef === 360 && App.state.settings.rightWidth === 360,
    [wMin, wMax, wDef].join('/'));
  App.app.applyRightWidth(prevW == null ? 360 : prevW);
}

console.log('\n本轮：共铰点自由度一致性（面板锁按钮 = 画布虚线/箭头 = 求解约束）');
{
  const prevActive = App.state.activeId;
  const jw = App.model.makeWorkspace('共铰自由度', 'kg_m_s_N');
  jw.camera = { yaw: 0, pitch: 0, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: 90 };
  App.state.workspaces.push(jw); App.state.activeId = jw.id;
  const ca = App.model.makeComponent(jw, 'n2', { x: 0, y: 0, z: 0 });
  const cb = App.model.makeComponent(jw, 'n2', { x: 6, y: 0, z: 0 });
  const ja = ca.hinges[1].jointId, jb = cb.hinges[0].jointId;
  cb.hinges[0].dof.x = false; cb.hinges[0].dof.rz = false; // 仅 B 构件锁定 X / RZ
  const jbObj = App.model.jointById(jw, jb), jaObj = App.model.jointById(jw, ja);
  jbObj.x = jaObj.x; jbObj.y = jaObj.y; jbObj.z = jaObj.z;
  App.model.mergeJoints(jw, jb, ja);
  check('合并共铰后按「任一成员锁定即锁定」统一各成员自由度', ca.hinges[1].dof.x === false && ca.hinges[1].dof.rz === false
    && cb.hinges[0].dof.x === false && cb.hinges[0].dof.rz === false && ca.hinges[1].dof.y === true);
  const st0 = App.model.jointDof(jw, ja);
  check('jointDof 聚合：X/RZ 约束，Y/Z/RX/RY 自由', st0.x === false && st0.rz === false && st0.y === true && st0.z === true && st0.rx === true && st0.ry === true);
  App.state.tab = 'component';
  App.state.selection = { componentId: ca.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
  App.ui.refreshPanels();
  const htmlA = els['tabContent'].innerHTML;
  App.state.selection = { componentId: cb.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
  App.ui.refreshPanels();
  const htmlB = els['tabContent'].innerHTML;
  check('共铰点：A/B 两构件面板都显示 X、RZ 为锁定（与画布虚线一致）', /class="chip-lock dof-lock locked" data-act="dof" data-i="1" data-ax="x"/.test(htmlA)
    && /class="chip-lock dof-lock locked" data-act="dof" data-i="1" data-ax="rz"/.test(htmlA)
    && /class="chip-lock dof-lock locked" data-act="dof" data-i="0" data-ax="x"/.test(htmlB)
    && /class="chip-lock dof-lock locked" data-act="dof" data-i="0" data-ax="rz"/.test(htmlB));
  // 画布：平动锁定但旋转自由 → 该轴应为细虚线引导（而非实线箭头）
  const camJ = App.canvas.cameraFor(jw, 1000, 700);
  const icons0 = App.render3d.dofIcons({ x: jaObj.x, y: jaObj.y, z: jaObj.z || 0, r: 1 }, camJ, jaObj, App.model.membersOfJoint(jw, ja), 1, false);
  check('画布：共铰点 X 平动受限时画虚线引导（与面板 X 锁定一致）', /stroke="#dc2626"[^>]*stroke-dasharray="3 4"/.test(icons0)
    && !/stroke="#059669"[^>]*stroke-dasharray="3 4"/.test(icons0));
  // 从 B 构件解锁 X → 全部成员同步解锁，画布改为实线箭头
  check('共铰点解锁（B 面板点击）同步到全部成员', App.panels.toggleHingeDof(jw, cb.id, 0, 'x') === true
    && ca.hinges[1].dof.x === true && cb.hinges[0].dof.x === true && App.model.jointDof(jw, ja).x === true && App.model.jointDof(jw, ja).rz === false);
  const icons1 = App.render3d.dofIcons({ x: jaObj.x, y: jaObj.y, z: jaObj.z || 0, r: 1 }, camJ, jaObj, App.model.membersOfJoint(jw, ja), 1, false);
  check('解锁后画布 X 不再虚线（无悬空轴虚线），RZ 仍锁定', !/stroke="#dc2626"[^>]*stroke-dasharray="3 4"/.test(icons1));
  // 锁定 Z（RZ 解锁为自由）→ 画布 Z 出现虚线引导，面板两构件同步显示锁定
  App.model.setJointDof(jw, ja, 'z', false);
  App.model.setJointDof(jw, ja, 'rz', true);
  const icons2 = App.render3d.dofIcons({ x: jaObj.x, y: jaObj.y, z: jaObj.z || 0, r: 1 }, camJ, jaObj, App.model.membersOfJoint(jw, ja), 1, false);
  check('setJointDof 锁定 Z（RZ 自由）：画布 Z 变虚线、两成员同步', /stroke="#2563eb"[^>]*stroke-dasharray="3 4"/.test(icons2)
    && ca.hinges[1].dof.z === false && cb.hinges[0].dof.z === false && App.model.jointDof(jw, ja).rz === true);
  App.ui.refreshPanels();
  const htmlLockedZ = els['tabContent'].innerHTML;
  check('锁定 Z 后面板（当前 B 构件）显示 Z 锁、RZ 解锁', /class="chip-lock dof-lock locked" data-act="dof" data-i="0" data-ax="z"/.test(htmlLockedZ)
    && /class="chip-lock dof-lock" data-act="dof" data-i="0" data-ax="rz"/.test(htmlLockedZ));
  // 铰点自身固定位（旧数据/固定锚标志）同样视为约束，点击解锁可清除
  jaObj.fixedX = true;
  App.ui.refreshPanels();
  check('铰点 fixedX 固定位也显示为锁定', App.model.jointDof(jw, ja).x === false
    && /class="chip-lock dof-lock locked" data-act="dof" data-i="0" data-ax="x"/.test(els['tabContent'].innerHTML));
  check('点击解锁清除 fixedX 并同步全部成员', App.panels.toggleHingeDof(jw, cb.id, 0, 'x') === true && jaObj.fixedX === false
    && ca.hinges[1].dof.x === true && cb.hinges[0].dof.x === true);
  App.state.workspaces.splice(App.state.workspaces.indexOf(jw), 1);
  App.state.activeId = prevActive;
  App.state.clearSelection();
  App.state.tab = 'result';
  App.ui.refreshPanels();
}

console.log('\n本轮：方向标叠加 / 主视图与截图按钮 / 截图快照');
{
  const htmlC = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const cssC = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const order = ['data-act="fit"', 'data-act="home"', 'id="btnShotCopy"'].map((s) => htmlC.indexOf(s));
  const appSrcC = fs.readFileSync(path.join(root, 'js/ui/app.js'), 'utf8');
  check('视图/截图按钮顺序：适合 → 主视 → 截图（图形窗口底栏唯一入口）',
    order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]) && !htmlC.includes('id="btnShot"')
    && htmlC.indexOf('id="btnShotCopy"') > htmlC.indexOf('id="canvas"'));
  const wbSrcC = fs.readFileSync(path.join(root, 'js/ui/workbench.js'), 'utf8');
  check('截图按钮直接调用 takeScreenshot(copy)，不再弹选择框', wbSrcC.includes("case 'shot': if (app.takeScreenshot) app.takeScreenshot('copy')")
    && !appSrcC.includes('请选择处理方式'));
  check('质量与质心 X/Y/Z 字符随主题用普通正文色（var(--text)，不再用蓝色 accent）', /\.mq-row \.ax\{color:var\(--text\);font-weight:400;font-size:10\.5px/.test(cssC)
    && /--text:#1f2328|--text:/.test(cssC) && /--text:#e6edf3/.test(cssC));
  check('方向标悬停样式（cursor:pointer + 轴加粗）', /#canvas \[data-gaxis\]\{cursor:pointer\}/.test(cssC) && /#canvas \[data-gaxis\]:hover \.triad-axis\{stroke-width:2\}/.test(cssC));
  const wsNow = App.state.current();
  const prevCam = Object.assign({}, wsNow.camera);
  const pose = App.canvas.viewAlongAxis('y', -1);
  check('viewAlongAxis 沿 -Y 法向设置视角（yaw=-90,pitch=0）', !!pose && pose.yaw === -90 && pose.pitch === 0 && wsNow.camera.yaw === -90 && wsNow.camera.pitch === 0);
  App.canvas.viewAlongAxis('z', 1);
  check('viewAlongAxis 沿 +Z 法向设置视角（pitch=90，左键正向约定）', wsNow.camera.yaw === 0 && wsNow.camera.pitch === 90);
  wsNow.camera = Object.assign({}, wsNow.camera, prevCam); App.canvas.render();
  const snap = App.canvas.snapshotSvg();
  check('snapshotSvg 生成独立 SVG（xmlns/viewBox/背景/方向标/阴影滤镜）', !!snap && snap.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')
    && snap.svg.includes('viewBox="0 0 ' + snap.width + ' ' + snap.height + '"') && snap.svg.includes('data-bg="1"')
    && snap.svg.includes('data-triad="1"') && snap.svg.includes('id="triadShadow"'));
  check('截图文件名为 JPEG 时间戳', App.canvas.shotFilename(new Date(2026, 11, 19, 0, 34, 5)) === '空间静力求解器-20261219-003405.jpg', App.canvas.shotFilename(new Date(2026, 11, 19, 0, 34, 5)));
  check('截图接口齐全（captureImage/copyImage/saveImage/takeScreenshot）', typeof App.canvas.captureImage === 'function' && typeof App.canvas.copyImage === 'function'
    && typeof App.canvas.saveImage === 'function' && typeof App.app.takeScreenshot === 'function');
  const pShot = App.canvas.captureImage();
  check('captureImage 返回 Promise（无浏览器画布时 reject 而不抛异常）', !!pShot && typeof pShot.then === 'function');
  if (pShot && pShot.catch) pShot.catch(() => {});
}

console.log('\n本轮：缩放按物理长度归一化（最小 1% 覆盖 50m×50m 及以上；最大时最短边刚好容纳 10mm×10mm）');
{
  const V = App.vec3, M = App.model, S = App.state;
  const savedWs = S.workspaces, savedActive = S.activeId;
  const mWs = M.makeWorkspace('米制缩放', 'kg_m_s_N');
  const mmWs = M.makeWorkspace('毫米制缩放', 'mm_t_s_kN');
  check('缩放基准：100% = 90 px/m（m 制 90 px/单位，mm 制 0.09 px/mm）',
    V.zoomBase(mWs) === 90 && Math.abs(V.zoomBase(mmWs) - 0.09) < 1e-12
    && mWs.camera.scale === 90 && Math.abs(mmWs.camera.scale - 0.09) < 1e-12 && mWs.camera.zoomScheme === 2 && mmWs.camera.zoomScheme === 2,
    'm=' + mWs.camera.scale + ' mm=' + mmWs.camera.scale);
  const Lm = V.zoomLimits(mWs), Lmm = V.zoomLimits(mmWs);
  const maxM = 90 * (700 / 0.9), maxMM = 0.09 * (700 / 0.9);
  check('缩放上下限：最小 1% 不变（0.9 px/m）；最大按视口最短边 700px 算出 m 制 70000 px/m、mm 制 70 px/mm',
    Math.abs(Lm.min - 0.9) < 1e-12 && Math.abs(Lm.max - maxM) < 1e-6 && Math.abs(Lm.minZoom - 0.01) < 1e-15
    && Math.abs(Lmm.min - 0.0009) < 1e-12 && Math.abs(Lmm.max - maxMM) < 1e-8 && Math.abs(V.MAX_ZOOM - 700 / 0.9) < 1e-12,
    'm=[' + Lm.min + ',' + Lm.max + '] mm=[' + Lmm.min + ',' + Lmm.max + ']');
  const L500m = V.zoomLimits(mWs, 500), L500mm = V.zoomLimits(mmWs, 500);
  check('最大缩放随几何区域最短边变化：短边 500px 时 m 制 50000 px/m、mm 制 50 px/mm（最短边恰容 10mm）',
    Math.abs(L500m.max - 50000) < 1e-6 && Math.abs(L500mm.max - 50) < 1e-9
    && Math.abs(500 / L500m.max - 0.01) < 1e-12 && Math.abs(500 / L500mm.max - 10) < 1e-9);
  S.workspaces.push(mWs, mmWs); S.activeId = mWs.id; App.ui.refresh();

  // 缩小到下限：1%，状态栏显示「缩放 1%」
  App.canvas.zoom(0.0001);
  App.canvas.updateBar();
  check('缩小到下限停在 1%（原 2.2% 下限已放开）：scale=0.9 px/m，状态栏「缩放 1%」',
    Math.abs(mWs.camera.scale - 0.9) < 1e-12 && els['canvasScale'].textContent === '缩放 1%', els['canvasScale'].textContent);
  const spanW = 1000 / mWs.camera.scale, spanH = 700 / mWs.camera.scale;
  check('最小 1% 时 1000×700 画布显示范围约 1111m×778m，远超 50m×50m（≥ 45px 视口即满足）',
    spanW >= 50 && spanH >= 50 && Math.abs(spanW - 1000 / 0.9) < 1e-6 && Math.abs(spanH - 700 / 0.9) < 1e-6 && 320 / 0.9 >= 50 && 240 / 0.9 >= 50,
    spanW.toFixed(1) + 'm × ' + spanH.toFixed(1) + 'm');
  App.canvas.zoom(1e9); App.canvas.updateBar();
  check('放大到上限：700px 最短边刚好容纳 10mm（scale=70000 px/m，状态栏 77778%）',
    Math.abs(mWs.camera.scale - 70000) < 1e-6 && els['canvasScale'].textContent === '缩放 77778%'
    && Math.abs(700 / mWs.camera.scale - 0.01) < 1e-12, els['canvasScale'].textContent);
  const mMaxSpan = { w: 1000 / mWs.camera.scale, h: 700 / mWs.camera.scale };
  check('放大到最大时：最短边（高）显示 10mm，长边显示 14.29mm（等比不裁切）',
    Math.abs(mMaxSpan.h - 0.01) < 1e-12 && mMaxSpan.w > 0.01 && Math.abs(mMaxSpan.w / mMaxSpan.h - 1000 / 700) < 1e-9,
    (mMaxSpan.w * 1000).toFixed(2) + 'mm × ' + (mMaxSpan.h * 1000).toFixed(2) + 'mm');
  mWs.camera.scale = 90; App.canvas.updateBar();
  check('100% 回显（scale=90 px/m）', els['canvasScale'].textContent === '缩放 100%', els['canvasScale'].textContent);

  // mm 制：轮缩放到下限 → 0.0009 px/mm（物理上同为 0.9 px/m = 1%）
  S.activeId = mmWs.id; App.ui.refresh();
  App.canvas.wheelZoom(mmWs.camera, 1e9, mmWs);
  App.canvas.updateBar();
  check('mm 制滚轮缩小到下限停在同一物理比例（0.0009 px/mm = 0.9 px/m = 1%）', Math.abs(mmWs.camera.scale - 0.0009) < 1e-15 && els['canvasScale'].textContent === '缩放 1%',
    mmWs.camera.scale + ' / ' + els['canvasScale'].textContent);
  // 未传 ws 的轮缩放调用：cam 若是当前工作区相机则自动按该区单位制取基准
  App.canvas.wheelZoom(mmWs.camera, 0);
  check('wheelZoom 未显式传工作区时仍按当前相机所属单位制钳制', Math.abs(mmWs.camera.scale - 0.0009) < 1e-15, String(mmWs.camera.scale));

  // mm 制 50m×50m 模型（50000mm）：适合视图必须完整可见（旧实现把 scale 钳到 ≥2px/mm → 放大 200 倍出界）
  const bigMm = M.makeWorkspace('50m 框架（mm）', 'mm_t_s_kN');
  [[-25000, -25000], [25000, -25000], [25000, 25000], [-25000, 25000], [0, 0]].forEach(([x, y]) => M.makeJoint(bigMm, x, y, 0));
  App.canvas.fitView(bigMm, 1000, 700);
  let camB = App.canvas.cameraFor(bigMm, 1000, 700);
  let inside = bigMm.joints.every((j) => { const p = V.project(V.v(j.x, j.y, j.z || 0), camB); return p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 700; });
  check('mm 制 50m×50m 模型「适合视图」整框落入视口（scale 约 0.01 px/mm，不再被旧下限 2px/mm 放大出界）',
    inside && bigMm.camera.scale < 0.05 && bigMm.camera.scale >= V.zoomLimits(bigMm).min,
    'scale=' + bigMm.camera.scale.toFixed(5) + 'px/mm inside=' + inside);
  // m 制 50m×50m 模型：适合视图完整可见且比例与 mm 制物理一致
  const bigM = M.makeWorkspace('50m 框架（m）', 'kg_m_s_N');
  [[-25, -25], [25, -25], [25, 25], [-25, 25], [0, 0]].forEach(([x, y]) => M.makeJoint(bigM, x, y, 0));
  App.canvas.fitView(bigM, 1000, 700);
  camB = App.canvas.cameraFor(bigM, 1000, 700);
  inside = bigM.joints.every((j) => { const p = V.project(V.v(j.x, j.y, j.z || 0), camB); return p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 700; });
  check('m 制 50m×50m 模型「适合视图」整框落入视口，物理比例与 mm 制一致（scale 相差 1000 倍）',
    inside && bigM.camera.scale >= 0.9 && bigM.camera.scale <= 70000
    && Math.abs(bigM.camera.scale / 1000 - bigMm.camera.scale) < 1e-9,
    'm=' + bigM.camera.scale.toFixed(4) + 'px/m mm=' + bigMm.camera.scale.toFixed(6) + 'px/mm');
  // 1% 时 50m×50m 模型仍完整可见（约 45~70px 宽）
  bigM.camera.scale = 0.9; bigM.camera.target = { x: 0, y: 0, z: 0 };
  camB = App.canvas.cameraFor(bigM, 1000, 700);
  inside = bigM.joints.every((j) => { const p = V.project(V.v(j.x, j.y, j.z || 0), camB); return p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 700; });
  const pxs = bigM.joints.map((j) => V.project(V.v(j.x, j.y, j.z || 0), camB).x);
  const spanPx = Math.max.apply(null, pxs) - Math.min.apply(null, pxs);
  check('缩放 1% 时 50m×50m 模型宽约 70px，仍在视口内（不因过小而丢失）', inside && spanPx > 40 && spanPx < 100, 'spanPx=' + spanPx.toFixed(1));
  // 适合视图与主视图同样受 1%~最大（视口最短边 10mm）钳制
  const giant = M.makeWorkspace('超 50m 模型', 'kg_m_s_N');
  M.makeJoint(giant, -5000, -5000, 0); M.makeJoint(giant, 5000, 5000, 0);
  App.canvas.fitView(giant, 1000, 700);
  check('超大模型适合视图时缩放被钳到 1% 下限（不出现 <1% 的比例）', Math.abs(giant.camera.scale - 0.9) < 1e-12, String(giant.camera.scale));
  App.canvas.resetView(giant, 1000, 700);
  check('主视图默认相机同样按 1%~最大（视口最短边 10mm）钳制', Math.abs(giant.camera.scale - 0.9) < 1e-12 || (giant.camera.scale >= 0.9 && giant.camera.scale <= 70000), String(giant.camera.scale));

  // 旧数据迁移：旧相机无 zoomScheme 标记，按单位绝对像素保存（mm 制 90 = 旧 100%）→ 乘长度换算系数
  const mkOld = (id, unit, sc) => ({ id, name: id, unitSystemId: unit, dimension: 3, joints: [], components: [], componentGroups: [], cylinders: [], loads: [],
    gravity: { gMeters: 9.80665, enabled: true, dirMode: 'components', dir: { x: 0, y: 0, z: -1 }, angles: { x: 90, y: 90, z: 180 } },
    camera: { yaw: 55, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: sc } });
  S.restore({ workspaces: [mkOld('旧毫米区', 'mm_t_s_kN', 90), mkOld('旧米制区', 'kg_m_s_N', 300), mkOld('旧米制下限', 'kg_m_s_N', 50)], activeId: '旧毫米区' });
  const mig = S.workspaces;
  check('旧数据迁移：旧 mm 相机 90px/mm → 0.09px/mm；旧 m 相机 300px/m 不变；旧 m 50px/m 钳到 600 内并标记 zoomScheme=2',
    Math.abs(mig[0].camera.scale - 0.09) < 1e-12 && mig[0].camera.zoomScheme === 2
    && Math.abs(mig[1].camera.scale - 300) < 1e-9 && Math.abs(mig[2].camera.scale - 50) < 1e-9
    && mig.every((w) => w.camera.zoomScheme === 2),
    mig.map((w) => w.camera.scale).join('/'));

  // 恢复测试前状态
  S.workspaces = savedWs; S.activeId = savedActive; S.commit(); App.ui.refresh();
}

console.log('\n冒烟5：全局加速度开关影响求解');
const ws2 = App.model.makeWorkspace('g', 't_m_kN');
ws2.gravity.enabled = true;
const c2 = App.model.makeComponent(ws2, 'n2');
c2.bodyMass = 2; // 有质量才产生惯性载荷
c2.hinges[0].dof = { x: false, y: false, z: false, rx: false, ry: false, rz: false };
const a2 = App.model.makeJoint(ws2, 0, 0, 2);
a2.fixedX = a2.fixedY = a2.fixedZ = true;
const cy2 = App.model.makeCylinder(ws2, c2.hinges[1].jointId, a2.id);
const on = App.solver.analyze(ws2);
ws2.gravity.enabled = false;
const off = App.solver.analyze(ws2);
const normF = (f) => Math.sqrt((f || []).reduce((s, x) => s + x * x, 0));
check('加速度开关改变外力向量', normF(on.forceVector) > normF(off.forceVector) + 1e-9,
  'on=' + normF(on.forceVector).toFixed(4) + ' off=' + normF(off.forceVector).toFixed(4));

console.log('\n冒烟6：持久化往返');
App.state.commit();
const before = App.state.workspaces.length;
App.stateLoad();
check('重载后工作区保留', App.state.workspaces.length === before, 'count=' + App.state.workspaces.length);

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
