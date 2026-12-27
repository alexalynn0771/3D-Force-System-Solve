/* constraint_check_cases.js — 外部约束过 / 欠约束检查回归（Node 直接运行）
 * 运行： node tests/constraint_check_cases.js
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

for (const f of [
  'js/core/linalg.js', 'js/core/units.js', 'js/core/vec3.js', 'js/core/model.js',
  'js/core/solver.js', 'js/core/constraintCheck.js', 'js/core/optimizer.js',
  'js/core/render3d.js', 'js/core/persistence.js',
  'js/core/diagLog.js', 'js/ui/state.js', 'js/ui/dialog.js', 'js/ui/canvas.js', 'js/ui/panels.js',
  'js/ui/workbench.js', 'js/ui/constraintPanel.js', 'js/ui/optimizerPanel.js', 'js/ui/feedback.js', 'js/ui/app.js'
]) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
}
const M = App.model, S = App.solver, CC = App.constraintCheck, ST = App.state;
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}

/* 单刚体：n2 模板（2 铰点），按接地铰点数构造 0/1/2 个全接地端 */
function makeSingleBody(fixCount) {
  const ws = M.makeWorkspace('单刚体', 'kg_m_s_N');
  ws.gravity.enabled = false;
  M.makeComponent(ws, 'n2');
  ws.joints.slice(0, fixCount).forEach((j) => { j.fixedX = j.fixedY = j.fixedZ = true; });
  return ws;
}

/* 三维双油缸静定算例（与 optimizer_cases.js 同构），E=30、约束=30、秩=30 */
function makeDualCylinderWs() {
  const ws = M.makeWorkspace('双缸约束检查', 'kg_m_s_N');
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
  M.makeCylinder(ws, jA1.id, j3.id, { name: '油缸1', tensionLimit: 4000, compressionLimit: 4000 });
  M.makeCylinder(ws, jA2.id, j4.id, { name: '油缸2', tensionLimit: 4000, compressionLimit: 4000 });
  M.makeLoad(ws, c1.id, { jointId: j3.id, fz: -900 });
  M.makeLoad(ws, c2.id, { jointId: j4.id, fy: -500, fz: -2000 });
  return { ws, c1, c2, j1, j2, j3, j4, jA1, jA2 };
}

console.log('\n单刚体基础判据与刚体自由度');
{
  const r0 = CC.check(makeSingleBody(0)).full;
  check('无接地：6 个整体刚体自由度全部自由', r0.level === 'under' && r0.mechanism === 6 && r0.redundancy === 0
    && r0.freeRigid.length === 6 && r0.modes.length === 6 && r0.modes.every((m) => m.rigid),
    r0.verdict + ' mech=' + r0.mechanism + ' freeRigid=' + r0.freeRigid.length);

  const r1 = CC.check(makeSingleBody(1)).full;
  check('单端全接地：剩 3 个绕该铰点的转动自由度，机构模态数与自由度一致',
    r1.level === 'under' && r1.mechanism === 3 && r1.redundancy === 0 && r1.modes.length === 3
    && r1.freeRigid.includes('整体绕 X 转动'),
    r1.verdict + ' mech=' + r1.mechanism + ' modes=' + r1.modes.map((m) => m.text).join(' / '));

  const r2 = CC.check(makeSingleBody(2)).full;
  check('两端全接地同时存在过约束与欠约束（绕两铰连线转动）',
    r2.level === 'mixed' && r2.redundancy === 1 && r2.mechanism === 1 && r2.redundant.length === 1,
    r2.verdict + ' red=' + r2.redundancy + ' mech=' + r2.mechanism);
  check('冗余约束可定位到具体中文条目', /接地|锁转|铰接/.test(r2.redundant[0].label), r2.redundant[0].label);
}

console.log('\n双口径：支承约束 vs 含待求油缸');
const base = makeDualCylinderWs();
{
  const rep = CC.check(base.ws);
  check('双缸模型：支承约束欠约束 2 个自由度，完整约束静定',
    rep.support.level === 'under' && rep.support.mechanism === 2 &&
    rep.full.level === 'determinate' && rep.full.mechanism === 0 && rep.full.redundancy === 0,
    rep.summary);
  check('支承约束下外载与机构模态不相容，完整约束下相容',
    rep.support.loadIncompat > 1e-3 && rep.full.loadIncompat <= 1e-9,
    rep.support.loadIncompat.toExponential(2) + ' → ' + rep.full.loadIncompat.toExponential(2));
  check('机构模态数等于机构自由度', rep.support.modes.length === rep.support.mechanism);
  check('节点诊断识别未接地与受载铰点',
    rep.diagnostics.ungrounded.length >= 3 && rep.diagnostics.loaded.length >= 2,
    '未接地 ' + rep.diagnostics.ungrounded.join('、') + '；受载 ' + rep.diagnostics.loaded.join('、'));
  check('同一模型重复检查结果完全一致（确定性）', (() => {
    const r2 = CC.check(base.ws);
    return r2.support.rank === rep.support.rank && r2.full.rank === rep.full.rank
      && r2.full.verdict === rep.full.verdict && Math.abs(r2.support.loadIncompat - rep.support.loadIncompat) < 1e-12;
  })());
}

