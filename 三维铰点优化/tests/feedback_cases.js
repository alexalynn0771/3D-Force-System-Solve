/* feedback_cases.js — 工作区添加浮层 + 诊断日志 + 反馈入口回归（Node 直接运行）
 * 运行： node tests/feedback_cases.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');

let focused = null;
function el(id) {
  return {
    id, value: '', checked: false, disabled: false, hidden: false,
    textContent: '', innerHTML: '', dataset: {}, children: [], style: {}, files: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] || null; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700 }; },
    closest() { return null; }, parentElement: null,
    appendChild(c) { this.children.push(c); }, removeChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    click() {}, focus() { focused = this.id; }, select() {}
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
globalThis.screen = { width: 1920, height: 1080 };
globalThis.devicePixelRatio = 1.25;
let openedUrl = null;
globalThis.open = (url) => { openedUrl = url; return {}; };
const navCalls = [];
Object.defineProperty(globalThis, 'navigator', {
  configurable: true, enumerable: true,
  value: {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) TestHarness', platform: 'Win32', language: 'zh-CN',
    clipboard: { writeText: (t) => { navCalls.push(String(t)); return Promise.resolve(); } }
  }
});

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

// 静默原 console.error 后再 init，diag 包装它并捕获；不污染测试输出
const origConsoleError = console.error;
console.error = function () {};
App.diag.init();
App.stateLoad();
if (!App.state.workspaces.length) App.state.workspaces.push(App.app.defaultWorkspace());
App.state.activeId = App.state.workspaces[0].id;
const S = App.state;
S.settings = S.settings || {};
App.ui.init();
App.workbench.init();
App.feedback.init();
App.workbench.refresh();

console.log('\n一、结构：工作区浮层与反馈入口');
check('标题栏右侧新增「反馈」按钮（位于导出之后、主题之前）',
  html.includes('id="btnFeedback"') && html.includes('>反馈</button>')
  && html.indexOf('id="btnExport"') < html.indexOf('id="btnFeedback"')
  && html.indexOf('id="btnFeedback"') < html.indexOf('id="btnTheme"')
  && html.indexOf('id="btnFeedback"') > html.indexOf('class="titlebar-right"'));
const wbSrc = fs.readFileSync(path.join(root, 'js/ui/workbench.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'js/ui/app.js'), 'utf8');
const fbSrc = fs.readFileSync(path.join(root, 'js/ui/feedback.js'), 'utf8');
check('模型树工作区组行「＋」触发工作区浮层（不再弹命名对话框）',
  /data-tact="ws-add"/.test(wbSrc) && /if \(act === 'ws-add'\) \{ openWsPicker\(\); return; \}/.test(wbSrc));
check('工作区浮层为紧贴按钮的非模态浮层：输入 + 添加 + 关闭，无遮罩',
  /<div id="wsPicker" class="tpl-pop ws-pop"[^>]*hidden>/.test(html) && !/<div id="wsPicker"[^>]*class="modal/.test(html)
  && ['wsPickerClose', 'wsNameInput', 'wsNameAdd'].every((id) => html.includes('id="' + id + '"'))
  && html.indexOf('id="wsPicker"') > html.indexOf('id="outlineTree"'));
check('工作区浮层支持回车提交、Esc 关闭与点外部关闭',
  /e\.key === 'Enter'/.test(wbSrc) && /submitWsPicker\(\)/.test(wbSrc) && /closeWsPicker\(\)/.test(wbSrc)
  && /t\.closest\('#wsPicker'\) \|\| t\.closest\('\[data-tact="ws-add"\]'\)/.test(wbSrc));
check('反馈对话框结构齐全：诊断文本区 / 仓库地址 / 复制 / 下载 / 提交 GitHub / 清空 / 关闭',
  ['feedbackModal', 'feedbackClose', 'feedbackHint', 'feedbackText', 'feedbackRepo', 'feedbackMeta',
    'feedbackClear', 'feedbackDownload', 'feedbackCopy', 'feedbackIssue'].every((id) => html.includes('id="' + id + '"'))
  && /<textarea id="feedbackText"[^>]*readonly/.test(html) && /id="feedbackIssue"[^>]*hidden/.test(html));
check('脚本加载顺序：diagLog.js 在 app.js 之前、feedback.js 在 app.js 之前',
  html.indexOf('js/core/diagLog.js') > 0 && html.indexOf('js/core/diagLog.js') < html.indexOf('js/ui/app.js')
  && html.indexOf('js/ui/feedback.js') > 0 && html.indexOf('js/ui/feedback.js') < html.indexOf('js/ui/app.js'));
check('样式覆盖工作区浮层与反馈对话框（含深色兼容令牌）',
  /\.ws-pop\{/.test(css) && /\.feedback-card\{/.test(css) && /\.feedback-text\{/.test(css) && /\.feedback-actions\{/.test(css));
check('启动顺序：diag.init 在 stateLoad 之前，feedback.init 在 bind 之后',
  appSrc.indexOf('App.diag.init') < appSrc.indexOf('App.stateLoad') && appSrc.indexOf('App.diag.init') > 0
  && appSrc.indexOf('App.feedback.init') > appSrc.indexOf('bind();'));

console.log('\n二、工作区添加浮层交互');
check('工作区组行「＋」带 data-tact="ws-add" 与「增加工作区」提示', /data-tact="ws-add"[^>]*title="增加工作区"/.test(els['outlineTree'].innerHTML));
check('浮层默认隐藏', els['wsPicker'].hidden === true);
focused = null;
App.workbench.treeAction('ws-add', 'group', null);
check('点击「＋」打开浮层：清空输入并聚焦名称框', els['wsPicker'].hidden === false && els['wsNameInput'].value === '' && focused === 'wsNameInput');
const cnt0 = S.workspaces.length;
els['wsNameInput'].value = '';
App.workbench.submitWsPicker();
const wsAuto = S.current();
check('名称留空提交：自动命名「工作区 N」、切换过去并关闭浮层',
  S.workspaces.length === cnt0 + 1 && /^工作区 \d+$/.test(wsAuto.name) && S.activeId === wsAuto.id && els['wsPicker'].hidden === true,
  wsAuto && wsAuto.name);
App.workbench.openWsPicker();
els['wsNameInput'].value = '  方案 B  ';
App.workbench.submitWsPicker();
const wsB = S.current();
check('输入名称提交：去掉首尾空格并切换过去', wsB.name === '方案 B' && S.activeId === wsB.id && S.workspaces.length === cnt0 + 2);
App.workbench.openWsPicker();
els['wsNameInput'].value = '方案 B';
App.workbench.submitWsPicker();
const wsB2 = S.current();
check('重名工作区自动编号（方案 B 2）', wsB2.name === '方案 B 2' && wsB2.id !== wsB.id);
check('新工作区继承当前单位制', wsB2.unitSystemId === wsB.unitSystemId);
const cntB = S.workspaces.length;
check('无参 addWorkspace 仍走命名弹窗（兼容旧入口）', (() => {
  const real = App.dialog.prompt; let asked = false;
  App.dialog.prompt = (t, m, d, cb) => { asked = true; cb('弹窗工作区'); };
  const r = App.app.addWorkspace();
  App.dialog.prompt = real;
  return r === true && asked && S.current().name === '弹窗工作区' && S.workspaces.length === cntB + 1;
})());
// 清理测试创建的工作区
S.workspaces = S.workspaces.filter((w) => ![wsAuto.id, wsB.id, wsB2.id, S.current().id].includes(w.id));
S.activeId = S.workspaces[0].id;
S.clearSelection();
App.ui.refresh();

console.log('\n三、诊断日志（diagLog）');
const D = App.diag;
check('diag 模块导出：名称 / 版本 / 上限', !!D && D.APP_NAME.indexOf('空间杆系') >= 0 && D.APP_VERSION === '1.0.0' && D.MAX === 400);
const n0 = D.events().length;
D.info('测试', '普通信息');
D.warn('测试', '警告信息');
D.error('测试', '错误信息');
D.action('某个操作', '测试');
const evs = D.events();
const tail4 = evs.slice(-4).map((e) => e.level);
check('四级写入并统一规范为 信息 / 警告 / 错误 / 操作', evs.length === n0 + 4 && tail4.join(',') === '信息,警告,错误,操作', tail4.join(','));
check('事件字段包含毫秒级时间、级别、来源、文本',
  /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/.test(evs[evs.length - 1].t)
  && evs[evs.length - 1].source === '测试' && evs[evs.length - 1].text === '某个操作');
const beforeMsg = D.events().length;
App.workbench.log('警告', '消息栏测试告警', '求解');
const lastEv = D.events()[D.events().length - 1];
check('消息栏日志自动同步写入诊断记录', D.events().length === beforeMsg + 1 && lastEv.text === '消息栏测试告警' && lastEv.level === '警告' && lastEv.source === '求解');
D.capture(new Error('boom'), '单元测试');
check('capture 记录异常类型与消息', D.events().slice(-1)[0].level === '错误' && D.events().slice(-1)[0].text.indexOf('Error: boom') >= 0);
console.error('控制台错误测试');
const lastEv2 = D.events().slice(-1)[0];
check('console.error 被包装后自动捕获', lastEv2.source === 'console' && lastEv2.text.indexOf('控制台错误测试') >= 0 && lastEv2.level === '错误');
D.flush();
const stored = JSON.parse(store['spaceFrame.diag.v1'] || '[]');
check('flush 将事件持久化到 localStorage', Array.isArray(stored) && stored.length === D.events().length && stored[stored.length - 1].text === lastEv2.text);
const snap = D.snapshot();
check('快照含应用版本 / 运行形态 / 环境信息',
  snap.indexOf('应用版本：1.0.0') >= 0 && snap.indexOf('运行形态：') >= 0 && snap.indexOf('User-Agent：') >= 0
  && snap.indexOf('屏幕：1920×1080') >= 0 && snap.indexOf('本地存储：可用') >= 0);
check('快照含当前工作区规模计数与求解/优化状态',
  snap.indexOf('工作区数量：') >= 0 && /构件 \d+ · 铰点 \d+ · 二力杆 \d+ · 外力 \d+ · 组件 \d+/.test(snap)
  && snap.indexOf('静力求解：') >= 0 && snap.indexOf('全局加速度：') >= 0 && snap.indexOf('铰点优化：') >= 0);
check('快照含消息栏与运行记录并注明不含坐标/载荷',
  snap.indexOf('消息栏（最近') >= 0 && snap.indexOf('运行记录（最近') >= 0 && snap.indexOf('不包含铰点坐标') >= 0);
check('快照含刚才的消息与异常文本', snap.indexOf('消息栏测试告警') >= 0 && snap.indexOf('Error: boom') >= 0 && snap.indexOf('控制台错误测试') >= 0);
check('快照不泄露铰点坐标数值', !/铰点 \(/.test(snap));
D.clear();
for (let i = 0; i < 450; i++) D.info('压力', '条目' + i);
const after = D.events();
check('环形缓冲最多保留 400 条（丢最旧、留最新）', after.length === 400 && after[0].text === '条目50' && after[399].text === '条目449', after.length + ' / ' + after[0].text);
D.clear();
check('clear 清空事件并同步持久化', D.events().length === 0 && JSON.parse(store['spaceFrame.diag.v1'] || '[]').length === 0);
D.action('准备打开反馈', '测试');

console.log('\n四、反馈面板（复制 / 下载 / GitHub Issue / 清空）');
delete S.settings.feedbackRepo;
App.feedback.render();
App.feedback.open();
check('打开反馈对话框并填充诊断文本', els['feedbackModal'].hidden === false && App.feedback.ui.open === true
  && els['feedbackText'].value.indexOf('反馈诊断信息') >= 0 && els['feedbackText'].value.indexOf('准备打开反馈') >= 0);
check('未配置仓库时隐藏「提交到 GitHub」并显示填写提示',
  els['feedbackIssue'].hidden === true && els['feedbackHint'].textContent.indexOf('填写 GitHub 仓库地址') >= 0);
check('元信息显示字符数与运行记录条数', /^共 \d+ 字符 · 运行记录 \d+ 条 · 不含坐标与载荷数值$/.test(els['feedbackMeta'].textContent), els['feedbackMeta'].textContent);
navCalls.length = 0;
App.feedback.copy();
check('复制诊断信息：写入剪贴板且含完整快照', navCalls.length === 1 && navCalls[0].indexOf('反馈诊断信息') >= 0 && navCalls[0].indexOf('运行记录（最近') >= 0);
check('下载日志：导出文件名含日期时间并以 .txt 结尾且返回成功',
  App.feedback.download() === true && /^空间杆系求解-诊断日志-\d{8}-\d{6}\.txt$/.test(D.filename()), D.filename());
S.settings.feedbackRepo = 'https://github.com/example/frame-solver/';
App.feedback.render();
check('填写仓库地址后显示提交按钮并在提示中给出 Issue 新页面地址',
  els['feedbackIssue'].hidden === false && els['feedbackHint'].textContent.indexOf('https://github.com/example/frame-solver/issues/new') >= 0);
openedUrl = null; navCalls.length = 0;
const okIssue = App.feedback.openIssue();
const decoded = decodeURIComponent(openedUrl || '');
check('提交到 GitHub：先复制诊断信息，再打开预填 title/body 的 Issue 页面',
  okIssue === true && navCalls.length === 1 && navCalls[0].indexOf('反馈诊断信息') >= 0
  && /^https:\/\/github\.com\/example\/frame-solver\/issues\/new\?title=/.test(openedUrl || '')
  && (openedUrl || '').indexOf('body=') > 0 && decoded.indexOf('反馈诊断信息') >= 0 && decoded.indexOf('准备打开反馈') >= 0);
S.settings.feedbackRepo = '';
App.feedback.render();
check('仓库为空时拒绝提交并提示', App.feedback.openIssue() === false);
D.info('测试', '待清空');
App.feedback.clearLog();
check('清空记录：丢弃旧事件并刷新面板（剩余仅为清空提示）',
  D.events().every((e) => e.text !== '待清空') && /运行记录 0 条/.test(els['feedbackMeta'].textContent));
App.feedback.close();
check('关闭对话框', els['feedbackModal'].hidden === true && App.feedback.ui.open === false);
check('反馈模块源码覆盖按钮绑定与外部点击 / Esc 关闭',
  fbSrc.indexOf("$('btnFeedback')") >= 0 && fbSrc.indexOf("$('feedbackCopy')") >= 0 && fbSrc.indexOf("$('feedbackDownload')") >= 0
  && fbSrc.indexOf("$('feedbackIssue')") >= 0 && fbSrc.indexOf('e.target === m') >= 0 && fbSrc.indexOf("e.key === 'Escape'") >= 0);

console.error = origConsoleError;
console.log('\n汇总：通过 ' + pass + '，失败 ' + fail + '\n');
process.exit(fail ? 1 : 0);
