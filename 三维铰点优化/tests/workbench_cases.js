/* workbench_cases.js — 全中文一体化工作台回归（Node 直接运行）
 * 运行： node tests/workbench_cases.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');

function el(id) {
  return {
    id, value: '', checked: false, disabled: false, hidden: false,
    textContent: '', innerHTML: '', dataset: {}, children: [], style: {}, files: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] || null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 700 }; },
    closest() { return null; }, parentElement: null,
    appendChild(c) { this.children.push(c); }, removeChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    click() {}, focus() {}, select() {}
  };
}
const els = {};
const document = {
  readyState: 'complete',
  getElementById(id) { return els[id] || (els[id] = el(id)); },
  querySelector(sel) { return els[sel] || (els[sel] = el(sel)); },
  querySelectorAll() { return []; },
  addEventListener() {}, createElement(tag) { return el(tag); },
  documentElement: el('html'), body: el('body')
};
const store = {};
globalThis.window = globalThis;
globalThis.document = document;
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
globalThis.Blob = function () {};
globalThis.URL = { createObjectURL: () => '', revokeObjectURL() {} };
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = (fn) => fn();
globalThis.location = { href: '' };

const files = [
  'js/core/linalg.js', 'js/core/units.js', 'js/core/vec3.js', 'js/core/model.js',
  'js/core/solver.js', 'js/core/constraintCheck.js', 'js/core/optimizer.js', 'js/core/render3d.js', 'js/core/persistence.js',
  'js/core/diagLog.js', 'js/ui/state.js', 'js/ui/dialog.js', 'js/ui/canvas.js', 'js/ui/panels.js',
  'js/ui/workbench.js', 'js/ui/constraintPanel.js', 'js/ui/optimizerPanel.js', 'js/ui/feedback.js', 'js/ui/app.js'
];
for (const f of files) {
  const code = fs.readFileSync(path.join(root, f), 'utf8');
  try { vm.runInThisContext(code, { filename: f }); }
  catch (e) { console.error('加载失败 ' + f + ': ' + e.stack); process.exit(1); }
}
const App = globalThis.App;
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}

console.log('\n界面全中文与并列标签页');
check('标题栏 + 主区 + 消息栏 + 状态栏齐全（无独立命令带）',
  ['mechMain', 'messagesPane', 'statusbar', 'leftTabs', 'rightTabs', 'tabContent', 'optBody'].every((id) => html.includes('id="' + id + '"'))
  && html.includes('class="mech-titlebar"') && !html.includes('class="command-bar"'));
check('左栏并列标签：模型树 / 载荷与约束（建模工具与二力杆/外力/固定端/加速度合并）',
  ['data-ltab="tree"', 'data-ltab="loads"'].every((s) => html.includes(s))
  && !html.includes('data-ltab="library"') && html.includes('id="loadsList"') && html.includes('绘制二力杆')
  && html.includes('>添加外力</button>') && html.includes('>放置固定端</button>')
  && html.indexOf('id="leftTabs"') < html.indexOf('id="outlineTree"')
  && html.indexOf('id="loadsList"') < html.indexOf('id="accelDock"'));
check('属性栏单开一栏：模型树栏右侧、图形窗口左侧（顺序 左栏 → 属性 → 图形 → 右栏）',
  html.indexOf('id="leftPane"') < html.indexOf('id="propPane"')
  && html.indexOf('id="propPane"') < html.indexOf('id="canvas-wrap"')
  && html.indexOf('id="canvas-wrap"') < html.indexOf('id="rightPane"')
  && html.includes('id="tabContent"') && html.includes('id="propTarget"')
  && html.indexOf('id="tabContent"') < html.indexOf('id="canvas-wrap"'));
check('右栏并列标签：求解结果 / 约束检查 / 铰点优化（属性已移出右栏；无开关式优化面板）',
  ['data-rtab="result"', 'data-rtab="check"', 'data-rtab="optimize"'].every((s) => html.includes(s))
  && !html.includes('data-rtab="property"')
  && html.includes('id="rightContent"')
  && !html.includes('data-act="toggle-opt"') && !html.includes('id="optPane"'));
check('添加构件为紧贴「＋」的非模态浮层：无遮罩、非全屏、仅手动输入铰点数 + 自定义模板条目（无数字按钮区/标题）',
  /<div id="tplPicker" class="tpl-pop"[^>]*hidden>/.test(html) && !/<div id="tplPicker"[^>]*class="modal/.test(html)
  && html.includes('id="tplHingeInput"') && html.includes('id="tplHingeAdd"') && !html.includes('tplHingeList')
  && !html.includes('class="pop-roll"') && !html.includes('class="pop-sec-title"')
  && html.includes('id="templateList"') && html.includes('id="tplCustomBtn"') && html.includes('id="tplCustomAbort"')
  && html.indexOf('id="tplPicker"') > html.indexOf('id="outlineTree"'));
check('全局加速度不再是独立 details 面板，而是与载荷列表同款分区（同字号同形式）',
  !html.includes('id="accelDock" open') && !html.includes('<details class="accel-dock"')
  && /class="loads-sec accel-sec" id="accelDock"/.test(html)
  && html.includes('id="accelEnable"') && html.includes('id="accelState"') && html.includes('class="loads-row"') && html.includes('id="gravityInput"'));
const dead = ['quickLaunch', 'ribbonTabs', 'ctxRibbonTab', 'contextGroup', 'messagesAnnotations',
  'mergeMessages', 'popupMessages', 'outlineFilterType', 'gtMode', 'gt-clip', 'pane-tabs', 'btnShotSave',
  'commandBar', 'btnSolve', 'btnCheck', 'btnFit', 'btnHome', 'libraryDrawer', 'graphicsToolbar',
  'geoLegend', 'scaleRuler', 'paneSplitter', 'detailsTarget'];
check('照抄 ANSYS 与重复的无效控件已删除（' + dead.length + ' 项）', dead.every((id) => !html.includes('id="' + id + '"')));
const leftoverEn = ['Quick Launch', 'Learning and Support', 'Add-ons', 'Graphics Annotations',
  'Single Select', 'Draw Cylinder', 'Zoom to Fit', 'Outline', 'Details of', 'Scale Ruler', 'No Selection', 'No Messages', '[ Empty ]'];
check('界面无残留 ANSYS 英文术语', leftoverEn.every((s) => !html.includes(s)),
  leftoverEn.filter((s) => html.includes(s)).join(', '));
check('单位制与保留小数位只在状态栏出现一次，且带「保留小数位」标签',
  html.indexOf('保留小数位') < html.indexOf('id="decimalSelect"')
  && ['id="unitLength"', 'id="unitMass"', 'id="unitForce"', 'id="decimalSelect"'].every((s) =>
    html.indexOf(s) > html.indexOf('<footer class="statusbar"'))
  && (html.match(/id="unitLength"/g) || []).length === 1);

console.log('\n视觉统一与尺寸协调（Linear 令牌）');
check('使用 awesome-design / Linear 令牌（靛紫强调色 + 发丝边框 + 分层阴影）',
  css.includes('awesome-design / Linear') && css.includes('--accent:#5e6ad2') && css.includes('--accent:#7170ff')
  && css.includes('var(--line)') && css.includes('--shadow-sm') && css.includes('--shadow-lg'));
check('分区尺寸变量（左栏 / 属性栏 / 右栏）与统一行高令牌',
  /--left-w:240px/.test(css) && /--prop-w:256px/.test(css) && /--right-w:340px/.test(css)
  && /--lh-xs:14px/.test(css) && /--lh-sm:16px/.test(css) && /--lh-md:18px/.test(css)
  && /\.mech-titlebar\{height:30px/.test(css)
  && /\.pane-tabs\{[^}]*height:26px/.test(css)
  && /\.messages-pane\{height:84px/.test(css)
  && /\.statusbar\{height:24px/.test(css)
  && /grid-template-columns:var\(--left-w[^}]*var\(--prop-w[^}]*var\(--right-w/.test(css));
check('四栏含 3 组分隔条，属性栏宽度可由属性→设置持久化', /--prop-w/.test(css)
  && html.includes('id="propSplitter"') && typeof App.app.applyPropWidth === 'function'
  && App.app.applyPropWidth(10) === 200 && App.app.applyPropWidth(9999) === 480 && App.app.applyPropWidth(264) === 264);
check('同字号文字行高统一且文字框宽度收紧',
  /\.mech-app \.mini[^{]*\{font-size:10\.5px;line-height:var\(--lh-xs\)/.test(css)
  && /\.mech-app \.cmd-btn[^{]*\{font-size:11\.5px;line-height:var\(--lh-sm\)/.test(css)
  && /\.hinge-line input\[type=number\]\{[^}]*max-width:52px/.test(css)
  && /\.st-select\{height:19px/.test(css));
check('昼夜两套主题覆盖工作台背景令牌',
  /:root\{[^}]*--geo-bg:#eef1f6/.test(css) && /html\[data-theme="dark"\]\{[^}]*--geo-bg:#121316/.test(css));
check('原有功能控件 ID 全部保留',
  ['leftTabs', 'rightTabs', 'loadsList', 'treeMenu', 'tplPicker', 'pickerClose', 'unitLength', 'unitMass', 'unitForce', 'decimalSelect',
    'btnUndo', 'btnRedo', 'btnImport', 'btnExport', 'btnTheme', 'templateList', 'libHint',
    'tplHingeInput', 'tplHingeAdd', 'tplCustomBtn', 'tplCustomAbort', 'accelState',
    'propPane', 'propTarget', 'propSplitter', 'rightContent',
    'globalOriginInfo', 'accelEnable', 'gravityInput', 'dirComponents', 'dirAngles', 'canvas-wrap', 'canvas',
    'canvasScale', 'canvasStatus', 'btnZoomIn', 'btnZoomOut', 'btnShotCopy',
    'tabContent', 'optBody', 'ctxMenu', 'tplMenu', 'toast', 'dlgModal', 'fileInput'].every((id) => html.includes('id="' + id + '"')));

console.log('\n模型树、消息与状态联动');
{
  const M = App.model, S = App.state;
  const ws = M.makeWorkspace('力学测试', 'kg_m_s_N');
  const c = M.makeComponent(ws, 'n2');
  S.workspaces = [ws]; S.activeId = ws.id; S.clearSelection();
  const A = App.workbench;
  const tree = A.buildTree();
  check('模型树顶层为工作区 / 构件 / 求解结果，铰点作为构件可收纳下级',
    tree.key === 'root' && tree.children.map((n) => n.key).join(',') === 'workspaces,components,result'
    && tree.children[1].children[0].kind === 'component' && tree.children[1].children[0].children.every((h) => h.kind === 'hinge'));
  check('构件数量与构件所含铰点数量与模型一致',
    tree.children[1].count === ws.components.length && tree.children[1].children[0].children.length === ws.components[0].hinges.length);
  check('Details 标题与状态栏选区信息无选中时回退中文', A.detailsTargetName() === '工作区' && A.selectionInfo() === '未选中');
  S.selection = { componentId: c.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
  check('选中构件后 Details 显示构件名、状态栏显示构件与铰点数',
    A.detailsTargetName() === c.name && A.selectionInfo().includes(c.name) && A.selectionInfo().includes(c.hinges.length + ' 铰点'));
  const jId = c.hinges[0].jointId;
  S.selection = { componentId: null, jointId: jId, cylinderId: null, loadId: null, groupId: null };
  check('选中铰点后 Details 显示带圈铰点号、状态栏显示坐标',
    /铰点 [①-⑳]/.test(A.detailsTargetName()) && /铰点 \(/.test(A.selectionInfo()));
  S.clearSelection();
  check('求解状态中文映射', A.statusLabel('determinate') === '静定' && A.statusLabel('mechanism') === '机构'
    && A.statusLabel('underdetermined') === '约束不足');
  const r1 = A.niceRuler(90, 'm'), r2 = A.niceRuler(0.09, 'mm');
  check('比例尺按当前单位生成整刻度', r1 && r2 && r1.html.includes('1 (m)') && r2.html.includes('1000 (mm)') && A.niceRuler(0, 'm') === null);
  ['showErrors', 'showWarnings', 'showInfo'].forEach((id) => { document.getElementById(id).checked = true; });
  A.ui.messages = [];
  A.log('提示', '测试信息', '模型'); A.log('警告', '测试警告', '求解'); A.log('错误', '测试错误', '几何');
  check('消息栏三级记录并在状态栏显示中文摘要',
    Number(els['errCount'].textContent) === 1 && Number(els['warnCount'].textContent) === 1
    && els['stMsgSummary'].textContent.includes('1 错误，1 警告') && els['messagesBody'].innerHTML.includes('测试错误'));
  A.ui.messages = []; A.renderMessages();
  check('清空消息后状态栏显示「无消息」', els['stMsgSummary'].textContent === '无消息');
}

console.log('\n铰点优化工作台结构');
{
  const OP = App.optimizerPanel;
  OP.render(true);
  const body = els['optBody'].innerHTML;
  check('工作台呈现「选铰点 → 设约束 → 运行应用」流程与优化结果区',
    body.includes('选铰点') && body.includes('设约束') && body.includes('运行应用') &&
    body.includes('① 设计铰点') && body.includes('② 约束条件') && body.includes('③ 运行优化') && body.includes('开始优化'));
  check('约束覆盖二力杆长度、构件边长、RY/RZ 转动锁与求解稳定性',
    body.includes('杆长范围') && body.includes('保持构件边长') && body.includes('锁定所有构件 RY / RZ 转动') && body.includes('自动拒绝机构'));
}

console.log('\n模型树交互：工作区 / 构件 / 铰点子项 / 组件 / 载荷与约束');
{
  const M = App.model, S = App.state, A = App.workbench;
  const ws = M.makeWorkspace('树测试', 'kg_m_s_N');
  ws.gravity.enabled = false;
  const c1 = M.makeComponent(ws, 'n2');
  const c2 = M.makeComponent(ws, 'n3');
  M.makeLoad(ws, c1.id, { jointId: c1.hinges[1].jointId, fz: -10 });
  S.workspaces = [ws]; S.activeId = ws.id; S.clearSelection();
  A.ui.expanded = new Set(['root', 'workspaces', 'components']);
  A.refresh();
  const treeHtml = els['outlineTree'].innerHTML;
  check('工作区行含 + / 复制 / 删除按钮，点击行可切换工作区',
    /data-tact="ws-add"/.test(treeHtml) && /data-tact="copy" data-kind="workspace"/.test(treeHtml)
    && /data-tact="delete" data-kind="workspace"/.test(treeHtml) && treeHtml.includes('data-key="ws:' + ws.id + '"'));
  check('构件行含三角展开键与复制 / 删除按钮，铰点默认收纳在构件下',
    /data-toggle="comp:/.test(treeHtml) && /data-tact="copy" data-kind="component"/.test(treeHtml)
    && /data-tact="delete" data-kind="component"/.test(treeHtml)
    && !treeHtml.includes('kind-hinge') && !treeHtml.includes('kind-joint'));
  A.ui.expanded.add('comp:' + c1.id);
  A.refresh();
  const expandedHtml = els['outlineTree'].innerHTML;
  check('展开构件后显示其铰点子项（含编号与坐标）',
    (expandedHtml.match(/class="tree-row[^"]*kind-hinge/g) || []).length >= c1.hinges.length && /铰点 [①-⑳] \(/.test(expandedHtml));
  const compCountBefore = ws.components.length, jointCountBefore = ws.joints.length, loadCountBefore = ws.loads.length;
  A.treeAction('copy', 'component', c1.id);
  const copied = ws.components[ws.components.length - 1];
  check('复制构件：新构件独立铰点、偏移显示，连带复制外力并命名「副本」',
    ws.components.length === compCountBefore + 1 && copied.name.includes('副本')
    && ws.joints.length === jointCountBefore + c1.hinges.length && ws.loads.length === loadCountBefore + 1
    && copied.hinges.every((h) => !c1.hinges.some((h0) => h0.jointId === h.jointId)));
  A.ui.multiComponents = new Set([c1.id, c2.id]);
  A.groupSelected(ws);
  check('多选构件可组合为组件，树中以组件节点呈现',
    ws.componentGroups.length === 1 && A.buildTree().children[1].children.some((n) => n.kind === 'group-item' && n.children.length === 2));
  const g = ws.componentGroups[0];
  A.treeAction('copy', 'group-item', g.id);
  check('组件可整体复制（成员与共铰关系一并复制）',
    ws.componentGroups.length === 2 && ws.componentGroups[1].componentIds.length === 2
    && ws.componentGroups[1].name.includes('副本'));
  A.ungroupFor(ws, 'group-item', ws.componentGroups[1].id);
  check('组件可解除组合', ws.componentGroups.length === 1);
  M.makeJoint(ws, 1.5, 2.5, 3.5); // 孤立铰点作为固定端条目
  A.ui.expanded = new Set(['root', 'workspaces', 'components']);
  A.refresh();
  const loadsHtml = document.getElementById('loadsList').innerHTML;
  check('载荷与约束页列出二力杆 / 外力 / 固定端并可点选',
    loadsHtml.includes('二力杆') && loadsHtml.includes('外力') && loadsHtml.includes('固定端')
    && /data-pick-kind="load"[^>]*data-id="[^"]+"/.test(loadsHtml) && /data-pick-kind="joint"/.test(loadsHtml));
  check('载荷与约束标签包含二力杆 / 外力 / 固定端工具与全局加速度',
    document.getElementById('loadsView') && App.workbench.ui.leftTab === 'tree'
    && html.includes('data-ltab="loads"') && html.includes('>绘制二力杆</button>') && html.includes('>放置固定端</button>'));
  // 删除构件（确认弹窗自动确认）
  const realConfirm = App.dialog.confirm;
  App.dialog.confirm = (t, m, cb) => { cb(); };
  const n0 = ws.components.length;
  A.treeAction('delete', 'component', copied.id);
  App.dialog.confirm = realConfirm;
  check('构件行删除按钮可删除构件（含确认弹窗）', ws.components.length === n0 - 1);
  // 全界面术语统一为二力杆
  const allSrc = ['index.html', 'js/core/model.js', 'js/ui/app.js', 'js/ui/panels.js', 'js/ui/workbench.js',
    'js/ui/canvas.js', 'js/core/render3d.js', 'js/ui/constraintPanel.js', 'js/ui/optimizerPanel.js']
    .map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  check('界面称谓统一为「二力杆」，不再出现「油缸」', !allSrc.includes('油缸') && allSrc.includes('二力杆'));
}

console.log('\n本轮：属性栏独立成列 / 添加构件浮层 / 自定义空工作区自动丢弃');
{
  const M = App.model, S = App.state, A = App.workbench;
  // 1) 属性栏独立成列：选中对象只刷新属性栏，不改变右栏分析标签
  const ws = M.makeWorkspace('属性栏测试', 'kg_m_s_N');
  const c = M.makeComponent(ws, 'n2');
  S.workspaces = [ws]; S.activeId = ws.id; S.clearSelection();
  A.setRightTab('result');
  S.selection = { componentId: c.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
  S.tab = 'component'; App.ui.refresh();
  check('属性栏显示选中构件详情（无重复构件列表），右栏仍停留在求解结果', els['tabContent'].innerHTML.includes('data-act="jx"')
    && !els['tabContent'].innerHTML.includes('componentChipList')
    && A.ui.rightTab === 'result' && els['propTarget'].textContent === c.name);
  S.selection = { componentId: null, jointId: c.hinges[0].jointId, cylinderId: null, loadId: null, groupId: null };
  App.ui.refresh();
  check('属性栏标题随选中对象切换为带圈铰点号', /铰点 [①-⑳]/.test(els['propTarget'].textContent), els['propTarget'].textContent);

  // 2) 添加构件浮层：非模态、铰点数滚动按钮 + 输入框 + 自定义区
  A.openPicker();
  check('浮层打开后可见：无自定义模板时不显示占位/标题，自定义按钮可见',
    els['tplPicker'].hidden === false && els['templateList'].innerHTML === ''
    && els['tplCustomBtn'].textContent === '自定义…' && els['tplCustomAbort'].hidden === true);
  check('铰点数输入框默认为空（不预选），由用户输入或点击按钮', els['tplHingeInput'].value === undefined || els['tplHingeInput'].value === '' || els['tplHingeInput'].value === null);
  const compBefore = ws.components.length;
  const made = App.app.addHingeByCount(12);
  check('按铰点数添加构件：12 铰点构件生成 12 个铰点并关闭浮层',
    !!made && made.hinges.length === 12 && ws.components.length === compBefore + 1 && els['tplPicker'].hidden === true);
  check('非法铰点数（<2 或 >64 或非数字）被拒绝，不新增构件',
    App.app.addHingeByCount(1) === null && App.app.addHingeByCount(65) === null && App.app.addHingeByCount('') === null
    && ws.components.length === compBefore + 1 && App.model.hingeTemplate(3).hinges.length === 3);
  const made5 = App.app.addHingeByCount('5');
  check('字符串数字也可解析（手动输入 5）', !!made5 && made5.hinges.length === 5 && made5.templateId === 'n5');

  // 3) 自定义模式：空内容自动放弃、不建模板、删除临时工作区；有内容才生成自定义构件
  const wsN = S.workspaces.length, tplN = Object.keys(S.customTemplates).length;
  App.app.enterCustomMode();
  check('进入自定义模式：新建「构件建设」工作区并标记模式', S.customMode === true && S.workspaces.length === wsN + 1 && S.current().name === '构件建设');
  App.app.finishCustomMode();
  check('空内容点「完成并保存」：自动放弃、不生成模板、删除临时工作区',
    S.customMode === false && S.workspaces.length === wsN && Object.keys(S.customTemplates).length === tplN
    && !S.workspaces.some((w) => w.name === '构件建设'));
  App.app.enterCustomMode();
  App.app.switchWorkspace(ws.id);
  check('空内容切换到其他工作区：自动清理临时工作区且不保留空工作区',
    S.customMode === false && S.workspaces.length === wsN && !S.workspaces.some((w) => w.name === '构件建设')
    && S.activeId === ws.id);
  // 遗留的空「构件建设」工作区在启动清理中被移除
  const stale = M.makeWorkspace('构件建设', 'kg_m_s_N');
  S.workspaces.push(stale); S.activeId = stale.id;
  App.app.cleanupStaleCustomWorkspaces();
  check('启动清理移除遗留的空「构件建设」工作区', !S.workspaces.some((w) => w.id === stale.id) && S.activeId !== stale.id);
  // 有内容时保存为自定义构件
  App.app.enterCustomMode();
  const build = S.current();
  M.makeComponent(build, 'n2');
  App.app.finishCustomMode();
  const ids = Object.keys(S.customTemplates);
  const lastTpl = S.customTemplates[ids[ids.length - 1]];
  check('有内容时保存为自定义构件并回到原工作区', S.customMode === false && S.activeId === ws.id
    && !!lastTpl && lastTpl.parts.length === 1 && lastTpl.custom === true && /^自定义构件 \d+$/.test(lastTpl.name));
  // 清理测试数据
  delete S.customTemplates[lastTpl.id];
  S.workspaces = S.workspaces.filter((w) => w.id !== ws.id);
  S.activeId = S.workspaces[0] ? S.workspaces[0].id : null;
  S.clearSelection(); App.ui.refresh();
}


console.log('\n本轮：分栏拖动 / 拖拽指示 / 组合为组件 / 保存为模板');
{
  const M = App.model, S = App.state, A = App.workbench;
  // 1) 三栏分界线均可拖动：左栏 / 属性栏 / 右栏宽度上下限与持久化
  check('三组分隔条 DOM 齐全（模型树 | 属性 | 图形 | 右栏）',
    html.includes('id="outlineSplitter"') && html.includes('id="propSplitter"') && html.includes('id="rightSplitter"'));
  const wbSrc = fs.readFileSync(path.join(root, 'js/ui/workbench.js'), 'utf8');
  const appSrcW = fs.readFileSync(path.join(root, 'js/ui/app.js'), 'utf8');
  check('模型树栏与属性栏分隔条均绑定了 mousedown 拖动处理',
    /const outSplit = \$\('outlineSplitter'\)[\s\S]{0,600}outSplit\.addEventListener\('mousedown'/.test(appSrcW)
    && /const propSplit = \$\('propSplitter'\)[\s\S]{0,500}propSplit\.addEventListener\('mousedown'/.test(appSrcW)
    && /const splitter = \$\('rightSplitter'\)[\s\S]{0,300}splitter\.addEventListener\('mousedown'/.test(appSrcW));
  const lMin = App.app.applyLeftWidth(50), lMax = App.app.applyLeftWidth(9999), lDef = App.app.applyLeftWidth(240);
  check('模型树栏宽度钳制在 180–420px（默认 240）并写入设置', lMin === 180 && lMax === 420 && lDef === 240 && S.settings.leftWidth === 240,
    [lMin, lMax, lDef].join('/'));
  S.settings.leftWidth = 300; S.settings.propWidth = 280; S.persist();
  const persisted = JSON.parse(store['spaceFrame.settings.v2'] || '{}');
  check('三栏宽度写入设置持久化（leftWidth / propWidth / rightWidth）',
    persisted.leftWidth === 300 && persisted.propWidth === 280 && typeof persisted.rightWidth === 'number');
  App.app.applyLeftWidth(240); App.app.applyPropWidth(256);

  // 2) 铰点编号淡色细体 + 拖拽指示样式存在
  const cssNow = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  check('属性栏铰点编号字重变细（400）且颜色变浅', /\.prop-pane \.hinge-tag\{font-weight:400;color:#8d96a3\}/.test(cssNow));
  check('拖拽排序有源行半透明与目标行插入线样式，脚本维护 dragging / drop-before / drop-after',
    /\.tree-row\.dragging\{opacity:\.42;cursor:grabbing\}/.test(cssNow) && /\.tree-row\.drop-before::before,\.tree-row\.drop-after::after/.test(cssNow)
    && wbSrc.includes("classList.add('dragging')") && wbSrc.includes("'drop-after' : 'drop-before'"));

  // 3) 组合为组件：右键菜单、勾选浮层与合并逻辑
  check('模型树右键菜单始终提供「组合为组件」与「保存为模板…」，并带勾选浮层',
    html.includes('data-tmact="group"') && html.includes('data-tmact="saveTpl"') && html.includes('id="groupPicker"')
    && !/kind === 'component' && a === 'group'\) b\.hidden = ui\.multiComponents/.test(wbSrc));
  const tw = M.makeWorkspace('分组模板测试', 'kg_m_s_N');
  const ta = M.makeComponent(tw, 'n2', { x: 0, y: 0, z: 0 });
  const tb = M.makeComponent(tw, 'n3', { x: 4, y: 0, z: 0 });
  const tc = M.makeComponent(tw, 'n2', { x: 8, y: 0, z: 0 });
  ta.name = '构件甲'; tb.name = '构件乙'; tc.name = '构件丙';
  S.workspaces = [tw]; S.activeId = tw.id; S.clearSelection(); A.ui.multiComponents = new Set();
  A.openGroupPicker(ta.id);
  check('打开组合浮层：列出全部构件并预选右键构件，非模态',
    els['groupPicker'].hidden === false && els['groupPickerList'].innerHTML.includes('data-group-pick')
    && new RegExp('value="' + ta.id + '" checked').test(els['groupPickerList'].innerHTML)
    && els['groupPickerList'].innerHTML.includes('构件乙') && els['groupPickerList'].innerHTML.includes('构件丙'));
  A.closeGroupPicker();
  check('关闭组合浮层', els['groupPicker'].hidden === true);
  const g1 = A.groupByIds(tw, [ta.id, tb.id]);
  check('groupByIds 将两个构件合并为组件', !!g1 && g1.componentIds.length === 2 && tw.componentGroups.length === 1);
  check('只选一个构件时拒绝组合', A.groupByIds(tw, [tc.id]) === null && tw.componentGroups.length === 1);

  // 4) 构件 / 组件保存为模板，可在浮层中再次添加
  const compCount0 = tw.components.length;
  const tpl1 = App.app.saveComponentsAsTemplate(tw, [tc.id], '测试单构件模板');
  check('将单个构件保存为自定义模板（parts=1，几何来自构件铰点）',
    !!tpl1 && tpl1.custom === true && tpl1.name === '测试单构件模板' && tpl1.parts.length === 1
    && tpl1.parts[0].hinges.length === tc.hinges.length && tpl1.parts[0].name === '构件丙'
    && !!S.customTemplates[tpl1.id]);
  const tpl2 = App.app.saveComponentsAsTemplate(tw, g1.componentIds, '测试组件模板');
  check('将组件（多个构件）保存为组合模板（parts=2，保留子构件名称与颜色）',
    !!tpl2 && tpl2.parts.length === 2 && tpl2.parts.map((p) => p.name).join(',') === '构件甲,构件乙'
    && tpl2.parts.every((p) => !!p.color) && /自定义组件/.test(tpl2.desc));
  App.ui.refresh();
  check('新模板出现在添加构件浮层的自定义列表中', els['templateList'].innerHTML.includes('测试单构件模板')
    && els['templateList'].innerHTML.includes('测试组件模板'));
  const add1 = App.app.addTemplateAt(tw, tpl1.id, { x: 0, y: 6, z: 0 }, 180);
  const add2 = App.app.addTemplateAt(tw, tpl2.id, { x: 0, y: 9, z: 0 }, 180);
  check('从浮层添加自定义模板：单构件模板生成 1 个同构构件，组件模板一次生成 2 个构件',
    !!add1 && add1.hinges.length === tc.hinges.length && tw.components.length === compCount0 + 3
    && !!add2 && add2.hinges.length === ta.hinges.length);
  const dupTpl = App.app.saveComponentsAsTemplate(tw, [tc.id], '测试单构件模板');
  check('同名模板自动编号避免重名', !!dupTpl && dupTpl.name === '测试单构件模板 2');
  // 通过模型树右键菜单动作「保存为模板…」走命名弹窗并保存
  const realPrompt = App.dialog.prompt;
  let promptInfo = null;
  App.dialog.prompt = (title, msg, def, cb) => { promptInfo = { title, msg, def }; cb('菜单保存模板'); };
  A.treeAction('saveTpl', 'component', tc.id);
  check('模型树「保存为模板…」弹出命名输入并按名称保存', !!promptInfo && /保存为模板/.test(promptInfo.title) && /模板/.test(promptInfo.def)
    && Object.keys(S.customTemplates).some((k) => S.customTemplates[k].name === '菜单保存模板'));
  App.dialog.prompt = realPrompt;
  // 清理
  Object.keys(S.customTemplates).forEach((k) => { if (/^(测试|菜单保存模板)/.test(S.customTemplates[k].name)) delete S.customTemplates[k]; });
  S.workspaces = S.workspaces.filter((w) => w.id !== tw.id);
  S.activeId = S.workspaces[0] ? S.workspaces[0].id : null;
  S.clearSelection(); App.ui.refresh();
}


console.log('\n本轮：计数方形靠左 / 选中条随层级 / 浮层模板复制删除 / 空白取消选择');
{
  const M = App.model, S = App.state, A = App.workbench;
  const ws = M.makeWorkspace('显示细节测试', 'kg_m_s_N');
  const c1 = M.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 });
  const c2 = M.makeComponent(ws, 'n2', { x: 3, y: 0, z: 0 });
  c1.name = '甲'; c2.name = '乙';
  const g = M.groupComponents(ws, c1.id, c2.id);
  S.workspaces = [ws]; S.activeId = ws.id; S.clearSelection();
  A.ui.expanded = new Set(['root', 'workspaces', 'components']);
  A.refresh();
  const th = els['outlineTree'].innerHTML;
  check('计数改为紧跟标签的方形外框（边框 + 小圆角）且文字用正文色',
    /<span class="tree-label"[^>]*>工作区<\/span><span class="tree-count">1<\/span>/.test(th)
    && /\.tree-count\{[^}]*border:1px solid var\(--line-strong\);border-radius:2px[^}]*color:var\(--text\)/.test(fs.readFileSync(path.join(root, 'styles.css'), 'utf8')));
  check('树行带层级缩进变量 --ind，选中条按层级右移（不再贴最左）',
    /style="padding-left:4px;--ind:0px"/.test(th) && /style="padding-left:16px;--ind:12px"/.test(th)
    && /\.tree-row\.state-active\{[^}]*background-position:calc\(var\(--ind,0px\) \+ 2px\) 0\}/.test(fs.readFileSync(path.join(root, 'styles.css'), 'utf8')));
  // 未选中时不隐式选中第一个构件（单击空白取消选择后保持“全正常显示”）
  S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: null };
  S.tab = 'component'; App.ui.refreshPanels();
  check('未选中对象时属性栏显示占位提示，不再隐式写回选中第一个构件',
    S.selection.componentId === null && els['tabContent'].innerHTML.includes('未选中对象') && !els['tabContent'].innerHTML.includes('data-act="jx"'));

  // 自定义模板条目自带复制 / 删除图标，点击行为分别复制与删除（不误添加）
  const tpl = App.app.saveComponentsAsTemplate(ws, [c1.id], '图标模板');
  App.ui.refresh();
  const tplHtml = els['templateList'].innerHTML;
  check('浮层自定义模板条目带复制与删除图标（方形按钮 + SVG）',
    /data-tpl-act="copy" data-id="[^"]+" title="复制该模板"><svg/.test(tplHtml)
    && /data-tpl-act="delete" data-id="[^"]+" title="删除该模板"><svg/.test(tplHtml)
    && tplHtml.includes('value="图标模板"'));
  App.app.handleTemplateAction('copy', tpl.id);
  const copied = Object.keys(S.customTemplates).map((k) => S.customTemplates[k]).find((t) => t.name === '图标模板 副本');
  check('复制模板生成独立副本（自动命名「副本」且 geometry 一致）',
    !!copied && copied.id !== tpl.id && copied.parts.length === 1 && copied.parts[0].hinges.length === c1.hinges.length);
  const realConfirm = App.dialog.confirm;
  let delAsked = null;
  App.dialog.confirm = (title, msg, cb) => { delAsked = { title, msg }; cb(); };
  App.app.handleTemplateAction('delete', copied.id);
  App.dialog.confirm = realConfirm;
  check('删除模板走确认弹窗并移除条目', !!delAsked && /删除/.test(delAsked.title) && !S.customTemplates[copied.id]);
  delete S.customTemplates[tpl.id];
  S.workspaces = S.workspaces.filter((w) => w.id !== ws.id);
  S.activeId = S.workspaces[0] ? S.workspaces[0].id : null;
  S.clearSelection(); App.ui.refresh();
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
