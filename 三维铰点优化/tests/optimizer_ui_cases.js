/* optimizer_ui_cases.js — 铰点优化工作台 UI 流程回归（Node 直接运行）
 * 运行： node tests/optimizer_ui_cases.js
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
    addEventListener(ev, fn) { (this._ev = this._ev || {})[ev] = fn; },
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] || null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 700 }; },
    closest() { return null; }, parentElement: null,
    appendChild(c) { this.children.push(c); }, removeChild() {},
    querySelector() { return el('q'); }, querySelectorAll() { return []; },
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
const origSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn) => fn();

for (const f of ['js/core/linalg.js', 'js/core/units.js', 'js/core/vec3.js', 'js/core/model.js',
  'js/core/solver.js', 'js/core/constraintCheck.js', 'js/core/optimizer.js', 'js/core/render3d.js', 'js/core/persistence.js',
  'js/core/diagLog.js', 'js/ui/state.js', 'js/ui/dialog.js', 'js/ui/canvas.js', 'js/ui/panels.js',
  'js/ui/workbench.js', 'js/ui/constraintPanel.js', 'js/ui/optimizerPanel.js', 'js/ui/feedback.js', 'js/ui/app.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
}
const App = globalThis.App, M = App.model, S = App.state, OP = App.optimizerPanel;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  ' + detail : '')); }
}

// 构造与 optimizer_cases 相同的双缸静定算例
const ws = M.makeWorkspace('界面流程测试', 'kg_m_s_N');
ws.gravity.enabled = false;
function g(x, y, z, fix) { const j = M.makeJoint(ws, x, y, z); if (fix) j.fixedX = j.fixedY = j.fixedZ = true; return j; }
const j1 = g(0, 0, 0, true), j2 = g(2.0, 0.6, 0), j3 = g(0.9, 1.4, 0),
      j4 = g(3.6, 1.0, 0), jA1 = g(-0.5, 2.2, 0.8, true), jA2 = g(2.8, 2.4, 0.9, true);
const c1 = M.makeComponent(ws, 'n3'), o1 = c1.hinges.map((h) => h.jointId);
c1.hinges[0].jointId = j1.id; c1.hinges[1].jointId = j2.id; c1.hinges[2].jointId = j3.id;
c1.hinges[0].dof = { x: true, y: true, z: true, rx: true, ry: false, rz: false };
const c2 = M.makeComponent(ws, 'n2'), o2 = c2.hinges.map((h) => h.jointId);
c2.hinges[0].jointId = j2.id; c2.hinges[1].jointId = j4.id;
c2.hinges[0].dof = { x: true, y: true, z: true, rx: true, ry: false, rz: false };
ws.joints = ws.joints.filter((j) => !o1.includes(j.id) && !o2.includes(j.id));
const cy1 = M.makeCylinder(ws, jA1.id, j3.id, { name: '油缸1', tensionLimit: 4000, compressionLimit: 4000 });
const cy2 = M.makeCylinder(ws, jA2.id, j4.id, { name: '油缸2', tensionLimit: 4000, compressionLimit: 4000 });
M.makeLoad(ws, c1.id, { jointId: j3.id, fz: -900 });
M.makeLoad(ws, c2.id, { jointId: j4.id, fy: -500, fz: -2000 });
S.workspaces = [ws]; S.activeId = ws.id; S.reset();

console.log('\n工作台初始化与流程');
OP.init();
let h = els['optBody'].innerHTML;
check('默认识别 6 个设计自由度（2 个油缸活动端铰点 × XYZ）', h.includes('已选 6 个自由度'));
check('油缸长度表与约束项呈现', h.includes('油缸1') && h.includes('油缸2') && h.includes('杆长范围'));
check('运行按钮默认可用', /data-opt="run"[^>]*>开始优化/.test(h) && !/data-opt="run" disabled/.test(h));

console.log('\n一键优化与结果展示');
els['optBody']._ev.click({ target: { closest: () => ({ dataset: { opt: 'run' } }) } });
h = els['optBody'].innerHTML;
check('运行后呈现结果区、降幅、逐缸对比与铰点位移表',
  h.includes('④ 优化结果') && h.includes('降幅') && h.includes('逐杆轴力') && h.includes('铰点位移') && h.includes('应用到工作区'));
check('优化结果写入消息栏', App.workbench.ui.messages.some((m) => m.text.includes('铰点优化完成')));
const res = OP.ui.result;
check('界面触发的优化获得可行解且降低最大缸力', res && res.feasible && res.after.perf < res.before.perf * 0.8,
  res ? 'J ' + res.before.perf.toFixed(4) + ' → ' + res.after.perf.toFixed(4) : '无结果');

console.log('\n应用结果到工作区');
const x3Before = M.jointById(ws, j3.id).x;
els['optBody']._ev.click({ target: { closest: () => ({ dataset: { opt: 'apply' } }) } });
const x3After = M.jointById(ws, j3.id).x;
check('应用后工作区铰点坐标已更新，且可撤销', Math.abs(x3After - x3Before) > 1e-9 && S.history.canUndo(),
  'ΔX=' + (x3After - x3Before).toFixed(4));
check('应用后结果区清空、工作台刷新', OP.ui.result === null && els['optBody'].innerHTML.includes('① 设计铰点'));

globalThis.setTimeout = origSetTimeout;
console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