console.log('\n过约束定位与近奇异');
{
  const ws = M.cloneWorkspace ? M.cloneWorkspace(base.ws) : JSON.parse(JSON.stringify(base.ws));
  const j3 = ws.joints.find((j) => Math.abs(j.x - 0.9) < 1e-9 && Math.abs(j.y - 1.4) < 1e-9);
  j3.fixedZ = true;
  const rep = CC.check(ws);
  check('额外固定一个油缸端铰点 Z 向 → 完整约束过约束 1 个且定位到具体约束',
    rep.full.level === 'over' && rep.full.redundancy === 1 && rep.full.mechanism === 0
    && rep.full.redundant.length === 1 && /(Z 锁|油缸1 轴向)/.test(rep.full.redundant[0].label),
    rep.full.verdict + ' ' + rep.full.redundant.map((x) => x.label).join('；'));
}
{
  // 三铰点几乎共线（中点偏离 1e-6）的单刚体 + 全接地 → 绕该近似轴转动形成近奇异
  const ws = M.makeWorkspace('近奇异', 'kg_m_s_N');
  ws.gravity.enabled = false;
  const c = M.makeComponent(ws, 'n3');
  const js = c.hinges.map((h) => M.jointById(ws, h.jointId));
  js[0].x = 0; js[0].y = 0; js[0].z = 0;
  js[1].x = 1; js[1].y = 1e-6; js[1].z = 0;
  js[2].x = 2; js[2].y = 0; js[2].z = 0;
  ws.joints.forEach((j) => { j.fixedX = j.fixedY = j.fixedZ = true; });
  const rep = CC.check(ws);
  check('近似共线接地检出近奇异 / 近相关约束',
    rep.full.nearSingular && rep.full.nearCount > 0 && rep.full.minRatio < 1e-6,
    'minRatio=' + rep.full.minRatio.toExponential(2) + ' near=' + rep.full.nearCount + ' ' + rep.full.verdict);
}

console.log('\n全中文工作台集成');
check('右栏并列标签含「约束检查」，页内有「开始约束检查」按钮', html.includes('data-rtab="check"') && App.constraintPanel.panelHtml().includes('data-act="check"'));
check('界面加载约束检查核心与报告模块',
  html.includes('js/core/constraintCheck.js') && html.includes('js/ui/constraintPanel.js'));
{
  ST.workspaces = [base.ws]; ST.activeId = base.ws.id; ST.clearSelection();
  App.workbench.execCmd('check');
  const rep = App.constraintPanel.ui.report;
  check('执行「约束检查」后切换右栏标签并生成双口径报告',
    App.workbench.ui.rightTab === 'check' && rep && rep.support && rep.full);
  const htmlOut = els['rightContent'].innerHTML;
  check('右栏约束检查页以中文展示判别、冗余、机构模态与节点诊断',
    htmlOut.includes('约束检查') && htmlOut.includes('支承约束（不含待求二力杆）') &&
    htmlOut.includes('完整约束（含待求二力杆）') && htmlOut.includes('机构模态') && htmlOut.includes('未接地铰点'));
  check('消息栏写入中文约束检查摘要',
    App.workbench.ui.messages.some((m) => m.text.includes('约束检查') && m.text.includes('支承约束')));
  const resultNode = App.workbench.buildTree().children.find((n) => n.kind === 'result');
  check('模型树结果节点标记「已检查」', !!(resultNode && resultNode.label.includes('已检查')));
  const sig = App.constraintPanel.signatureOf(base.ws);
  const j3 = base.ws.joints.find((j) => Math.abs(j.x - 0.9) < 1e-9 && Math.abs(j.y - 1.4) < 1e-9);
  j3.fixedZ = true;
  App.ui.refresh();
  check('模型约束变更后旧报告自动失效', App.constraintPanel.ui.report === null && App.constraintPanel.signatureOf(base.ws) !== sig);
  App.workbench.execCmd('check');
  check('重新检查检出过约束并在报告中列出冗余条目',
    App.constraintPanel.ui.report.full.level === 'over' &&
    els['rightContent'].innerHTML.includes('冗余约束') && els['rightContent'].innerHTML.includes('油缸1'));
}

console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
